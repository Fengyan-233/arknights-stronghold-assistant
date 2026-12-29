import { describe, expect, it } from 'vitest';
import {
  calculateSingleTraitStacking,
  calculateStackingSetup,
  compareRankStacking,
} from '../src/stackingEngine.js';
import { createMockBundle } from './fixtures.js';

describe('stackingEngine (§4.2 Formulaic Stacking Calculator)', () => {
  it('verifies 白华法琳 (105) vs 金华法琳 (84) downgrade trap with 金薇薇安娜 (+14) + 双金阿米娅 (+4)', () => {
    const cmp = compareRankStacking({
      normal: { baseDelta: 1, baseCap: 7 },
      elite: { baseDelta: 2, baseCap: 14 },
      maxAdds: [14],
      extraCnts: [2, 2],
    });

    expect(cmp.normal.capEff).toBe(21);
    expect(cmp.normal.triggersK).toBe(21);
    expect(cmp.normal.baseTotal).toBe(21);
    expect(cmp.normal.extraTotal).toBe(84);
    expect(cmp.normal.total).toBe(105);

    expect(cmp.elite.capEff).toBe(28);
    expect(cmp.elite.triggersK).toBe(14);
    expect(cmp.elite.baseTotal).toBe(28);
    expect(cmp.elite.extraTotal).toBe(56);
    expect(cmp.elite.total).toBe(84);

    expect(cmp.eliteIsWorse).toBe(true);
    expect(cmp.stackLossOnUpgrade).toBe(21);
    expect(cmp.warningMessage).toContain('105');
    expect(cmp.warningMessage).toContain('84');
  });

  it('handles Cap_eff = 17, Δ_base = 2 across all 3 capRemainderMode settings', () => {
    const truncate = calculateSingleTraitStacking({
      baseDelta: 2,
      baseCap: 17,
      extraCnts: [2],
      capRemainderMode: 'truncate_to_cap',
    });
    expect(truncate.triggersK).toBe(9);
    expect(truncate.baseTotal).toBe(17);
    expect(truncate.extraTotal).toBe(18);
    expect(truncate.total).toBe(35);

    const overflow = calculateSingleTraitStacking({
      baseDelta: 2,
      baseCap: 17,
      extraCnts: [2],
      capRemainderMode: 'allow_overflow',
    });
    expect(overflow.triggersK).toBe(9);
    expect(overflow.baseTotal).toBe(18);
    expect(overflow.extraTotal).toBe(18);
    expect(overflow.total).toBe(36);

    const strictFloor = calculateSingleTraitStacking({
      baseDelta: 2,
      baseCap: 17,
      extraCnts: [2],
      capRemainderMode: 'strict_floor',
    });
    expect(strictFloor.triggersK).toBe(8);
    expect(strictFloor.baseTotal).toBe(16);
    expect(strictFloor.extraTotal).toBe(16);
    expect(strictFloor.total).toBe(32);
  });

  it('supports multiCapMultMode additive_in_bucket vs multiplicative_chain (凛御银灰 + Mon3tr)', () => {
    const additive = calculateSingleTraitStacking({
      baseDelta: 1,
      baseCap: 9,
      maxFactors: [1.5, 0.6], // 1 + 1.5 + 0.6 = 3.1 -> floor(27.9) = 27
      multiCapMultMode: 'additive_in_bucket',
    });
    expect(additive.multFactor).toBeCloseTo(3.1, 6);
    expect(additive.capEff).toBe(27);

    const chain = calculateSingleTraitStacking({
      baseDelta: 1,
      baseCap: 9,
      maxFactors: [1.5, 0.6], // 2.5 * 1.6 = 4.0 -> floor(36) = 36
      multiCapMultMode: 'multiplicative_chain',
    });
    expect(chain.multFactor).toBeCloseTo(4.0, 6);
    expect(chain.capEff).toBe(36);
  });

  it('models full four-courtyard board: Pepe (49+237) + 凛御银灰 + 白华法琳 + 双金阿米娅 + 金薇薇安娜 + transfer bond', () => {
    const bundle = createMockBundle();
    const pepe = bundle.units.find((u) => u.chessId === 'chess_pepe')!;
    const svash2 = bundle.units.find((u) => u.chessId === 'chess_svash2')!;
    const warfarin = bundle.units.find((u) => u.chessId === 'chess_warfarin')!;
    const amiya = bundle.units.find((u) => u.chessId === 'chess_amiya')!;
    const viviana = bundle.units.find((u) => u.chessId === 'chess_viviana')!;
    const isomer = bundle.equips.find((e) => e.trapId === 'trap_isomer')!;
    const kjeragIce = bundle.equips.find((e) => e.trapId === 'trap_kjerag_ice')!;

    const result = calculateStackingSetup({
      bundle,
      activatedBondIds: ['sargonShip', 'skillfulShip', 'kjeragShip', 'investorShip', 'leithanienShip'],
      units: [
        // Pepe wears 变形同构体 + 谢拉格不融冰 + explicit transfer to leithanienShip (to receive Viviana's global_same_bond!)
        {
          instanceId: 'pepe_1',
          unit: pepe,
          rank: 'normal',
          equips: [isomer, kjeragIce],
          transferBondIds: ['leithanienShip'],
        },
        { instanceId: 'svash2_1', unit: svash2, rank: 'elite' }, // +150% cap_mult
        { instanceId: 'warfarin_1', unit: warfarin, rank: 'normal' }, // grants garrison_143_a (+1, cap 7)
        { instanceId: 'amiya_1', unit: amiya, rank: 'elite' }, // +2 pierce
        { instanceId: 'amiya_2', unit: amiya, rank: 'elite' }, // +2 pierce
        { instanceId: 'viviana_1', unit: viviana, rank: 'elite' }, // +14 global_same_bond
      ],
      relations: [
        { fromInstanceId: 'svash2_1', toInstanceId: 'pepe_1', slot: 'front_1' },
        { fromInstanceId: 'pepe_1', toInstanceId: 'svash2_1', slot: 'back_1' },
        { fromInstanceId: 'warfarin_1', toInstanceId: 'pepe_1', slot: 'front_1' },
        { fromInstanceId: 'amiya_1', toInstanceId: 'pepe_1', slot: 'front_1' },
        { fromInstanceId: 'amiya_2', toInstanceId: 'pepe_1', slot: 'front_1' },
      ],
    });

    // Transfer adds kjeragShip & leithanienShip WITHOUT changing Pepe's firstBondId (sargonShip)
    expect(result.unitEffectiveBonds['pepe_1']?.firstBondId).toBe('sargonShip');
    expect(result.unitEffectiveBonds['pepe_1']?.transferredBondIds).toEqual([
      'kjeragShip',
      'leithanienShip',
    ]);

    // Pepe has 3 independent stacking traits:
    // 1. garrison_49 (Pepe self): baseCap=9, *2.5 -> floor(22.5)=22, +14(Viviana) = 36; K=36, E=4 -> 36 + 144 = 180
    // 2. garrison_237 (Pepe -> Svash2 back_1): baseCap=9, capHolder=Pepe -> 36; triggerUnit=Pepe -> E=4 -> 180
    // 3. garrison_143_a (Warfarin granted to Pepe): baseCap=7, *2.5 -> floor(17.5)=17, +14 = 31; K=31, E=4 -> 31 + 124 = 155
    const g49 = result.perTraitResults.find((t) => t.garrisonId === 'garrison_49')!;
    const g237 = result.perTraitResults.find((t) => t.garrisonId === 'garrison_237')!;
    const g143 = result.perTraitResults.find((t) => t.garrisonId === 'garrison_143_a')!;

    expect(g49.formula.capEff).toBe(36);
    expect(g49.formula.total).toBe(180);
    expect(g237.formula.total).toBe(180);
    expect(g237.targetBondIds).toEqual(['kjeragShip', 'skillfulShip', 'investorShip']);
    expect(g143.formula.capEff).toBe(31);
    expect(g143.formula.total).toBe(155);

    // Kjerag receives stacks from ALL THREE traits (Pepe self transferred + Pepe back_1 Svash2 + Warfarin granted)!
    expect(result.bondTotals['kjeragShip']).toBe(180 + 180 + 155);
    // Sargon receives stacks from Pepe self + Warfarin granted (Svash2 does not have Sargon)
    expect(result.bondTotals['sargonShip']).toBe(180 + 155);
    // Investor receives stacks from Pepe back_1 -> Svash2
    expect(result.bondTotals['investorShip']).toBe(180);

    // Automatic downgrade warning emitted for Warfarin (normal 155 > elite: cap floor(14*2.5)+14=49, K=25, base=49+100=149)
    expect(
      result.warnings.some((w) => w.code === 'ELITE_DOWNGRADE_LOSS' && w.instanceId === 'warfarin_1'),
    ).toBe(true);
  });

  it('keeps bond_by_id native stacking unchanged even when carrying transfer bonds', () => {
    const bundle = createMockBundle();
    const pramanix = bundle.units.find((u) => u.chessId === 'chess_pramanix')!;

    const result = calculateStackingSetup({
      bundle,
      activatedBondIds: ['kjeragShip', 'sargonShip', 'swiftShip'],
      units: [
        {
          instanceId: 'pramanix_1',
          unit: pramanix,
          rank: 'normal',
          transferBondIds: ['sargonShip'],
        },
      ],
    });

    // bond_by_id only stacks kjeragShip; transfer to sargonShip does NOT add sargonShip stacks
    expect(result.bondTotals['kjeragShip']).toBe(16);
    expect(result.bondTotals['sargonShip']).toBeUndefined();
    expect(result.unitEffectiveBonds['pramanix_1']?.firstBondId).toBe('kjeragShip');
  });

  it('enforces shared cap deduplication for same-name granted traits', () => {
    const bundle = createMockBundle();
    const pepe = bundle.units.find((u) => u.chessId === 'chess_pepe')!;
    const warfarin = bundle.units.find((u) => u.chessId === 'chess_warfarin')!;

    // Two normal Warfarins granting garrison_143_a onto Pepe share a single cap (7), not 14!
    const res = calculateStackingSetup({
      bundle,
      activatedBondIds: ['sargonShip', 'skillfulShip'],
      units: [
        { instanceId: 'pepe_1', unit: pepe, rank: 'normal', customGarrisons: [] },
        { instanceId: 'warf_1', unit: warfarin, rank: 'normal' },
        { instanceId: 'warf_2', unit: warfarin, rank: 'normal' },
      ],
      relations: [
        { fromInstanceId: 'warf_1', toInstanceId: 'pepe_1', slot: 'front_1' },
        { fromInstanceId: 'warf_2', toInstanceId: 'pepe_1', slot: 'front_1' },
      ],
    });

    expect(res.perTraitResults).toHaveLength(1);
    expect(res.perTraitResults[0]?.sharedCapMerged).toBe(true);
    expect(res.bondTotals['sargonShip']).toBe(7);
  });

  it('respects filterBondIds and preserves bond_by_id targetBondIds on grant_garrison (荒芜拉普兰德 garrison_79_b -> garrison_145_a)', () => {
    const bundle = createMockBundle();
    const viviana = bundle.units.find((u) => u.chessId === 'chess_viviana')!; // [leithanienShip, kazimierzShip, arcaneShip] — shares arcaneShip but NOT siracusaShip

    const lapplandAlter = {
      ...viviana,
      chessId: 'chess_char_6_06_a',
      charId: 'char_1038_whitw2',
      name: '荒芜拉普兰德',
      tier: 6 as const,
      bondIds: ['siracusaShip', 'arcaneShip'],
      firstBondId: 'siracusaShip',
      coreBondIds: ['siracusaShip'],
      subBondIds: ['arcaneShip'],
      garrisons: {
        normal: [
          {
            garrisonId: 'garrison_79_a',
            garrisonGroupKey: 'garrison_79',
            isElite: false,
            kind: 'bond_by_id' as const,
            eventTypeDesc: '持续叠加',
            directionMasks: ['self' as const],
            targetBondIds: ['siracusaShip'],
            baseDelta: 2,
            baseCap: 20,
            descRendered: '叙拉古+2（上限20）',
          },
        ],
        elite: [
          {
            garrisonId: 'garrison_79_b',
            garrisonGroupKey: 'garrison_145',
            isElite: true,
            kind: 'grant_garrison' as const,
            eventTypeDesc: '持续叠加',
            directionMasks: ['ally_all' as const],
            targetBondIds: ['siracusaShip'],
            filterBondIds: ['siracusaShip'],
            baseDelta: 4,
            baseCap: 40,
            grantedGarrisonId: 'garrison_145_a',
            descRendered: '所有【叙拉古】干员击倒敌人使已激活【叙拉古】+4（上限40）',
          },
        ],
      },
    };

    const siracusaAlly = {
      ...viviana,
      chessId: 'chess_siracusa_ally',
      charId: 'char_siracusa_ally',
      name: '叙拉古友军',
      tier: 3 as const,
      bondIds: ['siracusaShip', 'swiftShip'],
      firstBondId: 'siracusaShip',
      coreBondIds: ['siracusaShip'],
      subBondIds: ['swiftShip'],
      garrisons: { normal: [], elite: [] },
    };

    const res = calculateStackingSetup({
      bundle,
      activatedBondIds: ['siracusaShip', 'arcaneShip', 'swiftShip', 'sargonShip'],
      units: [
        { instanceId: 'lapp2', unit: lapplandAlter, rank: 'elite' },
        {
          instanceId: 'ally_sira',
          unit: siracusaAlly,
          rank: 'normal',
          transferBondIds: ['sargonShip'],
        },
        { instanceId: 'ally_arcane_only', unit: viviana, rank: 'normal', customGarrisons: [] },
      ],
    });

    // Only lapp2 and ally_sira match filterBondIds: ['siracusaShip']; viviana (arcaneShip only) MUST be excluded!
    expect(res.perTraitResults).toHaveLength(2);
    expect(res.perTraitResults.map((t) => t.ownerInstanceId).sort()).toEqual([
      'ally_sira',
      'lapp2',
    ]);
    // Granted garrison MUST remain kind='bond_by_id' targeting ONLY siracusaShip (never leaking into arcaneShip / swiftShip / transferred sargonShip)
    for (const trait of res.perTraitResults) {
      expect(trait.kind).toBe('bond_by_id');
      expect(trait.garrisonId).toBe('garrison_145_a');
      expect(trait.targetBondIds).toEqual(['siracusaShip']);
      expect(trait.formula.total).toBe(40);
    }
    expect(res.bondTotals['siracusaShip']).toBe(80);
    expect(res.bondTotals['arcaneShip']).toBeUndefined();
    expect(res.bondTotals['swiftShip']).toBeUndefined();
    expect(res.bondTotals['sargonShip']).toBeUndefined();
  });
});
