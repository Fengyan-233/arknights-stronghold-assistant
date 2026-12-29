import { treeToGraphData, type GraphData, type TreeData } from '@antv/g6';
import type {
  ArchetypeCard,
  BanSimulationResult,
  BondDef,
  ForwardRadarResult,
  RecommendResult,
  SearchToolType,
  StrongholdBundle,
  UnitDef,
  UnitTier,
} from '@weishu/shared-types';
import type { SelectedEntity } from '../panels/contracts';
import { FONT_FAMILY, MINDMAP_BRANCH_COLORS, type MindmapBranchKey } from './theme';

export type MindmapNodeAction =
  | { type: 'select_entity'; entity: SelectedEntity }
  | { type: 'import_stacking'; unitIds: string[] }
  | { type: 'import_dps'; charId: string; chessId?: string }
  | { type: 'pivot_mindmap'; focusId: string }
  | { type: 'none' };

export interface MindmapNodeMeta {
  branchKey: MindmapBranchKey | 'root';
  level: 0 | 1 | 2;
  title: string;
  subtitle?: string;
  boxWidth: number;
  boxHeight: number;
  action: MindmapNodeAction;
  clickable: boolean;
  banned?: boolean;
}

export interface MindmapBuilderInput {
  bundle: StrongholdBundle;
  banResult: BanSimulationResult;
  forwardRadar: ForwardRadarResult;
  recommendResult?: RecommendResult;
  mindmapFocusId: string | null;
  selectedEntity?: SelectedEntity | null;
  lockedWantBondIds?: string[];
  shopLevelL: UnitTier;
}

export interface MindmapTargetInfo {
  kind: 'archetype' | 'bond';
  id: string;
  title: string;
  subtitle: string;
  isBanned: boolean;
}

export interface MindmapBuildResult {
  data: GraphData;
  target: MindmapTargetInfo;
  branchTitles: string[];
  nodeCount: number;
}

const TOOL_LABEL: Record<SearchToolType, string> = {
  comm_device: '通讯机',
  pager_module: '寻呼',
  hr_record: '人事记录',
  beacon: '信标',
  mimic: '拟态',
  operator_exclusive: '专属',
};

const AMPLIFIER_CHAR_IDS = new Set([
  'char_1045_svash2', // 凛御银灰
  'char_171_bldsk', // 华法琳
  'char_002_amiya', // 阿米娅
  'char_4179_monstr', // Mon3tr
  'char_4098_vvana', // 薇薇安娜
  'char_4058_pepe', // 佩佩
]);

