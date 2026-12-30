import { useMemo, useState } from 'react';
import type {
  BanSimulationResult,
  StrongholdBundle,
  UnitTier,
} from '@weishu/shared-types';
import {
  Calculator,
  CheckCircle2,
  CloudDownload,
  Database,
  FileUp,
  GitBranch,
  Layers,
  RotateCcw,
  Sparkles,
  AlertCircle,
} from 'lucide-react';
import { BondFormulaBox } from '../components/BondFormulaBox';
import { BondIcon } from '../components/EntityIcons';
import { NodeInspectorCard } from '../components/NodeInspectorCard';
import type { BundleSource, SelectedEntity } from './contracts';
import { getPlatformAdapter } from '../platform/adapter';
import {
  selectCoreBonds,
  selectSpecialBonds,
  selectSubBenchBonds,
  selectSubCombatBonds,
} from '../store/selectors';

export interface BondOverviewPanelProps {
  bundle: StrongholdBundle;
  bundleSource: BundleSource;
  banResult: BanSimulationResult;
  selectedEntity: SelectedEntity | null;
  lockedWantBondIds: string[];
  onSelectEntity: (entity: SelectedEntity | null) => void;
  onOpenMindmapFor: (focusId: string) => void;
  onImportStackingPreset: (unitIds: string[]) => void;
  onImportDpsPreset: (charId: string) => void;
  onJumpRetrievalForUnit: (unitId: string) => void;
  onToggleBanBond: (bondId: string) => void;
  onToggleWantBond: (bondId: string) => void;
  onImportCustomBundle: (raw: string) => Promise<void>;
  onResetBundleToEmbedded: () => Promise<void>;
  onOpenDataUpdate?: () => void;
}

const TIERS: readonly UnitTier[] = [1, 2, 3, 4, 5, 6];

const TIER_BAR_COLOR: Record<UnitTier, string> = {
  1: 'bg-slate-400',
  2: 'bg-emerald-400',
  3: 'bg-sky-400',
  4: 'bg-violet-400',
  5: 'bg-amber-400',
  6: 'bg-rose-400',
};

