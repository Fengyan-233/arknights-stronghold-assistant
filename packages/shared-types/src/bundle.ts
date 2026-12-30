/**
 * Static data bundle contract (`data/dist/bundle.json` & `data/dist/manifest.json`)
 * Strictly aligned with docs/WORK_PLAN.md §3.2.
 */

export interface DataBundleManifest {
  schemaVersion: string;
  bundleVersion: string;
  gameDataVersion: string;
  seasonId: string;
  patchVersion: string;
  patchEffectiveDate: string;
  changelogSummary: string[];
  sha256: string;
  bundleUrl?: string;
  generatedAt?: string;
  dataVersion?: string;
}

/** Alias for DataBundleManifest */
export type BundleManifest = DataBundleManifest;

export type BondCategory = 'core' | 'sub_combat' | 'sub_bench' | 'special';

export interface BondFormulaParam {
  index: number;
  format?: string;
  base: number;
  perStack: number;
  baseKey?: string;
  perStackKey?: string;
  maxValue?: number;
}

export interface BondDef {
  bondId: string;
  name: string;
  category: BondCategory;
  identifier: number;
  activeCounts: number[];
  activeType: 'BATTLE' | 'ALL';
  noStack: boolean;
  noSelect: boolean;
  immuneToBan: boolean;
  weight: number;
  transferEquipId?: string;
  buffBlackboard: Record<string, number>;
  descRendered: string;
  effectTemplate?: string;
  effectParams?: BondFormulaParam[];
}

export type GarrisonStackKind =
  | 'bond_by_id'
  | 'bond_self'
  | 'bond_allinrange'
  | 'cap_mult'
  | 'cap_add'
  | 'extra_stack_pierce'
  | 'grant_garrison'
  | 'other';

export type DirectionSlot =
  | 'self'
  | 'front_1'
  | 'back_1'
  | 'around_8'
  | 'global_same_bond'
  | 'ally_all';

export interface GarrisonDef {
  garrisonId: string;
  garrisonGroupKey?: string;
  isElite: boolean;
  kind: GarrisonStackKind;
  eventTypeDesc: string;
  directionMasks: DirectionSlot[];
  targetBondIds?: string[];
  filterBondIds?: string[];
  baseDelta?: number;
  baseCap?: number;
  maxFactor?: number;
  maxAdd?: number;
  extraCnt?: number;
  grantedGarrisonId?: string;
  descRendered: string;
}

export type UnitTier = 1 | 2 | 3 | 4 | 5 | 6;

export type DamageType = 'PHYS' | 'ARTS' | 'TRUE' | 'ELEMENTAL';

export interface UnitBaseStats {
  maxHp: number;
  atk: number;
  def: number;
  magicResistance: number;
  baseAttackTime: number;
  damageType: DamageType;
}

export interface UnitDef {
  chessId: string;
  charId: string;
  name: string;
  tier: UnitTier;
  buyCost: number;
  sellPrice: number;
  /** Strictly ordered: bondIds[0] is the first bond (retrieval anchor). */
  bondIds: string[];
  /** Redundant pre-extracted first bond (always equals bondIds[0] when present). */
  firstBondId?: string;
  coreBondIds: string[];
  subBondIds: string[];
  isHidden: boolean;
  isSpecialPolicyUnit: boolean;
  isDiySlot: boolean;
  backupCharId?: string;
  defaultSkillId: string;
  defaultEquipId?: string;
  baseStats: UnitBaseStats;
  garrisons: {
    normal: GarrisonDef[];
    elite: GarrisonDef[];
  };
}

export type RetrievalToolKind =
  | 'comm_device'
  | 'pager_module'
  | 'hr_record'
  | 'beacon'
  | 'mimic'
  | 'emergency_ticket';

export type EquipBuffStat =
  | 'atk_direct_add'
  | 'atk_direct_mult'
  | 'atk_final_add'
  | 'atk_final_mult'
  | 'aspd'
  | 'def_shred_flat'
  | 'def_shred_pct'
  | 'def_ignore_flat'
  | 'def_ignore_pct'
  | 'res_shred_flat'
  | 'res_shred_pct'
  | 'res_ignore_flat'
  | 'res_ignore_pct'
  | 'indep_dmg';

export interface EquipBuffEffect {
  stat: EquipBuffStat;
  value: number;
  eliteValue?: number;
}

