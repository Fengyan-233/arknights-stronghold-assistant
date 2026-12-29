import { useRef, useState, type ReactNode } from 'react';
import {
  ChevronUp,
  Compass,
  Crosshair,
  Layers,
  PanelRightOpen,
  Sparkles,
  Swords,
} from 'lucide-react';
import type { MobileSheetDetent, PanelTabId } from '../panels/contracts';

export interface ResponsivePanelShellProps {
  activeTab: PanelTabId;
  drawerOpen: boolean;
  mobileSheetDetent: MobileSheetDetent;
  guaranteedCount: number;
  playableArchetypeCount: number;
  mobileSummaryText: string;
  onSelectTab: (tab: PanelTabId) => void;
  onSetDrawerOpen: (open: boolean) => void;
  onSetMobileSheetDetent: (detent: MobileSheetDetent) => void;
  children: ReactNode;
}

interface TabDef {
  id: PanelTabId;
  label: string;
  shortLabel: string;
  icon: typeof Compass;
}

const TABS: readonly TabDef[] = [
  { id: 'overview', label: '总览/详情', shortLabel: '总览', icon: Compass },
  { id: 'recommend', label: '流派推荐', shortLabel: '推荐', icon: Sparkles },
  { id: 'stacking', label: '叠层计算', shortLabel: '叠层', icon: Layers },
  { id: 'dps', label: 'DPS 乘区', shortLabel: 'DPS', icon: Swords },
  { id: 'retrieval', label: '定向检索', shortLabel: '检索', icon: Crosshair },
];

const DETENT_HEIGHT_CLASS: Record<MobileSheetDetent, string> = {
  low: 'h-[86px]',
  mid: 'h-[48vh]',
  high: 'h-[84vh]',
};

const NEXT_DETENT: Record<MobileSheetDetent, MobileSheetDetent> = {
  low: 'mid',
  mid: 'high',
  high: 'low',
};

