import fs from 'node:fs';
import path from 'node:path';
import type { StrongholdBundle, TacticalHeuristic } from '@weishu/shared-types';
import { describe, expect, it } from 'vitest';
import { simulateBanPool } from '../src/banEngine.js';
import { recallHeuristics } from '../src/heuristicsEngine.js';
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

describe('heuristicsEngine (Dual-Layer Tactical Heuristics Recall & Ban Filtering)', () => {
  it('strictly filters out heuristics whose requiredAliveUnits or requiredAliveBonds are banned', () => {
    const bundle = loadRealBundle();
    expect((bundle.heuristics ?? []).length).toBeGreaterThanOrEqual(15);

    // Ban sargonShip (佩佩/异客 banned) and siracusaShip (铃兰 banned) and visiShip (远见 banned)
    const banResult = simulateBanPool({
      bundle,
      bannedBondIds: ['sargonShip', 'siracusaShip', 'visiShip'],
    });

    const recalled = recallHeuristics({
      bundle,
      banResult,
    });

    const survivingIds = new Set(recalled.heuristics.map((h) => h.id));
    expect(recalled.filteredByBanCount).toBeGreaterThan(0);

    // Must be filtered out
    expect(survivingIds.has('h_borrow_pepe_svash2_qiubai')).toBe(false);
    expect(survivingIds.has('h_borrow_pepe_universal_back_stacker')).toBe(false);
    expect(survivingIds.has('h_cross_lisa_aim_qiubai')).toBe(false);
    expect(survivingIds.has('h_econ_visi_plugin')).toBe(false);
    expect(survivingIds.has('h_anti_passenger_not_stacker')).toBe(false);

    // Must survive (Mon3tr/塞雷娅 immune, 炎谢仇白纯核存活, 转职第一盟约通用规则存活)
    expect(survivingIds.has('h_cross_mon3tr_around8_cap')).toBe(true);
    expect(survivingIds.has('h_cross_saria_copy_taraxa_dusk')).toBe(true);
    expect(survivingIds.has('h_pivot_sargon_banned_yan_kjerag')).toBe(true);
    expect(survivingIds.has('h_anti_transfer_keeps_first_bond')).toBe(true);
  });

  it('ranks heuristics by archetype, bond, unit, and category relevance', () => {
    const bundle = loadRealBundle();
    const banResult = simulateBanPool({
      bundle,
      bannedBondIds: [],
    });

    const yanRecall = recallHeuristics({
      bundle,
      banResult,
      archetypeId: 'yan_kjerag_dual_cap',
      focusUnitIds: ['char_4082_qiubai'],
      maxResults: 8,
    });

    expect(yanRecall.heuristics.length).toBeGreaterThan(0);
    expect(yanRecall.heuristics.length).toBeLessThanOrEqual(8);
    // Top results should directly involve 仇白 / yan_kjerag_dual_cap
    const top3Ids = yanRecall.heuristics.slice(0, 3).map((h) => h.id);
    expect(
      top3Ids.some(
        (id) =>
          id === 'h_borrow_pepe_svash2_qiubai' ||
          id === 'h_cross_lisa_aim_qiubai' ||
          id === 'h_pivot_sargon_banned_yan_kjerag',
      ),
    ).toBe(true);

    // Category filter: only economy_plugin
    const econOnly = recallHeuristics({
      bundle,
      banResult,
      categories: ['economy_plugin'],
    });
    expect(econOnly.heuristics.length).toBeGreaterThanOrEqual(3);
    expect(econOnly.heuristics.every((h) => h.category === 'economy_plugin')).toBe(true);
  });

  it('merges userHeuristics with bundle.heuristics and still enforces Ban filtering on user entries', () => {
    const bundle = loadRealBundle();
    const userAlive: TacticalHeuristic = {
      id: 'user_custom_mon3tr_tip',
      category: 'cross_bond_aim',
      title: '自定义：Mon3tr 终局保底站位',
      summary: '自定义笔记：任何局都能放Mon3tr吃周围8格上限。',
      detail: '用户自定义经验条目，应与内置知识库合并召回。',
      requiredAliveUnits: ['char_4179_monstr'],
      requiredAliveBonds: [],
      relatedUnitIds: ['char_4179_monstr'],
      relatedBondIds: ['emptyShip'],
      applicableArchetypeIds: ['yan_kjerag_dual_cap'],
      stage: 'late',
      origin: 'ai_discovered',
      verified: false,
    };

    const userBanned: TacticalHeuristic = {
      id: 'user_custom_pepe_tip',
      category: 'borrowed_stacker',
      title: '自定义：佩佩借核笔记',
      summary: '萨尔贡被Ban时该条用户笔记也必须被Ban过滤。',
      detail: '测试用户层条目同样受 Ban 过滤。',
      requiredAliveUnits: ['char_4058_pepe'],
      requiredAliveBonds: ['sargonShip'],
      relatedUnitIds: ['char_4058_pepe'],
      relatedBondIds: ['sargonShip'],
      applicableArchetypeIds: ['yan_kjerag_dual_cap'],
      stage: 'mid',
      origin: 'ai_discovered',
      verified: false,
    };

    const banResult = simulateBanPool({
      bundle,
      bannedBondIds: ['sargonShip'],
    });

    const recalled = recallHeuristics({
      bundle,
      banResult,
      archetypeId: 'yan_kjerag_dual_cap',
      userHeuristics: [userAlive, userBanned],
    });

    const ids = recalled.heuristics.map((h) => h.id);
    expect(ids).toContain('user_custom_mon3tr_tip');
    expect(ids).not.toContain('user_custom_pepe_tip');
    expect(recalled.filteredOutByBanIds).toContain('user_custom_pepe_tip');
  });

  it('injects compact Ban-filtered tacticalHeuristics into packDeterministicContext', () => {
    const bundle = loadRealBundle();
    const recommendations = recommendArchetypes({
      bundle,
      bannedBondIds: ['sargonShip', 'visiShip'],
    });

    const ctx = packDeterministicContext({
      bundle,
      recommendations,
      maxHeuristics: 5,
    });

    const packedHeuristics = ctx['tacticalHeuristics'] as Array<{
      id: string;
      category: string;
      title: string;
      summary: string;
    }>;
    expect(Array.isArray(packedHeuristics)).toBe(true);
    expect(packedHeuristics.length).toBeGreaterThan(0);
    expect(packedHeuristics.length).toBeLessThanOrEqual(5);
    // Must not leak banned sargonShip / visiShip heuristics
    expect(packedHeuristics.some((h) => h.id === 'h_econ_visi_plugin')).toBe(false);
    expect(packedHeuristics.some((h) => h.id === 'h_borrow_pepe_svash2_qiubai')).toBe(
      false,
    );
    // Serialized payload remains compact (well under 2.5K tokens)
    const jsonLength = JSON.stringify(ctx).length;
    expect(jsonLength).toBeLessThan(6000);
  });
});
