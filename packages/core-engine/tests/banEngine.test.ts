import { describe, expect, it } from 'vitest';
import { simulateBanPool } from '../src/banEngine.js';
import { createMockBundle } from './fixtures.js';

describe('banEngine (§4.1 Ban Simulation)', () => {
  it('keeps multi-core unit 锏 alive until ALL 3 core bonds are banned', () => {
    const bundle = createMockBundle();

    // 2 of 3 core bonds banned => 锏 still alive via leithanienShip
    const resPartial = simulateBanPool({
      bundle,
      modeId: 'mode_endless',
      bannedBondIds: ['kjeragShip', 'kazimierzShip'],
    });
    expect(resPartial.unitStatuses['chess_degenbrecher']?.alive).toBe(true);
    expect(resPartial.unitStatuses['chess_degenbrecher']?.isMultiCore).toBe(true);
    expect(resPartial.unitStatuses['chess_degenbrecher']?.survivingCoreBondIds).toEqual([
      'leithanienShip',
    ]);

    // All 3 core bonds banned => 锏 is banned
    const resAll = simulateBanPool({
      bundle,
      modeId: 'mode_endless',
      bannedBondIds: ['kjeragShip', 'kazimierzShip', 'leithanienShip'],
    });
    expect(resAll.unitStatuses['chess_degenbrecher']?.alive).toBe(false);
    expect(resAll.bannedUnitCharIds).toContain('char_4116_blkkgt');
  });

  it('keeps multi-core unit 薇薇安娜 alive even if 1 core + sub bond are banned', () => {
    const bundle = createMockBundle();

    // Ban leithanienShip + arcaneShip => kazimierzShip still alive => 薇薇安娜 survives!
    const resSurvive = simulateBanPool({
      bundle,
      modeId: 'mode_endless',
      bannedBondIds: ['leithanienShip', 'arcaneShip'],
    });
    expect(resSurvive.unitStatuses['chess_viviana']?.alive).toBe(true);
    expect(resSurvive.unitStatuses['chess_viviana']?.survivingCoreBondIds).toEqual([
      'kazimierzShip',
    ]);

    // Ban both core bonds leithanienShip + kazimierzShip (even if arcaneShip is alive) => banned!
    const resDead = simulateBanPool({
      bundle,
      modeId: 'mode_endless',
      bannedBondIds: ['leithanienShip', 'kazimierzShip'],
    });
    expect(resDead.unitStatuses['chess_viviana']?.alive).toBe(false);
  });

  it('bans non-core units only when ALL of their sub bonds are banned', () => {
    const bundle = createMockBundle();

    // 华法琳 has [skillfulShip, gatherShip], no core bonds
    const resOneSub = simulateBanPool({
      bundle,
      modeId: 'mode_endless',
      bannedBondIds: ['skillfulShip'],
    });
    expect(resOneSub.unitStatuses['chess_warfarin']?.alive).toBe(true);

    const resBothSubs = simulateBanPool({
      bundle,
      modeId: 'mode_endless',
      bannedBondIds: ['skillfulShip', 'gatherShip'],
    });
    expect(resBothSubs.unitStatuses['chess_warfarin']?.alive).toBe(false);

    // 阿米娅 only has [miracleShip]
    const resMiracleBan = simulateBanPool({
      bundle,
      modeId: 'mode_endless',
      bannedBondIds: ['miracleShip'],
    });
    expect(resMiracleBan.unitStatuses['chess_amiya']?.alive).toBe(false);
  });

  it('protects immune bonds (调和 / 协防干员) from dynamic bans', () => {
    const bundle = createMockBundle();
    const res = simulateBanPool({
      bundle,
      modeId: 'mode_endless',
      bannedBondIds: ['harmonyShip', 'assistShip', 'yanShip'],
    });

    expect(res.ignoredImmuneBanIds).toEqual(['harmonyShip', 'assistShip']);
    expect(res.effectiveBannedBondIds).toEqual(['yanShip']);
    expect(res.unitStatuses['chess_civilight']?.alive).toBe(true);
    expect(res.unitStatuses['chess_civilight']?.isImmuneProtected).toBe(true);
    expect(res.unitStatuses['chess_mon3tr']?.alive).toBe(true);
  });

  it('merges mode static inactiveBondIdList and flags unavailable DIY slots', () => {
    const bundle = createMockBundle();
    const res = simulateBanPool({
      bundle,
      modeId: 'mode_multi_funny',
      bannedBondIds: ['yanShip'],
    });

    // mode_multi_funny statically bans aegirShip, kazimierzShip, skillfulShip, miracleShip, investorShip
    expect(res.effectiveBannedBondIds).toContain('aegirShip');
    expect(res.effectiveBannedBondIds).toContain('miracleShip');
    expect(res.effectiveBannedBondIds).toContain('yanShip');
    // Gladiia (only aegirShip) & Amiya (only miracleShip) are banned by mode static list
    expect(res.unitStatuses['chess_glady']?.alive).toBe(false);
    expect(res.unitStatuses['chess_amiya']?.alive).toBe(false);
    // DIY Yan unit marked unavailable
    expect(res.unitStatuses['chess_diy_yan']?.alive).toBe(false);
    expect(res.unitStatuses['chess_diy_yan']?.diyUnavailableReason).toContain('自选不可用');
    // Tier stats exclude DIY slots and compute compression rates
    expect(res.tierStats[5].totalVisibleShopUnits).toBeGreaterThan(0);
    expect(res.tierStats[5].compressionRate).toBeGreaterThan(0);
    // Stacker cores are tagged in bond summaries
    expect(res.bondSummaries['kjeragShip']?.stackerChessIds).toContain('chess_svash2');
  });
});
