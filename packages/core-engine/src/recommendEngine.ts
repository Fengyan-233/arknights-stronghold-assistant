import type {
  ArchetypeCard,
  ArchetypeScoreBreakdown,
  BanSimulationResult,
  ForwardRadarResult,
  RecommendedArchetypeResult,
  RecommendInput,
  RecommendResult,
  StrongholdBundle,
  UnitTier,
} from '@weishu/shared-types';
import { simulateBanPool } from './banEngine.js';
import { evaluateRetrievalCandidates } from './searchEngine.js';

const DEFAULT_THEORYCRAFTED_PENALTY = 0.8;
const DEFAULT_NEEDS_REVIEW_PENALTY = 0.85;

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function isUnitAliveById(banResult: BanSimulationResult, id: string): boolean {
  if (banResult.unitStatuses[id]?.alive === true) {
    return true;
  }
  return banResult.aliveUnitCharIds.includes(id);
}

function checkCardHardConstraints(
  card: ArchetypeCard,
  banResult: BanSimulationResult,
): { passed: boolean; missingBonds: string[]; missingUnits: string[] } {
  const bannedBondSet = new Set(banResult.effectiveBannedBondIds);
  const missingBonds = card.banConstraints.mustAliveBonds.filter((b) =>
    bannedBondSet.has(b),
  );
  const missingUnits = card.banConstraints.mustAliveUnits.filter(
    (uId) => !isUnitAliveById(banResult, uId),
  );

  return {
    passed: missingBonds.length === 0 && missingUnits.length === 0,
    missingBonds,
    missingUnits,
  };
}

/**
 * Pure deterministic archetype recommendation & scoring engine (§4.5).
 * Score = 0.35*S_core + 0.20*S_ban_bonus + 0.20*S_stack_cap + 0.15*S_pivot + 0.10*S_freshness
 * multiplied by verificationStatus governance factor (`verified` vs `needs_review` vs `theorycrafted`).
 */
