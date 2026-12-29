import {
  findReverseRetrievalPaths,
  recommendArchetypes,
  scanRetrievalOpportunities,
  simulateBanPool,
} from '@weishu/core-engine';
import type {
  BanSimulationResult,
  ForwardRadarResult,
  RecommendResult,
  RetrievalChainPath,
  ReverseSearchResult,
  StrongholdBundle,
  UnitTier,
} from '@weishu/shared-types';
import { create, createStore, type StoreApi, type UseBoundStore } from 'zustand';
import type {
  AiConfig,
  BundleSource,
  EdgeLayerKey,
  EdgeToggles,
  GraphMode,
  MobileSheetDetent,
  NetworkLayoutType,
  PanelTabId,
  SelectedEntity,
} from '../panels/contracts';
import {
  detectPlatformKind,
  getEmbeddedBundle,
  loadInitialBundle,
  type PlatformKind,
  resetToEmbeddedBundle,
  saveImportedBundle,
} from '../platform';

const AI_CONFIG_STORAGE_KEY = 'weishu_ai_config_v1';

export const DEFAULT_AI_CONFIG: AiConfig = {
  baseUrl: 'https://api.deepseek.com/v1',
  model: 'deepseek-chat',
  apiKey: '',
};

export const DEFAULT_EDGE_TOGGLES: EdgeToggles = {
  membership: true,
  transfer: true,
  retrieval: true,
  synergy: true,
};

export interface StrongholdState {
  // Core bundle & match configuration
  bundle: StrongholdBundle;
  bundleSource: BundleSource;
  platformKind: PlatformKind;
  selectedModeId: string;
  dynamicBannedBondIds: string[];
  lockedWantBondIds: string[];
  shopLevelL: UnitTier;

  // Graph visualization state
  graphMode: GraphMode;
  networkLayout: NetworkLayoutType;
  hideBannedNodes: boolean;
  edgeToggles: EdgeToggles;
  selectedEntity: SelectedEntity | null;
  mindmapFocusId: string | null;
  highlightedRetrievalPath: RetrievalChainPath | null;

  // Responsive shell & calculator panels
  activePanelTab: PanelTabId;
  drawerOpen: boolean;
  mobileSheetDetent: MobileSheetDetent;
  includeTheorycrafted: boolean;
  aiConfig: AiConfig;
  stackingPresetUnitIds: string[];
  dpsPresetCharId: string | null;
  sharedBondStacks: Record<string, number>;

  // Synchronously computed deterministic engine outputs (< 5ms)
  banResult: BanSimulationResult;
  forwardRadar: ForwardRadarResult;
  recommendResult: RecommendResult;

  // Actions
  toggleBanBond: (bondId: string) => void;
  clearBans: () => void;
  setMode: (modeId: string) => void;
  toggleWantBond: (bondId: string) => void;
  setShopLevelL: (level: UnitTier) => void;
  setGraphMode: (mode: GraphMode) => void;
  setNetworkLayout: (layout: NetworkLayoutType) => void;
  setHideBannedNodes: (hide: boolean) => void;
  toggleEdgeLayer: (layer: EdgeLayerKey) => void;
  selectEntity: (entity: SelectedEntity | null) => void;
  openMindmapFor: (focusId: string | null) => void;
  setHighlightedRetrievalPath: (path: RetrievalChainPath | null) => void;
  setActivePanelTab: (tab: PanelTabId) => void;
  setDrawerOpen: (open: boolean) => void;
  setMobileSheetDetent: (detent: MobileSheetDetent) => void;
  setIncludeTheorycrafted: (include?: boolean) => void;
  importStackingPreset: (unitIds: string[]) => void;
  importDpsPreset: (charId: string) => void;
  setSharedBondStacks: (bondStacks: Record<string, number>) => void;
  setAiConfig: (partial: Partial<AiConfig>) => void;
  setPlatformKind: (kind: PlatformKind) => void;
  applyHotUpdatedBundle: (nextBundle: StrongholdBundle, source?: BundleSource) => void;
  importCustomBundle: (rawOrJson: string | StrongholdBundle) => Promise<void>;
  hydratePersistedBundle: () => Promise<void>;
  resetBundleToEmbedded: () => Promise<void>;
  searchReversePathsFor: (targetId: string, maxSteps?: 1 | 2 | 3) => ReverseSearchResult;
}

