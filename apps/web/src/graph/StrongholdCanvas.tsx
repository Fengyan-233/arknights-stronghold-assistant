import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CanvasEvent,
  Graph,
  NodeEvent,
  type GraphData,
  type IElementEvent,
  type LayoutOptions,
} from '@antv/g6';
import { X } from 'lucide-react';
import type { NetworkLayoutType, StrongholdCanvasProps } from '../panels/contracts';
import { useStrongholdStore } from '../store/useStrongholdStore';
import { GraphToolbar } from './GraphToolbar';
import {
  buildNetworkGraphData,
  parseGraphNodeId,
  toGraphNodeId,
} from './networkBuilder';
import {
  buildNetworkSpriteMap,
  CANVAS_BG,
  NETWORK_EDGE_STATES,
  NETWORK_NODE_STATES,
} from './theme';

const MIN_ZOOM = 0.18;
const MAX_ZOOM = 3.2;

function getNetworkLayoutOptions(
  layoutType: NetworkLayoutType,
  focusNodeId?: string | null,
  showCoreHubs = false,
): LayoutOptions {
  if (layoutType === 'radial') {
    return {
      type: 'radial',
      unitRadius: 155,
      linkDistance: 140,
      preventOverlap: true,
      strictRadial: false,
      nodeSize: 48,
      maxIteration: 300,
      focusNode: focusNodeId ?? undefined,
    };
  }
  if (layoutType === 'dagre') {
    return {
      type: 'antv-dagre',
      rankdir: 'TB',
      ranker: 'tight-tree',
      nodesep: 28,
      ranksep: 82,
    };
  }
  // Partitioned deterministic d3-force: gentle anchor forces keep sub_bench (top),
  // sub_combat (middle ring), special (bottom), and core-only pocket cleanly separated
  return {
    type: 'd3-force',
    preventOverlap: true,
    collide: {
      radius: (d: { data?: Record<string, unknown> }) =>
        d.data?.kind === 'bond' ? 42 : d.data?.kind === 'equip' ? 26 : 26,
      strength: 0.92,
      iterations: 3,
    },
    manyBody: {
      strength: (d: { data?: Record<string, unknown> }) =>
        d.data?.kind === 'bond' ? (showCoreHubs ? -340 : -420) : -125,
    },
    x: {
      x: (d: { data?: Record<string, unknown> }) =>
        typeof d.data?.anchorX === 'number' ? d.data.anchorX : 0,
      strength: (d: { data?: Record<string, unknown> }) =>
        d.data?.kind === 'bond' ? 0.55 : 0.18,
    },
    y: {
      y: (d: { data?: Record<string, unknown> }) =>
        typeof d.data?.anchorY === 'number' ? d.data.anchorY : 0,
      strength: (d: { data?: Record<string, unknown> }) =>
        d.data?.kind === 'bond' ? 0.55 : 0.18,
    },
    link: {
      distance: (e: { data?: Record<string, unknown> }) => {
        const k = e.data?.kind;
        if (k === 'transfer') return 95;
        if (k === 'synergy') return 145;
        if (k === 'retrieval') return 160;
        return e.data?.isFirstBond ? 86 : 112;
      },
      strength: (e: { data?: Record<string, unknown> }) =>
        e.data?.kind === 'membership' ? 0.52 : 0.16,
    },
    alphaDecay: 0.06,
    animation: false,
  };
}

/**
 * Preserves existing rendered coordinates of nodes during incremental network updates
 * (Ban pruning, sprite hydration, core filter highlight, on-demand equip expansion)
 * so the canvas stays 100% stable and completes updates in <50ms without re-layout jitter.
 */
