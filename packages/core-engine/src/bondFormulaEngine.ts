import type {
  BondDef,
  BondEvaluatedParam,
  BondFormulaEvaluationResult,
  BondFormulaParam,
  GarrisonDef,
  UnitDef,
  UnitMechanicsCompatibility,
} from '@weishu/shared-types';

export const MAX_BOND_STACKS = 999;

const PLACEHOLDER_REGEX = /\{(\d+)(?::([^}]+))?\}/g;
const FALLBACK_PAIR_REGEX =
  /(-?\d+(?:\.\d+)?)(%?)\(\s*([+-]?\d+(?:\.\d+)?)(%?)\s*\/\s*层\s*\)/g;

const ECON_KEYWORDS = [
  '资金',
  '免费刷新',
  '特殊刷新',
  '特殊招募',
  '盟约之币',
  '购买价格为1',
  '售出价格',
  '拟态物质',
];

function formatNumber(val: number, maxDecimals: number): string {
  if (Math.abs(val - Math.round(val)) < 1e-6) {
    return String(Math.round(val));
  }
  return val.toFixed(maxDecimals).replace(/\.?0+$/, '');
}

export function formatBondParamValue(val: number, format?: string): string {
  if (format && format.includes('%')) {
    const pct = val * 100;
    return `${formatNumber(pct, 2)}%`;
  }
  return formatNumber(val, 3);
}

function resolveParamCap(
  bond: BondDef,
  param: BondFormulaParam,
): { max?: number; min?: number } {
  const out: { max?: number; min?: number } = {};
  if (typeof param.maxValue === 'number' && param.maxValue > 0) {
    out.max = param.maxValue;
  } else if (param.perStackKey) {
    const candidateMaxKey = param.perStackKey.replace(/_per_stack$/, '_max');
    const bbMax = bond.buffBlackboard[candidateMaxKey];
    if (typeof bbMax === 'number' && bbMax > 0 && param.perStack > 0) {
      out.max = bbMax;
    }
    const candidateMinKey = param.perStackKey.replace(/_per_stack$/, '_min');
    const bbMin = bond.buffBlackboard[candidateMinKey];
    if (typeof bbMin === 'number' && bbMin < 0 && param.perStack < 0) {
      out.min = bbMin;
    }
  }
  return out;
}

function buildBondMilestones(
  bond: BondDef,
  evaluatedParams: BondEvaluatedParam[],
): string[] {
  const milestones: string[] = [];
  const text = bond.effectTemplate ?? bond.descRendered ?? '';

  // 1. Extract explicit <达到N层> / <首次到达N层> / <每叠加N层> clauses from official text
  const lines = text.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    const match = line.match(/^<((?:首次)?(?:达到|到达)\d+层|每叠加\d+层)>(.+)$/);
    if (match) {
      const tag = match[1]!;
      const body = match[2]!.trim();
      const shortBody = body.length > 28 ? `${body.slice(0, 28)}…` : body;
      milestones.push(`${tag}：${shortBody}`);
    }
  }

  // 2. Compute exact mathematical cap-reach milestones from official params
  const rawParams = bond.effectParams ?? [];
  for (let i = 0; i < rawParams.length; i += 1) {
    const p = rawParams[i]!;
    const evalP = evaluatedParams[i];
    const caps = resolveParamCap(bond, p);

    if (caps.max !== undefined && p.perStack > 0 && caps.max > p.base) {
      const stacksToCap = Math.ceil((caps.max - p.base - 1e-9) / p.perStack);
      if (stacksToCap > 0 && stacksToCap <= MAX_BOND_STACKS) {
        const capText = formatBondParamValue(caps.max, p.format);
        if (bond.bondId === 'swiftShip') {
          milestones.push(`${stacksToCap}层达${capText}必触发`);
        } else if (bond.bondId === 'miraShip') {
          milestones.push(`${stacksToCap}层达${capText}免费刷新`);
        } else if (bond.bondId === 'indomShip') {
          milestones.push(`${stacksToCap}层达${capText}击倒必再部署`);
        } else {
          milestones.push(`${stacksToCap}层达上限${capText}`);
        }
      }
    } else if (caps.min !== undefined && p.perStack < 0 && caps.min < p.base) {
      const stacksToMin = Math.ceil((p.base - caps.min - 1e-9) / Math.abs(p.perStack));
      if (stacksToMin > 0 && stacksToMin <= MAX_BOND_STACKS && evalP) {
        const capText = formatBondParamValue(caps.min, p.format);
        milestones.push(`${stacksToMin}层达上限${capText}`);
      }
    }
  }

  // Fallback cap milestone when older bundle has no effectParams
  if (rawParams.length === 0 && bond.bondId === 'swiftShip') {
    milestones.push('229层达100%必触发');
  }

  return Array.from(new Set(milestones));
}

