import type {
  BondDef,
  DirectionSlot,
  MechanicsConfig,
  StackingPlacedUnit,
  StackingTopologyRelation,
  StrongholdBundle,
  UnitDef,
  UnitRank,
} from '@weishu/shared-types';
import { DEFAULT_MECHANICS_CONFIG } from '@weishu/core-engine';

export type StackingPresetId = 'siheyuan' | 'warfarin_downgrade' | 'high_spec';

export interface StackingPresetSpec {
  id: StackingPresetId;
  label: string;
  shortDesc: string;
}

export const STACKING_PRESETS: readonly StackingPresetSpec[] = [
  {
    id: 'siheyuan',
    label: '标准四合院',
    shortDesc: '佩佩 + 凛御银灰 + 华法琳 + 阿米娅',
  },
  {
    id: 'warfarin_downgrade',
    label: '白/金华法琳降次对照',
    shortDesc: '白华法琳 + 艾雅法拉 + 金薇薇安娜 + 双金阿米娅 (105 vs 84)',
  },
  {
    id: 'high_spec',
    label: '高配满编',
    shortDesc: '含 Mon3tr + 薇薇安娜 + 变形同构体转职示例',
  },
];

export const DIRECTION_SLOT_LABELS: Record<DirectionSlot, string> = {
  front_1: '前1格 (front_1)',
  back_1: '后1格 (back_1)',
  around_8: '周围8格 (around_8)',
  global_same_bond: '全局同盟约 (global_same_bond)',
  self: '自身 (self)',
  ally_all: '全体友方 (ally_all)',
};

export const EDITABLE_DIRECTION_SLOTS: readonly DirectionSlot[] = [
  'front_1',
  'back_1',
  'around_8',
];

export interface BuiltPresetResult {
  units: StackingPlacedUnit[];
  relations: StackingTopologyRelation[];
  missingNames: string[];
}

export function findUnitByName(bundle: StrongholdBundle, name: string): UnitDef | undefined {
  return (
    bundle.units.find((u) => u.name === name && !u.isDiySlot) ??
    bundle.units.find((u) => u.name === name)
  );
}

export function findUnitByIdOrCharId(
  bundle: StrongholdBundle,
  id: string,
): UnitDef | undefined {
  return bundle.units.find((u) => u.chessId === id || u.charId === id);
}

export function getTransferableBonds(bundle: StrongholdBundle): BondDef[] {
  return bundle.bonds.filter((b) => Boolean(b.transferEquipId) && !b.noStack);
}

export function createPlacedUnit(
  unit: UnitDef,
  instanceId: string,
  options?: {
    rank?: UnitRank;
    hasIsomer?: boolean;
    transferBondIds?: string[];
  },
): StackingPlacedUnit {
  return {
    instanceId,
    unit,
    rank: options?.rank ?? 'normal',
    hasIsomer: options?.hasIsomer ?? false,
    transferBondIds: options?.transferBondIds ?? [],
  };
}