/**
 * Picks a full-pool 26-bond mode by default (preferring `mode_multi_normal` / 险境模拟)
 * so all 26 bonds are available for manual Ban toggling on first open.
 */
export function resolveDefaultModeId(bundle: StrongholdBundle): string {
  const preferred = bundle.modes.find((m) => m.modeId === 'mode_multi_normal');
  if (preferred && preferred.inactiveBondIdList.length === 0) {
    return preferred.modeId;
  }
  const fullPool = bundle.modes.find(
    (m) =>
      m.inactiveBondIdList.length === 0 &&
      m.activeBondIdList.length >= bundle.bonds.length,
  );
  if (fullPool) {
    return fullPool.modeId;
  }
  return bundle.modes[0]?.modeId ?? '';
}

function loadPersistedAiConfig(): AiConfig {
  if (typeof localStorage === 'undefined') {
    return { ...DEFAULT_AI_CONFIG };
  }
  try {
    const raw = localStorage.getItem(AI_CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AI_CONFIG };
    const parsed = JSON.parse(raw) as Partial<AiConfig>;
    return {
      baseUrl: typeof parsed.baseUrl === 'string' && parsed.baseUrl ? parsed.baseUrl : DEFAULT_AI_CONFIG.baseUrl,
      model: typeof parsed.model === 'string' && parsed.model ? parsed.model : DEFAULT_AI_CONFIG.model,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
    };
  } catch {
    return { ...DEFAULT_AI_CONFIG };
  }
}

function persistAiConfig(config: AiConfig): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(AI_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage restriction errors
  }
}

function computeEngineOutputs(params: {
  bundle: StrongholdBundle;
  selectedModeId: string;
  dynamicBannedBondIds: string[];
  shopLevelL: UnitTier;
  includeTheorycrafted: boolean;
}): {
  banResult: BanSimulationResult;
  forwardRadar: ForwardRadarResult;
  recommendResult: RecommendResult;
} {
  const banResult = simulateBanPool({
    bundle: params.bundle,
    modeId: params.selectedModeId || undefined,
    bannedBondIds: params.dynamicBannedBondIds,
  });

  const forwardRadar = scanRetrievalOpportunities({
    bundle: params.bundle,
    banResult,
    levels: [params.shopLevelL],
  });

  const recommendResult = recommendArchetypes({
    bundle: params.bundle,
    banResult,
    shopLevelL: params.shopLevelL,
    includeTheorycrafted: params.includeTheorycrafted,
  });

  return { banResult, forwardRadar, recommendResult };
}

function isPathStillAlive(
  path: RetrievalChainPath | null,
  banResult: BanSimulationResult,
): RetrievalChainPath | null {
  if (!path) return null;
  for (const step of path.steps) {
    const anchorAlive = banResult.unitStatuses[step.anchor.chessId]?.alive === true;
    const targetAlive = banResult.unitStatuses[step.target.chessId]?.alive === true;
    if (!anchorAlive || !targetAlive) {
      return null;
    }
  }
  return path;
}

