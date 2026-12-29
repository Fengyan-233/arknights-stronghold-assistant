import { useEffect, useState } from 'react';
import { AiSettingsModal } from './components/AiSettingsModal';
import { BanTopBar } from './components/BanTopBar';
import { DataUpdateModal } from './components/DataUpdateModal';
import { ResponsivePanelShell } from './components/ResponsivePanelShell';
import { StrongholdCanvas } from './graph';
import { BondOverviewPanel } from './panels/BondOverviewPanel';
import { DpsCalculatorPanel } from './panels/DpsCalculatorPanel';
import { RecommendPanel } from './panels/RecommendPanel';
import { RetrievalPanel } from './panels/RetrievalPanel';
import { StackingCalculatorPanel } from './panels/StackingCalculatorPanel';
import {
  detectAndInitPlatformAdapter,
  detectPlatformKind,
  getPlatformAdapter,
} from './platform';
import { useStrongholdStore } from './store/useStrongholdStore';

export function App() {
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [dataModalOpen, setDataModalOpen] = useState(false);
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);

  const bundle = useStrongholdStore((s) => s.bundle);
  const bundleSource = useStrongholdStore((s) => s.bundleSource);
  const platformKind = useStrongholdStore((s) => s.platformKind);
  const selectedModeId = useStrongholdStore((s) => s.selectedModeId);
  const dynamicBannedBondIds = useStrongholdStore((s) => s.dynamicBannedBondIds);
  const lockedWantBondIds = useStrongholdStore((s) => s.lockedWantBondIds);
  const shopLevelL = useStrongholdStore((s) => s.shopLevelL);

  const graphMode = useStrongholdStore((s) => s.graphMode);
  const networkLayout = useStrongholdStore((s) => s.networkLayout);
  const hideBannedNodes = useStrongholdStore((s) => s.hideBannedNodes);
  const edgeToggles = useStrongholdStore((s) => s.edgeToggles);
  const selectedEntity = useStrongholdStore((s) => s.selectedEntity);
  const mindmapFocusId = useStrongholdStore((s) => s.mindmapFocusId);
  const highlightedRetrievalPath = useStrongholdStore((s) => s.highlightedRetrievalPath);

  const activePanelTab = useStrongholdStore((s) => s.activePanelTab);
  const drawerOpen = useStrongholdStore((s) => s.drawerOpen);
  const mobileSheetDetent = useStrongholdStore((s) => s.mobileSheetDetent);
  const includeTheorycrafted = useStrongholdStore((s) => s.includeTheorycrafted);
  const aiConfig = useStrongholdStore((s) => s.aiConfig);
  const stackingPresetUnitIds = useStrongholdStore((s) => s.stackingPresetUnitIds);
  const dpsPresetCharId = useStrongholdStore((s) => s.dpsPresetCharId);
  const sharedBondStacks = useStrongholdStore((s) => s.sharedBondStacks);

  const banResult = useStrongholdStore((s) => s.banResult);
  const forwardRadar = useStrongholdStore((s) => s.forwardRadar);
  const recommendResult = useStrongholdStore((s) => s.recommendResult);

  const toggleBanBond = useStrongholdStore((s) => s.toggleBanBond);
  const clearBans = useStrongholdStore((s) => s.clearBans);
  const setMode = useStrongholdStore((s) => s.setMode);
  const toggleWantBond = useStrongholdStore((s) => s.toggleWantBond);
  const setShopLevelL = useStrongholdStore((s) => s.setShopLevelL);
  const setGraphMode = useStrongholdStore((s) => s.setGraphMode);
  const setHideBannedNodes = useStrongholdStore((s) => s.setHideBannedNodes);
  const selectEntity = useStrongholdStore((s) => s.selectEntity);
  const openMindmapFor = useStrongholdStore((s) => s.openMindmapFor);
  const setHighlightedRetrievalPath = useStrongholdStore((s) => s.setHighlightedRetrievalPath);
  const setActivePanelTab = useStrongholdStore((s) => s.setActivePanelTab);
  const setDrawerOpen = useStrongholdStore((s) => s.setDrawerOpen);
  const setMobileSheetDetent = useStrongholdStore((s) => s.setMobileSheetDetent);
  const setIncludeTheorycrafted = useStrongholdStore((s) => s.setIncludeTheorycrafted);
  const importStackingPreset = useStrongholdStore((s) => s.importStackingPreset);
  const importDpsPreset = useStrongholdStore((s) => s.importDpsPreset);
  const setSharedBondStacks = useStrongholdStore((s) => s.setSharedBondStacks);
  const setAiConfig = useStrongholdStore((s) => s.setAiConfig);
  const setPlatformKind = useStrongholdStore((s) => s.setPlatformKind);
  const applyHotUpdatedBundle = useStrongholdStore((s) => s.applyHotUpdatedBundle);
  const importCustomBundle = useStrongholdStore((s) => s.importCustomBundle);
  const hydratePersistedBundle = useStrongholdStore((s) => s.hydratePersistedBundle);
  const resetBundleToEmbedded = useStrongholdStore((s) => s.resetBundleToEmbedded);

  // Initialize runtime PlatformAdapter BEFORE hydrating any persisted offline bundle
  // (strictly zero external network requests on startup)
  useEffect(() => {
    const adapter = detectAndInitPlatformAdapter();
    const detected = adapter.platform ?? detectPlatformKind();
    setPlatformKind(detected);
    void hydratePersistedBundle();

    // Register offline-first PWA Service Worker ONLY in production Web builds
    if (
      import.meta.env.PROD &&
      detected === 'web' &&
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      (window.location.protocol === 'https:' || window.location.hostname === 'localhost')
    ) {
      void navigator.serviceWorker.register('./sw.js').catch(() => {
        // Ignore Service Worker registration failures in restricted contexts
      });
    }
  }, [hydratePersistedBundle, setPlatformKind]);

  // PC tactical keyboard shortcuts: 1=Network, 2=Mindmap, H=Hide Banned, Esc=Close/Clear
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === '1') {
        setGraphMode('network');
      } else if (e.key === '2') {
        setGraphMode('mindmap');
      } else if (e.key === 'h' || e.key === 'H') {
        setHideBannedNodes(!useStrongholdStore.getState().hideBannedNodes);
      } else if (e.key === 'Escape') {
        if (dataModalOpen) {
          setDataModalOpen(false);
        } else if (aiModalOpen) {
          setAiModalOpen(false);
        } else {
          selectEntity(null);
          setHighlightedRetrievalPath(null);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    aiModalOpen,
    dataModalOpen,
    selectEntity,
    setGraphMode,
    setHideBannedNodes,
    setHighlightedRetrievalPath,
  ]);

  const handleToggleAlwaysOnTop = async () => {
    const adapter = getPlatformAdapter();
    if (!adapter.setAlwaysOnTop) return;
    const next = !alwaysOnTop;
    try {
      const ok = await adapter.setAlwaysOnTop(next);
      if (ok) {
        setAlwaysOnTop(next);
      }
    } catch {
      // Ignore native window pin errors
    }
  };

  const handleSelectUnitById = (unitId: string) => {
    selectEntity({ kind: 'unit', id: unitId });
  };

  const handleJumpRetrievalForUnit = (unitId: string) => {
    selectEntity({ kind: 'unit', id: unitId });
    setActivePanelTab('retrieval');
  };

  const handleHighlightSynergy = (unitIds: string[]) => {
    const first = unitIds[0];
    if (first) {
      selectEntity({ kind: 'unit', id: first });
    }
  };

  const selectedUnitId = selectedEntity?.kind === 'unit' ? selectedEntity.id : null;

  const topPlayableTitle = recommendResult.playable[0]?.card.title;
  const mobileSummaryText = topPlayableTitle
    ? `推荐: ${topPlayableTitle}`
    : `L${shopLevelL} 存活 ${banResult.aliveVisibleShopUnits}/${banResult.totalVisibleShopUnits} · 点击展开面板`;

  return (
    <div className="rhodes-grid-bg flex h-full w-full flex-col overflow-hidden text-slate-100">
      <BanTopBar
        bundle={bundle}
        selectedModeId={selectedModeId}
        dynamicBannedBondIds={dynamicBannedBondIds}
        lockedWantBondIds={lockedWantBondIds}
        shopLevelL={shopLevelL}
        banResult={banResult}
        forwardRadar={forwardRadar}
        drawerOpen={drawerOpen}
        aiConfig={aiConfig}
        bundleSource={bundleSource}
        platformKind={platformKind}
        alwaysOnTop={alwaysOnTop}
        onSelectMode={setMode}
        onToggleBanBond={toggleBanBond}
        onToggleWantBond={toggleWantBond}
        onClearBans={clearBans}
        onChangeShopLevelL={setShopLevelL}
        onToggleDrawer={() => setDrawerOpen(!drawerOpen)}
        onOpenAiSettings={() => setAiModalOpen(true)}
        onOpenDataUpdate={() => setDataModalOpen(true)}
        onToggleAlwaysOnTop={() => void handleToggleAlwaysOnTop()}
      />

      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Primary Pure-Canvas G6 v5 Graph & Mindmap Viewport */}
        <div className="relative h-full min-w-0 flex-1 pb-[86px] md:pb-0">
          <StrongholdCanvas
            bundle={bundle}
            banResult={banResult}
            forwardRadar={forwardRadar}
            recommendResult={recommendResult}
            graphMode={graphMode}
            networkLayout={networkLayout}
            hideBannedNodes={hideBannedNodes}
            edgeToggles={edgeToggles}
            selectedEntity={selectedEntity}
            lockedWantBondIds={lockedWantBondIds}
            mindmapFocusId={mindmapFocusId}
            highlightedRetrievalPath={highlightedRetrievalPath}
            shopLevelL={shopLevelL}
            onSelectEntity={selectEntity}
            onToggleBanBond={toggleBanBond}
            onToggleWantBond={toggleWantBond}
            onOpenMindmapFor={openMindmapFor}
            onImportStackingPreset={importStackingPreset}
            onImportDpsPreset={importDpsPreset}
            className="h-full w-full"
          />
        </div>

        {/* Responsive PC Right Drawer / Mobile 3-Detent BottomSheet */}
        <ResponsivePanelShell
          activeTab={activePanelTab}
          drawerOpen={drawerOpen}
          mobileSheetDetent={mobileSheetDetent}
          guaranteedCount={forwardRadar.guaranteed.length}
          playableArchetypeCount={recommendResult.playable.length}
          mobileSummaryText={mobileSummaryText}
          onSelectTab={setActivePanelTab}
          onSetDrawerOpen={setDrawerOpen}
          onSetMobileSheetDetent={setMobileSheetDetent}
        >
          {activePanelTab === 'overview' && (
            <BondOverviewPanel
              bundle={bundle}
              bundleSource={bundleSource}
              banResult={banResult}
              selectedEntity={selectedEntity}
              lockedWantBondIds={lockedWantBondIds}
              onSelectEntity={selectEntity}
              onOpenMindmapFor={openMindmapFor}
              onImportStackingPreset={importStackingPreset}
              onImportDpsPreset={importDpsPreset}
              onJumpRetrievalForUnit={handleJumpRetrievalForUnit}
              onToggleBanBond={toggleBanBond}
              onToggleWantBond={toggleWantBond}
              onImportCustomBundle={importCustomBundle}
              onResetBundleToEmbedded={resetBundleToEmbedded}
              onOpenDataUpdate={() => setDataModalOpen(true)}
            />
          )}

          {activePanelTab === 'recommend' && (
            <RecommendPanel
              bundle={bundle}
              banResult={banResult}
              recommendResult={recommendResult}
              includeTheorycrafted={includeTheorycrafted}
              aiConfig={aiConfig}
              onToggleIncludeTheorycrafted={setIncludeTheorycrafted}
              onOpenMindmap={openMindmapFor}
              onImportStacking={importStackingPreset}
              onImportDps={importDpsPreset}
              onOpenAiSettings={() => setAiModalOpen(true)}
            />
          )}

          {activePanelTab === 'stacking' && (
            <StackingCalculatorPanel
              bundle={bundle}
              banResult={banResult}
              initialCharIds={stackingPresetUnitIds}
              onSelectUnit={handleSelectUnitById}
              onHighlightSynergy={handleHighlightSynergy}
              onSendBondStacksToDps={setSharedBondStacks}
            />
          )}

          {activePanelTab === 'dps' && (
            <DpsCalculatorPanel
              bundle={bundle}
              banResult={banResult}
              initialCharId={dpsPresetCharId}
              externalBondStacks={sharedBondStacks}
              onSelectUnit={handleSelectUnitById}
            />
          )}

          {activePanelTab === 'retrieval' && (
            <RetrievalPanel
              bundle={bundle}
              banResult={banResult}
              forwardRadar={forwardRadar}
              shopLevelL={shopLevelL}
              selectedUnitId={selectedUnitId}
              onChangeShopLevelL={setShopLevelL}
              onHighlightPath={setHighlightedRetrievalPath}
              onSelectUnit={handleSelectUnitById}
            />
          )}
        </ResponsivePanelShell>
      </main>

      <AiSettingsModal
        open={aiModalOpen}
        aiConfig={aiConfig}
        onSave={setAiConfig}
        onClose={() => setAiModalOpen(false)}
      />

      <DataUpdateModal
        open={dataModalOpen}
        bundle={bundle}
        bundleSource={bundleSource}
        platformKind={platformKind}
        onApplyHotUpdatedBundle={applyHotUpdatedBundle}
        onImportCustomBundle={importCustomBundle}
        onResetBundleToEmbedded={resetBundleToEmbedded}
        onClose={() => setDataModalOpen(false)}
      />
    </div>
  );
}

export default App;
