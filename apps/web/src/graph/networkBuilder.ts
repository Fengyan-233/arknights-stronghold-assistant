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
import {
  BOND_CATEGORY_STYLE,
  EDGE_PALETTE,
  EQUIP_STYLE,
  FONT_FAMILY,
  TIER_COLORS,
  TIER_FILLS,
  TIER_SIZES,
} from './theme';

export type NetworkNodeKind = 'bond' | 'unit' | 'equip';

export type NetworkEdgeKind = 'membership' | 'transfer' | 'retrieval' | 'synergy';

export interface NetworkNodeMeta {
  kind: NetworkNodeKind;
  entityId: string;
  label: string;
  alive: boolean;
  banned: boolean;
  bondCategory?: BondDef['category'];
  isImmune?: boolean;
  isWanted?: boolean;
  tier?: UnitDef['tier'];
  isMultiCore?: boolean;
  isStackerCore?: boolean;
  isGuaranteedAnchor?: boolean;
  isIsomer?: boolean;
  giveBondId?: string;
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

    // Add transfer equips for this unit's own bonds
    for (const bid of unit.bondIds) {
      const bond = bundle.bonds.find((b) => b.bondId === bid);
      if (bond?.transferEquipId) {
        addEquip(bundle.equips.find((e) => e.trapId === bond.transferEquipId));
      }
    }

    // If transfer-capable stacker (bond_self / bond_allinrange), also expose top alive core transfer targets (capped)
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
}): Record<string, string[]> {
  const { nodes, edges, selectedEntity, highlightedRetrievalPath, bundle } = params;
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

    // 1-hop neighbors (always included)
    const hop1 = new Set<string>();
    for (const item of adj.get(focusNodeId) ?? []) {
      hop1.add(item.neighbor);
      neighborhoodIds.add(item.neighbor);
      highlightedEdgeIds.add(item.edgeId);
    }

    // 2-hop expansion:
    // - For unit or equip focus: expand 2-hop through non-membership edges (synergy/retrieval/transfer)
    //   and through bond hubs up to sibling stackers/first-bond anchors so neighborhood stays readable.
    // - For bond focus: expand 2-hop along retrieval/synergy/transfer edges touching its 1-hop units.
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
          // Focus is unit or equip: 2-hop includes all non-membership edges and bond -> first-bond units
          const midIsBond = mid.startsWith('bond:');
          if (!midIsBond || item.kind !== 'membership') {
            neighborhoodIds.add(item.neighbor);
            highlightedEdgeIds.add(item.edgeId);
          } else {
            // Keep first-bond siblings in the 2-hop neighborhood for focused unit
            const edgeObj = edges.find((ed) => String(ed.id) === item.edgeId);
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
    } else {
      states.push('alive');
    }

    statesById[id] = states;
  }

  return statesById;
}

