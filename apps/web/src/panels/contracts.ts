import type {
  BanSimulationResult,
  ForwardRadarResult,
  RecommendResult,
  RecommendSortMode,
  RetrievalChainPath,
  StrongholdBundle,
  TacticalHeuristic,
  UnitTier,
} from '@weishu/shared-types';

/**
 * Frozen panel & canvas prop contracts shared across:
 * - @graph (`src/graph/StrongholdCanvas.tsx`)
 * - @shell (`src/App.tsx`, drawer / BottomSheet shell)
 * - 4 external calculator & recommendation panels (`src/panels/*`)
 */

export type PanelTabId = 'overview' | 'stacking' | 'dps' | 'retrieval' | 'recommend';

export type GraphMode = 'network' | 'matrix' | 'guide';

export type NetworkLayoutType = 'force' | 'radial' | 'dagre';

export type MobileSheetDetent = 'low' | 'mid' | 'high';

export type BundleSource = 'embedded' | 'imported';

export type EdgeLayerKey = 'membership' | 'transfer' | 'retrieval' | 'synergy';

export type EdgeToggles = Record<EdgeLayerKey, boolean>;

export type SelectedEntityKind = 'bond' | 'unit' | 'equip' | 'archetype';

export interface SelectedEntity {
  kind: SelectedEntityKind;
  id: string;
}

export interface AiConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface StrongholdCanvasProps {
  bundle: StrongholdBundle;
  banResult: BanSimulationResult;
  forwardRadar: ForwardRadarResult;
  recommendResult: RecommendResult;
  graphMode: GraphMode;
  networkLayout: NetworkLayoutType;
  hideBannedNodes: boolean;
  edgeToggles: EdgeToggles;
  selectedEntity: SelectedEntity | null;
  lockedWantBondIds: string[];
  mindmapFocusId: string | null;
  highlightedRetrievalPath: RetrievalChainPath | null;
  shopLevelL: UnitTier;
  onSelectEntity: (entity: SelectedEntity | null) => void;
  onToggleBanBond: (bondId: string) => void;
  onToggleWantBond: (bondId: string) => void;
  onOpenMindmapFor: (focusId: string | null) => void;
  onImportStackingPreset?: (unitIds: string[]) => void;
  onImportDpsPreset?: (charId: string) => void;
  showCoreHubs?: boolean;
  coreFilterBondId?: string | null;
  onToggleShowCoreHubs?: () => void;
  onChangeCoreFilterBondId?: (bondId: string | null) => void;
  onChangeGraphMode?: (mode: GraphMode) => void;
  className?: string;
}

export interface StackingCalculatorPanelProps {
  bundle: StrongholdBundle;
  banResult: BanSimulationResult;
  initialCharIds?: string[];
  onSelectUnit: (unitId: string) => void;
  onHighlightSynergy?: (unitIds: string[]) => void;
  onSendBondStacksToDps?: (bondStacks: Record<string, number>) => void;
}

export interface DpsCalculatorPanelProps {
  bundle: StrongholdBundle;
  banResult: BanSimulationResult;
  initialCharId?: string | null;
  externalBondStacks?: Record<string, number>;
  onSelectUnit: (unitId: string) => void;
}

export interface RetrievalPanelProps {
  bundle: StrongholdBundle;
  banResult: BanSimulationResult;
  forwardRadar: ForwardRadarResult;
  shopLevelL: UnitTier;
  selectedUnitId?: string | null;
  onChangeShopLevelL: (level: UnitTier) => void;
  onHighlightPath: (path: RetrievalChainPath | null) => void;
  onSelectUnit: (unitId: string) => void;
}

export interface RecommendPanelProps {
  bundle: StrongholdBundle;
  banResult: BanSimulationResult;
  recommendResult: RecommendResult;
  includeTheorycrafted: boolean;
  sortBy: RecommendSortMode;
  userHeuristics: TacticalHeuristic[];
  aiConfig: AiConfig;
  onToggleIncludeTheorycrafted: (include?: boolean) => void;
  onChangeSortBy: (mode: RecommendSortMode) => void;
  onAddUserHeuristic: (h: TacticalHeuristic) => void;
  onOpenHeuristicsDrawer: () => void;
  onOpenGuide: (focusId: string) => void;
  /** @deprecated Use `onOpenGuide` instead. */
  onOpenMindmap?: (focusId: string) => void;
  onImportStacking: (unitIds: string[]) => void;
  onImportDps: (charId: string) => void;
  onOpenAiSettings: () => void;
}
