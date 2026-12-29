import type {
  ArchetypeCard,
  BanSimulationResult,
  BondDef,
  EquipDef,
  ForwardRadarResult,
  ModeDef,
  RetrievalOpportunity,
  StrongholdBundle,
  UnitDef,
  UnitTier,
} from '@weishu/shared-types';
import type { SelectedEntity } from '../panels/contracts';
import type { StrongholdState } from './useStrongholdStore';

export function selectCoreBonds(bundle: StrongholdBundle): BondDef[] {
  return bundle.bonds
    .filter((b) => b.category === 'core')
    .sort((a, b) => a.identifier - b.identifier);
}

export function selectSubCombatBonds(bundle: StrongholdBundle): BondDef[] {
  return bundle.bonds.filter((b) => b.category === 'sub_combat');
}

export function selectSubBenchBonds(bundle: StrongholdBundle): BondDef[] {
  return bundle.bonds.filter((b) => b.category === 'sub_bench');
}

export function selectSubBonds(bundle: StrongholdBundle): BondDef[] {
  return bundle.bonds.filter(
    (b) => b.category === 'sub_combat' || b.category === 'sub_bench',
  );
}

export function selectSpecialBonds(bundle: StrongholdBundle): BondDef[] {
  return bundle.bonds.filter((b) => b.category === 'special');
}

export function selectActiveMode(
  bundle: StrongholdBundle,
  selectedModeId: string,
): ModeDef | undefined {
  return bundle.modes.find((m) => m.modeId === selectedModeId);
}

export function selectBondById(
  bundle: StrongholdBundle,
  bondId: string,
): BondDef | undefined {
  return bundle.bonds.find((b) => b.bondId === bondId);
}

export function selectUnitById(
  bundle: StrongholdBundle,
  unitId: string,
): UnitDef | undefined {
  return bundle.units.find((u) => u.chessId === unitId || u.charId === unitId);
}

export function selectEquipById(
  bundle: StrongholdBundle,
  trapId: string,
): EquipDef | undefined {
  return bundle.equips.find((e) => e.trapId === trapId);
}

export function selectArchetypeById(
  bundle: StrongholdBundle,
  archetypeId: string,
): ArchetypeCard | undefined {
  return bundle.archetypes.find((a) => a.archetypeId === archetypeId);
}

/**
 * Indexes transfer equips (`giveBondId` set) by their target bondId.
 */
export function selectTransferEquipsByBond(
  bundle: StrongholdBundle,
): Record<string, EquipDef[]> {
  const map: Record<string, EquipDef[]> = {};
  for (const equip of bundle.equips) {
    if (!equip.giveBondId) continue;
    const list = map[equip.giveBondId];
    if (list) {
      list.push(equip);
    } else {
      map[equip.giveBondId] = [equip];
    }
  }
  return map;
}

/**
 * Returns the isomer equip (`canGiveBond === true`, i.e., 变形同构体).
 */
export function selectIsomerEquip(bundle: StrongholdBundle): EquipDef | undefined {
  return bundle.equips.find((e) => e.canGiveBond);
}

export function selectGuaranteedOpportunities(
  forwardRadar: ForwardRadarResult,
  level?: UnitTier,
): RetrievalOpportunity[] {
  if (!level) return forwardRadar.guaranteed;
  return forwardRadar.guaranteed.filter((opp) => opp.shopLevelL <= level);
}

export interface BanHeaderSummary {
  totalEffectiveBans: number;
  bannedCoreCount: number;
  bannedSubCount: number;
  aliveVisibleUnits: number;
  totalVisibleUnits: number;
  compressionPct: number;
  guaranteedHitCount: number;
}

export function selectBanHeaderSummary(
  banResult: BanSimulationResult,
  forwardRadar: ForwardRadarResult,
): BanHeaderSummary {
  return {
    totalEffectiveBans: banResult.effectiveBannedBondIds.length,
    bannedCoreCount: banResult.bannedCoreBondIds.length,
    bannedSubCount: banResult.bannedSubBondIds.length,
    aliveVisibleUnits: banResult.aliveVisibleShopUnits,
    totalVisibleUnits: banResult.totalVisibleShopUnits,
    compressionPct: Math.round(banResult.overallCompressionRate * 1000) / 10,
    guaranteedHitCount: forwardRadar.guaranteed.length,
  };
}

export type ResolvedSelectedEntity =
  | { kind: 'bond'; bond: BondDef }
  | { kind: 'unit'; unit: UnitDef }
  | { kind: 'equip'; equip: EquipDef }
  | { kind: 'archetype'; archetype: ArchetypeCard }
  | null;

export function selectResolvedEntity(
  bundle: StrongholdBundle,
  selectedEntity: SelectedEntity | null,
): ResolvedSelectedEntity {
  if (!selectedEntity) return null;
  switch (selectedEntity.kind) {
    case 'bond': {
      const bond = selectBondById(bundle, selectedEntity.id);
      return bond ? { kind: 'bond', bond } : null;
    }
    case 'unit': {
      const unit = selectUnitById(bundle, selectedEntity.id);
      return unit ? { kind: 'unit', unit } : null;
    }
    case 'equip': {
      const equip = selectEquipById(bundle, selectedEntity.id);
      return equip ? { kind: 'equip', equip } : null;
    }
    case 'archetype': {
      const archetype = selectArchetypeById(bundle, selectedEntity.id);
      return archetype ? { kind: 'archetype', archetype } : null;
    }
  }
}

/**
 * Convenience Zustand selector for resolved entity from full store state.
 */
export function selectCurrentEntityFromState(
  state: Pick<StrongholdState, 'bundle' | 'selectedEntity'>,
): ResolvedSelectedEntity {
  return selectResolvedEntity(state.bundle, state.selectedEntity);
}