export function buildStackingPreset(
  bundle: StrongholdBundle,
  presetId: StackingPresetId,
  createId: () => string,
): BuiltPresetResult {
  const units: StackingPlacedUnit[] = [];
  const relations: StackingTopologyRelation[] = [];
  const missingNames: string[] = [];

  const pick = (name: string, rank: UnitRank = 'normal', opts?: { hasIsomer?: boolean; transferBondIds?: string[] }) => {
    const unit = findUnitByName(bundle, name);
    if (!unit) {
      missingNames.push(name);
      return undefined;
    }
    const placed = createPlacedUnit(unit, createId(), {
      rank,
      hasIsomer: opts?.hasIsomer,
      transferBondIds: opts?.transferBondIds,
    });
    units.push(placed);
    return placed;
  };

  if (presetId === 'siheyuan') {
    const pepe = pick('佩佩', 'normal');
    const silverash = pick('凛御银灰', 'normal');
    const warfarin = pick('华法琳', 'normal');
    const amiya = pick('阿米娅', 'elite');

    if (pepe && silverash) {
      relations.push({
        fromInstanceId: pepe.instanceId,
        toInstanceId: silverash.instanceId,
        slot: 'back_1',
      });
      relations.push({
        fromInstanceId: silverash.instanceId,
        toInstanceId: pepe.instanceId,
        slot: 'front_1',
      });
    }
    if (warfarin && pepe) {
      relations.push({
        fromInstanceId: warfarin.instanceId,
        toInstanceId: pepe.instanceId,
        slot: 'front_1',
      });
    }
    if (amiya && pepe) {
      relations.push({
        fromInstanceId: amiya.instanceId,
        toInstanceId: pepe.instanceId,
        slot: 'front_1',
      });
    }
  } else if (presetId === 'warfarin_downgrade') {
    // Receiver shares 奥术 (arcaneShip, active threshold 2) with Viviana so:
    // 1) arcaneShip activates automatically (艾雅法拉 + 薇薇安娜 = 2)
    // 2) Viviana's global_same_bond (+14 cap_add) applies to 艾雅法拉
    // 3) Warfarin (normal) grants garrison_143_a (delta=1, cap=7) to 艾雅法拉 (front_1)
    // 4) Dual elite Amiya (front_1 -> 艾雅法拉) add extra_stack_pierce +2 + +2 = +4/trigger
    // Result: Normal = (7+14) + 21*4 = 105 vs Elite = (14+14) + 14*4 = 84 (net loss 21!)
    const receiver = pick('艾雅法拉', 'normal');
    const warfarin = pick('华法琳', 'normal');
    const viviana = pick('薇薇安娜', 'elite');
    const amiya1 = pick('阿米娅', 'elite');
    const amiya2 = pick('阿米娅', 'elite');

    if (warfarin && receiver) {
      relations.push({
        fromInstanceId: warfarin.instanceId,
        toInstanceId: receiver.instanceId,
        slot: 'front_1',
      });
    }
    if (amiya1 && receiver) {
      relations.push({
        fromInstanceId: amiya1.instanceId,
        toInstanceId: receiver.instanceId,
        slot: 'front_1',
      });
    }
    if (amiya2 && receiver) {
      relations.push({
        fromInstanceId: amiya2.instanceId,
        toInstanceId: receiver.instanceId,
        slot: 'front_1',
      });
    }
    void viviana;
  } else {
    // high_spec: Pepe transfers 奥术 (arcaneShip) via 变形同构体 so:
    // - Pepe keeps firstBondId='sargonShip' (转职不改第一盟约) while gaining arcaneShip
    // - Viviana (global_same_bond, +14 cap_add) automatically buffs Pepe & activates arcaneShip (2/2)
    // - SilverAsh (+1.5 cap_mult) + Mon3tr (+0.6 cap_mult) both multiply Pepe's cap
    // - Warfarin grants garrison_143_a to Pepe; Amiya adds +2 extra pierce to Pepe
    const transferable = getTransferableBonds(bundle);
    const pepeUnit = findUnitByName(bundle, '佩佩');
    const pepeOrigBonds = new Set(pepeUnit?.bondIds ?? []);
    const sampleTransferBondId =
      transferable.find((b) => b.bondId === 'arcaneShip' && !pepeOrigBonds.has(b.bondId))?.bondId ??
      transferable.find((b) => !pepeOrigBonds.has(b.bondId))?.bondId;

    const pepe = pick('佩佩', 'elite', {
      hasIsomer: Boolean(sampleTransferBondId),
      transferBondIds: sampleTransferBondId ? [sampleTransferBondId] : [],
    });
    const silverash = pick('凛御银灰', 'elite');
    const warfarin = pick('华法琳', 'normal');
    const mon3tr = pick('Mon3tr', 'elite');
    const viviana = pick('薇薇安娜', 'elite');
    const amiya = pick('阿米娅', 'elite');

    if (pepe && silverash) {
      relations.push({
        fromInstanceId: pepe.instanceId,
        toInstanceId: silverash.instanceId,
        slot: 'back_1',
      });
      relations.push({
        fromInstanceId: silverash.instanceId,
        toInstanceId: pepe.instanceId,
        slot: 'front_1',
      });
    }
    if (warfarin && pepe) {
      relations.push({
        fromInstanceId: warfarin.instanceId,
        toInstanceId: pepe.instanceId,
        slot: 'front_1',
      });
    }
    if (mon3tr && pepe) {
      relations.push({
        fromInstanceId: mon3tr.instanceId,
        toInstanceId: pepe.instanceId,
        slot: 'around_8',
      });
    }
    if (mon3tr && silverash) {
      relations.push({
        fromInstanceId: mon3tr.instanceId,
        toInstanceId: silverash.instanceId,
        slot: 'around_8',
      });
    }
    if (amiya && pepe) {
      relations.push({
        fromInstanceId: amiya.instanceId,
        toInstanceId: pepe.instanceId,
        slot: 'front_1',
      });
    }
    void viviana;
  }

  return { units, relations, missingNames };
}

