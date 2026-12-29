import type {
  BondDef,
  CapRemainderMode,
  DirectionSlot,
  GarrisonDef,
  MechanicsConfig,
  MultiCapMultMode,
  RankComparisonResult,
  SingleTraitFormulaInput,
  SingleTraitFormulaResult,
  StackingPlacedUnit,
  StackingSetupInput,
  StackingSetupResult,
  StackingTopologyRelation,
  StackingTraitBreakdown,
  StackingWarning,
} from '@weishu/shared-types';
import { getUnitFirstBondId } from './banEngine.js';

export const DEFAULT_MECHANICS_CONFIG: MechanicsConfig = {
  multiCapMultMode: 'additive_in_bucket',
  capRemainderMode: 'truncate_to_cap',
  warfarinMixedCapShared: false,
  pepeBackAmiyaTarget: 'pepe',
  retrievalSamplingWeight: 'uniform',
};

/**
 * Built-in catalog of well-known granted garrisons (V3_1_1) as fallback if not passed explicitly.
 */
const BUILTIN_GRANTED_GARRISONS: Record<string, GarrisonDef> = {
  garrison_143_a: {
    garrisonId: 'garrison_143_a',
    garrisonGroupKey: 'warfarin_grant_normal',
    isElite: false,
    kind: 'bond_self',
    eventTypeDesc: '持续叠加',
    directionMasks: ['self'],
    baseDelta: 1,
    baseCap: 7,
    descRendered: '华法琳（白）赋予：开启技能时自身已激活盟约+1（单场上限7）',
  },
  garrison_143_b: {
    garrisonId: 'garrison_143_b',
    garrisonGroupKey: 'warfarin_grant_elite',
    isElite: true,
    kind: 'bond_self',
    eventTypeDesc: '持续叠加',
    directionMasks: ['self'],
    baseDelta: 2,
    baseCap: 14,
    descRendered: '华法琳（金）赋予：开启技能时自身已激活盟约+2（单场上限14）',
  },
};

/**
 * Core single-trait stacking formula (§4.2):
 *   Cap_eff = floor(Cap_base * M_mult) + Σ max_add
 *   Total   = BaseTotal + K * E
 * where M_mult and (K, BaseTotal) respect MechanicsConfig.
 */
export function calculateSingleTraitStacking(
  input: SingleTraitFormulaInput,
): SingleTraitFormulaResult {
  const {
    baseDelta,
    baseCap,
    maxFactors = [],
    maxAdds = [],
    extraCnts = [],
    multiCapMultMode = 'additive_in_bucket',
    capRemainderMode = 'truncate_to_cap',
  } = input;

  const multFactor =
    multiCapMultMode === 'multiplicative_chain'
      ? maxFactors.reduce((acc, f) => acc * (1 + f), 1)
      : 1 + maxFactors.reduce((acc, f) => acc + f, 0);

  const maxAddTotal = maxAdds.reduce((acc, a) => acc + a, 0);
  const extraCntTotal = extraCnts.reduce((acc, e) => acc + e, 0);

  // Use small epsilon guard before floor to prevent IEEE-754 artifacts like 9 * 2.5 = 22.499999999999996
  const scaledCap = baseCap * multFactor;
  const capEff = Math.max(0, Math.floor(scaledCap + 1e-9) + maxAddTotal);

  if (capEff <= 0 || baseDelta <= 0) {
    return {
      baseDelta,
      baseCap,
      multFactor,
      maxAddTotal,
      capEff,
      triggersK: 0,
      baseTotal: 0,
      extraCntTotal,
      extraTotal: 0,
      total: 0,
      multiCapMultMode,
      capRemainderMode,
    };
  }

  let triggersK: number;
  let baseTotal: number;

  switch (capRemainderMode) {
    case 'truncate_to_cap':
      triggersK = Math.ceil(capEff / baseDelta);
      baseTotal = capEff;
      break;
    case 'allow_overflow':
      triggersK = Math.ceil(capEff / baseDelta);
      baseTotal = triggersK * baseDelta;
      break;
    case 'strict_floor':
      triggersK = Math.floor(capEff / baseDelta);
      baseTotal = triggersK * baseDelta;
      break;
  }

  const extraTotal = triggersK * extraCntTotal;
  const total = baseTotal + extraTotal;

  return {
    baseDelta,
    baseCap,
    multFactor,
    maxAddTotal,
    capEff,
    triggersK,
    baseTotal,
    extraCntTotal,
    extraTotal,
    total,
    multiCapMultMode,
    capRemainderMode,
  };
}

