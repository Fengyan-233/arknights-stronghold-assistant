import fs from 'node:fs';
import path from 'node:path';
import {
  calculateStackingSetup,
  computeUnitMechanicsCompatibility,
  evaluateRetrievalCandidates,
  findReverseRetrievalPaths,
  getUnitFirstBondId,
  recallHeuristics,
  resolveUnitBondPartition,
  simulateBanPool,
} from '@weishu/core-engine';
import type {
  ArchetypeCard,
  BondDef,
  DirectionSlot,
  EquipDef,
  HeuristicCategory,
  HeuristicRecallResult,
  MechanicsConfig,
  SearchToolType,
  StackingPlacedUnit,
  StackingSetupResult,
  StackingTopologyRelation,
  StrategyDef,
  TacticalHeuristic,
  TransitionModule,
  UnitDef,
  UnitMechanicsCompatibility,
  UnitRank,
  UnitTier,
} from '@weishu/shared-types';
import {
  appendHeuristicToYaml,
  createBridgeContext,
  loadHeuristicsYaml,
  type BridgeContext,
  type BridgeContextOptions,
} from './dataLoader.js';

// ============================================================================
// Entity Resolution Helpers (ID / Official Name / Slang Dict)
// ============================================================================

type ResolutionSource = 'id' | 'name' | 'slang' | 'fuzzy';

interface ResolvedResult<T> {
  entity: T;
  via: ResolutionSource;
  matchedKey?: string;
}

interface BundleLookupIndex {
  unitByCharId: Map<string, UnitDef>;
  unitByChessId: Map<string, UnitDef>;
  unitByNameLower: Map<string, UnitDef>;
  bondById: Map<string, BondDef>;
  bondByNameLower: Map<string, BondDef>;
  equipById: Map<string, EquipDef>;
  equipByNameLower: Map<string, EquipDef>;
  strategyById: Map<string, StrategyDef>;
  strategyByNameLower: Map<string, StrategyDef>;
  archetypeById: Map<string, ArchetypeCard>;
  slangOperatorsLower: Map<string, { alias: string; target: string }>;
  slangBondsLower: Map<string, { alias: string; target: string }>;
  slangEquipsLower: Map<string, { alias: string; target: string }>;
  slangStrategiesLower: Map<string, { alias: string; target: string }>;
  slangArchetypesLower: Map<string, { alias: string; target: string }>;
}

function buildLookupIndex(ctx: BridgeContext): BundleLookupIndex {
  const unitByCharId = new Map<string, UnitDef>();
  const unitByChessId = new Map<string, UnitDef>();
  const unitByNameLower = new Map<string, UnitDef>();
  for (const u of ctx.bundle.units) {
    if (!unitByCharId.has(u.charId)) {
      unitByCharId.set(u.charId, u);
    }
    unitByChessId.set(u.chessId, u);
    if (!unitByNameLower.has(u.name.toLowerCase())) {
      unitByNameLower.set(u.name.toLowerCase(), u);
    }
  }

  const bondById = new Map<string, BondDef>();
  const bondByNameLower = new Map<string, BondDef>();
  for (const b of ctx.bundle.bonds) {
    bondById.set(b.bondId, b);
    bondByNameLower.set(b.name.toLowerCase(), b);
  }

  const equipById = new Map<string, EquipDef>();
  const equipByNameLower = new Map<string, EquipDef>();
  for (const e of ctx.bundle.equips) {
    equipById.set(e.trapId, e);
    if (!equipByNameLower.has(e.name.toLowerCase())) {
      equipByNameLower.set(e.name.toLowerCase(), e);
    }
  }

  const strategyById = new Map<string, StrategyDef>();
  const strategyByNameLower = new Map<string, StrategyDef>();
  for (const s of ctx.bundle.strategies) {
    strategyById.set(s.bandId, s);
    if (!strategyByNameLower.has(s.name.toLowerCase())) {
      strategyByNameLower.set(s.name.toLowerCase(), s);
    }
  }

  const archetypeById = new Map<string, ArchetypeCard>();
  for (const a of ctx.bundle.archetypes) {
    archetypeById.set(a.archetypeId, a);
  }

  const toLowerMap = (rec: Record<string, string>) => {
    const map = new Map<string, { alias: string; target: string }>();
    for (const [alias, target] of Object.entries(rec)) {
      map.set(alias.toLowerCase(), { alias, target });
    }
    return map;
  };

  return {
    unitByCharId,
    unitByChessId,
    unitByNameLower,
    bondById,
    bondByNameLower,
    equipById,
    equipByNameLower,
    strategyById,
    strategyByNameLower,
    archetypeById,
    slangOperatorsLower: toLowerMap(ctx.slangDict.operators),
    slangBondsLower: toLowerMap(ctx.slangDict.bonds),
    slangEquipsLower: toLowerMap(ctx.slangDict.equips),
    slangStrategiesLower: toLowerMap(ctx.slangDict.strategies),
    slangArchetypesLower: toLowerMap(ctx.slangDict.archetypes),
  };
}

function resolveUnit(
  idx: BundleLookupIndex,
  rawQuery: string,
  allowFuzzy = false,
): ResolvedResult<UnitDef> | undefined {
  const q = rawQuery.trim();
  if (!q) return undefined;
  const qLower = q.toLowerCase();

  const byChar = idx.unitByCharId.get(q);
  if (byChar) return { entity: byChar, via: 'id', matchedKey: q };

  const byChess = idx.unitByChessId.get(q);
  if (byChess) return { entity: byChess, via: 'id', matchedKey: q };

  const byName = idx.unitByNameLower.get(qLower);
  if (byName) return { entity: byName, via: 'name', matchedKey: byName.name };

  const slang = idx.slangOperatorsLower.get(qLower);
  if (slang) {
    const u = idx.unitByCharId.get(slang.target) ?? idx.unitByNameLower.get(slang.target.toLowerCase());
    if (u) return { entity: u, via: 'slang', matchedKey: slang.alias };
  }

  if (allowFuzzy) {
    for (const u of idx.unitByChessId.values()) {
      if (u.name.toLowerCase().includes(qLower) || u.charId.toLowerCase().includes(qLower)) {
        return { entity: u, via: 'fuzzy', matchedKey: u.name };
      }
    }
  }
  return undefined;
}

function resolveBond(
  idx: BundleLookupIndex,
  rawQuery: string,
  allowFuzzy = false,
): ResolvedResult<BondDef> | undefined {
  const q = rawQuery.trim();
  if (!q) return undefined;
  const qLower = q.toLowerCase();

  const byId = idx.bondById.get(q);
  if (byId) return { entity: byId, via: 'id', matchedKey: q };

  const byName = idx.bondByNameLower.get(qLower);
  if (byName) return { entity: byName, via: 'name', matchedKey: byName.name };

  const slang = idx.slangBondsLower.get(qLower);
  if (slang) {
    const b = idx.bondById.get(slang.target) ?? idx.bondByNameLower.get(slang.target.toLowerCase());
    if (b) return { entity: b, via: 'slang', matchedKey: slang.alias };
  }

  if (allowFuzzy) {
    for (const b of idx.bondById.values()) {
      if (b.name.toLowerCase().includes(qLower) || b.bondId.toLowerCase().includes(qLower)) {
        return { entity: b, via: 'fuzzy', matchedKey: b.name };
      }
    }
  }
  return undefined;
}

function resolveEquip(
  idx: BundleLookupIndex,
  rawQuery: string,
  allowFuzzy = false,
): ResolvedResult<EquipDef> | undefined {
  const q = rawQuery.trim();
  if (!q) return undefined;
  const qLower = q.toLowerCase();

  const byId = idx.equipById.get(q);
  if (byId) return { entity: byId, via: 'id', matchedKey: q };

  const byName = idx.equipByNameLower.get(qLower);
  if (byName) return { entity: byName, via: 'name', matchedKey: byName.name };

  const slang = idx.slangEquipsLower.get(qLower);
  if (slang) {
    const e = idx.equipById.get(slang.target) ?? idx.equipByNameLower.get(slang.target.toLowerCase());
    if (e) return { entity: e, via: 'slang', matchedKey: slang.alias };
  }

  if (allowFuzzy) {
    for (const e of idx.equipById.values()) {
      if (e.name.toLowerCase().includes(qLower) || e.trapId.toLowerCase().includes(qLower)) {
        return { entity: e, via: 'fuzzy', matchedKey: e.name };
      }
    }
  }
  return undefined;
}

function resolveStrategy(
  idx: BundleLookupIndex,
  rawQuery: string,
  allowFuzzy = false,
): ResolvedResult<StrategyDef> | undefined {
  const q = rawQuery.trim();
  if (!q) return undefined;
  const qLower = q.toLowerCase();

  const byId = idx.strategyById.get(q);
  if (byId) return { entity: byId, via: 'id', matchedKey: q };

  const byName = idx.strategyByNameLower.get(qLower);
  if (byName) return { entity: byName, via: 'name', matchedKey: byName.name };

  const slang = idx.slangStrategiesLower.get(qLower);
  if (slang) {
    const s = idx.strategyById.get(slang.target) ?? idx.strategyByNameLower.get(slang.target.toLowerCase());
    if (s) return { entity: s, via: 'slang', matchedKey: slang.alias };
  }

  if (allowFuzzy) {
    for (const s of idx.strategyById.values()) {
      if (s.name.toLowerCase().includes(qLower) || s.bandId.toLowerCase().includes(qLower)) {
        return { entity: s, via: 'fuzzy', matchedKey: s.name };
      }
    }
  }
  return undefined;
}

function dedup<T>(items: readonly T[]): T[] {
  return [...new Set(items)];
}

// ============================================================================
// Tool 1: lookup_entity
// ============================================================================

export interface LookupEntityInput {
  query: string;
  kind?: 'unit' | 'bond' | 'equip' | 'strategy' | 'all';
}

export interface LookupUnitPayload {
  kind: 'unit';
  resolvedVia: ResolutionSource;
  matchedKey?: string;
  charId: string;
  chessId: string;
  name: string;
  tier: UnitTier;
  buyCost: number;
  sellPrice: number;
  bondIds: string[];
  bondNames: string[];
  firstBondId?: string;
  firstBondName?: string;
  coreBondIds: string[];
  subBondIds: string[];
  singleCoreMandatoryBond?: { bondId: string; name: string };
  isHidden: boolean;
  isSpecialPolicyUnit: boolean;
  isDiySlot: boolean;
  defaultSkillId: string;
  defaultEquipId?: string;
  baseStats: UnitDef['baseStats'];
  garrisons: UnitDef['garrisons'];
  mechanicsCompatibility: UnitMechanicsCompatibility;
}

export interface LookupBondPayload {
  kind: 'bond';
  resolvedVia: ResolutionSource;
  matchedKey?: string;
  bondId: string;
  name: string;
  category: BondDef['category'];
  activeCounts: number[];
  activeType: BondDef['activeType'];
  noStack: boolean;
  noSelect: boolean;
  immuneToBan: boolean;
  transferEquipId?: string;
  transferEquipName?: string;
  buffBlackboard: Record<string, number>;
  descRendered: string;
  unitCount: number;
  units: Array<{
    charId: string;
    chessId: string;
    name: string;
    tier: UnitTier;
    firstBondId?: string;
  }>;
}

export interface LookupEquipPayload {
  kind: 'equip';
  resolvedVia: ResolutionSource;
  matchedKey?: string;
  trapId: string;
  name: string;
  tier: number;
  price: number;
  isNonShop: boolean;
  noMerge: boolean;
  canGiveBond: boolean;
  giveBondId?: string;
  giveBondName?: string;
  canFuse: boolean;
  fuseWith?: string[];
  fuseResult?: string;
  retrievalKind?: EquipDef['retrievalKind'];
  searchRule?: EquipDef['searchRule'];
  buffEffects: EquipDef['buffEffects'];
  descRendered: string;
}

export interface LookupStrategyPayload {
  kind: 'strategy';
  resolvedVia: ResolutionSource;
  matchedKey?: string;
  bandId: string;
  name: string;
  initiatorCharId?: string;
  hp: number;
  effectsDesc: string;
  mechanicsNotes?: string;
}

export type LookupEntityMatch =
  | LookupUnitPayload
  | LookupBondPayload
  | LookupEquipPayload
  | LookupStrategyPayload;

export interface LookupEntityResult {
  query: string;
  found: boolean;
  matches: LookupEntityMatch[];
  archetypeSlangHint?: { alias: string; description: string };
}