export interface EquipSearchRule {
  kind?: RetrievalToolKind;
  emptySetFallbackToSelf?: boolean;
  choiceCount?: number;
  minOwnedCopiesForGuaranteedCopy?: number;
  sameTierOnly?: boolean;
  usesFirstBond?: boolean;
  note?: string;
}

export interface EquipDef {
  trapId: string;
  name: string;
  tier: number;
  price: number;
  isNonShop: boolean;
  noMerge: boolean;
  canGiveBond: boolean;
  giveBondId?: string;
  canFuse: boolean;
  fuseWith?: string[];
  fuseResult?: string;
  retrievalKind?: RetrievalToolKind;
  searchRule?: EquipSearchRule | string;
  buffEffects: EquipBuffEffect[];
  descRendered: string;
}

export interface StrategyDef {
  bandId: string;
  name: string;
  initiatorCharId?: string;
  hp: number;
  effectsDesc: string;
  mechanicsNotes?: string;
}

export type HeuristicCategory =
  | 'borrowed_stacker'
  | 'cross_bond_aim'
  | 'economy_plugin'
  | 'transfer_terminal'
  | 'anti_pitfall'
  | 'pivot_rule';

export interface TacticalHeuristic {
  id: string;
  category: HeuristicCategory;
  title: string;
  summary: string;
  detail: string;
  requiredAliveUnits: string[];
  requiredAliveBonds: string[];
  relatedUnitIds: string[];
  relatedBondIds: string[];
  applicableArchetypeIds: string[];
  stage: 'early' | 'mid' | 'late' | 'boss' | 'any';
  origin: 'manual' | 'community_extracted' | 'ai_discovered';
  verified: boolean;
  sourceNote?: string;
}

export type EconPluginBondId = 'visiShip' | 'miraShip' | 'investShip';

export interface ArchetypePracticalEval {
  economy: {
    nativeEconUnits: string[];
    nativeEconBonds: string[];
    econDescription: string;
    econSlotFlexibility: 'high' | 'medium' | 'low';
    recommendedEconPlugins: EconPluginBondId[];
  };
  ceiling: {
    universalStackers: Array<{
      charId: string;
      utilization: 'full' | 'partial';
      note: string;
    }>;
    supportAmplifiers: Array<{
      charId: string;
      targetCharId?: string;
      note: string;
    }>;
    nativeStackingPower: 'high' | 'medium' | 'low';
    nativeStackingNote: string;
  };
}

export interface LevelingGuideStep {
  targetLevel: number;
  timing: string;
  upgradeCondition: string;
  holdOrRollCondition: string;
}

export interface StageBoardUnitSlot {
  charId: string;
  preferRank?: 'normal' | 'elite' | 'either';
  note: string;
}

export interface StageBoardPlan {
  summary: string;
  onBoard: StageBoardUnitSlot[];
  onBench: StageBoardUnitSlot[];
  keyEquips?: string[];
}

export interface StackerGuideEntry {
  charId: string;
  preferRank?: 'normal' | 'elite' | 'either';
  role?: string;
  mechanism: string;
  note?: string;
}

export interface BorrowedStackerGuideEntry extends StackerGuideEntry {
  borrowWindow: string;
  replaceNote: string;
}

export interface TerminalGuideEntry {
  charId: string;
  preferRank?: 'normal' | 'elite' | 'either';
  role?: string;
  keyEquips?: string[];
  note: string;
}

export interface TransferTerminalGuideEntry extends TerminalGuideEntry {
  equipId: string;
  targetBondId: string;
  requiresIsomer: boolean;
}

export type ArchetypeOrigin = 'community_extracted' | 'manual' | 'agent_synthesized';
export type VerificationStatus = 'verified' | 'needs_review' | 'theorycrafted';
export type ArchetypeLifecycleStatus = 'active' | 'needs_review' | 'deprecated';

export interface ArchetypeBanBranch {
  branchName: string;
  extraBans: string[];
  earlyMidPlan: string;
  stackers: string[];
  searchAnchors: string[];
  pivotTargets: string[];
}

