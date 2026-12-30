import type {
  ArchetypeCard,
  BondCategory,
  CapRemainderMode,
  DamageType,
  DirectionSlot,
  EquipDef,
  GarrisonDef,
  GarrisonStackKind,
  HeuristicCategory,
  MechanicsConfig,
  MultiCapMultMode,
  StrongholdBundle,
  TacticalHeuristic,
  UnitDef,
  UnitTier,
  VerificationStatus,
} from './bundle.js';

// ============================================================================
// 1. Ban Engine Types (§4.1)
// ============================================================================

export interface BanSimulationInput {
  bundle: StrongholdBundle;
  modeId?: string;
  bannedBondIds: string[];
  /** Whether hidden units count in visible shop pool stats (default: false). */
  includeHiddenInTierStats?: boolean;
}

export interface UnitBanStatus {
  chessId: string;
  charId: string;
  name: string;
  tier: UnitTier;
  alive: boolean;
  coreBondIds: string[];
  subBondIds: string[];
  survivingCoreBondIds: string[];
  bannedCoreBondIds: string[];
  survivingSubBondIds: string[];
  bannedSubBondIds: string[];
  isMultiCore: boolean;
  isImmuneProtected: boolean;
  isStackerCore: boolean;
  isDiySlot: boolean;
  diyUnavailableReason?: string;
  reason: string;
}

export interface BondPoolSummary {
  bondId: string;
  name: string;
  category: BondCategory;
  isBanned: boolean;
  isModeInactive: boolean;
  isImmune: boolean;
  totalUnits: number;
  aliveUnits: UnitDef[];
  bannedUnits: UnitDef[];
  /** Alive visible shop units whose firstBondId === bondId. */
  aliveFirstBondUnits: UnitDef[];
  /** Alive units with stacking/cap/pierce/grant garrisons relevant to this bond. */
  stackerUnits: UnitDef[];
  stackerChessIds: string[];
}

export interface TierPoolStat {
  tier: UnitTier;
  totalVisibleShopUnits: number;
  aliveVisibleShopUnits: number;
  bannedVisibleShopUnits: number;
  compressionRate: number;
  survivalRate: number;
}

export interface BanSimulationResult {
  modeId?: string;
  modeName?: string;
  modeInactiveBondIds: string[];
  dynamicBannedBondIds: string[];
  ignoredImmuneBanIds: string[];
  effectiveBannedBondIds: string[];
  bannedCoreBondIds: string[];
  bannedSubBondIds: string[];
  aliveBondIds: string[];
  unitStatuses: Record<string, UnitBanStatus>;
  aliveUnits: UnitDef[];
  bannedUnits: UnitDef[];
  aliveUnitChessIds: string[];
  aliveUnitCharIds: string[];
  bannedUnitChessIds: string[];
  bannedUnitCharIds: string[];
  bondSummaries: Record<string, BondPoolSummary>;
  tierStats: Record<UnitTier, TierPoolStat>;
  totalVisibleShopUnits: number;
  aliveVisibleShopUnits: number;
  overallCompressionRate: number;
}

// ============================================================================
// 2. Stacking Engine Types (§4.2)
// ============================================================================

export type UnitRank = 'normal' | 'elite';

export interface SingleTraitFormulaInput {
  baseDelta: number;
  baseCap: number;
  maxFactors?: number[];
  maxAdds?: number[];
  extraCnts?: number[];
  multiCapMultMode?: MultiCapMultMode;
  capRemainderMode?: CapRemainderMode;
}

export interface SingleTraitFormulaResult {
  baseDelta: number;
  baseCap: number;
  multFactor: number;
  maxAddTotal: number;
  capEff: number;
  triggersK: number;
  baseTotal: number;
  extraCntTotal: number;
  extraTotal: number;
  total: number;
  multiCapMultMode: MultiCapMultMode;
  capRemainderMode: CapRemainderMode;
}

export interface RankComparisonResult {
  normal: SingleTraitFormulaResult;
  elite: SingleTraitFormulaResult;
  eliteIsWorse: boolean;
  stackLossOnUpgrade: number;
  warningMessage?: string;
}