/**
 * Compare normal vs elite stacking output for a trait under the same modifiers.
 * Detects elite downgrade traps such as 白华法琳 (105) vs 金华法琳 (84).
 */
export function compareRankStacking(params: {
  normal: { baseDelta: number; baseCap: number };
  elite: { baseDelta: number; baseCap: number };
  maxFactors?: number[];
  maxAdds?: number[];
  extraCnts?: number[];
  multiCapMultMode?: MultiCapMultMode;
  capRemainderMode?: CapRemainderMode;
}): RankComparisonResult {
  const normalRes = calculateSingleTraitStacking({
    baseDelta: params.normal.baseDelta,
    baseCap: params.normal.baseCap,
    maxFactors: params.maxFactors,
    maxAdds: params.maxAdds,
    extraCnts: params.extraCnts,
    multiCapMultMode: params.multiCapMultMode,
    capRemainderMode: params.capRemainderMode,
  });

  const eliteRes = calculateSingleTraitStacking({
    baseDelta: params.elite.baseDelta,
    baseCap: params.elite.baseCap,
    maxFactors: params.maxFactors,
    maxAdds: params.maxAdds,
    extraCnts: params.extraCnts,
    multiCapMultMode: params.multiCapMultMode,
    capRemainderMode: params.capRemainderMode,
  });

  const eliteIsWorse = normalRes.total > eliteRes.total;
  const stackLossOnUpgrade = Math.max(0, normalRes.total - eliteRes.total);

  return {
    normal: normalRes,
    elite: eliteRes,
    eliteIsWorse,
    stackLossOnUpgrade,
    warningMessage: eliteIsWorse
      ? `严禁合金降次预警（${normalRes.total} 层 → ${eliteRes.total} 层，净亏 ${stackLossOnUpgrade} 层）`
      : undefined,
  };
}

interface ResolvedPlacedUnit {
  placed: StackingPlacedUnit;
  firstBondId?: string;
  originalBondIds: string[];
  transferredBondIds: string[];
  effectiveBondIds: string[];
  effectiveBondSet: Set<string>;
}

function resolveTransferBonds(
  placed: StackingPlacedUnit,
  bondMap: ReadonlyMap<string, BondDef>,
  warnings: StackingWarning[],
): ResolvedPlacedUnit {
  const originalBondIds = [...placed.unit.bondIds];
  const firstBondId = getUnitFirstBondId(placed.unit);

  const equips = placed.equips ?? [];
  const hasIsomerFromEquips = equips.some((e) => e.canGiveBond);
  const hasIsomer = placed.hasIsomer === true || hasIsomerFromEquips;

  const candidateTransfers: string[] = [];

  // Derive from equips with giveBondId when carrying 变形同构体
  for (const eq of equips) {
    if (eq.giveBondId) {
      if (hasIsomer) {
        candidateTransfers.push(eq.giveBondId);
      } else {
        warnings.push({
          code: 'MISSING_ISOMER',
          severity: 'info',
          instanceId: placed.instanceId,
          message: `${placed.unit.name} 佩戴了可转职装备 ${eq.name}，但未配备【变形同构体】，未新增盟约 ${eq.giveBondId}`,
        });
      }
    }
  }

  // Explicit transferBondIds (caller may declare directly when modeling transfers)
  if (placed.transferBondIds) {
    for (const bondId of placed.transferBondIds) {
      candidateTransfers.push(bondId);
    }
  }

  const transferredBondIds: string[] = [];
  const seenTransfer = new Set<string>();
  const originalSet = new Set(originalBondIds);

  for (const bondId of candidateTransfers) {
    if (seenTransfer.has(bondId)) {
      continue;
    }
    seenTransfer.add(bondId);

    const bondDef = bondMap.get(bondId);
    if (bondDef && bondDef.noStack) {
      warnings.push({
        code: 'NON_TRANSFERABLE_BOND',
        severity: 'warning',
        instanceId: placed.instanceId,
        message: `盟约 ${bondDef.name}(${bondId}) 不可叠层/不可转职，已忽略其叠层转职效果`,
      });
      continue;
    }

    if (!originalSet.has(bondId)) {
      transferredBondIds.push(bondId);
    }
  }

  // First bond is NEVER changed by transfer; new bonds are appended strictly after original bonds.
  const effectiveBondIds = [...originalBondIds, ...transferredBondIds];
  return {
    placed,
    firstBondId,
    originalBondIds,
    transferredBondIds,
    effectiveBondIds,
    effectiveBondSet: new Set(effectiveBondIds),
  };
}

