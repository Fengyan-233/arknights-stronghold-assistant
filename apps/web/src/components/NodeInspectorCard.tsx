import type {
  BanSimulationResult,
  DirectionSlot,
  GarrisonDef,
  StrongholdBundle,
  UnitDef,
  UnitTier,
} from '@weishu/shared-types';
import {
  Anchor,
  Ban,
  Calculator,
  Compass,
  Crosshair,
  GitBranch,
  Layers,
  Pin,
  Shield,
  Sparkles,
  Swords,
  X,
} from 'lucide-react';
import type { SelectedEntity } from '../panels/contracts';
import {
  selectBondById,
  selectEquipById,
  selectResolvedEntity,
  selectTransferEquipsByBond,
} from '../store/selectors';
import { BondFormulaBox } from './BondFormulaBox';
import { BondIcon } from './EntityIcons';

export interface NodeInspectorCardProps {
  bundle: StrongholdBundle;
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
}

const TIER_BADGE_STYLES: Record<UnitTier, string> = {
  1: 'border-slate-500/40 bg-slate-700/40 text-slate-200',
  2: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  3: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  4: 'border-violet-500/40 bg-violet-500/15 text-violet-300',
  5: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  6: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
};

const DIRECTION_LABELS: Record<DirectionSlot, string> = {
  self: '自身',
  front_1: '身前一格',
  back_1: '身后一格',
  around_8: '周围8格',
  global_same_bond: '全图同盟约',
  ally_all: '全体友方',
};

const GARRISON_KIND_LABELS: Record<GarrisonDef['kind'], string> = {
  bond_by_id: '本家定向叠层',
  bond_self: '自身激活叠层(吃转职)',
  bond_allinrange: '范围激活叠层(吃转职)',
  cap_mult: '上限乘算',
  cap_add: '上限加算',
  extra_stack_pierce: '穿上限额外+层',
  grant_garrison: '赋予独立特质',
  other: '特殊特质',
};

const DAMAGE_TYPE_LABELS: Record<UnitDef['baseStats']['damageType'], string> = {
  PHYS: '物理',
  ARTS: '法术',
  TRUE: '真实',
  ELEMENTAL: '元素',
};