/**
 * Evaluate a Stronghold Protocol bond's exact official formula at a given stack count.
 * Uses `bond.effectTemplate` + `bond.effectParams` when present, with graceful fallback
 * parsing of `X(+Y/层)` in `bond.descRendered` for older imported bundles.
 */
export function evaluateBondAtStacks(
  bond: BondDef,
  rawStacks: number,
): BondFormulaEvaluationResult {
  const stacks = Number.isFinite(rawStacks)
    ? Math.min(MAX_BOND_STACKS, Math.max(0, Math.floor(rawStacks)))
    : 0;

  if (bond.noStack) {
    return {
      bondId: bond.bondId,
      bondName: bond.name,
      noStack: true,
      stacks,
      formulaSummary: '不可叠层（固定效果）',
      renderedAtStacks: bond.descRendered,
      params: [],
      milestones: [],
    };
  }

  const evaluatedParams: BondEvaluatedParam[] = [];
  let renderedAtStacks = bond.descRendered;

  if (bond.effectTemplate && Array.isArray(bond.effectParams) && bond.effectParams.length > 0) {
    const paramByIdx = new Map<number, BondEvaluatedParam>();

    for (const p of bond.effectParams) {
      const rawVal = p.base + p.perStack * stacks;
      const caps = resolveParamCap(bond, p);
      let valAtStacks = rawVal;
      if (caps.max !== undefined) {
        valAtStacks = Math.min(caps.max, valAtStacks);
      }
      if (caps.min !== undefined) {
        valAtStacks = Math.max(caps.min, valAtStacks);
      }

      const baseStr = formatBondParamValue(p.base, p.format);
      const perAbsStr = formatBondParamValue(Math.abs(p.perStack), p.format);
      const valueText = formatBondParamValue(valAtStacks, p.format);

      let formulaText = baseStr;
      if (Math.abs(p.perStack) > 1e-12) {
        const sign = p.perStack < 0 ? '-' : '+';
        formulaText = `${baseStr} ${sign} ${perAbsStr} × 层数`;
        if (caps.max !== undefined) {
          formulaText += `（上限 ${formatBondParamValue(caps.max, p.format)}）`;
        } else if (caps.min !== undefined) {
          formulaText += `（上限 ${formatBondParamValue(caps.min, p.format)}）`;
        }
      }

      const ev: BondEvaluatedParam = {
        index: p.index,
        base: p.base,
        perStack: p.perStack,
        valueAtStacks: valAtStacks,
        format: p.format,
        formulaText,
        valueText,
      };
      evaluatedParams.push(ev);
      paramByIdx.set(p.index, ev);
    }

    renderedAtStacks = bond.effectTemplate.replace(
      PLACEHOLDER_REGEX,
      (full, idxStr: string) => {
        const idx = Number.parseInt(idxStr, 10);
        const match = paramByIdx.get(idx);
        return match ? match.valueText : full;
      },
    );
  } else if (bond.descRendered) {
    // Graceful fallback: parse X(+Y/层) pairs directly from descRendered
    let paramIdx = 0;
    const isProbBond =
      bond.bondId === 'swiftShip' ||
      bond.bondId === 'miraShip' ||
      bond.bondId === 'indomShip';

    renderedAtStacks = bond.descRendered.replace(
      FALLBACK_PAIR_REGEX,
      (_full, baseNumStr: string, basePct: string, perNumStr: string, perPct: string) => {
        const isPct = basePct === '%' || perPct === '%';
        const fmt = isPct ? '0%' : '0';
        const baseRaw = Number.parseFloat(baseNumStr);
        const perRaw = Number.parseFloat(perNumStr);
        const base = isPct ? baseRaw / 100 : baseRaw;
        const perStack = isPct ? perRaw / 100 : perRaw;

        let valAtStacks = base + perStack * stacks;
        let capSuffix = '';
        if (isProbBond && isPct && perStack > 0) {
          valAtStacks = Math.min(1.0, valAtStacks);
          capSuffix = '（上限 100%）';
        }

        const baseStr = formatBondParamValue(base, fmt);
        const perAbsStr = formatBondParamValue(Math.abs(perStack), fmt);
        const valueText = formatBondParamValue(valAtStacks, fmt);
        const sign = perStack < 0 ? '-' : '+';
        const formulaText = `${baseStr} ${sign} ${perAbsStr} × 层数${capSuffix}`;

        evaluatedParams.push({
          index: paramIdx,
          base,
          perStack,
          valueAtStacks: valAtStacks,
          format: fmt,
          formulaText,
          valueText,
        });
        paramIdx += 1;
        return valueText;
      },
    );
  }

  const milestones = buildBondMilestones(bond, evaluatedParams);

  let formulaSummary: string;
  if (evaluatedParams.length > 0) {
    formulaSummary = evaluatedParams.map((p) => p.formulaText).join('；');
  } else if (milestones.length > 0) {
    formulaSummary = milestones.join('；');
  } else {
    formulaSummary = '按层数解锁阶段效果';
  }

  return {
    bondId: bond.bondId,
    bondName: bond.name,
    noStack: false,
    stacks,
    formulaSummary,
    renderedAtStacks,
    params: evaluatedParams,
    milestones,
  };
}