export function lookup_entity(
  input: LookupEntityInput,
  ctxOptions?: BridgeContextOptions,
): LookupEntityResult {
  const ctx = createBridgeContext(ctxOptions);
  const idx = buildLookupIndex(ctx);
  const query = String(input.query ?? '').trim();
  const kind = input.kind ?? 'all';
  const matches: LookupEntityMatch[] = [];

  if (!query) {
    return { query, found: false, matches: [] };
  }

  const formatUnit = (res: ResolvedResult<UnitDef>): LookupUnitPayload => {
    const u = res.entity;
    const firstBondId = getUnitFirstBondId(u);
    const { coreBondIds, subBondIds } = resolveUnitBondPartition(u, idx.bondById);
    const singleCoreId = coreBondIds.length === 1 ? coreBondIds[0] : undefined;
    return {
      kind: 'unit',
      resolvedVia: res.via,
      matchedKey: res.matchedKey,
      charId: u.charId,
      chessId: u.chessId,
      name: u.name,
      tier: u.tier,
      buyCost: u.buyCost,
      sellPrice: u.sellPrice,
      bondIds: [...u.bondIds],
      bondNames: u.bondIds.map((b) => idx.bondById.get(b)?.name ?? b),
      firstBondId,
      firstBondName: firstBondId ? idx.bondById.get(firstBondId)?.name : undefined,
      coreBondIds,
      subBondIds,
      singleCoreMandatoryBond: singleCoreId
        ? { bondId: singleCoreId, name: idx.bondById.get(singleCoreId)?.name ?? singleCoreId }
        : undefined,
      isHidden: u.isHidden,
      isSpecialPolicyUnit: u.isSpecialPolicyUnit,
      isDiySlot: u.isDiySlot,
      defaultSkillId: u.defaultSkillId,
      defaultEquipId: u.defaultEquipId,
      baseStats: u.baseStats,
      garrisons: u.garrisons,
      mechanicsCompatibility: computeUnitMechanicsCompatibility(u),
    };
  };

  const formatBond = (res: ResolvedResult<BondDef>): LookupBondPayload => {
    const b = res.entity;
    const members = ctx.bundle.units.filter((u) => u.bondIds.includes(b.bondId));
    return {
      kind: 'bond',
      resolvedVia: res.via,
      matchedKey: res.matchedKey,
      bondId: b.bondId,
      name: b.name,
      category: b.category,
      activeCounts: b.activeCounts,
      activeType: b.activeType,
      noStack: b.noStack,
      noSelect: b.noSelect,
      immuneToBan: b.immuneToBan,
      transferEquipId: b.transferEquipId,
      transferEquipName: b.transferEquipId ? idx.equipById.get(b.transferEquipId)?.name : undefined,
      buffBlackboard: b.buffBlackboard,
      descRendered: b.descRendered,
      unitCount: members.length,
      units: members.map((u) => ({
        charId: u.charId,
        chessId: u.chessId,
        name: u.name,
        tier: u.tier,
        firstBondId: getUnitFirstBondId(u),
      })),
    };
  };

  const formatEquip = (res: ResolvedResult<EquipDef>): LookupEquipPayload => {
    const e = res.entity;
    return {
      kind: 'equip',
      resolvedVia: res.via,
      matchedKey: res.matchedKey,
      trapId: e.trapId,
      name: e.name,
      tier: e.tier,
      price: e.price,
      isNonShop: e.isNonShop,
      noMerge: e.noMerge,
      canGiveBond: e.canGiveBond,
      giveBondId: e.giveBondId,
      giveBondName: e.giveBondId ? idx.bondById.get(e.giveBondId)?.name : undefined,
      canFuse: e.canFuse,
      fuseWith: e.fuseWith,
      fuseResult: e.fuseResult,
      retrievalKind: e.retrievalKind,
      searchRule: e.searchRule,
      buffEffects: e.buffEffects,
      descRendered: e.descRendered,
    };
  };

  const formatStrategy = (res: ResolvedResult<StrategyDef>): LookupStrategyPayload => {
    const s = res.entity;
    return {
      kind: 'strategy',
      resolvedVia: res.via,
      matchedKey: res.matchedKey,
      bandId: s.bandId,
      name: s.name,
      initiatorCharId: s.initiatorCharId,
      hp: s.hp,
      effectsDesc: s.effectsDesc,
      mechanicsNotes: s.mechanicsNotes,
    };
  };

  // Pass 1: Exact ID, official name, or slang alias
  if (kind === 'all' || kind === 'unit') {
    const u = resolveUnit(idx, query, false);
    if (u) matches.push(formatUnit(u));
  }
  if (kind === 'all' || kind === 'bond') {
    const b = resolveBond(idx, query, false);
    if (b) matches.push(formatBond(b));
  }
  if (kind === 'all' || kind === 'equip') {
    const e = resolveEquip(idx, query, false);
    if (e) matches.push(formatEquip(e));
  }
  if (kind === 'all' || kind === 'strategy') {
    const s = resolveStrategy(idx, query, false);
    if (s) matches.push(formatStrategy(s));
  }

  // Pass 2: Substring fuzzy fallback if no exact match
  if (matches.length === 0) {
    if (kind === 'all' || kind === 'unit') {
      const u = resolveUnit(idx, query, true);
      if (u) matches.push(formatUnit(u));
    }
    if (kind === 'all' || kind === 'bond') {
      const b = resolveBond(idx, query, true);
      if (b) matches.push(formatBond(b));
    }
    if (kind === 'all' || kind === 'equip') {
      const e = resolveEquip(idx, query, true);
      if (e) matches.push(formatEquip(e));
    }
    if (kind === 'all' || kind === 'strategy') {
      const s = resolveStrategy(idx, query, true);
      if (s) matches.push(formatStrategy(s));
    }
  }

  const archSlang = idx.slangArchetypesLower.get(query.toLowerCase());
  return {
    query,
    found: matches.length > 0 || Boolean(archSlang),
    matches,
    archetypeSlangHint: archSlang
      ? { alias: archSlang.alias, description: archSlang.target }
      : undefined,
  };
}

// ============================================================================
// Tool 2: eval_ban_survival
// ============================================================================

export interface EvalBanSurvivalInput {
  modeId?: string;
  bannedBondIds?: string[];
  targetUnitIds?: string[];
  targetBondIds?: string[];
}

export interface SingleCoreTrapWarning {
  charId: string;
  unitName: string;
  mandatoryCoreBondId: string;
  mandatoryCoreBondName: string;
  wasExplicitlyListed: boolean;
  currentlyBanned: boolean;
  message: string;
}

export interface EvalBanSurvivalResult {
  modeId?: string;
  modeName?: string;
  effectiveBannedBondIds: string[];
  ignoredImmuneBanIds: string[];
  aliveBondIds: string[];
  mustAliveBonds: string[];
  mustAliveBondNames: string[];
  hiddenMandatoryBonds: Array<{ bondId: string; name: string; requiredByUnits: string[] }>;
  singleCoreTraps: SingleCoreTrapWarning[];
  anyOfBondGroups: Array<{
    charId: string;
    unitName: string;
    kind: 'core' | 'sub';
    bondIds: string[];
    bondNames: string[];
  }>;
  targetUnitsStatus: Array<{
    query: string;
    charId: string;
    chessId: string;
    name: string;
    tier: UnitTier;
    alive: boolean;
    reason: string;
    coreBondIds: string[];
    subBondIds: string[];
    firstBondId?: string;
    defaultSkillId: string;
    defaultEquipId?: string;
  }>;
  targetBondsStatus: Array<{
    query: string;
    bondId: string;
    name: string;
    category: BondDef['category'];
    alive: boolean;
    isImmune: boolean;
    aliveUnitCount: number;
    totalUnitCount: number;
  }>;
  unresolvedQueries: string[];
  favorableBans: Array<{
    bondId: string;
    name: string;
    category: BondDef['category'];
    affectedUnitsCount: number;
  }>;
  allTargetsAlive: boolean;
  poolStats: {
    totalVisibleShopUnits: number;
    aliveVisibleShopUnits: number;
    overallCompressionRate: number;
    tierStats: ReturnType<typeof simulateBanPool>['tierStats'];
  };
}