function estimateBoxWidth(text: string, level: 0 | 1 | 2): number {
  let units = 0;
  for (const ch of text) {
    units += ch.charCodeAt(0) > 127 ? 1.85 : 1.0;
  }
  const fontFactor = level === 0 ? 8.8 : level === 1 ? 8.4 : 8.2;
  const padding = level === 0 ? 38 : level === 1 ? 30 : 32;
  const minW = level === 0 ? 196 : level === 1 ? 152 : 244;
  const maxW = level === 0 ? 310 : level === 1 ? 210 : 340;
  return Math.max(minW, Math.min(maxW, Math.round(units * fontFactor + padding)));
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 1)}…`;
}

function makeTreeNode(params: {
  id: string;
  branchKey: MindmapBranchKey | 'root';
  level: 0 | 1 | 2;
  title: string;
  subtitle?: string;
  action?: MindmapNodeAction;
  banned?: boolean;
  children?: TreeData[];
}): TreeData {
  const { id, branchKey, level, title, subtitle, action = { type: 'none' }, banned = false, children } = params;
  const displayLabel = subtitle ? `${title}\n${subtitle}` : title;
  const longestLine = subtitle
    ? title.length >= subtitle.length
      ? title
      : subtitle
    : title;
  const boxWidth = estimateBoxWidth(longestLine, level);
  const boxHeight = level === 0 ? (subtitle ? 60 : 46) : level === 1 ? 38 : subtitle ? 48 : 34;
  const palette = MINDMAP_BRANCH_COLORS[branchKey];
  const clickable = action.type !== 'none';

  const meta: MindmapNodeMeta = {
    branchKey,
    level,
    title,
    subtitle,
    boxWidth,
    boxHeight,
    action,
    clickable,
    banned,
  };

  return {
    id,
    type: 'rect',
    data: meta as unknown as Record<string, unknown>,
    states: [banned ? 'banned' : 'alive'],
    style: {
      size: [boxWidth, boxHeight],
      radius: level === 0 ? 10 : level === 1 ? 8 : 6,
      fill: level <= 1 ? palette.fill : palette.leafFill,
      stroke: banned ? '#ef4444' : palette.stroke,
      lineWidth: level === 0 ? 2.6 : level === 1 ? 2.0 : clickable ? 1.5 : 1.1,
      lineDash: banned ? [4, 3] : undefined,
      cursor: clickable ? 'pointer' : 'default',
      label: true,
      labelText: displayLabel,
      labelFill: palette.text,
      labelFontSize: level === 0 ? 14 : level === 1 ? 13 : 12,
      labelFontWeight: level <= 1 ? 700 : 500,
      labelFontFamily: FONT_FAMILY,
      labelPlacement: 'center',
      labelTextAlign: 'center',
      labelTextBaseline: 'middle',
      labelMaxWidth: boxWidth - 20,
      labelWordWrap: true,
    },
    children,
  };
}

/**
 * Resolves which ArchetypeCard or Core Bond the Mindmap should display.
 * Gracefully falls back to a dynamic Core Bond mindmap when `bundle.archetypes` is empty.
 */
export function resolveMindmapTarget(
  input: MindmapBuilderInput,
): { archetype?: ArchetypeCard; bond?: BondDef } {
  const { bundle, banResult, recommendResult, mindmapFocusId, selectedEntity, lockedWantBondIds } =
    input;

  // 1. Explicit mindmapFocusId
  if (mindmapFocusId) {
    const matchedArchetype = bundle.archetypes.find((a) => a.archetypeId === mindmapFocusId);
    if (matchedArchetype) return { archetype: matchedArchetype };

    const matchedBond = bundle.bonds.find((b) => b.bondId === mindmapFocusId);
    if (matchedBond) return { bond: matchedBond };
  }

  // 2. Active selectedEntity (archetype / bond / unit's primary core bond)
  if (selectedEntity) {
    if (selectedEntity.kind === 'archetype') {
      const a = bundle.archetypes.find((x) => x.archetypeId === selectedEntity.id);
      if (a) return { archetype: a };
    }
    if (selectedEntity.kind === 'bond') {
      const b = bundle.bonds.find((x) => x.bondId === selectedEntity.id);
      if (b) return { bond: b };
    }
    if (selectedEntity.kind === 'unit') {
      const u = bundle.units.find(
        (x) => x.chessId === selectedEntity.id || x.charId === selectedEntity.id,
      );
      const primaryBondId = u?.coreBondIds[0] ?? u?.bondIds[0];
      if (primaryBondId) {
        const b = bundle.bonds.find((x) => x.bondId === primaryBondId);
        if (b) return { bond: b };
      }
    }
  }

  // 3. Top playable archetype if available
  const topPlayable = recommendResult?.playable[0]?.card;
  if (topPlayable) return { archetype: topPlayable };
  if (bundle.archetypes[0]) return { archetype: bundle.archetypes[0] };

  // 4. Locked "want to play" bond
  if (lockedWantBondIds && lockedWantBondIds.length > 0) {
    const wantBond = bundle.bonds.find((b) => b.bondId === lockedWantBondIds[0]);
    if (wantBond) return { bond: wantBond };
  }

  // 5. First alive Core Bond (preferring 谢拉格 or 萨尔贡 as rich default showcase)
  const aliveCoreBonds = bundle.bonds.filter(
    (b) => b.category === 'core' && !banResult.effectiveBannedBondIds.includes(b.bondId),
  );
  const preferred =
    aliveCoreBonds.find((b) => b.bondId === 'kjeragShip') ??
    aliveCoreBonds.find((b) => b.bondId === 'sargonShip') ??
    aliveCoreBonds[0] ??
    bundle.bonds.find((b) => b.category === 'core') ??
    bundle.bonds[0];

  return { bond: preferred };
}

function buildArchetypeMindmapTree(
  card: ArchetypeCard,
  input: MindmapBuilderInput,
): { tree: TreeData; target: MindmapTargetInfo } {
  const { bundle, banResult } = input;
  const unitByChar = new Map(bundle.units.map((u) => [u.charId, u]));
  const bondById = new Map(bundle.bonds.map((b) => [b.bondId, b]));
  const stratById = new Map(bundle.strategies.map((s) => [s.bandId, s]));
  const equipById = new Map(bundle.equips.map((e) => [e.trapId, e]));

  const isUnitAlive = (charId: string) => {
    const u = unitByChar.get(charId);
    if (!u) return true;
    return banResult.unitStatuses[u.chessId]?.alive !== false;
  };

  const missingBonds = card.banConstraints.mustAliveBonds.filter((bid) =>
    banResult.effectiveBannedBondIds.includes(bid),
  );
  const isBlocked = missingBonds.length > 0;

  // Branch 1: 开局与节奏
  const startupChildren: TreeData[] = [];
  if (card.startupAndEconomy.recommendedStrategies.length > 0) {
    const names = card.startupAndEconomy.recommendedStrategies
      .slice(0, 3)
      .map((id) => stratById.get(id)?.name ?? id)
      .join(' / ');
    startupChildren.push(
      makeTreeNode({
        id: 'mm:startup:strat',
        branchKey: 'startup',
        level: 2,
        title: `推荐策略: ${truncateText(names, 18)}`,
      }),
    );
  }
  if (card.startupAndEconomy.levelingRhythm) {
    startupChildren.push(
      makeTreeNode({
        id: 'mm:startup:rhythm',
        branchKey: 'startup',
        level: 2,
        title: truncateText(card.startupAndEconomy.levelingRhythm, 22),
      }),
    );
  }
  if (card.startupAndEconomy.earlyTransition) {
    startupChildren.push(
      makeTreeNode({
        id: 'mm:startup:early',
        branchKey: 'startup',
        level: 2,
        title: truncateText(card.startupAndEconomy.earlyTransition, 22),
      }),
    );
  }

  // Branch 2: 叠层引擎
  const stackCharIds = card.stackingEngine.coreUnits.map((c) => c.charId);
  const stackingChildren: TreeData[] = [
    makeTreeNode({
      id: 'mm:stacking:import',
      branchKey: 'stacking',
      level: 2,
      title: '⚡ 导入叠层计算器',
      subtitle: `${stackCharIds.length} 名核心干员`,
      action: { type: 'import_stacking', unitIds: stackCharIds },
    }),
  ];
  for (const cu of card.stackingEngine.coreUnits.slice(0, 5)) {
    const u = unitByChar.get(cu.charId);
    const rankTag = cu.preferRank === 'normal' ? '留白' : cu.preferRank === 'elite' ? '精锐' : '皆可';
    stackingChildren.push(
      makeTreeNode({
        id: `mm:stacking:u:${cu.charId}`,
        branchKey: 'stacking',
        level: 2,
        title: `${u?.name ?? cu.charId} [${rankTag}]`,
        subtitle: cu.note ? truncateText(cu.note, 18) : cu.role,
        banned: !isUnitAlive(cu.charId),
        action: u
          ? { type: 'select_entity', entity: { kind: 'unit', id: u.chessId } }
          : { type: 'none' },
      }),
    );
  }

  // Branch 3: 转职与检索链
  const retrievalChildren: TreeData[] = [];
  for (const tr of card.transferAndRetrieval.transfers.slice(0, 3)) {
    const carrier = unitByChar.get(tr.carrierCharId);
    const eq = equipById.get(tr.equipId);
    const b = bondById.get(tr.targetBondId);
    retrievalChildren.push(
      makeTreeNode({
        id: `mm:ret:tr:${tr.carrierCharId}:${tr.targetBondId}`,
        branchKey: 'retrieval',
        level: 2,
        title: `${carrier?.name ?? tr.carrierCharId} → ${b?.name ?? tr.targetBondId}`,
        subtitle: eq?.name ?? tr.equipId,
        action: eq
          ? { type: 'select_entity', entity: { kind: 'equip', id: eq.trapId } }
          : { type: 'none' },
      }),
    );
  }
  for (const [idx, ch] of card.transferAndRetrieval.retrievalChains.slice(0, 3).entries()) {
    const anchor = unitByChar.get(ch.anchorCharId);
    const targets = ch.targetCharIds
      .map((cid) => unitByChar.get(cid)?.name ?? cid)
      .slice(0, 2)
      .join('/');
    retrievalChildren.push(
      makeTreeNode({
        id: `mm:ret:chain:${idx}`,
        branchKey: 'retrieval',
        level: 2,
        title: `${anchor?.name ?? ch.anchorCharId} → ${targets}`,
        subtitle: `${TOOL_LABEL[ch.tool] ?? ch.tool} · L${ch.targetLevelL}`,
        action: anchor
          ? { type: 'select_entity', entity: { kind: 'unit', id: anchor.chessId } }
          : { type: 'none' },
      }),
    );
  }
  if (retrievalChildren.length === 0) {
    retrievalChildren.push(
      makeTreeNode({
        id: 'mm:ret:none',
        branchKey: 'retrieval',
        level: 2,
        title: '按第一盟约锚点检索',
      }),
    );
  }

  // Branch 4: 终端主C与替代
  const carryChildren: TreeData[] = [];
  for (const cid of card.terminalCarries.mainCarries.slice(0, 3)) {
    const u = unitByChar.get(cid);
    carryChildren.push(
      makeTreeNode({
        id: `mm:carry:main:${cid}`,
        branchKey: 'carries',
        level: 2,
        title: `⚡ 主C: ${u?.name ?? cid}`,
        subtitle: '点击导入 DPS 计算器',
        banned: !isUnitAlive(cid),
        action: { type: 'import_dps', charId: cid, chessId: u?.chessId },
      }),
    );
  }
  for (const cid of card.terminalCarries.subCarries.slice(0, 2)) {
    const u = unitByChar.get(cid);
    carryChildren.push(
      makeTreeNode({
        id: `mm:carry:sub:${cid}`,
        branchKey: 'carries',
        level: 2,
        title: `副C/替代: ${u?.name ?? cid}`,
        banned: !isUnitAlive(cid),
        action: u
          ? { type: 'select_entity', entity: { kind: 'unit', id: u.chessId } }
          : { type: 'none' },
      }),
    );
  }

  // Branch 5: 避坑与转阵分支
  const pitfallChildren: TreeData[] = [];
  for (const [idx, tip] of card.pitfallsAndCounters.pitfalls.slice(0, 3).entries()) {
    pitfallChildren.push(
      makeTreeNode({
        id: `mm:pit:tip:${idx}`,
        branchKey: 'pitfalls',
        level: 2,
        title: truncateText(tip, 22),
      }),
    );
  }
  for (const pid of card.banConstraints.pivotTargets.slice(0, 3)) {
    const pCard = bundle.archetypes.find((a) => a.archetypeId === pid);
    const pBond = bundle.bonds.find((b) => b.bondId === pid);
    pitfallChildren.push(
      makeTreeNode({
        id: `mm:pit:pivot:${pid}`,
        branchKey: 'pitfalls',
        level: 2,
        title: `↪ 转阵: ${truncateText(pCard?.title ?? pBond?.name ?? pid, 16)}`,
        subtitle: '点击切换思维导图',
        action: { type: 'pivot_mindmap', focusId: pid },
      }),
    );
  }

  const target: MindmapTargetInfo = {
    kind: 'archetype',
    id: card.archetypeId,
    title: card.title,
    subtitle: isBlocked
      ? `缺失核心 (${missingBonds.length})`
      : `${card.verificationStatus} · ${card.meta.patchVersion}`,
    isBanned: isBlocked,
  };

  const tree = makeTreeNode({
    id: `mm:root:${card.archetypeId}`,
    branchKey: 'root',
    level: 0,
    title: truncateText(card.title, 18),
    subtitle: target.subtitle,
    banned: isBlocked,
    children: [
      makeTreeNode({
        id: 'mm:branch:startup',
        branchKey: 'startup',
        level: 1,
        title: '开局与节奏',
        children: startupChildren,
      }),
      makeTreeNode({
        id: 'mm:branch:stacking',
        branchKey: 'stacking',
        level: 1,
        title: '叠层引擎',
        action: { type: 'import_stacking', unitIds: stackCharIds },
        children: stackingChildren,
      }),
      makeTreeNode({
        id: 'mm:branch:retrieval',
        branchKey: 'retrieval',
        level: 1,
        title: '转职与检索链',
        children: retrievalChildren,
      }),
      makeTreeNode({
        id: 'mm:branch:carries',
        branchKey: 'carries',
        level: 1,
        title: '终端主C与替代',
        children: carryChildren,
      }),
      makeTreeNode({
        id: 'mm:branch:pitfalls',
        branchKey: 'pitfalls',
        level: 1,
        title: '避坑与转阵分支',
        children: pitfallChildren,
      }),
    ],
  });

  return { tree, target };
}

/**
 * Dynamically synthesizes a rich 5-branch Core Bond strategy mindmap from live bundle + Ban + ForwardRadar
 * when `bundle.archetypes` is empty or a Bond is selected as `mindmapFocusId`.
 */
function buildDynamicBondMindmapTree(
  bond: BondDef,
  input: MindmapBuilderInput,
): { tree: TreeData; target: MindmapTargetInfo } {
  const { bundle, banResult, forwardRadar, shopLevelL } = input;
  const summary = banResult.bondSummaries[bond.bondId];
  const isBanned =
    banResult.effectiveBannedBondIds.includes(bond.bondId) || Boolean(summary?.isBanned);
  const aliveUnits = (summary?.aliveUnits ?? []).filter((u) => !u.isHidden);
  const totalUnits = summary?.totalUnits ?? 0;

  const activeDesc =
    bond.activeCounts.length > 0 ? `${bond.activeCounts.join('/')}人激活` : '常驻';
  const target: MindmapTargetInfo = {
    kind: 'bond',
    id: bond.bondId,
    title: `${bond.name} 核心体系`,
    subtitle: `${isBanned ? '已被Ban' : `存活 ${aliveUnits.length}/${totalUnits} 人`} · ${activeDesc}`,
    isBanned,
  };

  // --- Branch 1: 开局与节奏 ---
  const earlyUnits = aliveUnits
    .filter((u) => u.tier <= 3)
    .sort((a, b) => a.tier - b.tier);

  const startupChildren: TreeData[] = [
    makeTreeNode({
      id: `mm:startup:pace:${bond.bondId}`,
      branchKey: 'startup',
      level: 2,
      title: `激活门槛 ${activeDesc} (${bond.activeType === 'ALL' ? '整备区有效' : '上阵激活'})`,
      subtitle: `当前检索基准 L${shopLevelL} 本`,
      action: { type: 'select_entity', entity: { kind: 'bond', id: bond.bondId } },
    }),
  ];

  for (const u of earlyUnits.slice(0, 3)) {
    startupChildren.push(
      makeTreeNode({
        id: `mm:startup:u:${u.chessId}`,
        branchKey: 'startup',
        level: 2,
        title: `${u.tier}阶过渡: ${u.name}`,
        subtitle: `费用 ${u.buyCost} 金 · ${u.bondIds.length} 盟约`,
        action: { type: 'select_entity', entity: { kind: 'unit', id: u.chessId } },
      }),
    );
  }

  // Match any strategy referencing this bond name
  const relatedStrat = bundle.strategies.find((s) => s.effectsDesc.includes(bond.name));
  if (relatedStrat) {
    startupChildren.push(
      makeTreeNode({
        id: `mm:startup:strat:${relatedStrat.bandId}`,
        branchKey: 'startup',
        level: 2,
        title: `适配策略: ${relatedStrat.name}`,
        subtitle: truncateText(relatedStrat.effectsDesc.replace(/\s+/g, ' '), 24),
      }),
    );
  }

  // --- Branch 2: 叠层引擎 ---
  const bondStackers = (summary?.stackerUnits ?? []).filter((u) => !u.isHidden);
  const aliveAmplifiers = bundle.units.filter(
    (u) =>
      !u.isHidden &&
      AMPLIFIER_CHAR_IDS.has(u.charId) &&
      banResult.unitStatuses[u.chessId]?.alive &&
      !bondStackers.some((s) => s.chessId === u.chessId),
  );

  // Build stacking preset list: bond stackers + compatible alive amplifiers
  const presetUnits: UnitDef[] = [...bondStackers.slice(0, 3)];
  for (const amp of aliveAmplifiers) {
    const isDirectSynergy =
      amp.bondIds.includes(bond.bondId) ||
      amp.charId === 'char_4179_monstr' ||
      amp.charId === 'char_002_amiya' ||
      amp.charId === 'char_171_bldsk' ||
      (amp.charId === 'char_1045_svash2' &&
        (bond.bondId === 'kjeragShip' || bond.bondId === 'skillfulShip'));
    if (isDirectSynergy && presetUnits.length < 5) {
      presetUnits.push(amp);
    }
  }
  const stackingPresetCharIds = presetUnits.map((u) => u.charId);

  const stackingChildren: TreeData[] = [
    makeTreeNode({
      id: `mm:stacking:import:${bond.bondId}`,
      branchKey: 'stacking',
      level: 2,
      title: '⚡ 一键导入叠层计算器',
      subtitle:
        stackingPresetCharIds.length > 0
          ? `导入 ${stackingPresetCharIds.length} 名存活叠层核`
          : '打开叠层计算器',
      action: { type: 'import_stacking', unitIds: stackingPresetCharIds },
    }),
  ];

  for (const u of bondStackers.slice(0, 3)) {
    const g = u.garrisons.normal[0] ?? u.garrisons.elite[0];
    stackingChildren.push(
      makeTreeNode({
        id: `mm:stacking:core:${u.chessId}`,
        branchKey: 'stacking',
        level: 2,
        title: `本系叠层: ${u.name} (${u.tier}阶)`,
        subtitle: g?.kind === 'bond_self' ? '吃转职叠层' : g?.eventTypeDesc ?? '叠层核心',
        action: { type: 'select_entity', entity: { kind: 'unit', id: u.chessId } },
      }),
    );
  }

  for (const amp of aliveAmplifiers.slice(0, 2)) {
    const rankHint =
      amp.charId === 'char_171_bldsk' ? '建议留白防降次 (105>84)' : '通用上限/穿上限增幅';
    stackingChildren.push(
      makeTreeNode({
        id: `mm:stacking:amp:${amp.chessId}`,
        branchKey: 'stacking',
        level: 2,
        title: `外挂增幅: ${amp.name} (${amp.tier}阶)`,
        subtitle: rankHint,
        action: { type: 'select_entity', entity: { kind: 'unit', id: amp.chessId } },
      }),
    );
  }

  // --- Branch 3: 转职与检索链 ---
  const retrievalChildren: TreeData[] = [];
  const transferEquip = bond.transferEquipId
    ? bundle.equips.find((e) => e.trapId === bond.transferEquipId)
    : undefined;

  if (transferEquip) {
    retrievalChildren.push(
      makeTreeNode({
        id: `mm:ret:equip:${transferEquip.trapId}`,
        branchKey: 'retrieval',
        level: 2,
        title: `转职装备: ${transferEquip.name}`,
        subtitle: '搭配变形同构体 (不改第一盟约)',
        action: { type: 'select_entity', entity: { kind: 'equip', id: transferEquip.trapId } },
      }),
    );
  } else {
    retrievalChildren.push(
      makeTreeNode({
        id: `mm:ret:noequip:${bond.bondId}`,
        branchKey: 'retrieval',
        level: 2,
        title: '不可转职盟约',
        subtitle: '仅能通过干员本体激活',
      }),
    );
  }

  const firstBondAnchors = summary?.aliveFirstBondUnits ?? [];
  retrievalChildren.push(
    makeTreeNode({
      id: `mm:ret:anchors:${bond.bondId}`,
      branchKey: 'retrieval',
      level: 2,
      title: `第一盟约锚点: 存活 ${firstBondAnchors.length} 人`,
      subtitle:
        firstBondAnchors.length > 0
          ? truncateText(firstBondAnchors.slice(0, 4).map((u) => u.name).join(' / '), 26)
          : '无可用锚点',
    }),
  );

  // Pull live guaranteed & high-prob retrieval opportunities touching this bond
  const bondUnitIds = new Set(aliveUnits.map((u) => u.chessId));
  const relevantOps = [...forwardRadar.guaranteed, ...forwardRadar.highProbability].filter(
    (op) =>
      op.firstBondId === bond.bondId ||
      bondUnitIds.has(op.anchor.chessId) ||
      bondUnitIds.has(op.target.chessId),
  );

  const seenOp = new Set<string>();
  for (const op of relevantOps) {
    const key = `${op.anchor.chessId}->${op.target.chessId}`;
    if (seenOp.has(key)) continue;
    seenOp.add(key);
    const pct = Math.round(op.probability * 100);
    retrievalChildren.push(
      makeTreeNode({
        id: `mm:ret:op:${op.anchor.chessId}:${op.target.chessId}`,
        branchKey: 'retrieval',
        level: 2,
        title: `${op.anchor.name} → ${op.target.name} (${pct}%)`,
        subtitle: `${TOOL_LABEL[op.tool] ?? op.tool} · L${op.shopLevelL} · 候选${op.candidateCount}人`,
        action: { type: 'select_entity', entity: { kind: 'unit', id: op.target.chessId } },
      }),
    );
    if (seenOp.size >= 3) break;
  }

  // --- Branch 4: 终端主C与替代 ---
  const highTierUnits = [...aliveUnits]
    .filter((u) => u.tier >= 5)
    .sort((a, b) => b.tier - a.tier || b.baseStats.atk - a.baseStats.atk);

  const carryChildren: TreeData[] = [];
  for (const u of highTierUnits.slice(0, 3)) {
    carryChildren.push(
      makeTreeNode({
        id: `mm:carry:hi:${u.chessId}`,
        branchKey: 'carries',
        level: 2,
        title: `⚡ ${u.tier}阶主C: ${u.name}`,
        subtitle: `ATK ${u.baseStats.atk} · 点击导入DPS`,
        action: { type: 'import_dps', charId: u.charId, chessId: u.chessId },
      }),
    );
  }

  // Multi-core resilient substitutes
  const multiCoreSubs = aliveUnits
    .filter(
      (u) =>
        banResult.unitStatuses[u.chessId]?.isMultiCore &&
        !highTierUnits.slice(0, 3).some((h) => h.chessId === u.chessId),
    )
    .slice(0, 2);

  for (const u of multiCoreSubs) {
    carryChildren.push(
      makeTreeNode({
        id: `mm:carry:sub:${u.chessId}`,
        branchKey: 'carries',
        level: 2,
        title: `多核替代: ${u.name} (${u.tier}阶)`,
        subtitle: '任一核心存活即可保池',
        action: { type: 'select_entity', entity: { kind: 'unit', id: u.chessId } },
      }),
    );
  }

  if (carryChildren.length === 0) {
    const fallbackUnit = aliveUnits[aliveUnits.length - 1];
    carryChildren.push(
      makeTreeNode({
        id: `mm:carry:empty:${bond.bondId}`,
        branchKey: 'carries',
        level: 2,
        title: fallbackUnit ? `备选输出: ${fallbackUnit.name}` : '本局无存活高阶主C',
        subtitle: fallbackUnit ? '点击导入 DPS 计算器' : '建议直接转阵',
        action: fallbackUnit
          ? { type: 'import_dps', charId: fallbackUnit.charId, chessId: fallbackUnit.chessId }
          : { type: 'none' },
      }),
    );
  }

  // --- Branch 5: 避坑与转阵分支 ---
  const pitfallChildren: TreeData[] = [];

  if (isBanned) {
    pitfallChildren.push(
      makeTreeNode({
        id: 'mm:pit:banned',
        branchKey: 'pitfalls',
        level: 2,
        title: `⚠ ${bond.name} 本局已被Ban`,
        subtitle: '请点击下方转阵分支切换体系',
        banned: true,
      }),
    );
  } else {
    pitfallChildren.push(
      makeTreeNode({
        id: 'mm:pit:rule1',
        branchKey: 'pitfalls',
        level: 2,
        title: '严防误合降次 & 第一盟约错判',
        subtitle: '华法琳留白(105>84)；转职不改检索锚点',
      }),
    );
  }

  // Rank alive pivot core bonds by shared units or shared sub-bonds with current bond
  const currentSubBondSet = new Set(aliveUnits.flatMap((u) => u.subBondIds));
  const pivotCandidates = bundle.bonds
    .filter(
      (b) =>
        b.category === 'core' &&
        b.bondId !== bond.bondId &&
        !banResult.effectiveBannedBondIds.includes(b.bondId),
    )
    .map((candidate) => {
      const cSummary = banResult.bondSummaries[candidate.bondId];
      const cAlive = cSummary?.aliveUnits ?? [];
      const sharedMultiCore = cAlive.filter((u) => u.bondIds.includes(bond.bondId)).length;
      const sharedSubs = new Set(
        cAlive.flatMap((u) => u.subBondIds).filter((sb) => currentSubBondSet.has(sb)),
      ).size;
      return {
        bond: candidate,
        aliveCount: cAlive.length,
        score: sharedMultiCore * 5 + sharedSubs + cAlive.length * 0.1,
        sharedMultiCore,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  for (const pivot of pivotCandidates) {
    pitfallChildren.push(
      makeTreeNode({
        id: `mm:pit:pivot:${pivot.bond.bondId}`,
        branchKey: 'pitfalls',
        level: 2,
        title: `↪ 转阵: ${pivot.bond.name} (${pivot.aliveCount}人)`,
        subtitle:
          pivot.sharedMultiCore > 0
            ? `共享 ${pivot.sharedMultiCore} 名多核干员 · 点击切换`
            : '点击切换至该盟约导图',
        action: { type: 'pivot_mindmap', focusId: pivot.bond.bondId },
      }),
    );
  }

  const tree = makeTreeNode({
    id: `mm:root:${bond.bondId}`,
    branchKey: 'root',
    level: 0,
    title: target.title,
    subtitle: target.subtitle,
    banned: isBanned,
    action: { type: 'select_entity', entity: { kind: 'bond', id: bond.bondId } },
    children: [
      makeTreeNode({
        id: 'mm:branch:startup',
        branchKey: 'startup',
        level: 1,
        title: '开局与节奏',
        children: startupChildren,
      }),
      makeTreeNode({
        id: 'mm:branch:stacking',
        branchKey: 'stacking',
        level: 1,
        title: '叠层引擎',
        action: { type: 'import_stacking', unitIds: stackingPresetCharIds },
        children: stackingChildren,
      }),
      makeTreeNode({
        id: 'mm:branch:retrieval',
        branchKey: 'retrieval',
        level: 1,
        title: '转职与检索链',
        children: retrievalChildren,
      }),
      makeTreeNode({
        id: 'mm:branch:carries',
        branchKey: 'carries',
        level: 1,
        title: '终端主C与替代',
        children: carryChildren,
      }),
      makeTreeNode({
        id: 'mm:branch:pitfalls',
        branchKey: 'pitfalls',
        level: 1,
        title: '避坑与转阵分支',
        children: pitfallChildren,
      }),
    ],
  });

  return { tree, target };
}

/**
 * Builds G6 v5 tree `GraphData` for Modal 2 (5-branch Archetype / Core Bond Mindmap).
 * Uses `treeToGraphData` so G6 v5 `compact-box` layout renders pure Canvas `rect` nodes and `cubic-horizontal` edges.
 */
export function buildMindmapGraphData(input: MindmapBuilderInput): MindmapBuildResult {
  const resolved = resolveMindmapTarget(input);

  const fallbackBond = resolved.bond ?? input.bundle.bonds[0];
  if (!resolved.archetype && !fallbackBond) {
    return {
      data: { nodes: [], edges: [] },
      target: {
        kind: 'bond',
        id: 'empty',
        title: '暂无可用盟约',
        subtitle: '空数据包',
        isBanned: true,
      },
      branchTitles: ['开局与节奏', '叠层引擎', '转职与检索链', '终端主C与替代', '避坑与转阵分支'],
      nodeCount: 0,
    };
  }

  const built = resolved.archetype
    ? buildArchetypeMindmapTree(resolved.archetype, input)
    : buildDynamicBondMindmapTree(fallbackBond!, input);

  const data = treeToGraphData(built.tree, {
    getEdgeData: (source, target) => {
      const targetMeta = target.data as unknown as MindmapNodeMeta | undefined;
      const branchKey = targetMeta?.branchKey ?? 'root';
      const stroke = MINDMAP_BRANCH_COLORS[branchKey]?.stroke ?? '#475569';
      return {
        id: `mme:${source.id}->${target.id}`,
        source: source.id,
        target: target.id,
        type: 'cubic-horizontal',
        states: ['alive'],
        style: {
          stroke,
          lineWidth: targetMeta?.level === 1 ? 2.2 : 1.5,
          opacity: 0.78,
        },
      };
    },
  });

  return {
    data,
    target: built.target,
    branchTitles: ['开局与节奏', '叠层引擎', '转职与检索链', '终端主C与替代', '避坑与转阵分支'],
    nodeCount: data.nodes?.length ?? 0,
  };
}
