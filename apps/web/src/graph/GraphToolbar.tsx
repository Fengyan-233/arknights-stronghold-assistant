import { useState } from 'react';
import {
  BookOpen,
  Eye,
  EyeOff,
  Grid2x2,
  Info,
  Layers,
  Maximize2,
  Network,
  RotateCcw,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { BondDef } from '@weishu/shared-types';
import { BondIcon } from '../components/EntityIcons';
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
  showCoreHubs: boolean;
  coreFilterBondId: string | null;
  edgeToggles: EdgeToggles;
  coreBonds: BondDef[];
  bannedBondIds: string[];
  aliveNodeCount: number;
  guaranteedRetrievalCount: number;
  hasActiveFocus: boolean;
  onChangeGraphMode: (mode: GraphMode) => void;
  onChangeNetworkLayout: (layout: NetworkLayoutType) => void;
  onToggleHideBanned: () => void;
  onToggleShowCoreHubs: () => void;
  onChangeCoreFilterBondId: (bondId: string | null) => void;
  onToggleEdgeLayer: (layer: EdgeLayerKey) => void;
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
    showCoreHubs,
    coreFilterBondId,
    edgeToggles,
    coreBonds,
    bannedBondIds,
    aliveNodeCount,
    guaranteedRetrievalCount,
    hasActiveFocus,
    onChangeGraphMode,
    onChangeNetworkLayout,
    onToggleHideBanned,
    onToggleShowCoreHubs,
    onChangeCoreFilterBondId,
    onToggleEdgeLayer,
    onZoomIn,
    onZoomOut,
    onFitView,
    onResetFocus,
  } = props;

  const [legendExpanded, setLegendExpanded] = useState(false);
  const bannedSet = new Set(bannedBondIds);

  return (
    <>
      {/* Top Floating HUD: Row 1 (3-Mode Switcher + Skeleton/Layout/Edge Toggles) + Row 2 (Core Faction Filter Strip) */}
      <div className="pointer-events-none absolute top-3 left-3 right-3 z-10 flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
            {/* 3-Mode Switcher: 关系网络 / 阵营矩阵 / 玩法攻略 */}
            <div
              role="group"
              aria-label="主视图模式切换"
              className="flex items-center rounded-lg border border-slate-700/80 bg-slate-900/90 p-0.5 shadow-lg backdrop-blur-md"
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
                onClick={() => onChangeGraphMode('matrix')}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  graphMode === 'matrix'
                    ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Grid2x2 className="h-3.5 w-3.5" />
                <span>阵营矩阵</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeGraphMode('guide')}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  graphMode === 'guide'
                    ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span>玩法攻略</span>
              </button>
            </div>

            {/* Sub-Bond Skeleton vs Full 26-Bond Toggle */}
            <button
              type="button"
              onClick={onToggleShowCoreHubs}
              title={
                showCoreHubs
                  ? '当前显示全部26盟约枢纽，点击切换为「附加盟约骨架」减少连线交叉'
                  : '当前为清晰「附加盟约骨架」（干员左上角显示核心阵营徽章），点击显示全部26盟约枢纽'
              }
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium shadow-lg backdrop-blur-md transition-colors ${
                showCoreHubs
                  ? 'border-amber-500/60 bg-amber-950/75 text-amber-200'
                  : 'border-sky-500/50 bg-slate-900/90 text-sky-200 hover:border-sky-400'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>{showCoreHubs ? '全盟约 (26)' : '附加盟约骨架'}</span>
            </button>

            {/* Layout Selector */}
            <div
              role="group"
              aria-label="网络布局"
              className="flex items-center rounded-lg border border-slate-700/80 bg-slate-900/90 p-0.5 shadow-lg backdrop-blur-md"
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
                  : 'border-slate-700/80 bg-slate-900/90 text-slate-300 hover:border-slate-600'
              }`}
            >
              {hideBannedNodes ? (
                <EyeOff className="h-3.5 w-3.5 text-red-400" />
              ) : (
                <Eye className="h-3.5 w-3.5 text-slate-400" />
              )}
              <span className="hidden sm:inline">{hideBannedNodes ? '已隐藏Ban' : '隐藏已Ban'}</span>
            </button>
          </div>

          {/* Top-Right Edge Layer Toggles */}
          <div
            role="group"
            aria-label="边图层开关"
            className="pointer-events-auto flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900/90 p-1 shadow-lg backdrop-blur-md"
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
        </div>

        {/* Core Faction Highlight Filter Strip (10 Core Bonds with PRTS WebP Icons) */}
        <div
          role="group"
          aria-label="核心阵营高亮筛选"
          className="pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-slate-700/75 bg-slate-900/85 px-2 py-1 shadow-lg backdrop-blur-md"
        >
          <span className="shrink-0 pr-1 text-[11px] font-semibold text-amber-400/90">
            阵营高亮
          </span>
          {coreBonds.map((bond) => {
            const isSelected = coreFilterBondId === bond.bondId;
            const isBanned = bannedSet.has(bond.bondId);
            return (
              <button
                key={bond.bondId}
                type="button"
                onClick={() =>
                  onChangeCoreFilterBondId(isSelected ? null : bond.bondId)
                }
                title={
                  isSelected
                    ? `取消高亮【${bond.name}】干员`
                    : `高亮画布中全部【${bond.name}】干员及其附加盟约`
                }
                className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-all ${
                  isSelected
                    ? 'border-amber-400 bg-amber-500/25 text-amber-100 ring-1 ring-amber-400/60'
                    : isBanned
                      ? 'border-red-900/60 bg-slate-950/60 text-slate-500 line-through opacity-65 hover:opacity-90'
                      : 'border-slate-700/70 bg-slate-800/70 text-slate-200 hover:border-amber-400/50 hover:text-amber-100'
                }`}
              >
                <BondIcon bond={bond} size="xs" banned={isBanned} />
                <span>{bond.name}</span>
              </button>
            );
          })}
          {coreFilterBondId && (
            <button
              type="button"
              onClick={() => onChangeCoreFilterBondId(null)}
              title="清除阵营高亮"
              aria-label="清除阵营高亮"
              className="ml-0.5 inline-flex shrink-0 items-center gap-0.5 rounded-md border border-slate-600 bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300 hover:border-slate-400 hover:text-white"
            >
              <X className="h-3 w-3" />
              <span>清除</span>
            </button>
          )}
        </div>
      </div>

      {/* Bottom-Left Compact Legend Pill & Live Telemetry */}
      <div className="pointer-events-auto absolute bottom-3 left-3 z-10 flex flex-col items-start gap-1.5">
        {legendExpanded && (
          <div className="w-72 rounded-xl border border-slate-700/80 bg-slate-900/95 p-3 text-[11px] text-slate-300 shadow-2xl backdrop-blur-md">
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
                  <span className="h-2.5 w-2.5 rounded-full border-2 border-teal-400 bg-teal-950" />
                  整备经济(顶带)
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full border-2 border-sky-400 bg-sky-950" />
                  战斗附加(中环)
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full border-2 border-purple-400 bg-purple-950" />
                  特殊免疫(底带)
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rotate-45 border border-cyan-400 bg-cyan-950" />
                  按需转职装备
                </span>
              </div>
              <div className="border-t border-slate-800 pt-1.5 text-[10px] text-slate-400">
                <div>• 干员头像左上角徽章 = 核心阵营（多核干员显示2-3枚）</div>
                <div>• 干员右上角「叠」= 叠层核 · 「必」= 100% 检索锚点</div>
                <div>• 粗实线 = 第一盟约（检索锚点）· 虚青线 = 同构体转职</div>
                <div>• 点击节点即按需展开转职/检索/协同连线 · 移动端支持双指缩放</div>
              </div>
            </div>
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setLegendExpanded((v) => !v)}
            className="flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-900/90 px-2.5 py-1 text-[11px] font-medium text-slate-300 shadow-lg backdrop-blur-md hover:border-slate-500 hover:text-slate-100"
          >
            <Info className="h-3 w-3 text-sky-400" />
            <span>图例</span>
          </button>

          <div className="hidden items-center gap-2 rounded-full border border-slate-800/90 bg-slate-900/85 px-2.5 py-1 text-[11px] text-slate-400 backdrop-blur-md sm:flex">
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
      <div className="pointer-events-auto absolute right-3 bottom-3 z-10 flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900/90 p-1 shadow-lg backdrop-blur-md">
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
            title="清除聚焦与筛选"
            aria-label="清除聚焦与筛选"
            className="rounded-md bg-sky-500/15 p-1.5 text-sky-300 transition-colors hover:bg-sky-500/25"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </>
  );
}
