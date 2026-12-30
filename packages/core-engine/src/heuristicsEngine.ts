import type {
  BanSimulationResult,
  HeuristicRecallInput,
  HeuristicRecallResult,
  RecalledHeuristicEntry,
  TacticalHeuristic,
} from '@weishu/shared-types';

function isUnitAlive(banResult: BanSimulationResult, id: string): boolean {
  if (banResult.unitStatuses[id]?.alive === true) {
    return true;
  }
  return (
    banResult.aliveUnitCharIds.includes(id) ||
    banResult.aliveUnitChessIds.includes(id)
  );
}

/**
 * Dual-layer tactical heuristics recall engine.
 * Merges static `bundle.heuristics` with optional `userHeuristics`, strictly filters out
 * entries whose `requiredAliveUnits` or `requiredAliveBonds` are banned under `banResult`,
 * and ranks surviving tactics by relevance to the target archetype / bonds / units.
 */
export function recallHeuristics(input: HeuristicRecallInput): HeuristicRecallResult {
  const {
    bundle,
    banResult,
    archetypeId,
    focusBondIds = [],
    focusUnitIds = [],
    categories,
    stage,
    userHeuristics = [],
    maxResults,
    verifiedOnly = false,
  } = input;

  // Merge bundle heuristics + user heuristics (user overrides same id)
  const mergedMap = new Map<string, TacticalHeuristic>();
  for (const h of bundle.heuristics ?? []) {
    mergedMap.set(h.id, h);
  }
  for (const h of userHeuristics) {
    mergedMap.set(h.id, h);
  }
  const allCandidates = Array.from(mergedMap.values());

  const bannedBondSet = new Set([
    ...banResult.effectiveBannedBondIds,
    ...banResult.modeInactiveBondIds,
  ]);
  const categorySet =
    categories && categories.length > 0 ? new Set(categories) : undefined;

  // Collect implicit bond & unit context from the requested archetype
  const implicitBondSet = new Set<string>();
  const implicitUnitSet = new Set<string>();
  if (archetypeId) {
    const card = bundle.archetypes.find((a) => a.archetypeId === archetypeId);
    if (card) {
      for (const b of [
        ...card.banConstraints.mustAliveBonds,
        ...card.stackingEngine.primaryBonds,
        ...card.stackingEngine.secondaryBonds,
      ]) {
        implicitBondSet.add(b);
      }
      for (const u of [
        ...card.banConstraints.mustAliveUnits,
        ...card.stackingEngine.coreUnits.map((c) => c.charId),
        ...card.terminalCarries.mainCarries,
        ...card.terminalCarries.subCarries,
      ]) {
        implicitUnitSet.add(u);
      }
    }
  }

  const explicitBondSet = new Set(focusBondIds);
  const explicitUnitSet = new Set(focusUnitIds);
  const hasAnyFocus =
    Boolean(archetypeId) || explicitBondSet.size > 0 || explicitUnitSet.size > 0;

  const filteredOutByBanIds: string[] = [];
  const surviving: RecalledHeuristicEntry[] = [];

  for (const h of allCandidates) {
    // 1. Strict Ban-pool survival filter
    const hasBannedBond = h.requiredAliveBonds.some((b) => bannedBondSet.has(b));
    const hasBannedUnit = h.requiredAliveUnits.some((u) => !isUnitAlive(banResult, u));
    if (hasBannedBond || hasBannedUnit) {
      filteredOutByBanIds.push(h.id);
      continue;
    }

    // 2. Optional category / stage / verified filters
    if (categorySet && !categorySet.has(h.category)) {
      continue;
    }
    if (stage && stage !== 'any' && h.stage !== 'any' && h.stage !== stage) {
      continue;
    }
    if (verifiedOnly && !h.verified) {
      continue;
    }

    // 3. Deterministic relevance scoring
    let score = 0;
    const matchedReasons: string[] = [];

    if (archetypeId && h.applicableArchetypeIds.includes(archetypeId)) {
      score += 50;
      matchedReasons.push(`适配流派:${archetypeId}`);
    } else if (h.applicableArchetypeIds.length === 0) {
      score += hasAnyFocus ? 12 : 20;
      matchedReasons.push('全流派通用技巧');
    }

    const hBonds = new Set([...h.requiredAliveBonds, ...h.relatedBondIds]);
    const hUnits = new Set([...h.requiredAliveUnits, ...h.relatedUnitIds]);

    let explicitBondHits = 0;
    let implicitBondHits = 0;
    for (const b of hBonds) {
      if (explicitBondSet.has(b)) {
        explicitBondHits += 1;
      } else if (implicitBondSet.has(b)) {
        implicitBondHits += 1;
      }
    }
    if (explicitBondHits > 0) {
      score += Math.min(explicitBondHits * 18, 45);
      matchedReasons.push(`命中关注盟约×${explicitBondHits}`);
    }
    if (implicitBondHits > 0) {
      score += Math.min(implicitBondHits * 10, 30);
      matchedReasons.push(`关联流派盟约×${implicitBondHits}`);
    }

    let explicitUnitHits = 0;
    let implicitUnitHits = 0;
    for (const u of hUnits) {
      if (explicitUnitSet.has(u)) {
        explicitUnitHits += 1;
      } else if (implicitUnitSet.has(u)) {
        implicitUnitHits += 1;
      }
    }
    if (explicitUnitHits > 0) {
      score += Math.min(explicitUnitHits * 20, 50);
      matchedReasons.push(`命中关注干员×${explicitUnitHits}`);
    }
    if (implicitUnitHits > 0) {
      score += Math.min(implicitUnitHits * 12, 36);
      matchedReasons.push(`关联流派干员×${implicitUnitHits}`);
    }

    if (stage && stage !== 'any' && h.stage === stage) {
      score += 8;
      matchedReasons.push(`匹配阶段:${stage}`);
    }

    if (h.verified) {
      score += 5;
    }
    if (h.origin === 'manual') {
      score += 2;
    }

    // If user specified an explicit focus, keep entries that either matched focus or are global
    if (
      hasAnyFocus &&
      score <= 7 &&
      h.applicableArchetypeIds.length > 0
    ) {
      continue;
    }

    surviving.push({
      heuristic: h,
      relevanceScore: score,
      matchedReasons,
    });
  }

  surviving.sort((a, b) => {
    if (b.relevanceScore !== a.relevanceScore) {
      return b.relevanceScore - a.relevanceScore;
    }
    if (a.heuristic.verified !== b.heuristic.verified) {
      return a.heuristic.verified ? -1 : 1;
    }
    return a.heuristic.id.localeCompare(b.heuristic.id);
  });

  const sliced =
    typeof maxResults === 'number' && maxResults >= 0
      ? surviving.slice(0, maxResults)
      : surviving;

  return {
    items: sliced,
    heuristics: sliced.map((entry) => entry.heuristic),
    totalCandidates: allCandidates.length,
    filteredByBanCount: filteredOutByBanIds.length,
    filteredOutByBanIds,
  };
}
