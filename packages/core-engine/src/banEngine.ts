import type {
  BanSimulationInput,
  BanSimulationResult,
  BondDef,
  BondPoolSummary,
  GarrisonDef,
  TierPoolStat,
  UnitBanStatus,
  UnitDef,
  UnitTier,
} from '@weishu/shared-types';

const ALL_TIERS: readonly UnitTier[] = [1, 2, 3, 4, 5, 6];

const STACKER_GARRISON_KINDS = new Set([
  'bond_by_id',
  'bond_self',
  'bond_allinrange',
  'cap_mult',
  'cap_add',
  'extra_stack_pierce',
  'grant_garrison',
]);

/**
 * Resolve a unit's first bond ID (retrieval anchor).
 * Transfer bonds never modify firstBondId; strictly derived from bondIds[0].
 */
export function getUnitFirstBondId(unit: UnitDef): string | undefined {
  return unit.firstBondId ?? unit.bondIds[0];
}

/**
 * Partition a unit's bonds into core bonds Core(x) and non-core bonds Sub(x).
 */
export function resolveUnitBondPartition(
  unit: UnitDef,
  bondMap: ReadonlyMap<string, BondDef>,
): { coreBondIds: string[]; subBondIds: string[] } {
  const coreBondIds: string[] = [];
  const subBondIds: string[] = [];

  if (unit.bondIds.length > 0) {
    const coreHintSet = new Set(unit.coreBondIds);
    for (const bondId of unit.bondIds) {
      const bond = bondMap.get(bondId);
      if (bond) {
        if (bond.category === 'core') {
          coreBondIds.push(bondId);
        } else {
          subBondIds.push(bondId);
        }
      } else if (coreHintSet.has(bondId)) {
        coreBondIds.push(bondId);
      } else {
        subBondIds.push(bondId);
      }
    }
    return { coreBondIds, subBondIds };
  }

  return {
    coreBondIds: [...unit.coreBondIds],
    subBondIds: [...unit.subBondIds],
  };
}

function getAllUnitGarrisons(unit: UnitDef): GarrisonDef[] {
  return [...unit.garrisons.normal, ...unit.garrisons.elite];
}

/**
 * Whether a unit possesses any stacking-related garrison (stacker, cap modifier, pierce, or grant).
 */
export function isUnitStackerCore(unit: UnitDef): boolean {
  return getAllUnitGarrisons(unit).some((g) => STACKER_GARRISON_KINDS.has(g.kind));
}

