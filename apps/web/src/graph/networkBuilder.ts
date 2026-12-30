import type { EdgeData, GraphData, NodeData } from '@antv/g6';
import type {
  BanSimulationResult,
  BondDef,
  EquipDef,
  ForwardRadarResult,
  RetrievalChainPath,
  SearchToolType,
  StrongholdBundle,
  UnitDef,
} from '@weishu/shared-types';
import type { EdgeToggles, SelectedEntity } from '../panels/contracts';
import { getBondIconUrl, getUnitIconUrl } from '../platform/iconRegistry';
import {
  BOND_CATEGORY_STYLE,
  EDGE_PALETTE,
  EQUIP_STYLE,
  FONT_FAMILY,
  TIER_SIZES,
} from './theme';

export type NetworkNodeKind = 'bond' | 'unit' | 'equip';

export type NetworkEdgeKind = 'membership' | 'transfer' | 'retrieval' | 'synergy';

export interface NetworkNodeMeta {
  kind: NetworkNodeKind;
  entityId: string;
  charId?: string;
  label: string;
  alive: boolean;
  banned: boolean;
  bondCategory?: BondDef['category'];
  isImmune?: boolean;
  isWanted?: boolean;
  tier?: UnitDef['tier'];
  coreBondIds?: string[];
  isMultiCore?: boolean;
  isStackerCore?: boolean;
  isGuaranteedAnchor?: boolean;
  isIsomer?: boolean;
  giveBondId?: string;
  anchorX?: number;
  anchorY?: number;
}

export interface NetworkEdgeMeta {
  kind: NetworkEdgeKind;
  isFirstBond?: boolean;
  probability?: number;
  isGuaranteed?: boolean;
  isPathActive?: boolean;
  tool?: SearchToolType;
  shopLevelL?: number;
  synergyLabel?: string;
}

export interface NetworkBuilderInput {
  bundle: StrongholdBundle;
  banResult: BanSimulationResult;
  forwardRadar: ForwardRadarResult;
  hideBannedNodes: boolean;
  edgeToggles: EdgeToggles;
  selectedEntity: SelectedEntity | null;
  lockedWantBondIds: string[];
  highlightedRetrievalPath: RetrievalChainPath | null;
  /** When false (default), omits the 10 core faction hub nodes for a clean sub-bond partitioned skeleton. */
  showCoreHubs?: boolean;
  /** When set, highlights all units belonging to this core faction + their connected sub-bond hubs. */
  coreFilterBondId?: string | null;
  /** Optional pre-composited pure-Canvas sprite dataURLs keyed by graph node ID. */
  spriteMap?: Record<string, string>;
}

export interface NetworkBuildResult {
  data: GraphData;
  statesById: Record<string, string[]>;
  expandedEquipIds: string[];
  stats: {
    totalNodes: number;
    bondNodes: number;
    unitNodes: number;
    equipNodes: number;
    totalEdges: number;
    retrievalEdges: number;
    synergyEdges: number;
    transferEdges: number;
  };
}

const TOOL_SHORT_LABEL: Record<SearchToolType, string> = {
  comm_device: '通讯机',
  pager_module: '寻呼',
  hr_record: '人事记录',
  beacon: '信标',
  mimic: '拟态',
  operator_exclusive: '专属',
};

const AMPLIFIER_KINDS = new Set([
  'cap_mult',
  'cap_add',
  'extra_stack_pierce',
  'grant_garrison',
]);

const TRANSFER_STACKER_KINDS = new Set(['bond_self', 'bond_allinrange']);

export function toGraphNodeId(entity: SelectedEntity): string {
  switch (entity.kind) {
    case 'bond':
      return `bond:${entity.id}`;
    case 'unit':
      return `unit:${entity.id}`;
    case 'equip':
      return `equip:${entity.id}`;
    case 'archetype':
      return `archetype:${entity.id}`;
  }
}

export function parseGraphNodeId(nodeId: string): SelectedEntity | null {
  if (nodeId.startsWith('bond:')) {
    return { kind: 'bond', id: nodeId.slice(5) };
  }
  if (nodeId.startsWith('unit:')) {
    return { kind: 'unit', id: nodeId.slice(5) };
  }
  if (nodeId.startsWith('equip:')) {
    return { kind: 'equip', id: nodeId.slice(6) };
  }
  if (nodeId.startsWith('archetype:')) {
    return { kind: 'archetype', id: nodeId.slice(10) };
  }
  return null;
}

function resolveUnitNodeId(bundle: StrongholdBundle, unitId: string): string | null {
  const byChess = bundle.units.find((u) => u.chessId === unitId);
  if (byChess) return `unit:${byChess.chessId}`;
  const byChar = bundle.units.find((u) => u.charId === unitId);
  if (byChar) return `unit:${byChar.chessId}`;
  return null;
}

function hasGarrisonKind(unit: UnitDef, kinds: Set<string>): boolean {
  const all = [...unit.garrisons.normal, ...unit.garrisons.elite];
  return all.some((g) => kinds.has(g.kind));
}

function getAmplifierGarrison(unit: UnitDef) {
  const all = [...unit.garrisons.normal, ...unit.garrisons.elite];
  return all.find((g) => AMPLIFIER_KINDS.has(g.kind));
}