function preserveExistingPositions(
  graph: Graph,
  nextData: GraphData,
  focusNodeId: string | null,
): { patched: GraphData; allExistingHadPositions: boolean } {
  const nodes = nextData.nodes ?? [];
  let focusPos: [number, number] | null = null;

  if (focusNodeId && graph.hasNode(focusNodeId)) {
    const p = graph.getElementPosition(focusNodeId);
    if (Number.isFinite(p[0]) && Number.isFinite(p[1])) {
      focusPos = [p[0], p[1]];
    }
  }

  let existingCount = 0;
  let newEquipIdx = 0;
  let missingNonEquip = false;

  const patchedNodes = nodes.map((node) => {
    const id = String(node.id);
    if (graph.hasNode(id)) {
      const pos = graph.getElementPosition(id);
      if (Number.isFinite(pos[0]) && Number.isFinite(pos[1])) {
        existingCount += 1;
        return {
          ...node,
          style: {
            ...node.style,
            x: pos[0],
            y: pos[1],
          },
        };
      }
    }

    if (id.startsWith('equip:') && focusPos) {
      const angle = (newEquipIdx * Math.PI * 2) / 6 - Math.PI / 4;
      const radius = 88 + (newEquipIdx % 2) * 18;
      newEquipIdx += 1;
      return {
        ...node,
        style: {
          ...node.style,
          x: focusPos[0] + Math.cos(angle) * radius,
          y: focusPos[1] + Math.sin(angle) * radius,
        },
      };
    }

    missingNonEquip = true;
    return node;
  });

  return {
    patched: {
      ...nextData,
      nodes: patchedNodes,
    },
    allExistingHadPositions: existingCount > 0 && !missingNonEquip,
  };
}

function safeStopLayout(graph: Graph | null): void {
  if (!graph || graph.destroyed || !graph.rendered) return;
  try {
    graph.stopLayout();
  } catch {
    // G6 v5 context.layout may not be initialized yet prior to first render
  }
}

function safeDestroyGraph(graph: Graph | null): void {
  if (!graph || graph.destroyed) return;
  safeStopLayout(graph);
  try {
    graph.destroy();
  } catch {
    // Ignore teardown errors when React 19 StrictMode unmounts an unrendered graph
  }
}

/**
 * AntV G6 v5 Pure-Canvas Tactical Network Workbench (`StrongholdCanvas`).
 * Strict red lines:
 * - Pure Canvas renderer ONLY — ZERO HTML/React DOM nodes inside G6.
 * - Real PRTS WebP avatars + top-left core faction badges composited offscreen via Canvas.
 * - Default Sub-Bond Partitioned Skeleton (`showCoreHubs = false`) with Core Faction highlight filter.
 * - Native 2-finger mobile pinch-to-zoom preserving 1-finger pan & tap.
 */
