import type {
  BanSimulationResult,
  CandidateEvaluationInput,
  CandidateEvaluationResult,
  CandidateProbabilityEntry,
  ForwardRadarInput,
  ForwardRadarResult,
  MatchPoolSnapshot,
  OperatorExclusiveRule,
  PoolWeightProvider,
  RetrievalChainPath,
  RetrievalChainStep,
  RetrievalOpportunity,
  ReverseSearchInput,
  ReverseSearchResult,
  SearchToolType,
  StrongholdBundle,
  UnitDef,
  UnitTier,
} from '@weishu/shared-types';
import { getUnitFirstBondId } from './banEngine.js';

const ALL_TIERS: readonly UnitTier[] = [1, 2, 3, 4, 5, 6];

const TOOL_COST_PENALTY: Record<SearchToolType, number> = {
  comm_device: 0.15,
  pager_module: 0.25,
  hr_record: 0.35,
  beacon: 0.35,
  mimic: 0.4,
  operator_exclusive: 0.2,
};

/**
 * Default uniform sampling weight provider (every candidate has weight 1).
 */
export const UniformPoolWeightProvider: PoolWeightProvider = {
  mode: 'uniform',
  getUnitWeight(): number {
    return 1;
  },
};

/**
 * Remaining-copies weight provider for future/optional shop economy integration.
 */
export const RemainingCopiesWeightProvider: PoolWeightProvider = {
  mode: 'remaining_copies',
  getUnitWeight(chessId: string, context?: MatchPoolSnapshot): number {
    if (!context) {
      return 1;
    }
    const owned = context.knownOwnedCopies[chessId] ?? 0;
    // Fallback when tier is unknown externally: caller may wrap with bundle lookup.
    // Default baseline of 16 copies if unmapped.
    const multiplier = context.playMode === 'coop' ? 2 : 1;
    return Math.max(0, 16 * multiplier - owned);
  },
};

/**
 * Create a bundle-aware RemainingCopiesWeightProvider that reads exact tier copy limits.
 */
export function createRemainingCopiesWeightProvider(
  bundle: StrongholdBundle,
): PoolWeightProvider {
  const unitByChessId = new Map<string, UnitDef>();
  for (const u of bundle.units) {
    unitByChessId.set(u.chessId, u);
  }
  return {
    mode: 'remaining_copies',
    getUnitWeight(chessId: string, context?: MatchPoolSnapshot): number {
      if (!context) {
        return 1;
      }
      const unit = unitByChessId.get(chessId);
      if (!unit) {
        return 0;
      }
      const baseLimit = context.tierCopiesLimit[unit.tier] ?? 16;
      const totalCopies = baseLimit * (context.playMode === 'coop' ? 2 : 1);
      const owned = context.knownOwnedCopies[chessId] ?? 0;
      return Math.max(0, totalCopies - owned);
    },
  };
}

/**
 * Built-in V3_1_1 verified operator-exclusive retrieval rules (§4.4.1).
 */
export const BUILTIN_OPERATOR_EXCLUSIVE_RULES: readonly OperatorExclusiveRule[] = [
  {
    operatorCharId: 'char_474_glady',
    operatorName: '歌蕾蒂娅',
    ruleName: '歌蕾蒂娅专属检索（深海猎人4人固定池）',
    kind: 'fixed_pool',
    poolUnitNames: ['幽灵鲨', '安哲拉', '深巡', '斯卡蒂'],
  },
  {
    operatorCharId: 'char_206_gnosis',
    operatorName: '灵知',
    ruleName: '灵知专属特刷（必出谢拉格）',
    kind: 'bond_refresh',
    targetBondId: 'kjeragShip',
  },
  {
    operatorName: '吉星',
    ruleName: '吉星专属特招（白1阶 / 金5阶）',
    kind: 'fixed_tier',
    fixedTierNormal: 1,
    fixedTierElite: 5,
  },
];

function getEligiblePool(banResult: BanSimulationResult): UnitDef[] {
  return banResult.aliveUnits.filter(
    (u) => !u.isSpecialPolicyUnit && !u.isHidden && !u.isDiySlot,
  );
}

/**
 * Compute exact inclusion probabilities when drawing `k` distinct items without replacement
 * under arbitrary positive weights (exact sequential draw for k <= 3, uniform shortcut when equal).
 */