function unitStacksForBond(unit: UnitDef, bondId: string): boolean {
  const garrisons = getAllUnitGarrisons(unit);
  const unitHasBond = unit.bondIds.includes(bondId);

  for (const g of garrisons) {
    if (!STACKER_GARRISON_KINDS.has(g.kind)) {
      continue;
    }
    if (g.kind === 'bond_by_id') {
      if (g.targetBondIds?.includes(bondId)) {
        return true;
      }
    } else if (g.kind === 'bond_self' || g.kind === 'bond_allinrange') {
      if (unitHasBond) {
        return true;
      }
    } else if (g.kind === 'cap_mult' || g.kind === 'cap_add') {
      if (g.filterBondIds && g.filterBondIds.length > 0) {
        if (g.filterBondIds.includes(bondId)) {
          return true;
        }
      } else if (unitHasBond) {
        return true;
      }
    } else if (g.kind === 'extra_stack_pierce' || g.kind === 'grant_garrison') {
      if (unitHasBond) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Evaluate survival of a single unit under WORK_PLAN.md §4.1 exact set rules:
 * - If Core(x) != empty: banned iff Core(x) ⊆ Ban_C (all core bonds banned).
 * - If Core(x) == empty: banned iff Sub(x) ⊆ Ban_S (all non-core bonds banned).
 * - Immune bonds (immuneToBan === true) are never banned and always protect their units.
 */
export function evaluateUnitSurvival(
  unit: UnitDef,
  bondMap: ReadonlyMap<string, BondDef>,
  banCoreSet: ReadonlySet<string>,
  banSubSet: ReadonlySet<string>,
): UnitBanStatus {
  const { coreBondIds, subBondIds } = resolveUnitBondPartition(unit, bondMap);

  const survivingCoreBondIds = coreBondIds.filter((id) => !banCoreSet.has(id));
  const bannedCoreBondIds = coreBondIds.filter((id) => banCoreSet.has(id));
  const survivingSubBondIds = subBondIds.filter((id) => !banSubSet.has(id));
  const bannedSubBondIds = subBondIds.filter((id) => banSubSet.has(id));

  const hasImmuneBond = unit.bondIds.some((id) => bondMap.get(id)?.immuneToBan === true);
  const isMultiCore = coreBondIds.length > 1;
  const isStackerCore = isUnitStackerCore(unit);

  let alive: boolean;
  let reason: string;

  if (coreBondIds.length > 0) {
    // Core(x) != empty => banned iff Core(x) ⊆ Ban_C
    alive = survivingCoreBondIds.length > 0;
    if (alive) {
      reason = isMultiCore && bannedCoreBondIds.length > 0
        ? `多核心存活：保留核心盟约 [${survivingCoreBondIds.join(', ')}]`
        : `核心盟约存活 [${survivingCoreBondIds.join(', ')}]`;
    } else {
      reason = `全部核心盟约被禁 [${bannedCoreBondIds.join(', ')}]`;
    }
  } else {
    // Core(x) == empty => banned iff Sub(x) ⊆ Ban_S; immune bonds never enter Ban_S
    if (subBondIds.length === 0) {
      alive = true;
      reason = '无盟约限制常驻存活';
    } else if (hasImmuneBond) {
      alive = true;
      reason = '持有免疫 Ban 盟约恒存活';
    } else {
      alive = survivingSubBondIds.length > 0;
      reason = alive
        ? `非核心盟约存活 [${survivingSubBondIds.join(', ')}]`
        : `全部非核心盟约被禁 [${bannedSubBondIds.join(', ')}]`;
    }
  }

  const diyUnavailableReason =
    unit.isDiySlot && !alive ? '本局自选不可用（所属核心盟约已被禁）' : undefined;

  return {
    chessId: unit.chessId,
    charId: unit.charId,
    name: unit.name,
    tier: unit.tier,
    alive,
    coreBondIds,
    subBondIds,
    survivingCoreBondIds,
    bannedCoreBondIds,
    survivingSubBondIds,
    bannedSubBondIds,
    isMultiCore,
    isImmuneProtected: hasImmuneBond,
    isStackerCore,
    isDiySlot: unit.isDiySlot,
    diyUnavailableReason,
    reason,
  };
}

/**
 * Pure deterministic Ban simulation engine (§4.1).
 * Merges mode static inactive bonds with user-selected dynamic bans while enforcing
 * immune-bond protection and exact core/sub set survival semantics.
 */
export function simulateBanPool(input: BanSimulationInput): BanSimulationResult {
  const { bundle, modeId, bannedBondIds, includeHiddenInTierStats = false } = input;

  const bondMap = new Map<string, BondDef>();
  for (const bond of bundle.bonds) {
    bondMap.set(bond.bondId, bond);
  }

  const mode = modeId ? bundle.modes.find((m) => m.modeId === modeId) : undefined;
  const modeInactiveBondIds = mode ? [...new Set(mode.inactiveBondIdList)] : [];
  const modeInactiveSet = new Set(modeInactiveBondIds);

  const dynamicBannedBondIds: string[] = [];
  const ignoredImmuneBanIds: string[] = [];
  const seenDynamic = new Set<string>();

  for (const bondId of bannedBondIds) {
    if (seenDynamic.has(bondId)) {
      continue;
    }
    seenDynamic.add(bondId);
    const bond = bondMap.get(bondId);
    if (bond?.immuneToBan) {
      ignoredImmuneBanIds.push(bondId);
    } else {
      dynamicBannedBondIds.push(bondId);
    }
  }

  // Merge static mode inactive bonds and dynamic bans into Ban_C and Ban_S.
  // Immune bonds are never placed into Ban_C or Ban_S so immune units always survive.
  const banCoreSet = new Set<string>();
  const banSubSet = new Set<string>();

  for (const bondId of [...modeInactiveBondIds, ...dynamicBannedBondIds]) {
    const bond = bondMap.get(bondId);
    if (bond?.immuneToBan) {
      continue;
    }
    if (bond?.category === 'core') {
      banCoreSet.add(bondId);
    } else {
      banSubSet.add(bondId);
    }
  }

  const effectiveBannedSet = new Set<string>([...banCoreSet, ...banSubSet]);
  const bannedCoreBondIds = [...banCoreSet];
  const bannedSubBondIds = [...banSubSet];
  const effectiveBannedBondIds = [...effectiveBannedSet];
  const aliveBondIds = bundle.bonds
    .filter((b) => !effectiveBannedSet.has(b.bondId) && !modeInactiveSet.has(b.bondId))
    .map((b) => b.bondId);

  const unitStatuses: Record<string, UnitBanStatus> = {};
  const aliveUnits: UnitDef[] = [];
  const bannedUnits: UnitDef[] = [];

  for (const unit of bundle.units) {
    const status = evaluateUnitSurvival(unit, bondMap, banCoreSet, banSubSet);
    unitStatuses[unit.chessId] = status;
    if (status.alive) {
      aliveUnits.push(unit);
    } else {
      bannedUnits.push(unit);
    }
  }

  // Per-bond pool summaries
  const bondSummaries: Record<string, BondPoolSummary> = {};
  for (const bond of bundle.bonds) {
    const members = bundle.units.filter((u) => u.bondIds.includes(bond.bondId));
    const aliveMembers = members.filter((u) => unitStatuses[u.chessId]?.alive === true);
    const bannedMembers = members.filter((u) => unitStatuses[u.chessId]?.alive === false);
    const aliveFirstBondUnits = aliveMembers.filter(
      (u) =>
        !u.isHidden &&
        !u.isDiySlot &&
        !u.isSpecialPolicyUnit &&
        getUnitFirstBondId(u) === bond.bondId,
    );
    const stackerUnits = aliveUnits.filter((u) => unitStacksForBond(u, bond.bondId));

    bondSummaries[bond.bondId] = {
      bondId: bond.bondId,
      name: bond.name,
      category: bond.category,
      isBanned: effectiveBannedSet.has(bond.bondId),
      isModeInactive: modeInactiveSet.has(bond.bondId),
      isImmune: bond.immuneToBan,
      totalUnits: members.length,
      aliveUnits: aliveMembers,
      bannedUnits: bannedMembers,
      aliveFirstBondUnits,
      stackerUnits,
      stackerChessIds: stackerUnits.map((u) => u.chessId),
    };
  }

  // Per-tier statistics on visible shop units (excluding DIY slots and hidden unless configured)
  const tierStats = {} as Record<UnitTier, TierPoolStat>;
  let totalVisibleShopUnits = 0;
  let aliveVisibleShopUnits = 0;

  for (const tier of ALL_TIERS) {
    const tierUnits = bundle.units.filter(
      (u) =>
        u.tier === tier &&
        !u.isDiySlot &&
        (includeHiddenInTierStats || !u.isHidden),
    );
    const aliveCount = tierUnits.filter((u) => unitStatuses[u.chessId]?.alive === true).length;
    const totalCount = tierUnits.length;
    const bannedCount = totalCount - aliveCount;

    totalVisibleShopUnits += totalCount;
    aliveVisibleShopUnits += aliveCount;

    tierStats[tier] = {
      tier,
      totalVisibleShopUnits: totalCount,
      aliveVisibleShopUnits: aliveCount,
      bannedVisibleShopUnits: bannedCount,
      compressionRate: totalCount > 0 ? bannedCount / totalCount : 0,
      survivalRate: totalCount > 0 ? aliveCount / totalCount : 1,
    };
  }

  return {
    modeId: mode?.modeId ?? modeId,
    modeName: mode?.name,
    modeInactiveBondIds,
    dynamicBannedBondIds,
    ignoredImmuneBanIds,
    effectiveBannedBondIds,
    bannedCoreBondIds,
    bannedSubBondIds,
    aliveBondIds,
    unitStatuses,
    aliveUnits,
    bannedUnits,
    aliveUnitChessIds: aliveUnits.map((u) => u.chessId),
    aliveUnitCharIds: [...new Set(aliveUnits.map((u) => u.charId))],
    bannedUnitChessIds: bannedUnits.map((u) => u.chessId),
    bannedUnitCharIds: [...new Set(bannedUnits.map((u) => u.charId))],
    bondSummaries,
    tierStats,
    totalVisibleShopUnits,
    aliveVisibleShopUnits,
    overallCompressionRate:
      totalVisibleShopUnits > 0
        ? (totalVisibleShopUnits - aliveVisibleShopUnits) / totalVisibleShopUnits
        : 0,
  };
}
