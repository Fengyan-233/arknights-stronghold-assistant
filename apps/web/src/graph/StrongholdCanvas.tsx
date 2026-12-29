import { useCallback, useEffect, useMemo, useRef } from 'react';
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
  buildMindmapGraphData,
  type MindmapNodeMeta,
} from './mindmapBuilder';
import {
  buildNetworkGraphData,
  parseGraphNodeId,
  toGraphNodeId,
} from './networkBuilder';
import {
  CANVAS_BG,
  MINDMAP_EDGE_STATES,
  MINDMAP_NODE_STATES,
  NETWORK_EDGE_STATES,
  NETWORK_NODE_STATES,
} from './theme';

function getNetworkLayoutOptions(
  layoutType: NetworkLayoutType,
  focusNodeId?: string | null,
): LayoutOptions {
  if (layoutType === 'radial') {
    return {
      type: 'radial',
      unitRadius: 150,
      linkDistance: 135,
      preventOverlap: true,
      strictRadial: false,
      nodeSize: 44,
      maxIteration: 300,
      focusNode: focusNodeId ?? undefined,
    };
  }
  if (layoutType === 'dagre') {
    return {
      type: 'antv-dagre',
      rankdir: 'TB',
      ranker: 'tight-tree',
      nodesep: 24,
      ranksep: 76,
    };
  }
  // Default: fast deterministic d3-force without slow tick stutter
  return {
    type: 'd3-force',
    preventOverlap: true,
    collide: {
      radius: (d: { data?: Record<string, unknown> }) =>
        d.data?.kind === 'bond' ? 38 : d.data?.kind === 'equip' ? 24 : 23,
      strength: 0.9,
      iterations: 2,
    },
    manyBody: {
      strength: (d: { data?: Record<string, unknown> }) =>
        d.data?.kind === 'bond' ? -360 : -140,
    },
    link: {
      distance: (e: { data?: Record<string, unknown> }) => {
        const k = e.data?.kind;
        if (k === 'transfer') return 95;
        if (k === 'synergy') return 145;
        if (k === 'retrieval') return 160;
        return e.data?.isFirstBond ? 92 : 122;
      },
      strength: (e: { data?: Record<string, unknown> }) =>
        e.data?.kind === 'membership' ? 0.55 : 0.18,
    },
    alphaDecay: 0.055,
    animation: false,
  };
}

function getMindmapLayoutOptions(): LayoutOptions {
  return {
    type: 'compact-box',
    direction: 'LR',
    getWidth: (d: { data?: Record<string, unknown> }) =>
      typeof d.data?.boxWidth === 'number' ? d.data.boxWidth : 244,
    getHeight: (d: { data?: Record<string, unknown> }) =>
      typeof d.data?.boxHeight === 'number' ? d.data.boxHeight : 44,
    getVGap: () => 12,
    getHGap: () => 56,
  };
}

/**
 * Preserves existing rendered coordinates of nodes during incremental network updates
 * (e.g. Ban pruning without hiding or expanding on-demand equip diamond nodes around focus)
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

    // Place newly expanded on-demand equip nodes cleanly around the focused node
    if (id.startsWith('equip:') && focusPos) {
      const angle = (newEquipIdx * Math.PI * 2) / 6 - Math.PI / 4;
      const radius = 84 + (newEquipIdx % 2) * 18;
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
 * AntV G6 v5 Pure-Canvas Graph & Mindmap Workbench (`StrongholdCanvas`).
 * Strict red line: Canvas renderer ONLY — ZERO HTML/React nodes inside G6.
 */
