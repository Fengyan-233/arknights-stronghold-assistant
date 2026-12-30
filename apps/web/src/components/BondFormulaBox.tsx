import { useEffect, useMemo, useState } from 'react';
import { evaluateBondAtStacks, MAX_BOND_STACKS } from '@weishu/core-engine';
import type { BondDef } from '@weishu/shared-types';
import { Calculator, Lock, Sparkles } from 'lucide-react';
import { BondIcon } from './EntityIcons';

export interface BondFormulaBoxProps {
  bond: BondDef;
  /** Optional controlled stack count */
  stacks?: number;
  /** Optional callback when user edits stack count */
  onChangeStacks?: (stacks: number) => void;
  /** Default stack count when uncontrolled (default: 100) */
  defaultStacks?: number;
  /** Dense layout for list/overview cards */
  compact?: boolean;
  /** Render bond header row with icon & name */
  showHeader?: boolean;
  banned?: boolean;
  onSelectBond?: () => void;
  className?: string;
}

const FULL_PRESETS = [0, 50, 100, 200, 300, 999] as const;
const COMPACT_PRESETS = [50, 100, 200, 999] as const;

function clampStacks(raw: number): number {
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(MAX_BOND_STACKS, Math.floor(raw)));
}

export function BondFormulaBox({
  bond,
  stacks,
  onChangeStacks,
  defaultStacks = 100,
  compact = false,
  showHeader = false,
  banned = false,
  onSelectBond,
  className = '',
}: BondFormulaBoxProps) {
  const isControlled = typeof stacks === 'number';
  const [localStacks, setLocalStacks] = useState<number>(() => clampStacks(defaultStacks));
  const activeStacks = isControlled ? clampStacks(stacks) : localStacks;
  const [inputText, setInputText] = useState<string>(String(activeStacks));

  useEffect(() => {
    setInputText(String(activeStacks));
  }, [activeStacks, bond.bondId]);

  const commitStacks = (nextValue: number) => {
    const clamped = clampStacks(nextValue);
    if (!isControlled) {
      setLocalStacks(clamped);
    }
    setInputText(String(clamped));
    onChangeStacks?.(clamped);
  };

  const handleInputChange = (rawText: string) => {
    setInputText(rawText);
    if (rawText.trim() === '') {
      if (!isControlled) {
        setLocalStacks(0);
      }
      onChangeStacks?.(0);
      return;
    }
    const parsed = Number(rawText);
    if (Number.isFinite(parsed)) {
      const clamped = clampStacks(parsed);
      if (!isControlled) {
        setLocalStacks(clamped);
      }
      onChangeStacks?.(clamped);
    }
  };

  const evaluation = useMemo(
    () => evaluateBondAtStacks(bond, activeStacks),
    [bond, activeStacks],
  );

  const presets = compact ? COMPACT_PRESETS : FULL_PRESETS;

  return (
    <div
      className={`rounded-xl border transition ${
        banned
          ? 'border-red-500/35 bg-red-950/15'
          : 'border-[#243247] bg-[#0b0f17]/85'
      } ${compact ? 'p-2.5' : 'p-3'} ${className}`.trim()}
    >
      {/* Optional Bond Header */}
      {showHeader && (
        <div className="mb-2 flex items-center justify-between gap-2">
          {onSelectBond ? (
            <button
              type="button"
              onClick={onSelectBond}
              className="inline-flex min-w-0 items-center gap-1.5 text-left hover:text-[#38bdf8]"
            >
              <BondIcon bond={bond} size="xs" banned={banned} />
              <span
                className={`truncate text-xs font-bold ${
                  banned ? 'text-red-300 line-through' : 'text-slate-100'
                }`}
              >
                {bond.name}
              </span>
            </button>
          ) : (
            <div className="inline-flex min-w-0 items-center gap-1.5">
              <BondIcon bond={bond} size="xs" banned={banned} />
              <span
                className={`truncate text-xs font-bold ${
                  banned ? 'text-red-300 line-through' : 'text-slate-100'
                }`}
              >
                {bond.name}
              </span>
            </div>
          )}

          <div className="flex shrink-0 items-center gap-1">
            {bond.activeCounts.length > 0 && (
              <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                {bond.activeCounts.join('/')}人
              </span>
            )}
            {banned && (
              <span className="rounded border border-red-500/45 bg-red-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-red-200">
                已Ban
              </span>
            )}
          </div>
        </div>
      )}

      {/* Official Formula Summary & Parameter Chips */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-[#38bdf8]">
            <Calculator className="h-3 w-3" />
            官方公式
          </span>
          {evaluation.noStack ? (
            <span className="inline-flex items-center gap-1 rounded border border-slate-600/60 bg-slate-800/80 px-1.5 py-0.5 text-[10px] text-slate-300">
              <Lock className="h-2.5 w-2.5" />
              不可叠层 · 固定效果
            </span>
          ) : (
            <span className="font-mono text-[10px] text-amber-200/90">
              {evaluation.formulaSummary}
            </span>
          )}
        </div>

        {!evaluation.noStack && evaluation.params.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {evaluation.params.map((param) => (
              <span
                key={param.index}
                className="inline-flex items-center gap-1 rounded-md border border-[#243247] bg-[#161f2e] px-1.5 py-0.5 font-mono text-[10px] text-slate-300"
              >
                <span>{param.formulaText}</span>
                <span className="text-slate-500">→</span>
                <span className="font-bold text-[#38bdf8]">{param.valueText}</span>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Stackable Bond Input + Live Evaluated Final Effect */}
      {!evaluation.noStack ? (
        <div className="mt-2.5 space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <label
              htmlFor={`bond-stack-${bond.bondId}-${compact ? 'c' : 'f'}`}
              className="text-[11px] font-medium text-slate-400"
            >
              试算层数
            </label>
            <input
              id={`bond-stack-${bond.bondId}-${compact ? 'c' : 'f'}`}
              aria-label={`${bond.name} 试算层数`}
              type="number"
              min={0}
              max={MAX_BOND_STACKS}
              step={1}
              value={inputText}
              onChange={(e) => handleInputChange(e.target.value)}
              onBlur={() => setInputText(String(activeStacks))}
              className="w-20 rounded-md border border-[#38bdf8]/45 bg-[#111827] px-2 py-1 font-mono text-xs font-bold text-[#38bdf8] focus:border-[#38bdf8] focus:outline-none"
            />
            <div className="flex flex-wrap items-center gap-1">
              {presets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => commitStacks(preset)}
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] transition ${
                    activeStacks === preset
                      ? 'border-[#38bdf8]/60 bg-[#38bdf8]/20 font-semibold text-[#38bdf8]'
                      : 'border-[#243247] bg-[#161f2e] text-slate-400 hover:border-slate-500 hover:text-slate-200'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Live Final Effect Output */}
          <div className="rounded-lg border border-[#38bdf8]/30 bg-[#111827]/90 px-2.5 py-2">
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <span className="font-semibold text-emerald-300">
                {activeStacks} 层最终效果
              </span>
              {evaluation.params.length > 0 && (
                <span className="font-mono text-slate-400">
                  {evaluation.params.map((p) => p.valueText).join(' / ')}
                </span>
              )}
            </div>
            <p className="mt-1 break-words text-[11px] leading-relaxed text-slate-100">
              {evaluation.renderedAtStacks || bond.descRendered}
            </p>
          </div>

          {/* Milestones */}
          {evaluation.milestones.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {evaluation.milestones.map((ms, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center gap-1 rounded border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-200"
                >
                  <Sparkles className="h-2.5 w-2.5 shrink-0 text-amber-400" />
                  {ms}
                </span>
              ))}
            </div>
          )}
        </div>
      ) : (
        <p className="mt-2 break-words rounded-lg border border-[#243247] bg-[#111827]/75 px-2.5 py-2 text-[11px] leading-relaxed text-slate-200">
          {evaluation.renderedAtStacks || bond.descRendered}
        </p>
      )}
    </div>
  );
}
