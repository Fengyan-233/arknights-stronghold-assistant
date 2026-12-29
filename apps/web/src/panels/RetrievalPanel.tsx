import { useEffect, useMemo, useState } from 'react';
import type {
  RetrievalChainPath,
  SearchToolType,
} from '@weishu/shared-types';
import { findReverseRetrievalPaths } from '@weishu/core-engine';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Radar,
  Route,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { RetrievalPanelProps } from './contracts';
import { selectBondById, selectUnitById } from '../store/selectors';
import {
  ALL_SEARCH_TOOLS,
  filterOpportunities,
  formatProbPct,
  opportunityToChainPath,
  SEARCH_TOOL_LABELS,
  SHOP_LEVELS,
} from './retrievalHelpers';

type RetrievalSubTab = 'forward' | 'reverse';

export function RetrievalPanel({
  bundle,
  banResult,
  forwardRadar,
  shopLevelL,
  selectedUnitId,
  onChangeShopLevelL,
  onHighlightPath,
  onSelectUnit,
}: RetrievalPanelProps) {
  const initialResolvedUnit = selectedUnitId ? selectUnitById(bundle, selectedUnitId) : undefined;
  const [subTab, setSubTab] = useState<RetrievalSubTab>(() =>
    initialResolvedUnit ? 'reverse' : 'forward',
  );
  const [toolFilter, setToolFilter] = useState<SearchToolType | 'all'>('all');
  const [forwardQuery, setForwardQuery] = useState('');
  const [expandedOppKey, setExpandedOppKey] = useState<string | null>(null);
  const [activeHighlightKey, setActiveHighlightKey] = useState<string | null>(null);

  // Reverse search state
  const [reverseTargetId, setReverseTargetId] = useState<string>(
    () => initialResolvedUnit?.chessId ?? '',
  );
  const [targetSearch, setTargetSearch] = useState('');
  const [maxSteps, setMaxSteps] = useState<1 | 2 | 3>(2);
  const [enabledTools, setEnabledTools] = useState<SearchToolType[]>([
    'comm_device',
    'pager_module',
    'beacon',
    'hr_record',
    'mimic',
    'operator_exclusive',
  ]);
  const [expandedPathKey, setExpandedPathKey] = useState<string | null>(null);

  // Sync external selectedUnitId into reverse target
  useEffect(() => {
    if (!selectedUnitId) return;
    const unit = selectUnitById(bundle, selectedUnitId);
    if (unit) {
      setReverseTargetId(unit.chessId);
    }
  }, [bundle, selectedUnitId]);

  const selectedExternalUnit = selectedUnitId
    ? selectUnitById(bundle, selectedUnitId)
    : undefined;

  const reverseTargetUnit = reverseTargetId
    ? selectUnitById(bundle, reverseTargetId)
    : undefined;

  const handleHighlight = (path: RetrievalChainPath, key: string) => {
    setActiveHighlightKey(key);
    onHighlightPath(path);
  };

  const handleClearHighlight = () => {
    setActiveHighlightKey(null);
    onHighlightPath(null);
  };

  // Forward radar filtered lists
  const guaranteedList = useMemo(
    () => filterOpportunities(forwardRadar.guaranteed, toolFilter, forwardQuery),
    [forwardRadar.guaranteed, toolFilter, forwardQuery],
  );

  const highProbList = useMemo(
    () => filterOpportunities(forwardRadar.highProbability, toolFilter, forwardQuery),
    [forwardRadar.highProbability, toolFilter, forwardQuery],
  );

  // Reverse search candidates for picker
  const selectableTargets = useMemo(() => {
    const q = targetSearch.trim().toLowerCase();
    const list = bundle.units.filter((u) => !u.isDiySlot && !u.isHidden);
    const filtered = q
      ? list.filter(
          (u) =>
            u.name.toLowerCase().includes(q) ||
            u.charId.toLowerCase().includes(q) ||
            u.chessId.toLowerCase().includes(q),
        )
      : list.filter((u) => u.tier >= 5);
    return filtered
      .slice()
      .sort((a, b) => {
        const aAlive = banResult.unitStatuses[a.chessId]?.alive ? 1 : 0;
        const bAlive = banResult.unitStatuses[b.chessId]?.alive ? 1 : 0;
        return bAlive - aAlive || b.tier - a.tier;
      })
      .slice(0, 14);
  }, [bundle.units, banResult.unitStatuses, targetSearch]);

  // Execute reverse chain search
  const reverseResult = useMemo(() => {
    if (!reverseTargetId || enabledTools.length === 0) return null;
    try {
      return findReverseRetrievalPaths({
        bundle,
        banResult,
        targetId: reverseTargetId,
        maxLevelL: shopLevelL,
        maxSteps,
        tools: enabledTools,
      });
    } catch {
      return null;
    }
  }, [bundle, banResult, reverseTargetId, shopLevelL, maxSteps, enabledTools]);

  const toggleEnabledTool = (tool: SearchToolType) => {
    setEnabledTools((prev) =>
      prev.includes(tool) ? prev.filter((t) => t !== tool) : [...prev, tool],
    );
  };

  const renderOppCard = (
    opp: (typeof guaranteedList)[number],
    idx: number,
    isGuaranteed: boolean,
  ) => {
    const key = `${isGuaranteed ? 'g' : 'h'}-${opp.anchor.chessId}-${opp.target.chessId}-${opp.tool}-${opp.shopLevelL}-${idx}`;
    const isExpanded = expandedOppKey === key;
    const isHighlighted = activeHighlightKey === key;
    const firstBond = opp.firstBondId ? selectBondById(bundle, opp.firstBondId) : undefined;

    return (
      <div
        key={key}
        className={`rounded-lg border p-2.5 transition ${
          isHighlighted
            ? 'border-[#38bdf8] bg-[#38bdf8]/10'
            : opp.isEmptySetFallback
              ? 'border-amber-400/70 bg-amber-500/10'
              : isGuaranteed
                ? 'border-emerald-500/35 bg-[#0b0f17]/85'
                : 'border-[#243247] bg-[#0b0f17]/80'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={() => handleHighlight(opportunityToChainPath(opp), key)}
            className="min-w-0 flex-1 text-left"
          >
            <div className="flex flex-wrap items-center gap-1 text-xs font-medium text-slate-100">
              <span className="truncate">{opp.anchor.name}</span>
              <ArrowRight className="h-3 w-3 shrink-0 text-emerald-400" />
              <span
                className={`truncate ${isGuaranteed ? 'text-emerald-300' : 'text-amber-300'}`}
              >
                {opp.target.name}
              </span>
              <span className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[10px] text-sky-300">
                {formatProbPct(opp.probability)}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
              <span className="rounded bg-slate-800/90 px-1.5 py-0.5 text-slate-200">
                {SEARCH_TOOL_LABELS[opp.tool]}
              </span>
              <span className="font-mono">L{opp.shopLevelL}</span>
              {firstBond && <span>一盟:{firstBond.name}</span>}
              {opp.isEmptySetFallback ? (
                <span className="rounded bg-amber-500/25 px-1.5 py-0.5 font-semibold text-amber-200">
                  空集必出同名
                </span>
              ) : (
                <span className="font-mono">|C|={opp.candidateCount}</span>
              )}
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => handleHighlight(opportunityToChainPath(opp), key)}
              title="在画布高亮"
              className="rounded border border-[#243247] bg-[#161f2e] p-1 text-emerald-400 hover:border-emerald-400"
            >
              <Crosshair className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setExpandedOppKey(isExpanded ? null : key)}
              title="展开候选池"
              className="rounded border border-[#243247] bg-[#161f2e] p-1 text-slate-300 hover:border-[#38bdf8]"
            >
              {isExpanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>

        {isExpanded && (
          <div className="mt-2 border-t border-[#243247] pt-2">
            <div className="text-[10px] text-slate-400">
              候选池明细 ({opp.candidates.length})
              {opp.note ? ` · ${opp.note}` : ''}
            </div>
            <div className="mt-1 flex flex-wrap gap-1">
              {opp.candidates.map((cand) => (
                <button
                  key={cand.chessId}
                  type="button"
                  onClick={() => onSelectUnit(cand.chessId)}
                  className={`rounded border px-1.5 py-0.5 text-[10px] transition ${
                    cand.chessId === opp.target.chessId
                      ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200'
                      : 'border-[#243247] bg-[#161f2e] text-slate-300 hover:border-[#38bdf8]'
                  }`}
                >
                  {cand.tier}阶 {cand.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderPathCard = (path: RetrievalChainPath, idx: number, prefix: string) => {
    const key = `${prefix}-${idx}-${path.steps.map((s) => s.anchor.chessId).join('>')}`;
    const isExpanded = expandedPathKey === key;
    const isHighlighted = activeHighlightKey === key;

    return (
      <div
        key={key}
        className={`rounded-lg border p-2.5 transition ${
          isHighlighted
            ? 'border-[#38bdf8] bg-[#38bdf8]/10'
            : path.isGuaranteed
              ? 'border-emerald-500/40 bg-emerald-950/15'
              : 'border-[#243247] bg-[#0b0f17]/85'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={() => handleHighlight(path, key)}
            className="min-w-0 flex-1 text-left"
          >
            <div className="flex items-center gap-1.5">
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                  path.isGuaranteed
                    ? 'bg-emerald-500/25 text-emerald-200'
                    : 'bg-sky-500/20 text-sky-200'
                }`}
              >
                {formatProbPct(path.combinedProbability)}
              </span>
              <span className="font-mono text-[10px] text-slate-400">
                {path.steps.length} 步
              </span>
            </div>
            <div className="mt-1.5 space-y-1">
              {path.steps.map((step, sIdx) => {
                const firstBond = step.firstBondId
                  ? selectBondById(bundle, step.firstBondId)
                  : undefined;
                return (
                  <div
                    key={sIdx}
                    className="flex flex-wrap items-center gap-1 text-[11px] text-slate-200"
                  >
                    <span className="font-mono text-[10px] text-slate-500">
                      #{sIdx + 1}
                    </span>
                    <span className="font-medium">{step.anchor.name}</span>
                    {firstBond && (
                      <span className="text-[10px] text-slate-400">({firstBond.name})</span>
                    )}
                    <span className="rounded bg-slate-800 px-1 text-[10px] text-amber-200">
                      {SEARCH_TOOL_LABELS[step.tool]} L{step.shopLevelL}
                    </span>
                    <ArrowRight className="h-3 w-3 text-[#38bdf8]" />
                    <span className="font-medium text-emerald-300">{step.target.name}</span>
                  </div>
                );
              })}
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => handleHighlight(path, key)}
              title="在画布高亮链路"
              className="rounded border border-[#243247] bg-[#161f2e] p-1 text-[#38bdf8] hover:border-[#38bdf8]"
            >
              <Crosshair className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setExpandedPathKey(isExpanded ? null : key)}
              title="展开候选池"
              className="rounded border border-[#243247] bg-[#161f2e] p-1 text-slate-300 hover:border-[#38bdf8]"
            >
              {isExpanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>

        {isExpanded && (
          <div className="mt-2 space-y-2 border-t border-[#243247] pt-2">
            {path.steps.map((step, sIdx) => (
              <div key={sIdx} className="text-[10px]">
                <div className="text-slate-400">
                  第 {sIdx + 1} 步候选池 ({step.candidates.length}) · 命中{' '}
                  {formatProbPct(step.probability)}
                  {step.isEmptySetFallback ? '（空集必出同名）' : ''}
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {step.candidates.map((cand) => (
                    <button
                      key={cand.chessId}
                      type="button"
                      onClick={() => onSelectUnit(cand.chessId)}
                      className={`rounded border px-1.5 py-0.5 ${
                        cand.chessId === step.target.chessId
                          ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200'
                          : 'border-[#243247] bg-[#161f2e] text-slate-300'
                      }`}
                    >
                      {cand.tier}阶 {cand.name}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {/* Core Rule Banner */}
      <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
        <span>
          铁律：<strong>变形同构体不改变干员第一盟约</strong>（bondIds[0]），定向检索严格锁定原始第一盟约。
        </span>
      </div>

      {/* Level Switcher & Clear Highlight */}
      <div className="rounded-xl border border-[#243247] bg-[#161f2e]/85 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-200">调度中心本数 L</span>
          <div className="flex gap-1">
            {SHOP_LEVELS.map((lv) => (
              <button
                key={lv}
                type="button"
                onClick={() => onChangeShopLevelL(lv)}
                className={`h-7 w-7 rounded-md font-mono text-xs font-bold transition ${
                  shopLevelL === lv
                    ? 'bg-[#38bdf8] text-slate-950'
                    : 'bg-[#0b0f17] text-slate-400 hover:text-slate-200'
                }`}
              >
                {lv}
              </button>
            ))}
          </div>
        </div>

        {/* Sub-tab Switcher */}
        <div className="mt-2.5 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setSubTab('forward')}
            className={`inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold transition ${
              subTab === 'forward'
                ? 'border-emerald-400/70 bg-emerald-500/15 text-emerald-200'
                : 'border-[#243247] bg-[#0b0f17] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Radar className="h-3.5 w-3.5" />
            正向机会雷达
          </button>
          <button
            type="button"
            onClick={() => setSubTab('reverse')}
            className={`inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold transition ${
              subTab === 'reverse'
                ? 'border-[#38bdf8] bg-[#38bdf8]/15 text-sky-200'
                : 'border-[#243247] bg-[#0b0f17] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Route className="h-3.5 w-3.5" />
            反向多步链式反查
          </button>
        </div>

        {/* External Selected Unit Quick Jump */}
        {selectedExternalUnit && subTab === 'forward' && (
          <div className="mt-2 flex items-center justify-between rounded-lg border border-[#38bdf8]/35 bg-[#38bdf8]/10 px-2.5 py-1.5 text-[11px] text-sky-200">
            <span className="truncate">
              当前焦点：<strong>{selectedExternalUnit.name}</strong>
            </span>
            <button
              type="button"
              onClick={() => {
                setReverseTargetId(selectedExternalUnit.chessId);
                setSubTab('reverse');
              }}
              className="shrink-0 rounded bg-[#38bdf8] px-2 py-0.5 text-[10px] font-semibold text-slate-950"
            >
              一键反向反查
            </button>
          </div>
        )}
      </div>

      {/* Clear Canvas Highlight Bar */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={handleClearHighlight}
          className="inline-flex items-center gap-1 rounded border border-[#243247] bg-[#161f2e] px-2 py-1 text-[10px] text-slate-300 hover:border-red-400/50 hover:text-red-200"
        >
          <X className="h-3 w-3" />
          清除画布高亮
        </button>
      </div>

      {subTab === 'forward' ? (
        <div className="space-y-3">
          {/* Tool Filter & Search */}
          <div className="rounded-xl border border-[#243247] bg-[#161f2e]/85 p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={forwardQuery}
                onChange={(e) => setForwardQuery(e.target.value)}
                placeholder="筛选锚点或目标干员名..."
                className="w-full rounded-lg border border-[#243247] bg-[#0b0f17] py-1.5 pl-8 pr-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#38bdf8] focus:outline-none"
              />
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => setToolFilter('all')}
                className={`rounded border px-2 py-0.5 text-[10px] ${
                  toolFilter === 'all'
                    ? 'border-[#38bdf8] bg-[#38bdf8]/20 text-sky-200'
                    : 'border-[#243247] bg-[#0b0f17] text-slate-400'
                }`}
              >
                全部
              </button>
              {ALL_SEARCH_TOOLS.map((tool) => (
                <button
                  key={tool}
                  type="button"
                  onClick={() => setToolFilter(tool)}
                  className={`rounded border px-2 py-0.5 text-[10px] ${
                    toolFilter === tool
                      ? 'border-[#38bdf8] bg-[#38bdf8]/20 text-sky-200'
                      : 'border-[#243247] bg-[#0b0f17] text-slate-400'
                  }`}
                >
                  {SEARCH_TOOL_LABELS[tool]}
                </button>
              ))}
            </div>
          </div>

          {/* 100% Guaranteed */}
          <div className="rounded-xl border border-emerald-500/30 bg-[#161f2e]/85 p-3">
            <div className="flex items-center justify-between text-xs font-semibold text-emerald-300">
              <span className="flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5" />
                100% 必出窗口 ({guaranteedList.length})
              </span>
            </div>
            <div className="mt-2 space-y-1.5">
              {guaranteedList.length === 0 ? (
                <p className="py-2 text-center text-[11px] text-slate-500">
                  当前筛选下无 100% 必出窗口。
                </p>
              ) : (
                guaranteedList.slice(0, 24).map((opp, idx) => renderOppCard(opp, idx, true))
              )}
            </div>
          </div>

          {/* >=50% High Probability */}
          <div className="rounded-xl border border-amber-500/30 bg-[#161f2e]/85 p-3">
            <div className="text-xs font-semibold text-amber-300">
              ≥50% 黄金高概率窗口 ({highProbList.length})
            </div>
            <div className="mt-2 space-y-1.5">
              {highProbList.length === 0 ? (
                <p className="py-2 text-center text-[11px] text-slate-500">
                  当前筛选下无 ≥50% 高概率窗口。
                </p>
              ) : (
                highProbList.slice(0, 24).map((opp, idx) => renderOppCard(opp, idx, false))
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Reverse Search Controls */}
          <div className="rounded-xl border border-[#243247] bg-[#161f2e]/85 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-100">选择目标干员</span>
              {reverseTargetUnit && (
                <button
                  type="button"
                  onClick={() => onSelectUnit(reverseTargetUnit.chessId)}
                  className="text-[11px] text-[#38bdf8] hover:underline"
                >
                  定位目标节点
                </button>
              )}
            </div>
            {reverseTargetUnit && (
              <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg border border-[#38bdf8]/40 bg-[#38bdf8]/10 px-2.5 py-1.5 text-[11px]">
                <span className="min-w-0 truncate text-sky-100">
                  当前目标：<strong>{reverseTargetUnit.tier}阶 {reverseTargetUnit.name}</strong>
                  {reverseTargetUnit.firstBondId && (
                    <span className="ml-1 text-[10px] text-sky-300/80">
                      (一盟:{selectBondById(bundle, reverseTargetUnit.firstBondId)?.name ?? reverseTargetUnit.firstBondId})
                    </span>
                  )}
                </span>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] ${
                    banResult.unitStatuses[reverseTargetUnit.chessId]?.alive !== false
                      ? 'bg-emerald-500/20 text-emerald-200'
                      : 'bg-red-500/20 text-red-200'
                  }`}
                >
                  {banResult.unitStatuses[reverseTargetUnit.chessId]?.alive !== false ? '存活' : '被Ban'}
                </span>
              </div>
            )}
            <input
              type="text"
              value={targetSearch}
              onChange={(e) => setTargetSearch(e.target.value)}
              placeholder="搜索目标干员名..."
              className="mt-1.5 w-full rounded-lg border border-[#243247] bg-[#0b0f17] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#38bdf8] focus:outline-none"
            />
            <div className="mt-1.5 flex flex-wrap gap-1">
              {selectableTargets.map((u) => {
                const alive = banResult.unitStatuses[u.chessId]?.alive !== false;
                return (
                  <button
                    key={u.chessId}
                    type="button"
                    onClick={() => setReverseTargetId(u.chessId)}
                    className={`rounded border px-2 py-0.5 text-[10px] transition ${
                      reverseTargetId === u.chessId
                        ? 'border-[#38bdf8] bg-[#38bdf8]/20 text-sky-100'
                        : alive
                          ? 'border-[#243247] bg-[#0b0f17] text-slate-300 hover:border-[#38bdf8]/50'
                          : 'border-red-500/30 bg-red-950/20 text-red-300/70 line-through'
                    }`}
                  >
                    {u.tier}阶 {u.name}
                  </button>
                );
              })}
            </div>

            <div className="mt-2.5 flex items-center justify-between border-t border-[#243247] pt-2 text-[11px]">
              <span className="text-slate-300">最大推演步数</span>
              <div className="flex gap-1">
                {([1, 2, 3] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setMaxSteps(s)}
                    className={`rounded border px-2.5 py-0.5 font-mono ${
                      maxSteps === s
                        ? 'border-[#38bdf8] bg-[#38bdf8]/20 text-sky-200'
                        : 'border-[#243247] bg-[#0b0f17] text-slate-400'
                    }`}
                  >
                    {s} 步
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-2 flex flex-wrap gap-1">
              {ALL_SEARCH_TOOLS.map((tool) => {
                const checked = enabledTools.includes(tool);
                return (
                  <button
                    key={tool}
                    type="button"
                    onClick={() => toggleEnabledTool(tool)}
                    className={`rounded border px-2 py-0.5 text-[10px] ${
                      checked
                        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                        : 'border-[#243247] bg-[#0b0f17] text-slate-500 line-through'
                    }`}
                  >
                    {SEARCH_TOOL_LABELS[tool]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Reverse Search Results */}
          {!reverseResult ? (
            <div className="rounded-xl border border-[#243247] bg-[#161f2e]/85 p-4 text-center text-xs text-slate-500">
              请在上方选择一名目标干员以反查定向检索链路。
            </div>
          ) : !reverseResult.targetAlive ? (
            <div className="rounded-xl border border-red-500/45 bg-red-500/10 p-3 text-xs text-red-200">
              目标干员 <strong>{reverseResult.target?.name ?? reverseTargetId}</strong>{' '}
              在本局已被 Ban，无法通过检索池获取。
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-[#243247] bg-[#161f2e]/85 p-3">
                <div className="text-xs font-semibold text-emerald-300">
                  单步直达 ({reverseResult.singleStepPaths.length})
                </div>
                <div className="mt-2 space-y-1.5">
                  {reverseResult.singleStepPaths.length === 0 ? (
                    <p className="py-2 text-center text-[11px] text-slate-500">
                      当前本数 L{shopLevelL} 下暂无单步直达路径。
                    </p>
                  ) : (
                    reverseResult.singleStepPaths
                      .slice(0, 16)
                      .map((p, idx) => renderPathCard(p, idx, 's1'))
                  )}
                </div>
              </div>

              {maxSteps > 1 && (
                <div className="rounded-xl border border-[#243247] bg-[#161f2e]/85 p-3">
                  <div className="text-xs font-semibold text-sky-300">
                    多步链式推演 ({reverseResult.multiStepPaths.length})
                  </div>
                  <div className="mt-2 space-y-1.5">
                    {reverseResult.multiStepPaths.length === 0 ? (
                      <p className="py-2 text-center text-[11px] text-slate-500">
                        暂无额外多步链式路径。
                      </p>
                    ) : (
                      reverseResult.multiStepPaths
                        .slice(0, 16)
                        .map((p, idx) => renderPathCard(p, idx, 'sm'))
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