function isTargetCoveredBySlot(
  source: ResolvedPlacedUnit,
  target: ResolvedPlacedUnit,
  slot: DirectionSlot,
  relations: readonly StackingTopologyRelation[],
): boolean {
  if (slot === 'self') {
    return source.placed.instanceId === target.placed.instanceId;
  }
  if (slot === 'ally_all') {
    return true;
  }
  if (slot === 'global_same_bond') {
    if (source.placed.instanceId === target.placed.instanceId) {
      return false;
    }
    for (const b of source.effectiveBondIds) {
      if (target.effectiveBondSet.has(b)) {
        return true;
      }
    }
    return false;
  }
  return relations.some(
    (r) =>
      r.fromInstanceId === source.placed.instanceId &&
      r.toInstanceId === target.placed.instanceId &&
      r.slot === slot,
  );
}

function isTargetCoveredByMasks(
  source: ResolvedPlacedUnit,
  target: ResolvedPlacedUnit,
  masks: readonly DirectionSlot[],
  relations: readonly StackingTopologyRelation[],
): boolean {
  return masks.some((slot) => isTargetCoveredBySlot(source, target, slot, relations));
}

function unitMatchesFilterBonds(
  unit: ResolvedPlacedUnit,
  filterBondIds?: readonly string[],
): boolean {
  if (!filterBondIds || filterBondIds.length === 0) {
    return true;
  }
  return filterBondIds.some((b) => unit.effectiveBondSet.has(b));
}

interface ActiveTraitInstance {
  owner: ResolvedPlacedUnit;
  source: ResolvedPlacedUnit;
  /** Which unit triggers the trait for extra_stack_pierce (Amiya) attribution. */
  triggerUnit: ResolvedPlacedUnit;
  garrison: GarrisonDef;
  isGranted: boolean;
  sharedCapKey: string;
}

function getSharedCapKey(
  garrison: GarrisonDef,
  warfarinMixedCapShared: boolean,
): string {
  if (
    warfarinMixedCapShared &&
    (garrison.garrisonId === 'garrison_143_a' || garrison.garrisonId === 'garrison_143_b')
  ) {
    return 'warfarin_grant_shared';
  }
  return garrison.garrisonGroupKey ?? garrison.garrisonId;
}