/**
 * Resolves externally imported unit IDs (charId or chessId) into placed stacking units
 * and infers sensible directional topology links when classic support/stacker pairs are present.
 */
export function buildImportedStackingSetup(
  bundle: StrongholdBundle,
  unitIds: readonly string[],
  createId: () => string,
): BuiltPresetResult {
  const units: StackingPlacedUnit[] = [];
  const relations: StackingTopologyRelation[] = [];
  const missingNames: string[] = [];

  for (const id of unitIds) {
    const unit = findUnitByIdOrCharId(bundle, id);
    if (!unit) {
      missingNames.push(id);
      continue;
    }
    units.push(createPlacedUnit(unit, createId(), { rank: 'normal' }));
  }

  if (units.length >= 2) {
    // Pick a primary stacking receiver (prefer a unit with native bond_self/bond_by_id stacking)
    const primaryReceiver =
      units.find((p) =>
        p.unit.garrisons.normal.some((g) => g.kind === 'bond_self' || g.kind === 'bond_by_id'),
      ) ?? units[0]!;

    const pushRel = (fromId: string, toId: string, slot: DirectionSlot) => {
      if (fromId === toId) return;
      if (relations.some((r) => r.fromInstanceId === fromId && r.toInstanceId === toId && r.slot === slot)) {
        return;
      }
      relations.push({ fromInstanceId: fromId, toInstanceId: toId, slot });
    };

    for (const placed of units) {
      const garrisons = placed.unit.garrisons[placed.rank];
      for (const g of garrisons) {
        if (
          (g.kind === 'grant_garrison' || g.kind === 'extra_stack_pierce' || g.kind === 'cap_mult') &&
          g.directionMasks.includes('front_1')
        ) {
          const target =
            placed.instanceId === primaryReceiver.instanceId
              ? units.find((u) => u.instanceId !== placed.instanceId)
              : primaryReceiver;
          if (target) {
            pushRel(placed.instanceId, target.instanceId, 'front_1');
          }
        } else if (g.kind === 'cap_mult' && g.directionMasks.includes('around_8')) {
          for (const target of units) {
            if (target.instanceId !== placed.instanceId) {
              pushRel(placed.instanceId, target.instanceId, 'around_8');
            }
          }
        } else if (g.kind === 'bond_allinrange' && g.directionMasks.includes('back_1')) {
          const backTarget =
            units.find(
              (u) =>
                u.instanceId !== placed.instanceId &&
                u.unit.garrisons[u.rank].some((ug) => ug.kind === 'cap_mult' && ug.directionMasks.includes('front_1')),
            ) ?? units.find((u) => u.instanceId !== placed.instanceId);
          if (backTarget) {
            pushRel(placed.instanceId, backTarget.instanceId, 'back_1');
          }
        }
      }
    }
  }

  return { units, relations, missingNames };
}

export function createInitialMechanicsConfig(bundle: StrongholdBundle): MechanicsConfig {
  return {
    ...DEFAULT_MECHANICS_CONFIG,
    ...bundle.mechanicsConfig,
  };
}
