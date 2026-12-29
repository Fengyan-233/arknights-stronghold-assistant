import type { RetrievalOpportunity, UnitTier } from '@weishu/shared-types';
import { ArrowRight, Crosshair, Sparkles, Wrench } from 'lucide-react';
import type { RetrievalPanelProps } from './contracts';
import { selectBondById, selectUnitById } from '../store/selectors';

const LEVELS: readonly UnitTier[] = [1, 2, 3, 4, 5, 6];

const TOOL_LABELS: Record<RetrievalOpportunity['tool'], string> = {
  comm_device: '简易通讯机',
  pager_module: '寻呼模块',
  hr_record: '人事部记录',
  beacon: '信标',
  mimic: '拟态物质',
  operator_exclusive: '专属检索',
};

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
  const selectedUnit = selectedUnitId ? selectUnitById(bundle, selectedUnitId) : undefined;
  const topGuaranteed = forwardRadar.guaranteed.slice(0, 8);

  const highlightOpportunity = (opp: RetrievalOpportunity) => {
    onHighlightPath({
      steps: [
        {
          stepIndex: 0,
          anchor: opp.anchor,
          firstBondId: opp.firstBondId,
          target: opp.target,
          shopLevelL: opp.shopLevelL,
          tool: opp.tool,
          probability: opp.probability,
          candidateCount: opp.candidateCount,
          candidates: opp.candidates,
          isEmptySetFallback: opp.isEmptySetFallback,
          note: opp.note,
        },
      ],
      combinedProbability: opp.probability,
      scoreCost: 0,
      isGuaranteed: opp.isGuaranteed,
    });
  };

  return (
    <div className="space-y-3.5">
      {/* Dev Handoff Slot Banner */}
      <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-emerald-200">
          <Wrench className="h-4 w-4 text-emerald-400" />
          <span>定向检索与链式推演面板槽位（M2 并行任务 Task C）</span>
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-emerald-100/80">
          已接入 <code className="rounded bg-black/30 px-1">RetrievalPanelProps</code> 实时雷达数据
          （本局存活 {banResult.aliveVisibleShopUnits} 名可见干员）。完整反向多步链式检索（
          <code className="rounded bg-black/30 px-1">findReverseRetrievalPaths</code>）与候选池明细抽屉将由
          Gemini Web / GemLatch Task C 零冲突替换本文件。
        </p>
      </div>

      {/* Level Switcher */}
      <div className="flex items-center justify-between rounded-xl border border-[#243247] bg-[#161f2e]/80 px-3 py-2">
        <span className="text-xs font-medium text-slate-300">调度中心本数 L</span>
        <div className="flex gap-1">
          {LEVELS.map((lv) => (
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

      {/* Live Radar Counts */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-emerald-500/30 bg-[#161f2e]/80 p-3">
          <div className="text-[11px] text-slate-400">L{shopLevelL} 100% 必出窗口</div>
          <div className="mt-1 font-mono text-xl font-bold text-emerald-300">
            {forwardRadar.guaranteed.length}
          </div>
        </div>
        <div className="rounded-xl border border-amber-500/30 bg-[#161f2e]/80 p-3">
          <div className="text-[11px] text-slate-400">≥50% 高概率窗口</div>
          <div className="mt-1 font-mono text-xl font-bold text-amber-300">
            {forwardRadar.highProbability.length}
          </div>
        </div>
      </div>

      {/* Selected Target Hint */}
      {selectedUnit && (
        <div className="flex items-center justify-between rounded-lg border border-[#38bdf8]/40 bg-[#38bdf8]/10 px-3 py-2 text-xs text-sky-200">
          <span>
            当前反查焦点：<strong>{selectedUnit.name}</strong> ({selectedUnit.tier}阶)
          </span>
          <button
            type="button"
            onClick={() => onSelectUnit(selectedUnit.chessId)}
            className="text-[11px] underline"
          >
            定位画布
          </button>
        </div>
      )}

      {/* Live Guaranteed Preview List (click to highlight path on G6 Canvas!) */}
      <div className="rounded-xl border border-[#243247] bg-[#161f2e]/80 p-3">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
            <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
            实时 100% 必出机会预览（点击高亮图谱）
          </span>
          <button
            type="button"
            onClick={() => onHighlightPath(null)}
            className="text-[10px] text-slate-400 hover:text-slate-200"
          >
            清除高亮
          </button>
        </div>

        <div className="mt-2 space-y-1.5">
          {topGuaranteed.length === 0 ? (
            <p className="py-2 text-center text-[11px] text-slate-500">
              当前 L{shopLevelL} 无 100% 必出机会，可尝试切换本数或添加 Ban 位缩池。
            </p>
          ) : (
            topGuaranteed.map((opp, idx) => {
              const firstBond = opp.firstBondId ? selectBondById(bundle, opp.firstBondId) : undefined;
              return (
                <button
                  key={`${opp.anchor.chessId}-${opp.target.chessId}-${opp.tool}-${idx}`}
                  type="button"
                  onClick={() => highlightOpportunity(opp)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#243247] bg-[#0b0f17]/80 px-2.5 py-2 text-left text-xs transition hover:border-emerald-400/60"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1 font-medium text-slate-100">
                      <span className="truncate">{opp.anchor.name}</span>
                      <ArrowRight className="h-3 w-3 shrink-0 text-emerald-400" />
                      <span className="truncate text-emerald-300">{opp.target.name}</span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                      <span className="rounded bg-slate-800 px-1 py-0 text-slate-300">
                        {TOOL_LABELS[opp.tool]}
                      </span>
                      {firstBond && <span>一盟:{firstBond.name}</span>}
                      <span>
                        {opp.isEmptySetFallback ? '空集必出同名' : `候选池 |C|=${opp.candidateCount}`}
                      </span>
                    </div>
                  </div>
                  <Crosshair className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