export interface ArchetypeCard {
  archetypeId: string;
  title: string;
  origin: ArchetypeOrigin;
  verificationStatus: VerificationStatus;
  pregameRequirements?: string[];
  relatedArchetypeIds?: string[];
  reusedTransitionModuleIds?: string[];
  banBranches?: ArchetypeBanBranch[];
  meta: {
    seasonId: string;
    patchVersion: string;
    patchEffectiveDate: string;
    applicableModes: string[];
    status: ArchetypeLifecycleStatus;
    confidence: number;
    freshnessWeight: number;
  };
  banConstraints: {
    mustAliveBonds: string[];
    mustAliveUnits: string[];
    favorableBans: string[];
    pivotTargets: string[];
  };
  startupAndEconomy: {
    recommendedStrategies: string[];
    recommendedDiyUnits: string[];
    earlyTransition: string;
    levelingRhythm: string;
  };
  stackingEngine: {
    primaryBonds: string[];
    secondaryBonds: string[];
    coreUnits: Array<{
      charId: string;
      preferRank: 'normal' | 'elite' | 'either';
      role: 'stacker' | 'cap_mult' | 'cap_add' | 'extra_pierce' | 'grant_stacker';
      note?: string;
    }>;
    positionTopology: Array<{
      fromCharId: string;
      toCharId: string;
      relation: 'front_of' | 'back_of' | 'around_8';
    }>;
  };
  transferAndRetrieval: {
    transfers: Array<{ carrierCharId: string; equipId: string; targetBondId: string }>;
    retrievalChains: Array<{
      anchorCharId: string;
      tool: 'comm_device' | 'pager_module' | 'hr_record' | 'beacon' | 'mimic';
      targetLevelL: number;
      targetCharIds: string[];
      note?: string;
    }>;
    keyFusions: string[];
  };
  terminalCarries: {
    mainCarries: string[];
    subCarries: string[];
    substitutes: Record<string, string[]>;
    requires9PopDoc: boolean;
  };
  pitfallsAndCounters: {
    pitfalls: string[];
    bossCounters: Array<{ bossId?: string; tip: string }>;
  };
  practicalEval?: ArchetypePracticalEval;
  levelingGuide?: LevelingGuideStep[];
  stageDrafting?: {
    midGame: StageBoardPlan;
    lateGame: StageBoardPlan;
    bossFight: StageBoardPlan;
  };
  stackingBreakdown?: {
    nativeStackers: StackerGuideEntry[];
    supportAmplifiers: StackerGuideEntry[];
    borrowedStackers: BorrowedStackerGuideEntry[];
  };
  terminalBreakdown?: {
    nativeTerminals: TerminalGuideEntry[];
    transferTerminals: TransferTerminalGuideEntry[];
  };
  sources: Array<{
    platform: 'bilibili' | 'nga' | 'heybox' | 'prts' | 'agent_synthesis';
    author: string;
    title: string;
    url: string;
    publishedAt: string;
    timestamps?: string[];
    conflictNote?: string;
  }>;
}

export interface TransitionModule {
  moduleId: string;
  name: string;
  stageRange: '1-3' | '3-4' | '1-4';
  coveredBonds: string[];
  requiredAliveBonds: string[];
  coreUnits: Array<{
    charId: string;
    tier: 1 | 2 | 3 | 4;
    role: 'early_carry' | 'bond_bridge' | 'pre_stacker' | 'econ' | 'search_engine';
    note: string;
  }>;
  econAndPositionTips: string[];
  reusableByArchetypes: string[];
}

export interface ModeDef {
  modeId: string;
  name: string;
  activeBondIdList: string[];
  inactiveBondIdList: string[];
  defaultBanQuota?: {
    coreBanCount: number;
    subBanCount: number;
  };
}

export type MultiCapMultMode = 'additive_in_bucket' | 'multiplicative_chain';
export type CapRemainderMode = 'truncate_to_cap' | 'allow_overflow' | 'strict_floor';

export interface MechanicsConfig {
  multiCapMultMode: MultiCapMultMode;
  capRemainderMode: CapRemainderMode;
  warfarinMixedCapShared: boolean;
  pepeBackAmiyaTarget: 'pepe' | 'back_unit';
  retrievalSamplingWeight: 'uniform' | 'remaining_copies';
}

export interface StrongholdBundle {
  manifest: DataBundleManifest;
  modes: ModeDef[];
  bonds: BondDef[];
  units: UnitDef[];
  equips: EquipDef[];
  strategies: StrategyDef[];
  archetypes: ArchetypeCard[];
  transitionModules?: TransitionModule[];
  heuristics?: TacticalHeuristic[];
  mechanicsConfig: MechanicsConfig;
}
