import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  DirectionSlot,
  MechanicsConfig,
  StackingPlacedUnit,
  StackingTopologyRelation,
  UnitRank,
} from '@weishu/shared-types';
import { calculateStackingSetup } from '@weishu/core-engine';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Layers,
  Link2,
  Plus,
  Send,
  Settings2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { StackingCalculatorPanelProps } from './contracts';
import { selectBondById } from '../store/selectors';
import {
  buildImportedStackingSetup,
  buildStackingPreset,
  createInitialMechanicsConfig,
  createPlacedUnit,
  DIRECTION_SLOT_LABELS,
  EDITABLE_DIRECTION_SLOTS,
  findUnitByIdOrCharId,
  getTransferableBonds,
  STACKING_PRESETS,
  type StackingPresetId,
} from './stackingPresets';

export function StackingCalculatorPanel({
  bundle,
  banResult,
  initialCharIds,
  onSelectUnit,
  onHighlightSynergy,
  onSendBondStacksToDps,
}: StackingCalculatorPanelProps) {
  const idCounterRef = useRef(1);
  const nextInstanceId = () => `stk_${idCounterRef.current++}`;
  const feedbackTimerRef = useRef<number | null>(null);

  const initialImportKey = (initialCharIds ?? []).join(',');

  // Single clean initial build so placedUnits, relations, and relation selects match exact IDs from render #1
  const initialSetupRef = useRef<{
    units: StackingPlacedUnit[];
    relations: StackingTopologyRelation[];
    presetId: StackingPresetId | null;
  } | null>(null);

  if (!initialSetupRef.current) {
    const hasInitialImport = Boolean(initialCharIds && initialCharIds.length > 0);
    const importedBuilt = hasInitialImport
      ? buildImportedStackingSetup(bundle, initialCharIds ?? [], nextInstanceId)
      : null;

    if (importedBuilt && importedBuilt.units.length > 0) {
      initialSetupRef.current = {
        units: importedBuilt.units,
        relations: importedBuilt.relations,
        presetId: null,
      };
    } else {
      const built = buildStackingPreset(bundle, 'siheyuan', nextInstanceId);
      initialSetupRef.current = {
        units: built.units,
        relations: built.relations,
        presetId: 'siheyuan',
      };
    }
  }

  const [placedUnits, setPlacedUnits] = useState<StackingPlacedUnit[]>(
    () => initialSetupRef.current!.units,
  );
  const [relations, setRelations] = useState<StackingTopologyRelation[]>(
    () => initialSetupRef.current!.relations,
  );
  const [activePresetId, setActivePresetId] = useState<StackingPresetId | null>(
    () => initialSetupRef.current!.presetId,
  );
  const [includeBannedInSim, setIncludeBannedInSim] = useState(true);
  const [mechanicsConfig, setMechanicsConfig] = useState<MechanicsConfig>(() =>
    createInitialMechanicsConfig(bundle),
  );
  const [showMechanics, setShowMechanics] = useState(false);
  const [unitSearch, setUnitSearch] = useState('');
  const [newRelFrom, setNewRelFrom] = useState(
    () => initialSetupRef.current!.units[0]?.instanceId ?? '',
  );
  const [newRelTo, setNewRelTo] = useState(
    () => initialSetupRef.current!.units[1]?.instanceId ?? '',
  );
  const [newRelSlot, setNewRelSlot] = useState<DirectionSlot>('front_1');
  const [sentFeedback, setSentFeedback] = useState(false);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const transferableBonds = useMemo(() => getTransferableBonds(bundle), [bundle]);

  const importedUnits = useMemo(() => {
    if (!initialCharIds || initialCharIds.length === 0) return [];
    return initialCharIds
      .map((id) => findUnitByIdOrCharId(bundle, id))
      .filter((u): u is NonNullable<typeof u> => Boolean(u));
  }, [bundle, initialCharIds]);

  // Reactively load new external imports whenever initialCharIds changes while panel stays mounted
  const lastAppliedImportKeyRef = useRef<string>(initialImportKey);
  useEffect(() => {
    if (!initialCharIds || initialCharIds.length === 0) return;
    if (initialImportKey === lastAppliedImportKeyRef.current) return;
    lastAppliedImportKeyRef.current = initialImportKey;
    const built = buildImportedStackingSetup(bundle, initialCharIds, nextInstanceId);
    if (built.units.length === 0) return;
    setPlacedUnits(built.units);
    setRelations(built.relations);
    setActivePresetId(null);
    setNewRelFrom(built.units[0]?.instanceId ?? '');
    setNewRelTo(built.units[1]?.instanceId ?? '');
  }, [bundle, initialCharIds, initialImportKey]);

  const handleLoadImported = () => {
    if (!initialCharIds || initialCharIds.length === 0) return;
    const built = buildImportedStackingSetup(bundle, initialCharIds, nextInstanceId);
    if (built.units.length === 0) return;
    setPlacedUnits(built.units);
    setRelations(built.relations);
    setActivePresetId(null);
    setNewRelFrom(built.units[0]?.instanceId ?? '');
    setNewRelTo(built.units[1]?.instanceId ?? '');
    lastAppliedImportKeyRef.current = initialImportKey;
  };

  // Apply preset button handler
  const handleApplyPreset = (presetId: StackingPresetId) => {
    const built = buildStackingPreset(bundle, presetId, nextInstanceId);
    setPlacedUnits(built.units);
    setRelations(built.relations);
    setActivePresetId(presetId);
    setNewRelFrom(built.units[0]?.instanceId ?? '');
    setNewRelTo(built.units[1]?.instanceId ?? '');
  };

  // Add unit from search list
  const addableUnits = useMemo(() => {
    const q = unitSearch.trim().toLowerCase();
    const list = bundle.units.filter((u) => !u.isDiySlot);
    const filtered = q
      ? list.filter(
          (u) =>
            u.name.toLowerCase().includes(q) ||
            u.charId.toLowerCase().includes(q) ||
            u.chessId.toLowerCase().includes(q),
        )
      : list.filter((u) => banResult.unitStatuses[u.chessId]?.isStackerCore);
    return filtered.slice(0, 12);
  }, [bundle.units, banResult.unitStatuses, unitSearch]);

  const handleAddUnit = (unitId: string) => {
    const unit = findUnitByIdOrCharId(bundle, unitId);
    if (!unit) return;
    const created = createPlacedUnit(unit, nextInstanceId(), { rank: 'normal' });
    setPlacedUnits((prev) => [...prev, created]);
    setActivePresetId(null);
  };

  const handleRemoveUnit = (instanceId: string) => {
    setPlacedUnits((prev) => prev.filter((u) => u.instanceId !== instanceId));
    setRelations((prev) =>
      prev.filter((r) => r.fromInstanceId !== instanceId && r.toInstanceId !== instanceId),
    );
    setNewRelFrom((prev) => (prev === instanceId ? '' : prev));
    setNewRelTo((prev) => (prev === instanceId ? '' : prev));
    setActivePresetId(null);
  };

  const handleUpdateRank = (instanceId: string, rank: UnitRank) => {
    setPlacedUnits((prev) =>
      prev.map((u) => (u.instanceId === instanceId ? { ...u, rank } : u)),
    );
  };

  const handleToggleIsomer = (instanceId: string) => {
    setPlacedUnits((prev) =>
      prev.map((u) =>
        u.instanceId === instanceId ? { ...u, hasIsomer: !u.hasIsomer } : u,
      ),
    );
  };

  const handleChangeTransferBond = (instanceId: string, bondId: string) => {
    setPlacedUnits((prev) =>
      prev.map((u) =>
        u.instanceId === instanceId
          ? {
              ...u,
              transferBondIds: bondId ? [bondId] : [],
              hasIsomer: bondId ? true : u.hasIsomer,
            }
          : u,
      ),
    );
  };

  const handleAddRelation = () => {
    if (!newRelFrom || !newRelTo) return;
    if (newRelSlot !== 'self' && newRelFrom === newRelTo) return;
    const exists = relations.some(
      (r) =>
        r.fromInstanceId === newRelFrom &&
        r.toInstanceId === newRelTo &&
        r.slot === newRelSlot,
    );
    if (exists) return;
    setRelations((prev) => [
      ...prev,
      { fromInstanceId: newRelFrom, toInstanceId: newRelTo, slot: newRelSlot },
    ]);
  };

  const handleRemoveRelation = (idx: number) => {
    setRelations((prev) => prev.filter((_, i) => i !== idx));
  };

  // Filter banned units if toggle is off & honor hasIsomer checkbox cleanly
  const activeSimUnits = useMemo(() => {
    const filtered = includeBannedInSim
      ? placedUnits
      : placedUnits.filter((p) => banResult.unitStatuses[p.unit.chessId]?.alive !== false);

    return filtered.map((p) => {
      const selectedTransfers = p.transferBondIds ?? [];
      if (selectedTransfers.length === 0) {
        return p;
      }
      if (p.hasIsomer) {
        return p;
      }
      // Without 变形同构体, do NOT grant transferBondIds; pass the matching transfer equip so engine emits MISSING_ISOMER info
      const transferEquips = selectedTransfers
        .map((bondId) => bundle.equips.find((e) => e.giveBondId === bondId))
        .filter((e): e is NonNullable<typeof e> => Boolean(e));
      return {
        ...p,
        transferBondIds: [],
        equips: transferEquips,
      };
    });
  }, [placedUnits, includeBannedInSim, banResult.unitStatuses, bundle.equips]);

  const activeUnitIds = useMemo(
    () => new Set(activeSimUnits.map((u) => u.instanceId)),
    [activeSimUnits],
  );

  const activeSimRelations = useMemo(
    () =>
      relations.filter(
        (r) => activeUnitIds.has(r.fromInstanceId) && activeUnitIds.has(r.toInstanceId),
      ),
    [relations, activeUnitIds],
  );

  const bannedPlacedCount = useMemo(
    () =>
      placedUnits.filter((p) => banResult.unitStatuses[p.unit.chessId]?.alive === false).length,
    [placedUnits, banResult.unitStatuses],
  );

  // Run deterministic stacking engine
  const simResult = useMemo(
    () =>
      calculateStackingSetup({
        bundle,
        units: activeSimUnits,
        relations: activeSimRelations,
        mechanicsConfig,
      }),
    [bundle, activeSimUnits, activeSimRelations, mechanicsConfig],
  );

  // Real engine ELITE_DOWNGRADE_LOSS warnings (zero hardcoded fallbacks)
  const downgradeWarnings = useMemo(
    () =>
      simResult.warnings
        .filter(
          (w) =>
            w.code === 'ELITE_DOWNGRADE_LOSS' &&
            w.normalTotal != null &&
            w.eliteTotal != null,
        )
        .map((w) => ({
          key: `${w.instanceId ?? ''}-${w.garrisonId ?? ''}`,
          label: w.message,
          normalTotal: w.normalTotal!,
          eliteTotal: w.eliteTotal!,
          loss: w.loss ?? w.normalTotal! - w.eliteTotal!,
        })),
    [simResult.warnings],
  );

  const infoWarnings = useMemo(
    () => simResult.warnings.filter((w) => w.code !== 'ELITE_DOWNGRADE_LOSS'),
    [simResult.warnings],
  );

  const bondTotalEntries = useMemo(
    () =>
      Object.entries(simResult.bondTotals)
        .filter(([, total]) => total > 0)
        .sort((a, b) => b[1] - a[1]),
    [simResult.bondTotals],
  );

  const unitNameByInstance = useMemo(() => {
    const map = new Map<string, string>();
    placedUnits.forEach((p, idx) => {
      map.set(p.instanceId, `${p.unit.name}#${idx + 1}`);
    });
    return map;
  }, [placedUnits]);

  const placedChessIds = useMemo(
    () => Array.from(new Set(placedUnits.map((p) => p.unit.chessId))),
    [placedUnits],
  );

  const handleSendToDps = () => {
    if (!onSendBondStacksToDps) return;
    onSendBondStacksToDps(simResult.bondTotals);
    setSentFeedback(true);
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => setSentFeedback(false), 1800);
  };

  const formatInstanceLabel = (id: string) => unitNameByInstance.get(id) ?? id;

  return (
    <div className="space-y-3">
      {/* Elite Downgrade High-Contrast Alert Banner */}
      {downgradeWarnings.map((warn) => (
        <div
          key={warn.key}
          className="rounded-xl border-2 border-red-500 bg-red-600/20 p-3 shadow-lg shadow-red-950/40"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <div className="min-w-0">
              <div className="text-xs font-bold tracking-wide text-red-200">
                严禁合金降次预警（白卡 {warn.normalTotal} 层 → 金卡 {warn.eliteTotal} 层，净亏{' '}
                {warn.loss} 层）
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-red-100/85">{warn.label}</p>
            </div>
          </div>
        </div>
      ))}

      {/* One-Click Presets */}
      <div className="rounded-xl border border-[#243247] bg-[#161f2e]/85 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
            <Layers className="h-3.5 w-3.5 text-[#f59e0b]" />
            经典叠层预设
          </span>
          {onHighlightSynergy && placedChessIds.length > 0 && (
            <button
              type="button"
              onClick={() => onHighlightSynergy(placedChessIds)}
              className="rounded border border-[#38bdf8]/40 bg-[#38bdf8]/10 px-2 py-0.5 text-[11px] text-[#38bdf8] hover:bg-[#38bdf8]/20"
            >
              高亮协同
            </button>
          )}
        </div>
        <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-3">
          {STACKING_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleApplyPreset(preset.id)}
              className={`min-h-[38px] rounded-lg border px-2.5 py-1.5 text-left transition ${
                activePresetId === preset.id
                  ? 'border-[#f59e0b] bg-[#f59e0b]/15 text-amber-100'
                  : 'border-[#243247] bg-[#0b0f17]/80 text-slate-300 hover:border-[#38bdf8]/60'
              }`}
            >
              <div className="text-[11px] font-semibold leading-tight">{preset.label}</div>
              <div className="mt-0.5 line-clamp-1 text-[10px] text-slate-400">
                {preset.shortDesc}
              </div>
            </button>
          ))}
        </div>

        {/* External Imported Units Banner */}
        {importedUnits.length > 0 && (
          <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-[#38bdf8]/35 bg-[#38bdf8]/10 px-2.5 py-2">
            <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-sky-200">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#38bdf8]" />
              <span className="truncate">
                外部导入干员：{importedUnits.map((u) => u.name).join('、')}
              </span>
            </div>
            <button
              type="button"
              onClick={handleLoadImported}
              className="shrink-0 rounded bg-[#38bdf8] px-2 py-1 text-[10px] font-semibold text-slate-950 hover:bg-sky-300"
            >
              重新载入拓扑
            </button>
          </div>
        )}

        {/* Banned Unit Toggle if any placed unit is banned */}
        {bannedPlacedCount > 0 && (
          <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-red-500/35 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-200">
            <span>当前拓扑中有 {bannedPlacedCount} 名干员在本局被 Ban</span>
            <button
              type="button"
              onClick={() => setIncludeBannedInSim((v) => !v)}
              className="shrink-0 rounded border border-red-400/50 bg-red-500/20 px-2 py-0.5 text-[10px] hover:bg-red-500/30"
            >
              {includeBannedInSim ? '模拟中（点击排除）' : '已排除（点击纳入）'}
            </button>
          </div>
        )}
      </div>

      {/* Bond Totals Result Cards + Push to DPS */}
      <div className="rounded-xl border border-[#243247] bg-[#161f2e]/85 p-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-100">
            单场盟约总产出 (bondTotals)
          </span>
          <span className="font-mono text-[10px] text-slate-400">
            激活盟约 {simResult.activatedBondIds.length} · 特质 {simResult.perTraitResults.length}
          </span>
        </div>

        {bondTotalEntries.length > 0 ? (
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {bondTotalEntries.map(([bondId, total]) => {
              const bond = selectBondById(bundle, bondId);
              return (
                <div
                  key={bondId}
                  className="flex items-center justify-between rounded-lg border border-[#243247] bg-[#0b0f17]/85 px-2.5 py-2"
                >
                  <span className="truncate text-[11px] text-slate-300">
                    {bond?.name ?? bondId}
                  </span>
                  <span className="ml-2 font-mono text-sm font-bold text-[#38bdf8]">
                    {total} 层
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="mt-2 text-center text-[11px] text-slate-500">
            当前配置暂无盟约叠层产出，请检查干员连线或尝试加载上方预设。
          </p>
        )}

        {infoWarnings.length > 0 && (
          <div className="mt-2 space-y-1 border-t border-[#243247] pt-2">
            {infoWarnings.map((w, idx) => (
              <div
                key={`${w.code}-${idx}`}
                className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-200"
              >
                {w.message}
              </div>
            ))}
          </div>
        )}

        {onSendBondStacksToDps && (
          <button
            type="button"
            disabled={bondTotalEntries.length === 0}
            onClick={handleSendToDps}
            className="mt-2.5 inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#38bdf8]/50 bg-[#38bdf8]/15 px-3 py-2 text-xs font-semibold text-[#38bdf8] transition hover:bg-[#38bdf8]/25 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" />
            {sentFeedback ? '已推送至 DPS 面板' : '一键将当前叠层结果推送至 DPS 面板'}
          </button>
        )}
      </div>

      {/* Placed Units Editor */}
      <div className="rounded-xl border border-[#243247] bg-[#161f2e]/85 p-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-100">
            已放置干员实例 ({placedUnits.length})
          </span>
          <span className="text-[10px] text-amber-300/90">转职不改第一盟约</span>
        </div>

        <div className="mt-2 space-y-2">
          {placedUnits.map((placed, idx) => {
            const status = banResult.unitStatuses[placed.unit.chessId];
            const isBanned = status?.alive === false;
            const currentTransfer = placed.transferBondIds?.[0] ?? '';
            const firstBond = placed.unit.firstBondId
              ? selectBondById(bundle, placed.unit.firstBondId)
              : undefined;

            return (
              <div
                key={placed.instanceId}
                className={`rounded-lg border p-2.5 ${
                  isBanned
                    ? 'border-red-500/40 bg-red-950/20'
                    : 'border-[#243247] bg-[#0b0f17]/80'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectUnit(placed.unit.chessId)}
                    className="flex min-w-0 items-center gap-1.5 text-left"
                  >
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                      #{idx + 1}
                    </span>
                    <span
                      className={`truncate text-xs font-semibold hover:underline ${
                        isBanned ? 'text-red-300 line-through' : 'text-slate-100'
                      }`}
                    >
                      {placed.unit.name}
                    </span>
                    {isBanned && (
                      <span className="shrink-0 rounded bg-red-500/25 px-1 text-[9px] text-red-200">
                        本局Ban
                      </span>
                    )}
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateRank(
                          placed.instanceId,
                          placed.rank === 'normal' ? 'elite' : 'normal',
                        )
                      }
                      className={`rounded border px-2 py-0.5 text-[10px] font-semibold transition ${
                        placed.rank === 'elite'
                          ? 'border-[#f59e0b]/60 bg-[#f59e0b]/20 text-amber-200'
                          : 'border-slate-600 bg-slate-800 text-slate-200'
                      }`}
                    >
                      {placed.rank === 'elite' ? '金 (elite)' : '白 (normal)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveUnit(placed.instanceId)}
                      aria-label={`移除 ${placed.unit.name}`}
                      className="rounded p-1 text-slate-400 hover:bg-red-500/15 hover:text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
                  <span>一盟: {firstBond?.name ?? placed.unit.firstBondId ?? '无'}</span>
                  <label className="inline-flex cursor-pointer items-center gap-1 text-slate-300">
                    <input
                      type="checkbox"
                      checked={Boolean(placed.hasIsomer)}
                      onChange={() => handleToggleIsomer(placed.instanceId)}
                      className="h-3 w-3 rounded border-slate-600 accent-[#38bdf8]"
                    />
                    变形同构体
                  </label>
                  <select
                    value={currentTransfer}
                    onChange={(e) => handleChangeTransferBond(placed.instanceId, e.target.value)}
                    aria-label="附加转职盟约"
                    className="max-w-[140px] rounded border border-[#243247] bg-[#111827] px-1.5 py-0.5 text-[10px] text-slate-200 focus:border-[#38bdf8] focus:outline-none"
                  >
                    <option value="">附加转职: 无</option>
                    {transferableBonds.map((b) => (
                      <option key={b.bondId} value={b.bondId}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            );
          })}
        </div>

        {/* Add Unit Search */}
        <div className="mt-2.5 border-t border-[#243247] pt-2.5">
          <input
            type="text"
            value={unitSearch}
            onChange={(e) => setUnitSearch(e.target.value)}
            placeholder="搜索添加干员（支持同名多份，如双阿米娅）..."
            className="w-full rounded-lg border border-[#243247] bg-[#0b0f17] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#38bdf8] focus:outline-none"
          />
          <div className="mt-1.5 flex flex-wrap gap-1">
            {addableUnits.map((u) => {
              const alive = banResult.unitStatuses[u.chessId]?.alive !== false;
              return (
                <button
                  key={u.chessId}
                  type="button"
                  onClick={() => handleAddUnit(u.chessId)}
                  className={`inline-flex items-center gap-0.5 rounded border px-2 py-1 text-[10px] transition ${
                    alive
                      ? 'border-[#243247] bg-[#0b0f17] text-slate-200 hover:border-[#38bdf8]/60 hover:text-[#38bdf8]'
                      : 'border-red-500/30 bg-red-950/20 text-red-300/70'
                  }`}
                >
                  <Plus className="h-2.5 w-2.5" />
                  {u.name}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Topology Relations Editor */}
      <div className="rounded-xl border border-[#243247] bg-[#161f2e]/85 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
            <Link2 className="h-3.5 w-3.5 text-[#38bdf8]" />
            站位拓扑连线 ({relations.length})
          </span>
          <span className="text-[10px] text-slate-400">同盟约全局自动生效</span>
        </div>

        <div className="mt-2 space-y-1.5">
          {relations.length === 0 ? (
            <p className="text-[11px] text-slate-500">暂无朝向拓扑连线，可在下方添加。</p>
          ) : (
            relations.map((rel, idx) => (
              <div
                key={`${rel.fromInstanceId}-${rel.toInstanceId}-${rel.slot}-${idx}`}
                className="flex items-center justify-between gap-2 rounded-lg border border-[#243247] bg-[#0b0f17]/80 px-2.5 py-1.5 text-[11px]"
              >
                <div className="min-w-0 truncate text-slate-200">
                  <span className="font-medium text-sky-300">
                    {formatInstanceLabel(rel.fromInstanceId)}
                  </span>{' '}
                  <span className="text-slate-500">[{rel.slot}]</span> →{' '}
                  <span className="font-medium text-amber-200">
                    {formatInstanceLabel(rel.toInstanceId)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveRelation(idx)}
                  aria-label="删除拓扑连线"
                  className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-red-500/15 hover:text-red-300"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))
          )}
        </div>

        {placedUnits.length >= 1 && (
          <div className="mt-2.5 grid grid-cols-2 gap-1.5 border-t border-[#243247] pt-2.5">
            <select
              value={newRelFrom}
              onChange={(e) => setNewRelFrom(e.target.value)}
              className="rounded border border-[#243247] bg-[#0b0f17] px-2 py-1 text-[11px] text-slate-200"
            >
              <option value="">来源干员...</option>
              {placedUnits.map((p, idx) => (
                <option key={p.instanceId} value={p.instanceId}>
                  #{idx + 1} {p.unit.name}
                </option>
              ))}
            </select>
            <select
              value={newRelTo}
              onChange={(e) => setNewRelTo(e.target.value)}
              className="rounded border border-[#243247] bg-[#0b0f17] px-2 py-1 text-[11px] text-slate-200"
            >
              <option value="">目标干员...</option>
              {placedUnits.map((p, idx) => (
                <option key={p.instanceId} value={p.instanceId}>
                  #{idx + 1} {p.unit.name}
                </option>
              ))}
            </select>
            <select
              value={newRelSlot}
              onChange={(e) => setNewRelSlot(e.target.value as DirectionSlot)}
              className="rounded border border-[#243247] bg-[#0b0f17] px-2 py-1 text-[11px] text-slate-200"
            >
              {EDITABLE_DIRECTION_SLOTS.map((slot) => (
                <option key={slot} value={slot}>
                  {DIRECTION_SLOT_LABELS[slot]}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleAddRelation}
              className="min-h-[32px] rounded border border-[#38bdf8]/45 bg-[#38bdf8]/15 px-2 py-1 text-[11px] font-semibold text-[#38bdf8] hover:bg-[#38bdf8]/25"
            >
              添加连线
            </button>
          </div>
        )}
      </div>

      {/* Collapsible MechanicsConfig Switches */}
      <div className="rounded-xl border border-[#243247] bg-[#161f2e]/85">
        <button
          type="button"
          onClick={() => setShowMechanics((v) => !v)}
          className="flex w-full items-center justify-between px-3 py-2.5 text-xs font-semibold text-slate-200"
        >
          <span className="flex items-center gap-1.5">
            <Settings2 className="h-3.5 w-3.5 text-amber-400" />
            待实测边界机制开关 (MechanicsConfig)
          </span>
          {showMechanics ? (
            <ChevronUp className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          )}
        </button>

        {showMechanics && (
          <div className="space-y-2.5 border-t border-[#243247] p-3 text-[11px]">
            <label className="block space-y-1">
              <span className="text-slate-300">
                多上限乘算叠加方式 <span className="text-amber-300/80">(待局内实测确认)</span>
              </span>
              <select
                value={mechanicsConfig.multiCapMultMode}
                onChange={(e) =>
                  setMechanicsConfig((c) => ({
                    ...c,
                    multiCapMultMode: e.target.value as MechanicsConfig['multiCapMultMode'],
                  }))
                }
                className="w-full rounded border border-[#243247] bg-[#0b0f17] px-2 py-1.5 text-slate-200"
              >
                <option value="additive_in_bucket">乘区内部加算 (additive_in_bucket)</option>
                <option value="multiplicative_chain">独立连乘 (multiplicative_chain)</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-slate-300">
                触顶余数处理 <span className="text-amber-300/80">(待局内实测确认)</span>
              </span>
              <select
                value={mechanicsConfig.capRemainderMode}
                onChange={(e) =>
                  setMechanicsConfig((c) => ({
                    ...c,
                    capRemainderMode: e.target.value as MechanicsConfig['capRemainderMode'],
                  }))
                }
                className="w-full rounded border border-[#243247] bg-[#0b0f17] px-2 py-1.5 text-slate-200"
              >
                <option value="truncate_to_cap">触顶截断 (truncate_to_cap)</option>
                <option value="allow_overflow">满额溢出 (allow_overflow)</option>
                <option value="strict_floor">保守整除 (strict_floor)</option>
              </select>
            </label>

            <label className="flex cursor-pointer items-center justify-between gap-2 text-slate-300">
              <span>
                金/白华法琳同朝向共享上限{' '}
                <span className="text-amber-300/80">(待局内实测确认)</span>
              </span>
              <input
                type="checkbox"
                checked={mechanicsConfig.warfarinMixedCapShared}
                onChange={(e) =>
                  setMechanicsConfig((c) => ({
                    ...c,
                    warfarinMixedCapShared: e.target.checked,
                  }))
                }
                className="h-4 w-4 accent-[#38bdf8]"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-slate-300">
                佩佩身后特质阿米娅归属{' '}
                <span className="text-amber-300/80">(待局内实测确认)</span>
              </span>
              <select
                value={mechanicsConfig.pepeBackAmiyaTarget}
                onChange={(e) =>
                  setMechanicsConfig((c) => ({
                    ...c,
                    pepeBackAmiyaTarget: e.target.value as MechanicsConfig['pepeBackAmiyaTarget'],
                  }))
                }
                className="w-full rounded border border-[#243247] bg-[#0b0f17] px-2 py-1.5 text-slate-200"
              >
                <option value="pepe">吃朝向佩佩的阿米娅 (pepe)</option>
                <option value="back_unit">吃朝向身后干员的阿米娅 (back_unit)</option>
              </select>
            </label>
          </div>
        )}
      </div>

      {/* Per-Trait Formula Breakdown */}
      <div className="rounded-xl border border-[#243247] bg-[#161f2e]/85 p-3">
        <div className="text-xs font-semibold text-slate-100">
          特质逐项公式拆解 ({simResult.perTraitResults.length})
        </div>
        <div className="mt-2 space-y-2">
          {simResult.perTraitResults.map((trait, idx) => (
            <div
              key={`${trait.ownerInstanceId}-${trait.garrisonId}-${idx}`}
              className="rounded-lg border border-[#243247] bg-[#0b0f17]/80 p-2.5 text-[11px]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 truncate font-medium text-slate-100">
                  {trait.ownerName}
                  {trait.isGranted && (
                    <span className="ml-1 text-[10px] text-amber-300">
                      (来自 {trait.sourceName})
                    </span>
                  )}
                </div>
                <span className="shrink-0 font-mono font-bold text-emerald-300">
                  {trait.formula.total} 层
                </span>
              </div>
              <div className="mt-1 flex flex-wrap gap-x-2.5 gap-y-0.5 font-mono text-[10px] text-slate-400">
                <span>Cap_eff={trait.formula.capEff}</span>
                <span>K={trait.formula.triggersK}</span>
                <span>Base={trait.formula.baseTotal}</span>
                <span>K×E={trait.formula.extraTotal}</span>
              </div>
              {(trait.appliedModifiers.capMultSources.length > 0 ||
                trait.appliedModifiers.capAddSources.length > 0 ||
                trait.appliedModifiers.extraPierceSources.length > 0) && (
                <div className="mt-1 flex flex-wrap gap-1 text-[10px]">
                  {trait.appliedModifiers.capMultSources.map((s, i) => (
                    <span
                      key={`m-${i}`}
                      className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-300"
                    >
                      {s.sourceName} ×(1+{s.factor})
                    </span>
                  ))}
                  {trait.appliedModifiers.capAddSources.map((s, i) => (
                    <span
                      key={`a-${i}`}
                      className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300"
                    >
                      {s.sourceName} +{s.add}
                    </span>
                  ))}
                  {trait.appliedModifiers.extraPierceSources.map((s, i) => (
                    <span
                      key={`e-${i}`}
                      className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300"
                    >
                      {s.sourceName} 穿+{s.extraCnt}/次
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