function resolveGrantedGarrison(
  grantingGarrison: GarrisonDef,
  catalog: Readonly<Record<string, GarrisonDef>>,
): GarrisonDef | undefined {
  const grantedId = grantingGarrison.grantedGarrisonId;
  if (grantedId && catalog[grantedId]) {
    return catalog[grantedId];
  }
  if (grantedId && BUILTIN_GRANTED_GARRISONS[grantedId]) {
    return BUILTIN_GRANTED_GARRISONS[grantedId];
  }
  // Fallback if the granting garrison itself carries baseDelta (with or without baseCap)
  if (typeof grantingGarrison.baseDelta === 'number' && grantingGarrison.baseDelta > 0) {
    const hasExplicitTargets = (grantingGarrison.targetBondIds?.length ?? 0) > 0;
    return {
      ...grantingGarrison,
      garrisonId: grantedId ?? `${grantingGarrison.garrisonId}_granted`,
      kind: hasExplicitTargets ? 'bond_by_id' : 'bond_self',
      directionMasks: ['self'],
    };
  }
  return undefined;
}

/**
 * Full board-level stacking setup calculator (§4.2).
 * Supports:
 * - Native directed stacking (bond_by_id — immune to transfer bonds)
 * - Self/Range active bond stacking (bond_self, bond_allinrange — benefits from 变形同构体 + giveBondId)
 * - Multi-trait units (e.g. Pepe garrison_49 + garrison_237 independent caps)
 * - Granted independent traits (e.g. Warfarin granting garrison_143_a/b)
 * - Cap multipliers (凛御银灰, Mon3tr), Cap flat adds (薇薇安娜), Extra stack pierce (阿米娅)
 * - Same-name trait shared cap deduplication
 * - Automatic normal-vs-elite downgrade warnings
 */