/**
 * Computes deterministic partitioned anchor coordinates for bond hubs so that
 * d3-force converges into a clean, readable, non-hairball spatial layout:
 * - Top band: `sub_bench` economy bonds (远见 / 奇迹 / 投资人)
 * - Middle ring/clusters: `sub_combat` bonds (9 tactical combat sub-bonds)
 * - Bottom band: `special` bonds (调和 / 协防干员 / 独行 / 绝技)
 * - Optional outer/middle core ring when `showCoreHubs === true`
 */
function computeBondAnchorPositions(
  bonds: BondDef[],
  showCoreHubs: boolean,
): Map<string, { x: number; y: number }> {
  const anchors = new Map<string, { x: number; y: number }>();

  const bench = bonds.filter((b) => b.category === 'sub_bench');
  const combat = bonds.filter((b) => b.category === 'sub_combat');
  const special = bonds.filter((b) => b.category === 'special');
  const core = bonds.filter((b) => b.category === 'core');

  // Top economy band
  bench.forEach((b, i) => {
    const spread = 280;
    const x = (i - (bench.length - 1) / 2) * spread;
    anchors.set(b.bondId, { x, y: showCoreHubs ? -430 : -360 });
  });

  // Middle combat ring (clean elliptical ring with ample node spacing)
  const combatRx = showCoreHubs ? 490 : 420;
  const combatRy = showCoreHubs ? 255 : 225;
  combat.forEach((b, i) => {
    const angle = (i / Math.max(1, combat.length)) * Math.PI * 2 - Math.PI / 2;
    anchors.set(b.bondId, {
      x: Math.round(Math.cos(angle) * combatRx),
      y: Math.round(Math.sin(angle) * combatRy),
    });
  });

  // Bottom special band
  special.forEach((b, i) => {
    const spread = 240;
    const x = (i - (special.length - 1) / 2) * spread;
    anchors.set(b.bondId, { x, y: showCoreHubs ? 430 : 350 });
  });

  // Core faction inner/mid ring when full 26-bond mode is enabled
  if (showCoreHubs) {
    const coreRx = 260;
    const coreRy = 145;
    core.forEach((b, i) => {
      const angle = (i / Math.max(1, core.length)) * Math.PI * 2 - Math.PI / 2;
      anchors.set(b.bondId, {
        x: Math.round(Math.cos(angle) * coreRx),
        y: Math.round(Math.sin(angle) * coreRy),
      });
    });
  }

  return anchors;
}

/**
 * Determine which equip nodes should be expanded on-demand.
 * Strict architecture rule: Equip nodes are ONLY rendered when a bond, unit, or equip is focused.
 */
function resolveOnDemandEquips(
  bundle: StrongholdBundle,
  banResult: BanSimulationResult,
  selectedEntity: SelectedEntity | null,
): EquipDef[] {
  if (!selectedEntity) return [];

  const isomer = bundle.equips.find((e) => e.canGiveBond);
  const transferEquips = bundle.equips.filter((e) => Boolean(e.giveBondId));
  const picked = new Map<string, EquipDef>();

  const addEquip = (eq: EquipDef | undefined) => {
    if (eq) picked.set(eq.trapId, eq);
  };

  if (selectedEntity.kind === 'equip') {
    const target = bundle.equips.find((e) => e.trapId === selectedEntity.id);
    addEquip(target);
    if (target?.giveBondId || target?.canGiveBond) {
      addEquip(isomer);
    }
    return Array.from(picked.values());
  }

  if (selectedEntity.kind === 'bond') {
    const bond = bundle.bonds.find((b) => b.bondId === selectedEntity.id);
    if (!bond) return [];
    const matching = transferEquips.filter((e) => e.giveBondId === bond.bondId);
    if (matching.length > 0 || bond.transferEquipId) {
      addEquip(isomer);
      for (const eq of matching.slice(0, 3)) {
        addEquip(eq);
      }
      if (bond.transferEquipId) {
        addEquip(bundle.equips.find((e) => e.trapId === bond.transferEquipId));
      }
    }
    return Array.from(picked.values());
  }

  if (selectedEntity.kind === 'unit') {
    const unit = bundle.units.find(
      (u) => u.chessId === selectedEntity.id || u.charId === selectedEntity.id,
    );
    if (!unit) return [];

    const isTransferStacker = hasGarrisonKind(unit, TRANSFER_STACKER_KINDS);
    addEquip(isomer);

    for (const bid of unit.bondIds) {
      const bond = bundle.bonds.find((b) => b.bondId === bid);
      if (bond?.transferEquipId) {
        addEquip(bundle.equips.find((e) => e.trapId === bond.transferEquipId));
      }
    }

    if (isTransferStacker) {
      const aliveCoreBonds = bundle.bonds.filter(
        (b) =>
          b.category === 'core' &&
          b.transferEquipId &&
          !unit.bondIds.includes(b.bondId) &&
          !banResult.effectiveBannedBondIds.includes(b.bondId),
      );
      for (const b of aliveCoreBonds.slice(0, 4)) {
        addEquip(bundle.equips.find((e) => e.trapId === b.transferEquipId));
      }
    }

    return Array.from(picked.values());
  }

  return [];
}

/**
 * Computes declarative G6 v5 element states (`alive`, `banned`, `focused`, `dimmed`, `path-active`, `wanted`)
 * in O(V + E) (<5ms) so `StrongholdCanvas` can update states smoothly without re-running layout.
 */