function computeDrawWithoutReplacementProbs(
  candidates: readonly UnitDef[],
  weights: readonly number[],
  k: number,
  isUniform: boolean,
): number[] {
  const n = candidates.length;
  if (n === 0 || k <= 0) {
    return [];
  }
  if (k >= n) {
    return candidates.map((_, idx) => ((weights[idx] ?? 0) > 0 ? 1 : 0));
  }
  if (isUniform) {
    const p = Math.min(1, k / n);
    return candidates.map(() => p);
  }

  const totalW = weights.reduce((a, b) => a + Math.max(0, b), 0);
  if (totalW <= 0) {
    return candidates.map(() => 0);
  }

  if (k === 1) {
    return weights.map((w) => Math.max(0, w) / totalW);
  }

  if (k === 2) {
    // P(i in 2 draws) = P(i on draw 1) + sum_{j != i} P(j on draw 1) * P(i on draw 2 | j)
    return weights.map((wi, i) => {
      if (wi <= 0) return 0;
      let prob = wi / totalW;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const wj = weights[j] ?? 0;
        if (wj <= 0) continue;
        const rem = totalW - wj;
        if (rem > 0) {
          prob += (wj / totalW) * (wi / rem);
        }
      }
      return Math.min(1, prob);
    });
  }

  // Exact k = 3 sequential draw without replacement (O(n^2) per item for small candidate pools,
  // fast O(n^3) worst case for n <= 40; fallback to Wallenius approximation if n > 40).
  if (k === 3 && n <= 40) {
    return weights.map((wi, i) => {
      if (wi <= 0) return 0;
      let prob = wi / totalW; // Draw 1
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const wj = weights[j] ?? 0;
        if (wj <= 0) continue;
        const rem1 = totalW - wj;
        if (rem1 <= 0) continue;
        const pJ = wj / totalW;
        // Draw 2 hits i
        prob += pJ * (wi / rem1);
        // Draw 2 hits m != i,j and Draw 3 hits i
        for (let m = 0; m < n; m++) {
          if (m === i || m === j) continue;
          const wm = weights[m] ?? 0;
          if (wm <= 0) continue;
          const rem2 = rem1 - wm;
          if (rem2 > 0) {
            prob += pJ * (wm / rem1) * (wi / rem2);
          }
        }
      }
      return Math.min(1, prob);
    });
  }

  // Smooth fallback for large weighted pools
  return weights.map((wi) => Math.min(1, 1 - Math.pow(1 - Math.max(0, wi) / totalW, k)));
}

/**
 * Build first-bond candidate set C(u, L, Ban) (§4.4.2):
 *   C(u, L, Ban) = { x in U_alive | firstBondId(u) in bonds(x), tier(x) <= L, !special, x != u }
 */
export function buildFirstBondCandidates(
  banResult: BanSimulationResult,
  anchor: UnitDef,
  shopLevelL: UnitTier,
  options?: { includeSelf?: boolean; eligiblePool?: readonly UnitDef[] },
): UnitDef[] {
  const firstBondId = getUnitFirstBondId(anchor);
  if (!firstBondId) {
    return [];
  }
  const pool = options?.eligiblePool ?? getEligiblePool(banResult);
  const includeSelf = options?.includeSelf === true;

  return pool.filter(
    (x) =>
      x.tier <= shopLevelL &&
      x.bondIds.includes(firstBondId) &&
      (includeSelf || x.chessId !== anchor.chessId),
  );
}

function findExclusiveRuleForAnchor(
  anchor: UnitDef,
  customRules?: readonly OperatorExclusiveRule[],
): OperatorExclusiveRule | undefined {
  const allRules = [...(customRules ?? []), ...BUILTIN_OPERATOR_EXCLUSIVE_RULES];
  return allRules.find(
    (r) =>
      (r.operatorCharId && r.operatorCharId === anchor.charId) ||
      r.operatorName === anchor.name,
  );
}

/**
 * Evaluate exact candidates and probabilities for a single (anchor, level L, tool) action (§4.4).
 */