export function eval_ban_survival(
  input: EvalBanSurvivalInput,
  ctxOptions?: BridgeContextOptions,
): EvalBanSurvivalResult {
  const ctx = createBridgeContext(ctxOptions);
  const idx = buildLookupIndex(ctx);
  const unresolvedQueries: string[] = [];

  const resolvedBannedBondIds: string[] = [];
  for (const raw of input.bannedBondIds ?? []) {
    const b = resolveBond(idx, raw);
    if (b) {
      resolvedBannedBondIds.push(b.entity.bondId);
    } else {
      unresolvedQueries.push(`bannedBond:${raw}`);
    }
  }

  const resolvedTargetBonds: Array<{ query: string; bond: BondDef }> = [];
  for (const raw of input.targetBondIds ?? []) {
    const b = resolveBond(idx, raw);
    if (b) {
      resolvedTargetBonds.push({ query: raw, bond: b.entity });
    } else {
      unresolvedQueries.push(`targetBond:${raw}`);
    }
  }

  const resolvedTargetUnits: Array<{ query: string; unit: UnitDef }> = [];
  for (const raw of input.targetUnitIds ?? []) {
    const u = resolveUnit(idx, raw);
    if (u) {
      resolvedTargetUnits.push({ query: raw, unit: u.entity });
    } else {
      unresolvedQueries.push(`targetUnit:${raw}`);
    }
  }

  const banResult = simulateBanPool({
    bundle: ctx.bundle,
    modeId: input.modeId,
    bannedBondIds: resolvedBannedBondIds,
  });

  const explicitBondSet = new Set(resolvedTargetBonds.map((tb) => tb.bond.bondId));
  const effectiveBanSet = new Set(banResult.effectiveBannedBondIds);
  const mustAliveSet = new Set<string>();
  const hiddenRequiredBy = new Map<string, string[]>();
  const singleCoreTraps: SingleCoreTrapWarning[] = [];
  const anyOfBondGroups: EvalBanSurvivalResult['anyOfBondGroups'] = [];

  for (const tb of resolvedTargetBonds) {
    if (!tb.bond.immuneToBan) {
      mustAliveSet.add(tb.bond.bondId);
    }
  }

  const targetUnitsStatus: EvalBanSurvivalResult['targetUnitsStatus'] = [];
  for (const { query, unit } of resolvedTargetUnits) {
    const status = banResult.unitStatuses[unit.chessId];
    const { coreBondIds, subBondIds } = resolveUnitBondPartition(unit, idx.bondById);
    const hasImmuneBond = unit.bondIds.some((b) => idx.bondById.get(b)?.immuneToBan === true);

    targetUnitsStatus.push({
      query,
      charId: unit.charId,
      chessId: unit.chessId,
      name: unit.name,
      tier: unit.tier,
      alive: status?.alive ?? true,
      reason: status?.reason ?? '存活',
      coreBondIds,
      subBondIds,
      firstBondId: getUnitFirstBondId(unit),
      defaultSkillId: unit.defaultSkillId,
      defaultEquipId: unit.defaultEquipId,
    });

    if (coreBondIds.length === 1) {
      const mandatoryBondId = coreBondIds[0]!;
      const bondDef = idx.bondById.get(mandatoryBondId);
      const bondName = bondDef?.name ?? mandatoryBondId;
      mustAliveSet.add(mandatoryBondId);
      const wasExplicitlyListed = explicitBondSet.has(mandatoryBondId);
      const currentlyBanned = effectiveBanSet.has(mandatoryBondId);

      if (!wasExplicitlyListed) {
        const list = hiddenRequiredBy.get(mandatoryBondId) ?? [];
        list.push(`${unit.name}(${unit.charId})`);
        hiddenRequiredBy.set(mandatoryBondId, list);
      }

      singleCoreTraps.push({
        charId: unit.charId,
        unitName: unit.name,
        mandatoryCoreBondId: mandatoryBondId,
        mandatoryCoreBondName: bondName,
        wasExplicitlyListed,
        currentlyBanned,
        message: wasExplicitlyListed
          ? `单核心干员【${unit.name}】唯一核心盟约为【${bondName}】(${mandatoryBondId})，该盟约被 Ban 时整卡禁用`
          : `隐形核心 Ban 陷阱：【${unit.name}】唯一核心盟约为【${bondName}】(${mandatoryBondId})（未在目标盟约列表中显式提及），一旦【${bondName}】被 Ban 将连带禁用【${unit.name}】`,
      });
    } else if (coreBondIds.length > 1) {
      anyOfBondGroups.push({
        charId: unit.charId,
        unitName: unit.name,
        kind: 'core',
        bondIds: coreBondIds,
        bondNames: coreBondIds.map((b) => idx.bondById.get(b)?.name ?? b),
      });
    } else if (!hasImmuneBond && subBondIds.length === 1) {
      const mandatorySubId = subBondIds[0]!;
      mustAliveSet.add(mandatorySubId);
      if (!explicitBondSet.has(mandatorySubId)) {
        const list = hiddenRequiredBy.get(mandatorySubId) ?? [];
        list.push(`${unit.name}(${unit.charId})`);
        hiddenRequiredBy.set(mandatorySubId, list);
      }
    } else if (!hasImmuneBond && subBondIds.length > 1) {
      anyOfBondGroups.push({
        charId: unit.charId,
        unitName: unit.name,
        kind: 'sub',
        bondIds: subBondIds,
        bondNames: subBondIds.map((b) => idx.bondById.get(b)?.name ?? b),
      });
    }
  }

  const targetBondsStatus: EvalBanSurvivalResult['targetBondsStatus'] = resolvedTargetBonds.map(
    ({ query, bond }) => {
      const summary = banResult.bondSummaries[bond.bondId];
      return {
        query,
        bondId: bond.bondId,
        name: bond.name,
        category: bond.category,
        alive: !(summary?.isBanned ?? false),
        isImmune: bond.immuneToBan,
        aliveUnitCount: summary?.aliveUnits.length ?? 0,
        totalUnitCount: summary?.totalUnits ?? 0,
      };
    },
  );

  // Recommend favorable bans: non-immune, non-mandatory bonds that do not kill any target unit
  // and compress the shop pool the most.
  const targetUnitSet = new Set(resolvedTargetUnits.map((t) => t.unit.chessId));
  const anyOfProtectedBonds = new Set<string>();
  for (const grp of anyOfBondGroups) {
    // Avoid suggesting banning a bond that is the sole remaining survivor of a multi-bond target
    const aliveInGrp = grp.bondIds.filter((b) => !effectiveBanSet.has(b));
    if (aliveInGrp.length <= 1) {
      for (const b of aliveInGrp) {
        anyOfProtectedBonds.add(b);
      }
    }
  }

  const favorableBans: EvalBanSurvivalResult['favorableBans'] = [];
  for (const bond of ctx.bundle.bonds) {
    if (
      bond.immuneToBan ||
      mustAliveSet.has(bond.bondId) ||
      effectiveBanSet.has(bond.bondId) ||
      anyOfProtectedBonds.has(bond.bondId)
    ) {
      continue;
    }
    const hypothetical = simulateBanPool({
      bundle: ctx.bundle,
      modeId: input.modeId,
      bannedBondIds: [...resolvedBannedBondIds, bond.bondId],
    });
    const killsAnyTarget = [...targetUnitSet].some(
      (cid) => hypothetical.unitStatuses[cid]?.alive === false,
    );
    if (killsAnyTarget) {
      continue;
    }
    const deltaBanned = banResult.aliveVisibleShopUnits - hypothetical.aliveVisibleShopUnits;
    if (deltaBanned > 0) {
      favorableBans.push({
        bondId: bond.bondId,
        name: bond.name,
        category: bond.category,
        affectedUnitsCount: deltaBanned,
      });
    }
  }
  favorableBans.sort((a, b) => b.affectedUnitsCount - a.affectedUnitsCount);

  const mustAliveBonds = [...mustAliveSet];
  const hiddenMandatoryBonds = [...hiddenRequiredBy.entries()].map(([bondId, requiredByUnits]) => ({
    bondId,
    name: idx.bondById.get(bondId)?.name ?? bondId,
    requiredByUnits,
  }));

  const allTargetsAlive =
    targetUnitsStatus.every((u) => u.alive) && targetBondsStatus.every((b) => b.alive);

  return {
    modeId: banResult.modeId,
    modeName: banResult.modeName,
    effectiveBannedBondIds: banResult.effectiveBannedBondIds,
    ignoredImmuneBanIds: banResult.ignoredImmuneBanIds,
    aliveBondIds: banResult.aliveBondIds,
    mustAliveBonds,
    mustAliveBondNames: mustAliveBonds.map((b) => idx.bondById.get(b)?.name ?? b),
    hiddenMandatoryBonds,
    singleCoreTraps,
    anyOfBondGroups,
    targetUnitsStatus,
    targetBondsStatus,
    unresolvedQueries,
    favorableBans: favorableBans.slice(0, 8),
    allTargetsAlive,
    poolStats: {
      totalVisibleShopUnits: banResult.totalVisibleShopUnits,
      aliveVisibleShopUnits: banResult.aliveVisibleShopUnits,
      overallCompressionRate: banResult.overallCompressionRate,
      tierStats: banResult.tierStats,
    },
  };
}

// ============================================================================
// Tool 3: calc_stacking
// ============================================================================

export interface CalcStackingUnitInput {
  instanceId?: string;
  unitId: string;
  rank?: UnitRank;
  hasIsomer?: boolean;
  equipIds?: string[];
  transferBondIds?: string[];
}

export interface CalcStackingRelationInput {
  fromInstanceId: string;
  toInstanceId: string;
  slot: DirectionSlot | 'front_of' | 'back_of';
}

export interface CalcStackingInput {
  units: CalcStackingUnitInput[];
  relations?: CalcStackingRelationInput[];
  activatedBondIds?: string[];
  mechanicsConfig?: Partial<MechanicsConfig>;
}

export interface CalcStackingResult extends StackingSetupResult {
  bondTotalsNamed: Record<string, { bondName: string; total: number }>;
  unresolvedReferences: string[];
}

function normalizeDirectionSlot(slot: CalcStackingRelationInput['slot']): DirectionSlot {
  if (slot === 'front_of') return 'front_1';
  if (slot === 'back_of') return 'back_1';
  return slot;
}

export function calc_stacking(
  input: CalcStackingInput,
  ctxOptions?: BridgeContextOptions,
): CalcStackingResult {
  const ctx = createBridgeContext(ctxOptions);
  const idx = buildLookupIndex(ctx);
  const unresolvedReferences: string[] = [];

  const placedUnits: StackingPlacedUnit[] = [];
  const usedIds = new Set<string>();

  for (let i = 0; i < (input.units ?? []).length; i += 1) {
    const raw = input.units[i]!;
    const resolvedUnit = resolveUnit(idx, raw.unitId);
    if (!resolvedUnit) {
      unresolvedReferences.push(`unit:${raw.unitId}`);
      continue;
    }

    let instanceId = raw.instanceId?.trim() || resolvedUnit.entity.charId;
    if (usedIds.has(instanceId)) {
      instanceId = `${instanceId}_${i + 1}`;
    }
    usedIds.add(instanceId);

    const equips: EquipDef[] = [];
    for (const eqRaw of raw.equipIds ?? []) {
      const resolvedEq = resolveEquip(idx, eqRaw);
      if (resolvedEq) {
        equips.push(resolvedEq.entity);
      } else {
        unresolvedReferences.push(`equip:${eqRaw}`);
      }
    }

    const transferBondIds: string[] = [];
    for (const bRaw of raw.transferBondIds ?? []) {
      const resolvedB = resolveBond(idx, bRaw);
      if (resolvedB) {
        transferBondIds.push(resolvedB.entity.bondId);
      } else {
        unresolvedReferences.push(`transferBond:${bRaw}`);
      }
    }

    placedUnits.push({
      instanceId,
      unit: resolvedUnit.entity,
      rank: raw.rank ?? 'normal',
      hasIsomer: raw.hasIsomer,
      equips: equips.length > 0 ? equips : undefined,
      transferBondIds: transferBondIds.length > 0 ? transferBondIds : undefined,
    });
  }

  let resolvedActivatedBonds: string[] | undefined;
  if (input.activatedBondIds) {
    resolvedActivatedBonds = [];
    for (const bRaw of input.activatedBondIds) {
      const b = resolveBond(idx, bRaw);
      if (b) {
        resolvedActivatedBonds.push(b.entity.bondId);
      } else {
        unresolvedReferences.push(`activatedBond:${bRaw}`);
      }
    }
  }

  const relations: StackingTopologyRelation[] = (input.relations ?? []).map((r) => ({
    fromInstanceId: r.fromInstanceId,
    toInstanceId: r.toInstanceId,
    slot: normalizeDirectionSlot(r.slot),
  }));

  const res = calculateStackingSetup({
    bundle: ctx.bundle,
    units: placedUnits,
    relations,
    activatedBondIds: resolvedActivatedBonds,
    mechanicsConfig: input.mechanicsConfig,
  });

  const bondTotalsNamed: Record<string, { bondName: string; total: number }> = {};
  for (const [bondId, total] of Object.entries(res.bondTotals)) {
    bondTotalsNamed[bondId] = {
      bondName: idx.bondById.get(bondId)?.name ?? bondId,
      total,
    };
  }

  return {
    ...res,
    bondTotalsNamed,
    unresolvedReferences,
  };
}

// ============================================================================
// Tool 4: find_search_paths
// ============================================================================

export interface FindSearchPathsInput {
  targetId: string;
  bannedBondIds?: string[];
  modeId?: string;
  shopLevelL?: UnitTier;
  maxSteps?: 1 | 2 | 3;
  maxResults?: number;
  anchorId?: string;
  tool?: SearchToolType;
  isUpgraded?: boolean;
  ownedCopies?: number;
  anchorRank?: UnitRank;
}

export interface CompactSearchStep {
  stepIndex: number;
  anchorCharId: string;
  anchorName: string;
  anchorTier: UnitTier;
  firstBondId?: string;
  firstBondName?: string;
  targetCharId: string;
  targetName: string;
  targetTier: UnitTier;
  shopLevelL: UnitTier;
  tool: SearchToolType;
  probability: number;
  candidateCount: number;
  candidateNames: string[];
  isEmptySetFallback: boolean;
  note?: string;
}

export interface CompactSearchPath {
  steps: CompactSearchStep[];
  combinedProbability: number;
  isGuaranteed: boolean;
}

export interface FindSearchPathsResult {
  foundTarget: boolean;
  target?: {
    charId: string;
    chessId: string;
    name: string;
    tier: UnitTier;
    bondIds: string[];
    firstBondId?: string;
    firstBondName?: string;
  };
  targetAlive: boolean;
  effectiveBannedBondIds: string[];
  shopLevelL: UnitTier;
  singleStepPaths: CompactSearchPath[];
  multiStepPaths: CompactSearchPath[];
  directAnchorEvaluation?: {
    anchorCharId: string;
    anchorName: string;
    firstBondId?: string;
    firstBondName?: string;
    shopLevelL: UnitTier;
    tool: SearchToolType;
    candidateCount: number;
    isEmptySetFallback: boolean;
    isMimicGuaranteed: boolean;
    candidates: Array<{
      charId: string;
      name: string;
      tier: UnitTier;
      probability: number;
      upgradedProbability?: number;
    }>;
    note?: string;
  };
  unresolvedQueries: string[];
}