export function recommendArchetypes(input: RecommendInput): RecommendResult {
  const {
    bundle,
    modeId,
    bannedBondIds = [],
    shopLevelL = 6,
    includeTheorycrafted = true,
    includeNeedsReview = true,
    includeDeprecated = false,
    theorycraftedPenalty = DEFAULT_THEORYCRAFTED_PENALTY,
    needsReviewPenalty = DEFAULT_NEEDS_REVIEW_PENALTY,
  } = input;

  const banResult =
    input.banResult ??
    simulateBanPool({
      bundle,
      modeId,
      bannedBondIds,
    });

  const bannedBondSet = new Set(banResult.effectiveBannedBondIds);
  const cardById = new Map<string, ArchetypeCard>();
  const hardCheckCache = new Map<
    string,
    { passed: boolean; missingBonds: string[]; missingUnits: string[] }
  >();

  for (const card of bundle.archetypes) {
    cardById.set(card.archetypeId, card);
    hardCheckCache.set(card.archetypeId, checkCardHardConstraints(card, banResult));
  }

  const playable: RecommendedArchetypeResult[] = [];
  const blocked: RecommendedArchetypeResult[] = [];
  const filteredOut: RecommendResult['filteredOut'] = [];

  for (const card of bundle.archetypes) {
    // Governance filtering switches
    if (!includeDeprecated && card.meta.status === 'deprecated') {
      filteredOut.push({
        archetypeId: card.archetypeId,
        title: card.title,
        reason: 'deprecated_filtered',
      });
      continue;
    }
    if (!includeTheorycrafted && card.verificationStatus === 'theorycrafted') {
      filteredOut.push({
        archetypeId: card.archetypeId,
        title: card.title,
        reason: 'theorycrafted_filtered',
      });
      continue;
    }
    if (
      !includeNeedsReview &&
      (card.verificationStatus === 'needs_review' || card.meta.status === 'needs_review')
    ) {
      filteredOut.push({
        archetypeId: card.archetypeId,
        title: card.title,
        reason: 'needs_review_filtered',
      });
      continue;
    }

    const hard = hardCheckCache.get(card.archetypeId)!;
    const warnings: string[] = [];

    if (card.verificationStatus === 'theorycrafted') {
      warnings.push('理论构筑（尚未经实战核验，已按规则自动降权）');
    } else if (
      card.verificationStatus === 'needs_review' ||
      card.meta.status === 'needs_review'
    ) {
      warnings.push('受热修影响待复核（needs_review），请结合最新补丁确认');
    }
    if (card.pregameRequirements && card.pregameRequirements.length > 0) {
      warnings.push(...card.pregameRequirements.map((req) => `局外门槛：${req}`));
    }

    // Available pivot targets that pass hard constraints under current Bans
    const alivePivotTargets = card.banConstraints.pivotTargets.filter((pivotId) => {
      const check = hardCheckCache.get(pivotId);
      return check ? check.passed : false;
    });

    // 1. S_core (0..100): carries + substitutes + recommended DIY units
    const mainCarries = card.terminalCarries.mainCarries;
    let mainCarryPoints = 0;
    for (const cId of mainCarries) {
      if (isUnitAliveById(banResult, cId)) {
        mainCarryPoints += 1;
      } else {
        const subs = card.terminalCarries.substitutes[cId] ?? [];
        if (subs.some((sId) => isUnitAliveById(banResult, sId))) {
          mainCarryPoints += 0.6;
        }
      }
    }
    const mainCarryRatio =
      mainCarries.length > 0 ? mainCarryPoints / mainCarries.length : 1;

    const subCarries = card.terminalCarries.subCarries;
    const subCarryRatio =
      subCarries.length > 0
        ? subCarries.filter((id) => isUnitAliveById(banResult, id)).length /
          subCarries.length
        : 1;

    const diyUnits = card.startupAndEconomy.recommendedDiyUnits;
    const diyRatio =
      diyUnits.length > 0
        ? diyUnits.filter((id) => isUnitAliveById(banResult, id)).length / diyUnits.length
        : 1;

    const coreScore = clamp(
      (0.55 * mainCarryRatio + 0.25 * subCarryRatio + 0.2 * diyRatio) * 100,
      0,
      100,
    );

    // 2. S_ban_bonus (0..100): favorableBans hit + retrieval convenience (guaranteed/high-prob hits)
    const favBans = card.banConstraints.favorableBans;
    const matchedFavorableBans = favBans.filter((b) => bannedBondSet.has(b));
    const favBanRatio =
      favBans.length > 0 ? matchedFavorableBans.length / favBans.length : 0.4;

    const chains = card.transferAndRetrieval.retrievalChains;
    let retrievalPoints = 0;
    let guaranteedRetrievalHits = 0;

    for (const chain of chains) {
      const anchorUnit = bundle.units.find(
        (u) => u.charId === chain.anchorCharId || u.chessId === chain.anchorCharId,
      );
      if (!anchorUnit || !isUnitAliveById(banResult, anchorUnit.chessId)) {
        continue;
      }
      const lvl = clamp(Math.min(chain.targetLevelL, shopLevelL), 1, 6) as UnitTier;
      const evalRes = evaluateRetrievalCandidates({
        bundle,
        banResult,
        anchorChessId: anchorUnit.chessId,
        shopLevelL: lvl,
        tool: chain.tool,
      });

      const targetProbs = chain.targetCharIds.map((tId) => {
        const match = evalRes.candidates.find(
          (c) => c.unit.charId === tId || c.unit.chessId === tId,
        );
        return match?.probability ?? 0;
      });
      const bestProb = targetProbs.length > 0 ? Math.max(...targetProbs) : 0;
      if (bestProb >= 1 - 1e-9) {
        guaranteedRetrievalHits += 1;
        retrievalPoints += 1;
      } else if (bestProb >= 0.5) {
        retrievalPoints += 0.7;
      } else {
        retrievalPoints += bestProb;
      }
    }
    const retrievalRatio = chains.length > 0 ? retrievalPoints / chains.length : 0.5;
    const banBonusScore = clamp(
      (0.6 * favBanRatio + 0.4 * retrievalRatio) * 100,
      0,
      100,
    );

    // 3. S_stack_cap (0..100): alive stacking core units & primary bonds
    const stackUnits = card.stackingEngine.coreUnits;
    const aliveStackingCoreCount = stackUnits.filter((u) =>
      isUnitAliveById(banResult, u.charId),
    ).length;
    const stackUnitRatio =
      stackUnits.length > 0 ? aliveStackingCoreCount / stackUnits.length : 1;

    const primaryBonds = card.stackingEngine.primaryBonds;
    const primaryBondRatio =
      primaryBonds.length > 0
        ? primaryBonds.filter((b) => !bannedBondSet.has(b)).length / primaryBonds.length
        : 1;

    const stackCapScore = clamp(
      (0.7 * stackUnitRatio + 0.3 * primaryBondRatio) * 100,
      0,
      100,
    );

    // 4. S_pivot (0..100): alive pivot targets
    const declaredPivots = card.banConstraints.pivotTargets;
    const pivotScore =
      declaredPivots.length > 0
        ? clamp((alivePivotTargets.length / declaredPivots.length) * 100, 0, 100)
        : 50;

    // 5. S_freshness (0..100): freshnessWeight & confidence
    const freshnessScore = clamp(
      (0.6 * clamp(card.meta.freshnessWeight, 0, 1) +
        0.4 * clamp(card.meta.confidence, 0, 1)) *
        100,
      0,
      100,
    );

    const rawWeightedScore =
      0.35 * coreScore +
      0.2 * banBonusScore +
      0.2 * stackCapScore +
      0.15 * pivotScore +
      0.1 * freshnessScore;

    let governanceMultiplier = 1;
    if (card.verificationStatus === 'theorycrafted') {
      governanceMultiplier = clamp(theorycraftedPenalty, 0, 1);
    } else if (
      card.verificationStatus === 'needs_review' ||
      card.meta.status === 'needs_review'
    ) {
      governanceMultiplier = clamp(needsReviewPenalty, 0, 1);
    }

    const finalScore = hard.passed ? rawWeightedScore * governanceMultiplier : 0;

    const score: ArchetypeScoreBreakdown = {
      coreScore: round2(coreScore),
      banBonusScore: round2(banBonusScore),
      stackCapScore: round2(stackCapScore),
      pivotScore: round2(pivotScore),
      freshnessScore: round2(freshnessScore),
      rawWeightedScore: round2(rawWeightedScore),
      governanceMultiplier,
      finalScore: round2(finalScore),
      matchedFavorableBans,
      guaranteedRetrievalHits,
      aliveStackingCoreCount,
      totalStackingCoreCount: stackUnits.length,
      alivePivotTargets,
    };

    const rec: RecommendedArchetypeResult = {
      card,
      status: hard.passed ? 'playable' : 'blocked',
      verificationBadge: card.verificationStatus,
      score,
      missingBonds: hard.missingBonds,
      missingUnits: hard.missingUnits,
      availablePivotTargets: alivePivotTargets,
      warnings,
    };

    if (hard.passed) {
      playable.push(rec);
    } else {
      blocked.push(rec);
    }
  }

  playable.sort((a, b) => {
    if (Math.abs(b.score.finalScore - a.score.finalScore) > 1e-9) {
      return b.score.finalScore - a.score.finalScore;
    }
    if (a.verificationBadge !== b.verificationBadge) {
      const rank = { verified: 0, needs_review: 1, theorycrafted: 2 };
      return rank[a.verificationBadge] - rank[b.verificationBadge];
    }
    return a.card.archetypeId.localeCompare(b.card.archetypeId);
  });

  return {
    banResult,
    playable,
    blocked,
    filteredOut,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Compact deterministic match context packer (§4.5.2) for optional user-triggered AI deep chat.
 * Pure local function (zero network calls); caps output concisely for <= 2.5K tokens.
 */
export function packDeterministicContext(params: {
  bundle: StrongholdBundle;
  recommendations: RecommendResult;
  radar?: ForwardRadarResult;
  maxArchetypes?: number;
  maxGuaranteedOpps?: number;
}): Record<string, unknown> {
  const {
    bundle,
    recommendations,
    radar,
    maxArchetypes = 3,
    maxGuaranteedOpps = 8,
  } = params;
  const { banResult } = recommendations;

  return {
    patch: `${bundle.manifest.seasonId}:${bundle.manifest.patchVersion}`,
    mode: banResult.modeName ?? banResult.modeId ?? 'custom',
    bannedBonds: banResult.effectiveBannedBondIds,
    aliveBonds: banResult.aliveBondIds,
    tierCompression: Object.fromEntries(
      ([1, 2, 3, 4, 5, 6] as const).map((t) => [
        `T${t}`,
        `${banResult.tierStats[t].aliveVisibleShopUnits}/${banResult.tierStats[t].totalVisibleShopUnits}`,
      ]),
    ),
    topArchetypes: recommendations.playable.slice(0, maxArchetypes).map((r) => ({
      id: r.card.archetypeId,
      title: r.card.title,
      badge: r.verificationBadge,
      score: r.score.finalScore,
      matchedFavorableBans: r.score.matchedFavorableBans,
      pivots: r.availablePivotTargets,
    })),
    guaranteedRetrievals: (radar?.guaranteed ?? [])
      .slice(0, maxGuaranteedOpps)
      .map((o) => ({
        anchor: o.anchor.name,
        target: o.target.name,
        level: o.shopLevelL,
        tool: o.tool,
        emptyFallback: o.isEmptySetFallback,
      })),
  };
}
