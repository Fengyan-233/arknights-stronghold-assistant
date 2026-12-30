import { useMemo, useState } from 'react';
import {
  createColumnHelper,
  flexRender,
  tableFeatures,
  useTable,
  type ColumnDef,
} from '@tanstack/react-table';
import type {
  BanSimulationResult,
  BondDef,
  StrongholdBundle,
  UnitDef,
  UnitTier,
} from '@weishu/shared-types';
import {
  Ban,
  BookOpen,
  Compass,
  Flame,
  Grid2x2,
  Lock,
  Network,
  Pin,
  Sparkles,
} from 'lucide-react';
import { BondIcon, UnitAvatar } from '../components/EntityIcons';
import type { GraphMode, SelectedEntity } from '../panels/contracts';

export interface BondMatrixViewProps {
  bundle: StrongholdBundle;
  banResult: BanSimulationResult;
  hideBannedNodes: boolean;
  selectedEntity: SelectedEntity | null;
  lockedWantBondIds: string[];
  onSelectEntity: (entity: SelectedEntity | null) => void;
  onToggleBanBond: (bondId: string) => void;
  onToggleWantBond: (bondId: string) => void;
  onChangeGraphMode: (mode: GraphMode) => void;
}

type StatusFilter = 'all' | 'alive' | 'stacker';

const NO_CORE_ROW_ID = '__no_core__';
const CORE_ONLY_COL_ID = '__core_only__';

interface MatrixCellUnit {
  unit: UnitDef;
  alive: boolean;
  isStackerCore: boolean;
  isFirstBondHere: boolean;
}

interface MatrixRowData {
  rowId: string;
  bond: BondDef | null;
  label: string;
  isNoCore: boolean;
  isBanned: boolean;
  isModeInactive: boolean;
  isWanted: boolean;
  aliveCount: number;
  cells: Record<string, MatrixCellUnit[]>;
}

interface MatrixColumnSpec {
  colId: string;
  bond: BondDef | null;
  label: string;
  group: 'sub_combat' | 'sub_bench' | 'special' | 'core_only';
  isBanned: boolean;
  isModeInactive: boolean;
  isWanted: boolean;
  aliveCount: number;
}

const TIER_OPTIONS: Array<UnitTier | 'all'> = ['all', 1, 2, 3, 4, 5, 6];
const matrixFeatures = tableFeatures({});
type MatrixFeatures = typeof matrixFeatures;
const columnHelper = createColumnHelper<MatrixFeatures, MatrixRowData>();