export function find_search_paths(
  input: FindSearchPathsInput,
  ctxOptions?: BridgeContextOptions,
): FindSearchPathsResult {
  const ctx = createBridgeContext(ctxOptions);
  const idx = buildLookupIndex(ctx);
  const unresolvedQueries: string[] = [];

  const resolvedTarget = resolveUnit(idx, input.targetId);
  const shopLevelL: UnitTier = input.shopLevelL ?? 6;

  const resolvedBannedBondIds: string[] = [];
  for (const raw of input.bannedBondIds ?? []) {
    const b = resolveBond(idx, raw);
    if (b) {
      resolvedBannedBondIds.push(b.entity.bondId);
    } else {
      unresolvedQueries.push(`bannedBond:${raw}`);
    }
  }

  const banResult = simulateBanPool({
    bundle: ctx.bundle,
    modeId: input.modeId,
    bannedBondIds: resolvedBannedBondIds,
  });

  if (!resolvedTarget) {
    unresolvedQueries.push(`target:${input.targetId}`);
    return {
      foundTarget: false,
      targetAlive: false,
      effectiveBannedBondIds: banResult.effectiveBannedBondIds,
      shopLevelL,
      singleStepPaths: [],
      multiStepPaths: [],
      unresolvedQueries,
    };
  }

  const targetUnit = resolvedTarget.entity;
  const targetFirstBond = getUnitFirstBondId(targetUnit);

  const reverseRes = findReverseRetrievalPaths({
    bundle: ctx.bundle,
    banResult,
    targetId: targetUnit.chessId,
    maxLevelL: shopLevelL,
    maxSteps: input.maxSteps ?? 3,
    maxResults: input.maxResults ?? 15,
  });

  const formatPath = (p: (typeof reverseRes.allPaths)[number]): CompactSearchPath => ({
    steps: p.steps.map((s) => ({
      stepIndex: s.stepIndex,
      anchorCharId: s.anchor.charId,
      anchorName: s.anchor.name,
      anchorTier: s.anchor.tier,
      firstBondId: s.firstBondId,
      firstBondName: s.firstBondId ? idx.bondById.get(s.firstBondId)?.name : undefined,
      targetCharId: s.target.charId,
      targetName: s.target.name,
      targetTier: s.target.tier,
      shopLevelL: s.shopLevelL,
      tool: s.tool,
      probability: Number(s.probability.toFixed(4)),
      candidateCount: s.candidateCount,
      candidateNames: s.candidates.map((c) => c.name),
      isEmptySetFallback: s.isEmptySetFallback,
      note: s.note,
    })),
    combinedProbability: Number(p.combinedProbability.toFixed(4)),
    isGuaranteed: p.isGuaranteed,
  });

  let directAnchorEvaluation: FindSearchPathsResult['directAnchorEvaluation'];
  if (input.anchorId) {
    const resolvedAnchor = resolveUnit(idx, input.anchorId);
    if (resolvedAnchor) {
      const evalRes = evaluateRetrievalCandidates({
        bundle: ctx.bundle,
        banResult,
        anchorChessId: resolvedAnchor.entity.chessId,
        shopLevelL,
        tool: input.tool ?? 'pager_module',
        isUpgraded: input.isUpgraded,
        ownedCopies: input.ownedCopies,
        anchorRank: input.anchorRank,
      });
      directAnchorEvaluation = {
        anchorCharId: evalRes.anchor.charId,
        anchorName: evalRes.anchor.name,
        firstBondId: evalRes.firstBondId,
        firstBondName: evalRes.firstBondId ? idx.bondById.get(evalRes.firstBondId)?.name : undefined,
        shopLevelL: evalRes.shopLevelL,
        tool: evalRes.tool,
        candidateCount: evalRes.candidateCount,
        isEmptySetFallback: evalRes.isEmptySetFallback,
        isMimicGuaranteed: evalRes.isMimicGuaranteed,
        candidates: evalRes.candidates.map((c) => ({
          charId: c.unit.charId,
          name: c.unit.name,
          tier: c.unit.tier,
          probability: Number(c.probability.toFixed(4)),
          upgradedProbability:
            c.upgradedProbability !== undefined
              ? Number(c.upgradedProbability.toFixed(4))
              : undefined,
        })),
        note: evalRes.note,
      };
    } else {
      unresolvedQueries.push(`anchor:${input.anchorId}`);
    }
  } else if (reverseRes.singleStepPaths.length > 0) {
    // Also evaluate the top single-step anchor via evaluateRetrievalCandidates for full pool transparency
    const topStep = reverseRes.singleStepPaths[0]!.steps[0]!;
    const evalRes = evaluateRetrievalCandidates({
      bundle: ctx.bundle,
      banResult,
      anchorChessId: topStep.anchor.chessId,
      shopLevelL: topStep.shopLevelL,
      tool: topStep.tool,
    });
    directAnchorEvaluation = {
      anchorCharId: evalRes.anchor.charId,
      anchorName: evalRes.anchor.name,
      firstBondId: evalRes.firstBondId,
      firstBondName: evalRes.firstBondId ? idx.bondById.get(evalRes.firstBondId)?.name : undefined,
      shopLevelL: evalRes.shopLevelL,
      tool: evalRes.tool,
      candidateCount: evalRes.candidateCount,
      isEmptySetFallback: evalRes.isEmptySetFallback,
      isMimicGuaranteed: evalRes.isMimicGuaranteed,
      candidates: evalRes.candidates.map((c) => ({
        charId: c.unit.charId,
        name: c.unit.name,
        tier: c.unit.tier,
        probability: Number(c.probability.toFixed(4)),
        upgradedProbability:
          c.upgradedProbability !== undefined
            ? Number(c.upgradedProbability.toFixed(4))
            : undefined,
      })),
      note: evalRes.note,
    };
  }

  return {
    foundTarget: true,
    target: {
      charId: targetUnit.charId,
      chessId: targetUnit.chessId,
      name: targetUnit.name,
      tier: targetUnit.tier,
      bondIds: [...targetUnit.bondIds],
      firstBondId: targetFirstBond,
      firstBondName: targetFirstBond ? idx.bondById.get(targetFirstBond)?.name : undefined,
    },
    targetAlive: reverseRes.targetAlive,
    effectiveBannedBondIds: banResult.effectiveBannedBondIds,
    shopLevelL,
    singleStepPaths: reverseRes.singleStepPaths.map(formatPath),
    multiStepPaths: reverseRes.multiStepPaths.map(formatPath),
    directAnchorEvaluation,
    unresolvedQueries,
  };
}

// ============================================================================
// Tool 5: recall_archetypes_and_transitions
// ============================================================================

export interface RecallArchetypesInput {
  bondIds?: string[];
  unitIds?: string[];
  keyword?: string;
  bannedBondIds?: string[];
  modeId?: string;
  includeBlocked?: boolean;
  limit?: number;
}

export interface RecalledArchetypeSummary {
  archetypeId: string;
  title: string;
  origin: ArchetypeCard['origin'];
  verificationStatus: ArchetypeCard['verificationStatus'];
  playableUnderBan: boolean;
  missingBonds: string[];
  missingUnits: string[];
  relevanceScore: number;
  matchedReasons: string[];
  primaryBonds: string[];
  secondaryBonds: string[];
  mustAliveBonds: string[];
  mainCarries: string[];
  earlyTransition: string;
  levelingRhythm: string;
  pivotTargets: string[];
}

export interface RecalledTransitionSummary {
  moduleId: string;
  name: string;
  stageRange: TransitionModule['stageRange'];
  playableUnderBan: boolean;
  missingBonds: string[];
  relevanceScore: number;
  matchedReasons: string[];
  coveredBonds: string[];
  coreUnits: TransitionModule['coreUnits'];
  econAndPositionTips: string[];
  reusableByArchetypes: string[];
}

export interface RecallArchetypesResult {
  effectiveBannedBondIds: string[];
  archetypes: RecalledArchetypeSummary[];
  transitionModules: RecalledTransitionSummary[];
  totalArchetypesInBundle: number;
  totalTransitionModulesInBundle: number;
  unresolvedQueries: string[];
}

export function recall_archetypes_and_transitions(
  input: RecallArchetypesInput = {},
  ctxOptions?: BridgeContextOptions,
): RecallArchetypesResult {
  const ctx = createBridgeContext(ctxOptions);
  const idx = buildLookupIndex(ctx);
  const unresolvedQueries: string[] = [];

  const queryBondSet = new Set<string>();
  for (const raw of input.bondIds ?? []) {
    const b = resolveBond(idx, raw);
    if (b) queryBondSet.add(b.entity.bondId);
    else unresolvedQueries.push(`bond:${raw}`);
  }

  const queryUnitSet = new Set<string>();
  for (const raw of input.unitIds ?? []) {
    const u = resolveUnit(idx, raw);
    if (u) queryUnitSet.add(u.entity.charId);
    else unresolvedQueries.push(`unit:${raw}`);
  }

  const resolvedBanned: string[] = [];
  for (const raw of input.bannedBondIds ?? []) {
    const b = resolveBond(idx, raw);
    if (b) resolvedBanned.push(b.entity.bondId);
    else unresolvedQueries.push(`bannedBond:${raw}`);
  }

  const banResult = simulateBanPool({
    bundle: ctx.bundle,
    modeId: input.modeId,
    bannedBondIds: resolvedBanned,
  });

  const bannedBondSet = new Set([
    ...banResult.effectiveBannedBondIds,
    ...banResult.modeInactiveBondIds,
  ]);
  const aliveCharSet = new Set(banResult.aliveUnitCharIds);
  const kwLower = (input.keyword ?? '').trim().toLowerCase();
  const hasFilter = queryBondSet.size > 0 || queryUnitSet.size > 0 || kwLower.length > 0;
  const includeBlocked = input.includeBlocked !== false;

  const archetypes: RecalledArchetypeSummary[] = [];
  for (const card of ctx.bundle.archetypes) {
    const missingBonds = card.banConstraints.mustAliveBonds.filter((b) => bannedBondSet.has(b));
    const missingUnits = card.banConstraints.mustAliveUnits.filter((u) => !aliveCharSet.has(u));
    const playableUnderBan = missingBonds.length === 0 && missingUnits.length === 0;
    if (!includeBlocked && !playableUnderBan) {
      continue;
    }

    const cardBonds = new Set([
      ...card.banConstraints.mustAliveBonds,
      ...card.stackingEngine.primaryBonds,
      ...card.stackingEngine.secondaryBonds,
    ]);
    const cardUnits = new Set([
      ...card.banConstraints.mustAliveUnits,
      ...card.stackingEngine.coreUnits.map((c) => c.charId),
      ...card.terminalCarries.mainCarries,
      ...card.terminalCarries.subCarries,
      ...(card.stackingBreakdown?.nativeStackers.map((s) => s.charId) ?? []),
      ...(card.stackingBreakdown?.borrowedStackers.map((s) => s.charId) ?? []),
      ...(card.stackingBreakdown?.supportAmplifiers.map((s) => s.charId) ?? []),
    ]);

    let score = playableUnderBan ? 10 : 0;
    const matchedReasons: string[] = [];

    const matchedBonds = [...queryBondSet].filter((b) => cardBonds.has(b));
    if (matchedBonds.length > 0) {
      score += matchedBonds.length * 25;
      matchedReasons.push(
        `盟约交集:${matchedBonds.map((b) => idx.bondById.get(b)?.name ?? b).join('/')}`,
      );
    }

    const matchedUnits = [...queryUnitSet].filter((u) => cardUnits.has(u));
    if (matchedUnits.length > 0) {
      score += matchedUnits.length * 30;
      matchedReasons.push(
        `共享干员:${matchedUnits.map((u) => idx.unitByCharId.get(u)?.name ?? u).join('/')}`,
      );
    }

    if (kwLower) {
      const haystack = [
        card.archetypeId,
        card.title,
        card.startupAndEconomy.earlyTransition,
        card.startupAndEconomy.levelingRhythm,
        ...card.pitfallsAndCounters.pitfalls,
        card.practicalEval?.economy.econDescription ?? '',
        card.practicalEval?.ceiling.nativeStackingNote ?? '',
      ]
        .join(' ')
        .toLowerCase();

      if (haystack.includes(kwLower)) {
        score += 20;
        matchedReasons.push(`关键词命中:${input.keyword}`);
      }
    }

    if (hasFilter && matchedReasons.length === 0) {
      continue;
    }

    archetypes.push({
      archetypeId: card.archetypeId,
      title: card.title,
      origin: card.origin,
      verificationStatus: card.verificationStatus,
      playableUnderBan,
      missingBonds,
      missingUnits,
      relevanceScore: score,
      matchedReasons,
      primaryBonds: card.stackingEngine.primaryBonds,
      secondaryBonds: card.stackingEngine.secondaryBonds,
      mustAliveBonds: card.banConstraints.mustAliveBonds,
      mainCarries: card.terminalCarries.mainCarries,
      earlyTransition: card.startupAndEconomy.earlyTransition,
      levelingRhythm: card.startupAndEconomy.levelingRhythm,
      pivotTargets: card.banConstraints.pivotTargets,
    });
  }

  archetypes.sort((a, b) => {
    if (b.relevanceScore !== a.relevanceScore) return b.relevanceScore - a.relevanceScore;
    if (a.playableUnderBan !== b.playableUnderBan) return a.playableUnderBan ? -1 : 1;
    return a.archetypeId.localeCompare(b.archetypeId);
  });

  const transitionModules: RecalledTransitionSummary[] = [];
  for (const mod of ctx.bundle.transitionModules ?? []) {
    const missingBonds = mod.requiredAliveBonds.filter((b) => bannedBondSet.has(b));
    const playableUnderBan = missingBonds.length === 0;
    if (!includeBlocked && !playableUnderBan) {
      continue;
    }

    const modBonds = new Set([...mod.coveredBonds, ...mod.requiredAliveBonds]);
    const modUnits = new Set(mod.coreUnits.map((u) => u.charId));
    let score = playableUnderBan ? 10 : 0;
    const matchedReasons: string[] = [];

    const matchedBonds = [...queryBondSet].filter((b) => modBonds.has(b));
    if (matchedBonds.length > 0) {
      score += matchedBonds.length * 25;
      matchedReasons.push(`过渡盟约:${matchedBonds.join('/')}`);
    }

    const matchedUnits = [...queryUnitSet].filter((u) => modUnits.has(u));
    if (matchedUnits.length > 0) {
      score += matchedUnits.length * 30;
      matchedReasons.push(`过渡干员:${matchedUnits.join('/')}`);
    }

    if (kwLower) {
      const haystack = [
        mod.moduleId,
        mod.name,
        ...mod.econAndPositionTips,
        ...mod.coreUnits.map((u) => u.note),
      ]
        .join(' ')
        .toLowerCase();
      if (haystack.includes(kwLower)) {
        score += 20;
        matchedReasons.push(`关键词命中:${input.keyword}`);
      }
    }

    if (hasFilter && matchedReasons.length === 0) {
      continue;
    }

    transitionModules.push({
      moduleId: mod.moduleId,
      name: mod.name,
      stageRange: mod.stageRange,
      playableUnderBan,
      missingBonds,
      relevanceScore: score,
      matchedReasons,
      coveredBonds: mod.coveredBonds,
      coreUnits: mod.coreUnits,
      econAndPositionTips: mod.econAndPositionTips,
      reusableByArchetypes: mod.reusableByArchetypes,
    });
  }

  transitionModules.sort((a, b) => b.relevanceScore - a.relevanceScore);

  const limit = typeof input.limit === 'number' && input.limit > 0 ? input.limit : undefined;

  return {
    effectiveBannedBondIds: banResult.effectiveBannedBondIds,
    archetypes: limit ? archetypes.slice(0, limit) : archetypes,
    transitionModules: limit ? transitionModules.slice(0, limit) : transitionModules,
    totalArchetypesInBundle: ctx.bundle.archetypes.length,
    totalTransitionModulesInBundle: (ctx.bundle.transitionModules ?? []).length,
    unresolvedQueries,
  };
}

