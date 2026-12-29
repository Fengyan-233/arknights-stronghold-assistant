import type {
  BondDef,
  DamageType,
  EquipDef,
} from '@weishu/shared-types';

export const DAMAGE_TYPE_OPTIONS: ReadonlyArray<{ value: DamageType; label: string }> = [
  { value: 'PHYS', label: '物理 (PHYS)' },
  { value: 'ARTS', label: '法术 (ARTS)' },
  { value: 'TRUE', label: '真实 (TRUE)' },
  { value: 'ELEMENTAL', label: '元素 (ELEM)' },
];

export const DEFAULT_DEF_SWEEP = [0, 300, 600, 1000, 1500, 2000, 3000] as const;
export const DEFAULT_RES_SWEEP = [0, 20, 40, 60, 75, 90] as const;

export function parseNumberList(raw: string): number[] {
  if (!raw.trim()) return [];
  return raw
    .split(/[\s,，]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map((s) => Number(s))
    .filter((n) => Number.isFinite(n));
}

export function safeFinite(val: number, fallback = 0): number {
  return Number.isFinite(val) ? val : fallback;
}

export function parseSafeNumber(
  raw: string,
  fallback: number,
  min = -Infinity,
  max = Infinity,
): number {
  const trimmed = raw.trim();
  if (!trimmed) return Math.min(max, Math.max(min, fallback));
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return Math.min(max, Math.max(min, fallback));
  return Math.min(max, Math.max(min, parsed));
}

export function getBondBuffSummary(bond: BondDef): string {
  const bb = bond.buffBlackboard;
  const parts: string[] = [];
  const atkBase = bb['atk_base'] ?? bb['base_atk'];
  if (atkBase !== undefined || bb['atk_per_stack'] !== undefined) {
    parts.push(`ATK ${atkBase ?? 0}+${bb['atk_per_stack'] ?? 0}/层`);
  }
  const aspdBase = bb['aspd_base'] ?? bb['base_attack_speed'];
  const aspdPer = bb['aspd_per_stack'] ?? bb['attack_speed_per_stack'];
  if (aspdBase !== undefined || aspdPer !== undefined) {
    parts.push(`攻速 ${aspdBase ?? 0}+${aspdPer ?? 0}/层`);
  }
  if (bb['indep_dmg_base'] !== undefined || bb['indep_dmg_per_stack'] !== undefined) {
    parts.push(`独立增伤 ${bb['indep_dmg_base'] ?? 1}+${bb['indep_dmg_per_stack'] ?? 0}/层`);
  } else if (bb['dmg_base'] !== undefined || bb['dmg_per_stack'] !== undefined) {
    parts.push(`增伤 ${bb['dmg_base'] ?? 0}+${bb['dmg_per_stack'] ?? 0}/层`);
  } else if (bb['base_damage_scale'] !== undefined || bb['damage_scale_per_stack'] !== undefined) {
    parts.push(`增伤 ${bb['base_damage_scale'] ?? 1}+${bb['damage_scale_per_stack'] ?? 0}/层`);
  }
  if (bb['def_shred_pct_base'] !== undefined || bb['def_shred_pct_per_stack'] !== undefined) {
    parts.push(`破甲% ${bb['def_shred_pct_base'] ?? 0}+${bb['def_shred_pct_per_stack'] ?? 0}/层`);
  }
  if (bb['res_shred_pct_base'] !== undefined || bb['res_shred_pct_per_stack'] !== undefined) {
    parts.push(`法穿% ${bb['res_shred_pct_base'] ?? 0}+${bb['res_shred_pct_per_stack'] ?? 0}/层`);
  }
  return parts.length > 0 ? parts.join(' · ') : '无直接攻击面板词条';
}

export function hasBuffEffects(equip: EquipDef): boolean {
  return equip.buffEffects.length > 0;
}

export function bondHasDpsScaling(bond: BondDef): boolean {
  const bb = bond.buffBlackboard;
  return (
    bb['atk_base'] !== undefined ||
    bb['base_atk'] !== undefined ||
    bb['atk_per_stack'] !== undefined ||
    bb['aspd_base'] !== undefined ||
    bb['base_attack_speed'] !== undefined ||
    bb['aspd_per_stack'] !== undefined ||
    bb['attack_speed_per_stack'] !== undefined ||
    bb['indep_dmg_base'] !== undefined ||
    bb['indep_dmg_per_stack'] !== undefined ||
    bb['dmg_base'] !== undefined ||
    bb['dmg_per_stack'] !== undefined ||
    bb['base_damage_scale'] !== undefined ||
    bb['damage_scale_per_stack'] !== undefined ||
    bb['def_shred_pct_base'] !== undefined ||
    bb['def_shred_pct_per_stack'] !== undefined ||
    bb['res_shred_pct_base'] !== undefined ||
    bb['res_shred_pct_per_stack'] !== undefined
  );
}

export function formatPct(val: number): string {
  return `${(val * 100).toFixed(1)}%`;
}
