import { useEffect, useMemo, useState } from 'react';
import type {
  BondStackDpsFormula,
  DamageType,
  EquipDef,
} from '@weishu/shared-types';
import { calculateDps, calculateDpsCurve } from '@weishu/core-engine';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Gauge,
  Plus,
  ShieldAlert,
  Swords,
  Trash2,
} from 'lucide-react';
import type { DpsCalculatorPanelProps } from './contracts';
import { selectBondById, selectUnitById } from '../store/selectors';
import {
  bondHasDpsScaling,
  DAMAGE_TYPE_OPTIONS,
  DEFAULT_DEF_SWEEP,
  DEFAULT_RES_SWEEP,
  getBondBuffSummary,
  hasBuffEffects,
  parseNumberList,
  parseSafeNumber,
  safeFinite,
} from './dpsHelpers';

interface SelectedEquipEntry {
  key: string;
  equip: EquipDef;
  isElite: boolean;
}

interface BondStackEntry {
  bondId: string;
  stacks: number;
  atkSlot: 'atk_direct_mult' | 'atk_final_mult';
}

export function DpsCalculatorPanel({
  bundle,
  banResult,
  initialCharId,
  externalBondStacks,
  onSelectUnit,
}: DpsCalculatorPanelProps) {
  const highTierCarries = useMemo(
    () =>
      banResult.aliveUnits
        .filter((u) => u.tier >= 5 && !u.isDiySlot && !u.isHidden)
        .sort((a, b) => b.tier - a.tier || b.baseStats.atk - a.baseStats.atk),
    [banResult.aliveUnits],
  );

  const defaultCarry = useMemo(
    () =>
      (initialCharId ? selectUnitById(bundle, initialCharId) : undefined) ??
      highTierCarries[0] ??
      bundle.units.find((u) => !u.isDiySlot),
    [bundle, initialCharId, highTierCarries],
  );

  const [selectedChessId, setSelectedChessId] = useState<string>(defaultCarry?.chessId ?? '');
  const [unitQuery, setUnitQuery] = useState('');

  // Manual stat overrides (raw strings allow smooth editing while parseSafeNumber guarantees finite bounds)
  const [baseAtkRaw, setBaseAtkRaw] = useState<string>(String(defaultCarry?.baseStats.atk ?? 800));
  const [baseAttackTimeRaw, setBaseAttackTimeRaw] = useState<string>(
    String(defaultCarry?.baseStats.baseAttackTime ?? 1.0),
  );
  const [damageType, setDamageType] = useState<DamageType>(
    defaultCarry?.baseStats.damageType ?? 'PHYS',
  );
  const [skillMultiplierRaw, setSkillMultiplierRaw] = useState<string>('1');
  const [hitsPerAttackRaw, setHitsPerAttackRaw] = useState<string>('1');
  const [enemyDefRaw, setEnemyDefRaw] = useState<string>('1000');
  const [enemyResRaw, setEnemyResRaw] = useState<string>('40');

  // Bond stacks
  const [bondStackRows, setBondStackRows] = useState<BondStackEntry[]>([]);
  const [syncedFromStacking, setSyncedFromStacking] = useState(false);
  const [newBondId, setNewBondId] = useState<string>('');

  // Equips
  const [equippedList, setEquippedList] = useState<SelectedEquipEntry[]>([]);
  const [newEquipId, setNewEquipId] = useState<string>('');

  // Manual buckets (collapsed by default to keep mobile clean)
  const [showManualBuckets, setShowManualBuckets] = useState(false);
  const [directAddRaw, setDirectAddRaw] = useState('');
  const [directMultRaw, setDirectMultRaw] = useState('');
  const [finalAddRaw, setFinalAddRaw] = useState('');
  const [finalMultRaw, setFinalMultRaw] = useState('');
  const [aspdBonusRaw, setAspdBonusRaw] = useState('');
  const [indepMultRaw, setIndepMultRaw] = useState('');
  const [defShredFlatRaw, setDefShredFlatRaw] = useState('');
  const [defShredPctRaw, setDefShredPctRaw] = useState('');
  const [defIgnoreFlatRaw, setDefIgnoreFlatRaw] = useState('');
  const [defIgnorePctRaw, setDefIgnorePctRaw] = useState('');
  const [resShredFlatRaw, setResShredFlatRaw] = useState('');
  const [resShredPctRaw, setResShredPctRaw] = useState('');
  const [resIgnoreFlatRaw, setResIgnoreFlatRaw] = useState('');
  const [resIgnorePctRaw, setResIgnorePctRaw] = useState('');

  const activeUnit = useMemo(
    () => (selectedChessId ? selectUnitById(bundle, selectedChessId) : defaultCarry),
    [bundle, selectedChessId, defaultCarry],
  );

  // Sync when external initialCharId changes
  useEffect(() => {
    if (!initialCharId) return;
    const unit = selectUnitById(bundle, initialCharId);
    if (!unit) return;
    setSelectedChessId(unit.chessId);
    setBaseAtkRaw(String(safeFinite(unit.baseStats.atk, 800)));
    setBaseAttackTimeRaw(
      String(unit.baseStats.baseAttackTime > 0 ? safeFinite(unit.baseStats.baseAttackTime, 1.0) : 1.0),
    );
    setDamageType(unit.baseStats.damageType);
  }, [bundle, initialCharId]);

  // Sync externalBondStacks from StackingCalculatorPanel
  useEffect(() => {
    if (!externalBondStacks) return;
    const entries = Object.entries(externalBondStacks).filter(
      ([, stacks]) => Number.isFinite(stacks) && stacks > 0,
    );
    if (entries.length === 0) return;
    setBondStackRows(
      entries.map(([bondId, stacks]) => ({
        bondId,
        stacks: Math.min(999, Math.max(0, Math.round(stacks))),
        atkSlot: 'atk_direct_mult',
      })),
    );
    setSyncedFromStacking(true);
  }, [externalBondStacks]);

  const handleSelectUnitLocal = (chessId: string) => {
    const unit = selectUnitById(bundle, chessId);
    if (!unit) return;
    setSelectedChessId(unit.chessId);
    setBaseAtkRaw(String(safeFinite(unit.baseStats.atk, 800)));
    setBaseAttackTimeRaw(
      String(unit.baseStats.baseAttackTime > 0 ? safeFinite(unit.baseStats.baseAttackTime, 1.0) : 1.0),
    );
    setDamageType(unit.baseStats.damageType);
  };

  const filteredUnits = useMemo(() => {
    const q = unitQuery.trim().toLowerCase();
    const list = bundle.units.filter((u) => !u.isDiySlot && !u.isHidden);
    const matches = q
      ? list.filter(
          (u) =>
            u.name.toLowerCase().includes(q) ||
            u.charId.toLowerCase().includes(q) ||
            u.chessId.toLowerCase().includes(q),
        )
      : highTierCarries;
    // Alive units first
    return matches
      .slice()
      .sort((a, b) => {
        const aAlive = banResult.unitStatuses[a.chessId]?.alive ? 1 : 0;
        const bAlive = banResult.unitStatuses[b.chessId]?.alive ? 1 : 0;
        return bAlive - aAlive || b.tier - a.tier || b.baseStats.atk - a.baseStats.atk;
      })
      .slice(0, 12);
  }, [bundle.units, banResult.unitStatuses, highTierCarries, unitQuery]);

  const scalingBonds = useMemo(
    () => bundle.bonds.filter((b) => bondHasDpsScaling(b)),
    [bundle.bonds],
  );

  const buffEquips = useMemo(
    () => bundle.equips.filter((e) => hasBuffEffects(e)),
    [bundle.equips],
  );

  const handleAddBondRow = () => {
    if (!newBondId) return;
    setBondStackRows((prev) => {
      if (prev.some((r) => r.bondId === newBondId)) return prev;
      return [...prev, { bondId: newBondId, stacks: 50, atkSlot: 'atk_direct_mult' }];
    });
    setNewBondId('');
  };

  const handleUpdateBondStacks = (bondId: string, stacks: number) => {
    const safeStacks = Math.min(999, Math.max(0, Math.round(safeFinite(stacks, 0))));
    setBondStackRows((prev) =>
      prev.map((r) => (r.bondId === bondId ? { ...r, stacks: safeStacks } : r)),
    );
  };

  const handleToggleBondSlot = (bondId: string) => {
    setBondStackRows((prev) =>
      prev.map((r) =>
        r.bondId === bondId
          ? {
              ...r,
              atkSlot:
                r.atkSlot === 'atk_direct_mult' ? 'atk_final_mult' : 'atk_direct_mult',
            }
          : r,
      ),
    );
  };

  const handleRemoveBondRow = (bondId: string) => {
    setBondStackRows((prev) => prev.filter((r) => r.bondId !== bondId));
  };

  const handleAddEquip = () => {
    if (!newEquipId) return;
    const eq = buffEquips.find((e) => e.trapId === newEquipId);
    if (!eq) return;
    setEquippedList((prev) => [
      ...prev,
      { key: `${eq.trapId}_${Date.now()}_${prev.length}`, equip: eq, isElite: false },
    ]);
    setNewEquipId('');
  };

  const handleToggleEquipElite = (key: string) => {
    setEquippedList((prev) =>
      prev.map((e) => (e.key === key ? { ...e, isElite: !e.isElite } : e)),
    );
  };

  const handleRemoveEquip = (key: string) => {
    setEquippedList((prev) => prev.filter((e) => e.key !== key));
  };

  const dpsInput = useMemo(() => {
    const bondStacks: BondStackDpsFormula[] = bondStackRows.map((r) => ({
      bondId: r.bondId,
      stacks: Math.min(999, Math.max(0, safeFinite(r.stacks, 0))),
      atkSlot: r.atkSlot,
    }));

    const clampBucket = (list: number[], min: number, max: number) =>
      list.map((n) => Math.min(max, Math.max(min, safeFinite(n, 0))));

    return {
      baseAtk: parseSafeNumber(baseAtkRaw, 0, 0, 1e7),
      baseAttackTime: parseSafeNumber(baseAttackTimeRaw, 1.0, 0.05, 60),
      damageType,
      enemyDef: parseSafeNumber(enemyDefRaw, 0, 0, 1e7),
      enemyRes: parseSafeNumber(enemyResRaw, 0, 0, 100),
      skillMultiplier: parseSafeNumber(skillMultiplierRaw, 0, 0, 1e4),
      hitsPerAttack: Math.round(parseSafeNumber(hitsPerAttackRaw, 1, 1, 1000)),
      directAdd: clampBucket(parseNumberList(directAddRaw), -1e7, 1e7),
      directMult: clampBucket(parseNumberList(directMultRaw), -100, 1e4),
      finalAdd: clampBucket(parseNumberList(finalAddRaw), -1e7, 1e7),
      finalMult: clampBucket(parseNumberList(finalMultRaw), 0, 1e4),
      aspdBonus: clampBucket(parseNumberList(aspdBonusRaw), -1000, 1000),
      indepDmgMultipliers: clampBucket(parseNumberList(indepMultRaw), 0, 1e4),
      defShredFlat: clampBucket(parseNumberList(defShredFlatRaw), 0, 1e7),
      defShredPct: clampBucket(parseNumberList(defShredPctRaw), 0, 1),
      defIgnoreFlat: clampBucket(parseNumberList(defIgnoreFlatRaw), 0, 1e7),
      defIgnorePct: clampBucket(parseNumberList(defIgnorePctRaw), 0, 1),
      resShredFlat: clampBucket(parseNumberList(resShredFlatRaw), 0, 100),
      resShredPct: clampBucket(parseNumberList(resShredPctRaw), 0, 1),
      resIgnoreFlat: clampBucket(parseNumberList(resIgnoreFlatRaw), 0, 100),
      resIgnorePct: clampBucket(parseNumberList(resIgnorePctRaw), 0, 1),
      bondStacks,
      bundle,
      equips: equippedList.map((e) => ({ equip: e.equip, isElite: e.isElite })),
    };
  }, [
    baseAtkRaw,
    baseAttackTimeRaw,
    damageType,
    enemyDefRaw,
    enemyResRaw,
    skillMultiplierRaw,
    hitsPerAttackRaw,
    directAddRaw,
    directMultRaw,
    finalAddRaw,
    finalMultRaw,
    aspdBonusRaw,
    indepMultRaw,
    defShredFlatRaw,
    defShredPctRaw,
    defIgnoreFlatRaw,
    defIgnorePctRaw,
    resShredFlatRaw,
    resShredPctRaw,
    resIgnoreFlatRaw,
    resIgnorePctRaw,
    bondStackRows,
    bundle,
    equippedList,
  ]);

  const result = useMemo(() => calculateDps(dpsInput), [dpsInput]);

  const curveAxis = damageType === 'ARTS' ? 'enemyRes' : 'enemyDef';
  const curveValues = damageType === 'ARTS' ? DEFAULT_RES_SWEEP : DEFAULT_DEF_SWEEP;
  const curveData = useMemo(
    () => calculateDpsCurve(dpsInput, curveAxis, curveValues),
    [dpsInput, curveAxis, curveValues],
  );
  const maxCurveDps = useMemo(
    () => Math.max(1, ...curveData.map((d) => safeFinite(d.dps, 0))),
    [curveData],
  );

  return (
    <div className="space-y-3">
      {/* Headline DPS & Scratch Warning */}
      <div className="rounded-xl border border-[#243247] bg-[#161f2e]/90 p-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400">
              当前实时 DPS ({damageType})
            </div>
            <div className="mt-0.5 font-mono text-2xl font-bold text-[#38bdf8]">
              {Math.round(safeFinite(result.dps)).toLocaleString()}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[10px] text-slate-400">单发伤害 / 面板 ATK</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-[#f59e0b]">
              {Math.round(safeFinite(result.damagePerHit)).toLocaleString()} /{' '}
              {Math.round(safeFinite(result.atkPanel)).toLocaleString()}
            </div>
          </div>
        </div>

        {/* 30fps Attack Frame Indicator */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#243247] bg-[#0b0f17]/85 px-2.5 py-2 text-[11px]">
          <div className="flex items-center gap-1.5 text-slate-200">
            <Activity className="h-3.5 w-3.5 text-[#38bdf8]" />
            <span>
              攻速 <strong className="font-mono text-slate-100">{result.effectiveAspd}</strong> ·{' '}
              <strong className="font-mono text-[#38bdf8]">{result.attackFrames} 帧</strong> (
              {result.actualAttackInterval.toFixed(3)}s)
            </span>
          </div>
          <span
            className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
              result.aspdToNextFrame !== null
                ? 'bg-amber-500/20 text-amber-200'
                : 'bg-emerald-500/20 text-emerald-200'
            }`}
          >
            {result.aspdToNextFrame !== null
              ? `再补 +${result.aspdToNextFrame} 攻速压低1帧`
              : '已达攻速帧上限'}
          </span>
        </div>

        {/* 5% Scratch Floor Alert */}
        {result.isScratchFloor && (
          <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-red-500/50 bg-red-500/15 px-2.5 py-1.5 text-[11px] font-medium text-red-200">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-400" />
            <span>已触发 5% 抛光保底伤害（有效防/抗过高，建议补充破甲/法穿或提升乘区）</span>
          </div>
        )}
      </div>

      {/* Operator Picker & Base Stats */}
      <div className="rounded-xl border border-[#243247] bg-[#161f2e]/85 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
            <Swords className="h-3.5 w-3.5 text-rose-400" />
            主 C：{activeUnit?.name ?? '未选择'}
          </span>
          {activeUnit && (
            <button
              type="button"
              onClick={() => onSelectUnit(activeUnit.chessId)}
              className="text-[11px] text-[#38bdf8] hover:underline"
            >
              定位节点
            </button>
          )}
        </div>

        <input
          type="text"
          value={unitQuery}
          onChange={(e) => setUnitQuery(e.target.value)}
          placeholder="搜索干员名/ID 装载白值..."
          className="mt-2 w-full rounded-lg border border-[#243247] bg-[#0b0f17] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#38bdf8] focus:outline-none"
        />

        <div className="mt-1.5 flex flex-wrap gap-1">
          {filteredUnits.map((u) => {
            const alive = banResult.unitStatuses[u.chessId]?.alive !== false;
            return (
              <button
                key={u.chessId}
                type="button"
                onClick={() => handleSelectUnitLocal(u.chessId)}
                className={`rounded border px-2 py-0.5 text-[10px] transition ${
                  activeUnit?.chessId === u.chessId
                    ? 'border-[#38bdf8] bg-[#38bdf8]/20 text-sky-100'
                    : alive
                      ? 'border-[#243247] bg-[#0b0f17] text-slate-300 hover:border-[#38bdf8]/50'
                      : 'border-red-500/30 bg-red-950/20 text-red-300/60 line-through'
                }`}
              >
                {u.tier}阶 {u.name}
              </button>
            );
          })}
        </div>

        {/* Stat Override Inputs */}
        <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-[10px]">
          <label className="block">
            <span className="text-slate-400">白值 ATK</span>
            <input
              type="number"
              min="0"
              value={baseAtkRaw}
              onChange={(e) => setBaseAtkRaw(e.target.value)}
              className="mt-0.5 w-full rounded border border-[#243247] bg-[#0b0f17] px-2 py-1 font-mono text-xs text-slate-100"
            />
          </label>
          <label className="block">
            <span className="text-slate-400">攻击间隔(s)</span>
            <input
              type="number"
              min="0.05"
              step="0.05"
              value={baseAttackTimeRaw}
              onChange={(e) => setBaseAttackTimeRaw(e.target.value)}
              className="mt-0.5 w-full rounded border border-[#243247] bg-[#0b0f17] px-2 py-1 font-mono text-xs text-slate-100"
            />
          </label>
          <label className="block">
            <span className="text-slate-400">伤害类型</span>
            <select
              value={damageType}
              onChange={(e) => setDamageType(e.target.value as DamageType)}
              className="mt-0.5 w-full rounded border border-[#243247] bg-[#0b0f17] px-1.5 py-1 text-xs text-slate-100"
            >
              {DAMAGE_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-slate-400">技能倍率</span>
            <input
              type="number"
              min="0"
              step="0.1"
              value={skillMultiplierRaw}
              onChange={(e) => setSkillMultiplierRaw(e.target.value)}
              className="mt-0.5 w-full rounded border border-[#243247] bg-[#0b0f17] px-2 py-1 font-mono text-xs text-slate-100"
            />
          </label>
          <label className="block">
            <span className="text-slate-400">每击段数</span>
            <input
              type="number"
              min="1"
              value={hitsPerAttackRaw}
              onChange={(e) => setHitsPerAttackRaw(e.target.value)}
              className="mt-0.5 w-full rounded border border-[#243247] bg-[#0b0f17] px-2 py-1 font-mono text-xs text-slate-100"
            />
          </label>
          <label className="block">
            <span className="text-slate-400">
              {damageType === 'ARTS' ? '敌方法抗 RES' : '敌方防御 DEF'}
            </span>
            <input
              type="number"
              min="0"
              max={damageType === 'ARTS' ? '100' : undefined}
              value={damageType === 'ARTS' ? enemyResRaw : enemyDefRaw}
              onChange={(e) =>
                damageType === 'ARTS'
                  ? setEnemyResRaw(e.target.value)
                  : setEnemyDefRaw(e.target.value)
              }
              className="mt-0.5 w-full rounded border border-[#243247] bg-[#0b0f17] px-2 py-1 font-mono text-xs text-slate-100"
            />
          </label>
        </div>
      </div>

      {/* Bond Stacks Injection */}
      <div className="rounded-xl border border-[#243247] bg-[#161f2e]/85 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
            <Gauge className="h-3.5 w-3.5 text-[#f59e0b]" />
            卫戍盟约层数注入 ({bondStackRows.length})
          </span>
          {syncedFromStacking && bondStackRows.length > 0 && (
            <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-300">
              已同步叠层面板
            </span>
          )}
        </div>

        <div className="mt-2 space-y-1.5">
          {bondStackRows.map((row) => {
            const bond = selectBondById(bundle, row.bondId);
            return (
              <div
                key={row.bondId}
                className="rounded-lg border border-[#243247] bg-[#0b0f17]/80 p-2 text-[11px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-amber-200">{bond?.name ?? row.bondId}</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleToggleBondSlot(row.bondId)}
                      className="rounded border border-[#243247] bg-[#161f2e] px-1.5 py-0.5 text-[10px] text-sky-300"
                    >
                      {row.atkSlot === 'atk_direct_mult' ? '直乘槽' : '终乘槽'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveBondRow(row.bondId)}
                      aria-label="移除盟约层数"
                      className="rounded p-0.5 text-slate-400 hover:text-red-300"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <input
                    type="range"
                    min="0"
                    max={Math.min(999, Math.max(300, Math.ceil(row.stacks / 50) * 50))}
                    value={row.stacks}
                    onChange={(e) => handleUpdateBondStacks(row.bondId, Number(e.target.value))}
                    className="flex-1 accent-[#f59e0b]"
                  />
                  <input
                    type="number"
                    min="0"
                    max="999"
                    value={row.stacks}
                    onChange={(e) =>
                      handleUpdateBondStacks(row.bondId, Number(e.target.value) || 0)
                    }
                    className="w-14 rounded border border-[#243247] bg-[#111827] px-1.5 py-0.5 text-right font-mono text-[11px] text-slate-100"
                  />
                </div>
                {bond && (
                  <div className="mt-1 text-[10px] text-slate-500">{getBondBuffSummary(bond)}</div>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-2 flex gap-1.5">
          <select
            value={newBondId}
            onChange={(e) => setNewBondId(e.target.value)}
            className="min-w-0 flex-1 rounded border border-[#243247] bg-[#0b0f17] px-2 py-1 text-[11px] text-slate-200"
          >
            <option value="">添加盟约层数...</option>
            {scalingBonds.map((b) => (
              <option key={b.bondId} value={b.bondId}>
                {b.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleAddBondRow}
            className="inline-flex min-h-[30px] items-center gap-1 rounded border border-[#f59e0b]/50 bg-[#f59e0b]/15 px-2.5 text-[11px] font-semibold text-amber-200 hover:bg-[#f59e0b]/25"
          >
            <Plus className="h-3 w-3" />
            添加
          </button>
        </div>
      </div>

      {/* Equip Selector */}
      <div className="rounded-xl border border-[#243247] bg-[#161f2e]/85 p-3">
        <div className="text-xs font-semibold text-slate-100">
          已佩戴装备 ({equippedList.length})
        </div>
        {equippedList.length > 0 && (
          <div className="mt-2 space-y-1.5">
            {equippedList.map((entry) => (
              <div
                key={entry.key}
                className="flex items-center justify-between gap-2 rounded-lg border border-[#243247] bg-[#0b0f17]/80 px-2.5 py-1.5 text-[11px]"
              >
                <span className="truncate text-slate-200">{entry.equip.name}</span>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleToggleEquipElite(entry.key)}
                    className={`rounded border px-1.5 py-0.5 text-[10px] ${
                      entry.isElite
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                        : 'border-slate-600 bg-slate-800 text-slate-300'
                    }`}
                  >
                    {entry.isElite ? '进阶' : '普通'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveEquip(entry.key)}
                    className="rounded p-0.5 text-slate-400 hover:text-red-300"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="mt-2 flex gap-1.5">
          <select
            value={newEquipId}
            onChange={(e) => setNewEquipId(e.target.value)}
            className="min-w-0 flex-1 rounded border border-[#243247] bg-[#0b0f17] px-2 py-1 text-[11px] text-slate-200"
          >
            <option value="">添加增益装备...</option>
            {buffEquips.map((eq) => (
              <option key={eq.trapId} value={eq.trapId}>
                {eq.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleAddEquip}
            className="inline-flex min-h-[30px] items-center gap-1 rounded border border-[#38bdf8]/45 bg-[#38bdf8]/15 px-2.5 text-[11px] font-semibold text-[#38bdf8] hover:bg-[#38bdf8]/25"
          >
            <Plus className="h-3 w-3" />
            佩戴
          </button>
        </div>
      </div>

      {/* Collapsible Manual Buckets & Shred Inputs */}
      <div className="rounded-xl border border-[#243247] bg-[#161f2e]/85">
        <button
          type="button"
          onClick={() => setShowManualBuckets((v) => !v)}
          className="flex w-full items-center justify-between px-3 py-2.5 text-xs font-semibold text-slate-200"
        >
          <span>手动乘区 / 破甲法穿微调（逗号分隔多项）</span>
          {showManualBuckets ? (
            <ChevronUp className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          )}
        </button>

        {showManualBuckets && (
          <div className="grid grid-cols-2 gap-2 border-t border-[#243247] p-3 text-[10px]">
            <label className="block">
              <span className="text-slate-400">直接加算 (如 100, 50)</span>
              <input
                value={directAddRaw}
                onChange={(e) => setDirectAddRaw(e.target.value)}
                className="mt-0.5 w-full rounded border border-[#243247] bg-[#0b0f17] px-2 py-1 font-mono text-slate-100"
              />
            </label>
            <label className="block">
              <span className="text-slate-400">直接乘算 (如 0.5, 0.3)</span>
              <input
                value={directMultRaw}
                onChange={(e) => setDirectMultRaw(e.target.value)}
                className="mt-0.5 w-full rounded border border-[#243247] bg-[#0b0f17] px-2 py-1 font-mono text-slate-100"
              />
            </label>
            <label className="block">
              <span className="text-slate-400">最终加算 (鼓舞/红蒂)</span>
              <input
                value={finalAddRaw}
                onChange={(e) => setFinalAddRaw(e.target.value)}
                className="mt-0.5 w-full rounded border border-[#243247] bg-[#0b0f17] px-2 py-1 font-mono text-slate-100"
              />
            </label>
            <label className="block">
              <span className="text-slate-400">最终乘算 (如 1.3, 1.2)</span>
              <input
                value={finalMultRaw}
                onChange={(e) => setFinalMultRaw(e.target.value)}
                className="mt-0.5 w-full rounded border border-[#243247] bg-[#0b0f17] px-2 py-1 font-mono text-slate-100"
              />
            </label>
            <label className="block">
              <span className="text-slate-400">攻速加成 (如 30, 50)</span>
              <input
                value={aspdBonusRaw}
                onChange={(e) => setAspdBonusRaw(e.target.value)}
                className="mt-0.5 w-full rounded border border-[#243247] bg-[#0b0f17] px-2 py-1 font-mono text-slate-100"
              />
            </label>
            <label className="block">
              <span className="text-slate-400">独立增伤/脆弱 (如 1.35)</span>
              <input
                value={indepMultRaw}
                onChange={(e) => setIndepMultRaw(e.target.value)}
                className="mt-0.5 w-full rounded border border-[#243247] bg-[#0b0f17] px-2 py-1 font-mono text-slate-100"
              />
            </label>
            <label className="block">
              <span className="text-slate-400">固定减防</span>
              <input
                value={defShredFlatRaw}
                onChange={(e) => setDefShredFlatRaw(e.target.value)}
                className="mt-0.5 w-full rounded border border-[#243247] bg-[#0b0f17] px-2 py-1 font-mono text-slate-100"
              />
            </label>
            <label className="block">
              <span className="text-slate-400">百分比减防 (0~1)</span>
              <input
                value={defShredPctRaw}
                onChange={(e) => setDefShredPctRaw(e.target.value)}
                className="mt-0.5 w-full rounded border border-[#243247] bg-[#0b0f17] px-2 py-1 font-mono text-slate-100"
              />
            </label>
            <label className="block">
              <span className="text-slate-400">固定无视防御</span>
              <input
                value={defIgnoreFlatRaw}
                onChange={(e) => setDefIgnoreFlatRaw(e.target.value)}
                className="mt-0.5 w-full rounded border border-[#243247] bg-[#0b0f17] px-2 py-1 font-mono text-slate-100"
              />
            </label>
            <label className="block">
              <span className="text-slate-400">百分比无视防御 (0~1)</span>
              <input
                value={defIgnorePctRaw}
                onChange={(e) => setDefIgnorePctRaw(e.target.value)}
                className="mt-0.5 w-full rounded border border-[#243247] bg-[#0b0f17] px-2 py-1 font-mono text-slate-100"
              />
            </label>
            <label className="block">
              <span className="text-slate-400">固定减法抗</span>
              <input
                value={resShredFlatRaw}
                onChange={(e) => setResShredFlatRaw(e.target.value)}
                className="mt-0.5 w-full rounded border border-[#243247] bg-[#0b0f17] px-2 py-1 font-mono text-slate-100"
              />
            </label>
            <label className="block">
              <span className="text-slate-400">百分比减法抗 (0~1)</span>
              <input
                value={resShredPctRaw}
                onChange={(e) => setResShredPctRaw(e.target.value)}
                className="mt-0.5 w-full rounded border border-[#243247] bg-[#0b0f17] px-2 py-1 font-mono text-slate-100"
              />
            </label>
            <label className="block">
              <span className="text-slate-400">固定无视法抗</span>
              <input
                value={resIgnoreFlatRaw}
                onChange={(e) => setResIgnoreFlatRaw(e.target.value)}
                className="mt-0.5 w-full rounded border border-[#243247] bg-[#0b0f17] px-2 py-1 font-mono text-slate-100"
              />
            </label>
            <label className="block">
              <span className="text-slate-400">百分比无视法抗 (0~1)</span>
              <input
                value={resIgnorePctRaw}
                onChange={(e) => setResIgnorePctRaw(e.target.value)}
                className="mt-0.5 w-full rounded border border-[#243247] bg-[#0b0f17] px-2 py-1 font-mono text-slate-100"
              />
            </label>
          </div>
        )}
      </div>

      {/* 4-Stage Panel ATK Breakdown */}
      <div className="rounded-xl border border-[#243247] bg-[#161f2e]/85 p-3">
        <div className="text-xs font-semibold text-slate-100">四段面板攻击力拆解</div>
        <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono text-[11px]">
          <div className="rounded bg-[#0b0f17]/80 px-2 py-1.5">
            <div className="text-[10px] text-slate-500">1. 基础 + 直接加算</div>
            <div className="text-slate-200">{Math.round(result.atkStages.afterDirectAdd)}</div>
          </div>
          <div className="rounded bg-[#0b0f17]/80 px-2 py-1.5">
            <div className="text-[10px] text-slate-500">
              2. ×(1+直乘 {result.atkStages.directMultFactor.toFixed(2)})
            </div>
            <div className="text-sky-300">{Math.round(result.atkStages.afterDirectMult)}</div>
          </div>
          <div className="rounded bg-[#0b0f17]/80 px-2 py-1.5">
            <div className="text-[10px] text-slate-500">3. + 最终加算</div>
            <div className="text-slate-200">{Math.round(result.atkStages.afterFinalAdd)}</div>
          </div>
          <div className="rounded bg-[#0b0f17]/80 px-2 py-1.5">
            <div className="text-[10px] text-slate-500">
              4. × 终乘 {result.atkStages.finalMultProduct.toFixed(2)} = 面板
            </div>
            <div className="font-bold text-[#f59e0b]">
              {Math.round(result.atkStages.finalPanelAtk)}
            </div>
          </div>
        </div>

        {/* Strict 4-Step DEF/RES Breakdown */}
        <div className="mt-2.5 border-t border-[#243247] pt-2.5">
          <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-200">
            <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
            {damageType === 'ARTS'
              ? '法穿四步顺序 (固定减 → %减 → 固定无视 → %无视)'
              : '破甲四步顺序 (固定减 → %减 → 固定无视 → %无视)'}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1 font-mono text-[10px] text-slate-300">
            {damageType === 'ARTS' ? (
              <>
                <span className="rounded bg-[#0b0f17] px-1.5 py-0.5">
                  原始 {result.resistanceResolution.enemyRes}
                </span>
                <span>→</span>
                <span className="rounded bg-[#0b0f17] px-1.5 py-0.5">
                  {result.resistanceResolution.afterFlatShred.toFixed(1)}
                </span>
                <span>→</span>
                <span className="rounded bg-[#0b0f17] px-1.5 py-0.5">
                  {result.resistanceResolution.afterPctShred.toFixed(1)}
                </span>
                <span>→</span>
                <span className="rounded bg-[#0b0f17] px-1.5 py-0.5">
                  {result.resistanceResolution.afterFlatIgnore.toFixed(1)}
                </span>
                <span>→</span>
                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-bold text-amber-200">
                  有效 {result.resistanceResolution.effectiveRes.toFixed(1)}
                </span>
              </>
            ) : (
              <>
                <span className="rounded bg-[#0b0f17] px-1.5 py-0.5">
                  原始 {result.defenseResolution.enemyDef}
                </span>
                <span>→</span>
                <span className="rounded bg-[#0b0f17] px-1.5 py-0.5">
                  {Math.round(result.defenseResolution.afterFlatShred)}
                </span>
                <span>→</span>
                <span className="rounded bg-[#0b0f17] px-1.5 py-0.5">
                  {Math.round(result.defenseResolution.afterPctShred)}
                </span>
                <span>→</span>
                <span className="rounded bg-[#0b0f17] px-1.5 py-0.5">
                  {Math.round(result.defenseResolution.afterFlatIgnore)}
                </span>
                <span>→</span>
                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-bold text-amber-200">
                  有效 {Math.round(result.defenseResolution.effectiveDef)}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Contribution Sources */}
        {result.contributions.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1 border-t border-[#243247] pt-2">
            {result.contributions.map((c, idx) => (
              <span
                key={`${c.source}-${c.slot}-${idx}`}
                className="rounded bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-300"
              >
                {c.source} · {c.slot}: {Number(c.value.toFixed(3))}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Enemy DEF/RES Curve Comparison Bar Chart */}
      <div className="rounded-xl border border-[#243247] bg-[#161f2e]/85 p-3">
        <div className="text-xs font-semibold text-slate-100">
          {damageType === 'ARTS' ? '敌方法抗 (RES) DPS 对比曲线' : '敌方防御 (DEF) DPS 对比曲线'}
        </div>
        <div className="mt-2 space-y-1.5">
          {curveData.map((pt) => {
            const safeDps = safeFinite(pt.dps);
            const safeHit = safeFinite(pt.damagePerHit);
            const widthPct = Math.max(2, Math.min(100, (safeDps / maxCurveDps) * 100));
            return (
              <div key={pt.value} className="space-y-0.5">
                <div className="flex items-center justify-between font-mono text-[10px]">
                  <span className="text-slate-400">
                    {damageType === 'ARTS' ? `RES ${pt.value}` : `DEF ${pt.value}`}
                  </span>
                  <span className={pt.isScratchFloor ? 'text-red-300' : 'text-slate-200'}>
                    {Math.round(safeDps).toLocaleString()} DPS · 单发{' '}
                    {Math.round(safeHit).toLocaleString()}
                    {pt.isScratchFloor ? ' (抛光)' : ''}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#0b0f17]">
                  <div
                    style={{ width: `${widthPct}%` }}
                    className={`h-full rounded-full transition-all ${
                      pt.isScratchFloor ? 'bg-red-500/80' : 'bg-[#38bdf8]'
                    }`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

