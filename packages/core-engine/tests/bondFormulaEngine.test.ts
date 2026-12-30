import fs from 'node:fs';
import path from 'node:path';
import type { BondDef, StrongholdBundle, UnitDef } from '@weishu/shared-types';
import { describe, expect, it } from 'vitest';
import {
  computeUnitMechanicsCompatibility,
  evaluateBondAtStacks,
  MAX_BOND_STACKS,
} from '../src/bondFormulaEngine.js';
import {
  packDeterministicContext,
  recommendArchetypes,
} from '../src/recommendEngine.js';

function loadRealBundle(): StrongholdBundle {
  const bundlePath = path.resolve(
    process.cwd(),
    '..',
    '..',
    'data',
    'dist',
    'bundle.json',
  );
  return JSON.parse(fs.readFileSync(bundlePath, 'utf-8')) as StrongholdBundle;
}

function getBond(bundle: StrongholdBundle, bondId: string): BondDef {
  const b = bundle.bonds.find((x) => x.bondId === bondId);
  if (!b) throw new Error(`Missing bond ${bondId}`);
  return b;
}

function getUnit(bundle: StrongholdBundle, charId: string): UnitDef {
  const u = bundle.units.find((x) => x.charId === charId);
  if (!u) throw new Error(`Missing unit ${charId}`);
  return u;
}