/**
 * Builds G6 v5 pure-Canvas graph data for Modal 1 (Bond-Unit-Transfer-Retrieval Network).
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
  } = input;

  const wantedSet = new Set(lockedWantBondIds);
  const effectiveBannedSet = new Set(banResult.effectiveBannedBondIds);
  const guaranteedAnchorChessIds = new Set(
    forwardRadar.guaranteed.map((op) => op.anchor.chessId),
  );

  // Collect path unit IDs so hidden/active units on path are never dropped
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

  // 1. Bond Hub Nodes
  let bondCount = 0;
  for (const bond of bundle.bonds) {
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

    const badges: Array<{
      text: string;
      placement: 'right-top' | 'left-top' | 'bottom';
      backgroundFill: string;
      fill: string;
      fontSize: number;
      padding: [number, number];
    }> = [];

    if (bond.immuneToBan) {
      badges.push({
        text: '免',
        placement: 'right-top',
        backgroundFill: '#7e22ce',
        fill: '#f3e8ff',
        fontSize: 9,
        padding: [1, 4],
      });
    } else if (isBanned) {
      badges.push({
        text: '禁',
        placement: 'right-top',
        backgroundFill: '#dc2626',
        fill: '#fee2e2',
        fontSize: 9,
        padding: [1, 4],
      });
    } else if (isWanted) {
      badges.push({
        text: '★',
        placement: 'right-top',
        backgroundFill: '#16a34a',
        fill: '#dcfce7',
        fontSize: 9,
        padding: [1, 4],
      });
    }

    const meta: NetworkNodeMeta = {
      kind: 'bond',
      entityId: bond.bondId,
      label: `${bond.name} (${aliveCount})`,
      alive: !isBanned,
      banned: isBanned,
      bondCategory: bond.category,
      isImmune: bond.immuneToBan,
      isWanted,
    };

    nodes.push({
      id,
      type: 'circle',
      data: meta as unknown as Record<string, unknown>,
      style: {
        size: catStyle.size,
        fill: catStyle.fill,
        stroke: catStyle.stroke,
        lineWidth: bond.category === 'core' ? 3.2 : 2.2,
        label: true,
        labelText: `${bond.name} (${aliveCount})`,
        labelFill: catStyle.label,
        labelFontSize: bond.category === 'core' ? 12 : 10,
        labelFontWeight: bond.category === 'core' ? 700 : 600,
        labelFontFamily: FONT_FAMILY,
        labelPlacement: 'center',
        labelMaxWidth: 80,
        badge: badges.length > 0,
        badges,
      },
    });
    includedNodeIds.add(id);
    bondCount += 1;
  }

  // 2. Unit Nodes (visible shop units + any focused/path unit)
  let unitCount = 0;
  const focusedUnitChessId =
    selectedEntity?.kind === 'unit'
      ? bundle.units.find(
          (u) => u.chessId === selectedEntity.id || u.charId === selectedEntity.id,
        )?.chessId
      : undefined;

  for (const unit of bundle.units) {
    // Exclude hidden policy units and disconnected 12 DIY slots from the network canvas
    // so the 142 visible shop units + 26 bond hubs fill the viewport cleanly without outer-rim drift.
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
    const tierColor = TIER_COLORS[unit.tier];
    const tierFill = TIER_FILLS[unit.tier];
    const nodeSize = TIER_SIZES[unit.tier];

    const badges: Array<{
      text: string;
      placement: 'right-top' | 'left-top' | 'right-bottom';
      backgroundFill: string;
      fill: string;
      fontSize: number;
      padding: [number, number];
    }> = [];

    if (isMultiCore) {
      badges.push({
        text: '多',
        placement: 'left-top',
        backgroundFill: '#b45309',
        fill: '#fef3c7',
        fontSize: 8,
        padding: [1, 3],
      });
    }
    if (isStackerCore) {
      badges.push({
        text: '叠',
        placement: 'right-top',
        backgroundFill: '#ea580c',
        fill: '#ffedd5',
        fontSize: 8,
        padding: [1, 3],
      });
    } else if (isGuaranteedAnchor) {
      badges.push({
        text: '必',
        placement: 'right-top',
        backgroundFill: '#ca8a04',
        fill: '#fef9c3',
        fontSize: 8,
        padding: [1, 3],
      });
    }

    const meta: NetworkNodeMeta = {
      kind: 'unit',
      entityId: unit.chessId,
      label: unit.name,
      alive,
      banned: isBanned,
      tier: unit.tier,
      isMultiCore,
      isStackerCore,
      isGuaranteedAnchor,
    };

    nodes.push({
      id,
      type: 'circle',
      data: meta as unknown as Record<string, unknown>,
      style: {
        size: nodeSize,
        fill: tierFill,
        stroke: tierColor,
        lineWidth: isMultiCore ? 3.2 : 2.2,
        label: true,
        labelText: unit.name,
        labelFill: '#e2e8f0',
        labelFontSize: unit.tier >= 5 ? 11 : 10,
        labelFontWeight: unit.tier >= 5 ? 600 : 400,
        labelFontFamily: FONT_FAMILY,
        labelPlacement: 'bottom',
        labelOffsetY: 3,
        badge: badges.length > 0,
        badges,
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

  // 4. Membership Edges (unit -> bond, firstBondId emphasized as retrieval anchor)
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
            lineWidth: isFirstBond ? 2.0 : 0.9,
            opacity: isFirstBond ? 0.72 : 0.35,
          },
        });
      }
    }
  }

  // 5. Transfer Equip Edges (dashed cyan: 变形同构体 + giveBondId)
  let transferEdgeCount = 0;
  if (edgeToggles.transfer) {
    const isomer = bundle.equips.find((e) => e.canGiveBond);
    const isomerNodeId = isomer ? `equip:${isomer.trapId}` : null;

    if (expandedEquips.length > 0) {
      for (const eq of expandedEquips) {
        const eqNodeId = `equip:${eq.trapId}`;
        if (eq.giveBondId) {
          const bondNodeId = `bond:${eq.giveBondId}`;
          const meta: NetworkEdgeMeta = { kind: 'transfer' };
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

      // Connect focused unit directly to isomer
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
    } else {
      // Unfocused overview: show concise transfer potential dashed bridges for key high-tier bond_self/allinrange stackers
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

  // 6. Retrieval Edges (100% guaranteed & >=50% opportunities + active highlightedRetrievalPath)
  let retrievalEdgeCount = 0;
  if (edgeToggles.retrieval || highlightedRetrievalPath) {
    // Active reverse-search path always has highest priority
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

    if (edgeToggles.retrieval) {
      // Deduplicate by anchor->target keeping highest probability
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

      // Prioritize edges touching focused unit, then 100% guaranteed, then highest probability (cap to keep canvas crisp)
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

      for (const item of sorted.slice(0, 28)) {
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

  // 7. Synergy Arcs (orange stacking topology links from real cap_mult/cap_add/extra_stack_pierce/grant_garrison)
  let synergyEdgeCount = 0;
  if (edgeToggles.synergy) {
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
        // e.g. 凛御银灰 filters kjeragShip / skillfulShip
        targets = stackerTargets.filter(
          (t) =>
            t.chessId !== amp.chessId &&
            t.tier >= 5 &&
            t.bondIds.some((bid) => g.filterBondIds!.includes(bid)),
        );
      } else if (g.directionMasks.includes('global_same_bond')) {
        // e.g. 薇薇安娜 boosts all same-bond units globally
        targets = stackerTargets.filter(
          (t) =>
            t.chessId !== amp.chessId &&
            t.tier >= 4 &&
            t.bondIds.some((bid) => amp.bondIds.includes(bid)),
        );
      } else if (g.kind === 'extra_stack_pierce') {
        // e.g. 阿米娅 -> 佩佩 & 华法琳 (classic 四合院 pierce synergy)
        targets = [pepe, warfarin].filter(
          (t): t is UnitDef => Boolean(t && t.chessId !== amp.chessId),
        );
        if (targets.length === 0) {
          targets = stackerTargets.filter((t) => t.tier >= 5).slice(0, 2);
        }
      } else if (g.kind === 'grant_garrison') {
        // e.g. 华法琳 -> 佩佩 and top 5-6 tier skillful/core carries
        targets = stackerTargets
          .filter(
            (t) =>
              t.chessId !== amp.chessId &&
              (t.charId === 'char_4058_pepe' ||
                (t.tier >= 5 && t.bondIds.includes('skillfulShip'))),
          )
          .slice(0, 3);
      } else {
        // e.g. Mon3tr around_8 universal cap_mult
        targets = stackerTargets
          .filter((t) => t.chessId !== amp.chessId && t.tier >= 5)
          .slice(0, 3);
      }

      for (const target of targets.slice(0, 4)) {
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

  // Compute declarative states and attach initial `states` to every node & edge
  const statesById = computeNetworkStates({
    nodes,
    edges,
    selectedEntity,
    highlightedRetrievalPath,
    bundle,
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
