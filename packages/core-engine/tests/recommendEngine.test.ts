import fs from 'node:fs';
import path from 'node:path';
import type { StrongholdBundle } from '@weishu/shared-types';
import { describe, expect, it } from 'vitest';
import {
  packDeterministicContext,
  recommendArchetypes,
} from '../src/recommendEngine.js';
import { createMockBundle, makeArchetype } from './fixtures.js';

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

describe('recommendEngine (§4.5 2-Axis Practical Evaluation & Governance)', () => {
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
    expect(res.playable[0]?.practical.formation.tier).toMatch(/^[SABC]$/);
    expect(res.playable[0]?.practical.ceiling.tier).toMatch(/^[SABC]$/);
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

    const ctx = packDeterministicContext({
      bundle,
      recommendations: resDefault,
    });
    expect(ctx['patch']).toBe('act3autochess:V3_1_1');
    expect(Array.isArray(ctx['topArchetypes'])).toBe(true);
    expect(Array.isArray(ctx['tacticalHeuristics'])).toBe(true);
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

  it('supports 3 sort modes (balanced, formation, ceiling) using explicit practicalEval', () => {
    const fastFormCard = makeArchetype({
      archetypeId: 'arch_fast_form',
      title: '极速成型经济流',
      practicalEval: {
        economy: {
          nativeEconUnits: ['char_inv_1', 'char_inv_2'],
          nativeEconBonds: ['investorShip'],
          econDescription: '自带强经济与高弹性外挂位',
          econSlotFlexibility: 'high',
          recommendedEconPlugins: ['visiShip', 'miraShip', 'investShip'],
        },
        ceiling: {
          universalStackers: [],
          supportAmplifiers: [],
          nativeStackingPower: 'low',
          nativeStackingNote: '缺乏高倍率叠层核',
        },
      },
    });

    const highCeilingCard = makeArchetype({
      archetypeId: 'arch_high_ceiling',
      title: '四合院高上限流',
      practicalEval: {
        economy: {
          nativeEconUnits: [],
          nativeEconBonds: [],
          econDescription: '无原生经济且格子紧张',
          econSlotFlexibility: 'low',
          recommendedEconPlugins: ['visiShip', 'miraShip', 'investShip'],
        },
        ceiling: {
          universalStackers: [
            { charId: 'char_4058_pepe', utilization: 'full', note: '双上限叠层' },
          ],
          supportAmplifiers: [
            { charId: 'char_4179_monstr', note: '周围8格上限乘区' },
            { charId: 'char_1045_svash2', note: '银灰上限乘区' },
            { charId: 'char_171_bldsk', note: '白华法琳' },
            { charId: 'char_002_amiya', note: '阿米娅穿上限' },
          ],
          nativeStackingPower: 'high',
          nativeStackingNote: '百层上限',
        },
      },
    });

    const bundle = createMockBundle([highCeilingCard, fastFormCard]);

    const byFormation = recommendArchetypes({
      bundle,
      modeId: 'mode_endless',
      bannedBondIds: [],
      sortBy: 'formation',
    });
    expect(byFormation.playable[0]?.card.archetypeId).toBe('arch_fast_form');
    expect(byFormation.playable[0]!.practical.formation.score).toBeGreaterThan(
      byFormation.playable[1]!.practical.formation.score,
    );

    const byCeiling = recommendArchetypes({
      bundle,
      modeId: 'mode_endless',
      bannedBondIds: [],
      sortBy: 'ceiling',
    });
    expect(byCeiling.playable[0]?.card.archetypeId).toBe('arch_high_ceiling');
    expect(byCeiling.playable[0]!.practical.ceiling.score).toBeGreaterThan(
      byCeiling.playable[1]!.practical.ceiling.score,
    );

    const byBalanced = recommendArchetypes({
      bundle,
      modeId: 'mode_endless',
      bannedBondIds: [],
      sortBy: 'balanced',
    });
    expect(byBalanced.playable).toHaveLength(2);
    for (const r of byBalanced.playable) {
      expect(r.practical.balancedScore).toBeCloseTo(
        0.5 * r.practical.formation.score + 0.5 * r.practical.ceiling.score,
        2,
      );
      expect(r.score.finalScore).toBeCloseTo(
        r.practical.balancedScore * r.score.governanceMultiplier,
        2,
      );
    }
  });

  it('degrades formation when 远见/奇迹/投资人 are banned and degrades ceiling when 佩佩/铃兰/阿米娅 are banned on real bundle', () => {
    const bundle = loadRealBundle();

    // Baseline: no bans
    const baseRes = recommendArchetypes({
      bundle,
      bannedBondIds: [],
    });
    const baseYan = baseRes.playable.find(
      (r) => r.card.archetypeId === 'yan_kjerag_dual_cap',
    );
    expect(baseYan).toBeDefined();
    expect(baseYan!.practical.econPluginsAlive).toEqual(
      expect.arrayContaining(['visiShip', 'miraShip', 'investShip']),
    );
    expect(baseYan!.practical.econPluginsBanned).toEqual([]);
    expect(baseYan!.practical.universalStackersAlive).toContain('char_4058_pepe');
    expect(baseYan!.practical.supportAmplifiersAlive).toContain('char_358_lisa');
    expect(baseYan!.practical.supportAmplifiersAlive).toContain('char_202_demkni');
    expect(baseYan!.practical.supportAmplifiersAlive).toContain('char_4179_monstr');

    // Ban all 3 economy plugins (远见/奇迹/投资人) -> formation drops significantly!
    const econBannedRes = recommendArchetypes({
      bundle,
      bannedBondIds: ['visiShip', 'miraShip', 'investShip'],
    });
    const econBannedYan = econBannedRes.playable.find(
      (r) => r.card.archetypeId === 'yan_kjerag_dual_cap',
    );
    expect(econBannedYan).toBeDefined();
    expect(econBannedYan!.practical.econPluginsAlive).toEqual([]);
    expect(econBannedYan!.practical.econPluginsBanned).toEqual(
      expect.arrayContaining(['visiShip', 'miraShip', 'investShip']),
    );
    expect(econBannedYan!.practical.formation.score).toBeLessThan(
      baseYan!.practical.formation.score - 10,
    );
    expect(
      econBannedYan!.practical.formation.signals.some((s) => s.kind === 'banned'),
    ).toBe(true);

    // Ban sargonShip (佩佩 banned) + siracusaShip (铃兰 banned) + miraShip (阿米娅 banned) -> ceiling drops!
    // Meanwhile 塞雷娅 (emptyShip) & Mon3tr (emptyShip) stay alive because 协防干员 is immune to Ban!
    const ceilingBannedRes = recommendArchetypes({
      bundle,
      bannedBondIds: ['sargonShip', 'siracusaShip', 'miraShip'],
    });
    const ceilingBannedYan = ceilingBannedRes.playable.find(
      (r) => r.card.archetypeId === 'yan_kjerag_dual_cap',
    );
    expect(ceilingBannedYan).toBeDefined();
    expect(ceilingBannedYan!.practical.universalStackersBanned).toContain('char_4058_pepe');
    expect(ceilingBannedYan!.practical.supportAmplifiersBanned).toContain('char_358_lisa');
    expect(ceilingBannedYan!.practical.supportAmplifiersBanned).toContain('char_002_amiya');
    expect(ceilingBannedYan!.practical.supportAmplifiersAlive).toContain('char_202_demkni');
    expect(ceilingBannedYan!.practical.supportAmplifiersAlive).toContain('char_4179_monstr');
    expect(ceilingBannedYan!.practical.ceiling.score).toBeLessThan(
      baseYan!.practical.ceiling.score - 8,
    );
  });
});