export function BondMatrixView({
  bundle,
  banResult,
  hideBannedNodes,
  selectedEntity,
  lockedWantBondIds,
  onSelectEntity,
  onToggleBanBond,
  onToggleWantBond,
  onChangeGraphMode,
}: BondMatrixViewProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [tierFilter, setTierFilter] = useState<UnitTier | 'all'>('all');
  const [hoveredCell, setHoveredCell] = useState<{ rowId: string; colId: string } | null>(null);

  const effectiveBannedSet = useMemo(
    () => new Set(banResult.effectiveBannedBondIds),
    [banResult.effectiveBannedBondIds],
  );
  const wantedSet = useMemo(() => new Set(lockedWantBondIds), [lockedWantBondIds]);

  const { rowSpecs, colSpecs, totalVisibleShown } = useMemo(() => {
    const coreBonds = bundle.bonds.filter((b) => b.category === 'core');
    const subCombatBonds = bundle.bonds.filter((b) => b.category === 'sub_combat');
    const subBenchBonds = bundle.bonds.filter((b) => b.category === 'sub_bench');
    const specialBonds = bundle.bonds.filter((b) => b.category === 'special');

    const nonCoreBondIds = new Set([
      ...subCombatBonds.map((b) => b.bondId),
      ...subBenchBonds.map((b) => b.bondId),
      ...specialBonds.map((b) => b.bondId),
    ]);

    const makeColSpec = (
      bond: BondDef,
      group: 'sub_combat' | 'sub_bench' | 'special',
    ): MatrixColumnSpec => {
      const summary = banResult.bondSummaries[bond.bondId];
      const isModeInactive = Boolean(summary?.isModeInactive);
      const isBanned =
        effectiveBannedSet.has(bond.bondId) || Boolean(summary?.isBanned) || isModeInactive;
      return {
        colId: bond.bondId,
        bond,
        label: bond.name,
        group,
        isBanned,
        isModeInactive,
        isWanted: wantedSet.has(bond.bondId),
        aliveCount: summary?.aliveUnits.length ?? 0,
      };
    };

    const allCols: MatrixColumnSpec[] = [
      ...subCombatBonds.map((b) => makeColSpec(b, 'sub_combat')),
      ...subBenchBonds.map((b) => makeColSpec(b, 'sub_bench')),
      ...specialBonds.map((b) => makeColSpec(b, 'special')),
      {
        colId: CORE_ONLY_COL_ID,
        bond: null,
        label: '纯核心',
        group: 'core_only',
        isBanned: false,
        isModeInactive: false,
        isWanted: false,
        aliveCount: 0,
      },
    ];

    const filteredCols = hideBannedNodes
      ? allCols.filter((c) => c.colId === CORE_ONLY_COL_ID || !c.isBanned)
      : allCols;

    const visibleUnits = bundle.units.filter((u) => !u.isHidden && !u.isDiySlot);
    const matchedUniqueUnitIds = new Set<string>();

    const unitPassesFilters = (u: UnitDef): { pass: boolean; alive: boolean; isStackerCore: boolean } => {
      const status = banResult.unitStatuses[u.chessId];
      const alive = status ? status.alive : true;
      const isStackerCore = Boolean(status?.isStackerCore);
      if ((hideBannedNodes || statusFilter === 'alive') && !alive) {
        return { pass: false, alive, isStackerCore };
      }
      if (statusFilter === 'stacker' && !isStackerCore) {
        return { pass: false, alive, isStackerCore };
      }
      if (tierFilter !== 'all' && u.tier !== tierFilter) {
        return { pass: false, alive, isStackerCore };
      }
      return { pass: true, alive, isStackerCore };
    };

    const buildCellsForRow = (
      rowBondId: string | null,
      rowUnits: UnitDef[],
    ): Record<string, MatrixCellUnit[]> => {
      const cells: Record<string, MatrixCellUnit[]> = {};
      for (const col of filteredCols) {
        cells[col.colId] = [];
      }

      for (const u of rowUnits) {
        const { pass, alive, isStackerCore } = unitPassesFilters(u);
        if (!pass) continue;
        matchedUniqueUnitIds.add(u.chessId);

        const firstBondId = u.firstBondId ?? u.bondIds[0];
        const unitNonCoreBonds = u.bondIds.filter((bid) => nonCoreBondIds.has(bid));

        if (unitNonCoreBonds.length === 0) {
          const list = cells[CORE_ONLY_COL_ID];
          if (list) {
            list.push({
              unit: u,
              alive,
              isStackerCore,
              isFirstBondHere: Boolean(rowBondId && firstBondId === rowBondId),
            });
          }
        } else {
          for (const bid of unitNonCoreBonds) {
            const list = cells[bid];
            if (list) {
              list.push({
                unit: u,
                alive,
                isStackerCore,
                isFirstBondHere: firstBondId === bid,
              });
            }
          }
        }
      }

      for (const colId of Object.keys(cells)) {
        cells[colId]!.sort((a, b) => {
          if (a.alive !== b.alive) return a.alive ? -1 : 1;
          if (b.unit.tier !== a.unit.tier) return b.unit.tier - a.unit.tier;
          return a.unit.name.localeCompare(b.unit.name, 'zh-CN');
        });
      }
      return cells;
    };

    const rows: MatrixRowData[] = [];
    for (const bond of coreBonds) {
      const summary = banResult.bondSummaries[bond.bondId];
      const isModeInactive = Boolean(summary?.isModeInactive);
      const isBanned =
        effectiveBannedSet.has(bond.bondId) || Boolean(summary?.isBanned) || isModeInactive;
      if (hideBannedNodes && isBanned) continue;

      const matchingUnits = visibleUnits.filter((u) => u.coreBondIds.includes(bond.bondId));
      rows.push({
        rowId: bond.bondId,
        bond,
        label: bond.name,
        isNoCore: false,
        isBanned,
        isModeInactive,
        isWanted: wantedSet.has(bond.bondId),
        aliveCount: summary?.aliveUnits.length ?? 0,
        cells: buildCellsForRow(bond.bondId, matchingUnits),
      });
    }

    // Extra row: 无核心/跨阵营 (units with no coreBondIds, e.g. Mon3tr, 霍尔海雅, 塞雷娅, 华法琳, 阿米娅)
    const noCoreUnits = visibleUnits.filter((u) => u.coreBondIds.length === 0);
    const noCoreAliveCount = noCoreUnits.filter(
      (u) => banResult.unitStatuses[u.chessId]?.alive ?? true,
    ).length;
    rows.push({
      rowId: NO_CORE_ROW_ID,
      bond: null,
      label: '无核心/跨阵营',
      isNoCore: true,
      isBanned: false,
      isModeInactive: false,
      isWanted: false,
      aliveCount: noCoreAliveCount,
      cells: buildCellsForRow(null, noCoreUnits),
    });

    // Update alive count for synthetic 纯核心 column
    const coreOnlyCol = filteredCols.find((c) => c.colId === CORE_ONLY_COL_ID);
    if (coreOnlyCol) {
      coreOnlyCol.aliveCount = visibleUnits.filter(
        (u) =>
          u.bondIds.every((bid) => !nonCoreBondIds.has(bid)) &&
          (banResult.unitStatuses[u.chessId]?.alive ?? true),
      ).length;
    }

    return {
      rowSpecs: rows,
      colSpecs: filteredCols,
      totalVisibleShown: matchedUniqueUnitIds.size,
    };
  }, [bundle, banResult, effectiveBannedSet, wantedSet, hideBannedNodes, statusFilter, tierFilter]);

  const selectedUnitId = selectedEntity?.kind === 'unit' ? selectedEntity.id : null;

  // Build @tanstack/react-table v9 ColumnDefs
  const columns = useMemo<ColumnDef<MatrixFeatures, MatrixRowData, unknown>[]>(() => {
    const rowHeaderCol = columnHelper.display({
      id: 'core_faction',
      header: () => (
        <div className="flex flex-col items-start justify-center leading-tight">
          <span className="text-[11px] font-bold text-amber-300">核心阵营 \ 附加</span>
          <span className="text-[10px] font-normal text-slate-400">左键Ban · 右键想玩</span>
        </div>
      ),
      cell: ({ row }) => {
        const data = row.original;
        const isRowHovered = hoveredCell?.rowId === data.rowId;
        return (
          <div
            onClick={() => {
              if (data.bond && !data.isModeInactive) {
                onToggleBanBond(data.bond.bondId);
              }
            }}
            onContextMenu={(e) => {
              if (data.bond && !data.isModeInactive) {
                e.preventDefault();
                onToggleWantBond(data.bond.bondId);
              }
            }}
            title={
              data.bond
                ? data.isModeInactive
                  ? `${data.label}：当前模式静态禁用`
                  : `${data.label}（存活 ${data.aliveCount} 人）— 左键切换 Ban，右键锁定想玩`
                : '无核心阵营干员（含远/奇/投经济位与通用辅助叠层手）'
            }
            className={`flex h-full min-h-[56px] w-[124px] items-center justify-between gap-1.5 px-2.5 py-2 transition-colors ${
              data.bond && !data.isModeInactive ? 'cursor-pointer' : ''
            } ${
              data.isBanned
                ? 'bg-red-950/35 text-red-300/75'
                : data.isWanted
                  ? 'bg-emerald-950/40 text-emerald-200'
                  : isRowHovered
                    ? 'bg-slate-800/95 text-slate-100'
                    : 'bg-[#101827] text-slate-200'
            }`}
          >
            <div className="flex min-w-0 items-center gap-1.5">
              {data.bond ? (
                <BondIcon bond={data.bond} size="md" banned={data.isBanned} />
              ) : (
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-slate-700 bg-slate-800/80 text-slate-300">
                  <Compass className="h-3.5 w-3.5" />
                </span>
              )}
              <div className="min-w-0 leading-tight">
                <div
                  className={`truncate text-xs font-semibold ${
                    data.isBanned ? 'line-through opacity-75' : ''
                  }`}
                >
                  {data.label}
                </div>
                <div className="mt-0.5 flex items-center gap-1 font-mono text-[10px] text-slate-400">
                  <span>活 {data.aliveCount}</span>
                  {data.isModeInactive && <Lock className="h-2.5 w-2.5 text-slate-500" />}
                  {!data.isModeInactive && data.isBanned && (
                    <Ban className="h-2.5 w-2.5 text-red-400" />
                  )}
                  {!data.isBanned && data.isWanted && (
                    <Pin className="h-2.5 w-2.5 text-emerald-400" />
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      },
    });

    const dataCols = colSpecs.map((col) =>
      columnHelper.display({
        id: col.colId,
        header: () => {
          const isColHovered = hoveredCell?.colId === col.colId;
          const isEcon = col.group === 'sub_bench';
          const isSpecial = col.group === 'special';
          return (
            <div
              onClick={() => {
                if (col.bond && !col.isModeInactive) {
                  onToggleBanBond(col.bond.bondId);
                }
              }}
              onContextMenu={(e) => {
                if (col.bond && !col.isModeInactive) {
                  e.preventDefault();
                  onToggleWantBond(col.bond.bondId);
                }
              }}
              title={
                col.bond
                  ? col.isModeInactive
                    ? `${col.label}：当前模式静态禁用`
                    : `${col.label}（存活 ${col.aliveCount} 人）— 左键切换 Ban，右键锁定想玩`
                  : '仅携带核心阵营、无附加盟约的干员'
              }
              className={`flex min-w-[92px] flex-col items-center justify-center gap-1 px-2 py-2 text-center transition-colors ${
                col.bond && !col.isModeInactive ? 'cursor-pointer' : ''
              } ${
                col.isBanned
                  ? 'bg-red-950/45 text-red-300/75'
                  : col.isWanted
                    ? 'bg-emerald-950/45 text-emerald-200'
                    : isEcon
                      ? isColHovered
                        ? 'bg-emerald-900/45 text-emerald-100'
                        : 'bg-emerald-950/35 text-emerald-200'
                      : isSpecial
                        ? isColHovered
                          ? 'bg-purple-900/40 text-purple-100'
                          : 'bg-purple-950/25 text-purple-200'
                        : isColHovered
                          ? 'bg-slate-800/95 text-sky-200'
                          : 'bg-[#101827] text-slate-200'
              }`}
            >
              <div className="flex items-center gap-1">
                {col.bond ? (
                  <BondIcon bond={col.bond} size="sm" banned={col.isBanned} />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                )}
                <span
                  className={`whitespace-nowrap text-xs font-semibold ${
                    col.isBanned ? 'line-through opacity-75' : ''
                  }`}
                >
                  {col.label}
                </span>
              </div>
              <div className="flex items-center gap-1 text-[10px]">
                {isEcon && (
                  <span className="rounded bg-emerald-500/20 px-1 py-0.2 font-medium text-emerald-300">
                    经济
                  </span>
                )}
                <span className="font-mono text-slate-400">{col.aliveCount}</span>
                {col.isModeInactive && <Lock className="h-2.5 w-2.5 text-slate-500" />}
                {!col.isModeInactive && col.isBanned && (
                  <Ban className="h-2.5 w-2.5 text-red-400" />
                )}
                {!col.isBanned && col.isWanted && (
                  <Pin className="h-2.5 w-2.5 text-emerald-400" />
                )}
              </div>
            </div>
          );
        },
        cell: ({ row }) => {
          const items = row.original.cells[col.colId] ?? [];
          const isCrosshair =
            hoveredCell?.rowId === row.original.rowId || hoveredCell?.colId === col.colId;
          const isExactHover =
            hoveredCell?.rowId === row.original.rowId && hoveredCell?.colId === col.colId;
          const isEcon = col.group === 'sub_bench';

          return (
            <div
              onMouseEnter={() => setHoveredCell({ rowId: row.original.rowId, colId: col.colId })}
              onMouseLeave={() => setHoveredCell(null)}
              className={`min-h-[58px] min-w-[92px] p-1.5 transition-colors ${
                isExactHover
                  ? 'bg-sky-500/18'
                  : isCrosshair
                    ? isEcon
                      ? 'bg-emerald-500/10'
                      : 'bg-slate-800/55'
                    : isEcon
                      ? 'bg-emerald-950/15'
                      : col.isBanned || row.original.isBanned
                        ? 'bg-red-950/10'
                        : 'bg-[#0b0f17]/60'
              }`}
            >
              {items.length === 0 ? (
                <div className="flex h-full min-h-[44px] items-center justify-center text-[11px] text-slate-700">
                  ·
                </div>
              ) : (
                <div className="flex flex-wrap items-start gap-1.5">
                  {items.map(({ unit, alive, isStackerCore, isFirstBondHere }) => {
                    const isSelected =
                      selectedUnitId === unit.chessId || selectedUnitId === unit.charId;
                    return (
                      <button
                        key={`${row.original.rowId}:${col.colId}:${unit.chessId}`}
                        type="button"
                        onClick={() =>
                          onSelectEntity(
                            isSelected ? null : { kind: 'unit', id: unit.chessId },
                          )
                        }
                        title={`${unit.name}（${unit.tier}阶）${
                          isFirstBondHere ? ' · ★第一盟约检索锚点' : ''
                        }${isStackerCore ? ' · 🔥叠层核' : ''}${
                          !alive ? ' · 已受Ban淘汰' : ''
                        }`}
                        className={`group relative flex flex-col items-center rounded-md p-0.5 transition-transform hover:scale-105 focus:outline-none ${
                          isSelected
                            ? 'bg-sky-500/20 ring-2 ring-sky-400'
                            : isFirstBondHere && alive
                              ? 'ring-1 ring-amber-400/75'
                              : 'hover:bg-slate-800/80'
                        }`}
                      >
                        <div className="relative">
                          <UnitAvatar
                            unit={unit}
                            bundle={bundle}
                            size="sm"
                            banned={!alive}
                            showCoreBadges={row.original.isNoCore || unit.coreBondIds.length > 1}
                            showTierTag={true}
                          />
                          {isStackerCore && alive && (
                            <span
                              title="叠层核"
                              className="absolute -right-1 -top-1 z-20 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-[#0b0f17] bg-orange-500 text-[8px] font-bold text-white shadow"
                            >
                              叠
                            </span>
                          )}
                        </div>
                        <span
                          className={`mt-0.5 max-w-[40px] truncate text-[10px] leading-tight ${
                            !alive
                              ? 'text-slate-500 line-through'
                              : isSelected
                                ? 'font-semibold text-sky-300'
                                : 'text-slate-300 group-hover:text-white'
                          }`}
                        >
                          {unit.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        },
      }),
    );

    return [rowHeaderCol, ...dataCols];
  }, [
    bundle,
    colSpecs,
    hoveredCell,
    onSelectEntity,
    onToggleBanBond,
    onToggleWantBond,
    selectedUnitId,
  ]);

  const table = useTable({
    features: matrixFeatures,
    data: rowSpecs,
    columns,
  });

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#0b0f17] text-slate-100">
      {/* Top Mode Switcher + Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#243247] bg-[#0f1624]/95 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          {/* 3-Mode Switcher */}
          <div
            role="group"
            aria-label="主视图模式切换"
            className="flex items-center rounded-lg border border-slate-700/80 bg-slate-900/90 p-0.5"
          >
            <button
              type="button"
              onClick={() => onChangeGraphMode('network')}
              className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold text-slate-400 transition-colors hover:text-slate-200"
            >
              <Network className="h-3.5 w-3.5" />
              <span>关系网络</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeGraphMode('matrix')}
              className="flex items-center gap-1.5 rounded-md bg-emerald-500/20 px-2.5 py-1.5 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-400/50 transition-colors"
            >
              <Grid2x2 className="h-3.5 w-3.5" />
              <span>阵营矩阵</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeGraphMode('guide')}
              className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold text-slate-400 transition-colors hover:text-slate-200"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>玩法攻略</span>
            </button>
          </div>

          {/* Status Filter */}
          <div
            role="group"
            aria-label="矩阵干员筛选"
            className="flex items-center rounded-lg border border-slate-700/80 bg-slate-900/90 p-0.5 text-xs"
          >
            {(
              [
                { id: 'all', label: '全部' },
                { id: 'alive', label: '仅看存活' },
                { id: 'stacker', label: '仅看叠层核' },
              ] as Array<{ id: StatusFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStatusFilter(opt.id)}
                className={`rounded-md px-2 py-1 font-medium transition-colors ${
                  statusFilter === opt.id
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Tier Filter Pills */}
          <div
            role="group"
            aria-label="干员阶数筛选"
            className="flex items-center gap-0.5 rounded-lg border border-slate-700/80 bg-slate-900/90 p-0.5 text-[11px]"
          >
            {TIER_OPTIONS.map((t) => (
              <button
                key={String(t)}
                type="button"
                onClick={() => setTierFilter(t)}
                className={`rounded px-1.5 py-1 font-mono font-semibold transition-colors ${
                  tierFilter === t
                    ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/50'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
              >
                {t === 'all' ? '全阶' : `T${t}`}
              </button>
            ))}
          </div>
        </div>

        {/* Compact Legend & Count */}
        <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-400">
          <span className="flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm ring-1 ring-amber-400" />
            第一盟约锚点
          </span>
          <span className="flex items-center gap-1">
            <Flame className="h-3 w-3 text-orange-400" />
            叠层核
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500/40 ring-1 ring-emerald-400/60" />
            远/奇/投经济位
          </span>
          <span className="font-mono text-slate-300">
            匹配 <strong>{totalVisibleShown}</strong> 人
          </span>
        </div>
      </div>

      {/* Scrollable @tanstack/react-table Cross-Tab Matrix with Sticky Headers */}
      <div className="relative flex-1 overflow-auto">
        <table className="w-max min-w-full border-separate border-spacing-0 text-left">
          <thead>
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id}>
                {headerGroup.headers.map((header, idx) => (
                  <th
                    key={header.id}
                    scope="col"
                    className={`border-b border-r border-[#243247] p-0 align-middle ${
                      idx === 0
                        ? 'sticky left-0 top-0 z-30 bg-[#101827] px-2.5 py-2 shadow-[2px_2px_8px_rgba(0,0,0,0.45)]'
                        : 'sticky top-0 z-20 bg-[#101827] shadow-[0_2px_6px_rgba(0,0,0,0.35)]'
                    }`}
                  >
                    {header.isPlaceholder
                      ? null
                      : flexRender(header.column.columnDef.header, header.getContext())}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => (
              <tr key={row.id}>
                {row.getAllCells().map((cell, idx) => (
                  <td
                    key={cell.id}
                    className={`border-b border-r border-[#1f2b3d] p-0 align-top ${
                      idx === 0
                        ? 'sticky left-0 z-10 bg-[#101827] shadow-[2px_0_8px_rgba(0,0,0,0.35)]'
                        : ''
                    }`}
                  >
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