export function calculateStackingSetup(input: StackingSetupInput): StackingSetupResult {
  const {
    bundle,
    units,
    relations = [],
    garrisonCatalog = {},
    mechanicsConfig: overrideConfig,
  } = input;

  const config: MechanicsConfig = {
    ...DEFAULT_MECHANICS_CONFIG,
    ...(bundle?.mechanicsConfig ?? {}),
    ...(overrideConfig ?? {}),
  };

  const bondMap = new Map<string, BondDef>();
  if (bundle) {
    for (const b of bundle.bonds) {
      bondMap.set(b.bondId, b);
    }
  }

  const warnings: StackingWarning[] = [];
  const resolvedUnits = units.map((u) => resolveTransferBonds(u, bondMap, warnings));
  const unitByInstanceId = new Map<string, ResolvedPlacedUnit>();
  for (const ru of resolvedUnits) {
    unitByInstanceId.set(ru.placed.instanceId, ru);
  }

  // Determine activated bonds on board
  let activatedBondIds: string[];
  if (input.activatedBondIds) {
    activatedBondIds = [...new Set(input.activatedBondIds)];
  } else {
    const counts = new Map<string, number>();
    const seenCharPerBond = new Map<string, Set<string>>();
    for (const ru of resolvedUnits) {
      for (const b of ru.effectiveBondIds) {
        let charSet = seenCharPerBond.get(b);
        if (!charSet) {
          charSet = new Set();
          seenCharPerBond.set(b, charSet);
        }
        if (!charSet.has(ru.placed.unit.charId)) {
          charSet.add(ru.placed.unit.charId);
          counts.set(b, (counts.get(b) ?? 0) + 1);
        }
      }
    }

    activatedBondIds = [];
    for (const [bondId, count] of counts.entries()) {
      const bondDef = bondMap.get(bondId);
      if (bondDef) {
        const minThreshold = bondDef.activeCounts[0] ?? 1;
        if (count >= minThreshold) {
          activatedBondIds.push(bondId);
        }
      } else {
        activatedBondIds.push(bondId);
      }
    }
  }
  const activatedBondSet = new Set(activatedBondIds);

  // Build modifier index per target unit
  const capMultByUnit = new Map<
    string,
    Array<{ sourceInstanceId: string; sourceName: string; factor: number }>
  >();
  const capAddByUnit = new Map<
    string,
    Array<{ sourceInstanceId: string; sourceName: string; add: number }>
  >();
  const extraPierceByUnit = new Map<
    string,
    Array<{ sourceInstanceId: string; sourceName: string; extraCnt: number }>
  >();

  for (const ru of resolvedUnits) {
    capMultByUnit.set(ru.placed.instanceId, []);
    capAddByUnit.set(ru.placed.instanceId, []);
    extraPierceByUnit.set(ru.placed.instanceId, []);
  }

  const getPlacedGarrisons = (ru: ResolvedPlacedUnit): GarrisonDef[] => {
    if (ru.placed.customGarrisons) {
      return ru.placed.customGarrisons;
    }
    return ru.placed.unit.garrisons[ru.placed.rank];
  };

  // Pass 1: Collect cap_mult, cap_add, extra_stack_pierce modifiers onto covered targets
  for (const source of resolvedUnits) {
    const garrisons = getPlacedGarrisons(source);
    for (const g of garrisons) {
      if (g.kind === 'cap_mult' && typeof g.maxFactor === 'number') {
        for (const target of resolvedUnits) {
          if (
            isTargetCoveredByMasks(source, target, g.directionMasks, relations) &&
            unitMatchesFilterBonds(target, g.filterBondIds)
          ) {
            capMultByUnit.get(target.placed.instanceId)?.push({
              sourceInstanceId: source.placed.instanceId,
              sourceName: source.placed.unit.name,
              factor: g.maxFactor,
            });
          }
        }
      } else if (g.kind === 'cap_add' && typeof g.maxAdd === 'number') {
        for (const target of resolvedUnits) {
          if (
            isTargetCoveredByMasks(source, target, g.directionMasks, relations) &&
            unitMatchesFilterBonds(target, g.filterBondIds)
          ) {
            capAddByUnit.get(target.placed.instanceId)?.push({
              sourceInstanceId: source.placed.instanceId,
              sourceName: source.placed.unit.name,
              add: g.maxAdd,
            });
          }
        }
      } else if (g.kind === 'extra_stack_pierce' && typeof g.extraCnt === 'number') {
        for (const target of resolvedUnits) {
          if (
            isTargetCoveredByMasks(source, target, g.directionMasks, relations) &&
            unitMatchesFilterBonds(target, g.filterBondIds)
          ) {
            extraPierceByUnit.get(target.placed.instanceId)?.push({
              sourceInstanceId: source.placed.instanceId,
              sourceName: source.placed.unit.name,
              extraCnt: g.extraCnt,
            });
          }
        }
      }
    }
  }

  // Pass 2: Collect all active stacking trait instances (native + range + granted)
  const rawTraitInstances: ActiveTraitInstance[] = [];

  for (const source of resolvedUnits) {
    const garrisons = getPlacedGarrisons(source);
    for (const g of garrisons) {
      if (g.kind === 'bond_by_id' || g.kind === 'bond_self') {
        rawTraitInstances.push({
          owner: source,
          source,
          triggerUnit: source,
          garrison: g,
          isGranted: false,
          sharedCapKey: getSharedCapKey(g, config.warfarinMixedCapShared),
        });
      } else if (g.kind === 'bond_allinrange') {
        for (const target of resolvedUnits) {
          if (isTargetCoveredByMasks(source, target, g.directionMasks, relations)) {
            const triggerUnit =
              config.pepeBackAmiyaTarget === 'back_unit' ? target : source;
            rawTraitInstances.push({
              owner: target,
              source,
              triggerUnit,
              garrison: g,
              isGranted: false,
              sharedCapKey: getSharedCapKey(g, config.warfarinMixedCapShared),
            });
          }
        }
      } else if (g.kind === 'grant_garrison') {
        const granted = resolveGrantedGarrison(g, garrisonCatalog);
        if (!granted) {
          continue;
        }
        for (const target of resolvedUnits) {
          if (
            isTargetCoveredByMasks(source, target, g.directionMasks, relations) &&
            unitMatchesFilterBonds(target, g.filterBondIds)
          ) {
            rawTraitInstances.push({
              owner: target,
              source,
              triggerUnit: target,
              garrison: granted,
              isGranted: true,
              sharedCapKey: getSharedCapKey(granted, config.warfarinMixedCapShared),
            });
          }
        }
      }
    }
  }

  // Pass 3: Deduplicate same-name traits sharing a cap on the same owner unit
  const groupedTraits = new Map<string, ActiveTraitInstance[]>();
  for (const inst of rawTraitInstances) {
    const dedupKey = `${inst.owner.placed.instanceId}::${inst.sharedCapKey}`;
    const list = groupedTraits.get(dedupKey);
    if (list) {
      list.push(inst);
    } else {
      groupedTraits.set(dedupKey, [inst]);
    }
  }

  const perTraitResults: StackingTraitBreakdown[] = [];
  const bondTotals: Record<string, number> = {};

  for (const group of groupedTraits.values()) {
    const primary = group[0]!;
    const sharedCapMerged = group.length > 1;
    if (sharedCapMerged) {
      warnings.push({
        code: 'SHARED_CAP_OVERLAP',
        severity: 'info',
        instanceId: primary.owner.placed.instanceId,
        garrisonId: primary.garrison.garrisonId,
        message: `${primary.owner.placed.unit.name} 身上存在 ${group.length} 个同名特质 (${primary.sharedCapKey})，按规则共享同一单场上限`,
      });
    }

    // Check if this is an uncapped one-shot stacking trait (e.g. 单次叠加: baseDelta > 0, baseCap undefined)
    const hasExplicitCap = group.some((g) => typeof g.garrison.baseCap === 'number');
    const baseCap = hasExplicitCap
      ? Math.max(...group.map((g) => g.garrison.baseCap ?? 0))
      : 0;
    const baseDelta = Math.max(...group.map((g) => g.garrison.baseDelta ?? 0));

    // Cap modifiers apply based on the owner unit's cap bucket (for bond_allinrange like Pepe back_1,
    // source holds the trait cap).
    const capHolder =
      primary.garrison.kind === 'bond_allinrange' ? primary.source : primary.owner;
    const capMultSources = capMultByUnit.get(capHolder.placed.instanceId) ?? [];
    const capAddSources = capAddByUnit.get(capHolder.placed.instanceId) ?? [];
    const extraPierceSources = extraPierceByUnit.get(primary.triggerUnit.placed.instanceId) ?? [];

    const formula: SingleTraitFormulaResult =
      !hasExplicitCap && baseDelta > 0
        ? (() => {
            const extraCntTotal = extraPierceSources.reduce((acc, s) => acc + s.extraCnt, 0);
            return {
              baseDelta,
              baseCap: baseDelta,
              multFactor: 1,
              maxAddTotal: 0,
              capEff: baseDelta,
              triggersK: 1,
              baseTotal: baseDelta,
              extraCntTotal,
              extraTotal: extraCntTotal,
              total: baseDelta + extraCntTotal,
              multiCapMultMode: config.multiCapMultMode,
              capRemainderMode: config.capRemainderMode,
            };
          })()
        : calculateSingleTraitStacking({
            baseDelta,
            baseCap,
            maxFactors: capMultSources.map((s) => s.factor),
            maxAdds: capAddSources.map((s) => s.add),
            extraCnts: extraPierceSources.map((s) => s.extraCnt),
            multiCapMultMode: config.multiCapMultMode,
            capRemainderMode: config.capRemainderMode,
          });

    // Resolve target bonds that actually receive stacks
    let targetBondIds: string[];
    if (primary.garrison.kind === 'bond_by_id') {
      // Directed native stacking: transfer bonds NEVER change targetBondIds
      targetBondIds = (primary.garrison.targetBondIds ?? []).filter((b) => {
        const def = bondMap.get(b);
        return !def?.noStack;
      });
    } else {
      // bond_self / bond_allinrange: stacks ALL activated stackable bonds on the owner (including transferred bonds!)
      targetBondIds = primary.owner.effectiveBondIds.filter((b) => {
        const def = bondMap.get(b);
        if (def?.noStack) {
          return false;
        }
        return activatedBondSet.has(b);
      });
    }

    for (const bondId of targetBondIds) {
      bondTotals[bondId] = (bondTotals[bondId] ?? 0) + formula.total;
    }

    perTraitResults.push({
      ownerInstanceId: primary.owner.placed.instanceId,
      ownerName: primary.owner.placed.unit.name,
      sourceInstanceId: primary.source.placed.instanceId,
      sourceName: primary.source.placed.unit.name,
      garrisonId: primary.garrison.garrisonId,
      garrisonGroupKey: primary.garrison.garrisonGroupKey,
      kind: primary.garrison.kind,
      isGranted: primary.isGranted,
      sharedCapMerged,
      targetBondIds,
      formula,
      appliedModifiers: {
        capMultSources,
        capAddSources,
        extraPierceSources,
      },
    });

    // Automatic downgrade check: if this trait came from a unit with both normal and elite versions,
    // check whether upgrading normal -> elite loses total stacks (e.g. 白华法琳 105 vs 金华法琳 84).
    const normalList = primary.source.placed.unit.garrisons.normal;
    const eliteList = primary.source.placed.unit.garrisons.elite;
    if (normalList.length > 0 && eliteList.length > 0) {
      const sourceGarrisonsForCurrentRank =
        primary.source.placed.unit.garrisons[primary.source.placed.rank];
      const traitIdx = sourceGarrisonsForCurrentRank.findIndex((g) => {
        if (primary.isGranted) {
          return g.kind === 'grant_garrison' && g.grantedGarrisonId === primary.garrison.garrisonId;
        }
        return g.garrisonId === primary.garrison.garrisonId;
      });

      if (traitIdx >= 0 && normalList[traitIdx] && eliteList[traitIdx]) {
        const normalG =
          normalList[traitIdx]!.kind === 'grant_garrison'
            ? resolveGrantedGarrison(normalList[traitIdx]!, garrisonCatalog)
            : normalList[traitIdx]!;
        const eliteG =
          eliteList[traitIdx]!.kind === 'grant_garrison'
            ? resolveGrantedGarrison(eliteList[traitIdx]!, garrisonCatalog)
            : eliteList[traitIdx]!;

        if (
          normalG?.baseDelta &&
          normalG?.baseCap &&
          eliteG?.baseDelta &&
          eliteG?.baseCap
        ) {
          const cmp = compareRankStacking({
            normal: { baseDelta: normalG.baseDelta, baseCap: normalG.baseCap },
            elite: { baseDelta: eliteG.baseDelta, baseCap: eliteG.baseCap },
            maxFactors: capMultSources.map((s) => s.factor),
            maxAdds: capAddSources.map((s) => s.add),
            extraCnts: extraPierceSources.map((s) => s.extraCnt),
            multiCapMultMode: config.multiCapMultMode,
            capRemainderMode: config.capRemainderMode,
          });
          if (cmp.eliteIsWorse) {
            warnings.push({
              code: 'ELITE_DOWNGRADE_LOSS',
              severity: 'warning',
              instanceId: primary.source.placed.instanceId,
              garrisonId: primary.garrison.garrisonId,
              message: `${primary.source.placed.unit.name}：${cmp.warningMessage}`,
              normalTotal: cmp.normal.total,
              eliteTotal: cmp.elite.total,
              loss: cmp.stackLossOnUpgrade,
            });
          }
        }
      }
    }
  }

  const unitEffectiveBonds: StackingSetupResult['unitEffectiveBonds'] = {};
  for (const ru of resolvedUnits) {
    unitEffectiveBonds[ru.placed.instanceId] = {
      firstBondId: ru.firstBondId,
      originalBondIds: ru.originalBondIds,
      transferredBondIds: ru.transferredBondIds,
      effectiveBondIds: ru.effectiveBondIds,
    };
  }

  return {
    perTraitResults,
    bondTotals,
    unitEffectiveBonds,
    activatedBondIds,
    warnings,
    mechanicsConfigUsed: config,
  };
}
