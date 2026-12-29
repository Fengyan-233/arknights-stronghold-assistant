import { GitBranch, Settings, ShieldCheck, Sparkles, Wrench } from 'lucide-react';
import type { RecommendPanelProps } from './contracts';
import { selectCoreBonds } from '../store/selectors';

export function RecommendPanel({
  bundle,
  banResult,
  recommendResult,
  includeTheorycrafted,
  aiConfig,
  onToggleIncludeTheorycrafted,
  onOpenMindmap,
  onImportStacking,
  onImportDps,
  onOpenAiSettings,
}: RecommendPanelProps) {
  const aiEnabled = aiConfig.apiKey.trim().length > 0;
  const aliveCoreBonds = selectCoreBonds(bundle).filter(
    (b) => !banResult.bondSummaries[b.bondId]?.isBanned,
  );

  return (
    <div className="space-y-3.5">
      {/* Dev Handoff Slot Banner */}
      <div className="rounded-xl border border-[#38bdf8]/35 bg-[#38bdf8]/10 p-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-sky-200">
          <Wrench className="h-4 w-4 text-[#38bdf8]" />
          <span>流派推荐与规则打分面板槽位（M2 并行任务 Task D）</span>
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-sky-100/80">
          已接入 <code className="rounded bg-black/30 px-1">RecommendPanelProps</code>{' '}
          实时打分结果。五维透明打分条、
          <code className="rounded bg-black/30 px-1">verified / needs_review / theorycrafted</code>{' '}
          徽章过滤、平滑转阵卡片与按需 DeepSeek 深聊将由 Task D 零冲突替换本文件。
        </p>
      </div>

      {/* Governance Filter Toggle + Live Counts */}
      <div className="rounded-xl border border-[#243247] bg-[#161f2e]/80 p-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-200">包含理论构筑（theorycrafted）</span>
          <button
            type="button"
            role="switch"
            aria-checked={includeTheorycrafted}
            onClick={() => onToggleIncludeTheorycrafted()}
            className={`relative inline-flex h-5 w-9 items-center rounded-full transition ${
              includeTheorycrafted ? 'bg-[#38bdf8]' : 'bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
                includeTheorycrafted ? 'translate-x-4.5' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg border border-[#243247] bg-[#0b0f17] p-2">
            <div className="text-[10px] text-slate-400">本局可玩</div>
            <div className="font-mono text-base font-bold text-emerald-300">
              {recommendResult.playable.length}
            </div>
          </div>
          <div className="rounded-lg border border-[#243247] bg-[#0b0f17] p-2">
            <div className="text-[10px] text-slate-400">核心被Ban</div>
            <div className="font-mono text-base font-bold text-red-300">
              {recommendResult.blocked.length}
            </div>
          </div>
          <div className="rounded-lg border border-[#243247] bg-[#0b0f17] p-2">
            <div className="text-[10px] text-slate-400">已过滤</div>
            <div className="font-mono text-base font-bold text-slate-400">
              {recommendResult.filteredOut.length}
            </div>
          </div>
        </div>
      </div>

      {/* Live Playable Cards Preview (or M2 Core Bond Mindmap Fallback) */}
      {recommendResult.playable.length > 0 ? (
        <div className="space-y-2">
          {recommendResult.playable.slice(0, 4).map((item) => (
            <div
              key={item.card.archetypeId}
              className="rounded-xl border border-[#243247] bg-[#161f2e]/80 p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-bold text-slate-100">
                  {item.card.title}
                </span>
                <span className="font-mono text-xs font-bold text-[#f59e0b]">
                  {item.score.finalScore.toFixed(1)} 分
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => onOpenMindmap(item.card.archetypeId)}
                  className="rounded border border-[#38bdf8]/40 bg-[#38bdf8]/10 px-2 py-1 text-[11px] text-[#38bdf8]"
                >
                  切入思维导图
                </button>
                {item.card.stackingEngine.coreUnits.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onImportStacking(item.card.stackingEngine.coreUnits.map((u) => u.charId))
                    }
                    className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-300"
                  >
                    导入叠层
                  </button>
                )}
                {item.card.terminalCarries.mainCarries[0] && (
                  <button
                    type="button"
                    onClick={() => onImportDps(item.card.terminalCarries.mainCarries[0]!)}
                    className="rounded border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-300"
                  >
                    导入DPS
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-[#243247] bg-[#161f2e]/80 p-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
            <Sparkles className="h-3.5 w-3.5 text-[#f59e0b]" />
            <span>M3 社区攻略卡尚未填充 — 按本局存活核心盟约切入思维导图</span>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {aliveCoreBonds.map((bond) => (
              <button
                key={bond.bondId}
                type="button"
                onClick={() => onOpenMindmap(bond.bondId)}
                className="inline-flex items-center gap-1 rounded-md border border-[#243247] bg-[#0b0f17] px-2.5 py-1 text-xs text-slate-200 transition hover:border-[#38bdf8]/60 hover:text-[#38bdf8]"
              >
                <GitBranch className="h-3 w-3 text-[#38bdf8]" />
                {bond.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Optional AI Deep Chat Entry (Strictly Disabled/Offline when Key is Empty) */}
      <div className="rounded-xl border border-[#243247] bg-[#0b0f17]/80 p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs">
            <ShieldCheck
              className={`h-4 w-4 ${aiEnabled ? 'text-amber-400' : 'text-emerald-400'}`}
            />
            <span className="font-medium text-slate-200">
              {aiEnabled ? `按需深聊已就绪 (${aiConfig.model})` : '未配置 API Key · 全程零外网请求'}
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenAiSettings}
            className="inline-flex items-center gap-1 rounded-md border border-[#243247] bg-[#161f2e] px-2 py-1 text-[11px] text-slate-300 hover:border-[#38bdf8]/60 hover:text-[#38bdf8]"
          >
            <Settings className="h-3 w-3" />
            设置
          </button>
        </div>
      </div>
    </div>
  );
}