// ============================================================================
// Tool 6: validate_and_save_draft
// ============================================================================

export interface ValidationIssueItem {
  severity: 'error' | 'warning';
  code: string;
  field: string;
  message: string;
}

export interface ValidateAndSaveDraftInput {
  draft: Partial<ArchetypeCard> & Record<string, unknown>;
  draftsDir?: string;
  dryRun?: boolean;
}

export interface ValidateAndSaveDraftResult {
  valid: boolean;
  saved: boolean;
  savedPath?: string;
  errors: ValidationIssueItem[];
  warnings: ValidationIssueItem[];
  card?: ArchetypeCard;
}

const SLUG_ID_RE = /^[a-z0-9][a-z0-9_-]*$/i;
const VALID_RETRIEVAL_TOOLS = new Set([
  'comm_device',
  'pager_module',
  'hr_record',
  'beacon',
  'mimic',
]);
const FIRST_BOND_TOOLS = new Set(['comm_device', 'pager_module', 'hr_record']);
const VALID_TOPOLOGY_RELATIONS = new Set(['front_of', 'back_of', 'around_8']);
const VALID_STACKING_ROLES = new Set([
  'stacker',
  'cap_mult',
  'cap_add',
  'extra_pierce',
  'grant_stacker',
]);
const VALID_PREFER_RANKS = new Set(['normal', 'elite', 'either']);

