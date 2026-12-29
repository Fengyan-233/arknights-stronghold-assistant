import { AlertTriangle, Layers, Send, Sparkles, Wrench } from 'lucide-react';
import type { StackingCalculatorPanelProps } from './contracts';

const SIHEYUAN_NAMES = ['佩佩', '凛御银灰', '华法琳', '阿米娅', 'Mon3tr', '薇薇安娜'] as const;

export function StackingCalculatorPanel({
  bundle,
  banResult,
  initialCharIds,
  onSelectUnit,
  onHighlightSynergy,
  onSendBondStacksToDps,
}: StackingCalculatorPanelProps) {
  const aliveStackers = banResult.aliveUnits.filter(
    (u) => banResult.unitStatuses[u.chessId]?.isStackerCore && !u.isDiySlot,
  );

  const presetUnits = (initialCharIds ?? [])
    .map((id) => bundle.units.find((u) => u.charId === id || u.chessId === id))
    .filter((u): u is NonNullable<typeof u> => Boolean(u));

  const siheyuanStatus = SIHEYUAN_NAMES.map((name) => {
    const unit = bundle.units.find((u) => u.name === name);
    const alive = unit ? banResult.unitStatuses[unit.chessId]?.alive === true : false;
    return { name, unit, alive };
  });

  const aliveSiheyuanIds = siheyuanStatus
    .filter((s) => s.alive && s.unit)
    .map((s) => s.unit!.chessId);

  return (
    <div className="space-y-3.5">
      {/* Dev Handoff Slot Banner */}
      <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
          <Wrench className="h-4 w-4 text-amber-400" />
          <span>叠层计算器独立面板槽位（M2 并行任务 Task A）</span>
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-amber-100/80">
          已接入 <code className="rounded bg-black/30 px-1">StackingCalculatorPanelProps</code>{' '}
          实时状态。完整四合院拓扑编辑器、边界开关（<code className="rounded bg-black/30 px-1">MechanicsConfig</code>）与
          「严禁合金降次预警 (105 → 84)」将由 Gemini Web / GemLatch Task A 零冲突替换本文件。
        </p>
      </div>

      {/* Live Telemetry Summary */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-[#243247] bg-[#161f2e]/80 p-3">
          <div className="text-[11px] text-slate-400">本局存活叠层核心</div>
          <div className="mt-1 font-mono text-xl font-bold text-[#38bdf8]">
            {aliveStackers.length}
          </div>
        </div>
        <div className="rounded-xl border border-[#243247] bg-[#161f2e]/80 p-3">
          <div className="text-[11px] text-slate-400">四合院组件存活</div>
          <div className="mt-1 font-mono text-xl font-bold text-[#f59e0b]">
            {aliveSiheyuanIds.length}/{SIHEYUAN_NAMES.length}
          </div>
        </div>
      </div>

      {/* Imported Preset Units */}
      {presetUnits.length > 0 && (
        <div className="rounded-xl border border-[#38bdf8]/35 bg-[#161f2e]/80 p-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#38bdf8]">
            <Sparkles className="h-3.5 w-3.5" />
            <span>已从图谱/详情导入的干员 ({presetUnits.length})</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {presetUnits.map((u) => (
              <button
                key={u.chessId}
                type="button"
                onClick={() => onSelectUnit(u.chessId)}
                className="rounded-md border border-[#38bdf8]/40 bg-[#0b0f17] px-2 py-1 text-xs text-slate-100 hover:bg-[#38bdf8]/15"
              >
                {u.tier}阶 · {u.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Siheyuan Quick Survival Matrix */}
      <div className="rounded-xl border border-[#243247] bg-[#161f2e]/80 p-3">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
            <Layers className="h-3.5 w-3.5 text-amber-400" />
            四合院核心组件本局存活态
          </span>
          {onHighlightSynergy && aliveSiheyuanIds.length > 0 && (
            <button
              type="button"
              onClick={() => onHighlightSynergy(aliveSiheyuanIds)}
              className="text-[11px] text-[#38bdf8] hover:underline"
            >
              高亮协同
            </button>
          )}
        </div>
        <div className="mt-2 grid grid-cols-3 gap-1.5">
          {siheyuanStatus.map(({ name, unit, alive }) => (
            <button
              key={name}
              type="button"
              disabled={!unit}
              onClick={() => unit && onSelectUnit(unit.chessId)}
              className={`rounded-lg border px-2 py-1.5 text-xs transition ${
                alive
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:border-emerald-400'
                  : 'border-red-500/30 bg-red-500/10 text-red-300/70 line-through'
              }`}
            >
              {name}
            </button>
          ))}
        </div>

        {/* Classic White vs Elite Warfarin Reminder */}
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-red-500/35 bg-red-500/10 p-2.5 text-[11px] text-red-200">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
          <span>
            内置规则校验基准：金薇薇安娜(+14)+双金阿米娅(+4)下，白华法琳单场 <strong>105 层</strong> vs
            金华法琳 <strong>84 层</strong>（降次净亏 21 层）。
          </span>
        </div>

        {onSendBondStacksToDps && (
          <button
            type="button"
            onClick={() => onSendBondStacksToDps({ kjeragShip: 120, skillfulShip: 105 })}
            className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#243247] bg-[#0b0f17] px-3 py-2 text-xs text-slate-300 transition hover:border-[#38bdf8]/60 hover:text-[#38bdf8]"
          >
            <Send className="h-3.5 w-3.5" />
            预览：推送示例层数至 DPS 面板（谢拉格120 / 灵巧105）
          </button>
        )}
      </div>
    </div>
  );
}