export function ResponsivePanelShell({
  activeTab,
  drawerOpen,
  mobileSheetDetent,
  guaranteedCount,
  playableArchetypeCount,
  mobileSummaryText,
  onSelectTab,
  onSetDrawerOpen,
  onSetMobileSheetDetent,
  children,
}: ResponsivePanelShellProps) {
  const dragStartY = useRef<number | null>(null);
  const [draggingDeltaY, setDraggingDeltaY] = useState(0);

  const renderBadge = (tabId: PanelTabId) => {
    if (tabId === 'retrieval' && guaranteedCount > 0) {
      return (
        <span className="rounded-full bg-emerald-500/20 px-1.5 py-0 font-mono text-[10px] font-semibold text-emerald-300">
          {guaranteedCount}
        </span>
      );
    }
    if (tabId === 'recommend' && playableArchetypeCount > 0) {
      return (
        <span className="rounded-full bg-amber-500/20 px-1.5 py-0 font-mono text-[10px] font-semibold text-amber-300">
          {playableArchetypeCount}
        </span>
      );
    }
    return null;
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    dragStartY.current = e.touches[0]?.clientY ?? null;
    setDraggingDeltaY(0);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (dragStartY.current === null) return;
    const currentY = e.touches[0]?.clientY ?? dragStartY.current;
    setDraggingDeltaY(currentY - dragStartY.current);
  };

  const handleTouchEnd = () => {
    if (dragStartY.current === null) return;
    const delta = draggingDeltaY;
    dragStartY.current = null;
    setDraggingDeltaY(0);

    // Swipe up (negative delta) expands; swipe down (positive delta) collapses
    if (delta < -35) {
      if (mobileSheetDetent === 'low') onSetMobileSheetDetent('mid');
      else if (mobileSheetDetent === 'mid') onSetMobileSheetDetent('high');
    } else if (delta > 35) {
      if (mobileSheetDetent === 'high') onSetMobileSheetDetent('mid');
      else if (mobileSheetDetent === 'mid') onSetMobileSheetDetent('low');
    }
  };

  return (
    <>
      {/* ================= PC RIGHT DRAWER (380-440px) ================= */}
      {drawerOpen ? (
        <aside
          aria-label="右侧详情与计算器面板"
          className="rhodes-panel hidden h-full w-[396px] shrink-0 flex-col border-y-0 border-r-0 lg:w-[420px] md:flex"
        >
          {/* Sticky Tab Bar */}
          <nav
            aria-label="工作台面板切换"
            className="grid shrink-0 grid-cols-5 gap-1 border-b border-[#243247] bg-[#0b0f17]/75 p-1.5"
          >
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onSelectTab(tab.id)}
                  className={`flex flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 text-[11px] font-medium transition ${
                    active
                      ? 'border border-[#38bdf8]/50 bg-[#38bdf8]/15 text-[#38bdf8]'
                      : 'border border-transparent text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-1">
                    <Icon className="h-3.5 w-3.5" />
                    {renderBadge(tab.id)}
                  </div>
                  <span className="truncate">{tab.shortLabel}</span>
                </button>
              );
            })}
          </nav>

          {/* Scrollable Panel Body */}
          <div className="flex-1 overflow-y-auto p-3.5">{children}</div>
        </aside>
      ) : (
        <div className="pointer-events-none fixed right-3 top-28 z-20 hidden md:block">
          <button
            type="button"
            onClick={() => onSetDrawerOpen(true)}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border border-[#38bdf8]/40 bg-[#111827]/95 px-3 py-2 text-xs font-medium text-slate-100 shadow-lg backdrop-blur-md transition hover:border-[#38bdf8] hover:text-[#38bdf8]"
          >
            <PanelRightOpen className="h-4 w-4 text-[#38bdf8]" />
            <span>展开工作台</span>
          </button>
        </div>
      )}

      {/* ================= MOBILE 3-DETENT BOTTOMSHEET (< 768px) ================= */}
      <section
        aria-label="底部三段式工作台"
        className={`pb-safe fixed inset-x-0 bottom-0 z-30 flex flex-col rounded-t-2xl border-t border-[#243247] bg-[#111827]/96 shadow-[0_-10px_30px_rgba(0,0,0,0.55)] backdrop-blur-md transition-[height] duration-200 ease-out md:hidden ${DETENT_HEIGHT_CLASS[mobileSheetDetent]}`}
      >
        {/* Drag / Tap Handle Bar */}
        <div
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          className="shrink-0 touch-none select-none px-3 pt-2 pb-1.5"
        >
          <button
            type="button"
            onClick={() => onSetMobileSheetDetent(NEXT_DETENT[mobileSheetDetent])}
            aria-label="切换底部面板高度"
            className="mx-auto mb-1.5 flex w-24 items-center justify-center py-1"
          >
            <span className="h-1 w-10 rounded-full bg-slate-500/70" />
          </button>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() =>
                onSetMobileSheetDetent(mobileSheetDetent === 'low' ? 'mid' : 'low')
              }
              className="flex min-w-0 flex-1 items-center gap-2 text-left"
            >
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                必出 {guaranteedCount}
              </span>
              <span className="truncate text-xs text-slate-200">{mobileSummaryText}</span>
            </button>

            {/* Quick Detent Pills */}
            <div className="flex shrink-0 items-center gap-1 rounded-lg border border-[#243247] bg-[#0b0f17] p-0.5">
              {(['low', 'mid', 'high'] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => onSetMobileSheetDetent(d)}
                  className={`rounded px-2 py-1 text-[10px] font-semibold transition ${
                    mobileSheetDetent === d
                      ? 'bg-[#38bdf8] text-slate-950'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {d === 'low' ? '低' : d === 'mid' ? '中' : '高'}
                </button>
              ))}
              {mobileSheetDetent === 'low' && (
                <button
                  type="button"
                  onClick={() => onSetMobileSheetDetent('mid')}
                  aria-label="展开面板"
                  className="p-0.5 text-slate-400"
                >
                  <ChevronUp className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Tabs & Content (visible in mid / high detents) */}
        {mobileSheetDetent !== 'low' && (
          <>
            <nav
              aria-label="移动端面板标签"
              className="grid shrink-0 grid-cols-5 gap-1 border-y border-[#243247] bg-[#0b0f17]/80 px-2 py-1"
            >
              {TABS.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onSelectTab(tab.id)}
                    className={`flex min-h-[40px] flex-col items-center justify-center gap-0.5 rounded-lg text-[10px] font-medium ${
                      active
                        ? 'bg-[#38bdf8]/20 text-[#38bdf8]'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tab.shortLabel}</span>
                  </button>
                );
              })}
            </nav>

            <div className="flex-1 overflow-y-auto p-3">{children}</div>
          </>
        )}
      </section>
    </>
  );
}
