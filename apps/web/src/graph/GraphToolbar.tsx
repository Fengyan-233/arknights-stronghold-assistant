import { useState } from 'react';
import {
  Compass,
  Eye,
  EyeOff,
  GitBranch,
  Info,
  Maximize2,
  Network,
  RotateCcw,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { BondDef } from '@weishu/shared-types';
import type {
  EdgeLayerKey,
  EdgeToggles,
  GraphMode,
  NetworkLayoutType,
} from '../panels/contracts';

export interface GraphToolbarProps {
  graphMode: GraphMode;
  networkLayout: NetworkLayoutType;
  hideBannedNodes: boolean;
  edgeToggles: EdgeToggles;
  coreBonds: BondDef[];
  bannedBondIds: string[];
  mindmapTargetId: string | null;
  mindmapTitle?: string;
  aliveNodeCount: number;
  guaranteedRetrievalCount: number;
  hasActiveFocus: boolean;
  onChangeGraphMode: (mode: GraphMode) => void;
  onChangeNetworkLayout: (layout: NetworkLayoutType) => void;
  onToggleHideBanned: () => void;
  onToggleEdgeLayer: (layer: EdgeLayerKey) => void;
  onSelectMindmapBond: (bondId: string) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitView: () => void;
  onResetFocus: () => void;
}

const LAYOUT_OPTIONS: Array<{ id: NetworkLayoutType; label: string }> = [
  { id: 'force', label: '力导' },
  { id: 'radial', label: '辐射' },
  { id: 'dagre', label: '分层' },
];

const EDGE_LAYER_OPTIONS: Array<{
  key: EdgeLayerKey;
  label: string;
  dotClass: string;
}> = [
  { key: 'membership', label: '归属', dotClass: 'bg-slate-400' },
  { key: 'transfer', label: '转职', dotClass: 'bg-cyan-400' },
  { key: 'retrieval', label: '检索', dotClass: 'bg-yellow-400' },
  { key: 'synergy', label: '协同', dotClass: 'bg-orange-400' },
];

export function GraphToolbar(props: GraphToolbarProps) {
  const {
    graphMode,
    networkLayout,
    hideBannedNodes,
    edgeToggles,
    coreBonds,
    bannedBondIds,
    mindmapTargetId,
    mindmapTitle,
    aliveNodeCount,
    guaranteedRetrievalCount,
    hasActiveFocus,
    onChangeGraphMode,
    onChangeNetworkLayout,
    onToggleHideBanned,
    onToggleEdgeLayer,
    onSelectMindmapBond,
    onZoomIn,
    onZoomOut,
    onFitView,
    onResetFocus,
  } = props;

  const [legendExpanded, setLegendExpanded] = useState(false);
  const bannedSet = new Set(bannedBondIds);

  return (
    <>
      {/* Top-Left Primary HUD: Mode Switcher + Layout / Mindmap Selector */}
      <div className="pointer-events-none absolute top-3 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
          {/* Modal 1 vs Modal 2 Switcher */}
          <div
            role="group"
            aria-label="图谱模式切换"
            className="flex items-center rounded-lg border border-slate-700/80 bg-slate-900/85 p-0.5 shadow-lg backdrop-blur-md"
          >
            <button
              type="button"
              onClick={() => onChangeGraphMode('network')}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                graphMode === 'network'
                  ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Network className="h-3.5 w-3.5" />
              <span>关系网络</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeGraphMode('mindmap')}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                graphMode === 'mindmap'
                  ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <GitBranch className="h-3.5 w-3.5" />
              <span>思维导图</span>
            </button>
          </div>

          {graphMode === 'network' ? (
            <>
              {/* Layout Selector */}
              <div
                role="group"
                aria-label="网络布局"
                className="flex items-center rounded-lg border border-slate-700/80 bg-slate-900/85 p-0.5 shadow-lg backdrop-blur-md"
              >
                {LAYOUT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeNetworkLayout(opt.id)}
                    className={`rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                      networkLayout === opt.id
                        ? 'bg-slate-700/90 text-slate-100'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {/* Hide Banned Toggle */}
              <button
                type="button"
                onClick={onToggleHideBanned}
                title={hideBannedNodes ? '当前已隐藏被Ban节点，点击显示置灰' : '点击彻底隐藏被Ban节点'}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium shadow-lg backdrop-blur-md transition-colors ${
                  hideBannedNodes
                    ? 'border-red-500/60 bg-red-950/75 text-red-200'
                    : 'border-slate-700/80 bg-slate-900/85 text-slate-300 hover:border-slate-600'
                }`}
              >
                {hideBannedNodes ? (
                  <EyeOff className="h-3.5 w-3.5 text-red-400" />
                ) : (
                  <Eye className="h-3.5 w-3.5 text-slate-400" />
                )}
                <span>{hideBannedNodes ? '已隐藏Ban' : '隐藏已Ban'}</span>
              </button>
            </>
          ) : (
            /* Mindmap Target Core Bond Selector */
            <div className="flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-slate-900/90 px-2.5 py-1 text-xs text-slate-200 shadow-lg backdrop-blur-md">
              <Compass className="h-3.5 w-3.5 text-amber-400" />
              <label htmlFor="mindmap-bond-select" className="sr-only">
                选择思维导图核心盟约
              </label>
              <select
                id="mindmap-bond-select"
                value={mindmapTargetId ?? ''}
                onChange={(e) => {
                  if (e.target.value) onSelectMindmapBond(e.target.value);
                }}
                className="bg-transparent pr-1 text-xs font-medium text-amber-200 outline-none"
              >
                {coreBonds.map((b) => (
                  <option
                    key={b.bondId}
                    value={b.bondId}
                    className="bg-slate-900 text-slate-100"
                  >
                    {b.name}
                    {bannedSet.has(b.bondId) ? ' (已Ban)' : ''}
                  </option>
                ))}
              </select>
              {mindmapTitle && (
                <span className="hidden text-[11px] text-slate-400 sm:inline">
                  · 点击叶节点可导入计算器或转阵
                </span>
              )}
            </div>
          )}
        </div>

        {/* Top-Right Edge Layer Toggles (Network Mode Only) */}
        {graphMode === 'network' && (
          <div
            role="group"
            aria-label="边图层开关"
            className="pointer-events-auto flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900/85 p-1 shadow-lg backdrop-blur-md"
          >
            {EDGE_LAYER_OPTIONS.map((layer) => {
              const active = edgeToggles[layer.key];
              return (
                <button
                  key={layer.key}
                  type="button"
                  onClick={() => onToggleEdgeLayer(layer.key)}
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-all ${
                    active
                      ? 'bg-slate-800 text-slate-100 ring-1 ring-slate-600'
                      : 'text-slate-500 opacity-65 hover:opacity-100'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${layer.dotClass} ${
                      active ? 'opacity-100' : 'opacity-30'
                    }`}
                  />
                  <span>{layer.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom-Left Compact Legend Pill & Live Telemetry */}
      <div className="pointer-events-auto absolute bottom-3 left-3 z-10 flex flex-col items-start gap-1.5">
        {legendExpanded && (
          <div className="w-64 rounded-xl border border-slate-700/80 bg-slate-900/92 p-3 text-[11px] text-slate-300 shadow-2xl backdrop-blur-md">
            <div className="mb-2 flex items-center justify-between font-semibold text-slate-100">
              <span>纯 Canvas 图谱语义图例</span>
              <button
                type="button"
                onClick={() => setLegendExpanded(false)}
                className="text-slate-400 hover:text-slate-200"
              >
                收起
              </button>
            </div>
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full border-2 border-amber-400 bg-amber-950" />
                  核心盟约
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full border-2 border-sky-400 bg-sky-950" />
                  附加盟约
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full border-2 border-purple-400 bg-purple-950" />
                  特殊免疫
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rotate-45 border border-cyan-400 bg-cyan-950" />
                  转职装备
                </span>
              </div>
              <div className="border-t border-slate-800 pt-1.5 text-[10px] text-slate-400">
                <div>• 粗实线 = 第一盟约（定向检索锚点）</div>
                <div>• 青虚线 = 变形同构体可转职连接</div>
                <div>• 金色脉冲箭 = 100% 必出 / 高概率检索</div>
                <div>• 橙色弧线 = 叠层上限/穿上限协同拓扑</div>
                <div className="mt-1 text-slate-500">
                  点击节点聚焦 1-2 跳子图 · 右键盟约锁定想玩
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setLegendExpanded((v) => !v)}
            className="flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-900/85 px-2.5 py-1 text-[11px] font-medium text-slate-300 shadow-lg backdrop-blur-md hover:border-slate-500 hover:text-slate-100"
          >
            <Info className="h-3 w-3 text-sky-400" />
            <span>图例</span>
          </button>

          <div className="hidden items-center gap-2 rounded-full border border-slate-800/90 bg-slate-900/80 px-2.5 py-1 text-[11px] text-slate-400 backdrop-blur-md sm:flex">
            <span>
              节点 <strong className="text-slate-200">{aliveNodeCount}</strong>
            </span>
            <span className="text-slate-700">|</span>
            <span className="flex items-center gap-1">
              <Sparkles className="h-3 w-3 text-amber-400" />
              必出检索 <strong className="text-amber-300">{guaranteedRetrievalCount}</strong>
            </span>
          </div>
        </div>
      </div>

      {/* Bottom-Right Viewport Controls */}
      <div className="pointer-events-auto absolute right-3 bottom-3 z-10 flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900/85 p-1 shadow-lg backdrop-blur-md">
        <button
          type="button"
          onClick={onZoomIn}
          title="放大"
          aria-label="放大画布"
          className="rounded-md p-1.5 text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onZoomOut}
          title="缩小"
          aria-label="缩小画布"
          className="rounded-md p-1.5 text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onFitView}
          title="适应视口"
          aria-label="适应视口"
          className="rounded-md p-1.5 text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
        {hasActiveFocus && (
          <button
            type="button"
            onClick={onResetFocus}
            title="清除聚焦"
            aria-label="清除聚焦"
            className="rounded-md bg-sky-500/15 p-1.5 text-sky-300 transition-colors hover:bg-sky-500/25"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </>
  );
}