function classifyGarrisonTiming(g: GarrisonDef): string[] {
  const tags: string[] = [];
  const desc = g.descRendered || '';

  if (desc.includes('身前一格干员若为“休整期结束时”') || desc.includes('与其相同')) {
    tags.push('COPY_PREP_END');
  } else if (desc.includes('触发身前一格') && desc.includes('获得时')) {
    tags.push('RETRIGGER_ON_GAIN');
  } else {
    if (g.kind === 'cap_mult' || g.kind === 'cap_add') {
      tags.push('CAP_MOD');
    } else if (g.kind === 'extra_stack_pierce') {
      tags.push('EXTRA_PIERCE');
    } else if (g.kind === 'grant_garrison') {
      tags.push('GRANT');
    }

    if (desc.includes('获得时')) {
      tags.push('ON_GAIN');
    }
    if (desc.includes('休整期结束时')) {
      tags.push('PREP_END');
    }
    if (desc.includes('进入休整期时') || desc.includes('休整期开始时')) {
      tags.push('PREP_START');
    }
    const isBattleStacker =
      (g.kind === 'bond_self' ||
        g.kind === 'bond_by_id' ||
        g.kind === 'bond_allinrange') &&
      typeof g.baseCap === 'number' &&
      g.baseCap > 0 &&
      !desc.includes('休整期结束时') &&
      !desc.includes('获得时') &&
      !desc.includes('进入休整期时');
    if (isBattleStacker) {
      tags.push('BATTLE_CONTINUOUS');
    }
    if (ECON_KEYWORDS.some((kw) => desc.includes(kw))) {
      tags.push('ECON');
    }
  }

  if (tags.length === 0) {
    tags.push('OTHER');
  }
  return tags;
}

/**
 * Deterministically compute a unit's mechanics compatibility from its unpacked garrisons.
 * Shared across `packDeterministicContext()` and `@weishu/agent-bridge` `lookup_entity` so
 * neither UI AI chat nor external Agents hallucinate incompatible pairings (e.g. aiming
 * 凛御银灰 directly at bare 仇白 without 华法琳).
 */