export interface StackingPlacedUnit {
  instanceId: string;
  unit: UnitDef;
  rank: UnitRank;
  /** Whether unit carries 变形同构体 (canGiveBond=true) or equips include one. */
  hasIsomer?: boolean;
  /** Equipped EquipDefs (if provided, transfer bonds are derived from canGiveBond + giveBondId). */
  equips?: EquipDef[];
  /** Explicit extra bond IDs granted via transfer (变形同构体 + giveBondId). Does NOT alter firstBondId. */
  transferBondIds?: string[];
  /** Optional custom garrisons overriding unit.garrisons[rank]. */
  customGarrisons?: GarrisonDef[];
}

export interface StackingTopologyRelation {
  fromInstanceId: string;
  toInstanceId: string;
  slot: DirectionSlot;
}

export interface StackingSetupInput {
  bundle?: StrongholdBundle;
  units: StackingPlacedUnit[];
  relations?: StackingTopologyRelation[];
  /** Active bond IDs on board. If omitted, inferred from placed units' effective bonds & bundle activeCounts (or all effective bonds if bundle absent). */
  activatedBondIds?: string[];
  /** Extra catalog of granted garrisons by garrisonId (e.g. garrison_143_a, garrison_143_b). */
  garrisonCatalog?: Record<string, GarrisonDef>;
  mechanicsConfig?: Partial<MechanicsConfig>;
}

export interface StackingTraitBreakdown {
  ownerInstanceId: string;
  ownerName: string;
  sourceInstanceId: string;
  sourceName: string;
  garrisonId: string;
  garrisonGroupKey?: string;
  kind: GarrisonStackKind;
  isGranted: boolean;
  sharedCapMerged: boolean;
  targetBondIds: string[];
  formula: SingleTraitFormulaResult;
  appliedModifiers: {
    capMultSources: Array<{ sourceInstanceId: string; sourceName: string; factor: number }>;
    capAddSources: Array<{ sourceInstanceId: string; sourceName: string; add: number }>;
    extraPierceSources: Array<{ sourceInstanceId: string; sourceName: string; extraCnt: number }>;
  };
}

export interface StackingWarning {
  code: 'ELITE_DOWNGRADE_LOSS' | 'NON_TRANSFERABLE_BOND' | 'MISSING_ISOMER' | 'SHARED_CAP_OVERLAP';
  severity: 'warning' | 'info';
  instanceId?: string;
  garrisonId?: string;
  message: string;
  normalTotal?: number;
  eliteTotal?: number;
  loss?: number;
}

export interface StackingSetupResult {
  perTraitResults: StackingTraitBreakdown[];
  bondTotals: Record<string, number>;
  unitEffectiveBonds: Record<
    string,
    {
      firstBondId?: string;
      originalBondIds: string[];
      transferredBondIds: string[];
      effectiveBondIds: string[];
    }
  >;
  activatedBondIds: string[];
  warnings: StackingWarning[];
  mechanicsConfigUsed: MechanicsConfig;
}

// ============================================================================
// 3. DPS Engine Types (§4.3)
// ============================================================================

export interface BondStackDpsFormula {
  bondId: string;
  bondName?: string;
  stacks: number;
  /** Overrides or direct blackboard map (e.g. { atk_base: 0.23, atk_per_stack: 0.009 }). */
  blackboard?: Record<string, number>;
  /** Explicit slot for atk bonus from bond: 'atk_direct_mult' (default) or 'atk_final_mult'. */
  atkSlot?: 'atk_direct_mult' | 'atk_final_mult';
}

export interface DpsCalculationInput {
  /** Base operator stats (or pass unit directly). */
  baseAtk: number;
  baseAttackTime: number;
  damageType: DamageType;

  /** Enemy defensive stats. */
  enemyDef: number;
  enemyRes: number;

  /** Skill & hit parameters. */
  skillMultiplier?: number;
  hitsPerAttack?: number;

  /** Stage 1: Direct flat ATK additions (summed). */
  directAdd?: number[];
  /** Stage 2: Direct percentage ATK bonuses (summed as 1 + Σr, e.g. 0.5 = +50%). */
  directMult?: number[];
  /** Stage 3: Final flat ATK additions (summed). */
  finalAdd?: number[];
  /** Stage 4: Final ATK multipliers (multiplied as ∏r, e.g. 1.3 = ×1.3). */
  finalMult?: number[];