export function StrongholdCanvas(props: StrongholdCanvasProps) {
  const {
    bundle,
    banResult,
    forwardRadar,
    recommendResult,
    graphMode,
    networkLayout,
    hideBannedNodes,
    edgeToggles,
    selectedEntity,
    lockedWantBondIds,
    mindmapFocusId,
    highlightedRetrievalPath,
    shopLevelL,
    onSelectEntity,
    onToggleWantBond,
    onOpenMindmapFor,
    onImportStackingPreset,
    onImportDpsPreset,
    className,
  } = props;

  // Store UI control setters used by the floating GraphToolbar HUD
  const setGraphMode = useStrongholdStore((s) => s.setGraphMode);
  const setNetworkLayout = useStrongholdStore((s) => s.setNetworkLayout);
  const setHideBannedNodes = useStrongholdStore((s) => s.setHideBannedNodes);
  const toggleEdgeLayer = useStrongholdStore((s) => s.toggleEdgeLayer);
  const setHighlightedRetrievalPath = useStrongholdStore((s) => s.setHighlightedRetrievalPath);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const graphRef = useRef<Graph | null>(null);
  const lastLayoutSigRef = useRef<string>('');
  const renderSeqRef = useRef<number>(0);

  // Latest callbacks in ref so G6 event listeners never re-bind or close over stale props
  const handlersRef = useRef({
    graphMode,
    selectedEntity,
    onSelectEntity,
    onToggleWantBond,
    onOpenMindmapFor,
    onImportStackingPreset,
    onImportDpsPreset,
  });
  handlersRef.current = {
    graphMode,
    selectedEntity,
    onSelectEntity,
    onToggleWantBond,
    onOpenMindmapFor,
    onImportStackingPreset,
    onImportDpsPreset,
  };

  // Build Modal 1 (Network) or Modal 2 (Mindmap) pure-Canvas G6 v5 graph data
  const networkBuild = useMemo(() => {
    if (graphMode !== 'network') return null;
    return buildNetworkGraphData({
      bundle,
      banResult,
      forwardRadar,
      hideBannedNodes,
      edgeToggles,
      selectedEntity,
      lockedWantBondIds,
      highlightedRetrievalPath,
    });
  }, [
    graphMode,
    bundle,
    banResult,
    forwardRadar,
    hideBannedNodes,
    edgeToggles,
    selectedEntity,
    lockedWantBondIds,
    highlightedRetrievalPath,
  ]);

  const mindmapBuild = useMemo(() => {
    if (graphMode !== 'mindmap') return null;
    return buildMindmapGraphData({
      bundle,
      banResult,
      forwardRadar,
      recommendResult,
      mindmapFocusId,
      selectedEntity,
      lockedWantBondIds,
      shopLevelL,
    });
  }, [
    graphMode,
    bundle,
    banResult,
    forwardRadar,
    recommendResult,
    mindmapFocusId,
    selectedEntity,
    lockedWantBondIds,
    shopLevelL,
  ]);

  const coreBonds = useMemo(
    () => bundle.bonds.filter((b) => b.category === 'core'),
    [bundle.bonds],
  );

  // Initialize single AntV G6 v5 pure Canvas instance on mount + ResizeObserver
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
      padding: [48, 32, 48, 32],
      zoomRange: [0.18, 3.2],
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

      if (h.graphMode === 'mindmap') {
        try {
          const datum = graph.getNodeData(nodeId);
          const meta = datum?.data as unknown as MindmapNodeMeta | undefined;
          const action = meta?.action;
          if (!action || action.type === 'none') return;

          if (action.type === 'import_stacking') {
            h.onImportStackingPreset?.(action.unitIds);
          } else if (action.type === 'import_dps') {
            h.onImportDpsPreset?.(action.charId);
          } else if (action.type === 'pivot_mindmap') {
            h.onOpenMindmapFor(action.focusId);
          } else if (action.type === 'select_entity') {
            h.onSelectEntity(action.entity);
          }
        } catch {
          // Node may have been replaced mid-click
        }
        return;
      }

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
      if (h.graphMode !== 'network') return;
      const nodeId = evt.target?.id ? String(evt.target.id) : '';
      const entity = parseGraphNodeId(nodeId);
      if (entity?.kind === 'bond') {
        evt.preventDefault?.();
        h.onToggleWantBond(entity.id);
      }
    });

    graph.on(CanvasEvent.CLICK, () => {
      const h = handlersRef.current;
      if (h.graphMode === 'network' && h.selectedEntity) {
        h.onSelectEntity(null);
      }
    });

    graphRef.current = graph;
    lastLayoutSigRef.current = '';

    let rafId = 0;
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || !graphRef.current || graphRef.current.destroyed) return;
      const nextW = Math.floor(entry.contentRect.width);
      const nextH = Math.floor(entry.contentRect.height);
      if (nextW < 50 || nextH < 50) return;

      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const g = graphRef.current;
        if (g && g.rendered && !g.destroyed) {
          g.resize(nextW, nextH);
        }
      });
    });
    resizeObserver.observe(container);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderSeqRef.current += 1;
      safeDestroyGraph(graph);
      graphRef.current = null;
      lastLayoutSigRef.current = '';
    };
  }, []);

  // Synchronize graph data, layout, and <50ms incremental state updates
  useEffect(() => {
    const graph = graphRef.current;
    if (!graph || graph.destroyed) return;

    let cancelled = false;
    const seq = ++renderSeqRef.current;

    const run = async () => {
      if (cancelled || graph.destroyed || seq !== renderSeqRef.current) return;
      try {
        if (graphMode === 'mindmap' && mindmapBuild) {
          const layoutSig = `mindmap:${mindmapBuild.target.kind}:${mindmapBuild.target.id}:${bundle.manifest.bundleVersion}:${banResult.effectiveBannedBondIds.join(',')}:${shopLevelL}`;
          if (layoutSig === lastLayoutSigRef.current && graph.rendered) {
            return;
          }

          safeStopLayout(graph);
          graph.setNode({ state: MINDMAP_NODE_STATES });
          graph.setEdge({ state: MINDMAP_EDGE_STATES });
          graph.setBehaviors(['drag-canvas', 'zoom-canvas']);
          graph.setLayout(getMindmapLayoutOptions());
          graph.setData(mindmapBuild.data);

          await graph.render();
          if (cancelled || seq !== renderSeqRef.current || graph.destroyed) return;

          lastLayoutSigRef.current = layoutSig;
          await graph.fitView({ when: 'always', direction: 'both' }, false);
          return;
        }

        if (graphMode === 'network' && networkBuild) {
          // Structural signature that requires full layout recomputation
          const layoutSig = `network:${networkLayout}:hide=${hideBannedNodes ? 1 : 0}:bannedCount=${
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
            graph.setLayout(getNetworkLayoutOptions(networkLayout, focusNodeId));
            graph.setData(networkBuild.data);

            await graph.render();
            if (cancelled || seq !== renderSeqRef.current || graph.destroyed) return;

            lastLayoutSigRef.current = layoutSig;
            await graph.setElementState(networkBuild.statesById, false);
            if (cancelled || seq !== renderSeqRef.current || graph.destroyed) return;
            await graph.fitView({ when: 'always', direction: 'both' }, false);
          } else {
            // Fast-path (<50ms): preserve node coordinates & draw without re-running force layout!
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
        }
      } catch (err) {
        // Ignore expected cancellation/teardown errors when StrictMode unmounts mid-render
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
    hideBannedNodes,
    bundle,
    banResult,
    shopLevelL,
    selectedEntity,
    networkBuild,
    mindmapBuild,
  ]);

  // Viewport toolbar controls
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
    setHighlightedRetrievalPath(null);
    const g = graphRef.current;
    if (g && g.rendered && !g.destroyed) {
      void g.fitView({ when: 'always', direction: 'both' }, { duration: 180 });
    }
  }, [onSelectEntity, setHighlightedRetrievalPath]);

  const handleToggleHideBanned = useCallback(() => {
    setHideBannedNodes(!hideBannedNodes);
  }, [hideBannedNodes, setHideBannedNodes]);

  const handleSelectMindmapBond = useCallback(
    (bondId: string) => {
      onOpenMindmapFor(bondId);
    },
    [onOpenMindmapFor],
  );

  const aliveNodeCount =
    graphMode === 'network'
      ? networkBuild?.stats.totalNodes ?? 0
      : mindmapBuild?.nodeCount ?? 0;

  return (
    <div
      className={`relative h-full w-full overflow-hidden bg-[#0b0f17] select-none ${className ?? ''}`}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Pure Canvas Mount Point for AntV G6 v5 */}
      <div
        ref={containerRef}
        data-testid="stronghold-g6-canvas"
        className="h-full w-full"
      />

      {/* Active Retrieval Path Banner Pill */}
      {graphMode === 'network' && highlightedRetrievalPath && (
        <div className="pointer-events-auto absolute top-14 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border border-amber-400/60 bg-amber-950/90 px-3 py-1 text-xs font-medium text-amber-200 shadow-lg backdrop-blur-md">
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
        edgeToggles={edgeToggles}
        coreBonds={coreBonds}
        bannedBondIds={banResult.effectiveBannedBondIds}
        mindmapTargetId={mindmapBuild?.target.id ?? mindmapFocusId}
        mindmapTitle={mindmapBuild?.target.title}
        aliveNodeCount={aliveNodeCount}
        guaranteedRetrievalCount={forwardRadar.guaranteed.length}
        hasActiveFocus={Boolean(selectedEntity || highlightedRetrievalPath)}
        onChangeGraphMode={setGraphMode}
        onChangeNetworkLayout={setNetworkLayout}
        onToggleHideBanned={handleToggleHideBanned}
        onToggleEdgeLayer={toggleEdgeLayer}
        onSelectMindmapBond={handleSelectMindmapBond}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onFitView={handleFitView}
        onResetFocus={handleResetFocus}
      />
    </div>
  );
}
