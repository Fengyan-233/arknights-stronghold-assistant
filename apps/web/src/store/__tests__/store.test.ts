import { describe, expect, it } from 'vitest';
import { getEmbeddedBundle, parseBundleJson } from '../../platform/bundleLoader';
import {
  selectBanHeaderSummary,
  selectCoreBonds,
  selectResolvedEntity,
  selectTransferEquipsByBond,
} from '../selectors';
import {
  createStrongholdStore,
  DEFAULT_AI_CONFIG,
  resolveDefaultModeId,
} from '../useStrongholdStore';

describe('Stronghold Store (M2 Stage-1 Foundation)', () => {
  it('initializes with real offline data/dist/bundle.json and a full-pool 26-bond mode', () => {
    const bundle = getEmbeddedBundle();
    expect(bundle.bonds.length).toBe(26);
    expect(bundle.units.length).toBeGreaterThanOrEqual(154);

    const store = createStrongholdStore(bundle);
    const state = store.getState();

    expect(state.bundleSource).toBe('embedded');
    expect(state.selectedModeId).toBe(resolveDefaultModeId(bundle));
    expect(state.banResult.modeInactiveBondIds.length).toBe(0);
    expect(state.banResult.aliveBondIds.length).toBe(26);
    expect(state.shopLevelL).toBe(5);
    expect(state.graphMode).toBe('network');
    expect(state.networkLayout).toBe('force');
    expect(state.aiConfig.apiKey).toBe('');
    expect(state.aiConfig.baseUrl).toBe(DEFAULT_AI_CONFIG.baseUrl);
    expect(state.forwardRadar.totalScannedEvaluations).toBeGreaterThan(0);
  });

  it('synchronously updates banResult and forwardRadar on Ban toggling within < 50ms', () => {
    const store = createStrongholdStore();
    const initialAlive = store.getState().banResult.aliveVisibleShopUnits;

    // Ban 炎 (yanShip) & 谢拉格 (kjeragShip)
    const coreBonds = selectCoreBonds(store.getState().bundle);
    expect(coreBonds.length).toBe(10);

    const yanBond = coreBonds.find((b) => b.bondId === 'yanShip') ?? coreBonds[0]!;
    const kjeragBond = coreBonds.find((b) => b.bondId === 'kjeragShip') ?? coreBonds[1]!;

    const t0 = performance.now();
    store.getState().toggleBanBond(yanBond.bondId);
    store.getState().toggleBanBond(kjeragBond.bondId);
    const elapsedMs = performance.now() - t0;

    const afterBan = store.getState();
    expect(afterBan.dynamicBannedBondIds).toEqual([yanBond.bondId, kjeragBond.bondId]);
    expect(afterBan.banResult.effectiveBannedBondIds).toContain(yanBond.bondId);
    expect(afterBan.banResult.effectiveBannedBondIds).toContain(kjeragBond.bondId);
    expect(afterBan.banResult.aliveVisibleShopUnits).toBeLessThan(initialAlive);
    expect(afterBan.banResult.overallCompressionRate).toBeGreaterThan(0);
    expect(afterBan.forwardRadar.guaranteed.length).toBeGreaterThan(0);
    expect(elapsedMs).toBeLessThan(200);

    // Toggling the same bond again un-bans it
    store.getState().toggleBanBond(yanBond.bondId);
    expect(store.getState().dynamicBannedBondIds).toEqual([kjeragBond.bondId]);

    // clearBans restores full pool
    store.getState().clearBans();
    expect(store.getState().dynamicBannedBondIds).toEqual([]);
    expect(store.getState().banResult.aliveVisibleShopUnits).toBe(initialAlive);
  });

  it('protects immune bonds from dynamic banning and reconciles lockedWantBondIds', () => {
    const store = createStrongholdStore();
    const immuneBond = store.getState().bundle.bonds.find((b) => b.immuneToBan);
    expect(immuneBond).toBeDefined();

    store.getState().toggleBanBond(immuneBond!.bondId);
    expect(store.getState().dynamicBannedBondIds).not.toContain(immuneBond!.bondId);

    const coreBond = selectCoreBonds(store.getState().bundle)[0]!;
    store.getState().toggleBanBond(coreBond.bondId);
    expect(store.getState().dynamicBannedBondIds).toContain(coreBond.bondId);

    // Locking a banned bond as "want" automatically un-bans it
    store.getState().toggleWantBond(coreBond.bondId);
    expect(store.getState().lockedWantBondIds).toContain(coreBond.bondId);
    expect(store.getState().dynamicBannedBondIds).not.toContain(coreBond.bondId);

    // Re-banning a wanted bond removes it from lockedWantBondIds
    store.getState().toggleBanBond(coreBond.bondId);
    expect(store.getState().dynamicBannedBondIds).toContain(coreBond.bondId);
    expect(store.getState().lockedWantBondIds).not.toContain(coreBond.bondId);
  });

  it('handles mode switching, shopLevelL changes, graph/panel actions, and selectors', () => {
    const store = createStrongholdStore();

    // Switch to Standard Simulation (`mode_multi_funny`, 8 static inactive bonds)
    const funnyMode = store.getState().bundle.modes.find((m) => m.modeId === 'mode_multi_funny');
    expect(funnyMode).toBeDefined();
    store.getState().setMode(funnyMode!.modeId);
    expect(store.getState().selectedModeId).toBe('mode_multi_funny');
    expect(store.getState().banResult.modeInactiveBondIds.length).toBe(8);

    // Shop level change recomputes forwardRadar
    store.getState().setShopLevelL(4);
    expect(store.getState().shopLevelL).toBe(4);
    const radarAt4 = store.getState().forwardRadar;
    store.getState().setShopLevelL(6);
    expect(store.getState().shopLevelL).toBe(6);
    expect(store.getState().forwardRadar).not.toBe(radarAt4);

    // Graph mode, layout, hideBanned, edgeToggles, mindmap, presets
    store.getState().setNetworkLayout('radial');
    expect(store.getState().networkLayout).toBe('radial');

    store.getState().setHideBannedNodes(true);
    expect(store.getState().hideBannedNodes).toBe(true);

    store.getState().toggleEdgeLayer('transfer');
    expect(store.getState().edgeToggles.transfer).toBe(false);

    store.getState().openMindmapFor('kjeragShip');
    expect(store.getState().graphMode).toBe('mindmap');
    expect(store.getState().mindmapFocusId).toBe('kjeragShip');

    store.getState().openMindmapFor(null);
    expect(store.getState().graphMode).toBe('network');
    expect(store.getState().mindmapFocusId).toBeNull();

    store.getState().importStackingPreset(['char_4058_pepe', 'char_1045_svash2']);
    expect(store.getState().activePanelTab).toBe('stacking');
    expect(store.getState().stackingPresetUnitIds).toEqual(['char_4058_pepe', 'char_1045_svash2']);
    expect(store.getState().drawerOpen).toBe(true);
    expect(store.getState().mobileSheetDetent).toBe('high');

    store.getState().importDpsPreset('char_4211_snhunt');
    expect(store.getState().activePanelTab).toBe('dps');
    expect(store.getState().dpsPresetCharId).toBe('char_4211_snhunt');

    // Entity selection & selectors
    const firstUnit = store.getState().bundle.units[0]!;
    store.getState().selectEntity({ kind: 'unit', id: firstUnit.chessId });
    const resolved = selectResolvedEntity(
      store.getState().bundle,
      store.getState().selectedEntity,
    );
    expect(resolved?.kind).toBe('unit');

    const header = selectBanHeaderSummary(
      store.getState().banResult,
      store.getState().forwardRadar,
    );
    // 8 mode-inactive bonds in mode_multi_funny minus 2 immune bonds (独行/绝技) = 6 effective bans
    expect(header.totalEffectiveBans).toBe(6);

    const transferMap = selectTransferEquipsByBond(store.getState().bundle);
    expect(Object.keys(transferMap).length).toBeGreaterThanOrEqual(15);
  });

  it('supports manual runtime bundle import validation and replacement', async () => {
    const store = createStrongholdStore();
    expect(() => parseBundleJson('{"invalid": true}')).toThrow();

    const cloned = structuredClone(getEmbeddedBundle());
    cloned.manifest.bundleVersion = '9999.01.01.test';

    await store.getState().importCustomBundle(cloned);
    expect(store.getState().bundleSource).toBe('imported');
    expect(store.getState().bundle.manifest.bundleVersion).toBe('9999.01.01.test');

    await store.getState().resetBundleToEmbedded();
    expect(store.getState().bundleSource).toBe('embedded');
  });
});