export function evaluateRetrievalCandidates(
  input: CandidateEvaluationInput,
): CandidateEvaluationResult {
  const {
    bundle,
    banResult,
    anchorChessId,
    shopLevelL,
    tool,
    isUpgraded = false,
    ownedCopies = 1,
    anchorRank = 'normal',
    weightProvider = UniformPoolWeightProvider,
    poolSnapshot,
    customExclusiveRules,
  } = input;

  const anchor = bundle.units.find(
    (u) => u.chessId === anchorChessId || u.charId === anchorChessId,
  );
  if (!anchor) {
    throw new Error(`Anchor unit not found in bundle: ${anchorChessId}`);
  }

  const firstBondId = getUnitFirstBondId(anchor);
  const eligiblePool = getEligiblePool(banResult);
  const isUniform = weightProvider.mode === 'uniform';

  const makeEntries = (
    units: readonly UnitDef[],
    drawCount: number,
    withUpgradedComm = false,
  ): CandidateProbabilityEntry[] => {
    const weights = units.map((u) => weightProvider.getUnitWeight(u.chessId, poolSnapshot));
    const probs = computeDrawWithoutReplacementProbs(units, weights, drawCount, isUniform);
    const upgradedProbs = withUpgradedComm
      ? computeDrawWithoutReplacementProbs(units, weights, Math.min(2, units.length), isUniform)
      : undefined;

    return units.map((u, idx) => ({
      unit: u,
      probability: probs[idx] ?? 0,
      upgradedProbability: upgradedProbs ? upgradedProbs[idx] : undefined,
      weight: weights[idx] ?? 0,
    }));
  };

  if (tool === 'comm_device') {
    const candidates = buildFirstBondCandidates(banResult, anchor, shopLevelL, {
      includeSelf: false,
      eligiblePool,
    });

    // Official hidden empty-set fallback: if C = ∅, 100% returns anchor's own card!
    if (candidates.length === 0) {
      const selfWeight = weightProvider.getUnitWeight(anchor.chessId, poolSnapshot);
      const entry: CandidateProbabilityEntry = {
        unit: anchor,
        probability: 1,
        upgradedProbability: 1,
        weight: selfWeight,
      };
      return {
        anchor,
        firstBondId,
        shopLevelL,
        tool,
        candidateCount: 0,
        candidates: [entry],
        isEmptySetFallback: true,
        isMimicGuaranteed: false,
        guaranteedTargets: [anchor],
        note: `候选池 C=∅，触发简易通讯机隐藏空集规则：100% 回退返回同名干员【${anchor.name}】${isUpgraded ? '×2（直接合精锐）' : ''}`,
      };
    }

    const entries = makeEntries(candidates, isUpgraded ? 2 : 1, true);
    const guaranteedTargets = entries
      .filter((e) => e.probability >= 1 - 1e-9)
      .map((e) => e.unit);

    return {
      anchor,
      firstBondId,
      shopLevelL,
      tool,
      candidateCount: candidates.length,
      candidates: entries,
      isEmptySetFallback: false,
      isMimicGuaranteed: false,
      guaranteedTargets,
    };
  }

  if (tool === 'pager_module') {
    const candidates = buildFirstBondCandidates(banResult, anchor, shopLevelL, {
      includeSelf: false,
      eligiblePool,
    });

    if (candidates.length === 0) {
      return {
        anchor,
        firstBondId,
        shopLevelL,
        tool,
        candidateCount: 0,
        candidates: [],
        isEmptySetFallback: false,
        isMimicGuaranteed: false,
        guaranteedTargets: [],
        note: '当前等级下该第一盟约无可用非自身候选干员',
      };
    }

    const entries = makeEntries(candidates, 3);
    const guaranteedTargets = entries
      .filter((e) => e.probability >= 1 - 1e-9)
      .map((e) => e.unit);

    return {
      anchor,
      firstBondId,
      shopLevelL,
      tool,
      candidateCount: candidates.length,
      candidates: entries,
      isEmptySetFallback: false,
      isMimicGuaranteed: false,
      guaranteedTargets,
      note:
        candidates.length <= 3
          ? `候选池 |C|=${candidates.length} ≤ 3，寻呼模块 3 选 1 实现 100% 必出`
          : undefined,
    };
  }

  if (tool === 'hr_record') {
    const candidates = buildFirstBondCandidates(banResult, anchor, shopLevelL, {
      includeSelf: true,
      eligiblePool,
    });
    const entries = makeEntries(candidates, 1);
    const guaranteedTargets = entries
      .filter((e) => e.probability >= 1 - 1e-9)
      .map((e) => e.unit);

    return {
      anchor,
      firstBondId,
      shopLevelL,
      tool,
      candidateCount: candidates.length,
      candidates: entries,
      isEmptySetFallback: false,
      isMimicGuaranteed: false,
      guaranteedTargets,
      note: '人事部记录：特刷优先出现同第一盟约且等阶 ≤ L 的干员',
    };
  }

  if (tool === 'beacon') {
    const candidates = eligiblePool.filter(
      (x) => x.tier === anchor.tier && x.chessId !== anchor.chessId,
    );
    const entries = makeEntries(candidates, 2);
    const guaranteedTargets = entries
      .filter((e) => e.probability >= 1 - 1e-9)
      .map((e) => e.unit);

    return {
      anchor,
      firstBondId,
      shopLevelL,
      tool,
      candidateCount: candidates.length,
      candidates: entries,
      isEmptySetFallback: false,
      isMimicGuaranteed: false,
      guaranteedTargets,
      note:
        candidates.length > 0 && candidates.length <= 2
          ? `同 ${anchor.tier} 阶候选池 |C|=${candidates.length} ≤ 2，信标 2 选 1 必出`
          : undefined,
    };
  }

  if (tool === 'mimic') {
    if (ownedCopies >= 2) {
      const selfWeight = weightProvider.getUnitWeight(anchor.chessId, poolSnapshot);
      return {
        anchor,
        firstBondId,
        shopLevelL,
        tool,
        candidateCount: 1,
        candidates: [{ unit: anchor, probability: 1, weight: selfWeight }],
        isEmptySetFallback: false,
        isMimicGuaranteed: true,
        guaranteedTargets: [anchor],
        note: `已持有 ${ownedCopies} 张【${anchor.name}】初始卡（≥2），拟态物质 100% 复制第 3 张合精锐`,
      };
    }

    const candidates = eligiblePool.filter((x) => x.tier === anchor.tier);
    const entries = makeEntries(candidates, 1);
    const guaranteedTargets = entries
      .filter((e) => e.probability >= 1 - 1e-9)
      .map((e) => e.unit);

    return {
      anchor,
      firstBondId,
      shopLevelL,
      tool,
      candidateCount: candidates.length,
      candidates: entries,
      isEmptySetFallback: false,
      isMimicGuaranteed: false,
      guaranteedTargets,
      note: `持有不足 2 张，拟态物质退化为随机同 ${anchor.tier} 阶干员`,
    };
  }

  // operator_exclusive
  const rule = findExclusiveRuleForAnchor(anchor, customExclusiveRules);
  if (!rule) {
    return {
      anchor,
      firstBondId,
      shopLevelL,
      tool,
      candidateCount: 0,
      candidates: [],
      isEmptySetFallback: false,
      isMimicGuaranteed: false,
      guaranteedTargets: [],
      note: `干员【${anchor.name}】无专属定向检索池`,
    };
  }

  let candidates: UnitDef[] = [];
  if (rule.kind === 'fixed_pool') {
    const nameSet = new Set(rule.poolUnitNames ?? []);
    const charIdSet = new Set(rule.poolCharIds ?? []);
    candidates = eligiblePool.filter(
      (u) => nameSet.has(u.name) || charIdSet.has(u.charId),
    );
  } else if (rule.kind === 'bond_refresh' && rule.targetBondId) {
    candidates = eligiblePool.filter(
      (u) => u.tier <= shopLevelL && u.bondIds.includes(rule.targetBondId!),
    );
  } else if (rule.kind === 'fixed_tier') {
    const targetTier =
      anchorRank === 'elite'
        ? (rule.fixedTierElite ?? 5)
        : (rule.fixedTierNormal ?? 1);
    candidates = eligiblePool.filter((u) => u.tier === targetTier);
  }

  const entries = makeEntries(candidates, 1);
  const guaranteedTargets = entries
    .filter((e) => e.probability >= 1 - 1e-9)
    .map((e) => e.unit);

  return {
    anchor,
    firstBondId,
    shopLevelL,
    tool,
    candidateCount: candidates.length,
    candidates: entries,
    isEmptySetFallback: false,
    isMimicGuaranteed: false,
    guaranteedTargets,
    note: rule.ruleName,
  };
}