export function computeNetworkStates(params: {
  nodes: NodeData[];
  edges: EdgeData[];
  selectedEntity: SelectedEntity | null;
  highlightedRetrievalPath: RetrievalChainPath | null;
  bundle: StrongholdBundle;
  coreFilterBondId?: string | null;
}): Record<string, string[]> {
  const {
    nodes,
    edges,
    selectedEntity,
    highlightedRetrievalPath,
    bundle,
    coreFilterBondId = null,
  } = params;
  const statesById: Record<string, string[]> = {};

  const nodeIds = new Set(nodes.map((n) => String(n.id)));

  // Active retrieval path sets
  const pathNodeIds = new Set<string>();
  const pathEdgePairs = new Set<string>();
  if (highlightedRetrievalPath && highlightedRetrievalPath.steps.length > 0) {
    for (const step of highlightedRetrievalPath.steps) {
      const aId = `unit:${step.anchor.chessId}`;
      const tId = `unit:${step.target.chessId}`;
      if (nodeIds.has(aId)) pathNodeIds.add(aId);
      if (nodeIds.has(tId)) pathNodeIds.add(tId);
      pathEdgePairs.add(`${aId}->${tId}`);
    }
  }

  // Resolve focused graph node ID
  let focusNodeId: string | null = null;
  if (selectedEntity) {
    if (selectedEntity.kind === 'unit') {
      const resolved = resolveUnitNodeId(bundle, selectedEntity.id);
      if (resolved && nodeIds.has(resolved)) {
        focusNodeId = resolved;
      }
    } else {
      const candidate = toGraphNodeId(selectedEntity);
      if (nodeIds.has(candidate)) {
        focusNodeId = candidate;
      }
    }
  }

  // Build adjacency for 1-2 hop neighborhood when a node is focused
  const neighborhoodIds = new Set<string>();
  const highlightedEdgeIds = new Set<string>();

  if (focusNodeId) {
    neighborhoodIds.add(focusNodeId);

    const adj = new Map<string, Array<{ neighbor: string; edgeId: string; kind: NetworkEdgeKind }>>();
    for (const e of edges) {
      const s = String(e.source);
      const t = String(e.target);
      const eid = String(e.id ?? `${s}->${t}`);
      const kind = ((e.data as NetworkEdgeMeta | undefined)?.kind ?? 'membership') as NetworkEdgeKind;
      if (!adj.has(s)) adj.set(s, []);
      if (!adj.has(t)) adj.set(t, []);
      adj.get(s)!.push({ neighbor: t, edgeId: eid, kind });
      adj.get(t)!.push({ neighbor: s, edgeId: eid, kind });
    }

    const hop1 = new Set<string>();
    for (const item of adj.get(focusNodeId) ?? []) {
      hop1.add(item.neighbor);
      neighborhoodIds.add(item.neighbor);
      highlightedEdgeIds.add(item.edgeId);
    }

    const edgeById = new Map(edges.map((ed) => [String(ed.id), ed]));
    const isBondFocus = focusNodeId.startsWith('bond:');
    for (const mid of hop1) {
      for (const item of adj.get(mid) ?? []) {
        if (item.neighbor === focusNodeId) continue;
        if (isBondFocus) {
          if (item.kind !== 'membership') {
            neighborhoodIds.add(item.neighbor);
            highlightedEdgeIds.add(item.edgeId);
          }
        } else {
          const midIsBond = mid.startsWith('bond:');
          if (!midIsBond || item.kind !== 'membership') {
            neighborhoodIds.add(item.neighbor);
            highlightedEdgeIds.add(item.edgeId);
          } else {
            const edgeObj = edgeById.get(item.edgeId);
            const meta = edgeObj?.data as NetworkEdgeMeta | undefined;
            if (meta?.isFirstBond) {
              neighborhoodIds.add(item.neighbor);
              highlightedEdgeIds.add(item.edgeId);
            }
          }
        }
      }
    }
  }

  // Core faction filter matching set (highlights all units of coreFilterBondId + their connected sub-bonds)
  const coreFilterNodeIds = new Set<string>();
  const coreFilterEdgeIds = new Set<string>();
  const hasCoreFilter = Boolean(coreFilterBondId);

  if (coreFilterBondId) {
    const coreHubId = `bond:${coreFilterBondId}`;
    if (nodeIds.has(coreHubId)) {
      coreFilterNodeIds.add(coreHubId);
    }
    for (const node of nodes) {
      const id = String(node.id);
      const meta = node.data as unknown as NetworkNodeMeta | undefined;
      if (meta?.kind === 'unit' && meta.coreBondIds?.includes(coreFilterBondId)) {
        coreFilterNodeIds.add(id);
      }
    }
    for (const edge of edges) {
      const eid = String(edge.id ?? `${edge.source}->${edge.target}`);
      const s = String(edge.source);
      const t = String(edge.target);
      const sMatch = coreFilterNodeIds.has(s);
      const tMatch = coreFilterNodeIds.has(t);
      if (sMatch && t.startsWith('bond:')) {
        coreFilterNodeIds.add(t);
        coreFilterEdgeIds.add(eid);
      } else if (tMatch && s.startsWith('bond:')) {
        coreFilterNodeIds.add(s);
        coreFilterEdgeIds.add(eid);
      } else if (sMatch && tMatch) {
        coreFilterEdgeIds.add(eid);
      }
    }
  }

  const hasPathMode = pathNodeIds.size > 0;
  const hasFocusMode = focusNodeId !== null;

  for (const node of nodes) {
    const id = String(node.id);
    const meta = node.data as unknown as NetworkNodeMeta | undefined;
    const isBanned = Boolean(meta?.banned);
    const isWanted = Boolean(meta?.isWanted);

    const states: string[] = [];
    if (isBanned) {
      states.push('banned');
    } else {
      states.push('alive');
    }

    if (isWanted && !isBanned) {
      states.push('wanted');
    }

    if (hasPathMode && pathNodeIds.has(id)) {
      states.push('path-active');
    } else if (hasFocusMode) {
      if (id === focusNodeId) {
        states.push('focused');
      } else if (!neighborhoodIds.has(id)) {
        states.push('dimmed');
      }
    } else if (hasPathMode) {
      states.push('dimmed');
    } else if (hasCoreFilter) {
      if (coreFilterNodeIds.has(id)) {
        if (meta?.kind === 'unit' && !isBanned) {
          states.push('focused');
        }
      } else {
        states.push('dimmed');
      }
    }

    statesById[id] = states;
  }

  for (const edge of edges) {
    const id = String(edge.id ?? `${edge.source}->${edge.target}`);
    const s = String(edge.source);
    const t = String(edge.target);
    const meta = edge.data as unknown as NetworkEdgeMeta | undefined;

    const sourceBanned = statesById[s]?.includes('banned');
    const targetBanned = statesById[t]?.includes('banned');

    const states: string[] = [];
    if (meta?.isPathActive || (hasPathMode && pathEdgePairs.has(`${s}->${t}`))) {
      states.push('path-active');
    } else if (sourceBanned || targetBanned) {
      states.push('banned');
    } else if (hasFocusMode) {
      if (highlightedEdgeIds.has(id)) {
        states.push('focused');
      } else {
        states.push('dimmed');
      }
    } else if (hasPathMode) {
      states.push('dimmed');
    } else if (hasCoreFilter) {
      if (coreFilterEdgeIds.has(id)) {
        states.push('focused');
      } else {
        states.push('dimmed');
      }
    } else {
      states.push('alive');
    }

    statesById[id] = states;
  }

  return statesById;
}