  /** ASPD bonuses (summed into clamp(100 + Σaspd, 20, 600)). */
  aspdBonus?: number[];

  /** Defense shred & penetration in strict 4-step order. */
  defShredFlat?: number[];
  defShredPct?: number[];
  defIgnoreFlat?: number[];
  defIgnorePct?: number[];

  /** Resistance shred & penetration in strict 4-step order. */
  resShredFlat?: number[];
  resShredPct?: number[];
  resIgnoreFlat?: number[];
  resIgnorePct?: number[];

  /** Independent damage multipliers (multiplied as ∏M_indep, e.g. 1.35 = +35% fragile/vuln). */
  indepDmgMultipliers?: number[];
  /** Independent multipliers that apply to TRUE damage (e.g. fragile). Defaults to indepDmgMultipliers if omitted. */
  trueIndepDmgMultipliers?: number[];

  /** Optional Stronghold bond stack formulas injected directly into buckets. */
  bondStacks?: BondStackDpsFormula[];
  /** Optional bundle for auto-resolving bond blackboard coefficients by bondId. */
  bundle?: StrongholdBundle;
  /** Optional equipped EquipDefs whose buffEffects are injected into buckets. */
  equips?: Array<{ equip: EquipDef; isElite?: boolean }>;
}

export interface DpsContributionItem {
  source: string;
  slot: string;
  value: number;
}

export interface DpsCalculationResult {
  atkPanel: number;
  atkStages: {
    baseAtk: number;
    afterDirectAdd: number;
    directMultFactor: number;
    afterDirectMult: number;
    afterFinalAdd: number;
    finalMultProduct: number;
    finalPanelAtk: number;
  };
  defenseResolution: {
    enemyDef: number;
    afterFlatShred: number;
    afterPctShred: number;
    afterFlatIgnore: number;
    effectiveDef: number;
  };
  resistanceResolution: {
    enemyRes: number;
    afterFlatShred: number;
    afterPctShred: number;
    afterFlatIgnore: number;
    effectiveRes: number;
  };
  skillMultiplier: number;
  indepDmgProduct: number;
  rawHit: number;
  damagePerHit: number;
  isScratchFloor: boolean;
  hitsPerAttack: number;
  effectiveAspd: number;
  attackFrames: number;
  actualAttackInterval: number;
  aspdToNextFrame: number | null;
  dps: number;
  contributions: DpsContributionItem[];
}

// ============================================================================
// 4. Retrieval / Search Engine Types (§4.4)
// ============================================================================

export type SearchToolType =
  | 'comm_device'
  | 'pager_module'
  | 'hr_record'
  | 'beacon'
  | 'mimic'
  | 'operator_exclusive';

export interface MatchPoolSnapshot {
  playMode: 'solo' | 'coop';
  shopLevelL: UnitTier;
  tierCopiesLimit: Record<UnitTier, number>;
  tierRollOdds: Record<UnitTier, number[]>;
  knownOwnedCopies: Record<string, number>;
}

export interface PoolWeightProvider {
  readonly mode: 'uniform' | 'remaining_copies';
  getUnitWeight(chessId: string, context?: MatchPoolSnapshot): number;
}

export interface ShopEconomyEstimator {
  estimateDirectRollCost(
    targetChessId: string,
    snapshot: MatchPoolSnapshot,
  ): {
    expectedRolls: number;
    expectedGoldCost: number;
    hitProbPerShop: number;
  };
  estimateChainExpectedGold(
    chainStepIds: string[],
    snapshot: MatchPoolSnapshot,
  ): {
    totalExpectedGold: number;
    successRate: number;
  };
}

/** Alias matching WORK_PLAN & engine contract naming. */
export type EconomyCostEstimator = ShopEconomyEstimator;

export interface OperatorExclusiveRule {
  operatorCharId?: string;
  operatorName: string;
  ruleName: string;
  kind: 'fixed_pool' | 'bond_refresh' | 'fixed_tier';
  poolUnitNames?: string[];
  poolCharIds?: string[];
  targetBondId?: string;
  fixedTierNormal?: UnitTier;
  fixedTierElite?: UnitTier;
}