export function computeUnitMechanicsCompatibility(
  unit: UnitDef,
): UnitMechanicsCompatibility {
  const normalGarrisons = unit.garrisons.normal;
  const eliteGarrisons = unit.garrisons.elite;
  const allGarrisons = [...normalGarrisons, ...eliteGarrisons];

  const timingSet = new Set<string>();
  let hasBattleContinuousCap = false;
  let hasPrepEndNative = false;
  let isSariaCopy = false;
  let isLisaRetrigger = false;
  let hasGrantGarrison = false;
  let hasCapMod = false;
  let hasExtraPierce = false;
  let hasBack1Stacker = false;

  for (const g of normalGarrisons.length > 0 ? normalGarrisons : allGarrisons) {
    for (const tag of classifyGarrisonTiming(g)) {
      timingSet.add(tag);
    }
    const desc = g.descRendered || '';
    if (desc.includes('身前一格干员若为“休整期结束时”') || desc.includes('与其相同')) {
      isSariaCopy = true;
    } else if (desc.includes('触发身前一格') && desc.includes('获得时')) {
      isLisaRetrigger = true;
    } else {
      if (desc.includes('休整期结束时')) {
        hasPrepEndNative = true;
      }
      if (
        (g.kind === 'bond_self' ||
          g.kind === 'bond_by_id' ||
          g.kind === 'bond_allinrange') &&
        typeof g.baseCap === 'number' &&
        g.baseCap > 0 &&
        !desc.includes('休整期结束时') &&
        !desc.includes('获得时') &&
        !desc.includes('进入休整期时')
      ) {
        hasBattleContinuousCap = true;
      }
      if (g.kind === 'bond_allinrange' && g.directionMasks.includes('back_1')) {
        hasBack1Stacker = true;
      }
    }
    if (g.kind === 'grant_garrison') hasGrantGarrison = true;
    if (g.kind === 'cap_mult' || g.kind === 'cap_add') hasCapMod = true;
    if (g.kind === 'extra_stack_pierce') hasExtraPierce = true;
  }

  // Also check elite garrisons for battle cap (e.g. 荒芜拉普兰德 elite grant_garrison)
  for (const g of eliteGarrisons) {
    const desc = g.descRendered || '';
    if (
      (g.kind === 'bond_self' ||
        g.kind === 'bond_by_id' ||
        g.kind === 'bond_allinrange') &&
      typeof g.baseCap === 'number' &&
      g.baseCap > 0 &&
      !desc.includes('休整期结束时') &&
      !desc.includes('获得时')
    ) {
      hasBattleContinuousCap = true;
      timingSet.add('BATTLE_CONTINUOUS');
    }
  }

  const triggerTimings = Array.from(timingSet);
  const canReceiveCapMult = hasBattleContinuousCap;
  const canBeCopiedBySaria = hasPrepEndNative && !isSariaCopy;
  const canReceiveAmiyaPierce = hasBattleContinuousCap;

  const noteParts: string[] = [];
  if (isSariaCopy) {
    noteParts.push(
      '复制身前一格【休整期结束时】特质（如风絮/夕/棘刺/可露希尔/帕拉斯），对非休整期结束特质无效',
    );
  } else if (isLisaRetrigger) {
    noteParts.push(
      '进入休整期复读身前一格【获得时】特质（如仇白/黍/雪猎/逻各斯/诗怀雅/锡人）',
    );
  } else if (hasGrantGarrison) {
    noteParts.push(
      '赋予身前一格战斗叠层特质（可让无战斗上限干员如仇白获得吃银灰/Mon3tr/阿米娅的资格；留白常优于合金）',
    );
  } else if (hasCapMod) {
    const dir = normalGarrisons
      .filter((g) => g.kind === 'cap_mult' || g.kind === 'cap_add')
      .flatMap((g) => g.directionMasks)
      .join('/');
    noteParts.push(
      `叠层上限放大器(${dir || 'self'})：仅对自带战斗叠层上限或吃华法琳赋特质的干员生效，对纯【获得时】干员(如裸仇白)无效`,
    );
  } else if (hasExtraPierce) {
    noteParts.push(
      '穿上限加算(身前一格每次战斗叠层额外+1/+2)：需对准高频战斗叠层主体或吃华法琳赋特质的干员',
    );
  } else if (hasBack1Stacker && hasBattleContinuousCap) {
    noteParts.push(
      '自身及身后一格双独立战斗叠层主体(带上限)：银灰/Mon3tr/阿米娅须对准本干员而非身后干员',
    );
  } else if (hasBattleContinuousCap) {
    noteParts.push('自带战斗期持续叠层上限：可直接吃凛御银灰/Mon3tr/薇薇安娜上限放大与阿米娅穿上限');
  } else if (timingSet.has('ON_GAIN') && !hasPrepEndNative) {
    noteParts.push(
      '仅含【获得时】单次叠层(无战斗上限)：不吃银灰/Mon3tr/阿米娅，除非由华法琳先赋予战斗叠层特质；可被铃兰复读',
    );
  } else if (canBeCopiedBySaria) {
    noteParts.push(
      '含【休整期结束时】特质：可被塞雷娅站身后复制双倍触发；非战斗期叠层，裸体不吃战斗上限乘区',
    );
  } else if (timingSet.has('ECON')) {
    noteParts.push('经济/装备功能干员（非战斗叠层核心）');
  } else {
    noteParts.push('无原生战斗叠层上限（需华法琳赋特质方可作为叠层载体）');
  }

  const firstBond = unit.firstBondId ?? unit.bondIds[0];
  if (firstBond) {
    noteParts.push(`第一盟约检索锚点=${firstBond}`);
  }

  return {
    triggerTimings,
    canReceiveCapMult,
    canBeCopiedBySaria,
    canReceiveAmiyaPierce,
    stackingSubjectNote: noteParts.join('；'),
  };
}
