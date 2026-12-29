import { useState } from 'react';
import type {
  BanSimulationResult,
  BondDef,
  ForwardRadarResult,
  StrongholdBundle,
  UnitTier,
} from '@weishu/shared-types';
import {
  Ban,
  ChevronDown,
  ChevronUp,
  Database,
  Lock,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  RotateCcw,
  Settings,
  Shield,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { AiConfig, BundleSource } from '../panels/contracts';
import type { PlatformKind } from '../platform';
import {
  selectBanHeaderSummary,
  selectCoreBonds,
  selectSubBenchBonds,
  selectSubCombatBonds,
} from '../store/selectors';

export interface BanTopBarProps {
  bundle: StrongholdBundle;
  selectedModeId: string;
  dynamicBannedBondIds: string[];
  lockedWantBondIds: string[];
  shopLevelL: UnitTier;
  banResult: BanSimulationResult;
  forwardRadar: ForwardRadarResult;
  drawerOpen: boolean;
  aiConfig: AiConfig;
  bundleSource?: BundleSource;
  platformKind?: PlatformKind;
  alwaysOnTop?: boolean;
  onSelectMode: (modeId: string) => void;
  onToggleBanBond: (bondId: string) => void;
  onToggleWantBond: (bondId: string) => void;
  onClearBans: () => void;
  onChangeShopLevelL: (level: UnitTier) => void;
  onToggleDrawer: () => void;
  onOpenAiSettings: () => void;
  onOpenDataUpdate?: () => void;
  onToggleAlwaysOnTop?: () => void;
}

const LEVELS: readonly UnitTier[] = [1, 2, 3, 4, 5, 6];

export function BanTopBar({
  bundle,
  selectedModeId,
  dynamicBannedBondIds,
  lockedWantBondIds,
  shopLevelL,
  banResult,
  forwardRadar,
  drawerOpen,
  aiConfig,
  bundleSource = 'embedded',
  platformKind = 'web',
  alwaysOnTop = false,
  onSelectMode,
  onToggleBanBond,
  onToggleWantBond,
  onClearBans,
  onChangeShopLevelL,
  onToggleDrawer,
  onOpenAiSettings,
  onOpenDataUpdate,
  onToggleAlwaysOnTop,
}: BanTopBarProps) {
  const [pcChipsExpanded, setPcChipsExpanded] = useState(true);
  const [mobileOverlayOpen, setMobileOverlayOpen] = useState(false);
  const [mobileTapMode, setMobileTapMode] = useState<'ban' | 'want'>('ban');

  const coreBonds = selectCoreBonds(bundle);
  const subCombatBonds = selectSubCombatBonds(bundle);
  const subBenchBonds = selectSubBenchBonds(bundle);
  const summary = selectBanHeaderSummary(banResult, forwardRadar);
  const aiConfigured = aiConfig.apiKey.trim().length > 0;

  const renderDesktopChip = (bond: BondDef, tone: 'core' | 'sub') => {
    const bondSummary = banResult.bondSummaries[bond.bondId];
    const isModeInactive = bondSummary?.isModeInactive ?? false;
    const isDynamicBanned = dynamicBannedBondIds.includes(bond.bondId);
    const isBanned = isModeInactive || isDynamicBanned;
    const isWant = lockedWantBondIds.includes(bond.bondId);
    const aliveCount = bondSummary?.aliveUnits.length ?? 0;

    let styleClass =
      tone === 'core'
        ? 'border-[#f59e0b]/40 bg-[#161f2e] text-slate-100 hover:border-[#f59e0b] hover:bg-[#f59e0b]/15'
        : 'border-[#38bdf8]/35 bg-[#161f2e] text-slate-200 hover:border-[#38bdf8] hover:bg-[#38bdf8]/15';

    if (isModeInactive) {
      styleClass =
        'cursor-not-allowed border-slate-700/70 bg-slate-900/70 text-slate-500 line-through opacity-70';
    } else if (isDynamicBanned) {
      styleClass =
        'border-[#ef4444]/80 bg-[#ef4444]/20 text-red-200 line-through shadow-inner shadow-red-950/50 hover:bg-[#ef4444]/30';
    } else if (isWant) {
      styleClass =
        'border-emerald-400/80 bg-emerald-500/20 text-emerald-100 ring-1 ring-emerald-400/50 hover:bg-emerald-500/30';
    }

    return (
      <button
        key={bond.bondId}
        type="button"
        disabled={isModeInactive}
        onClick={() => onToggleBanBond(bond.bondId)}
        onContextMenu={(e) => {
          e.preventDefault();
          if (!isModeInactive) {
            onToggleWantBond(bond.bondId);
          }
        }}
        title={
          isModeInactive
            ? `${bond.name}：当前模式静态禁用`
            : `${bond.name}（存活 ${aliveCount} 人）— 左键切换 Ban，右键锁定「想玩盟约」`
        }
        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition select-none ${styleClass}`}
      >
        {isModeInactive ? (
          <Lock className="h-3 w-3 shrink-0 text-slate-500" />
        ) : isDynamicBanned ? (
          <Ban className="h-3 w-3 shrink-0 text-red-400" />
        ) : isWant ? (
          <Pin className="h-3 w-3 shrink-0 text-emerald-300" />
        ) : null}
        <span>{bond.name}</span>
        <span
          className={`font-mono text-[10px] ${
            isBanned ? 'text-red-300/70' : isWant ? 'text-emerald-200' : 'text-slate-400'
          }`}
        >
          {aliveCount}
        </span>
      </button>
    );
  };

  const renderMobileTouchButton = (bond: BondDef, tone: 'core' | 'sub') => {
    const bondSummary = banResult.bondSummaries[bond.bondId];
    const isModeInactive = bondSummary?.isModeInactive ?? false;
    const isDynamicBanned = dynamicBannedBondIds.includes(bond.bondId);
    const isWant = lockedWantBondIds.includes(bond.bondId);
    const aliveCount = bondSummary?.aliveUnits.length ?? 0;

    let styleClass =
      tone === 'core'
        ? 'border-[#f59e0b]/40 bg-[#161f2e] text-slate-100'
        : 'border-[#38bdf8]/35 bg-[#161f2e] text-slate-200';

    if (isModeInactive) {
      styleClass = 'border-slate-800 bg-slate-900/60 text-slate-500 line-through opacity-60';
    } else if (isDynamicBanned) {
      styleClass = 'border-[#ef4444] bg-[#ef4444]/25 text-red-100 line-through';
    } else if (isWant) {
      styleClass = 'border-emerald-400 bg-emerald-500/20 text-emerald-100';
    }

    return (
      <button
        key={bond.bondId}
        type="button"
        disabled={isModeInactive}
        onClick={() => {
          if (mobileTapMode === 'ban') {
            onToggleBanBond(bond.bondId);
          } else {
            onToggleWantBond(bond.bondId);
          }
        }}
        className={`flex min-h-[44px] items-center justify-between rounded-lg border px-3 py-2 text-xs font-medium transition active:scale-[0.98] ${styleClass}`}
      >
        <span className="flex items-center gap-1.5 truncate">
          {isModeInactive ? (
            <Lock className="h-3.5 w-3.5 shrink-0" />
          ) : isDynamicBanned ? (
            <Ban className="h-3.5 w-3.5 shrink-0 text-red-400" />
          ) : isWant ? (
            <Pin className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
          ) : null}
          <span className="truncate">{bond.name}</span>
        </span>
        <span className="ml-1 font-mono text-[11px] opacity-80">{aliveCount}</span>
      </button>
    );
  };

  return (
    <>
      <header className="rhodes-panel pt-safe relative z-30 shrink-0 border-x-0 border-t-0">
        {/* ================= DESKTOP HEADER (>= 768px) ================= */}
        <div className="hidden md:block">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2">
            {/* Left: Brand + Mode + Level L */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-md border border-[#38bdf8]/40 bg-[#38bdf8]/15 text-[#38bdf8]">
                  <Shield className="h-4 w-4" />
                </div>
                <div className="leading-tight">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-bold tracking-wide text-slate-100">
                      卫戍协议·规程
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenDataUpdate?.()}
                      title={`当前数据包 ${bundle.manifest.bundleVersion}（点击管理数据包与热更新）`}
                      className="rounded border border-[#f59e0b]/35 bg-[#f59e0b]/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#f59e0b] transition hover:border-[#f59e0b] hover:bg-[#f59e0b]/25"
                    >
                      {bundle.manifest.patchVersion}
                    </button>
                  </div>
                </div>
              </div>

              <div className="h-4 w-px bg-[#243247]" />

              {/* Mode Selector */}
              <label className="flex items-center gap-1.5 text-xs text-slate-400">
                <span>模式</span>
                <select
                  aria-label="选择游戏模式"
                  value={selectedModeId}
                  onChange={(e) => onSelectMode(e.target.value)}
                  className="max-w-[180px] rounded-md border border-[#243247] bg-[#0b0f17] px-2 py-1 text-xs font-medium text-slate-100 outline-none focus:border-[#38bdf8]"
                >
                  {bundle.modes.map((m) => (
                    <option key={m.modeId} value={m.modeId}>
                      {m.name}
                      {m.inactiveBondIdList.length > 0
                        ? ` (静禁${m.inactiveBondIdList.length})`
                        : ' (全26盟约)'}
                    </option>
                  ))}
                </select>
              </label>

              {/* Shop Level L Quick Pills */}
              <div className="flex items-center gap-1 rounded-md border border-[#243247] bg-[#0b0f17] p-0.5">
                <span className="px-1.5 text-[11px] text-slate-400">本数L</span>
                {LEVELS.map((lv) => (
                  <button
                    key={lv}
                    type="button"
                    onClick={() => onChangeShopLevelL(lv)}
                    className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold transition ${
                      shopLevelL === lv
                        ? 'bg-[#38bdf8] text-slate-950'
                        : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {lv}
                  </button>
                ))}
              </div>
            </div>

            {/* Right: Ban Telemetry + Actions */}
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-2 rounded-lg border border-[#243247] bg-[#0b0f17]/80 px-2.5 py-1 text-xs">
                <span className="flex items-center gap-1 font-medium text-red-300">
                  <Ban className="h-3.5 w-3.5 text-[#ef4444]" />
                  已Ban <strong className="font-mono">{summary.totalEffectiveBans}</strong>
                  <span className="text-[10px] text-slate-400">
                    (核{summary.bannedCoreCount}/副{summary.bannedSubCount})
                  </span>
                </span>
                <span className="text-slate-600">|</span>
                <span className="text-slate-300">
                  存活{' '}
                  <strong className="font-mono text-[#38bdf8]">
                    {summary.aliveVisibleUnits}/{summary.totalVisibleUnits}
                  </strong>
                  {summary.compressionPct > 0 && (
                    <span className="ml-1 font-mono text-[10px] text-amber-300">
                      -{summary.compressionPct}%
                    </span>
                  )}
                </span>
                <span className="text-slate-600">|</span>
                <span className="text-emerald-300">
                  必出 <strong className="font-mono">{summary.guaranteedHitCount}</strong>
                </span>
              </div>

              <button
                type="button"
                disabled={dynamicBannedBondIds.length === 0}
                onClick={onClearBans}
                className="inline-flex items-center gap-1 rounded-md border border-[#243247] bg-[#161f2e] px-2.5 py-1 text-xs text-slate-200 transition hover:border-red-400/50 hover:text-red-200 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                清空Ban
              </button>

              <button
                type="button"
                onClick={() => setPcChipsExpanded((v) => !v)}
                className="inline-flex items-center gap-1 rounded-md border border-[#243247] bg-[#161f2e] px-2.5 py-1 text-xs text-slate-200 transition hover:border-[#38bdf8]/60"
              >
                {pcChipsExpanded ? (
                  <>
                    <ChevronUp className="h-3.5 w-3.5" />
                    收起Ban栏
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3.5 w-3.5" />
                    展开Ban栏
                  </>
                )}
              </button>

              {platformKind === 'tauri' && (
                <button
                  type="button"
                  onClick={() => onToggleAlwaysOnTop?.()}
                  aria-pressed={alwaysOnTop}
                  title={alwaysOnTop ? '取消窗口置顶' : '窗口置顶（Always-on-Top）'}
                  className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs transition ${
                    alwaysOnTop
                      ? 'border-amber-400/70 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                      : 'border-[#243247] bg-[#161f2e] text-slate-200 hover:border-[#38bdf8]/60'
                  }`}
                >
                  <Pin className="h-3.5 w-3.5" />
                  <span>置顶</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onOpenDataUpdate?.()}
                title={`数据包管理与免重装热更新（当前：${bundle.manifest.bundleVersion}）`}
                className="relative inline-flex items-center gap-1 rounded-md border border-[#243247] bg-[#161f2e] px-2.5 py-1 text-xs text-slate-200 transition hover:border-[#38bdf8]/60"
              >
                <Database className="h-3.5 w-3.5 text-[#38bdf8]" />
                <span>数据包</span>
                <span
                  className={`h-2 w-2 rounded-full ${
                    bundleSource === 'imported' ? 'bg-amber-400' : 'bg-emerald-400'
                  }`}
                />
              </button>

              <button
                type="button"
                onClick={onOpenAiSettings}
                title={aiConfigured ? 'AI 按需深聊已配置' : '纯离线模式（点击可选配置 API）'}
                className="relative inline-flex items-center gap-1 rounded-md border border-[#243247] bg-[#161f2e] px-2.5 py-1 text-xs text-slate-200 transition hover:border-[#38bdf8]/60"
              >
                <Settings className="h-3.5 w-3.5" />
                <span>AI</span>
                <span
                  className={`h-2 w-2 rounded-full ${
                    aiConfigured ? 'bg-amber-400' : 'bg-emerald-400'
                  }`}
                />
              </button>

              <button
                type="button"
                onClick={onToggleDrawer}
                title={drawerOpen ? '收起右侧工作台' : '展开右侧工作台'}
                className="inline-flex items-center gap-1 rounded-md border border-[#243247] bg-[#161f2e] px-2 py-1 text-xs text-slate-200 transition hover:border-[#38bdf8]/60"
              >
                {drawerOpen ? (
                  <PanelRightClose className="h-4 w-4 text-[#38bdf8]" />
                ) : (
                  <PanelRightOpen className="h-4 w-4 text-slate-300" />
                )}
              </button>
            </div>
          </div>

          {/* Collapsible PC Ban Chip Bar */}
          {pcChipsExpanded && (
            <div className="space-y-1.5 border-t border-[#243247]/80 bg-[#0b0f17]/65 px-3.5 py-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="w-[74px] shrink-0 text-[11px] font-semibold text-[#f59e0b]">
                  核心盟约(10)
                </span>
                <div className="flex flex-1 flex-wrap gap-1.5">
                  {coreBonds.map((b) => renderDesktopChip(b, 'core'))}
                </div>
                <span className="hidden text-[10px] text-slate-500 xl:inline">
                  左键 Ban · 右键锁定想玩
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="w-[74px] shrink-0 text-[11px] font-semibold text-[#38bdf8]">
                  附加盟约(12)
                </span>
                <div className="flex flex-1 flex-wrap items-center gap-1.5">
                  {subCombatBonds.map((b) => renderDesktopChip(b, 'sub'))}
                  <span className="mx-0.5 h-3.5 w-px bg-[#243247]" aria-hidden="true" />
                  {subBenchBonds.map((b) => renderDesktopChip(b, 'sub'))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ================= MOBILE COMPACT HEADER (< 768px) ================= */}
        <div className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 md:hidden">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#38bdf8]/40 bg-[#38bdf8]/15 text-[#38bdf8]">
              <Shield className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="flex items-center gap-1">
                <span className="truncate text-xs font-bold text-slate-100">卫戍协议·规程</span>
                <button
                  type="button"
                  onClick={() => onOpenDataUpdate?.()}
                  aria-label="打开数据包管理"
                  className="shrink-0 rounded bg-[#f59e0b]/15 px-1 py-0.5 font-mono text-[9px] font-semibold text-[#f59e0b]"
                >
                  {bundle.manifest.patchVersion}
                </button>
              </div>
              <div className="truncate font-mono text-[10px] text-slate-400">
                L{shopLevelL} · 存活 {summary.aliveVisibleUnits}/{summary.totalVisibleUnits} · 必出{' '}
                {summary.guaranteedHitCount}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => setMobileOverlayOpen(true)}
              className={`inline-flex min-h-[44px] items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition active:scale-[0.98] ${
                summary.totalEffectiveBans > 0
                  ? 'border-[#ef4444]/70 bg-[#ef4444]/20 text-red-100'
                  : 'border-[#38bdf8]/50 bg-[#161f2e] text-slate-100'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Ban ({summary.totalEffectiveBans})</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenDataUpdate?.()}
              aria-label="数据包与热更新"
              className="relative inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-[#243247] bg-[#161f2e] px-2 text-xs font-medium text-slate-200 transition active:scale-[0.98]"
            >
              <Database className="h-3.5 w-3.5 text-[#38bdf8]" />
              <span>数据包</span>
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  bundleSource === 'imported' ? 'bg-amber-400' : 'bg-emerald-400'
                }`}
              />
            </button>

            <button
              type="button"
              onClick={onOpenAiSettings}
              aria-label="AI 设置"
              className="relative flex min-h-[44px] min-w-[40px] items-center justify-center rounded-lg border border-[#243247] bg-[#161f2e] text-slate-200"
            >
              <Settings className="h-4 w-4" />
              <span
                className={`absolute right-1.5 top-2 h-2 w-2 rounded-full ${
                  aiConfigured ? 'bg-amber-400' : 'bg-emerald-400'
                }`}
              />
            </button>
          </div>
        </div>
      </header>

      {/* ================= MOBILE HALF-SCREEN BAN PICKER OVERLAY ================= */}
      {mobileOverlayOpen && (
        <div
          className="fixed inset-0 z-50 flex flex-col justify-end bg-black/70 backdrop-blur-xs md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="移动端 Ban 盟约选择器"
          onClick={() => setMobileOverlayOpen(false)}
        >
          <div
            className="pb-safe flex max-h-[82vh] flex-col rounded-t-2xl border-t border-[#243247] bg-[#111827] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-[#243247] px-4 py-3">
              <div>
                <h2 className="text-sm font-bold text-slate-100">开局 Ban 位与模式设置</h2>
                <p className="text-[11px] text-slate-400">
                  已 Ban {summary.totalEffectiveBans} · 存活 {summary.aliveVisibleUnits}/
                  {summary.totalVisibleUnits} (-{summary.compressionPct}%)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileOverlayOpen(false)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
                aria-label="关闭 Ban 选择器"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3">
              {/* Mode & Shop Level */}
              <div className="grid grid-cols-1 gap-2.5">
                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-slate-400">游戏模式</span>
                  <select
                    value={selectedModeId}
                    onChange={(e) => onSelectMode(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-[#243247] bg-[#0b0f17] px-3 text-xs text-slate-100"
                  >
                    {bundle.modes.map((m) => (
                      <option key={m.modeId} value={m.modeId}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-slate-400">调度中心本数 L</span>
                  <div className="grid grid-cols-6 gap-1.5">
                    {LEVELS.map((lv) => (
                      <button
                        key={lv}
                        type="button"
                        onClick={() => onChangeShopLevelL(lv)}
                        className={`min-h-[44px] rounded-lg border font-mono text-xs font-bold ${
                          shopLevelL === lv
                            ? 'border-[#38bdf8] bg-[#38bdf8] text-slate-950'
                            : 'border-[#243247] bg-[#0b0f17] text-slate-300'
                        }`}
                      >
                        L{lv}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Tap mode toggle: Ban vs Want */}
              <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-[#243247] bg-[#0b0f17] p-1">
                <button
                  type="button"
                  onClick={() => setMobileTapMode('ban')}
                  className={`min-h-[44px] rounded-md text-xs font-semibold ${
                    mobileTapMode === 'ban'
                      ? 'bg-[#ef4444]/25 text-red-200 ring-1 ring-[#ef4444]/60'
                      : 'text-slate-400'
                  }`}
                >
                  点选 Ban 盟约
                </button>
                <button
                  type="button"
                  onClick={() => setMobileTapMode('want')}
                  className={`min-h-[44px] rounded-md text-xs font-semibold ${
                    mobileTapMode === 'want'
                      ? 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-500/60'
                      : 'text-slate-400'
                  }`}
                >
                  点选锁定想玩
                </button>
              </div>

              {/* Core Bonds */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#f59e0b]">核心盟约 (10)</div>
                <div className="grid grid-cols-2 gap-2">
                  {coreBonds.map((b) => renderMobileTouchButton(b, 'core'))}
                </div>
              </div>

              {/* Sub Bonds */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#38bdf8]">
                  附加盟约 (9 战斗 + 3 整备)
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {[...subCombatBonds, ...subBenchBonds].map((b) =>
                    renderMobileTouchButton(b, 'sub'),
                  )}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center gap-2 border-t border-[#243247] px-4 py-3">
              <button
                type="button"
                disabled={dynamicBannedBondIds.length === 0}
                onClick={onClearBans}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#243247] bg-[#161f2e] text-xs font-medium text-slate-200 disabled:opacity-40"
              >
                <RotateCcw className="h-4 w-4" />
                清空 Ban
              </button>
              <button
                type="button"
                onClick={() => setMobileOverlayOpen(false)}
                className="min-h-[44px] flex-1 rounded-lg bg-[#38bdf8] text-xs font-bold text-slate-950"
              >
                完成并剪枝图谱
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