/**
 * Builds G6 v5 pure-Canvas graph data for the Stronghold Network view.
 * Default (`showCoreHubs = false`): Sub-bond partitioned skeleton omitting the 10 core hubs
 * while displaying every operator's core faction(s) as crisp top-left sprite corner badges.
 */
export function buildNetworkGraphData(input: NetworkBuilderInput): NetworkBuildResult {
  const {
    bundle,
    banResult,
    forwardRadar,
    hideBannedNodes,
    edgeToggles,
    selectedEntity,
    lockedWantBondIds,
    highlightedRetrievalPath,
    showCoreHubs = false,
    coreFilterBondId = null,
    spriteMap,
  } = input;

  const wantedSet = new Set(lockedWantBondIds);
  const effectiveBannedSet = new Set(banResult.effectiveBannedBondIds);
  const guaranteedAnchorChessIds = new Set(
    forwardRadar.guaranteed.map((op) => op.anchor.chessId),
  );
  const bondAnchorMap = computeBondAnchorPositions(bundle.bonds, showCoreHubs);

  const pathUnitChessIds = new Set<string>();
  if (highlightedRetrievalPath) {
    for (const step of highlightedRetrievalPath.steps) {
      pathUnitChessIds.add(step.anchor.chessId);
      pathUnitChessIds.add(step.target.chessId);
    }
  }

  const nodes: NodeData[] = [];
  const edges: EdgeData[] = [];
  const includedNodeIds = new Set<string>();

  // 1. Bond Hub Nodes (omit 10 core hubs when showCoreHubs === false)
  let bondCount = 0;
  for (const bond of bundle.bonds) {
    if (!showCoreHubs && bond.category === 'core') {
      continue;
    }

    const summary = banResult.bondSummaries[bond.bondId];
    const isBanned =
      effectiveBannedSet.has(bond.bondId) ||
      Boolean(summary?.isBanned) ||
      Boolean(summary?.isModeInactive);
    if (hideBannedNodes && isBanned) continue;

    const aliveCount = summary?.aliveUnits.length ?? 0;
    const catStyle = BOND_CATEGORY_STYLE[bond.category];
    const isWanted = wantedSet.has(bond.bondId);
    const id = `bond:${bond.bondId}`;
    const anchor = bondAnchorMap.get(bond.bondId) ?? { x: 0, y: 0 };

    const meta: NetworkNodeMeta = {
      kind: 'bond',
      entityId: bond.bondId,
      label: `${bond.name} (${aliveCount})`,
      alive: !isBanned,
      banned: isBanned,
      bondCategory: bond.category,
      isImmune: bond.immuneToBan,
      isWanted,
      anchorX: anchor.x,
      anchorY: anchor.y,
    };

    const imgSrc = spriteMap?.[id] ?? getBondIconUrl(bond);

    nodes.push({
      id,
      type: 'image',
      data: meta as unknown as Record<string, unknown>,
      style: {
        x: anchor.x,
        y: anchor.y,
        src: imgSrc,
        size: catStyle.size,
        label: true,
        labelText: `${bond.name} (${aliveCount})`,
        labelFill: catStyle.label,
        labelFontSize: bond.category === 'core' ? 12 : 11,
        labelFontWeight: 700,
        labelFontFamily: FONT_FAMILY,
        labelPlacement: 'bottom',
        labelOffsetY: 4,
        labelBackground: true,
        labelBackgroundFill: 'rgba(11, 15, 23, 0.82)',
        labelBackgroundRadius: 4,
        labelPadding: [2, 5],
      },
    });
    includedNodeIds.add(id);
    bondCount += 1;
  }

  // 2. Unit Nodes (142 visible non-DIY units + any focused/path unit)
  let unitCount = 0;
  let coreOnlyIdx = 0;
  const bondUnitCounter = new Map<string, number>();

  const focusedUnitChessId =
    selectedEntity?.kind === 'unit'
      ? bundle.units.find(
          (u) => u.chessId === selectedEntity.id || u.charId === selectedEntity.id,
        )?.chessId
      : undefined;

  for (const unit of bundle.units) {
    if (
      (unit.isHidden || unit.isDiySlot) &&
      unit.chessId !== focusedUnitChessId &&
      !pathUnitChessIds.has(unit.chessId)
    ) {
      continue;
    }

    const status = banResult.unitStatuses[unit.chessId];
    const alive = status ? status.alive : true;
    const isBanned = !alive;
    if (hideBannedNodes && isBanned) continue;

    const isMultiCore = status ? status.isMultiCore : unit.coreBondIds.length >= 2;
    const isStackerCore = status ? status.isStackerCore : false;
    const isGuaranteedAnchor = alive && guaranteedAnchorChessIds.has(unit.chessId);

    const id = `unit:${unit.chessId}`;
    const nodeSize = TIER_SIZES[unit.tier];

    // Compute clean deterministic initial anchor near unit's primary visible bond hub
    const visibleBondIds = unit.bondIds.filter((bid) => includedNodeIds.has(`bond:${bid}`));
    let anchorX = 0;
    let anchorY = 0;

    if (visibleBondIds.length > 0) {
      const primaryHubId = visibleBondIds[0]!;
      const hubPos = bondAnchorMap.get(primaryHubId) ?? { x: 0, y: 0 };
      const idx = bondUnitCounter.get(primaryHubId) ?? 0;
      bondUnitCounter.set(primaryHubId, idx + 1);
      const angle = (idx * 2.39996) % (Math.PI * 2); // golden angle spiral around hub
      const radius = 56 + (idx % 4) * 20;
      anchorX = Math.round(hubPos.x + Math.cos(angle) * radius);
      anchorY = Math.round(hubPos.y + Math.sin(angle) * radius);
    } else {
      // Core-only units (no sub/special bond) in sub-bond skeleton mode: tidy central pocket
      const cols = 7;
      const col = coreOnlyIdx % cols;
      const row = Math.floor(coreOnlyIdx / cols);
      coreOnlyIdx += 1;
      anchorX = Math.round((col - (cols - 1) / 2) * 58);
      anchorY = Math.round((row - 1) * 58);
    }

    const meta: NetworkNodeMeta = {
      kind: 'unit',
      entityId: unit.chessId,
      charId: unit.charId,
      label: unit.name,
      alive,
      banned: isBanned,
      tier: unit.tier,
      coreBondIds: unit.coreBondIds,
      isMultiCore,
      isStackerCore,
      isGuaranteedAnchor,
      anchorX,
      anchorY,
    };

    const imgSrc = spriteMap?.[id] ?? getUnitIconUrl(unit);

    nodes.push({
      id,
      type: 'image',
      data: meta as unknown as Record<string, unknown>,
      style: {
        x: anchorX,
        y: anchorY,
        src: imgSrc,
        size: nodeSize,
        label: true,
        labelText: unit.name,
        labelFill: '#e2e8f0',
        labelFontSize: unit.tier >= 5 ? 11 : 10,
        labelFontWeight: unit.tier >= 5 ? 600 : 400,
        labelFontFamily: FONT_FAMILY,
        labelPlacement: 'bottom',
        labelOffsetY: 3,
      },
    });
    includedNodeIds.add(id);
    unitCount += 1;
  }

  // 3. On-Demand Equip Nodes (ONLY expanded when a node is focused!)
  const expandedEquips = resolveOnDemandEquips(bundle, banResult, selectedEntity);
  const expandedEquipIds: string[] = [];
  for (const eq of expandedEquips) {
    const id = `equip:${eq.trapId}`;
    const isIsomer = eq.canGiveBond;
    const meta: NetworkNodeMeta = {
      kind: 'equip',
      entityId: eq.trapId,
      label: eq.name,
      alive: true,
      banned: false,
      isIsomer,
      giveBondId: eq.giveBondId,
    };

    nodes.push({
      id,
      type: 'diamond',
      data: meta as unknown as Record<string, unknown>,
      style: {
        size: EQUIP_STYLE.size,
        fill: isIsomer ? EQUIP_STYLE.isomerFill : EQUIP_STYLE.fill,
        stroke: isIsomer ? EQUIP_STYLE.isomerStroke : EQUIP_STYLE.stroke,
        lineWidth: 2,
        label: true,
        labelText: eq.name,
        labelFill: EQUIP_STYLE.labelFill,
        labelFontSize: 10,
        labelFontFamily: FONT_FAMILY,
        labelPlacement: 'bottom',
        labelOffsetY: 4,
      },
    });
    includedNodeIds.add(id);
    expandedEquipIds.push(eq.trapId);
  }

  const addedEdgeIds = new Set<string>();
  const pushEdge = (edge: EdgeData) => {
    const eid = String(edge.id ?? `${edge.source}->${edge.target}`);
    if (addedEdgeIds.has(eid)) return;
    if (!includedNodeIds.has(String(edge.source)) || !includedNodeIds.has(String(edge.target))) {
      return;
    }
    addedEdgeIds.add(eid);
    edges.push(edge);
  };

  // 4. Membership Edges (unit -> visible bond hubs; soft when unfocused to keep canvas clean)
  if (edgeToggles.membership) {
    const bondCategoryMap = new Map(bundle.bonds.map((b) => [b.bondId, b.category]));
    for (const unit of bundle.units) {
      const unitNodeId = `unit:${unit.chessId}`;
      if (!includedNodeIds.has(unitNodeId)) continue;
      const firstBondId = unit.firstBondId ?? unit.bondIds[0];

      for (const bid of unit.bondIds) {
        const bondNodeId = `bond:${bid}`;
        if (!includedNodeIds.has(bondNodeId)) continue;
        const isFirstBond = bid === firstBondId;
        const isCore = bondCategoryMap.get(bid) === 'core';

        const meta: NetworkEdgeMeta = {
          kind: 'membership',
          isFirstBond,
        };

        pushEdge({
          id: `mem:${unit.chessId}->${bid}`,
          source: unitNodeId,
          target: bondNodeId,
          type: 'line',
          data: meta as unknown as Record<string, unknown>,
          style: {
            stroke: isFirstBond
              ? isCore
                ? EDGE_PALETTE.membershipFirstCore
                : EDGE_PALETTE.membershipFirst
              : EDGE_PALETTE.membership,
            lineWidth: isFirstBond ? 1.8 : 0.85,
            opacity: isFirstBond ? 0.62 : 0.28,
          },
        });
      }
    }
  }

  // 5. Transfer Equip Edges (shown when toggle is ON, or dynamically around a focused node)
  let transferEdgeCount = 0;
  if (edgeToggles.transfer || expandedEquips.length > 0) {
    const isomer = bundle.equips.find((e) => e.canGiveBond);
    const isomerNodeId = isomer ? `equip:${isomer.trapId}` : null;

    if (expandedEquips.length > 0) {
      for (const eq of expandedEquips) {
        const eqNodeId = `equip:${eq.trapId}`;
        if (eq.giveBondId) {
          const bondNodeId = `bond:${eq.giveBondId}`;
          const meta: NetworkEdgeMeta = { kind: 'transfer' };
          if (includedNodeIds.has(bondNodeId)) {
            pushEdge({
              id: `tr:eq:${eq.trapId}->${eq.giveBondId}`,
              source: eqNodeId,
              target: bondNodeId,
              type: 'line',
              data: meta as unknown as Record<string, unknown>,
              style: {
                stroke: EDGE_PALETTE.transfer,
                lineWidth: 1.8,
                lineDash: [6, 4],
                endArrow: true,
                endArrowSize: 6,
              },
            });
            transferEdgeCount += 1;
          }

          if (isomerNodeId && isomerNodeId !== eqNodeId && includedNodeIds.has(isomerNodeId)) {
            pushEdge({
              id: `tr:iso:${isomer!.trapId}->${eq.trapId}`,
              source: isomerNodeId,
              target: eqNodeId,
              type: 'line',
              data: { kind: 'transfer' } as Record<string, unknown>,
              style: {
                stroke: '#e879f9',
                lineWidth: 1.5,
                lineDash: [4, 4],
              },
            });
            transferEdgeCount += 1;
          }
        }
      }

      if (focusedUnitChessId && isomerNodeId && includedNodeIds.has(isomerNodeId)) {
        pushEdge({
          id: `tr:unit:${focusedUnitChessId}->iso`,
          source: `unit:${focusedUnitChessId}`,
          target: isomerNodeId,
          type: 'line',
          data: { kind: 'transfer' } as Record<string, unknown>,
          style: {
            stroke: '#e879f9',
            lineWidth: 2,
            lineDash: [5, 4],
            endArrow: true,
            endArrowSize: 6,
          },
        });
        transferEdgeCount += 1;
      }
    } else if (edgeToggles.transfer) {
      const keyStackers = bundle.units
        .filter(
          (u) =>
            !u.isHidden &&
            u.tier >= 5 &&
            includedNodeIds.has(`unit:${u.chessId}`) &&
            banResult.unitStatuses[u.chessId]?.alive &&
            hasGarrisonKind(u, TRANSFER_STACKER_KINDS),
        )
        .slice(0, 4);

      const aliveTransferCores = bundle.bonds
        .filter(
          (b) =>
            b.category === 'core' &&
            Boolean(b.transferEquipId) &&
            !effectiveBannedSet.has(b.bondId) &&
            includedNodeIds.has(`bond:${b.bondId}`),
        )
        .slice(0, 3);

      for (const stacker of keyStackers) {
        for (const coreBond of aliveTransferCores) {
          if (stacker.bondIds.includes(coreBond.bondId)) continue;
          pushEdge({
            id: `tr:bridge:${stacker.chessId}->${coreBond.bondId}`,
            source: `unit:${stacker.chessId}`,
            target: `bond:${coreBond.bondId}`,
            type: 'quadratic',
            data: { kind: 'transfer' } as Record<string, unknown>,
            style: {
              stroke: EDGE_PALETTE.transfer,
              lineWidth: 1.3,
              lineDash: [5, 5],
              opacity: 0.45,
              curveOffset: -24,
            },
          });
          transferEdgeCount += 1;
        }
      }
    }
  }

  // 6. Retrieval Edges (active highlighted path always; full radar when toggle ON, or focused-unit only when focused)
  let retrievalEdgeCount = 0;
  const showFocusedRetrieval = !edgeToggles.retrieval && Boolean(focusedUnitChessId);
  if (edgeToggles.retrieval || highlightedRetrievalPath || showFocusedRetrieval) {
    if (highlightedRetrievalPath) {
      for (const step of highlightedRetrievalPath.steps) {
        const sId = `unit:${step.anchor.chessId}`;
        const tId = `unit:${step.target.chessId}`;
        if (sId === tId) continue;
        const pct = Math.round(step.probability * 100);
        const toolName = TOOL_SHORT_LABEL[step.tool] ?? step.tool;
        const meta: NetworkEdgeMeta = {
          kind: 'retrieval',
          probability: step.probability,
          isGuaranteed: step.probability >= 0.9999,
          isPathActive: true,
          tool: step.tool,
          shopLevelL: step.shopLevelL,
        };
        pushEdge({
          id: `ret:path:${step.stepIndex}:${step.anchor.chessId}->${step.target.chessId}`,
          source: sId,
          target: tId,
          type: 'quadratic',
          data: meta as unknown as Record<string, unknown>,
          style: {
            stroke: EDGE_PALETTE.retrievalPathActive,
            lineWidth: 3.4,
            curveOffset: 36,
            endArrow: true,
            endArrowSize: 8,
            halo: true,
            haloStroke: '#facc15',
            haloLineWidth: 6,
            haloStrokeOpacity: 0.4,
            label: true,
            labelText: `${toolName} L${step.shopLevelL} ${pct}%`,
            labelFill: '#fef08a',
            labelFontSize: 10,
            labelFontWeight: 700,
            labelFontFamily: FONT_FAMILY,
            labelBackground: true,
            labelBackgroundFill: '#1e1b0d',
            labelBackgroundRadius: 4,
            labelPadding: [2, 5],
          },
        });
        retrievalEdgeCount += 1;
      }
    }

    if (edgeToggles.retrieval || showFocusedRetrieval) {
      const bestByPair = new Map<
        string,
        {
          anchorChessId: string;
          targetChessId: string;
          probability: number;
          isGuaranteed: boolean;
          tool: SearchToolType;
          shopLevelL: number;
        }
      >();

      const consider = (
        anchorChessId: string,
        targetChessId: string,
        probability: number,
        isGuaranteed: boolean,
        tool: SearchToolType,
        shopLevelL: number,
      ) => {
        if (anchorChessId === targetChessId) return;
        if (
          showFocusedRetrieval &&
          anchorChessId !== focusedUnitChessId &&
          targetChessId !== focusedUnitChessId
        ) {
          return;
        }
        const key = `${anchorChessId}->${targetChessId}`;
        const prev = bestByPair.get(key);
        if (!prev || probability > prev.probability) {
          bestByPair.set(key, {
            anchorChessId,
            targetChessId,
            probability,
            isGuaranteed,
            tool,
            shopLevelL,
          });
        }
      };

      for (const op of forwardRadar.guaranteed) {
        consider(
          op.anchor.chessId,
          op.target.chessId,
          op.probability,
          true,
          op.tool,
          op.shopLevelL,
        );
      }
      for (const op of forwardRadar.highProbability) {
        if (op.probability >= 0.5) {
          consider(
            op.anchor.chessId,
            op.target.chessId,
            op.probability,
            op.isGuaranteed,
            op.tool,
            op.shopLevelL,
          );
        }
      }

      const sorted = Array.from(bestByPair.values()).sort((a, b) => {
        const aFocus =
          focusedUnitChessId &&
          (a.anchorChessId === focusedUnitChessId || a.targetChessId === focusedUnitChessId)
            ? 1
            : 0;
        const bFocus =
          focusedUnitChessId &&
          (b.anchorChessId === focusedUnitChessId || b.targetChessId === focusedUnitChessId)
            ? 1
            : 0;
        if (aFocus !== bFocus) return bFocus - aFocus;
        if (a.isGuaranteed !== b.isGuaranteed) return a.isGuaranteed ? -1 : 1;
        return b.probability - a.probability;
      });

      const limit = showFocusedRetrieval ? 12 : 28;
      for (const item of sorted.slice(0, limit)) {
        const sId = `unit:${item.anchorChessId}`;
        const tId = `unit:${item.targetChessId}`;
        const pct = Math.round(item.probability * 100);
        const toolName = TOOL_SHORT_LABEL[item.tool] ?? item.tool;

        const meta: NetworkEdgeMeta = {
          kind: 'retrieval',
          probability: item.probability,
          isGuaranteed: item.isGuaranteed,
          tool: item.tool,
          shopLevelL: item.shopLevelL,
        };

        pushEdge({
          id: `ret:${item.anchorChessId}->${item.targetChessId}`,
          source: sId,
          target: tId,
          type: 'quadratic',
          data: meta as unknown as Record<string, unknown>,
          style: {
            stroke: item.isGuaranteed
              ? EDGE_PALETTE.retrievalGuaranteed
              : EDGE_PALETTE.retrievalHigh,
            lineWidth: item.isGuaranteed ? 2.4 : 1.6,
            curveOffset: 28,
            endArrow: true,
            endArrowSize: item.isGuaranteed ? 7 : 5,
            halo: item.isGuaranteed,
            haloStroke: '#facc15',
            haloLineWidth: 4,
            haloStrokeOpacity: 0.28,
            label: item.isGuaranteed || Boolean(focusedUnitChessId),
            labelText: item.isGuaranteed ? `${toolName} 100%` : `${toolName} ${pct}%`,
            labelFill: item.isGuaranteed ? '#fef08a' : '#bae6fd',
            labelFontSize: 9,
            labelFontFamily: FONT_FAMILY,
          },
        });
        retrievalEdgeCount += 1;
      }
    }
  }

  // 7. Synergy Arcs (shown globally when toggle ON, or focused-unit neighborhood when focused)
  let synergyEdgeCount = 0;
  const showFocusedSynergy = !edgeToggles.synergy && Boolean(focusedUnitChessId);
  if (edgeToggles.synergy || showFocusedSynergy) {
    const aliveUnits = bundle.units.filter(
      (u) =>
        !u.isHidden &&
        includedNodeIds.has(`unit:${u.chessId}`) &&
        banResult.unitStatuses[u.chessId]?.alive,
    );

    const amplifiers = aliveUnits.filter((u) => hasGarrisonKind(u, AMPLIFIER_KINDS));
    const stackerTargets = aliveUnits.filter((u) =>
      hasGarrisonKind(u, TRANSFER_STACKER_KINDS),
    );
    const pepe = aliveUnits.find((u) => u.charId === 'char_4058_pepe');
    const warfarin = aliveUnits.find((u) => u.charId === 'char_171_bldsk');

    const kindLabel: Record<string, string> = {
      cap_mult: '上限乘算',
      cap_add: '上限加算',
      extra_stack_pierce: '穿上限+',
      grant_garrison: '赋予叠层',
    };

    for (const amp of amplifiers) {
      const g = getAmplifierGarrison(amp);
      if (!g) continue;
      const label = kindLabel[g.kind] ?? '叠层协同';

      let targets: UnitDef[] = [];

      if (g.filterBondIds && g.filterBondIds.length > 0) {
        targets = stackerTargets.filter(
          (t) =>
            t.chessId !== amp.chessId &&
            t.tier >= 5 &&
            t.bondIds.some((bid) => g.filterBondIds!.includes(bid)),
        );
      } else if (g.directionMasks.includes('global_same_bond')) {
        targets = stackerTargets.filter(
          (t) =>
            t.chessId !== amp.chessId &&
            t.tier >= 4 &&
            t.bondIds.some((bid) => amp.bondIds.includes(bid)),
        );
      } else if (g.kind === 'extra_stack_pierce') {
        targets = [pepe, warfarin].filter(
          (t): t is UnitDef => Boolean(t && t.chessId !== amp.chessId),
        );
        if (targets.length === 0) {
          targets = stackerTargets.filter((t) => t.tier >= 5).slice(0, 2);
        }
      } else if (g.kind === 'grant_garrison') {
        targets = stackerTargets
          .filter(
            (t) =>
              t.chessId !== amp.chessId &&
              (t.charId === 'char_4058_pepe' ||
                (t.tier >= 5 && t.bondIds.includes('skillfulShip'))),
          )
          .slice(0, 3);
      } else {
        targets = stackerTargets
          .filter((t) => t.chessId !== amp.chessId && t.tier >= 5)
          .slice(0, 3);
      }

      for (const target of targets.slice(0, 4)) {
        if (
          showFocusedSynergy &&
          amp.chessId !== focusedUnitChessId &&
          target.chessId !== focusedUnitChessId
        ) {
          continue;
        }
        const meta: NetworkEdgeMeta = {
          kind: 'synergy',
          synergyLabel: label,
        };
        pushEdge({
          id: `syn:${amp.chessId}->${target.chessId}`,
          source: `unit:${amp.chessId}`,
          target: `unit:${target.chessId}`,
          type: 'quadratic',
          data: meta as unknown as Record<string, unknown>,
          style: {
            stroke: EDGE_PALETTE.synergy,
            lineWidth: 2.2,
            curveOffset: -34,
            endArrow: true,
            endArrowSize: 6,
            label: Boolean(focusedUnitChessId),
            labelText: label,
            labelFill: '#fed7aa',
            labelFontSize: 9,
            labelFontFamily: FONT_FAMILY,
          },
        });
        synergyEdgeCount += 1;
      }
    }
  }

  const statesById = computeNetworkStates({
    nodes,
    edges,
    selectedEntity,
    highlightedRetrievalPath,
    bundle,
    coreFilterBondId,
  });

  for (const node of nodes) {
    node.states = statesById[String(node.id)] ?? ['alive'];
  }
  for (const edge of edges) {
    const eid = String(edge.id ?? `${edge.source}->${edge.target}`);
    edge.states = statesById[eid] ?? ['alive'];
  }

  return {
    data: { nodes, edges },
    statesById,
    expandedEquipIds,
    stats: {
      totalNodes: nodes.length,
      bondNodes: bondCount,
      unitNodes: unitCount,
      equipNodes: expandedEquipIds.length,
      totalEdges: edges.length,
      retrievalEdges: retrievalEdgeCount,
      synergyEdges: synergyEdgeCount,
      transferEdges: transferEdgeCount,
    },
  };
}
