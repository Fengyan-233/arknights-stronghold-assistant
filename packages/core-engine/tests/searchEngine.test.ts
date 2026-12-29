import { describe, expect, it } from 'vitest';
import type { EconomyCostEstimator, MatchPoolSnapshot } from '@weishu/shared-types';
import { simulateBanPool } from '../src/banEngine.js';
import {
  createRemainingCopiesWeightProvider,
  evaluateRetrievalCandidates,
  findReverseRetrievalPaths,
  scanRetrievalOpportunities,
} from '../src/searchEngine.js';
import { createMockBundle } from './fixtures.js';

describe('searchEngine (§4.4 Bidirectional & Chained Retrieval Engine)', () => {
  it('verifies 魔王 简易通讯机 empty-set fallback (100% self-return excluding special policy units)', () => {
    const bundle = createMockBundle();
    const banResult = simulateBanPool({
      bundle,
      modeId: 'mode_endless',
      bannedBondIds: [],
    });

    // Even though 暴躁铁皮 shares harmonyShip, isSpecialPolicyUnit=true excludes it from C
    // => C(魔王, L=6, Ban) = ∅ => 100% fallback returns 魔王 itself!
    const evalRes = evaluateRetrievalCandidates({
      bundle,
      banResult,
      anchorChessId: 'chess_civilight',
      shopLevelL: 6,
      tool: 'comm_device',
      isUpgraded: true,
    });

    expect(evalRes.candidateCount).toBe(0);
    expect(evalRes.isEmptySetFallback).toBe(true);
    expect(evalRes.candidates).toHaveLength(1);
    expect(evalRes.candidates[0]?.unit.chessId).toBe('chess_civilight');
    expect(evalRes.candidates[0]?.probability).toBe(1);
    expect(evalRes.candidates[0]?.upgradedProbability).toBe(1);
    expect(evalRes.guaranteedTargets.map((u) => u.name)).toEqual(['魔王']);
  });

  it('verifies 寻呼模块 |C| <= 3 achieves 100% guaranteed lock under Ban + level L compression', () => {
    const bundle = createMockBundle();

    // Without bans at L=4: anchor chess_investor_t1 (firstBond=investorShip) has 4 candidates:
    // t2(yan), t3(kjerag), t4(victoria), t4b(sargon) => |C| = 4 => P = 3/4 = 0.75
    const banNone = simulateBanPool({
      bundle,
      modeId: 'mode_endless',
      bannedBondIds: [],
    });
    const evalOpen = evaluateRetrievalCandidates({
      bundle,
      banResult: banNone,
      anchorChessId: 'chess_investor_t1',
      shopLevelL: 4,
      tool: 'pager_module',
    });
    expect(evalOpen.candidateCount).toBe(4);
    expect(evalOpen.candidates[0]?.probability).toBeCloseTo(0.75, 6);
    expect(evalOpen.guaranteedTargets).toHaveLength(0);

    // Ban yanShip + kjeragShip at L=4 => t2 and t3 banned => |C| = 2 <= 3 => 100% guaranteed!
    const banShrunk = simulateBanPool({
      bundle,
      modeId: 'mode_endless',
      bannedBondIds: ['yanShip', 'kjeragShip'],
    });
    const evalLocked = evaluateRetrievalCandidates({
      bundle,
      banResult: banShrunk,
      anchorChessId: 'chess_investor_t1',
      shopLevelL: 4,
      tool: 'pager_module',
    });
    expect(evalLocked.candidateCount).toBe(2);
    expect(evalLocked.candidates.every((c) => c.probability === 1)).toBe(true);
    expect(evalLocked.guaranteedTargets).toHaveLength(2);
  });

  it('verifies 信标 (same-tier 2-choose-1), 拟态物质 (>=2 copies guaranteed), and operator-exclusive pools', () => {
    const bundle = createMockBundle();
    const banResult = simulateBanPool({
      bundle,
      modeId: 'mode_endless',
      bannedBondIds: [],
    });

    // Beacon on tier 6: alive non-DIY tier 6 units are [锏, 魔王] -> excluding anchor 锏 leaves |C|=1 <= 2 -> 100%
    const beaconRes = evaluateRetrievalCandidates({
      bundle,
      banResult,
      anchorChessId: 'chess_degenbrecher',
      shopLevelL: 6,
      tool: 'beacon',
    });
    expect(beaconRes.candidateCount).toBe(1);
    expect(beaconRes.candidates[0]?.unit.name).toBe('魔王');
    expect(beaconRes.candidates[0]?.probability).toBe(1);

    // Mimic with ownedCopies >= 2 -> 100% guaranteed self copy
    const mimicLocked = evaluateRetrievalCandidates({
      bundle,
      banResult,
      anchorChessId: 'chess_tocka',
      shopLevelL: 5,
      tool: 'mimic',
      ownedCopies: 2,
    });
    expect(mimicLocked.isMimicGuaranteed).toBe(true);
    expect(mimicLocked.candidates[0]?.unit.name).toBe('冻河');
    expect(mimicLocked.candidates[0]?.probability).toBe(1);

    // Mimic with ownedCopies = 1 -> random same tier
    const mimicRandom = evaluateRetrievalCandidates({
      bundle,
      banResult,
      anchorChessId: 'chess_tocka',
      shopLevelL: 5,
      tool: 'mimic',
      ownedCopies: 1,
    });
    expect(mimicRandom.isMimicGuaranteed).toBe(false);
    expect(mimicRandom.candidateCount).toBeGreaterThan(1);

    // Operator-exclusive: Gladiia 4-unit fixed pool
    const gladyRes = evaluateRetrievalCandidates({
      bundle,
      banResult,
      anchorChessId: 'chess_glady',
      shopLevelL: 5,
      tool: 'operator_exclusive',
    });
    expect(gladyRes.candidateCount).toBe(4);
    expect(gladyRes.candidates.map((c) => c.unit.name).sort()).toEqual(
      ['安哲拉', '幽灵鲨', '深巡', '斯卡蒂'].sort(),
    );

    // Operator-exclusive: Gnosis Kjerag refresh at L=4
    const gnosisRes = evaluateRetrievalCandidates({
      bundle,
      banResult,
      anchorChessId: 'chess_gnosis',
      shopLevelL: 4,
      tool: 'operator_exclusive',
    });
    expect(gnosisRes.candidates.every((c) => c.unit.bondIds.includes('kjeragShip') && c.unit.tier <= 4)).toBe(true);
  });

  it('auto-discovers 100% guaranteed opportunities in forward radar scan', () => {
    const bundle = createMockBundle();
    const banResult = simulateBanPool({
      bundle,
      modeId: 'mode_endless',
      bannedBondIds: ['yanShip', 'kjeragShip'],
    });

    const radar = scanRetrievalOpportunities({
      bundle,
      banResult,
      levels: [4, 5, 6],
      tools: ['comm_device', 'pager_module'],
    });

    expect(radar.totalScannedEvaluations).toBeGreaterThan(0);
    // 魔王 empty-set comm_device must appear in guaranteed list
    expect(
      radar.guaranteed.some(
        (o) =>
          o.anchor.chessId === 'chess_civilight' &&
          o.target.chessId === 'chess_civilight' &&
          o.tool === 'comm_device' &&
          o.isEmptySetFallback,
      ),
    ).toBe(true);

    // Investor pager at L=4 must also appear in guaranteed list
    expect(
      radar.guaranteed.some(
        (o) =>
          o.anchor.chessId === 'chess_investor_t1' &&
          o.shopLevelL === 4 &&
          o.tool === 'pager_module' &&
          o.probability === 1,
      ),
    ).toBe(true);
  });

  it('plans multi-step chained reverse paths and invokes EconomyCostEstimator hook', () => {
    const bundle = createMockBundle();
    // Ban aegirShip so guardShip pool is small: chess_guard_t1 -> chess_ursus_bridge_t3 -> chess_tocka!
    const banResult = simulateBanPool({
      bundle,
      modeId: 'mode_endless',
      bannedBondIds: ['aegirShip'],
    });

    const mockSnapshot: MatchPoolSnapshot = {
      playMode: 'solo',
      shopLevelL: 5,
      tierCopiesLimit: { 1: 24, 2: 28, 3: 36, 4: 32, 5: 16, 6: 10 },
      tierRollOdds: {
        1: [1, 0, 0, 0, 0, 0],
        2: [0.6, 0.4, 0, 0, 0, 0],
        3: [0.4, 0.35, 0.25, 0, 0, 0],
        4: [0.2, 0.3, 0.3, 0.2, 0, 0],
        5: [0.1, 0.2, 0.3, 0.25, 0.15, 0],
        6: [0.05, 0.15, 0.25, 0.25, 0.2, 0.1],
      },
      knownOwnedCopies: { chess_ursus_t1: 4 },
    };

    const mockEconomyEstimator: EconomyCostEstimator = {
      estimateDirectRollCost: () => ({
        expectedRolls: 5,
        expectedGoldCost: 9,
        hitProbPerShop: 0.2,
      }),
      estimateChainExpectedGold: (stepIds) => ({
        totalExpectedGold: stepIds.length * 6,
        successRate: 0.85,
      }),
    };

    const reverseRes = findReverseRetrievalPaths({
      bundle,
      banResult,
      targetId: 'char_4244_tocka', // 冻河 (tier 5, firstBond=ursusShip)
      maxLevelL: 5,
      maxSteps: 2,
      tools: ['comm_device', 'pager_module'],
      weightProvider: createRemainingCopiesWeightProvider(bundle),
      poolSnapshot: mockSnapshot,
      economyEstimator: mockEconomyEstimator,
    });

    expect(reverseRes.targetAlive).toBe(true);
    expect(reverseRes.singleStepPaths.length).toBeGreaterThan(0);
    // Multi-step chain: 坚守起点(T1 guardShip) -> 乌萨斯中转(T3 ursusShip,guardShip) -> 冻河(T5 ursusShip)
    const expectedChain = reverseRes.multiStepPaths.find(
      (p) =>
        p.steps.length === 2 &&
        p.steps[0]?.anchor.chessId === 'chess_guard_t1' &&
        p.steps[0]?.target.chessId === 'chess_ursus_bridge_t3' &&
        p.steps[1]?.anchor.chessId === 'chess_ursus_bridge_t3' &&
        p.steps[1]?.target.chessId === 'chess_tocka',
    );
    expect(expectedChain).toBeDefined();
    expect(expectedChain?.steps[0]!.shopLevelL).toBeLessThanOrEqual(
      expectedChain!.steps[1]!.shopLevelL,
    );
    expect(expectedChain?.estimatedGoldCost).toEqual({
      totalExpectedGold: 12,
      successRate: 0.85,
    });
  });
});
