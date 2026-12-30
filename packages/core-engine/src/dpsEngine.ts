import { MAX_BOND_STACKS } from './bondFormulaEngine.js';
import type {
  BondDef,
  DpsCalculationInput,
  DpsCalculationResult,
  DpsContributionItem,
  EquipDef,
} from '@weishu/shared-types';

const FPS = 30;
const MIN_ASPD = 20;
const MAX_ASPD = 600;
const SCRATCH_FLOOR_RATIO = 0.05;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function sum(values: readonly number[]): number {
  let total = 0;
  for (const v of values) {
    total += v;
  }
  return total;
}

function product(values: readonly number[]): number {
  let acc = 1;
  for (const v of values) {
    acc *= v;
  }
  return acc;
}

function productComplement(pcts: readonly number[]): number {
  let acc = 1;
  for (const p of pcts) {
    acc *= 1 - clamp(p, 0, 1);
  }
  return acc;
}

/**
 * Compute 30fps attack interval frames and actual interval in seconds (§4.3.4).
 *   F_atk = round((T_base * 30) / (clamp(100 + ASPD_bonus, 20, 600) / 100))
 *   T_actual = F_atk / 30
 */
export function calculateAttackFrames(
  baseAttackTime: number,
  totalAspdBonus: number,
): {
  effectiveAspd: number;
  attackFrames: number;
  actualAttackInterval: number;
  aspdToNextFrame: number | null;
} {
  const effectiveAspd = clamp(100 + totalAspdBonus, MIN_ASPD, MAX_ASPD);
  const baseFrames = baseAttackTime * FPS;
  const attackFrames = Math.max(1, Math.round(baseFrames / (effectiveAspd / 100)));
  const actualAttackInterval = attackFrames / FPS;

  let aspdToNextFrame: number | null = null;
  if (attackFrames > 1 && effectiveAspd < MAX_ASPD) {
    // Target: round(baseFrames / (A / 100)) <= attackFrames - 1
    // Since Math.round(x) rounds x >= n - 0.5 up to n, we need baseFrames / (A / 100) < attackFrames - 0.5
    const threshold = attackFrames - 0.5;
    if (threshold > 0) {
      const minAspdFloat = (baseFrames * 100) / threshold;
      let candidate = Math.ceil(minAspdFloat);
      // Verify exact rounding in case of boundary equality
      while (
        candidate <= MAX_ASPD &&
        Math.round(baseFrames / (candidate / 100)) >= attackFrames
      ) {
        candidate += 1;
      }
      if (candidate <= MAX_ASPD && candidate > effectiveAspd) {
        aspdToNextFrame = candidate - effectiveAspd;
      }
    }
  }

  return {
    effectiveAspd,
    attackFrames,
    actualAttackInterval,
    aspdToNextFrame,
  };
}

/**
 * Pure deterministic Stronghold DPS multiplier engine (§4.3).
 * Implements:
 * 1. Four-stage panel ATK formula
 * 2. Strict 4-step DEF shred/penetration & RES shred/penetration order
 * 3. Independent damage multipliers & 5% scratch floor
 * 4. 30fps attack speed frame rounding + next-frame ASPD breakpoint
 * 5. Direct injection of Stronghold bond stack formulas & EquipDef buff lists
 */