describe('bondFormulaEngine (W2-ext Bond Formula Evaluation & Mechanics Compatibility)', () => {
  it('evaluates official real bundle bonds accurately at 0, 50, 100, and 229 stacks', () => {
    const bundle = loadRealBundle();

    // 炎: 23% + 0.9% * stacks
    const yan = getBond(bundle, 'yanShip');
    const yan0 = evaluateBondAtStacks(yan, 0);
    const yan100 = evaluateBondAtStacks(yan, 100);
    expect(yan0.noStack).toBe(false);
    expect(yan0.params[0]?.valueText).toBe('23%');
    expect(yan100.params[0]?.valueText).toBe('113%');
    expect(yan100.params[0]?.formulaText).toContain('23% + 0.9% × 层数');
    expect(yan100.renderedAtStacks).toContain('攻击力+113%');

    // 迅捷: 20% + 0.35% * stacks, capped at 100% (229 stacks)
    const swift = getBond(bundle, 'swiftShip');
    const swift0 = evaluateBondAtStacks(swift, 0);
    const swift50 = evaluateBondAtStacks(swift, 50);
    const swift100 = evaluateBondAtStacks(swift, 100);
    const swift229 = evaluateBondAtStacks(swift, 229);
    expect(swift0.params[0]?.valueText).toBe('20%');
    expect(swift50.params[0]?.valueText).toBe('37.5%');
    expect(swift100.params[0]?.valueText).toBe('55%');
    expect(swift229.params[0]?.valueText).toBe('100%');
    expect(swift229.renderedAtStacks).toContain('100%');
    expect(swift229.milestones.some((m) => m.includes('40层'))).toBe(true);
    expect(swift229.milestones.some((m) => m.includes('229层'))).toBe(true);

    // 谢拉格: 135% + 1% * stacks -> 235% at 100
    const kjerag = getBond(bundle, 'kjeragShip');
    const kjerag100 = evaluateBondAtStacks(kjerag, 100);
    expect(kjerag100.params[0]?.valueText).toBe('235%');
    expect(kjerag100.renderedAtStacks).toContain('235%');

    // 灵巧: 10 + 1 * stacks -> 110 at 100
    const skillful = getBond(bundle, 'skillfulShip');
    const skillful100 = evaluateBondAtStacks(skillful, 100);
    expect(skillful100.params[0]?.valueText).toBe('110');
    expect(skillful100.milestones.some((m) => m.includes('40层'))).toBe(true);

    // 远见: threshold-only bond (no linear param placeholders)
    const visi = getBond(bundle, 'visiShip');
    const visi100 = evaluateBondAtStacks(visi, 100);
    expect(visi100.noStack).toBe(false);
    expect(visi100.milestones.some((m) => m.includes('10层'))).toBe(true);
    expect(visi100.milestones.some((m) => m.includes('80层'))).toBe(true);
  });

  it('handles noStack special bonds cleanly', () => {
    const bundle = loadRealBundle();
    for (const bid of ['maniShip', 'emptyShip', 'soloShip', 'suntShip']) {
      const bond = getBond(bundle, bid);
      const res = evaluateBondAtStacks(bond, 100);
      expect(res.noStack).toBe(true);
      expect(res.formulaSummary).toBe('不可叠层（固定效果）');
      expect(res.renderedAtStacks).toBe(bond.descRendered);
      expect(res.params).toEqual([]);
    }
  });

  it('gracefully falls back to parsing descRendered when effectTemplate/effectParams are absent', () => {
    const bundle = loadRealBundle();
    const yanLegacy: BondDef = {
      ...getBond(bundle, 'yanShip'),
      effectTemplate: undefined,
      effectParams: undefined,
    };
    const res = evaluateBondAtStacks(yanLegacy, 100);
    expect(res.params.length).toBeGreaterThanOrEqual(1);
    expect(res.params[0]?.valueText).toBe('113%');
    expect(res.renderedAtStacks).toContain('攻击力+113%');

    const swiftLegacy: BondDef = {
      ...getBond(bundle, 'swiftShip'),
      effectTemplate: undefined,
      effectParams: undefined,
    };
    const resSwift = evaluateBondAtStacks(swiftLegacy, 229);
    expect(resSwift.params[0]?.valueText).toBe('100%');
  });

  it('classifies unit mechanics compatibility accurately across key operators', () => {
    const bundle = loadRealBundle();

    // 仇白: ON_GAIN only -> CANNOT receive cap_mult or Amiya pierce without 华法琳!
    const qiubai = computeUnitMechanicsCompatibility(getUnit(bundle, 'char_4082_qiubai'));
    expect(qiubai.triggerTimings).toContain('ON_GAIN');
    expect(qiubai.canReceiveCapMult).toBe(false);
    expect(qiubai.canReceiveAmiyaPierce).toBe(false);
    expect(qiubai.canBeCopiedBySaria).toBe(false);
    expect(qiubai.stackingSubjectNote).toContain('华法琳');

    // 佩佩: BATTLE_CONTINUOUS dual cap -> CAN receive cap_mult & Amiya pierce
    const pepe = computeUnitMechanicsCompatibility(getUnit(bundle, 'char_4058_pepe'));
    expect(pepe.triggerTimings).toContain('BATTLE_CONTINUOUS');
    expect(pepe.canReceiveCapMult).toBe(true);
    expect(pepe.canReceiveAmiyaPierce).toBe(true);
    expect(pepe.canBeCopiedBySaria).toBe(false);

    // 凛御银灰: CAP_MOD
    const svash2 = computeUnitMechanicsCompatibility(getUnit(bundle, 'char_1045_svash2'));
    expect(svash2.triggerTimings).toContain('CAP_MOD');
    expect(svash2.canReceiveCapMult).toBe(false);

    // 塞雷娅: COPY_PREP_END (cannot copy herself)
    const saria = computeUnitMechanicsCompatibility(getUnit(bundle, 'char_202_demkni'));
    expect(saria.triggerTimings).toContain('COPY_PREP_END');
    expect(saria.canBeCopiedBySaria).toBe(false);

    // 风絮: PREP_END -> CAN be copied by 塞雷娅, NOT battle cap_mult
    const taraxa = computeUnitMechanicsCompatibility(getUnit(bundle, 'char_4222_taraxa'));
    expect(taraxa.triggerTimings).toContain('PREP_END');
    expect(taraxa.canBeCopiedBySaria).toBe(true);
    expect(taraxa.canReceiveCapMult).toBe(false);

    // 华法琳: GRANT
    const warfarin = computeUnitMechanicsCompatibility(getUnit(bundle, 'char_171_bldsk'));
    expect(warfarin.triggerTimings).toContain('GRANT');

    // 铃兰: RETRIGGER_ON_GAIN
    const lisa = computeUnitMechanicsCompatibility(getUnit(bundle, 'char_358_lisa'));
    expect(lisa.triggerTimings).toContain('RETRIGGER_ON_GAIN');
  });

  it('injects compact unitMechanicsNotes into packDeterministicContext', () => {
    const bundle = loadRealBundle();
    const recommendations = recommendArchetypes({
      bundle,
      bannedBondIds: [],
    });
    const ctx = packDeterministicContext({
      bundle,
      recommendations,
    });
    const notes = ctx['unitMechanicsNotes'] as Array<{
      charId: string;
      name: string;
      canReceiveCapMult: boolean;
      note: string;
    }>;
    expect(Array.isArray(notes)).toBe(true);
    expect(notes.length).toBeGreaterThan(0);
    expect(notes.length).toBeLessThanOrEqual(6);
  });

  it('enforces the universal 999 hard stack cap for every bond', () => {
    const bundle = loadRealBundle();
    const yan = getBond(bundle, 'yanShip');
    const at999 = evaluateBondAtStacks(yan, 999);
    const at1500 = evaluateBondAtStacks(yan, 1500);
    expect(MAX_BOND_STACKS).toBe(999);
    expect(at1500.stacks).toBe(999);
    expect(at1500.params[0]?.valueAtStacks).toBeCloseTo(at999.params[0]!.valueAtStacks, 9);
    expect(at1500.renderedAtStacks).toBe(at999.renderedAtStacks);
  });
});