function buildStrongholdStateCreator(initialBundle: StrongholdBundle) {
  const initialModeId = resolveDefaultModeId(initialBundle);
  const initialShopLevelL: UnitTier = 5;
  const initialIncludeTheorycrafted = true;
  const initialComputed = computeEngineOutputs({
    bundle: initialBundle,
    selectedModeId: initialModeId,
    dynamicBannedBondIds: [],
    shopLevelL: initialShopLevelL,
    includeTheorycrafted: initialIncludeTheorycrafted,
  });

  return (
    set: StoreApi<StrongholdState>['setState'],
    get: StoreApi<StrongholdState>['getState'],
  ): StrongholdState => ({
    bundle: initialBundle,
    bundleSource: 'embedded',
    platformKind: detectPlatformKind(),
    selectedModeId: initialModeId,
    dynamicBannedBondIds: [],
    lockedWantBondIds: [],
    shopLevelL: initialShopLevelL,

    graphMode: 'network',
    networkLayout: 'force',
    hideBannedNodes: false,
    edgeToggles: { ...DEFAULT_EDGE_TOGGLES },
    selectedEntity: null,
    mindmapFocusId: null,
    highlightedRetrievalPath: null,

    activePanelTab: 'overview',
    drawerOpen: true,
    mobileSheetDetent: 'low',
    includeTheorycrafted: initialIncludeTheorycrafted,
    aiConfig: loadPersistedAiConfig(),
    stackingPresetUnitIds: [],
    dpsPresetCharId: null,
    sharedBondStacks: {},

    ...initialComputed,

    toggleBanBond: (bondId) => {
      const state = get();
      const bond = state.bundle.bonds.find((b) => b.bondId === bondId);
      if (!bond || bond.immuneToBan) {
        return;
      }
      if (state.banResult.modeInactiveBondIds.includes(bondId)) {
        return;
      }

      const exists = state.dynamicBannedBondIds.includes(bondId);
      const nextBanned = exists
        ? state.dynamicBannedBondIds.filter((id) => id !== bondId)
        : [...state.dynamicBannedBondIds, bondId];

      const nextWant = exists
        ? state.lockedWantBondIds
        : state.lockedWantBondIds.filter((id) => id !== bondId);

      const computed = computeEngineOutputs({
        bundle: state.bundle,
        selectedModeId: state.selectedModeId,
        dynamicBannedBondIds: nextBanned,
        shopLevelL: state.shopLevelL,
        includeTheorycrafted: state.includeTheorycrafted,
      });

      set({
        dynamicBannedBondIds: nextBanned,
        lockedWantBondIds: nextWant,
        highlightedRetrievalPath: isPathStillAlive(
          state.highlightedRetrievalPath,
          computed.banResult,
        ),
        ...computed,
      });
    },

    clearBans: () => {
      const state = get();
      if (state.dynamicBannedBondIds.length === 0) return;
      const computed = computeEngineOutputs({
        bundle: state.bundle,
        selectedModeId: state.selectedModeId,
        dynamicBannedBondIds: [],
        shopLevelL: state.shopLevelL,
        includeTheorycrafted: state.includeTheorycrafted,
      });
      set({
        dynamicBannedBondIds: [],
        ...computed,
      });
    },

    setMode: (modeId) => {
      const state = get();
      const mode = state.bundle.modes.find((m) => m.modeId === modeId);
      if (!mode || mode.modeId === state.selectedModeId) return;

      const modeInactiveSet = new Set(mode.inactiveBondIdList);
      const nextBanned = state.dynamicBannedBondIds.filter((id) => !modeInactiveSet.has(id));
      const nextWant = state.lockedWantBondIds.filter((id) => !modeInactiveSet.has(id));

      const computed = computeEngineOutputs({
        bundle: state.bundle,
        selectedModeId: modeId,
        dynamicBannedBondIds: nextBanned,
        shopLevelL: state.shopLevelL,
        includeTheorycrafted: state.includeTheorycrafted,
      });

      set({
        selectedModeId: modeId,
        dynamicBannedBondIds: nextBanned,
        lockedWantBondIds: nextWant,
        highlightedRetrievalPath: isPathStillAlive(
          state.highlightedRetrievalPath,
          computed.banResult,
        ),
        ...computed,
      });
    },

    toggleWantBond: (bondId) => {
      const state = get();
      if (state.banResult.modeInactiveBondIds.includes(bondId)) {
        return;
      }
      const exists = state.lockedWantBondIds.includes(bondId);
      const nextWant = exists
        ? state.lockedWantBondIds.filter((id) => id !== bondId)
        : [...state.lockedWantBondIds, bondId];

      // Locking a bond as "want" automatically un-bans it if dynamically banned
      if (!exists && state.dynamicBannedBondIds.includes(bondId)) {
        const nextBanned = state.dynamicBannedBondIds.filter((id) => id !== bondId);
        const computed = computeEngineOutputs({
          bundle: state.bundle,
          selectedModeId: state.selectedModeId,
          dynamicBannedBondIds: nextBanned,
          shopLevelL: state.shopLevelL,
          includeTheorycrafted: state.includeTheorycrafted,
        });
        set({
          lockedWantBondIds: nextWant,
          dynamicBannedBondIds: nextBanned,
          ...computed,
        });
        return;
      }

      set({ lockedWantBondIds: nextWant });
    },

    setShopLevelL: (level) => {
      const state = get();
      if (state.shopLevelL === level) return;
      const forwardRadar = scanRetrievalOpportunities({
        bundle: state.bundle,
        banResult: state.banResult,
        levels: [level],
      });
      const recommendResult = recommendArchetypes({
        bundle: state.bundle,
        banResult: state.banResult,
        shopLevelL: level,
        includeTheorycrafted: state.includeTheorycrafted,
      });
      set({
        shopLevelL: level,
        forwardRadar,
        recommendResult,
      });
    },

    setGraphMode: (mode) => set({ graphMode: mode }),

    setNetworkLayout: (layout) => set({ networkLayout: layout }),

    setHideBannedNodes: (hide) => set({ hideBannedNodes: hide }),

    toggleEdgeLayer: (layer) =>
      set((state) => ({
        edgeToggles: {
          ...state.edgeToggles,
          [layer]: !state.edgeToggles[layer],
        },
      })),

    selectEntity: (entity) =>
      set((state) => ({
        selectedEntity: entity,
        mobileSheetDetent:
          entity && state.mobileSheetDetent === 'low' ? 'mid' : state.mobileSheetDetent,
      })),

    openMindmapFor: (focusId) =>
      set({
        mindmapFocusId: focusId,
        graphMode: focusId ? 'mindmap' : 'network',
      }),

    setHighlightedRetrievalPath: (path) => set({ highlightedRetrievalPath: path }),

    setActivePanelTab: (tab) =>
      set((state) => ({
        activePanelTab: tab,
        drawerOpen: true,
        mobileSheetDetent:
          tab !== 'overview' && state.mobileSheetDetent === 'low'
            ? 'high'
            : state.mobileSheetDetent,
      })),

    setDrawerOpen: (open) => set({ drawerOpen: open }),

    setMobileSheetDetent: (detent) => set({ mobileSheetDetent: detent }),

    setIncludeTheorycrafted: (include) => {
      const state = get();
      const next = typeof include === 'boolean' ? include : !state.includeTheorycrafted;
      if (next === state.includeTheorycrafted) return;
      const recommendResult = recommendArchetypes({
        bundle: state.bundle,
        banResult: state.banResult,
        shopLevelL: state.shopLevelL,
        includeTheorycrafted: next,
      });
      set({
        includeTheorycrafted: next,
        recommendResult,
      });
    },

    importStackingPreset: (unitIds) =>
      set({
        stackingPresetUnitIds: [...unitIds],
        activePanelTab: 'stacking',
        drawerOpen: true,
        mobileSheetDetent: 'high',
      }),

    importDpsPreset: (charId) =>
      set({
        dpsPresetCharId: charId,
        activePanelTab: 'dps',
        drawerOpen: true,
        mobileSheetDetent: 'high',
      }),

    setSharedBondStacks: (bondStacks) => set({ sharedBondStacks: { ...bondStacks } }),

    setAiConfig: (partial) =>
      set((state) => {
        const next: AiConfig = {
          baseUrl: partial.baseUrl !== undefined ? partial.baseUrl : state.aiConfig.baseUrl,
          model: partial.model !== undefined ? partial.model : state.aiConfig.model,
          apiKey: partial.apiKey !== undefined ? partial.apiKey : state.aiConfig.apiKey,
        };
        persistAiConfig(next);
        return { aiConfig: next };
      }),

    setPlatformKind: (kind) => set({ platformKind: kind }),

    applyHotUpdatedBundle: (nextBundle, source = 'imported') => {
      const state = get();
      const keepMode = nextBundle.modes.some((m) => m.modeId === state.selectedModeId);
      const nextModeId = keepMode ? state.selectedModeId : resolveDefaultModeId(nextBundle);

      const computed = computeEngineOutputs({
        bundle: nextBundle,
        selectedModeId: nextModeId,
        dynamicBannedBondIds: [],
        shopLevelL: state.shopLevelL,
        includeTheorycrafted: state.includeTheorycrafted,
      });

      set({
        bundle: nextBundle,
        bundleSource: source,
        selectedModeId: nextModeId,
        dynamicBannedBondIds: [],
        lockedWantBondIds: [],
        selectedEntity: null,
        mindmapFocusId: null,
        highlightedRetrievalPath: null,
        ...computed,
      });
    },

    importCustomBundle: async (rawOrJson) => {
      const state = get();
      const nextBundle = await saveImportedBundle(rawOrJson);
      const keepMode = nextBundle.modes.some((m) => m.modeId === state.selectedModeId);
      const nextModeId = keepMode ? state.selectedModeId : resolveDefaultModeId(nextBundle);

      const computed = computeEngineOutputs({
        bundle: nextBundle,
        selectedModeId: nextModeId,
        dynamicBannedBondIds: [],
        shopLevelL: state.shopLevelL,
        includeTheorycrafted: state.includeTheorycrafted,
      });

      set({
        bundle: nextBundle,
        bundleSource: 'imported',
        selectedModeId: nextModeId,
        dynamicBannedBondIds: [],
        lockedWantBondIds: [],
        selectedEntity: null,
        mindmapFocusId: null,
        highlightedRetrievalPath: null,
        ...computed,
      });
    },

    hydratePersistedBundle: async () => {
      const { bundle, source } = await loadInitialBundle();
      if (source !== 'imported') return;
      const state = get();
      const keepMode = bundle.modes.some((m) => m.modeId === state.selectedModeId);
      const nextModeId = keepMode ? state.selectedModeId : resolveDefaultModeId(bundle);
      const computed = computeEngineOutputs({
        bundle,
        selectedModeId: nextModeId,
        dynamicBannedBondIds: [],
        shopLevelL: state.shopLevelL,
        includeTheorycrafted: state.includeTheorycrafted,
      });
      set({
        bundle,
        bundleSource: 'imported',
        selectedModeId: nextModeId,
        dynamicBannedBondIds: [],
        lockedWantBondIds: [],
        ...computed,
      });
    },

    resetBundleToEmbedded: async () => {
      const state = get();
      const embedded = await resetToEmbeddedBundle();
      const nextModeId = resolveDefaultModeId(embedded);
      const computed = computeEngineOutputs({
        bundle: embedded,
        selectedModeId: nextModeId,
        dynamicBannedBondIds: [],
        shopLevelL: state.shopLevelL,
        includeTheorycrafted: state.includeTheorycrafted,
      });
      set({
        bundle: embedded,
        bundleSource: 'embedded',
        selectedModeId: nextModeId,
        dynamicBannedBondIds: [],
        lockedWantBondIds: [],
        selectedEntity: null,
        mindmapFocusId: null,
        highlightedRetrievalPath: null,
        ...computed,
      });
    },

    searchReversePathsFor: (targetId, maxSteps = 2) => {
      const state = get();
      return findReverseRetrievalPaths({
        bundle: state.bundle,
        banResult: state.banResult,
        targetId,
        maxLevelL: state.shopLevelL,
        maxSteps,
      });
    },
  });
}

/**
 * Factory for isolated non-React store instances (useful for Vitest & headless orchestration).
 */
export function createStrongholdStore(
  initialBundle: StrongholdBundle = getEmbeddedBundle(),
): StoreApi<StrongholdState> {
  return createStore<StrongholdState>(buildStrongholdStateCreator(initialBundle));
}

/**
 * Primary React Zustand store hook shared by the graph canvas, shell, and calculator panels.
 */
export const useStrongholdStore: UseBoundStore<StoreApi<StrongholdState>> =
  create<StrongholdState>(buildStrongholdStateCreator(getEmbeddedBundle()));