export function StrongholdCanvas(props: StrongholdCanvasProps) {
  const {
    bundle,
    banResult,
    forwardRadar,
    graphMode,
    networkLayout,
    hideBannedNodes,
    edgeToggles,
    selectedEntity,
    lockedWantBondIds,
    highlightedRetrievalPath,
    onSelectEntity,
    onToggleWantBond,
    showCoreHubs: showCoreHubsProp,
    coreFilterBondId: coreFilterBondIdProp,
    onToggleShowCoreHubs: onToggleShowCoreHubsProp,
    onChangeCoreFilterBondId: onChangeCoreFilterBondIdProp,
    onChangeGraphMode: onChangeGraphModeProp,
    className,
  } = props;

  // Store UI control setters & state fallbacks
  const storeSetGraphMode = useStrongholdStore((s) => s.setGraphMode);
  const setNetworkLayout = useStrongholdStore((s) => s.setNetworkLayout);
  const setHideBannedNodes = useStrongholdStore((s) => s.setHideBannedNodes);
  const storeShowCoreHubs = useStrongholdStore((s) => s.showCoreHubs);
  const storeSetShowCoreHubs = useStrongholdStore((s) => s.setShowCoreHubs);
  const storeCoreFilterBondId = useStrongholdStore((s) => s.coreFilterBondId);
  const storeSetCoreFilterBondId = useStrongholdStore((s) => s.setCoreFilterBondId);
  const toggleEdgeLayer = useStrongholdStore((s) => s.toggleEdgeLayer);
  const setHighlightedRetrievalPath = useStrongholdStore((s) => s.setHighlightedRetrievalPath);

  const showCoreHubs = showCoreHubsProp ?? storeShowCoreHubs;
  const coreFilterBondId =
    coreFilterBondIdProp !== undefined ? coreFilterBondIdProp : storeCoreFilterBondId;

  const handleChangeGraphMode = onChangeGraphModeProp ?? storeSetGraphMode;
  const handleToggleShowCoreHubs = useCallback(() => {
    if (onToggleShowCoreHubsProp) {
      onToggleShowCoreHubsProp();
    } else {
      storeSetShowCoreHubs(!showCoreHubs);
    }
  }, [onToggleShowCoreHubsProp, storeSetShowCoreHubs, showCoreHubs]);

  const handleChangeCoreFilterBondId = useCallback(
    (bondId: string | null) => {
      if (onChangeCoreFilterBondIdProp) {
        onChangeCoreFilterBondIdProp(bondId);
      } else {
        storeSetCoreFilterBondId(bondId);
      }
    },
    [onChangeCoreFilterBondIdProp, storeSetCoreFilterBondId],
  );

  const containerRef = useRef<HTMLDivElement | null>(null);
  const graphRef = useRef<Graph | null>(null);
  const lastLayoutSigRef = useRef<string>('');
  const renderSeqRef = useRef<number>(0);

  // Offscreen composited Canvas sprites (unit portraits + top-left core badges & bond emblems)
  const [spriteMap, setSpriteMap] = useState<Record<string, string>>({});

  const guaranteedAnchorChessIds = useMemo(
    () => new Set(forwardRadar.guaranteed.map((op) => op.anchor.chessId)),
    [forwardRadar.guaranteed],
  );

  useEffect(() => {
    let active = true;
    void buildNetworkSpriteMap({
      bundle,
      banResult,
      lockedWantBondIds,
      guaranteedAnchorChessIds,
    }).then((nextSprites) => {
      if (active && Object.keys(nextSprites).length > 0) {
        setSpriteMap(nextSprites);
      }
    });
    return () => {
      active = false;
    };
  }, [bundle, banResult, lockedWantBondIds, guaranteedAnchorChessIds]);

  const handlersRef = useRef({
    selectedEntity,
    onSelectEntity,
    onToggleWantBond,
  });
  handlersRef.current = {
    selectedEntity,
    onSelectEntity,
    onToggleWantBond,
  };

  // Build pure-Canvas G6 v5 graph data
  const networkBuild = useMemo(
    () =>
      buildNetworkGraphData({
        bundle,
        banResult,
        forwardRadar,
        hideBannedNodes,
        edgeToggles,
        selectedEntity,
        lockedWantBondIds,
        highlightedRetrievalPath,
        showCoreHubs,
        coreFilterBondId,
        spriteMap,
      }),
    [
      bundle,
      banResult,
      forwardRadar,
      hideBannedNodes,
      edgeToggles,
      selectedEntity,
      lockedWantBondIds,
      highlightedRetrievalPath,
      showCoreHubs,
      coreFilterBondId,
      spriteMap,
    ],
  );

  const coreBonds = useMemo(
    () => bundle.bonds.filter((b) => b.category === 'core'),
    [bundle.bonds],
  );

  // Initialize single AntV G6 v5 pure Canvas instance on mount + ResizeObserver + Mobile Pinch-to-Zoom
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = Math.max(container.clientWidth || 800, 300);
    const height = Math.max(container.clientHeight || 560, 260);

    const graph = new Graph({
      container,
      width,
      height,
      background: CANVAS_BG,
      autoFit: 'view',
      padding: [76, 32, 52, 32],
      zoomRange: [MIN_ZOOM, MAX_ZOOM],
      animation: false,
      behaviors: ['drag-canvas', 'zoom-canvas', 'drag-element'],
      node: {
        state: NETWORK_NODE_STATES,
      },
      edge: {
        state: NETWORK_EDGE_STATES,
      },
      data: { nodes: [], edges: [] },
    });

    graph.on(NodeEvent.CLICK, (evt: IElementEvent) => {
      const nodeId = evt.target?.id ? String(evt.target.id) : '';
      if (!nodeId) return;
      const h = handlersRef.current;
      const entity = parseGraphNodeId(nodeId);
      if (!entity) return;
      if (
        h.selectedEntity &&
        h.selectedEntity.kind === entity.kind &&
        h.selectedEntity.id === entity.id
      ) {
        h.onSelectEntity(null);
      } else {
        h.onSelectEntity(entity);
      }
    });

    graph.on(NodeEvent.CONTEXT_MENU, (evt: IElementEvent) => {
      const h = handlersRef.current;
      const nodeId = evt.target?.id ? String(evt.target.id) : '';
      const entity = parseGraphNodeId(nodeId);
      if (entity?.kind === 'bond') {
        evt.preventDefault?.();
        h.onToggleWantBond(entity.id);
      }
    });

    graph.on(CanvasEvent.CLICK, () => {
      const h = handlersRef.current;
      if (h.selectedEntity) {
        h.onSelectEntity(null);
      }
    });

    graphRef.current = graph;
    lastLayoutSigRef.current = '';

    // Native 2-finger mobile pinch-to-zoom handler (preserves 1-finger drag-canvas & tap-node)
    let pinching = false;
    let pinchStartDist = 0;
    let pinchStartZoom = 1;
    let pinchRafId = 0;
    let pendingZoom: { zoom: number; midpoint: [number, number] } | null = null;

    const getTouchMetrics = (touches: TouchList) => {
      const t0 = touches[0]!;
      const t1 = touches[1]!;
      const dx = t1.clientX - t0.clientX;
      const dy = t1.clientY - t0.clientY;
      const dist = Math.hypot(dx, dy);
      const rect = container.getBoundingClientRect();
      const midpoint: [number, number] = [
        (t0.clientX + t1.clientX) / 2 - rect.left,
        (t0.clientY + t1.clientY) / 2 - rect.top,
      ];
      return { dist, midpoint };
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2 && graphRef.current && graphRef.current.rendered && !graphRef.current.destroyed) {
        e.preventDefault();
        const { dist } = getTouchMetrics(e.touches);
        if (dist > 8) {
          pinching = true;
          pinchStartDist = dist;
          pinchStartZoom = graphRef.current.getZoom();
        }
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!pinching || e.touches.length !== 2) return;
      const g = graphRef.current;
      if (!g || !g.rendered || g.destroyed) return;
      e.preventDefault();

      const { dist, midpoint } = getTouchMetrics(e.touches);
      if (pinchStartDist <= 0 || dist <= 0) return;

      const scaleRatio = dist / pinchStartDist;
      const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, pinchStartZoom * scaleRatio));
      pendingZoom = { zoom: nextZoom, midpoint };

      if (!pinchRafId) {
        pinchRafId = requestAnimationFrame(() => {
          pinchRafId = 0;
          const payload = pendingZoom;
          pendingZoom = null;
          const activeGraph = graphRef.current;
          if (payload && activeGraph && activeGraph.rendered && !activeGraph.destroyed) {
            void activeGraph.zoomTo(payload.zoom, false, payload.midpoint);
          }
        });
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinching = false;
        pinchStartDist = 0;
      }
    };

    container.addEventListener('touchstart', onTouchStart, { passive: false });
    container.addEventListener('touchmove', onTouchMove, { passive: false });
    container.addEventListener('touchend', onTouchEnd, { passive: true });
    container.addEventListener('touchcancel', onTouchEnd, { passive: true });

    let resizeRafId = 0;
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || !graphRef.current || graphRef.current.destroyed) return;
      const nextW = Math.floor(entry.contentRect.width);
      const nextH = Math.floor(entry.contentRect.height);
      if (nextW < 50 || nextH < 50) return;

      cancelAnimationFrame(resizeRafId);
      resizeRafId = requestAnimationFrame(() => {
        const g = graphRef.current;
        if (g && g.rendered && !g.destroyed) {
          g.resize(nextW, nextH);
        }
      });
    });
    resizeObserver.observe(container);

    return () => {
      cancelAnimationFrame(resizeRafId);
      cancelAnimationFrame(pinchRafId);
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('touchend', onTouchEnd);
      container.removeEventListener('touchcancel', onTouchEnd);
      resizeObserver.disconnect();
      renderSeqRef.current += 1;
      safeDestroyGraph(graph);
      graphRef.current = null;
      lastLayoutSigRef.current = '';
    };
  }, []);

  // Synchronize graph data, layout, and <50ms incremental state/sprite updates
  useEffect(() => {
    const graph = graphRef.current;
    if (!graph || graph.destroyed || graphMode !== 'network') return;

    let cancelled = false;
    const seq = ++renderSeqRef.current;

    const run = async () => {
      if (cancelled || graph.destroyed || seq !== renderSeqRef.current) return;
      try {
        const layoutSig = `network:${networkLayout}:core=${showCoreHubs ? 1 : 0}:hide=${
          hideBannedNodes ? 1 : 0
        }:banned=${
          hideBannedNodes ? banResult.effectiveBannedBondIds.join(',') : 'all'
        }:bundle=${bundle.manifest.bundleVersion}`;

        const needsFullLayout = layoutSig !== lastLayoutSigRef.current || !graph.rendered;

        const focusNodeId = selectedEntity
          ? selectedEntity.kind === 'unit'
            ? (() => {
                const u = bundle.units.find(
                  (x) => x.chessId === selectedEntity.id || x.charId === selectedEntity.id,
                );
                return u ? `unit:${u.chessId}` : null;
              })()
            : toGraphNodeId(selectedEntity)
          : null;

        if (needsFullLayout) {
          safeStopLayout(graph);
          graph.setNode({ state: NETWORK_NODE_STATES });
          graph.setEdge({ state: NETWORK_EDGE_STATES });
          graph.setBehaviors(['drag-canvas', 'zoom-canvas', 'drag-element']);
          graph.setLayout(getNetworkLayoutOptions(networkLayout, focusNodeId, showCoreHubs));
          graph.setData(networkBuild.data);

          await graph.render();
          if (cancelled || seq !== renderSeqRef.current || graph.destroyed) return;

          lastLayoutSigRef.current = layoutSig;
          await graph.setElementState(networkBuild.statesById, false);
          if (cancelled || seq !== renderSeqRef.current || graph.destroyed) return;
          await graph.fitView({ when: 'always', direction: 'both' }, false);
        } else {
          const { patched, allExistingHadPositions } = preserveExistingPositions(
            graph,
            networkBuild.data,
            focusNodeId,
          );

          if (allExistingHadPositions) {
            graph.setData(patched);
            await graph.draw();
            if (cancelled || seq !== renderSeqRef.current || graph.destroyed) return;
            await graph.setElementState(networkBuild.statesById, false);
          } else {
            safeStopLayout(graph);
            graph.setData(networkBuild.data);
            await graph.render();
            if (cancelled || seq !== renderSeqRef.current || graph.destroyed) return;
            await graph.setElementState(networkBuild.statesById, false);
          }
        }
      } catch (err) {
        if (!cancelled && !graph.destroyed && seq === renderSeqRef.current) {
          console.error('[StrongholdCanvas] G6 render error:', err);
        }
      }
    };

    const rafId = requestAnimationFrame(() => {
      if (!cancelled && !graph.destroyed) {
        void run();
      }
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [
    graphMode,
    networkLayout,
    showCoreHubs,
    hideBannedNodes,
    bundle,
    banResult,
    selectedEntity,
    networkBuild,
  ]);

  const handleZoomIn = useCallback(() => {
    const g = graphRef.current;
    if (g && g.rendered && !g.destroyed) {
      void g.zoomBy(1.22, { duration: 140 });
    }
  }, []);

  const handleZoomOut = useCallback(() => {
    const g = graphRef.current;
    if (g && g.rendered && !g.destroyed) {
      void g.zoomBy(0.82, { duration: 140 });
    }
  }, []);

  const handleFitView = useCallback(() => {
    const g = graphRef.current;
    if (g && g.rendered && !g.destroyed) {
      void g.fitView({ when: 'always', direction: 'both' }, { duration: 180 });
    }
  }, []);

  const handleResetFocus = useCallback(() => {
    onSelectEntity(null);
    handleChangeCoreFilterBondId(null);
    setHighlightedRetrievalPath(null);
    const g = graphRef.current;
    if (g && g.rendered && !g.destroyed) {
      void g.fitView({ when: 'always', direction: 'both' }, { duration: 180 });
    }
  }, [onSelectEntity, handleChangeCoreFilterBondId, setHighlightedRetrievalPath]);

  const handleToggleHideBanned = useCallback(() => {
    setHideBannedNodes(!hideBannedNodes);
  }, [hideBannedNodes, setHideBannedNodes]);

  return (
    <div
      className={`relative h-full w-full overflow-hidden bg-[#0b0f17] select-none ${className ?? ''}`}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Pure Canvas Mount Point for AntV G6 v5 (`touch-none` enables native 2-finger pinch-to-zoom) */}
      <div
        ref={containerRef}
        data-testid="stronghold-g6-canvas"
        style={{ touchAction: 'none' }}
        className="h-full w-full touch-none"
      />

      {/* Active Retrieval Path Banner Pill */}
      {highlightedRetrievalPath && (
        <div className="pointer-events-auto absolute top-24 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border border-amber-400/60 bg-amber-950/90 px-3 py-1 text-xs font-medium text-amber-200 shadow-lg backdrop-blur-md">
          <span>
            检索路径高亮:{' '}
            {highlightedRetrievalPath.steps
              .map((s) => `${s.anchor.name} → ${s.target.name}`)
              .join(' → ')}{' '}
            ({Math.round(highlightedRetrievalPath.combinedProbability * 100)}%)
          </span>
          <button
            type="button"
            onClick={() => setHighlightedRetrievalPath(null)}
            aria-label="清除路径高亮"
            className="rounded-full p-0.5 text-amber-300 hover:bg-amber-800/70"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Floating Tactical Canvas HUD */}
      <GraphToolbar
        graphMode={graphMode}
        networkLayout={networkLayout}
        hideBannedNodes={hideBannedNodes}
        showCoreHubs={showCoreHubs}
        coreFilterBondId={coreFilterBondId}
        edgeToggles={edgeToggles}
        coreBonds={coreBonds}
        bannedBondIds={banResult.effectiveBannedBondIds}
        aliveNodeCount={networkBuild.stats.totalNodes}
        guaranteedRetrievalCount={forwardRadar.guaranteed.length}
        hasActiveFocus={Boolean(
          selectedEntity || highlightedRetrievalPath || coreFilterBondId,
        )}
        onChangeGraphMode={handleChangeGraphMode}
        onChangeNetworkLayout={setNetworkLayout}
        onToggleHideBanned={handleToggleHideBanned}
        onToggleShowCoreHubs={handleToggleShowCoreHubs}
        onChangeCoreFilterBondId={handleChangeCoreFilterBondId}
        onToggleEdgeLayer={toggleEdgeLayer}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onFitView={handleFitView}
        onResetFocus={handleResetFocus}
      />
    </div>
  );
}
