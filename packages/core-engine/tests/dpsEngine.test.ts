import { describe, expect, it } from 'vitest';
import {
  calculateAttackFrames,
  calculateDps,
  calculateDpsCurve,
} from '../src/dpsEngine.js';
import { createMockBundle } from './fixtures.js';

describe('dpsEngine (§4.3 Stronghold DPS Multiplier Engine)', () => {
  it('computes exact 4-stage panel ATK formula', () => {
    // ATK_panel = [((800 + 200) * (1 + 0.5 + 0.3)) + 150] * (1.2 * 1.1)
    //           = [1000 * 1.8 + 150] * 1.32 = 1950 * 1.32 = 2574
    const res = calculateDps({
      baseAtk: 800,
      baseAttackTime: 1.0,
      damageType: 'TRUE',
      enemyDef: 0,
      enemyRes: 0,
      directAdd: [200],
      directMult: [0.5, 0.3],
      finalAdd: [150],
      finalMult: [1.2, 1.1],
    });

    expect(res.atkStages.afterDirectAdd).toBe(1000);
    expect(res.atkStages.directMultFactor).toBeCloseTo(1.8, 9);
    expect(res.atkStages.afterDirectMult).toBeCloseTo(1800, 9);
    expect(res.atkStages.afterFinalAdd).toBeCloseTo(1950, 9);
    expect(res.atkStages.finalMultProduct).toBeCloseTo(1.32, 9);
    expect(res.atkPanel).toBeCloseTo(2574, 9);
  });

  it('enforces exact 4-step DEF shred/penetration order and 5% scratch floor', () => {
    // Enemy DEF = 2000
    // Step 1 flat shred -200 => 1800
    // Step 2 pct shred 20% => 1800 * 0.8 = 1440
    // Step 3 flat ignore -140 => 1300
    // Step 4 pct ignore 50% => 1300 * 0.5 = 650
    const res = calculateDps({
      baseAtk: 1000,
      baseAttackTime: 1.0,
      damageType: 'PHYS',
      enemyDef: 2000,
      enemyRes: 0,
      skillMultiplier: 1.5, // rawHit = 1500
      defShredFlat: [200],
      defShredPct: [0.2],
      defIgnoreFlat: [140],
      defIgnorePct: [0.5],
      indepDmgMultipliers: [1.3], // (1500 - 650) * 1.3 = 1105
    });

    expect(res.defenseResolution.afterFlatShred).toBe(1800);
    expect(res.defenseResolution.afterPctShred).toBeCloseTo(1440, 9);
    expect(res.defenseResolution.afterFlatIgnore).toBeCloseTo(1300, 9);
    expect(res.defenseResolution.effectiveDef).toBeCloseTo(650, 9);
    expect(res.isScratchFloor).toBe(false);
    expect(res.damagePerHit).toBeCloseTo(1105, 9);

    // High DEF triggers 5% scratch floor: 0.05 * 1000 = 50
    const scratch = calculateDps({
      baseAtk: 1000,
      baseAttackTime: 1.0,
      damageType: 'PHYS',
      enemyDef: 5000,
      enemyRes: 0,
    });
    expect(scratch.isScratchFloor).toBe(true);
    expect(scratch.damagePerHit).toBeCloseTo(50, 9);
  });

  it('enforces 4-step RES shred/penetration order for ARTS damage', () => {
    // Enemy RES = 90
    // flat shred -10 => 80
    // pct shred 25% => 60
    // flat ignore -10 => 50
    // pct ignore 20% => 40
    const res = calculateDps({
      baseAtk: 1000,
      baseAttackTime: 1.0,
      damageType: 'ARTS',
      enemyDef: 0,
      enemyRes: 90,
      resShredFlat: [10],
      resShredPct: [0.25],
      resIgnoreFlat: [10],
      resIgnorePct: [0.2],
      indepDmgMultipliers: [1.2], // 1000 * (1 - 0.4) * 1.2 = 720
    });

    expect(res.resistanceResolution.effectiveRes).toBeCloseTo(40, 9);
    expect(res.damagePerHit).toBeCloseTo(720, 9);
  });

  it('computes 30fps attack speed frame rounding, clamping, and next-frame ASPD breakpoint', () => {
    // baseAttackTime = 1.3s -> 39 frames at 100 ASPD
    // At ASPD +50 (effective 150): round(39 / 1.5) = round(26) = 26 frames -> 26/30 s
    const f150 = calculateAttackFrames(1.3, 50);
    expect(f150.effectiveAspd).toBe(150);
    expect(f150.attackFrames).toBe(26);
    expect(f150.actualAttackInterval).toBeCloseTo(26 / 30, 9);

    // Verify next-frame breakpoint actually reduces frames by 1
    expect(f150.aspdToNextFrame).not.toBeNull();
    const atBreakpoint = calculateAttackFrames(1.3, 50 + f150.aspdToNextFrame!);
    expect(atBreakpoint.attackFrames).toBe(25);
    const justBelow = calculateAttackFrames(1.3, 50 + f150.aspdToNextFrame! - 1);
    expect(justBelow.attackFrames).toBe(26);

    // Clamping to [20, 600]
    expect(calculateAttackFrames(1.0, -200).effectiveAspd).toBe(20);
    expect(calculateAttackFrames(1.0, 1000).effectiveAspd).toBe(600);
  });

  it('injects Stronghold bond stack formulas and EquipDef buffs into DPS calculation', () => {
    const bundle = createMockBundle();
    const sargonTea = bundle.equips.find((e) => e.trapId === 'trap_sargon_tea')!;
    const kjeragIce = bundle.equips.find((e) => e.trapId === 'trap_kjerag_ice')!;

    // Yan 100 stacks: atk_base 0.23 + 100 * 0.009 = +1.13 direct_mult
    // Sargon tea (elite): +0.40 direct_mult -> total direct_mult = 1 + 1.13 + 0.40 = 2.53
    // Kjerag 200 stacks: indep_dmg = 1.35 + 200 * 0.01 = 3.35
    // Kjerag ice (normal): indep_dmg = 1.25
    const res = calculateDps({
      bundle,
      baseAtk: 1000,
      baseAttackTime: 1.0,
      damageType: 'PHYS',
      enemyDef: 500,
      enemyRes: 0,
      bondStacks: [
        { bondId: 'yanShip', stacks: 100 },
        { bondId: 'kjeragShip', stacks: 200 },
      ],
      equips: [
        { equip: sargonTea, isElite: true },
        { equip: kjeragIce, isElite: false },
      ],
    });

    expect(res.atkPanel).toBeCloseTo(2530, 6);
    expect(res.indepDmgProduct).toBeCloseTo(3.35 * 1.25, 6);
    expect(res.damagePerHit).toBeCloseTo((2530 - 500) * 3.35 * 1.25, 4);
    expect(res.contributions.length).toBe(4);

    // Curve generation helper
    const curve = calculateDpsCurve(
      {
        baseAtk: 1000,
        baseAttackTime: 1.0,
        damageType: 'PHYS',
        enemyDef: 0,
        enemyRes: 0,
      },
      'enemyDef',
      [0, 500, 1500],
    );
    expect(curve).toHaveLength(3);
    expect(curve[0]!.dps).toBeGreaterThan(curve[1]!.dps);
    expect(curve[2]!.isScratchFloor).toBe(true);
  });
});