export interface CandidateEvaluationInput {
  bundle: StrongholdBundle;
  banResult: BanSimulationResult;
  anchorChessId: string;
  shopLevelL: UnitTier;
  tool: SearchToolType;
  /** For comm_device upgraded (gives 2 units). */
  isUpgraded?: boolean;
  /** For mimic: how many normal copies of anchor are already owned. */
  ownedCopies?: number;
  /** For operator_exclusive rank (e.g. 吉星 normal=1阶 / elite=5阶). */
  anchorRank?: UnitRank;
  weightProvider?: PoolWeightProvider;
  poolSnapshot?: MatchPoolSnapshot;
  customExclusiveRules?: OperatorExclusiveRule[];
}

export interface CandidateProbabilityEntry {
  unit: UnitDef;
  probability: number;
  /** For upgraded comm_device (at least 1 copy in 2 draws). */
  upgradedProbability?: number;
  weight: number;
}

export interface CandidateEvaluationResult {
  anchor: UnitDef;
  firstBondId?: string;
  shopLevelL: UnitTier;
  tool: SearchToolType;
  candidateCount: number;
  candidates: CandidateProbabilityEntry[];
  isEmptySetFallback: boolean;
  isMimicGuaranteed: boolean;
  guaranteedTargets: UnitDef[];
  note?: string;
}

export interface ForwardRadarInput {
  bundle: StrongholdBundle;
  banResult: BanSimulationResult;
  levels?: UnitTier[];
  tools?: SearchToolType[];
  highProbThreshold?: number;
  weightProvider?: PoolWeightProvider;
  poolSnapshot?: MatchPoolSnapshot;
  customExclusiveRules?: OperatorExclusiveRule[];
}

export interface RetrievalOpportunity {
  anchor: UnitDef;
  firstBondId?: string;
  target: UnitDef;
  shopLevelL: UnitTier;
  tool: SearchToolType;
  probability: number;
  candidateCount: number;
  candidates: UnitDef[];
  isGuaranteed: boolean;
  isEmptySetFallback: boolean;
  note?: string;
}

export interface ForwardRadarResult {
  guaranteed: RetrievalOpportunity[];
  highProbability: RetrievalOpportunity[];
  totalScannedEvaluations: number;
}

export interface ReverseSearchInput {
  bundle: StrongholdBundle;
  banResult: BanSimulationResult;
  /** Target unit chessId or charId. */
  targetId: string;
  maxLevelL?: UnitTier;
  minLevelL?: UnitTier;
  maxSteps?: 1 | 2 | 3;
  tools?: SearchToolType[];
  beamWidth?: number;
  maxResults?: number;
  weightProvider?: PoolWeightProvider;
  poolSnapshot?: MatchPoolSnapshot;
  economyEstimator?: EconomyCostEstimator;
  customExclusiveRules?: OperatorExclusiveRule[];
}

export interface RetrievalChainStep {
  stepIndex: number;
  anchor: UnitDef;
  firstBondId?: string;
  target: UnitDef;
  shopLevelL: UnitTier;
  tool: SearchToolType;
  probability: number;
  candidateCount: number;
  candidates: UnitDef[];
  isEmptySetFallback: boolean;
  note?: string;
}

export interface RetrievalChainPath {
  steps: RetrievalChainStep[];
  combinedProbability: number;
  scoreCost: number;
  isGuaranteed: boolean;
  estimatedGoldCost?: {
    totalExpectedGold: number;
    successRate: number;
  };
}

export interface ReverseSearchResult {
  target?: UnitDef;
  targetAlive: boolean;
  singleStepPaths: RetrievalChainPath[];
  multiStepPaths: RetrievalChainPath[];
  allPaths: RetrievalChainPath[];
}

// ============================================================================
// 5. Recommendation Engine Types (§4.5 - 2-Axis Practical Evaluation)
// ============================================================================

export type PracticalRatingTier = 'S' | 'A' | 'B' | 'C';
export type RecommendSortMode = 'balanced' | 'formation' | 'ceiling';

export interface PracticalSignal {
  label: string;
  kind: 'positive' | 'neutral' | 'negative' | 'banned';
  detail?: string;
  entityId?: string;
}