export function validate_and_save_draft(
  input: ValidateAndSaveDraftInput,
  ctxOptions?: BridgeContextOptions,
): ValidateAndSaveDraftResult {
  const ctx = createBridgeContext(ctxOptions);
  const idx = buildLookupIndex(ctx);
  const errors: ValidationIssueItem[] = [];
  const warnings: ValidationIssueItem[] = [];

  const draft = input.draft;
  if (!draft || typeof draft !== 'object') {
    return {
      valid: false,
      saved: false,
      errors: [
        {
          severity: 'error',
          code: 'INVALID_DRAFT',
          field: '$',
          message: 'draft must be a non-null object.',
        },
      ],
      warnings: [],
    };
  }

  const archetypeId = typeof draft.archetypeId === 'string' ? draft.archetypeId.trim() : '';
  const title = typeof draft.title === 'string' ? draft.title.trim() : '';

  if (!archetypeId || !SLUG_ID_RE.test(archetypeId)) {
    errors.push({
      severity: 'error',
      code: 'INVALID_ARCHETYPE_ID',
      field: 'archetypeId',
      message: `archetypeId must be a non-empty slug matching [a-zA-Z0-9_-]+, got ${JSON.stringify(draft.archetypeId)}`,
    });
  }
  if (!title) {
    errors.push({
      severity: 'error',
      code: 'MISSING_REQUIRED_FIELD',
      field: 'title',
      message: 'ArchetypeCard requires a non-empty title.',
    });
  }

  const checkBondId = (id: unknown, field: string): string | undefined => {
    if (typeof id !== 'string' || !idx.bondById.has(id)) {
      errors.push({
        severity: 'error',
        code: 'UNKNOWN_BOND_ID',
        field,
        message: `Unknown bondId: ${JSON.stringify(id)} (not found in bundle.bonds).`,
      });
      return undefined;
    }
    return id;
  };

  const checkCharId = (id: unknown, field: string): UnitDef | undefined => {
    if (typeof id !== 'string' || !idx.unitByCharId.has(id)) {
      errors.push({
        severity: 'error',
        code: 'UNKNOWN_CHAR_ID',
        field,
        message: `Unknown charId: ${JSON.stringify(id)} (not found in bundle.units).`,
      });
      return undefined;
    }
    return idx.unitByCharId.get(id);
  };

  const checkEquipId = (id: unknown, field: string): EquipDef | undefined => {
    if (typeof id !== 'string' || !idx.equipById.has(id)) {
      errors.push({
        severity: 'error',
        code: 'UNKNOWN_EQUIP_ID',
        field,
        message: `Unknown trapId/equipId: ${JSON.stringify(id)} (not found in bundle.equips).`,
      });
      return undefined;
    }
    return idx.equipById.get(id);
  };

  const checkStrategyId = (id: unknown, field: string): StrategyDef | undefined => {
    if (typeof id !== 'string' || !idx.strategyById.has(id)) {
      errors.push({
        severity: 'error',
        code: 'UNKNOWN_STRATEGY_ID',
        field,
        message: `Unknown bandId: ${JSON.stringify(id)} (not found in bundle.strategies).`,
      });
      return undefined;
    }
    return idx.strategyById.get(id);
  };

  // 1. banConstraints
  const bc = (draft.banConstraints ?? {}) as Partial<ArchetypeCard['banConstraints']>;
  const mustAliveBonds = (bc.mustAliveBonds ?? []).filter((id, i) =>
    Boolean(checkBondId(id, `banConstraints.mustAliveBonds[${i}]`)),
  );
  const mustAliveUnits = (bc.mustAliveUnits ?? []).filter((id, i) =>
    Boolean(checkCharId(id, `banConstraints.mustAliveUnits[${i}]`)),
  );
  const favorableBans = (bc.favorableBans ?? []).filter((id, i) =>
    Boolean(checkBondId(id, `banConstraints.favorableBans[${i}]`)),
  );
  const pivotTargets = Array.isArray(bc.pivotTargets) ? bc.pivotTargets.map(String) : [];

  // 2. startupAndEconomy
  const se = (draft.startupAndEconomy ?? {}) as Partial<ArchetypeCard['startupAndEconomy']>;
  const recommendedStrategies = (se.recommendedStrategies ?? []).filter((id, i) =>
    Boolean(checkStrategyId(id, `startupAndEconomy.recommendedStrategies[${i}]`)),
  );
  const recommendedDiyUnits = (se.recommendedDiyUnits ?? []).filter((id, i) =>
    Boolean(checkCharId(id, `startupAndEconomy.recommendedDiyUnits[${i}]`)),
  );

  // 3. stackingEngine
  const stk = (draft.stackingEngine ?? {}) as Partial<ArchetypeCard['stackingEngine']>;
  const primaryBonds = (stk.primaryBonds ?? []).filter((id, i) =>
    Boolean(checkBondId(id, `stackingEngine.primaryBonds[${i}]`)),
  );
  const secondaryBonds = (stk.secondaryBonds ?? []).filter((id, i) =>
    Boolean(checkBondId(id, `stackingEngine.secondaryBonds[${i}]`)),
  );

  for (let i = 0; i < (stk.coreUnits ?? []).length; i += 1) {
    const cu = stk.coreUnits![i]!;
    checkCharId(cu.charId, `stackingEngine.coreUnits[${i}].charId`);
    if (cu.preferRank && !VALID_PREFER_RANKS.has(cu.preferRank)) {
      errors.push({
        severity: 'error',
        code: 'INVALID_ENUM',
        field: `stackingEngine.coreUnits[${i}].preferRank`,
        message: `Invalid preferRank: ${JSON.stringify(cu.preferRank)}`,
      });
    }
    if (cu.role && !VALID_STACKING_ROLES.has(cu.role)) {
      errors.push({
        severity: 'error',
        code: 'INVALID_ENUM',
        field: `stackingEngine.coreUnits[${i}].role`,
        message: `Invalid role: ${JSON.stringify(cu.role)}`,
      });
    }
  }

  for (let i = 0; i < (stk.positionTopology ?? []).length; i += 1) {
    const pos = stk.positionTopology![i]!;
    checkCharId(pos.fromCharId, `stackingEngine.positionTopology[${i}].fromCharId`);
    checkCharId(pos.toCharId, `stackingEngine.positionTopology[${i}].toCharId`);
    if (!VALID_TOPOLOGY_RELATIONS.has(pos.relation)) {
      errors.push({
        severity: 'error',
        code: 'INVALID_TOPOLOGY_RELATION',
        field: `stackingEngine.positionTopology[${i}].relation`,
        message: `Invalid topology relation: ${JSON.stringify(pos.relation)}`,
      });
    }
  }

  // 4. transferAndRetrieval (including transfer truth & firstBondId retrieval verification!)
  const tr = (draft.transferAndRetrieval ?? {}) as Partial<ArchetypeCard['transferAndRetrieval']>;
  for (let i = 0; i < (tr.transfers ?? []).length; i += 1) {
    const t = tr.transfers![i]!;
    checkCharId(t.carrierCharId, `transferAndRetrieval.transfers[${i}].carrierCharId`);
    const equip = checkEquipId(t.equipId, `transferAndRetrieval.transfers[${i}].equipId`);
    const bondId = checkBondId(t.targetBondId, `transferAndRetrieval.transfers[${i}].targetBondId`);
    if (equip && bondId) {
      const bond = idx.bondById.get(bondId)!;
      if (!bond.transferEquipId) {
        errors.push({
          severity: 'error',
          code: 'NON_TRANSFERABLE_BOND',
          field: `transferAndRetrieval.transfers[${i}].targetBondId`,
          message: `Bond ${bond.name} (${bondId}) cannot be transferred (no transferEquipId in bundle).`,
        });
      } else if (equip.giveBondId !== bondId) {
        errors.push({
          severity: 'error',
          code: 'MISMATCHED_TRANSFER_EQUIP',
          field: `transferAndRetrieval.transfers[${i}].equipId`,
          message: `Equip ${equip.name} (${equip.trapId}) has giveBondId=${JSON.stringify(equip.giveBondId)}, expected ${bondId}.`,
        });
      }
    }
  }

  const baseBanResult = simulateBanPool({ bundle: ctx.bundle, bannedBondIds: [] });
  const favBanResult =
    favorableBans.length > 0
      ? simulateBanPool({ bundle: ctx.bundle, bannedBondIds: favorableBans })
      : baseBanResult;

  for (let i = 0; i < (tr.retrievalChains ?? []).length; i += 1) {
    const rc = tr.retrievalChains![i]!;
    const anchor = checkCharId(rc.anchorCharId, `transferAndRetrieval.retrievalChains[${i}].anchorCharId`);
    if (!VALID_RETRIEVAL_TOOLS.has(rc.tool)) {
      errors.push({
        severity: 'error',
        code: 'INVALID_RETRIEVAL_TOOL',
        field: `transferAndRetrieval.retrievalChains[${i}].tool`,
        message: `Unsupported retrieval tool: ${JSON.stringify(rc.tool)}`,
      });
      continue;
    }
    if (!Number.isInteger(rc.targetLevelL) || rc.targetLevelL < 1 || rc.targetLevelL > 6) {
      errors.push({
        severity: 'error',
        code: 'INVALID_RETRIEVAL_LEVEL',
        field: `transferAndRetrieval.retrievalChains[${i}].targetLevelL`,
        message: `targetLevelL must be an integer 1..6, got ${JSON.stringify(rc.targetLevelL)}`,
      });
      continue;
    }

    const anchorFirstBond = anchor ? getUnitFirstBondId(anchor) : undefined;
    for (let j = 0; j < (rc.targetCharIds ?? []).length; j += 1) {
      const target = checkCharId(
        rc.targetCharIds[j],
        `transferAndRetrieval.retrievalChains[${i}].targetCharIds[${j}]`,
      );
      if (!anchor || !target) continue;

      if (FIRST_BOND_TOOLS.has(rc.tool)) {
        if (!anchorFirstBond) {
          errors.push({
            severity: 'error',
            code: 'INVALID_RETRIEVAL_ANCHOR',
            field: `transferAndRetrieval.retrievalChains[${i}].anchorCharId`,
            message: `Anchor ${anchor.name} (${anchor.charId}) has no firstBondId.`,
          });
          continue;
        }
        if (target.isHidden || target.isSpecialPolicyUnit) {
          errors.push({
            severity: 'error',
            code: 'INVALID_RETRIEVAL_TARGET',
            field: `transferAndRetrieval.retrievalChains[${i}].targetCharIds[${j}]`,
            message: `Target ${target.name} (${target.charId}) is hidden/special and cannot be retrieved from shop pool.`,
          });
          continue;
        }
        if (target.charId === anchor.charId) {
          // Only valid for comm_device empty-set fallback or hr_record
          if (rc.tool === 'comm_device') {
            const evalBase = evaluateRetrievalCandidates({
              bundle: ctx.bundle,
              banResult: baseBanResult,
              anchorChessId: anchor.chessId,
              shopLevelL: rc.targetLevelL as UnitTier,
              tool: 'comm_device',
            });
            const evalFav = evaluateRetrievalCandidates({
              bundle: ctx.bundle,
              banResult: favBanResult,
              anchorChessId: anchor.chessId,
              shopLevelL: rc.targetLevelL as UnitTier,
              tool: 'comm_device',
            });
            if (!evalBase.isEmptySetFallback && !evalFav.isEmptySetFallback) {
              errors.push({
                severity: 'error',
                code: 'INVALID_SELF_RETRIEVAL',
                field: `transferAndRetrieval.retrievalChains[${i}].targetCharIds[${j}]`,
                message: `comm_device self-retrieval of ${anchor.name} is only valid when first-bond pool C is empty.`,
              });
            }
          } else if (rc.tool === 'pager_module') {
            errors.push({
              severity: 'error',
              code: 'INVALID_SELF_RETRIEVAL',
              field: `transferAndRetrieval.retrievalChains[${i}].targetCharIds[${j}]`,
              message: `pager_module excludes anchor itself (${anchor.name}).`,
            });
          }
          continue;
        }
        if (!target.bondIds.includes(anchorFirstBond)) {
          errors.push({
            severity: 'error',
            code: 'INVALID_RETRIEVAL_FIRST_BOND',
            field: `transferAndRetrieval.retrievalChains[${i}].targetCharIds[${j}]`,
            message: `Anchor ${anchor.name} (${anchor.charId}) has firstBondId=${anchorFirstBond}, which is NOT in target ${target.name} (${target.charId}) bondIds=[${target.bondIds.join(', ')}].`,
          });
          continue;
        }
        if (target.tier > rc.targetLevelL) {
          errors.push({
            severity: 'error',
            code: 'INVALID_RETRIEVAL_TIER',
            field: `transferAndRetrieval.retrievalChains[${i}].targetCharIds[${j}]`,
            message: `Target ${target.name} (tier ${target.tier}) exceeds targetLevelL=${rc.targetLevelL}.`,
          });
        }
      } else if (rc.tool === 'beacon' || rc.tool === 'mimic') {
        if (target.tier !== anchor.tier) {
          errors.push({
            severity: 'error',
            code: 'INVALID_SAME_TIER_RETRIEVAL',
            field: `transferAndRetrieval.retrievalChains[${i}].targetCharIds[${j}]`,
            message: `${rc.tool} requires same tier: anchor ${anchor.name} is tier ${anchor.tier}, target ${target.name} is tier ${target.tier}.`,
          });
        }
      }
    }
  }

  for (let i = 0; i < (tr.keyFusions ?? []).length; i += 1) {
    checkEquipId(tr.keyFusions![i], `transferAndRetrieval.keyFusions[${i}]`);
  }

  // 5. terminalCarries
  const tc = (draft.terminalCarries ?? {}) as Partial<ArchetypeCard['terminalCarries']>;
  for (let i = 0; i < (tc.mainCarries ?? []).length; i += 1) {
    checkCharId(tc.mainCarries![i], `terminalCarries.mainCarries[${i}]`);
  }
  for (let i = 0; i < (tc.subCarries ?? []).length; i += 1) {
    checkCharId(tc.subCarries![i], `terminalCarries.subCarries[${i}]`);
  }
  if (tc.substitutes && typeof tc.substitutes === 'object') {
    for (const [k, vals] of Object.entries(tc.substitutes)) {
      checkCharId(k, `terminalCarries.substitutes.${k}`);
      if (Array.isArray(vals)) {
        for (let i = 0; i < vals.length; i += 1) {
          checkCharId(vals[i], `terminalCarries.substitutes.${k}[${i}]`);
        }
      }
    }
  }

  // 6. Optional banBranches
  if (Array.isArray(draft.banBranches)) {
    for (let i = 0; i < draft.banBranches.length; i += 1) {
      const br = draft.banBranches[i]!;
      for (let j = 0; j < (br.extraBans ?? []).length; j += 1) {
        checkBondId(br.extraBans[j], `banBranches[${i}].extraBans[${j}]`);
      }
      for (let j = 0; j < (br.stackers ?? []).length; j += 1) {
        checkCharId(br.stackers[j], `banBranches[${i}].stackers[${j}]`);
      }
      for (let j = 0; j < (br.searchAnchors ?? []).length; j += 1) {
        checkCharId(br.searchAnchors[j], `banBranches[${i}].searchAnchors[${j}]`);
      }
    }
  }

  // 7. Optional W2/W4 structured guide fields (practicalEval, stageDrafting, stackingBreakdown, terminalBreakdown)
  if (draft.practicalEval) {
    const pe = draft.practicalEval;
    for (let i = 0; i < (pe.economy?.nativeEconUnits ?? []).length; i += 1) {
      checkCharId(pe.economy.nativeEconUnits[i], `practicalEval.economy.nativeEconUnits[${i}]`);
    }
    for (let i = 0; i < (pe.economy?.nativeEconBonds ?? []).length; i += 1) {
      checkBondId(pe.economy.nativeEconBonds[i], `practicalEval.economy.nativeEconBonds[${i}]`);
    }
    for (let i = 0; i < (pe.economy?.recommendedEconPlugins ?? []).length; i += 1) {
      checkBondId(
        pe.economy.recommendedEconPlugins[i],
        `practicalEval.economy.recommendedEconPlugins[${i}]`,
      );
    }
    for (let i = 0; i < (pe.ceiling?.universalStackers ?? []).length; i += 1) {
      checkCharId(
        pe.ceiling.universalStackers[i]!.charId,
        `practicalEval.ceiling.universalStackers[${i}].charId`,
      );
    }
    for (let i = 0; i < (pe.ceiling?.supportAmplifiers ?? []).length; i += 1) {
      const amp = pe.ceiling.supportAmplifiers[i]!;
      checkCharId(amp.charId, `practicalEval.ceiling.supportAmplifiers[${i}].charId`);
      if (amp.targetCharId) {
        checkCharId(amp.targetCharId, `practicalEval.ceiling.supportAmplifiers[${i}].targetCharId`);
      }
    }
  }

  if (draft.stageDrafting) {
    for (const stageKey of ['midGame', 'lateGame', 'bossFight'] as const) {
      const plan = draft.stageDrafting[stageKey];
      if (!plan) continue;
      for (let i = 0; i < (plan.onBoard ?? []).length; i += 1) {
        checkCharId(plan.onBoard[i]!.charId, `stageDrafting.${stageKey}.onBoard[${i}].charId`);
      }
      for (let i = 0; i < (plan.onBench ?? []).length; i += 1) {
        checkCharId(plan.onBench[i]!.charId, `stageDrafting.${stageKey}.onBench[${i}].charId`);
      }
      for (let i = 0; i < (plan.keyEquips ?? []).length; i += 1) {
        checkEquipId(plan.keyEquips![i], `stageDrafting.${stageKey}.keyEquips[${i}]`);
      }
    }
  }

  if (draft.stackingBreakdown) {
    for (let i = 0; i < (draft.stackingBreakdown.nativeStackers ?? []).length; i += 1) {
      checkCharId(
        draft.stackingBreakdown.nativeStackers[i]!.charId,
        `stackingBreakdown.nativeStackers[${i}].charId`,
      );
    }
    for (let i = 0; i < (draft.stackingBreakdown.supportAmplifiers ?? []).length; i += 1) {
      checkCharId(
        draft.stackingBreakdown.supportAmplifiers[i]!.charId,
        `stackingBreakdown.supportAmplifiers[${i}].charId`,
      );
    }
    for (let i = 0; i < (draft.stackingBreakdown.borrowedStackers ?? []).length; i += 1) {
      checkCharId(
        draft.stackingBreakdown.borrowedStackers[i]!.charId,
        `stackingBreakdown.borrowedStackers[${i}].charId`,
      );
    }
  }

  if (draft.terminalBreakdown) {
    for (let i = 0; i < (draft.terminalBreakdown.nativeTerminals ?? []).length; i += 1) {
      const nt = draft.terminalBreakdown.nativeTerminals[i]!;
      checkCharId(nt.charId, `terminalBreakdown.nativeTerminals[${i}].charId`);
      for (let j = 0; j < (nt.keyEquips ?? []).length; j += 1) {
        checkEquipId(nt.keyEquips![j], `terminalBreakdown.nativeTerminals[${i}].keyEquips[${j}]`);
      }
    }
    for (let i = 0; i < (draft.terminalBreakdown.transferTerminals ?? []).length; i += 1) {
      const tt = draft.terminalBreakdown.transferTerminals[i]!;
      checkCharId(tt.charId, `terminalBreakdown.transferTerminals[${i}].charId`);
      const equip = checkEquipId(tt.equipId, `terminalBreakdown.transferTerminals[${i}].equipId`);
      const bondId = checkBondId(
        tt.targetBondId,
        `terminalBreakdown.transferTerminals[${i}].targetBondId`,
      );
      if (equip && bondId && equip.giveBondId !== bondId) {
        errors.push({
          severity: 'error',
          code: 'MISMATCHED_TRANSFER_EQUIP',
          field: `terminalBreakdown.transferTerminals[${i}].equipId`,
          message: `Transfer terminal equip ${equip.name} (${equip.trapId}) has giveBondId=${JSON.stringify(equip.giveBondId)}, expected ${bondId}.`,
        });
      }
    }
  }

  // 8. Implicit single-core Ban trap warning check
  const mustAliveBondSet = new Set(mustAliveBonds);
  for (const cid of mustAliveUnits) {
    const unit = idx.unitByCharId.get(cid);
    if (!unit) continue;
    const { coreBondIds } = resolveUnitBondPartition(unit, idx.bondById);
    if (coreBondIds.length === 1 && !mustAliveBondSet.has(coreBondIds[0]!)) {
      const bName = idx.bondById.get(coreBondIds[0]!)?.name ?? coreBondIds[0]!;
      warnings.push({
        severity: 'warning',
        code: 'MISSING_SINGLE_CORE_MUST_ALIVE_BOND',
        field: 'banConstraints.mustAliveBonds',
        message: `mustAliveUnits 包含单核心干员【${unit.name}】(${unit.charId})，但其唯一核心盟约【${bName}】(${coreBondIds[0]!}) 未列入 mustAliveBonds，已自动补全提醒。`,
      });
    }
  }

  if (errors.length > 0) {
    return {
      valid: false,
      saved: false,
      errors,
      warnings,
    };
  }

  const nowIso = new Date().toISOString().slice(0, 10);
  const rawMeta = (draft.meta ?? {}) as Partial<ArchetypeCard['meta']>;

  // Strictly enforce governance invariants: origin = 'agent_synthesized', verificationStatus = 'theorycrafted'
  const card: ArchetypeCard = {
    archetypeId,
    title,
    origin: 'agent_synthesized',
    verificationStatus: 'theorycrafted',
    ...(draft.pregameRequirements ? { pregameRequirements: draft.pregameRequirements } : {}),
    ...(draft.relatedArchetypeIds ? { relatedArchetypeIds: draft.relatedArchetypeIds } : {}),
    ...(draft.reusedTransitionModuleIds
      ? { reusedTransitionModuleIds: draft.reusedTransitionModuleIds }
      : {}),
    ...(draft.banBranches ? { banBranches: draft.banBranches } : {}),
    meta: {
      seasonId: rawMeta.seasonId ?? ctx.bundle.manifest.seasonId,
      patchVersion: rawMeta.patchVersion ?? ctx.bundle.manifest.patchVersion,
      patchEffectiveDate: rawMeta.patchEffectiveDate ?? ctx.bundle.manifest.patchEffectiveDate,
      applicableModes: rawMeta.applicableModes ?? ['mode_single_20', 'mode_multi_abyss'],
      status: rawMeta.status ?? 'active',
      confidence: typeof rawMeta.confidence === 'number' ? rawMeta.confidence : 0.75,
      freshnessWeight: typeof rawMeta.freshnessWeight === 'number' ? rawMeta.freshnessWeight : 1.0,
    },
    banConstraints: {
      mustAliveBonds: dedup(mustAliveBonds),
      mustAliveUnits: dedup(mustAliveUnits),
      favorableBans: dedup(favorableBans),
      pivotTargets: dedup(pivotTargets),
    },
    startupAndEconomy: {
      recommendedStrategies: dedup(recommendedStrategies),
      recommendedDiyUnits: dedup(recommendedDiyUnits),
      earlyTransition: se.earlyTransition ?? '',
      levelingRhythm: se.levelingRhythm ?? '',
    },
    stackingEngine: {
      primaryBonds: dedup(primaryBonds),
      secondaryBonds: dedup(secondaryBonds),
      coreUnits: stk.coreUnits ?? [],
      positionTopology: stk.positionTopology ?? [],
    },
    transferAndRetrieval: {
      transfers: tr.transfers ?? [],
      retrievalChains: tr.retrievalChains ?? [],
      keyFusions: dedup(tr.keyFusions ?? []),
    },
    terminalCarries: {
      mainCarries: dedup(tc.mainCarries ?? []),
      subCarries: dedup(tc.subCarries ?? []),
      substitutes: tc.substitutes ?? {},
      requires9PopDoc: Boolean(tc.requires9PopDoc),
    },
    pitfallsAndCounters: {
      pitfalls: draft.pitfallsAndCounters?.pitfalls ?? [],
      bossCounters: draft.pitfallsAndCounters?.bossCounters ?? [],
    },
    ...(draft.practicalEval ? { practicalEval: draft.practicalEval } : {}),
    ...(draft.levelingGuide ? { levelingGuide: draft.levelingGuide } : {}),
    ...(draft.stageDrafting ? { stageDrafting: draft.stageDrafting } : {}),
    ...(draft.stackingBreakdown ? { stackingBreakdown: draft.stackingBreakdown } : {}),
    ...(draft.terminalBreakdown ? { terminalBreakdown: draft.terminalBreakdown } : {}),
    sources:
      Array.isArray(draft.sources) && draft.sources.length > 0
        ? draft.sources
        : [
            {
              platform: 'agent_synthesis',
              author: 'stronghold-strategist',
              title,
              url: `local://drafts/${archetypeId}.json`,
              publishedAt: nowIso,
            },
          ],
  };

  if (input.dryRun) {
    return {
      valid: true,
      saved: false,
      errors: [],
      warnings,
      card,
    };
  }

  const targetDir = input.draftsDir ? path.resolve(input.draftsDir) : ctx.draftsDir;
  fs.mkdirSync(targetDir, { recursive: true });
  const savedPath = path.join(targetDir, `${archetypeId}.json`);
  fs.writeFileSync(savedPath, `${JSON.stringify(card, null, 2)}\n`, 'utf8');

  return {
    valid: true,
    saved: true,
    savedPath,
    errors: [],
    warnings,
    card,
  };
}