function GarrisonBlock({
  title,
  accentClass,
  garrisons,
}: {
  title: string;
  accentClass: string;
  garrisons: GarrisonDef[];
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className={`text-[11px] font-semibold ${accentClass}`}>{title}</span>
        <span className="text-[10px] text-slate-500">{garrisons.length} 条</span>
      </div>
      {garrisons.length === 0 ? (
        <div className="rounded-lg border border-[#243247]/70 bg-[#0b0f17]/60 px-2.5 py-2 text-[11px] text-slate-500">
          无卫戍特质数据
        </div>
      ) : (
        garrisons.map((g) => (
          <div
            key={g.garrisonId}
            className="rounded-lg border border-[#243247] bg-[#0b0f17]/80 p-2.5 text-xs"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                {g.garrisonId}
              </span>
              <span className="rounded bg-[#38bdf8]/15 px-1.5 py-0.5 text-[10px] font-medium text-[#38bdf8]">
                {GARRISON_KIND_LABELS[g.kind]}
              </span>
              {g.eventTypeDesc && (
                <span className="rounded bg-slate-800/70 px-1.5 py-0.5 text-[10px] text-slate-400">
                  {g.eventTypeDesc}
                </span>
              )}
              {g.directionMasks.map((dir) => (
                <span
                  key={dir}
                  className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300"
                >
                  {DIRECTION_LABELS[dir]}
                </span>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-slate-200">{g.descRendered}</p>
            {(g.baseDelta !== undefined ||
              g.baseCap !== undefined ||
              g.maxFactor !== undefined ||
              g.maxAdd !== undefined ||
              g.extraCnt !== undefined) && (
              <div className="mt-1.5 flex flex-wrap gap-1.5 font-mono text-[10px] text-slate-400">
                {g.baseDelta !== undefined && (
                  <span className="rounded bg-slate-900 px-1.5 py-0.5">Δ={g.baseDelta}</span>
                )}
                {g.baseCap !== undefined && (
                  <span className="rounded bg-slate-900 px-1.5 py-0.5">Cap={g.baseCap}</span>
                )}
                {g.maxFactor !== undefined && (
                  <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-amber-300">
                    上限+{Math.round(g.maxFactor * 100)}%
                  </span>
                )}
                {g.maxAdd !== undefined && (
                  <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-amber-300">
                    上限+{g.maxAdd}
                  </span>
                )}
                {g.extraCnt !== undefined && (
                  <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-rose-300">
                    穿上限+{g.extraCnt}
                  </span>
                )}
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}

export function NodeInspectorCard({
  bundle,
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
}: NodeInspectorCardProps) {
  const resolved = selectResolvedEntity(bundle, selectedEntity);
  const transferEquipsByBond = selectTransferEquipsByBond(bundle);

  if (!resolved) {
    const sampleUnits = bundle.units
      .filter((u) => ['佩佩', '凛御银灰', '华法琳', '阿米娅', '魔王'].includes(u.name))
      .slice(0, 5);

    return (
      <div className="rounded-xl border border-dashed border-[#243247] bg-[#161f2e]/50 p-3.5">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
          <Compass className="h-4 w-4 text-[#38bdf8]" />
          <span>点击画布任意盟约 / 干员 / 装备节点查看战术档案</span>
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
          支持查看第一盟约检索锚点、白/金卫戍特质、可转职装备，并一键导入叠层/DPS计算器或切入思维导图。
        </p>
        {sampleUnits.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {sampleUnits.map((u) => (
              <button
                key={u.chessId}
                type="button"
                onClick={() => onSelectEntity({ kind: 'unit', id: u.chessId })}
                className="rounded-md border border-[#243247] bg-[#0b0f17] px-2 py-1 text-[11px] text-slate-300 transition hover:border-[#38bdf8]/60 hover:text-[#38bdf8]"
              >
                查看 {u.name}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  // ---- UNIT INSPECTOR ----
  if (resolved.kind === 'unit') {
    const { unit } = resolved;
    const status = banResult.unitStatuses[unit.chessId];
    const alive = status ? status.alive : true;
    const firstBondId = unit.bondIds[0];
    const firstCoreOrBondId = unit.coreBondIds[0] ?? firstBondId;
    const transferEquips = unit.bondIds.flatMap((bid) => transferEquipsByBond[bid] ?? []);

    return (
      <div className="rounded-xl border border-[#243247] bg-[#161f2e]/90 p-3.5 shadow-lg">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${TIER_BADGE_STYLES[unit.tier]}`}
              >
                {unit.tier}阶
              </span>
              <h3 className="truncate text-sm font-bold text-slate-100">{unit.name}</h3>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                  alive
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-red-500/20 text-red-300'
                }`}
              >
                {alive ? '本局存活' : '已被Ban'}
              </span>
              {status?.isMultiCore && (
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                  多核心存活
                </span>
              )}
              {status?.isStackerCore && (
                <span className="rounded bg-[#38bdf8]/15 px-1.5 py-0.5 text-[10px] text-[#38bdf8]">
                  叠层核心
                </span>
              )}
              {status?.isImmuneProtected && (
                <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] text-violet-300">
                  免疫Ban
                </span>
              )}
            </div>
            <p className="mt-1 font-mono text-[10px] text-slate-400">
              {unit.charId} · 购 {unit.buyCost}金 / 售 {unit.sellPrice}金
              {status?.reason ? ` · ${status.reason}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onSelectEntity(null)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label="取消选中"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Ordered bondIds with First Bond Anchor Badge */}
        <div className="mt-3 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>有序盟约（首项为定向检索第一盟约锚点）</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {unit.bondIds.map((bid, idx) => {
              const b = selectBondById(bundle, bid);
              const isBanned = banResult.effectiveBannedBondIds.includes(bid);
              const isFirst = idx === 0;
              return (
                <button
                  key={bid}
                  type="button"
                  onClick={() => onSelectEntity({ kind: 'bond', id: bid })}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] transition ${
                    isBanned
                      ? 'border-red-500/40 bg-red-500/10 text-red-300 line-through'
                      : isFirst
                        ? 'border-[#f59e0b]/60 bg-[#f59e0b]/15 font-semibold text-amber-200 hover:bg-[#f59e0b]/25'
                        : 'border-[#243247] bg-[#0b0f17] text-slate-200 hover:border-[#38bdf8]/50'
                  }`}
                >
                  {isFirst && <Anchor className="h-3 w-3 text-[#f59e0b]" />}
                  <span>{b?.name ?? bid}</span>
                  {isFirst && (
                    <span className="rounded bg-[#f59e0b]/25 px-1 py-0 text-[9px] text-amber-200">
                      第一盟约
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Base Stats */}
        <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-lg border border-[#243247] bg-[#0b0f17]/70 p-2 text-center text-[11px]">
          <div>
            <div className="text-[10px] text-slate-500">攻击 / 类型</div>
            <div className="font-mono font-semibold text-slate-200">
              {unit.baseStats.atk} · {DAMAGE_TYPE_LABELS[unit.baseStats.damageType]}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500">基础攻速间隔</div>
            <div className="font-mono font-semibold text-[#38bdf8]">
              {unit.baseStats.baseAttackTime.toFixed(2)}s
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500">生命 / 防 / 法抗</div>
            <div className="font-mono text-slate-300">
              {unit.baseStats.maxHp}/{unit.baseStats.def}/{unit.baseStats.magicResistance}
            </div>
          </div>
        </div>

        {/* Transfer equips linked to unit's bonds */}
        {transferEquips.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-slate-400">同系转职装备:</span>
            {transferEquips.slice(0, 3).map((eq) => (
              <button
                key={eq.trapId}
                type="button"
                onClick={() => onSelectEntity({ kind: 'equip', id: eq.trapId })}
                className="rounded border border-violet-500/30 bg-violet-500/10 px-1.5 py-0.5 text-[10px] text-violet-200 hover:border-violet-400"
              >
                {eq.name}
              </button>
            ))}
          </div>
        )}

        {/* Quick Actions */}
        <div className="mt-3 grid grid-cols-2 gap-1.5">
          {firstCoreOrBondId && (
            <button
              type="button"
              onClick={() => onOpenMindmapFor(firstCoreOrBondId)}
              className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg border border-[#38bdf8]/40 bg-[#38bdf8]/10 px-2.5 py-1.5 text-[11px] font-medium text-[#38bdf8] transition hover:bg-[#38bdf8]/20"
            >
              <GitBranch className="h-3.5 w-3.5" />
              切入思维导图
            </button>
          )}
          <button
            type="button"
            onClick={() => onImportStackingPreset([unit.charId])}
            className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-300 transition hover:bg-amber-500/20"
          >
            <Layers className="h-3.5 w-3.5" />
            导入叠层计算
          </button>
          <button
            type="button"
            onClick={() => onImportDpsPreset(unit.charId)}
            className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-medium text-rose-300 transition hover:bg-rose-500/20"
          >
            <Swords className="h-3.5 w-3.5" />
            导入DPS计算
          </button>
          <button
            type="button"
            onClick={() => onJumpRetrievalForUnit(unit.chessId)}
            className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-medium text-emerald-300 transition hover:bg-emerald-500/20"
          >
            <Crosshair className="h-3.5 w-3.5" />
            反查定向检索
          </button>
        </div>

        {/* Garrisons (Normal & Elite) */}
        <div className="mt-3 space-y-2.5">
          <GarrisonBlock
            title="初始卫戍特质（白）"
            accentClass="text-slate-300"
            garrisons={unit.garrisons.normal}
          />
          <GarrisonBlock
            title="精锐卫戍特质（金）"
            accentClass="text-amber-300"
            garrisons={unit.garrisons.elite}
          />
        </div>
      </div>
    );
  }

  // ---- BOND INSPECTOR ----
  if (resolved.kind === 'bond') {
    const { bond } = resolved;
    const summary = banResult.bondSummaries[bond.bondId];
    const isBanned = summary?.isBanned ?? false;
    const isModeInactive = summary?.isModeInactive ?? false;
    const isWant = lockedWantBondIds.includes(bond.bondId);
    const transferEquips = transferEquipsByBond[bond.bondId] ?? [];
    const primaryTransferEquip = bond.transferEquipId
      ? selectEquipById(bundle, bond.transferEquipId)
      : transferEquips[0];

    const categoryLabel =
      bond.category === 'core'
        ? '核心大盟约'
        : bond.category === 'sub_combat'
          ? '战斗小盟约'
          : bond.category === 'sub_bench'
            ? '整备小盟约'
            : '特殊免疫盟约';

    const stackerIds = summary?.stackerUnits.map((u) => u.charId) ?? [];

    return (
      <div className="rounded-xl border border-[#243247] bg-[#161f2e]/90 p-3.5 shadow-lg">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <BondIcon bond={bond} size="sm" banned={isBanned} />
              <h3 className="text-sm font-bold text-slate-100">{bond.name}</h3>
              <span className="rounded bg-[#38bdf8]/15 px-1.5 py-0.5 text-[10px] text-[#38bdf8]">
                {categoryLabel}
              </span>
              {bond.immuneToBan && (
                <span className="inline-flex items-center gap-0.5 rounded bg-violet-500/20 px-1.5 py-0.5 text-[10px] text-violet-300">
                  <Shield className="h-2.5 w-2.5" />
                  免疫Ban
                </span>
              )}
              {isModeInactive && (
                <span className="rounded bg-slate-700 px-1.5 py-0.5 text-[10px] text-slate-300">
                  模式静态屏蔽
                </span>
              )}
              {!isModeInactive && isBanned && (
                <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] text-red-300">
                  已手选Ban
                </span>
              )}
              {isWant && (
                <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-300">
                  已锁定想玩
                </span>
              )}
            </div>
            <p className="mt-1 text-[11px] text-slate-400">
              激活档位：{bond.activeCounts.join(' / ')} 人 · 区域：
              {bond.activeType === 'ALL' ? '整备区可激活' : '仅上场战斗区'} · 存活{' '}
              <span className="font-mono text-slate-200">
                {summary?.aliveUnits.length ?? 0}/{summary?.totalUnits ?? 0}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => onSelectEntity(null)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label="取消选中"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <BondFormulaBox bond={bond} defaultStacks={100} banned={isBanned} className="mt-2.5" />

        {/* Transfer equip */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#243247]/80 bg-[#0b0f17]/50 px-2.5 py-2 text-[11px]">
          <span className="text-slate-400">转职装备（配变形同构体）</span>
          {primaryTransferEquip ? (
            <button
              type="button"
              onClick={() => onSelectEntity({ kind: 'equip', id: primaryTransferEquip.trapId })}
              className="rounded bg-violet-500/15 px-2 py-0.5 font-medium text-violet-200 hover:bg-violet-500/25"
            >
              {primaryTransferEquip.name}
            </button>
          ) : (
            <span className="text-slate-500">不可转职盟约</span>
          )}
        </div>

        {/* Actions */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => onOpenMindmapFor(bond.bondId)}
            className="inline-flex min-h-[34px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#38bdf8]/40 bg-[#38bdf8]/10 px-2.5 py-1.5 text-[11px] font-medium text-[#38bdf8] transition hover:bg-[#38bdf8]/20"
          >
            <GitBranch className="h-3.5 w-3.5" />
            查看玩法攻略
          </button>
          {!bond.immuneToBan && !isModeInactive && (
            <>
              <button
                type="button"
                onClick={() => onToggleBanBond(bond.bondId)}
                className={`inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                  isBanned
                    ? 'border-red-500/60 bg-red-500/20 text-red-200'
                    : 'border-[#243247] bg-[#0b0f17] text-slate-300 hover:border-red-500/50 hover:text-red-300'
                }`}
              >
                <Ban className="h-3.5 w-3.5" />
                {isBanned ? '解除Ban' : 'Ban盟约'}
              </button>
              <button
                type="button"
                onClick={() => onToggleWantBond(bond.bondId)}
                className={`inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                  isWant
                    ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-200'
                    : 'border-[#243247] bg-[#0b0f17] text-slate-300 hover:border-emerald-500/50 hover:text-emerald-300'
                }`}
              >
                <Pin className="h-3.5 w-3.5" />
                {isWant ? '已锁想玩' : '锁定想玩'}
              </button>
            </>
          )}
          {stackerIds.length > 0 && (
            <button
              type="button"
              onClick={() => onImportStackingPreset(stackerIds)}
              className="inline-flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-300 transition hover:bg-amber-500/20"
            >
              <Calculator className="h-3.5 w-3.5" />
              导入本盟约 {stackerIds.length} 名叠层核心
            </button>
          )}
        </div>

        {/* Alive units list */}
        {summary && summary.aliveUnits.length > 0 && (
          <div className="mt-3 space-y-1.5">
            <div className="text-[11px] text-slate-400">
              本局存活成员（带锚点为第一盟约检索源）
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[...summary.aliveUnits]
                .sort((a, b) => a.tier - b.tier)
                .map((u) => {
                  const isAnchor = u.bondIds[0] === bond.bondId;
                  return (
                    <button
                      key={u.chessId}
                      type="button"
                      onClick={() => onSelectEntity({ kind: 'unit', id: u.chessId })}
                      className="inline-flex items-center gap-1 rounded-md border border-[#243247] bg-[#0b0f17] px-2 py-1 text-[11px] text-slate-200 transition hover:border-[#38bdf8]/50"
                    >
                      <span className="font-mono text-[10px] text-slate-400">{u.tier}阶</span>
                      <span>{u.name}</span>
                      {isAnchor && <Anchor className="h-3 w-3 text-[#f59e0b]" />}
                    </button>
                  );
                })}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ---- EQUIP INSPECTOR ----
  if (resolved.kind === 'equip') {
    const { equip } = resolved;
    const giveBond = equip.giveBondId ? selectBondById(bundle, equip.giveBondId) : undefined;
    const fuseResult = equip.fuseResult ? selectEquipById(bundle, equip.fuseResult) : undefined;

    return (
      <div className="rounded-xl border border-[#243247] bg-[#161f2e]/90 p-3.5 shadow-lg">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded border border-violet-500/40 bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-bold text-violet-300">
                {equip.tier}阶装备
              </span>
              <h3 className="text-sm font-bold text-slate-100">{equip.name}</h3>
              {equip.canGiveBond && (
                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                  转职媒介（同构体）
                </span>
              )}
            </div>
            <p className="mt-1 font-mono text-[10px] text-slate-400">
              {equip.trapId} · 售价 {equip.price}金
              {equip.noMerge ? ' · 不可合并' : ''}
              {equip.isNonShop ? ' · 非商店专属' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onSelectEntity(null)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label="取消选中"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <p className="mt-2.5 rounded-lg border border-[#243247] bg-[#0b0f17]/75 p-2.5 text-[11px] leading-relaxed text-slate-200">
          {equip.descRendered}
        </p>

        {giveBond && (
          <div className="mt-2.5 flex items-center justify-between rounded-lg border border-violet-500/30 bg-violet-500/10 px-2.5 py-2 text-[11px]">
            <span className="text-violet-200">配合变形同构体可新增盟约</span>
            <button
              type="button"
              onClick={() => onSelectEntity({ kind: 'bond', id: giveBond.bondId })}
              className="rounded bg-violet-500/25 px-2 py-0.5 font-semibold text-violet-100 hover:bg-violet-500/40"
            >
              {giveBond.name}
            </button>
          </div>
        )}

        {equip.canFuse && fuseResult && (
          <div className="mt-2 flex items-center justify-between rounded-lg border border-[#243247] bg-[#0b0f17]/60 px-2.5 py-2 text-[11px]">
            <span className="text-slate-400">进阶合成产物</span>
            <button
              type="button"
              onClick={() => onSelectEntity({ kind: 'equip', id: fuseResult.trapId })}
              className="text-[#38bdf8] hover:underline"
            >
              {fuseResult.name}
            </button>
          </div>
        )}
      </div>
    );
  }

  // ---- ARCHETYPE INSPECTOR ----
  const { archetype } = resolved;
  const firstCarry = archetype.terminalCarries.mainCarries[0];
  const stackerCharIds = archetype.stackingEngine.coreUnits.map((u) => u.charId);

  return (
    <div className="rounded-xl border border-[#243247] bg-[#161f2e]/90 p-3.5 shadow-lg">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-[#f59e0b]" />
            <h3 className="text-sm font-bold text-slate-100">{archetype.title}</h3>
            <span className="rounded bg-[#38bdf8]/15 px-1.5 py-0.5 text-[10px] text-[#38bdf8]">
              {archetype.verificationStatus}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-slate-400">
            版本：{archetype.meta.patchVersion} · 来源：{archetype.origin}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onSelectEntity(null)}
          className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          aria-label="取消选中"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => onOpenMindmapFor(archetype.archetypeId)}
          className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg border border-[#38bdf8]/40 bg-[#38bdf8]/10 px-2.5 py-1.5 text-[11px] font-medium text-[#38bdf8]"
        >
          <GitBranch className="h-3.5 w-3.5" />
          切入思维导图
        </button>
        {stackerCharIds.length > 0 && (
          <button
            type="button"
            onClick={() => onImportStackingPreset(stackerCharIds)}
            className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-300"
          >
            <Layers className="h-3.5 w-3.5" />
            导入叠层计算
          </button>
        )}
        {firstCarry && (
          <button
            type="button"
            onClick={() => onImportDpsPreset(firstCarry)}
            className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-medium text-rose-300"
          >
            <Swords className="h-3.5 w-3.5" />
            导入DPS计算
          </button>
        )}
      </div>
    </div>
  );
}