/**
 * Forward full-pool opportunity radar (§4.4.3).
 * Scans alive anchors × shop levels × retrieval tools to auto-discover
 * 100% guaranteed locks and high-probability golden windows.
 */
export function scanRetrievalOpportunities(
  input: ForwardRadarInput,
): ForwardRadarResult {
  const {
    bundle,
    banResult,
    levels = [...ALL_TIERS],
    tools = ['comm_device', 'pager_module', 'beacon', 'operator_exclusive'],
    highProbThreshold = 0.5,
    weightProvider = UniformPoolWeightProvider,
    poolSnapshot,
    customExclusiveRules,
  } = input;

  const eligiblePool = getEligiblePool(banResult);
  const guaranteed: RetrievalOpportunity[] = [];
  const highProbability: RetrievalOpportunity[] = [];
  let totalScannedEvaluations = 0;

  // Deduplicate beacon (independent of shopLevelL once L >= anchor.tier)
  const seenKey = new Set<string>();

  for (const anchor of eligiblePool) {
    for (const tool of tools) {
      if (tool === 'operator_exclusive') {
        if (!findExclusiveRuleForAnchor(anchor, customExclusiveRules)) {
          continue;
        }
      }

      const targetLevels: UnitTier[] =
        tool === 'beacon'
          ? [anchor.tier]
          : levels.filter((lvl) => lvl >= anchor.tier);

      for (const shopLevelL of targetLevels) {
        totalScannedEvaluations += 1;
        const evalRes = evaluateRetrievalCandidates({
          bundle,
          banResult,
          anchorChessId: anchor.chessId,
          shopLevelL,
          tool,
          weightProvider,
          poolSnapshot,
          customExclusiveRules,
        });

        const candUnits = evalRes.candidates.map((c) => c.unit);
        for (const entry of evalRes.candidates) {
          if (entry.probability < highProbThreshold) {
            continue;
          }
          const isGuaranteed = entry.probability >= 1 - 1e-9;
          const dedupId = `${anchor.chessId}|${entry.unit.chessId}|${tool}|${shopLevelL}`;
          if (seenKey.has(dedupId)) {
            continue;
          }
          seenKey.add(dedupId);

          const opp: RetrievalOpportunity = {
            anchor,
            firstBondId: evalRes.firstBondId,
            target: entry.unit,
            shopLevelL,
            tool,
            probability: entry.probability,
            candidateCount: evalRes.candidateCount,
            candidates: candUnits,
            isGuaranteed,
            isEmptySetFallback: evalRes.isEmptySetFallback,
            note: evalRes.note,
          };

          if (isGuaranteed) {
            guaranteed.push(opp);
          } else {
            highProbability.push(opp);
          }
        }
      }
    }
  }

  const sortOpps = (a: RetrievalOpportunity, b: RetrievalOpportunity) => {
    if (Math.abs(b.probability - a.probability) > 1e-9) {
      return b.probability - a.probability;
    }
    if (b.target.tier !== a.target.tier) {
      return b.target.tier - a.target.tier;
    }
    if (a.shopLevelL !== b.shopLevelL) {
      return a.shopLevelL - b.shopLevelL;
    }
    return a.anchor.tier - b.anchor.tier;
  };

  guaranteed.sort(sortOpps);
  highProbability.sort(sortOpps);

  return {
    guaranteed,
    highProbability,
    totalScannedEvaluations,
  };
}