// ============================================================================
// Tool 7: recall_heuristics
// ============================================================================

export interface RecallHeuristicsToolInput {
  archetypeId?: string;
  focusBondIds?: string[];
  focusUnitIds?: string[];
  categories?: HeuristicCategory[];
  stage?: TacticalHeuristic['stage'];
  bannedBondIds?: string[];
  modeId?: string;
  verifiedOnly?: boolean;
  limit?: number;
  heuristicsPath?: string;
}

export interface RecallHeuristicsToolResult extends HeuristicRecallResult {
  effectiveBannedBondIds: string[];
  liveYamlCount: number;
  unresolvedQueries: string[];
}

export function recall_heuristics(
  input: RecallHeuristicsToolInput = {},
  ctxOptions?: BridgeContextOptions,
): RecallHeuristicsToolResult {
  const ctx = createBridgeContext(ctxOptions);
  const idx = buildLookupIndex(ctx);
  const unresolvedQueries: string[] = [];

  const resolvedBanned: string[] = [];
  for (const raw of input.bannedBondIds ?? []) {
    const b = resolveBond(idx, raw);
    if (b) resolvedBanned.push(b.entity.bondId);
    else unresolvedQueries.push(`bannedBond:${raw}`);
  }

  const resolvedFocusBonds: string[] = [];
  for (const raw of input.focusBondIds ?? []) {
    const b = resolveBond(idx, raw);
    if (b) resolvedFocusBonds.push(b.entity.bondId);
    else unresolvedQueries.push(`focusBond:${raw}`);
  }

  const resolvedFocusUnits: string[] = [];
  for (const raw of input.focusUnitIds ?? []) {
    const u = resolveUnit(idx, raw);
    if (u) resolvedFocusUnits.push(u.entity.charId);
    else unresolvedQueries.push(`focusUnit:${raw}`);
  }

  const banResult = simulateBanPool({
    bundle: ctx.bundle,
    modeId: input.modeId,
    bannedBondIds: resolvedBanned,
  });

  const targetYamlPath = input.heuristicsPath
    ? path.resolve(input.heuristicsPath)
    : ctx.heuristicsPath;
  const liveHeuristics = loadHeuristicsYaml(targetYamlPath, ctx.workspaceRoot);

  const result = recallHeuristics({
    bundle: ctx.bundle,
    banResult,
    archetypeId: input.archetypeId,
    focusBondIds: resolvedFocusBonds,
    focusUnitIds: resolvedFocusUnits,
    categories: input.categories,
    stage: input.stage,
    userHeuristics: liveHeuristics,
    maxResults: input.limit,
    verifiedOnly: input.verifiedOnly,
  });

  return {
    ...result,
    effectiveBannedBondIds: banResult.effectiveBannedBondIds,
    liveYamlCount: liveHeuristics.length,
    unresolvedQueries,
  };
}

// ============================================================================
// Tool 8: save_heuristic
// ============================================================================

export interface SaveHeuristicInput {
  heuristic: Partial<TacticalHeuristic>;
  heuristicsPath?: string;
  dryRun?: boolean;
}

export interface SaveHeuristicResult {
  valid: boolean;
  saved: boolean;
  heuristicsPath?: string;
  heuristic?: TacticalHeuristic;
  errors: ValidationIssueItem[];
}

const VALID_HEURISTIC_CATEGORIES = new Set<HeuristicCategory>([
  'borrowed_stacker',
  'cross_bond_aim',
  'economy_plugin',
  'transfer_terminal',
  'anti_pitfall',
  'pivot_rule',
]);

const VALID_HEURISTIC_STAGES = new Set<TacticalHeuristic['stage']>([
  'early',
  'mid',
  'late',
  'boss',
  'any',
]);

const VALID_HEURISTIC_ORIGINS = new Set<TacticalHeuristic['origin']>([
  'manual',
  'community_extracted',
  'ai_discovered',
]);

export function save_heuristic(
  input: SaveHeuristicInput,
  ctxOptions?: BridgeContextOptions,
): SaveHeuristicResult {
  const ctx = createBridgeContext(ctxOptions);
  const idx = buildLookupIndex(ctx);
  const errors: ValidationIssueItem[] = [];

  const raw = input.heuristic;
  if (!raw || typeof raw !== 'object') {
    return {
      valid: false,
      saved: false,
      errors: [
        {
          severity: 'error',
          code: 'INVALID_HEURISTIC',
          field: '$',
          message: 'heuristic must be a non-null object.',
        },
      ],
    };
  }

  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  const summary = typeof raw.summary === 'string' ? raw.summary.trim() : '';
  const detail = typeof raw.detail === 'string' ? raw.detail.trim() : '';
  const category = raw.category;
  const stage = raw.stage ?? 'any';
  const origin = raw.origin ?? 'ai_discovered';
  const verified = typeof raw.verified === 'boolean' ? raw.verified : false;

  if (!id || !SLUG_ID_RE.test(id)) {
    errors.push({
      severity: 'error',
      code: 'INVALID_HEURISTIC_ID',
      field: 'id',
      message: `Heuristic id must match [a-zA-Z0-9_-]+, got ${JSON.stringify(raw.id)}.`,
    });
  }
  if (!category || !VALID_HEURISTIC_CATEGORIES.has(category)) {
    errors.push({
      severity: 'error',
      code: 'INVALID_CATEGORY',
      field: 'category',
      message: `Invalid category: ${JSON.stringify(category)}.`,
    });
  }
  if (!title) {
    errors.push({
      severity: 'error',
      code: 'MISSING_REQUIRED_FIELD',
      field: 'title',
      message: 'Heuristic requires a non-empty title.',
    });
  }
  if (!summary) {
    errors.push({
      severity: 'error',
      code: 'MISSING_REQUIRED_FIELD',
      field: 'summary',
      message: 'Heuristic requires a non-empty summary.',
    });
  }
  if (!detail) {
    errors.push({
      severity: 'error',
      code: 'MISSING_REQUIRED_FIELD',
      field: 'detail',
      message: 'Heuristic requires a non-empty detail.',
    });
  }
  if (!VALID_HEURISTIC_STAGES.has(stage)) {
    errors.push({
      severity: 'error',
      code: 'INVALID_STAGE',
      field: 'stage',
      message: `Invalid stage: ${JSON.stringify(stage)}.`,
    });
  }
  if (!VALID_HEURISTIC_ORIGINS.has(origin)) {
    errors.push({
      severity: 'error',
      code: 'INVALID_ORIGIN',
      field: 'origin',
      message: `Invalid origin: ${JSON.stringify(origin)}.`,
    });
  }

  const validateUnits = (arr: unknown, field: string): string[] => {
    if (arr === undefined) return [];
    if (!Array.isArray(arr)) {
      errors.push({
        severity: 'error',
        code: 'INVALID_ARRAY',
        field,
        message: `${field} must be an array of charIds.`,
      });
      return [];
    }
    const out: string[] = [];
    for (let i = 0; i < arr.length; i += 1) {
      const val = arr[i];
      if (typeof val !== 'string' || !idx.unitByCharId.has(val)) {
        errors.push({
          severity: 'error',
          code: 'UNKNOWN_CHAR_ID',
          field: `${field}[${i}]`,
          message: `Unknown charId: ${JSON.stringify(val)} (not found in bundle.units).`,
        });
      } else {
        out.push(val);
      }
    }
    return dedup(out);
  };

  const validateBonds = (arr: unknown, field: string): string[] => {
    if (arr === undefined) return [];
    if (!Array.isArray(arr)) {
      errors.push({
        severity: 'error',
        code: 'INVALID_ARRAY',
        field,
        message: `${field} must be an array of bondIds.`,
      });
      return [];
    }
    const out: string[] = [];
    for (let i = 0; i < arr.length; i += 1) {
      const val = arr[i];
      if (typeof val !== 'string' || !idx.bondById.has(val)) {
        errors.push({
          severity: 'error',
          code: 'UNKNOWN_BOND_ID',
          field: `${field}[${i}]`,
          message: `Unknown bondId: ${JSON.stringify(val)} (not found in bundle.bonds).`,
        });
      } else {
        out.push(val);
      }
    }
    return dedup(out);
  };

  const validateArchetypes = (arr: unknown, field: string): string[] => {
    if (arr === undefined) return [];
    if (!Array.isArray(arr)) {
      errors.push({
        severity: 'error',
        code: 'INVALID_ARRAY',
        field,
        message: `${field} must be an array of archetypeIds.`,
      });
      return [];
    }
    const out: string[] = [];
    for (let i = 0; i < arr.length; i += 1) {
      const val = arr[i];
      if (typeof val !== 'string' || !idx.archetypeById.has(val)) {
        errors.push({
          severity: 'error',
          code: 'UNKNOWN_ARCHETYPE_ID',
          field: `${field}[${i}]`,
          message: `Unknown archetypeId: ${JSON.stringify(val)} (not found in bundle.archetypes).`,
        });
      } else {
        out.push(val);
      }
    }
    return dedup(out);
  };

  const requiredAliveUnits = validateUnits(raw.requiredAliveUnits, 'requiredAliveUnits');
  const requiredAliveBonds = validateBonds(raw.requiredAliveBonds, 'requiredAliveBonds');
  const relatedUnitIds = validateUnits(raw.relatedUnitIds, 'relatedUnitIds');
  const relatedBondIds = validateBonds(raw.relatedBondIds, 'relatedBondIds');
  const applicableArchetypeIds = validateArchetypes(
    raw.applicableArchetypeIds,
    'applicableArchetypeIds',
  );

  const targetPath = input.heuristicsPath
    ? path.resolve(input.heuristicsPath)
    : ctx.heuristicsPath;

  // Duplicate check against BOTH live YAML file AND bundle.heuristics
  const existingYaml = loadHeuristicsYaml(targetPath, ctx.workspaceRoot);
  const existingIds = new Set<string>([
    ...existingYaml.map((h) => h.id),
    ...(ctx.bundle.heuristics ?? []).map((h) => h.id),
  ]);
  if (id && existingIds.has(id)) {
    errors.push({
      severity: 'error',
      code: 'DUPLICATE_HEURISTIC_ID',
      field: 'id',
      message: `Duplicate heuristic id: ${JSON.stringify(id)} already exists.`,
    });
  }

  if (errors.length > 0) {
    return {
      valid: false,
      saved: false,
      errors,
    };
  }

  const normalized: TacticalHeuristic = {
    id,
    category: category!,
    title,
    summary,
    detail,
    requiredAliveUnits,
    requiredAliveBonds,
    relatedUnitIds,
    relatedBondIds,
    applicableArchetypeIds,
    stage,
    origin,
    verified,
    ...(typeof raw.sourceNote === 'string' && raw.sourceNote.trim().length > 0
      ? { sourceNote: raw.sourceNote.trim() }
      : {}),
  };

  if (input.dryRun) {
    return {
      valid: true,
      saved: false,
      heuristicsPath: targetPath,
      heuristic: normalized,
      errors: [],
    };
  }

  const savedPath = appendHeuristicToYaml(normalized, targetPath, ctx.workspaceRoot);
  return {
    valid: true,
    saved: true,
    heuristicsPath: savedPath,
    heuristic: normalized,
    errors: [],
  };
}