export interface DimensionEvalResult {
  tier: PracticalRatingTier;
  score: number;
  summary: string;
  signals: PracticalSignal[];
}

export interface PracticalArchetypeEval {
  formation: DimensionEvalResult;
  ceiling: DimensionEvalResult;
  balancedScore: number;
  econPluginsAlive: string[];
  econPluginsBanned: string[];
  universalStackersAlive: string[];
  universalStackersBanned: string[];
  supportAmplifiersAlive: string[];
  supportAmplifiersBanned: string[];
}

export interface RecommendInput {
  bundle: StrongholdBundle;
  banResult?: BanSimulationResult;
  modeId?: string;
  bannedBondIds?: string[];
  shopLevelL?: UnitTier;
  sortBy?: RecommendSortMode;
  includeTheorycrafted?: boolean;
  includeNeedsReview?: boolean;
  includeDeprecated?: boolean;
  /** Multiplier applied to theorycrafted cards (default: 0.8). */
  theorycraftedPenalty?: number;
  /** Multiplier applied to needs_review cards (default: 0.85). */
  needsReviewPenalty?: number;
}

export interface ArchetypeScoreBreakdown {
  coreScore: number;
  banBonusScore: number;
  stackCapScore: number;
  pivotScore: number;
  freshnessScore: number;
  rawWeightedScore: number;
  governanceMultiplier: number;
  finalScore: number;
  matchedFavorableBans: string[];
  guaranteedRetrievalHits: number;
  aliveStackingCoreCount: number;
  totalStackingCoreCount: number;
  alivePivotTargets: string[];
}

export interface RecommendedArchetypeResult {
  card: ArchetypeCard;
  status: 'playable' | 'blocked';
  verificationBadge: VerificationStatus;
  practical: PracticalArchetypeEval;
  /**
   * @deprecated Use `practical` (2-axis formation & ceiling evaluation).
   * Kept populated for backward compatibility; `finalScore` is driven by
   * `practical.balancedScore * governanceMultiplier`.
   */
  score: ArchetypeScoreBreakdown;
  missingBonds: string[];
  missingUnits: string[];
  availablePivotTargets: string[];
  warnings: string[];
}

export interface RecommendResult {
  banResult: BanSimulationResult;
  playable: RecommendedArchetypeResult[];
  blocked: RecommendedArchetypeResult[];
  filteredOut: Array<{
    archetypeId: string;
    title: string;
    reason: 'theorycrafted_filtered' | 'needs_review_filtered' | 'deprecated_filtered';
  }>;
}

// ============================================================================
// 6. Tactical Heuristics Recall Engine Types
// ============================================================================

export interface HeuristicRecallInput {
  bundle: StrongholdBundle;
  banResult: BanSimulationResult;
  archetypeId?: string;
  focusBondIds?: string[];
  focusUnitIds?: string[];
  categories?: HeuristicCategory[];
  stage?: TacticalHeuristic['stage'];
  userHeuristics?: TacticalHeuristic[];
  maxResults?: number;
  verifiedOnly?: boolean;
}

export interface RecalledHeuristicEntry {
  heuristic: TacticalHeuristic;
  relevanceScore: number;
  matchedReasons: string[];
}

export interface HeuristicRecallResult {
  items: RecalledHeuristicEntry[];
  heuristics: TacticalHeuristic[];
  totalCandidates: number;
  filteredByBanCount: number;
  filteredOutByBanIds: string[];
}

// ============================================================================
// 7. Bond Effect Formula & Unit Mechanics Compatibility Types (W2-ext)
// ============================================================================

export interface BondEvaluatedParam {
  index: number;
  base: number;
  perStack: number;
  valueAtStacks: number;
  format?: string;
  formulaText: string;
  valueText: string;
}

export interface BondFormulaEvaluationResult {
  bondId: string;
  bondName: string;
  noStack: boolean;
  stacks: number;
  formulaSummary: string;
  renderedAtStacks: string;
  params: BondEvaluatedParam[];
  milestones: string[];
}

export interface UnitMechanicsCompatibility {
  triggerTimings: string[];
  canReceiveCapMult: boolean;
  canBeCopiedBySaria: boolean;
  canReceiveAmiyaPierce: boolean;
  stackingSubjectNote: string;
}
