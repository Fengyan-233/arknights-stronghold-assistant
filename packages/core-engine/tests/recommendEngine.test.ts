import { describe, expect, it } from 'vitest';
import {
  packDeterministicContext,
  recommendArchetypes,
} from '../src/recommendEngine.js';
import { createMockBundle, makeArchetype } from './fixtures.js';

describe('recommendEngine (§4.5 Deterministic Archetype Recommendation & Governance)', () => {
  it('filters out blocked archetypes by Ban hard constraints and suggests surviving pivots', () => {
    const pivotCard = makeArchetype({
      archetypeId: 'arch_kjerag_verified',
      title: '谢拉格冻结流',
      banConstraints: {
        mustAliveBonds: ['kjeragShip'],
        mustAliveUnits: ['char_4116_blkkgt'],
        favorableBans: ['yanShip'],
        pivotTargets: [],
      },
    });

    const blockedCard = makeArchetype({
      archetypeId: 'arch_tocka_machinegun',
      title: '雪猎冻河机关枪',
      banConstraints: {
        mustAliveBonds: ['kjeragShip', 'ursusShip', 'swiftShip'],
        mustAliveUnits: ['char_4244_tocka', 'char_4211_snhunt'],
        favorableBans: ['precisionShip'],
        pivotTargets: ['arch_kjerag_verified'],
      },
    });

    const bundle = createMockBundle([pivotCard, blockedCard]);

    // Ban ursusShip => 冻河 is banned => arch_tocka_machinegun is blocked, pivot arch_kjerag_verified is alive!
    const res = recommendArchetypes({
      bundle,
      modeId: 'mode_endless',
      bannedBondIds: ['ursusShip', 'yanShip'],
    });

    expect(res.playable.map((r) => r.card.archetypeId)).toEqual(['arch_kjerag_verified']);
    expect(res.blocked.map((r) => r.card.archetypeId)).toEqual(['arch_tocka_machinegun']);
    expect(res.blocked[0]?.missingBonds).toEqual(['ursusShip']);
    expect(res.blocked[0]?.missingUnits).toEqual(['char_4244_tocka']);
    expect(res.blocked[0]?.availablePivotTargets).toEqual(['arch_kjerag_verified']);
  });

  it('penalizes and optionally filters out theorycrafted & needs_review cards', () => {
    const verifiedCard = makeArchetype({
      archetypeId: 'arch_verified',
      title: '实战验证流派',
      origin: 'community_extracted',
      verificationStatus: 'verified',
    });

    const theoryCard = makeArchetype({
      archetypeId: 'arch_theory',
      title: '理论构筑流派',
      origin: 'agent_synthesized',
      verificationStatus: 'theorycrafted',
      pregameRequirements: ['需本人持有冻河并切2技能'],
    });

    const needsReviewCard = makeArchetype({
      archetypeId: 'arch_review',
      title: '热修待复核流派',
      verificationStatus: 'needs_review',
    });

    const deprecatedCard = makeArchetype({
      archetypeId: 'arch_old',
      title: '上赛季废弃流派',
      meta: {
        seasonId: 'act1autochess',
        patchVersion: 'V1_0',
        patchEffectiveDate: '2025-01-01T00:00:00+08:00',
        applicableModes: [],
        status: 'deprecated',
        confidence: 1,
        freshnessWeight: 0.2,
      },
    });

    const bundle = createMockBundle([
      theoryCard,
      needsReviewCard,
      verifiedCard,
      deprecatedCard,
    ]);

    // Default: deprecated filtered out; verified > needs_review (0.85) > theorycrafted (0.8)
    const resDefault = recommendArchetypes({
      bundle,
      modeId: 'mode_endless',
      bannedBondIds: ['yanShip'],
    });

    expect(resDefault.playable.map((r) => r.card.archetypeId)).toEqual([
      'arch_verified',
      'arch_review',
      'arch_theory',
    ]);
    expect(resDefault.filteredOut.map((f) => f.archetypeId)).toEqual(['arch_old']);

    const vScore = resDefault.playable[0]!.score;
    const tScore = resDefault.playable[2]!.score;
    expect(vScore.rawWeightedScore).toBeCloseTo(tScore.rawWeightedScore, 2);
    expect(tScore.governanceMultiplier).toBe(0.8);
    expect(tScore.finalScore).toBeCloseTo(vScore.finalScore * 0.8, 1);
    expect(resDefault.playable[2]?.warnings.some((w) => w.includes('理论构筑'))).toBe(true);
    expect(resDefault.playable[2]?.warnings.some((w) => w.includes('冻河'))).toBe(true);

    // Filter switch: hide theorycrafted completely
    const resVerifiedOnly = recommendArchetypes({
      bundle,
      modeId: 'mode_endless',
      bannedBondIds: ['yanShip'],
      includeTheorycrafted: false,
      includeNeedsReview: false,
    });
    expect(resVerifiedOnly.playable.map((r) => r.card.archetypeId)).toEqual([
      'arch_verified',
    ]);
    expect(resVerifiedOnly.filteredOut.map((f) => f.reason)).toContain(
      'theorycrafted_filtered',
    );
    expect(resVerifiedOnly.filteredOut.map((f) => f.reason)).toContain(
      'needs_review_filtered',
    );

    // Deterministic context packer sanity
    const ctx = packDeterministicContext({
      bundle,
      recommendations: resDefault,
    });
    expect(ctx['patch']).toBe('act3autochess:V3_1_1');
    expect(Array.isArray(ctx['topArchetypes'])).toBe(true);
  });

  it('boosts score when favorableBans hit and retrieval chains become 100% guaranteed', () => {
    const cardHighBonus = makeArchetype({
      archetypeId: 'arch_high_bonus',
      title: '高红利必出流',
      banConstraints: {
        mustAliveBonds: ['investorShip'],
        mustAliveUnits: ['chess_investor_t4'],
        favorableBans: ['yanShip', 'kjeragShip'],
        pivotTargets: [],
      },
      transferAndRetrieval: {
        transfers: [],
        retrievalChains: [
          {
            anchorCharId: 'char_inv_1',
            tool: 'pager_module',
            targetLevelL: 4,
            targetCharIds: ['char_inv_4'],
          },
        ],
        keyFusions: [],
      },
    });

    const cardLowBonus = makeArchetype({
      archetypeId: 'arch_low_bonus',
      title: '无红利常规流',
      banConstraints: {
        mustAliveBonds: ['investorShip'],
        mustAliveUnits: ['chess_investor_t4'],
        favorableBans: ['aegirShip', 'iberiaShip'],
        pivotTargets: [],
      },
      transferAndRetrieval: {
        transfers: [],
        retrievalChains: [],
        keyFusions: [],
      },
    });

    const bundle = createMockBundle([cardLowBonus, cardHighBonus]);
    const res = recommendArchetypes({
      bundle,
      modeId: 'mode_endless',
      bannedBondIds: ['yanShip', 'kjeragShip'],
    });

    expect(res.playable[0]?.card.archetypeId).toBe('arch_high_bonus');
    expect(res.playable[0]?.score.guaranteedRetrievalHits).toBe(1);
    expect(res.playable[0]?.score.matchedFavorableBans).toEqual(['yanShip', 'kjeragShip']);
    expect(res.playable[0]!.score.finalScore).toBeGreaterThan(
      res.playable[1]!.score.finalScore,
    );
  });
});