interface ReverseEdge {
  anchor: UnitDef;
  firstBondId?: string;
  target: UnitDef;
  shopLevelL: UnitTier;
  tool: SearchToolType;
  probability: number;
  candidateCount: number;
  candidates: UnitDef[];
  isEmptySetFallback: boolean;
  stepCost: number;
  note?: string;
}

/**
 * Reverse target lookup & multi-step chained retrieval planner (§4.4.3).
 * Uses cycle-free backward Beam Search (depth <= 3) over U_alive with
 * -ln(P_step) + toolPenalty weighting and monotonic shop level progression.
 */
export function findReverseRetrievalPaths(
  input: ReverseSearchInput,
): ReverseSearchResult {
  const {
    bundle,
    banResult,
    targetId,
    maxLevelL = 6,
    minLevelL = 1,
    maxSteps = 3,
    tools = ['comm_device', 'pager_module', 'beacon', 'operator_exclusive'],
    beamWidth = 24,
    maxResults = 30,
    weightProvider = UniformPoolWeightProvider,
    poolSnapshot,
    economyEstimator,
    customExclusiveRules,
  } = input;

  const target = bundle.units.find(
    (u) => u.chessId === targetId || u.charId === targetId,
  );
  if (!target) {
    return {
      target: undefined,
      targetAlive: false,
      singleStepPaths: [],
      multiStepPaths: [],
      allPaths: [],
    };
  }

  const targetAlive = banResult.unitStatuses[target.chessId]?.alive === true;
  if (!targetAlive) {
    return {
      target,
      targetAlive: false,
      singleStepPaths: [],
      multiStepPaths: [],
      allPaths: [],
    };
  }

  const eligiblePool = getEligiblePool(banResult);
  const clampedMaxSteps = Math.min(3, Math.max(1, maxSteps));
  const validLevels = ALL_TIERS.filter((l) => l >= minLevelL && l <= maxLevelL);

  // Build reverse incoming edge index: targetChessId -> ReverseEdge[]
  // For each (anchor, target, tool), keep the best level L (highest prob, tie-break lowest L).
  const bestEdgeByKey = new Map<string, ReverseEdge>();

  for (const anchor of eligiblePool) {
    if (anchor.tier > maxLevelL) {
      continue;
    }

    for (const tool of tools) {
      if (tool === 'operator_exclusive' && !findExclusiveRuleForAnchor(anchor, customExclusiveRules)) {
        continue;
      }

      const candidateLevels: UnitTier[] =
        tool === 'beacon'
          ? anchor.tier >= minLevelL && anchor.tier <= maxLevelL
            ? [anchor.tier]
            : []
          : validLevels.filter((l) => l >= anchor.tier);

      for (const shopLevelL of candidateLevels) {
        const evalRes = evaluateRetrievalCandidates({
          bundle,
          banResult,
          anchorChessId: anchor.chessId,
          shopLevelL,
          tool,
          weightProvider,
          poolSnapshot,
          customExclusiveRules,
        });

        const candUnits = evalRes.candidates.map((c) => c.unit);
        for (const entry of evalRes.candidates) {
          if (entry.probability <= 0) {
            continue;
          }
          const edgeKey = `${anchor.chessId}|${entry.unit.chessId}|${tool}`;
          const stepCost =
            -Math.log(Math.max(1e-9, entry.probability)) + (TOOL_COST_PENALTY[tool] ?? 0.3);

          const candidateEdge: ReverseEdge = {
            anchor,
            firstBondId: evalRes.firstBondId,
            target: entry.unit,
            shopLevelL,
            tool,
            probability: entry.probability,
            candidateCount: evalRes.candidateCount,
            candidates: candUnits,
            isEmptySetFallback: evalRes.isEmptySetFallback,
            stepCost,
            note: evalRes.note,
          };

          const existing = bestEdgeByKey.get(edgeKey);
          if (
            !existing ||
            candidateEdge.probability > existing.probability + 1e-9 ||
            (Math.abs(candidateEdge.probability - existing.probability) <= 1e-9 &&
              candidateEdge.shopLevelL < existing.shopLevelL)
          ) {
            bestEdgeByKey.set(edgeKey, candidateEdge);
          }
        }
      }
    }
  }

  const incomingByTarget = new Map<string, ReverseEdge[]>();
  for (const edge of bestEdgeByKey.values()) {
    const list = incomingByTarget.get(edge.target.chessId);
    if (list) {
      list.push(edge);
    } else {
      incomingByTarget.set(edge.target.chessId, [edge]);
    }
  }
  for (const list of incomingByTarget.values()) {
    list.sort((a, b) => a.stepCost - b.stepCost);
  }

  // Backward beam search from `target`
  interface BackwardState {
    /** Edges stored in reverse order: [lastStep, ..., firstStep]. */
    edgesReversed: ReverseEdge[];
    currentAnchor: UnitDef;
    maxAllowedPrevLevel: UnitTier;
    visitedChessIds: Set<string>;
    combinedProb: number;
    totalCost: number;
  }

  const singleStepPaths: RetrievalChainPath[] = [];
  const multiStepPaths: RetrievalChainPath[] = [];

  const toChainPath = (edgesReversed: ReverseEdge[], combinedProb: number, totalCost: number): RetrievalChainPath => {
    const forwardEdges = [...edgesReversed].reverse();
    const steps: RetrievalChainStep[] = forwardEdges.map((e, idx) => ({
      stepIndex: idx + 1,
      anchor: e.anchor,
      firstBondId: e.firstBondId,
      target: e.target,
      shopLevelL: e.shopLevelL,
      tool: e.tool,
      probability: e.probability,
      candidateCount: e.candidateCount,
      candidates: e.candidates,
      isEmptySetFallback: e.isEmptySetFallback,
      note: e.note,
    }));

    const estimatedGoldCost =
      economyEstimator && poolSnapshot
        ? economyEstimator.estimateChainExpectedGold(
            steps.map((s) => s.target.chessId),
            poolSnapshot,
          )
        : undefined;

    return {
      steps,
      combinedProbability: combinedProb,
      scoreCost: totalCost,
      isGuaranteed: combinedProb >= 1 - 1e-9,
      estimatedGoldCost,
    };
  };

  // Depth 1
  const depth1Edges = incomingByTarget.get(target.chessId) ?? [];
  let frontier: BackwardState[] = [];

  for (const edge of depth1Edges) {
    singleStepPaths.push(toChainPath([edge], edge.probability, edge.stepCost));

    // Only expand multi-step chains through non-self anchors (avoid self-loop chains)
    if (edge.anchor.chessId !== target.chessId) {
      frontier.push({
        edgesReversed: [edge],
        currentAnchor: edge.anchor,
        maxAllowedPrevLevel: edge.shopLevelL,
        visitedChessIds: new Set([target.chessId, edge.anchor.chessId]),
        combinedProb: edge.probability,
        totalCost: edge.stepCost,
      });
    }
  }

  frontier.sort((a, b) => a.totalCost - b.totalCost);
  frontier = frontier.slice(0, beamWidth);

  // Depth 2 .. clampedMaxSteps
  const seenMultiSignatures = new Set<string>();
  for (let depth = 2; depth <= clampedMaxSteps; depth++) {
    const nextFrontier: BackwardState[] = [];

    for (const state of frontier) {
      const prevEdges = incomingByTarget.get(state.currentAnchor.chessId) ?? [];
      for (const prevEdge of prevEdges) {
        // Prevent cycles and require non-decreasing shop level (prevLevel <= nextLevel)
        if (
          prevEdge.anchor.chessId === prevEdge.target.chessId ||
          state.visitedChessIds.has(prevEdge.anchor.chessId) ||
          prevEdge.shopLevelL > state.maxAllowedPrevLevel
        ) {
          continue;
        }

        const nextProb = state.combinedProb * prevEdge.probability;
        const nextCost = state.totalCost + prevEdge.stepCost;
        const nextEdgesReversed = [...state.edgesReversed, prevEdge];

        const sig = [...nextEdgesReversed]
          .reverse()
          .map((e) => `${e.anchor.chessId}-${e.tool}@${e.shopLevelL}->${e.target.chessId}`)
          .join('|');
        if (seenMultiSignatures.has(sig)) {
          continue;
        }
        seenMultiSignatures.add(sig);

        multiStepPaths.push(toChainPath(nextEdgesReversed, nextProb, nextCost));

        const nextVisited = new Set(state.visitedChessIds);
        nextVisited.add(prevEdge.anchor.chessId);
        nextFrontier.push({
          edgesReversed: nextEdgesReversed,
          currentAnchor: prevEdge.anchor,
          maxAllowedPrevLevel: prevEdge.shopLevelL,
          visitedChessIds: nextVisited,
          combinedProb: nextProb,
          totalCost: nextCost,
        });
      }
    }

    nextFrontier.sort((a, b) => a.totalCost - b.totalCost);
    frontier = nextFrontier.slice(0, beamWidth);
  }

  const sortPaths = (a: RetrievalChainPath, b: RetrievalChainPath) => {
    if (Math.abs(a.scoreCost - b.scoreCost) > 1e-9) {
      return a.scoreCost - b.scoreCost;
    }
    if (Math.abs(b.combinedProbability - a.combinedProbability) > 1e-9) {
      return b.combinedProbability - a.combinedProbability;
    }
    return a.steps.length - b.steps.length;
  };

  singleStepPaths.sort(sortPaths);
  multiStepPaths.sort(sortPaths);

  const trimmedSingle = singleStepPaths.slice(0, maxResults);
  const trimmedMulti = multiStepPaths.slice(0, maxResults);
  const allPaths = [...trimmedSingle, ...trimmedMulti]
    .sort(sortPaths)
    .slice(0, maxResults);

  return {
    target,
    targetAlive: true,
    singleStepPaths: trimmedSingle,
    multiStepPaths: trimmedMulti,
    allPaths,
  };
}