export function calculateDps(input: DpsCalculationInput): DpsCalculationResult {
  const directAdd = [...(input.directAdd ?? [])];
  const directMult = [...(input.directMult ?? [])];
  const finalAdd = [...(input.finalAdd ?? [])];
  const finalMult = [...(input.finalMult ?? [])];
  const aspdBonus = [...(input.aspdBonus ?? [])];

  const defShredFlat = [...(input.defShredFlat ?? [])];
  const defShredPct = [...(input.defShredPct ?? [])];
  const defIgnoreFlat = [...(input.defIgnoreFlat ?? [])];
  const defIgnorePct = [...(input.defIgnorePct ?? [])];

  const resShredFlat = [...(input.resShredFlat ?? [])];
  const resShredPct = [...(input.resShredPct ?? [])];
  const resIgnoreFlat = [...(input.resIgnoreFlat ?? [])];
  const resIgnorePct = [...(input.resIgnorePct ?? [])];

  const indepDmg = [...(input.indepDmgMultipliers ?? [])];
  const trueIndepDmg =
    input.trueIndepDmgMultipliers !== undefined
      ? [...input.trueIndepDmgMultipliers]
      : [...indepDmg];

  const contributions: DpsContributionItem[] = [];

  // 1. Inject Stronghold bond stack formulas (e.g., atk_base + stack * atk_per_stack)
  const bondMap = new Map<string, BondDef>();
  if (input.bundle) {
    for (const b of input.bundle.bonds) {
      bondMap.set(b.bondId, b);
    }
  }

  for (const bondEntry of input.bondStacks ?? []) {
    const bondDef = bondMap.get(bondEntry.bondId);
    const bb = bondEntry.blackboard ?? bondDef?.buffBlackboard ?? {};
    const label = bondEntry.bondName ?? bondDef?.name ?? bondEntry.bondId;
    const stacks = Math.min(MAX_BOND_STACKS, Math.max(0, bondEntry.stacks));

    // ATK scaling: (atk_base | base_atk) + stacks * atk_per_stack
    const atkBaseVal = bb['atk_base'] ?? bb['base_atk'];
    if (atkBaseVal !== undefined || bb['atk_per_stack'] !== undefined) {
      const atkVal = (atkBaseVal ?? 0) + stacks * (bb['atk_per_stack'] ?? 0);
      if (bondEntry.atkSlot === 'atk_final_mult') {
        finalMult.push(1 + atkVal);
        contributions.push({
          source: `盟约:${label}(${stacks}层)`,
          slot: 'atk_final_mult',
          value: 1 + atkVal,
        });
      } else {
        directMult.push(atkVal);
        contributions.push({
          source: `盟约:${label}(${stacks}层)`,
          slot: 'atk_direct_mult',
          value: atkVal,
        });
      }
    }

    // ASPD scaling: (aspd_base | base_attack_speed) + stacks * (aspd_per_stack | attack_speed_per_stack)
    const aspdBaseVal = bb['aspd_base'] ?? bb['base_attack_speed'];
    const aspdPerStackVal = bb['aspd_per_stack'] ?? bb['attack_speed_per_stack'];
    if (aspdBaseVal !== undefined || aspdPerStackVal !== undefined) {
      const aspdVal = (aspdBaseVal ?? 0) + stacks * (aspdPerStackVal ?? 0);
      aspdBonus.push(aspdVal);
      contributions.push({
        source: `盟约:${label}(${stacks}层)`,
        slot: 'aspd',
        value: aspdVal,
      });
    }

    // Independent DMG multiplier scaling:
    // - indep_dmg_base + stacks * indep_dmg_per_stack
    // - dmg_base + stacks * dmg_per_stack
    // - base_damage_scale + stacks * damage_scale_per_stack (official act3autochess keys)
    if (
      bb['indep_dmg_base'] !== undefined ||
      bb['indep_dmg_per_stack'] !== undefined
    ) {
      const mult =
        (bb['indep_dmg_base'] ?? 1) + stacks * (bb['indep_dmg_per_stack'] ?? 0);
      indepDmg.push(mult);
      contributions.push({
        source: `盟约:${label}(${stacks}层)`,
        slot: 'indep_dmg',
        value: mult,
      });
    } else if (bb['dmg_base'] !== undefined || bb['dmg_per_stack'] !== undefined) {
      const raw = (bb['dmg_base'] ?? 0) + stacks * (bb['dmg_per_stack'] ?? 0);
      const mult = (bb['dmg_base'] ?? 0) >= 1 ? raw : 1 + raw;
      indepDmg.push(mult);
      contributions.push({
        source: `盟约:${label}(${stacks}层)`,
        slot: 'indep_dmg',
        value: mult,
      });
    } else if (
      bb['base_damage_scale'] !== undefined ||
      bb['damage_scale_per_stack'] !== undefined
    ) {
      const base = bb['base_damage_scale'] ?? 1;
      const perStack = bb['damage_scale_per_stack'] ?? 0;
      const mult = base >= 1 ? base + stacks * perStack : 1 + base + stacks * perStack;
      indepDmg.push(mult);
      contributions.push({
        source: `盟约:${label}(${stacks}层)`,
        slot: 'indep_dmg',
        value: mult,
      });
    }

    // Defense / Resistance shred scaling if present in blackboard
    if (bb['def_shred_pct_base'] !== undefined || bb['def_shred_pct_per_stack'] !== undefined) {
      const pct =
        (bb['def_shred_pct_base'] ?? 0) + stacks * (bb['def_shred_pct_per_stack'] ?? 0);
      defShredPct.push(pct);
      contributions.push({
        source: `盟约:${label}(${stacks}层)`,
        slot: 'def_shred_pct',
        value: pct,
      });
    }
    if (bb['res_shred_pct_base'] !== undefined || bb['res_shred_pct_per_stack'] !== undefined) {
      const pct =
        (bb['res_shred_pct_base'] ?? 0) + stacks * (bb['res_shred_pct_per_stack'] ?? 0);
      resShredPct.push(pct);
      contributions.push({
        source: `盟约:${label}(${stacks}层)`,
        slot: 'res_shred_pct',
        value: pct,
      });
    }
  }

  // 2. Inject EquipDef buffEffects
  const injectEquip = (equip: EquipDef, isElite: boolean) => {
    for (const eff of equip.buffEffects) {
      const val = isElite && eff.eliteValue !== undefined ? eff.eliteValue : eff.value;
      const source = `装备:${equip.name}${isElite ? '(进阶)' : ''}`;
      switch (eff.stat) {
        case 'atk_direct_add':
          directAdd.push(val);
          contributions.push({ source, slot: eff.stat, value: val });
          break;
        case 'atk_direct_mult':
          directMult.push(val);
          contributions.push({ source, slot: eff.stat, value: val });
          break;
        case 'atk_final_add':
          finalAdd.push(val);
          contributions.push({ source, slot: eff.stat, value: val });
          break;
        case 'atk_final_mult': {
          // Equip buff value like 0.3 means +30% (×1.3); values >= 1 are already multipliers.
          const factor = val >= 1 ? val : 1 + val;
          finalMult.push(factor);
          contributions.push({ source, slot: eff.stat, value: factor });
          break;
        }
        case 'aspd':
          aspdBonus.push(val);
          contributions.push({ source, slot: eff.stat, value: val });
          break;
        case 'def_shred_flat':
          defShredFlat.push(val);
          contributions.push({ source, slot: eff.stat, value: val });
          break;
        case 'def_shred_pct':
          defShredPct.push(val);
          contributions.push({ source, slot: eff.stat, value: val });
          break;
        case 'def_ignore_flat':
          defIgnoreFlat.push(val);
          contributions.push({ source, slot: eff.stat, value: val });
          break;
        case 'def_ignore_pct':
          defIgnorePct.push(val);
          contributions.push({ source, slot: eff.stat, value: val });
          break;
        case 'res_shred_flat':
          resShredFlat.push(val);
          contributions.push({ source, slot: eff.stat, value: val });
          break;
        case 'res_shred_pct':
          resShredPct.push(val);
          contributions.push({ source, slot: eff.stat, value: val });
          break;
        case 'res_ignore_flat':
          resIgnoreFlat.push(val);
          contributions.push({ source, slot: eff.stat, value: val });
          break;
        case 'res_ignore_pct':
          resIgnorePct.push(val);
          contributions.push({ source, slot: eff.stat, value: val });
          break;
        case 'indep_dmg': {
          const factor = val >= 1 ? val : 1 + val;
          indepDmg.push(factor);
          if (input.trueIndepDmgMultipliers === undefined) {
            trueIndepDmg.push(factor);
          }
          contributions.push({ source, slot: eff.stat, value: factor });
          break;
        }
      }
    }
  };

  for (const entry of input.equips ?? []) {
    injectEquip(entry.equip, entry.isElite === true);
  }

  // 3. Four-stage panel ATK (§4.3.1)
  const afterDirectAdd = input.baseAtk + sum(directAdd);
  const directMultFactor = 1 + sum(directMult);
  const afterDirectMult = afterDirectAdd * directMultFactor;
  const afterFinalAdd = afterDirectMult + sum(finalAdd);
  const finalMultProduct = product(finalMult);
  const atkPanel = Math.max(0, afterFinalAdd * finalMultProduct);

  // 4. DEF & RES 4-step resolution (§4.3.2):
  //    flat shred -> pct shred -> flat ignore -> pct ignore
  const defAfterFlatShred = input.enemyDef - sum(defShredFlat);
  const defAfterPctShred = defAfterFlatShred * productComplement(defShredPct);
  const defAfterFlatIgnore = Math.max(0, defAfterPctShred - sum(defIgnoreFlat));
  const effectiveDef = Math.max(0, defAfterFlatIgnore * productComplement(defIgnorePct));

  const resAfterFlatShred = input.enemyRes - sum(resShredFlat);
  const resAfterPctShred = resAfterFlatShred * productComplement(resShredPct);
  const resAfterFlatIgnore = clamp(resAfterPctShred - sum(resIgnoreFlat), 0, 100);
  const effectiveRes = clamp(resAfterFlatIgnore * productComplement(resIgnorePct), 0, 100);

  // 5. Single hit damage & 5% scratch floor (§4.3.3)
  const skillMultiplier = input.skillMultiplier ?? 1;
  const hitsPerAttack = input.hitsPerAttack ?? 1;
  const rawHit = atkPanel * skillMultiplier;
  const indepDmgProduct =
    input.damageType === 'TRUE' ? product(trueIndepDmg) : product(indepDmg);

  let damagePerHit: number;
  let isScratchFloor = false;

  switch (input.damageType) {
    case 'PHYS': {
      const floorHit = SCRATCH_FLOOR_RATIO * rawHit;
      const mitigated = (rawHit - effectiveDef) * indepDmgProduct;
      if (mitigated < floorHit) {
        damagePerHit = floorHit;
        isScratchFloor = true;
      } else {
        damagePerHit = mitigated;
      }
      break;
    }
    case 'ARTS': {
      const floorHit = SCRATCH_FLOOR_RATIO * rawHit;
      const mitigated = rawHit * (1 - effectiveRes / 100) * indepDmgProduct;
      if (mitigated < floorHit) {
        damagePerHit = floorHit;
        isScratchFloor = true;
      } else {
        damagePerHit = mitigated;
      }
      break;
    }
    case 'TRUE': {
      damagePerHit = rawHit * indepDmgProduct;
      break;
    }
    case 'ELEMENTAL': {
      damagePerHit = rawHit * indepDmgProduct;
      break;
    }
  }

  // 6. 30fps attack interval & DPS (§4.3.4)
  const totalAspdBonus = sum(aspdBonus);
  const frameInfo = calculateAttackFrames(input.baseAttackTime, totalAspdBonus);
  const dps = (damagePerHit * hitsPerAttack) / frameInfo.actualAttackInterval;

  return {
    atkPanel,
    atkStages: {
      baseAtk: input.baseAtk,
      afterDirectAdd,
      directMultFactor,
      afterDirectMult,
      afterFinalAdd,
      finalMultProduct,
      finalPanelAtk: atkPanel,
    },
    defenseResolution: {
      enemyDef: input.enemyDef,
      afterFlatShred: defAfterFlatShred,
      afterPctShred: defAfterPctShred,
      afterFlatIgnore: defAfterFlatIgnore,
      effectiveDef,
    },
    resistanceResolution: {
      enemyRes: input.enemyRes,
      afterFlatShred: resAfterFlatShred,
      afterPctShred: resAfterPctShred,
      afterFlatIgnore: resAfterFlatIgnore,
      effectiveRes,
    },
    skillMultiplier,
    indepDmgProduct,
    rawHit,
    damagePerHit,
    isScratchFloor,
    hitsPerAttack,
    effectiveAspd: frameInfo.effectiveAspd,
    attackFrames: frameInfo.attackFrames,
    actualAttackInterval: frameInfo.actualAttackInterval,
    aspdToNextFrame: frameInfo.aspdToNextFrame,
    dps,
    contributions,
  };
}

/**
 * Evaluate DPS across a sweep of enemy DEF or RES values (useful for charts & marginal comparisons).
 */
export function calculateDpsCurve(
  baseInput: DpsCalculationInput,
  axis: 'enemyDef' | 'enemyRes',
  values: readonly number[],
): Array<{ value: number; dps: number; damagePerHit: number; isScratchFloor: boolean }> {
  return values.map((v) => {
    const res = calculateDps({ ...baseInput, [axis]: v });
    return {
      value: v,
      dps: res.dps,
      damagePerHit: res.damagePerHit,
      isScratchFloor: res.isScratchFloor,
    };
  });
}