export function BondOverviewPanel({
  bundle,
  bundleSource,
  banResult,
  selectedEntity,
  lockedWantBondIds,
  onSelectEntity,
  onOpenMindmapFor,
  onImportStackingPreset,
  onImportDpsPreset,
  onJumpRetrievalForUnit,
  onToggleBanBond,
  onToggleWantBond,
  onImportCustomBundle,
  onResetBundleToEmbedded,
  onOpenDataUpdate,
}: BondOverviewPanelProps) {
  const [importStatus, setImportStatus] = useState<{
    kind: 'idle' | 'loading' | 'success' | 'error';
    message?: string;
  }>({ kind: 'idle' });

  // Bond formula & stack calculator state
  const [formulaCategory, setFormulaCategory] = useState<'core' | 'sub_combat' | 'bench_special'>(
    'core',
  );
  const [globalStacks, setGlobalStacks] = useState<number>(100);
  const [globalStacksText, setGlobalStacksText] = useState<string>('100');
  const [perBondStacks, setPerBondStacks] = useState<Record<string, number>>({});
  const [hideBannedInFormula, setHideBannedInFormula] = useState<boolean>(false);

  const coreBonds = useMemo(() => selectCoreBonds(bundle), [bundle]);
  const subCombatBonds = useMemo(() => selectSubCombatBonds(bundle), [bundle]);
  const benchSpecialBonds = useMemo(
    () => [...selectSubBenchBonds(bundle), ...selectSpecialBonds(bundle)],
    [bundle],
  );

  const displayedFormulaBonds = useMemo(() => {
    const rawList =
      formulaCategory === 'core'
        ? coreBonds
        : formulaCategory === 'sub_combat'
          ? subCombatBonds
          : benchSpecialBonds;

    return rawList
      .filter((b) => !(hideBannedInFormula && banResult.bondSummaries[b.bondId]?.isBanned))
      .sort((a, b) => {
        const aBanned = banResult.bondSummaries[a.bondId]?.isBanned ? 1 : 0;
        const bBanned = banResult.bondSummaries[b.bondId]?.isBanned ? 1 : 0;
        if (aBanned !== bBanned) return aBanned - bBanned;
        return a.identifier - b.identifier;
      });
  }, [
    formulaCategory,
    coreBonds,
    subCombatBonds,
    benchSpecialBonds,
    hideBannedInFormula,
    banResult.bondSummaries,
  ]);

  const handleGlobalStacksChange = (rawText: string) => {
    setGlobalStacksText(rawText);
    if (rawText.trim() === '') {
      setGlobalStacks(0);
      return;
    }
    const num = Number(rawText);
    if (Number.isFinite(num)) {
      setGlobalStacks(Math.max(0, Math.min(999, Math.floor(num))));
    }
  };

  const applyGlobalPreset = (val: number) => {
    setGlobalStacks(val);
    setGlobalStacksText(String(val));
  };

  const hasPerBondOverrides = Object.keys(perBondStacks).length > 0;
  const aliveStackerUnits = banResult.aliveUnits
    .filter((u) => banResult.unitStatuses[u.chessId]?.isStackerCore && !u.isDiySlot)
    .sort((a, b) => b.tier - a.tier);

  const siheyuanCharIds = ['佩佩', '凛御银灰', '华法琳', '阿米娅', 'Mon3tr', '薇薇安娜']
    .map((name) => banResult.aliveUnits.find((u) => u.name === name)?.charId)
    .filter((id): id is string => Boolean(id));

  const handlePickLocalBundle = async () => {
    setImportStatus({ kind: 'loading', message: '正在读取本地 JSON 数据包…' });
    try {
      const adapter = getPlatformAdapter();
      const raw = await adapter.pickLocalFile('.json,application/json');
      if (!raw) {
        setImportStatus({ kind: 'idle' });
        return;
      }
      await onImportCustomBundle(raw);
      setImportStatus({
        kind: 'success',
        message: '本地数据包校验通过并已离线生效（无需重启）。',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '导入失败，请确认 JSON 结构完整';
      setImportStatus({ kind: 'error', message });
    }
  };

  const handleResetBundle = async () => {
    setImportStatus({ kind: 'loading', message: '正在恢复内嵌离线包…' });
    try {
      await onResetBundleToEmbedded();
      setImportStatus({
        kind: 'success',
        message: '已恢复至内嵌离线数据包。',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '恢复失败';
      setImportStatus({ kind: 'error', message });
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. Selected Node Inspector */}
      <NodeInspectorCard
        bundle={bundle}
        banResult={banResult}
        selectedEntity={selectedEntity}
        lockedWantBondIds={lockedWantBondIds}
        onSelectEntity={onSelectEntity}
        onOpenMindmapFor={onOpenMindmapFor}
        onImportStackingPreset={onImportStackingPreset}
        onImportDpsPreset={onImportDpsPreset}
        onJumpRetrievalForUnit={onJumpRetrievalForUnit}
        onToggleBanBond={onToggleBanBond}
        onToggleWantBond={onToggleWantBond}
      />

      {/* 1.5 Bond Effect Formula & Instant Stack Query */}
      <section className="rounded-xl border border-[#243247] bg-[#161f2e]/80 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-xs font-bold text-slate-100">
            <Calculator className="h-3.5 w-3.5 text-[#38bdf8]" />
            盟约效果公式与层数速查
          </h3>
          <label className="inline-flex cursor-pointer items-center gap-1 text-[10px] text-slate-300">
            <input
              type="checkbox"
              checked={hideBannedInFormula}
              onChange={(e) => setHideBannedInFormula(e.target.checked)}
              className="accent-[#38bdf8]"
            />
            仅看存活
          </label>
        </div>

        {/* Category Tabs */}
        <div className="mt-2.5 grid grid-cols-3 gap-1 rounded-lg border border-[#243247] bg-[#0b0f17] p-0.5 text-[11px]">
          {(
            [
              { id: 'core', label: `核心盟约 (${coreBonds.length})` },
              { id: 'sub_combat', label: `战斗附加 (${subCombatBonds.length})` },
              { id: 'bench_special', label: `整备/特殊 (${benchSpecialBonds.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFormulaCategory(tab.id)}
              className={`min-h-[28px] rounded-md px-1.5 py-1 font-medium transition ${
                formulaCategory === tab.id
                  ? 'bg-[#38bdf8] font-semibold text-slate-950'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Unified Global Stack Input */}
        <div className="mt-2.5 rounded-lg border border-[#243247] bg-[#0b0f17]/80 p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <label
                htmlFor="global-bond-stacks-input"
                className="text-[11px] font-medium text-slate-300"
              >
                统一试算层数
              </label>
              <input
                id="global-bond-stacks-input"
                aria-label="统一试算层数"
                type="number"
                min={0}
                max={999}
                step={1}
                value={globalStacksText}
                onChange={(e) => handleGlobalStacksChange(e.target.value)}
                onBlur={() => setGlobalStacksText(String(globalStacks))}
                className="w-20 rounded-md border border-[#38bdf8]/50 bg-[#111827] px-2 py-1 font-mono text-xs font-bold text-[#38bdf8] focus:border-[#38bdf8] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {([50, 100, 200, 300, 999] as const).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => applyGlobalPreset(preset)}
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] transition ${
                    globalStacks === preset
                      ? 'border-[#38bdf8]/60 bg-[#38bdf8]/20 font-semibold text-[#38bdf8]'
                      : 'border-[#243247] bg-[#161f2e] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {preset}层
                </button>
              ))}
              {hasPerBondOverrides && (
                <button
                  type="button"
                  onClick={() => setPerBondStacks({})}
                  className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-200 hover:bg-amber-500/20"
                >
                  同步全部
                </button>
              )}
            </div>
          </div>
          <p className="mt-1 text-[10px] text-slate-500">
            输入统一层数（0~999 硬上限）可横向对比全部盟约收益，下方任意单个盟约也可独立改层数试算。
          </p>
        </div>

        {/* Formula Cards */}
        <div className="mt-2.5 space-y-2">
          {displayedFormulaBonds.length === 0 ? (
            <p className="py-3 text-center text-[11px] text-slate-500">
              当前分类下暂无符合筛选条件的盟约。
            </p>
          ) : (
            displayedFormulaBonds.map((bond) => {
              const isBanned = Boolean(banResult.bondSummaries[bond.bondId]?.isBanned);
              const effectiveStacks = perBondStacks[bond.bondId] ?? globalStacks;
              return (
                <BondFormulaBox
                  key={bond.bondId}
                  bond={bond}
                  stacks={effectiveStacks}
                  onChangeStacks={(val) =>
                    setPerBondStacks((prev) => ({ ...prev, [bond.bondId]: val }))
                  }
                  compact
                  showHeader
                  banned={isBanned}
                  onSelectBond={() => onSelectEntity({ kind: 'bond', id: bond.bondId })}
                />
              );
            })
          )}
        </div>
      </section>

      {/* 2. Remaining Pool Compression by Tier 1-6 */}
      <section className="rounded-xl border border-[#243247] bg-[#161f2e]/70 p-3.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold tracking-wide text-slate-200">
            1~6 阶剩余牌库压缩率
          </h3>
          <span className="font-mono text-[11px] text-[#38bdf8]">
            {banResult.aliveVisibleShopUnits} / {banResult.totalVisibleShopUnits} (
            {Math.round(banResult.overallCompressionRate * 1000) / 10}% 压缩)
          </span>
        </div>

        <div className="mt-2.5 space-y-2">
          {TIERS.map((tier) => {
            const stat = banResult.tierStats[tier];
            const survivalPct = Math.round(stat.survivalRate * 100);
            const compressPct = Math.round(stat.compressionRate * 100);
            return (
              <div key={tier} className="space-y-0.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-slate-300">{tier} 阶池</span>
                  <div className="flex items-center gap-2 font-mono">
                    <span className="text-slate-200">
                      {stat.aliveVisibleShopUnits}/{stat.totalVisibleShopUnits}
                    </span>
                    <span
                      className={`w-11 text-right text-[10px] ${
                        compressPct > 0 ? 'text-amber-300' : 'text-slate-500'
                      }`}
                    >
                      {compressPct > 0 ? `-${compressPct}%` : '满池'}
                    </span>
                  </div>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#0b0f17]">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${TIER_BAR_COLOR[tier]}`}
                    style={{ width: `${survivalPct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. Alive Core Bonds & Stacker Cores Summary */}
      <section className="rounded-xl border border-[#243247] bg-[#161f2e]/70 p-3.5">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
            <Sparkles className="h-3.5 w-3.5 text-[#f59e0b]" />
            核心盟约存活速览
          </h3>
          <span className="font-mono text-[10px] text-slate-400">
            存活 {coreBonds.filter((b) => !banResult.bondSummaries[b.bondId]?.isBanned).length}/
            {coreBonds.length}
          </span>
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-1.5">
          {coreBonds.map((bond) => {
            const summary = banResult.bondSummaries[bond.bondId];
            const isBanned = summary?.isBanned ?? false;
            const isWant = lockedWantBondIds.includes(bond.bondId);
            return (
              <div
                key={bond.bondId}
                className={`flex items-center justify-between rounded-lg border px-2 py-1.5 text-xs transition ${
                  isBanned
                    ? 'border-red-500/25 bg-red-500/5 text-slate-500'
                    : isWant
                      ? 'border-emerald-400/50 bg-emerald-500/10 text-emerald-100'
                      : 'border-[#243247] bg-[#0b0f17]/75 text-slate-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectEntity({ kind: 'bond', id: bond.bondId })}
                  className="flex min-w-0 flex-1 items-center justify-between gap-1 text-left"
                >
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <BondIcon bond={bond} size="xs" banned={isBanned} />
                    <span className={`truncate font-medium ${isBanned ? 'line-through' : ''}`}>
                      {bond.name}
                    </span>
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">
                    {summary?.aliveUnits.length ?? 0}/{summary?.totalUnits ?? 0}
                  </span>
                </button>
                {!isBanned && (
                  <button
                    type="button"
                    onClick={() => onOpenMindmapFor(bond.bondId)}
                    title={`打开 ${bond.name} 玩法攻略`}
                    className="ml-1.5 rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-[#38bdf8]"
                  >
                    <GitBranch className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Alive Stacker Cores */}
        <div className="mt-3.5 border-t border-[#243247] pt-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
              <Layers className="h-3.5 w-3.5 text-[#38bdf8]" />
              存活叠层核心 ({aliveStackerUnits.length})
            </span>
            {siheyuanCharIds.length > 0 && (
              <button
                type="button"
                onClick={() => onImportStackingPreset(siheyuanCharIds)}
                className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300 hover:bg-amber-500/25"
              >
                导入存活四合院({siheyuanCharIds.length})
              </button>
            )}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {aliveStackerUnits.slice(0, 16).map((u) => (
              <button
                key={u.chessId}
                type="button"
                onClick={() => onSelectEntity({ kind: 'unit', id: u.chessId })}
                className="inline-flex items-center gap-1 rounded-md border border-[#243247] bg-[#0b0f17] px-2 py-1 text-[11px] text-slate-200 transition hover:border-[#38bdf8]/60 hover:text-[#38bdf8]"
              >
                <span className="font-mono text-[10px] text-amber-300">{u.tier}</span>
                <span>{u.name}</span>
              </button>
            ))}
            {aliveStackerUnits.length > 16 && (
              <span className="self-center text-[10px] text-slate-500">
                +{aliveStackerUnits.length - 16} 名
              </span>
            )}
          </div>
        </div>
      </section>

      {/* 4. Offline Local JSON Bundle Management */}
      <section className="rounded-xl border border-[#243247] bg-[#161f2e]/70 p-3.5">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
            <Database className="h-3.5 w-3.5 text-emerald-400" />
            离线静态数据包（免重装热更）
          </h3>
          <span
            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
              bundleSource === 'imported'
                ? 'bg-amber-500/15 text-amber-300'
                : 'bg-emerald-500/15 text-emerald-300'
            }`}
          >
            {bundleSource === 'imported' ? '已导入本地包' : '内嵌离线包'}
          </span>
        </div>

        <div className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1 rounded-lg border border-[#243247] bg-[#0b0f17]/75 p-2.5 font-mono text-[10px] text-slate-400">
          <div>赛季：{bundle.manifest.seasonId}</div>
          <div>补丁：{bundle.manifest.patchVersion}</div>
          <div className="truncate">数据：{bundle.manifest.gameDataVersion}</div>
          <div className="truncate">包版：{bundle.manifest.bundleVersion}</div>
        </div>

        <div className="mt-2.5 flex flex-wrap gap-2">
          {onOpenDataUpdate && (
            <button
              type="button"
              onClick={onOpenDataUpdate}
              className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#f59e0b]/45 bg-[#f59e0b]/15 px-3 py-1.5 text-xs font-medium text-[#f59e0b] transition hover:bg-[#f59e0b]/25"
            >
              <CloudDownload className="h-3.5 w-3.5" />
              热更新 / 数据管理
            </button>
          )}

          <button
            type="button"
            disabled={importStatus.kind === 'loading'}
            onClick={() => void handlePickLocalBundle()}
            className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#38bdf8]/45 bg-[#38bdf8]/15 px-3 py-1.5 text-xs font-medium text-[#38bdf8] transition hover:bg-[#38bdf8]/25 disabled:opacity-50"
          >
            <FileUp className="h-3.5 w-3.5" />
            手动导入本地 JSON 数据包
          </button>

          {bundleSource === 'imported' && (
            <button
              type="button"
              disabled={importStatus.kind === 'loading'}
              onClick={() => void handleResetBundle()}
              className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border border-[#243247] bg-[#0b0f17] px-2.5 py-1.5 text-xs text-slate-300 hover:border-slate-500 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              恢复内嵌
            </button>
          )}
        </div>

        {importStatus.kind !== 'idle' && importStatus.message && (
          <div
            className={`mt-2 flex items-start gap-1.5 rounded-lg border px-2.5 py-2 text-[11px] ${
              importStatus.kind === 'error'
                ? 'border-red-500/40 bg-red-500/10 text-red-200'
                : importStatus.kind === 'success'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                  : 'border-[#243247] bg-[#0b0f17] text-slate-300'
            }`}
          >
            {importStatus.kind === 'error' ? (
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
            )}
            <span>{importStatus.message}</span>
          </div>
        )}
      </section>
    </div>
  );
}