// ============================================================================
// Tool Registry & MCP Schema Definitions (All 8 Deterministic Tools)
// ============================================================================

export interface BridgeToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const TOOL_DEFINITIONS: readonly BridgeToolDefinition[] = [
  {
    name: 'lookup_entity',
    description:
      'Resolve an operator, bond, equip, or strategy by ID, official Chinese name, or slang_dict.json alias. Returns exact ordered bondIds (highlighting firstBondId), tier, stats, default skill/equip, normal/elite garrisons, and equip effects.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Entity ID, official name, or slang alias (e.g. "冻河", "冬河", "银灰sp", "kjeragShip").',
        },
        kind: {
          type: 'string',
          enum: ['unit', 'bond', 'equip', 'strategy', 'all'],
          description: 'Optional entity type filter (defaults to "all").',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'eval_ban_survival',
    description:
      'Run deterministic §4.1 Ban pool simulation (simulateBanPool) and infer hidden mandatory core bonds (mustAliveBonds) & single-core traps (e.g. 冻河 -> 乌萨斯) for target units/bonds.',
    inputSchema: {
      type: 'object',
      properties: {
        modeId: { type: 'string', description: 'Optional Stronghold modeId (e.g. "mode_single_20").' },
        bannedBondIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Banned bond IDs or names/aliases.',
        },
        targetUnitIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Target unit charIds, chessIds, names, or slang aliases.',
        },
        targetBondIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Target bond IDs or names/aliases.',
        },
      },
    },
  },
  {
    name: 'calc_stacking',
    description:
      'Run deterministic §4.2 stacking engine (calculateStackingSetup) on a board topology, returning bondTotals, perTraitResults, and automatic warnings such as ELITE_DOWNGRADE_LOSS.',
    inputSchema: {
      type: 'object',
      properties: {
        units: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              instanceId: { type: 'string' },
              unitId: { type: 'string' },
              rank: { type: 'string', enum: ['normal', 'elite'] },
              hasIsomer: { type: 'boolean' },
              equipIds: { type: 'array', items: { type: 'string' } },
              transferBondIds: { type: 'array', items: { type: 'string' } },
            },
            required: ['unitId'],
          },
        },
        relations: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              fromInstanceId: { type: 'string' },
              toInstanceId: { type: 'string' },
              slot: {
                type: 'string',
                enum: [
                  'self',
                  'front_1',
                  'back_1',
                  'around_8',
                  'global_same_bond',
                  'ally_all',
                  'front_of',
                  'back_of',
                ],
              },
            },
            required: ['fromInstanceId', 'toInstanceId', 'slot'],
          },
        },
        activatedBondIds: { type: 'array', items: { type: 'string' } },
        mechanicsConfig: { type: 'object' },
      },
      required: ['units'],
    },
  },
  {
    name: 'find_search_paths',
    description:
      'Find single-step and multi-step reverse retrieval paths (findReverseRetrievalPaths) and evaluate exact first-bond candidate pools (evaluateRetrievalCandidates) under the active Ban table and shop level L.',
    inputSchema: {
      type: 'object',
      properties: {
        targetId: { type: 'string', description: 'Target operator charId, chessId, name, or slang.' },
        bannedBondIds: { type: 'array', items: { type: 'string' } },
        modeId: { type: 'string' },
        shopLevelL: { type: 'integer', minimum: 1, maximum: 6 },
        maxSteps: { type: 'integer', minimum: 1, maximum: 3 },
        maxResults: { type: 'integer', minimum: 1 },
        anchorId: { type: 'string', description: 'Optional specific anchor unit to evaluate directly.' },
        tool: {
          type: 'string',
          enum: ['comm_device', 'pager_module', 'hr_record', 'beacon', 'mimic', 'operator_exclusive'],
        },
        isUpgraded: { type: 'boolean' },
        ownedCopies: { type: 'integer' },
        anchorRank: { type: 'string', enum: ['normal', 'elite'] },
      },
      required: ['targetId'],
    },
  },
  {
    name: 'recall_archetypes_and_transitions',
    description:
      'Search bundle.archetypes and bundle.transitionModules by bond overlap, shared units, keyword, and Ban survival.',
    inputSchema: {
      type: 'object',
      properties: {
        bondIds: { type: 'array', items: { type: 'string' } },
        unitIds: { type: 'array', items: { type: 'string' } },
        keyword: { type: 'string' },
        bannedBondIds: { type: 'array', items: { type: 'string' } },
        modeId: { type: 'string' },
        includeBlocked: { type: 'boolean' },
        limit: { type: 'integer', minimum: 1 },
      },
    },
  },
  {
    name: 'validate_and_save_draft',
    description:
      'Run strict anti-hallucination validation against bundle.json (verifying every bondId, charId, trapId, bandId, transfer equip, and retrieval anchor firstBondId), force origin="agent_synthesized" & verificationStatus="theorycrafted", and save to data/archetypes/drafts/<archetypeId>.json.',
    inputSchema: {
      type: 'object',
      properties: {
        draft: { type: 'object', description: 'ArchetypeCard draft object.' },
        draftsDir: { type: 'string', description: 'Optional custom output directory.' },
        dryRun: { type: 'boolean', description: 'Validate without writing to disk.' },
      },
      required: ['draft'],
    },
  },
  {
    name: 'recall_heuristics',
    description:
      'Recall Ban-filtered tactical heuristics from bundle.heuristics merged with live data/knowledge/heuristics.yaml.',
    inputSchema: {
      type: 'object',
      properties: {
        archetypeId: { type: 'string' },
        focusBondIds: { type: 'array', items: { type: 'string' } },
        focusUnitIds: { type: 'array', items: { type: 'string' } },
        categories: {
          type: 'array',
          items: {
            type: 'string',
            enum: [
              'borrowed_stacker',
              'cross_bond_aim',
              'economy_plugin',
              'transfer_terminal',
              'anti_pitfall',
              'pivot_rule',
            ],
          },
        },
        stage: { type: 'string', enum: ['early', 'mid', 'late', 'boss', 'any'] },
        bannedBondIds: { type: 'array', items: { type: 'string' } },
        modeId: { type: 'string' },
        verifiedOnly: { type: 'boolean' },
        limit: { type: 'integer', minimum: 1 },
        heuristicsPath: { type: 'string' },
      },
    },
  },
  {
    name: 'save_heuristic',
    description:
      'Strictly validate a new TacticalHeuristic against bundle.json (rejecting duplicate IDs or unknown charId/bondId/archetypeId) and append cleanly to data/knowledge/heuristics.yaml.',
    inputSchema: {
      type: 'object',
      properties: {
        heuristic: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            category: {
              type: 'string',
              enum: [
                'borrowed_stacker',
                'cross_bond_aim',
                'economy_plugin',
                'transfer_terminal',
                'anti_pitfall',
                'pivot_rule',
              ],
            },
            title: { type: 'string' },
            summary: { type: 'string' },
            detail: { type: 'string' },
            requiredAliveUnits: { type: 'array', items: { type: 'string' } },
            requiredAliveBonds: { type: 'array', items: { type: 'string' } },
            relatedUnitIds: { type: 'array', items: { type: 'string' } },
            relatedBondIds: { type: 'array', items: { type: 'string' } },
            applicableArchetypeIds: { type: 'array', items: { type: 'string' } },
            stage: { type: 'string', enum: ['early', 'mid', 'late', 'boss', 'any'] },
            origin: { type: 'string', enum: ['manual', 'community_extracted', 'ai_discovered'] },
            verified: { type: 'boolean' },
            sourceNote: { type: 'string' },
          },
          required: ['id', 'category', 'title', 'summary', 'detail'],
        },
        heuristicsPath: { type: 'string' },
        dryRun: { type: 'boolean' },
      },
      required: ['heuristic'],
    },
  },
];

export type BridgeToolName =
  | 'lookup_entity'
  | 'eval_ban_survival'
  | 'calc_stacking'
  | 'find_search_paths'
  | 'recall_archetypes_and_transitions'
  | 'validate_and_save_draft'
  | 'recall_heuristics'
  | 'save_heuristic';

export function invokeTool(
  toolName: string,
  args: Record<string, unknown> = {},
  ctxOptions?: BridgeContextOptions,
): unknown {
  switch (toolName) {
    case 'lookup_entity':
      return lookup_entity(args as unknown as LookupEntityInput, ctxOptions);
    case 'eval_ban_survival':
      return eval_ban_survival(args as unknown as EvalBanSurvivalInput, ctxOptions);
    case 'calc_stacking':
      return calc_stacking(args as unknown as CalcStackingInput, ctxOptions);
    case 'find_search_paths':
      return find_search_paths(args as unknown as FindSearchPathsInput, ctxOptions);
    case 'recall_archetypes_and_transitions':
      return recall_archetypes_and_transitions(args as unknown as RecallArchetypesInput, ctxOptions);
    case 'validate_and_save_draft':
      return validate_and_save_draft(args as unknown as ValidateAndSaveDraftInput, ctxOptions);
    case 'recall_heuristics':
      return recall_heuristics(args as unknown as RecallHeuristicsToolInput, ctxOptions);
    case 'save_heuristic':
      return save_heuristic(args as unknown as SaveHeuristicInput, ctxOptions);
    default:
      throw new Error(`Unknown bridge tool: ${toolName}`);
  }
}
