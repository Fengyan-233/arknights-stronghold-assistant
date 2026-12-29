import { Gauge, Swords, Wrench } from 'lucide-react';
import type { DpsCalculatorPanelProps } from './contracts';
import { selectBondById, selectUnitById } from '../store/selectors';

export function DpsCalculatorPanel({
  bundle,
  banResult,
  initialCharId,
  externalBondStacks,
  onSelectUnit,
}: DpsCalculatorPanelProps) {
  const highTierCarries = banResult.aliveUnits
    .filter((u) => u.tier >= 5 && !u.isDiySlot && !u.isHidden)
    .sort((a, b) => b.tier - a.tier || b.baseStats.atk - a.baseStats.atk);

  const activeCarry =
    (initialCharId ? selectUnitById(bundle, initialCharId) : undefined) ?? highTierCarries[0];

  const bondStackEntries = Object.entries(externalBondStacks ?? {}).filter(([, v]) => v > 0);

  return (
    <div className="space-y-3.5">
      {/* Dev Handoff Slot Banner */}
      <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-rose-200">
          <Wrench className="h-4 w-4 text-rose-400" />
          <span>DPS 乘区计算器独立面板槽位（M2 并行任务 Task B）</span>
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-rose-100/80">
          已接入 <code className="rounded bg-black/30 px-1">DpsCalculatorPanelProps</code>{' '}
          实时状态。四段面板拆解、破甲/法穿四步顺序、30fps 攻速帧档位提示（
          <code className="rounded bg-black/30 px-1">aspdToNextFrame</code>）与防/抗曲线对比将由
          Gemini Web / GemLatch Task B 零冲突替换本文件。
        </p>
      </div>

      {/* Selected Carry Base Telemetry */}
      {activeCarry && (
        <div className="rounded-xl border border-[#243247] bg-[#161f2e]/80 p-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Swords className="h-4 w-4 text-rose-400" />
              <span className="text-xs font-bold text-slate-100">
                当前目标主 C：{activeCarry.name} ({activeCarry.tier}阶)
              </span>
            </div>
            <button
              type="button"
              onClick={() => onSelectUnit(activeCarry.chessId)}
              className="text-[11px] text-[#38bdf8] hover:underline"
            >
              定位节点
            </button>
          </div>
          <div className="mt-2.5 grid grid-cols-3 gap-2 rounded-lg border border-[#243247] bg-[#0b0f17]/80 p-2.5 text-center">
            <div>
              <div className="text-[10px] text-slate-500">白值攻击</div>
              <div className="font-mono text-sm font-bold text-slate-100">
                {activeCarry.baseStats.atk}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500">攻击间隔 (30fps)</div>
              <div className="font-mono text-sm font-bold text-[#38bdf8]">
                {activeCarry.baseStats.baseAttackTime.toFixed(2)}s (
                {Math.round(activeCarry.baseStats.baseAttackTime * 30)}f)
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500">伤害类型</div>
              <div className="font-mono text-sm font-bold text-amber-300">
                {activeCarry.baseStats.damageType}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* External Bond Stacks Received */}
      <div className="rounded-xl border border-[#243247] bg-[#161f2e]/80 p-3">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
          <Gauge className="h-3.5 w-3.5 text-[#38bdf8]" />
          <span>来自叠层引擎的动态盟约层数注入</span>
        </div>
        {bondStackEntries.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {bondStackEntries.map(([bondId, stacks]) => {
              const bond = selectBondById(bundle, bondId);
              return (
                <span
                  key={bondId}
                  className="rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-1 font-mono text-xs text-amber-200"
                >
                  {bond?.name ?? bondId}: {stacks} 层
                </span>
              );
            })}
          </div>
        ) : (
          <p className="mt-1.5 text-[11px] text-slate-400">
            暂未注入外部叠层数据；可在「叠层计算」面板一键推送层数，或在 Task B 中手动输入。
          </p>
        )}
      </div>

      {/* Alive 5-6 Tier Carry Quick Switcher */}
      <div className="rounded-xl border border-[#243247] bg-[#161f2e]/80 p-3">
        <div className="text-xs font-semibold text-slate-200">
          本局存活 5~6 阶主 C 备选 ({highTierCarries.length})
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {highTierCarries.slice(0, 12).map((u) => (
            <button
              key={u.chessId}
              type="button"
              onClick={() => onSelectUnit(u.chessId)}
              className={`rounded-md border px-2 py-1 text-[11px] transition ${
                activeCarry?.chessId === u.chessId
                  ? 'border-rose-400 bg-rose-500/20 text-rose-100'
                  : 'border-[#243247] bg-[#0b0f17] text-slate-300 hover:border-[#38bdf8]/60'
              }`}
            >
              {u.tier}阶 {u.name}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
