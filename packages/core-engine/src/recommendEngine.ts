import type {
  ArchetypeCard,
  ArchetypeScoreBreakdown,
  BanSimulationResult,
  DimensionEvalResult,
  EconPluginBondId,
  ForwardRadarResult,
  PracticalArchetypeEval,
  PracticalRatingTier,
  PracticalSignal,
  RecommendedArchetypeResult,
  RecommendInput,
  RecommendResult,
  RecommendSortMode,
  StrongholdBundle,
  TacticalHeuristic,
  UnitDef,
  UnitTier,
} from '@weishu/shared-types';
import { simulateBanPool } from './banEngine.js';
import { computeUnitMechanicsCompatibility } from './bondFormulaEngine.js';
import { recallHeuristics } from './heuristicsEngine.js';
import { evaluateRetrievalCandidates } from './searchEngine.js';

const DEFAULT_THEORYCRAFTED_PENALTY = 0.8;
const DEFAULT_NEEDS_REVIEW_PENALTY = 0.85;

const CANONICAL_ECON_PLUGIN_BONDS: readonly EconPluginBondId[] = [
  'visiShip',
  'miraShip',
  'investShip',
];

const ECON_GARRISON_KEYWORDS = [
  '资金',
  '免费刷新',
  '特殊刷新',
  '特殊招募',
  '盟约之币',
  '购买价格为1',
  '售出价格',
  '拟态物质',
];

interface CanonicalStackerSpec {
  charId: string;
  label: string;
  primaryMatchBonds: string[];
  /** Whether any archetype can borrow this unit for partial cross-bond stacking */
  borrowableGlobally: boolean;
}

const CANONICAL_UNIVERSAL_STACKERS: readonly CanonicalStackerSpec[] = [
  {
    charId: 'char_4058_pepe',
    label: '佩佩',
    primaryMatchBonds: ['sargonShip', 'skillfulShip'],
    borrowableGlobally: true,
  },
  {
    charId: 'char_4027_heyak',
    label: '霍尔海雅',
    primaryMatchBonds: ['arcaneShip', 'preciShip'],
    borrowableGlobally: true,
  },
  {
    charId: 'char_485_pallas',
    label: '帕拉斯',
    primaryMatchBonds: ['skillfulShip', 'deputShip'],
    borrowableGlobally: false,
  },
  {
    charId: 'char_4010_etlchi',
    label: '隐德来希',
    primaryMatchBonds: ['skillfulShip', 'indomShip'],
    borrowableGlobally: false,
  },
  {
    charId: 'char_4116_blkkgt',
    label: '锏',
    primaryMatchBonds: ['kazimierzShip', 'kjeragShip', 'lethaniaShip'],
    borrowableGlobally: false,
  },
];

interface CanonicalAmplifierSpec {
  charId: string;
  label: string;
  roleDesc: string;
  matchBonds?: string[];
  requiresBattleStacker?: boolean;
  requiresRestEndTrigger?: boolean;
  requiresOnGainTrigger?: boolean;
}

const CANONICAL_SUPPORT_AMPLIFIERS: readonly CanonicalAmplifierSpec[] = [
  {
    charId: 'char_4179_monstr',
    label: 'Mon3tr',
    roleDesc: '周围8格叠层上限+30%/60%（免疫Ban）',
    requiresBattleStacker: true,
  },
  {
    charId: 'char_1045_svash2',
    label: '凛御银灰',
    roleDesc: '自身及身前谢拉格/灵巧上限+75%/150%',
    matchBonds: ['kjeragShip', 'skillfulShip'],
  },
  {
    charId: 'char_171_bldsk',
    label: '华法琳',
    roleDesc: '赋予身前开技能叠层（白1/7常优于金2/14）',
    matchBonds: ['skillfulShip', 'docShip'],
    requiresBattleStacker: true,
  },
  {
    charId: 'char_002_amiya',
    label: '阿米娅',
    roleDesc: '身前每次叠层额外+1/+2（突破上限）',
    matchBonds: ['miraShip'],
    requiresBattleStacker: true,
  },
  {
    charId: 'char_202_demkni',
    label: '塞雷娅',
    roleDesc: '复制身前“休整期结束时”叠层特质（免疫Ban）',
    requiresRestEndTrigger: true,
  },
  {
    charId: 'char_358_lisa',
    label: '铃兰',
    roleDesc: '进休整期复读身前“获得时”叠层/经济特质',
    requiresOnGainTrigger: true,
  },
  {
    charId: 'char_4098_vvana',
    label: '薇薇安娜',
    roleDesc: '全图同盟约战斗叠层上限+7/+14',
    matchBonds: ['lethaniaShip', 'kazimierzShip', 'arcaneShip'],
  },
];

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function scoreToPracticalTier(score: number): PracticalRatingTier {
  if (score >= 80) return 'S';
  if (score >= 65) return 'A';
  if (score >= 48) return 'B';
  return 'C';
}

function isUnitAliveById(banResult: BanSimulationResult, id: string): boolean {
  if (banResult.unitStatuses[id]?.alive === true) {
    return true;
  }
  return (
    banResult.aliveUnitCharIds.includes(id) ||
    banResult.aliveUnitChessIds.includes(id)
  );
}

function getUnitName(bundle: StrongholdBundle, id: string): string {
  const u = bundle.units.find((x) => x.charId === id || x.chessId === id);
  return u ? u.name : id;
}

function getBondName(bundle: StrongholdBundle, bondId: string): string {
  const b = bundle.bonds.find((x) => x.bondId === bondId);
  return b ? b.name : bondId;
}

function unitHasEconGarrison(unit: UnitDef): boolean {
  return unit.garrisons.normal.some((g) =>
    ECON_GARRISON_KEYWORDS.some((kw) => g.descRendered.includes(kw)),
  );
}

function unitHasRestEndStackingGarrison(unit: UnitDef): boolean {
  return unit.garrisons.normal.some(
    (g) =>
      g.descRendered.includes('休整期结束时') &&
      (g.descRendered.includes('层数') || g.descRendered.includes('叠')),
  );
}

function unitHasOnGainStackingOrEconGarrison(unit: UnitDef): boolean {
  return unit.garrisons.normal.some(
    (g) =>
      g.descRendered.includes('获得时') &&
      (g.descRendered.includes('层数') ||
        g.descRendered.includes('盟约之币') ||
        g.descRendered.includes('刷新')),
  );
}

function unitHasBattleStackingGarrison(unit: UnitDef): boolean {
  return unit.garrisons.normal.some(
    (g) =>
      (g.kind === 'bond_self' ||
        g.kind === 'bond_by_id' ||
        g.kind === 'bond_allinrange' ||
        g.kind === 'grant_garrison') &&
      (g.descRendered.includes('战斗中') ||
        g.descRendered.includes('每场战斗') ||
        g.descRendered.includes('开启技能') ||
        g.descRendered.includes('攻击范围内') ||
        g.descRendered.includes('部署时') ||
        g.descRendered.includes('周围')),
  );
}

function checkCardHardConstraints(
  card: ArchetypeCard,
  banResult: BanSimulationResult,
): { passed: boolean; missingBonds: string[]; missingUnits: string[] } {
  const bannedBondSet = new Set([
    ...banResult.effectiveBannedBondIds,
    ...banResult.modeInactiveBondIds,
  ]);
  const missingBonds = card.banConstraints.mustAliveBonds.filter((b) =>
    bannedBondSet.has(b),
  );
  const missingUnits = card.banConstraints.mustAliveUnits.filter(
    (uId) => !isUnitAliveById(banResult, uId),
  );

  return {
    passed: missingBonds.length === 0 && missingUnits.length === 0,
    missingBonds,
    missingUnits,
  };
}

function resolveAvailableEconPluginBonds(
  bundle: StrongholdBundle,
  card: ArchetypeCard,
): string[] {
  const explicit = card.practicalEval?.economy.recommendedEconPlugins;
  if (explicit && explicit.length > 0) {
    return [...explicit];
  }
  const bundleBondIds = new Set(bundle.bonds.map((b) => b.bondId));
  const canonicalPresent = CANONICAL_ECON_PLUGIN_BONDS.filter((b) =>
    bundleBondIds.has(b),
  );
  if (canonicalPresent.length > 0) {
    return [...canonicalPresent];
  }
  return bundle.bonds
    .filter((b) => b.category === 'sub_bench')
    .map((b) => b.bondId);
}

function evaluateFormationAxis(params: {
  bundle: StrongholdBundle;
  banResult: BanSimulationResult;
  bannedBondSet: ReadonlySet<string>;
  card: ArchetypeCard;
  retrievalRatio: number;
  guaranteedRetrievalHits: number;
  favBanRatio: number;
  matchedFavorableBans: string[];
  diyRatio: number;
}): {
  result: DimensionEvalResult;
  econPluginsAlive: string[];
  econPluginsBanned: string[];
} {
  const {
    bundle,
    banResult,
    bannedBondSet,
    card,
    retrievalRatio,
    guaranteedRetrievalHits,
    favBanRatio,
    matchedFavorableBans,
    diyRatio,
  } = params;

  const signals: PracticalSignal[] = [];
  const explicitEcon = card.practicalEval?.economy;

  // 1. Native economy (0..32)
  let nativeEconScore = 10;
  if (explicitEcon) {
    const aliveEconBonds = explicitEcon.nativeEconBonds.filter(
      (b) => !bannedBondSet.has(b),
    );
    const bannedEconBonds = explicitEcon.nativeEconBonds.filter((b) =>
      bannedBondSet.has(b),
    );
    const aliveEconUnits = explicitEcon.nativeEconUnits.filter((u) =>
      isUnitAliveById(banResult, u),
    );
    const bannedEconUnits = explicitEcon.nativeEconUnits.filter(
      (u) => !isUnitAliveById(banResult, u),
    );

    nativeEconScore = clamp(
      10 + aliveEconBonds.length * 9 + Math.min(aliveEconUnits.length, 4) * 5,
      6,
      32,
    );

    if (aliveEconBonds.length > 0) {
      signals.push({
        label: `原生经济盟约：${aliveEconBonds.map((b) => getBondName(bundle, b)).join('/')}`,
        kind: 'positive',
        detail: explicitEcon.econDescription,
      });
    }
    for (const b of bannedEconBonds) {
      signals.push({
        label: `原生经济盟约被Ban：${getBondName(bundle, b)}`,
        kind: 'banned',
        entityId: b,
      });
    }
    if (aliveEconUnits.length > 0) {
      signals.push({
        label: `原生经济干员：${aliveEconUnits.slice(0, 3).map((u) => getUnitName(bundle, u)).join('/')}`,
        kind: 'positive',
      });
    }
    for (const u of bannedEconUnits) {
      signals.push({
        label: `原生经济干员被Ban：${getUnitName(bundle, u)}`,
        kind: 'banned',
        entityId: u,
      });
    }
    if (aliveEconBonds.length === 0 && aliveEconUnits.length === 0) {
      signals.push({
        label: '原生经济偏弱：依赖外挂经济插件位',
        kind: 'negative',
        detail: explicitEcon.econDescription,
      });
    }
  } else {
    // Auto-infer from card's bonds & alive units in bundle
    const cardBondIds = new Set([
      ...card.banConstraints.mustAliveBonds,
      ...card.stackingEngine.primaryBonds,
      ...card.stackingEngine.secondaryBonds,
    ]);
    const aliveNativeEconBonds = bundle.bonds
      .filter(
        (b) =>
          b.category === 'sub_bench' &&
          cardBondIds.has(b.bondId) &&
          !bannedBondSet.has(b.bondId),
      )
      .map((b) => b.bondId);

    const primaryBondSet = new Set([
      ...card.banConstraints.mustAliveBonds,
      ...card.stackingEngine.primaryBonds,
    ]);
    const cardUnitIdSet = new Set([
      ...card.banConstraints.mustAliveUnits,
      ...card.stackingEngine.coreUnits.map((c) => c.charId),
      ...card.terminalCarries.mainCarries,
      ...card.terminalCarries.subCarries,
    ]);
    const aliveNativeEconUnits = banResult.aliveUnits.filter(
      (u) =>
        !u.isDiySlot &&
        !u.isHidden &&
        unitHasEconGarrison(u) &&
        (cardUnitIdSet.has(u.charId) ||
          u.bondIds.some((b) => primaryBondSet.has(b))),
    );

    nativeEconScore = clamp(
      8 +
        aliveNativeEconBonds.length * 10 +
        Math.min(aliveNativeEconUnits.length, 4) * 4,
      8,
      32,
    );

    if (aliveNativeEconBonds.length > 0) {
      signals.push({
        label: `自带经济盟约：${aliveNativeEconBonds.map((b) => getBondName(bundle, b)).join('/')}`,
        kind: 'positive',
      });
    }
    if (aliveNativeEconUnits.length > 0) {
      signals.push({
        label: `体系经济干员：${aliveNativeEconUnits.slice(0, 3).map((u) => u.name).join('/')}`,
        kind: 'positive',
      });
    }
    if (aliveNativeEconBonds.length === 0 && aliveNativeEconUnits.length === 0) {
      signals.push({
        label: '体系无自带经济，需靠外挂经济位提速',
        kind: 'neutral',
      });
    }
  }

  // 2. Economy plugin slot flexibility & alive econ bonds (0..34)
  const targetEconPlugins = resolveAvailableEconPluginBonds(bundle, card);
  const econPluginsAlive = targetEconPlugins.filter(
    (b) => !bannedBondSet.has(b),
  );
  const econPluginsBanned = targetEconPlugins.filter((b) =>
    bannedBondSet.has(b),
  );

  const flexibility: 'high' | 'medium' | 'low' =
    explicitEcon?.econSlotFlexibility ??
    (card.terminalCarries.requires9PopDoc ||
    card.banConstraints.mustAliveUnits.length >= 5 ||
    card.stackingEngine.coreUnits.length >= 6
      ? 'low'
      : card.banConstraints.mustAliveUnits.length <= 2 &&
          card.stackingEngine.coreUnits.length <= 3
        ? 'high'
        : 'medium');

  const flexMult =
    flexibility === 'high' ? 1.0 : flexibility === 'medium' ? 0.88 : 0.72;
  const pluginAliveRatio =
    targetEconPlugins.length > 0
      ? econPluginsAlive.length / targetEconPlugins.length
      : 0.5;

  const econPluginScore = clamp(
    (8 + 26 * pluginAliveRatio) * flexMult,
    4,
    34,
  );

  if (econPluginsAlive.length > 0) {
    signals.push({
      label: `经济外挂存活：${econPluginsAlive.map((b) => getBondName(bundle, b)).join('/')}`,
      kind: econPluginsAlive.length >= 2 ? 'positive' : 'neutral',
      detail: `格子弹性：${flexibility === 'high' ? '高' : flexibility === 'medium' ? '中' : '低'}`,
    });
  }
  for (const b of econPluginsBanned) {
    signals.push({
      label: `经济外挂被Ban：${getBondName(bundle, b)}`,
      kind: 'banned',
      entityId: b,
    });
  }

  // 3. Retrieval chains, favorable Ban thinning & DIY access (0..34)
  const retrievalScore =
    card.transferAndRetrieval.retrievalChains.length > 0
      ? retrievalRatio * 18
      : 8;
  const favorableBanScore = favBanRatio * 10;
  const diyScore = diyRatio * 6;
  const accessScore = clamp(retrievalScore + favorableBanScore + diyScore, 0, 34);

  if (guaranteedRetrievalHits > 0) {
    signals.push({
      label: `100%定向必出链路×${guaranteedRetrievalHits}`,
      kind: 'positive',
    });
  }
  if (matchedFavorableBans.length > 0) {
    signals.push({
      label: `命中红利Ban压缩卡池：${matchedFavorableBans.map((b) => getBondName(bundle, b)).join('/')}`,
      kind: 'positive',
    });
  }

  const totalScore = round2(
    clamp(nativeEconScore + econPluginScore + accessScore, 0, 100),
  );
  const tier = scoreToPracticalTier(totalScore);

  const econAliveText =
    econPluginsAlive.length > 0
      ? `经济插件存活${econPluginsAlive.length}/${targetEconPlugins.length}（${econPluginsAlive.map((b) => getBondName(bundle, b)).join('/')}）`
      : '远/奇/投经济外挂全Ban，成型偏慢';
  const retText =
    guaranteedRetrievalHits > 0
      ? `，含${guaranteedRetrievalHits}条必出检索链`
      : '';
  const summary = `${econAliveText}${retText}`;

  return {
    result: {
      tier,
      score: totalScore,
      summary,
      signals,
    },
    econPluginsAlive,
    econPluginsBanned,
  };
}

function evaluateCeilingAxis(params: {
  bundle: StrongholdBundle;
  banResult: BanSimulationResult;
  bannedBondSet: ReadonlySet<string>;
  card: ArchetypeCard;
  stackCapScore: number;
  mainCarryRatio: number;
  subCarryRatio: number;
}): {
  result: DimensionEvalResult;
  universalStackersAlive: string[];
  universalStackersBanned: string[];
  supportAmplifiersAlive: string[];
  supportAmplifiersBanned: string[];
} {
  const {
    bundle,
    banResult,
    bannedBondSet,
    card,
    stackCapScore,
    mainCarryRatio,
    subCarryRatio,
  } = params;

  const signals: PracticalSignal[] = [];
  const explicitCeiling = card.practicalEval?.ceiling;
  const bundleUnitMap = new Map<string, UnitDef>();
  for (const u of bundle.units) {
    bundleUnitMap.set(u.charId, u);
  }

  const cardBonds = new Set([
    ...card.banConstraints.mustAliveBonds,
    ...card.stackingEngine.primaryBonds,
    ...card.stackingEngine.secondaryBonds,
  ]);
  const cardCoreUnitIds = new Set(
    card.stackingEngine.coreUnits.map((c) => c.charId),
  );

  // 1. Universal stacker compatibility & Ban survival (0..32)
  const universalStackersAlive: string[] = [];
  const universalStackersBanned: string[] = [];
  let universalStackerScore = 14;

  if (explicitCeiling && explicitCeiling.universalStackers.length > 0) {
    let weightedAlive = 0;
    let weightedMax = 0;
    for (const entry of explicitCeiling.universalStackers) {
      const w = entry.utilization === 'full' ? 1.0 : 0.6;
      weightedMax += w;
      const alive = isUnitAliveById(banResult, entry.charId);
      const name = getUnitName(bundle, entry.charId);
      if (alive) {
        universalStackersAlive.push(entry.charId);
        weightedAlive += w;
        signals.push({
          label: `通用叠层手存活：${name}（${entry.utilization === 'full' ? '全适配' : '借用'}）`,
          kind: 'positive',
          detail: entry.note,
          entityId: entry.charId,
        });
      } else {
        universalStackersBanned.push(entry.charId);
        signals.push({
          label: `通用叠层手被Ban：${name}`,
          kind: 'banned',
          detail: entry.note,
          entityId: entry.charId,
        });
      }
    }
    const ratio = weightedMax > 0 ? weightedAlive / weightedMax : 0.5;
    universalStackerScore = clamp(
      6 + ratio * 22 + Math.min(weightedAlive, 2) * 2,
      4,
      32,
    );
  } else {
    // Auto-infer from canonical universal stackers present in this bundle
    let weightedAlive = 0;
    let weightedMax = 0;
    for (const spec of CANONICAL_UNIVERSAL_STACKERS) {
      if (!bundleUnitMap.has(spec.charId)) continue;
      const directMatch =
        cardCoreUnitIds.has(spec.charId) ||
        spec.primaryMatchBonds.some((b) => cardBonds.has(b));
      if (!directMatch && !spec.borrowableGlobally) continue;

      const w = directMatch ? 1.0 : 0.5;
      weightedMax += w;
      if (isUnitAliveById(banResult, spec.charId)) {
        universalStackersAlive.push(spec.charId);
        weightedAlive += w;
        if (directMatch) {
          signals.push({
            label: `核心通用叠层手存活：${spec.label}`,
            kind: 'positive',
            entityId: spec.charId,
          });
        }
      } else {
        universalStackersBanned.push(spec.charId);
        signals.push({
          label: `通用叠层手被Ban：${spec.label}`,
          kind: 'banned',
          entityId: spec.charId,
        });
      }
    }
    if (weightedMax > 0) {
      const ratio = weightedAlive / weightedMax;
      universalStackerScore = clamp(
        6 + ratio * 20 + Math.min(weightedAlive, 2) * 3,
        4,
        32,
      );
    }
  }

  // 2. Support / amplifier stacker survival (0..34)
  const supportAmplifiersAlive: string[] = [];
  const supportAmplifiersBanned: string[] = [];
  let supportAmplifierScore = 15;

  if (explicitCeiling && explicitCeiling.supportAmplifiers.length > 0) {
    let aliveCount = 0;
    for (const amp of explicitCeiling.supportAmplifiers) {
      const alive = isUnitAliveById(banResult, amp.charId);
      const name = getUnitName(bundle, amp.charId);
      if (alive) {
        aliveCount += 1;
        supportAmplifiersAlive.push(amp.charId);
        signals.push({
          label: `辅助叠层手存活：${name}`,
          kind: 'positive',
          detail: amp.note,
          entityId: amp.charId,
        });
      } else {
        supportAmplifiersBanned.push(amp.charId);
        signals.push({
          label: `辅助叠层手被Ban：${name}`,
          kind: 'banned',
          detail: amp.note,
          entityId: amp.charId,
        });
      }
    }
    const ratio = aliveCount / explicitCeiling.supportAmplifiers.length;
    supportAmplifierScore = clamp(
      6 + ratio * 22 + Math.min(aliveCount, 3) * 2,
      4,
      34,
    );
  } else {
    // Auto-infer compatible amplifiers from bundle units
    const relevantUnits = bundle.units.filter(
      (u) =>
        cardCoreUnitIds.has(u.charId) ||
        u.bondIds.some((b) => card.stackingEngine.primaryBonds.includes(b)),
    );
    const hasBattleStacker =
      card.stackingEngine.coreUnits.length > 0 ||
      relevantUnits.some(unitHasBattleStackingGarrison);
    const hasRestEndTrigger = relevantUnits.some(unitHasRestEndStackingGarrison);
    const hasOnGainTrigger = relevantUnits.some(unitHasOnGainStackingOrEconGarrison);

    let totalCompatible = 0;
    let aliveCompatible = 0;

    for (const amp of CANONICAL_SUPPORT_AMPLIFIERS) {
      if (!bundleUnitMap.has(amp.charId)) continue;
      const inCore = cardCoreUnitIds.has(amp.charId);
      const bondMatch = amp.matchBonds?.some((b) => cardBonds.has(b)) ?? false;
      const mechMatch =
        (amp.requiresBattleStacker && hasBattleStacker) ||
        (amp.requiresRestEndTrigger && hasRestEndTrigger) ||
        (amp.requiresOnGainTrigger && hasOnGainTrigger);

      if (!inCore && !bondMatch && !mechMatch) continue;

      totalCompatible += 1;
      if (isUnitAliveById(banResult, amp.charId)) {
        aliveCompatible += 1;
        supportAmplifiersAlive.push(amp.charId);
        if (inCore || bondMatch) {
          signals.push({
            label: `叠层增幅手存活：${amp.label}`,
            kind: 'positive',
            detail: amp.roleDesc,
            entityId: amp.charId,
          });
        }
      } else {
        supportAmplifiersBanned.push(amp.charId);
        signals.push({
          label: `叠层增幅手被Ban：${amp.label}`,
          kind: 'banned',
          detail: amp.roleDesc,
          entityId: amp.charId,
        });
      }
    }

    if (totalCompatible > 0) {
      const ratio = aliveCompatible / totalCompatible;
      supportAmplifierScore = clamp(
        6 + ratio * 22 + Math.min(aliveCompatible, 3) * 2,
        4,
        34,
      );
    }
  }

  // 3. Native stacking power & terminal carry ceiling (0..34)
  let nativePowerBase: number;
  if (explicitCeiling) {
    const powerMap = { high: 22, medium: 16, low: 10 };
    nativePowerBase =
      powerMap[explicitCeiling.nativeStackingPower] *
      clamp(stackCapScore / 100, 0.35, 1);
    signals.push({
      label: `原生叠层上限：${explicitCeiling.nativeStackingPower === 'high' ? '高' : explicitCeiling.nativeStackingPower === 'medium' ? '中' : '偏低'}`,
      kind:
        explicitCeiling.nativeStackingPower === 'high'
          ? 'positive'
          : explicitCeiling.nativeStackingPower === 'medium'
            ? 'neutral'
            : 'negative',
      detail: explicitCeiling.nativeStackingNote,
    });
  } else {
    const hasMultiplierCore = card.stackingEngine.coreUnits.some(
      (u) =>
        (u.role === 'cap_mult' ||
          u.role === 'cap_add' ||
          u.role === 'extra_pierce') &&
        isUnitAliveById(banResult, u.charId),
    );
    nativePowerBase =
      (stackCapScore / 100) * (hasMultiplierCore ? 22 : 17);
  }

  const carryScore = mainCarryRatio * 8 + subCarryRatio * 4;
  const nativeCeilingScore = clamp(nativePowerBase + carryScore, 0, 34);

  const primaryAliveCount = card.stackingEngine.primaryBonds.filter(
    (b) => !bannedBondSet.has(b),
  ).length;
  if (primaryAliveCount === 0 && card.stackingEngine.primaryBonds.length > 0) {
    signals.push({
      label: '核心叠层主盟约缺失',
      kind: 'banned',
    });
  }

  const totalScore = round2(
    clamp(
      universalStackerScore + supportAmplifierScore + nativeCeilingScore,
      0,
      100,
    ),
  );
  const tier = scoreToPracticalTier(totalScore);

  const univText =
    universalStackersAlive.length > 0
      ? `通用叠层存活${universalStackersAlive.length}位`
      : '通用叠层手受限';
  const ampText =
    supportAmplifiersAlive.length > 0
      ? `增幅手存活${supportAmplifiersAlive.length}位（${supportAmplifiersAlive.slice(0, 3).map((u) => getUnitName(bundle, u)).join('/')}）`
      : '增幅手受限';
  const summary = `${univText}，${ampText}`;

  return {
    result: {
      tier,
      score: totalScore,
      summary,
      signals,
    },
    universalStackersAlive,
    universalStackersBanned,
    supportAmplifiersAlive,
    supportAmplifiersBanned,
  };
}

function getSortMetric(
  rec: RecommendedArchetypeResult,
  sortBy: RecommendSortMode,
): number {
  const gov = rec.score.governanceMultiplier;
  if (sortBy === 'formation') {
    return rec.practical.formation.score * gov;
  }
  if (sortBy === 'ceiling') {
    return rec.practical.ceiling.score * gov;
  }
  return rec.practical.balancedScore * gov;
}

/**
 * Pure deterministic 2-axis Practical Archetype Recommendation Engine (W2).
 * Evaluates every archetype on two live Ban-aware dimensions:
 *   1. 成型难易度 (`formation`): native economy + economy plugin flexibility/survival (远/奇/投) + retrieval convenience
 *   2. 上限高度 (`ceiling`): universal stacker survival + support amplifier survival + native stacking & carry ceiling
 * Keeps backward-compatible `score` breakdown populated (`finalScore = balancedScore * governanceMultiplier`).
 */
export function recommendArchetypes(input: RecommendInput): RecommendResult {
  const {
    bundle,
    modeId,
    bannedBondIds = [],
    shopLevelL = 6,
    sortBy = 'balanced',
    includeTheorycrafted = true,
    includeNeedsReview = true,
    includeDeprecated = false,
    theorycraftedPenalty = DEFAULT_THEORYCRAFTED_PENALTY,
    needsReviewPenalty = DEFAULT_NEEDS_REVIEW_PENALTY,
  } = input;

  const banResult =
    input.banResult ??
    simulateBanPool({
      bundle,
      modeId,
      bannedBondIds,
    });

  const bannedBondSet = new Set([
    ...banResult.effectiveBannedBondIds,
    ...banResult.modeInactiveBondIds,
  ]);
  const hardCheckCache = new Map<
    string,
    { passed: boolean; missingBonds: string[]; missingUnits: string[] }
  >();

  for (const card of bundle.archetypes) {
    hardCheckCache.set(card.archetypeId, checkCardHardConstraints(card, banResult));
  }

  const playable: RecommendedArchetypeResult[] = [];
  const blocked: RecommendedArchetypeResult[] = [];
  const filteredOut: RecommendResult['filteredOut'] = [];

  for (const card of bundle.archetypes) {
    // Governance filtering switches
    if (!includeDeprecated && card.meta.status === 'deprecated') {
      filteredOut.push({
        archetypeId: card.archetypeId,
        title: card.title,
        reason: 'deprecated_filtered',
      });
      continue;
    }
    if (!includeTheorycrafted && card.verificationStatus === 'theorycrafted') {
      filteredOut.push({
        archetypeId: card.archetypeId,
        title: card.title,
        reason: 'theorycrafted_filtered',
      });
      continue;
    }
    if (
      !includeNeedsReview &&
      (card.verificationStatus === 'needs_review' ||
        card.meta.status === 'needs_review')
    ) {
      filteredOut.push({
        archetypeId: card.archetypeId,
        title: card.title,
        reason: 'needs_review_filtered',
      });
      continue;
    }

    const hard = hardCheckCache.get(card.archetypeId)!;
    const warnings: string[] = [];

    if (card.verificationStatus === 'theorycrafted') {
      warnings.push('理论构筑（尚未经实战核验，已按规则自动降权）');
    } else if (
      card.verificationStatus === 'needs_review' ||
      card.meta.status === 'needs_review'
    ) {
      warnings.push('受热修影响待复核（needs_review），请结合最新补丁确认');
    }
    if (card.pregameRequirements && card.pregameRequirements.length > 0) {
      warnings.push(...card.pregameRequirements.map((req) => `局外门槛：${req}`));
    }

    // Available pivot targets that pass hard constraints under current Bans
    const alivePivotTargets = card.banConstraints.pivotTargets.filter((pivotId) => {
      const check = hardCheckCache.get(pivotId);
      return check ? check.passed : false;
    });

    // Legacy sub-metrics (still used as inputs + backward-compatible score fields)
    const mainCarries = card.terminalCarries.mainCarries;
    let mainCarryPoints = 0;
    for (const cId of mainCarries) {
      if (isUnitAliveById(banResult, cId)) {
        mainCarryPoints += 1;
      } else {
        const subs = card.terminalCarries.substitutes[cId] ?? [];
        if (subs.some((sId) => isUnitAliveById(banResult, sId))) {
          mainCarryPoints += 0.6;
        }
      }
    }
    const mainCarryRatio =
      mainCarries.length > 0 ? mainCarryPoints / mainCarries.length : 1;

    const subCarries = card.terminalCarries.subCarries;
    const subCarryRatio =
      subCarries.length > 0
        ? subCarries.filter((id) => isUnitAliveById(banResult, id)).length /
          subCarries.length
        : 1;

    const diyUnits = card.startupAndEconomy.recommendedDiyUnits;
    const diyRatio =
      diyUnits.length > 0
        ? diyUnits.filter((id) => isUnitAliveById(banResult, id)).length /
          diyUnits.length
        : 1;

    const coreScore = clamp(
      (0.55 * mainCarryRatio + 0.25 * subCarryRatio + 0.2 * diyRatio) * 100,
      0,
      100,
    );

    const favBans = card.banConstraints.favorableBans;
    const matchedFavorableBans = favBans.filter((b) => bannedBondSet.has(b));
    const favBanRatio =
      favBans.length > 0 ? matchedFavorableBans.length / favBans.length : 0.4;

    const chains = card.transferAndRetrieval.retrievalChains;
    let retrievalPoints = 0;
    let guaranteedRetrievalHits = 0;

    for (const chain of chains) {
      const anchorUnit = bundle.units.find(
        (u) => u.charId === chain.anchorCharId || u.chessId === chain.anchorCharId,
      );
      if (!anchorUnit || !isUnitAliveById(banResult, anchorUnit.chessId)) {
        continue;
      }
      const lvl = clamp(Math.min(chain.targetLevelL, shopLevelL), 1, 6) as UnitTier;
      const evalRes = evaluateRetrievalCandidates({
        bundle,
        banResult,
        anchorChessId: anchorUnit.chessId,
        shopLevelL: lvl,
        tool: chain.tool,
      });

      const targetProbs = chain.targetCharIds.map((tId) => {
        const match = evalRes.candidates.find(
          (c) => c.unit.charId === tId || c.unit.chessId === tId,
        );
        return match?.probability ?? 0;
      });
      const bestProb = targetProbs.length > 0 ? Math.max(...targetProbs) : 0;
      if (bestProb >= 1 - 1e-9) {
        guaranteedRetrievalHits += 1;
        retrievalPoints += 1;
      } else if (bestProb >= 0.5) {
        retrievalPoints += 0.7;
      } else {
        retrievalPoints += bestProb;
      }
    }
    const retrievalRatio = chains.length > 0 ? retrievalPoints / chains.length : 0.5;
    const banBonusScore = clamp(
      (0.6 * favBanRatio + 0.4 * retrievalRatio) * 100,
      0,
      100,
    );

    const stackUnits = card.stackingEngine.coreUnits;
    const aliveStackingCoreCount = stackUnits.filter((u) =>
      isUnitAliveById(banResult, u.charId),
    ).length;
    const stackUnitRatio =
      stackUnits.length > 0 ? aliveStackingCoreCount / stackUnits.length : 1;

    const primaryBonds = card.stackingEngine.primaryBonds;
    const primaryBondRatio =
      primaryBonds.length > 0
        ? primaryBonds.filter((b) => !bannedBondSet.has(b)).length /
          primaryBonds.length
        : 1;

    const stackCapScore = clamp(
      (0.7 * stackUnitRatio + 0.3 * primaryBondRatio) * 100,
      0,
      100,
    );

    const declaredPivots = card.banConstraints.pivotTargets;
    const pivotScore =
      declaredPivots.length > 0
        ? clamp((alivePivotTargets.length / declaredPivots.length) * 100, 0, 100)
        : 50;

    const freshnessScore = clamp(
      (0.6 * clamp(card.meta.freshnessWeight, 0, 1) +
        0.4 * clamp(card.meta.confidence, 0, 1)) *
        100,
      0,
      100,
    );

    // 2-axis Practical Evaluation
    const formationEval = evaluateFormationAxis({
      bundle,
      banResult,
      bannedBondSet,
      card,
      retrievalRatio,
      guaranteedRetrievalHits,
      favBanRatio,
      matchedFavorableBans,
      diyRatio,
    });

    const ceilingEval = evaluateCeilingAxis({
      bundle,
      banResult,
      bannedBondSet,
      card,
      stackCapScore,
      mainCarryRatio,
      subCarryRatio,
    });

    const balancedScore = round2(
      0.5 * formationEval.result.score + 0.5 * ceilingEval.result.score,
    );

    const practical: PracticalArchetypeEval = {
      formation: formationEval.result,
      ceiling: ceilingEval.result,
      balancedScore,
      econPluginsAlive: formationEval.econPluginsAlive,
      econPluginsBanned: formationEval.econPluginsBanned,
      universalStackersAlive: ceilingEval.universalStackersAlive,
      universalStackersBanned: ceilingEval.universalStackersBanned,
      supportAmplifiersAlive: ceilingEval.supportAmplifiersAlive,
      supportAmplifiersBanned: ceilingEval.supportAmplifiersBanned,
    };

    let governanceMultiplier = 1;
    if (card.verificationStatus === 'theorycrafted') {
      governanceMultiplier = clamp(theorycraftedPenalty, 0, 1);
    } else if (
      card.verificationStatus === 'needs_review' ||
      card.meta.status === 'needs_review'
    ) {
      governanceMultiplier = clamp(needsReviewPenalty, 0, 1);
    }

    const finalScore = hard.passed
      ? round2(practical.balancedScore * governanceMultiplier)
      : 0;

    const score: ArchetypeScoreBreakdown = {
      coreScore: round2(coreScore),
      banBonusScore: round2(banBonusScore),
      stackCapScore: round2(stackCapScore),
      pivotScore: round2(pivotScore),
      freshnessScore: round2(freshnessScore),
      rawWeightedScore: practical.balancedScore,
      governanceMultiplier,
      finalScore,
      matchedFavorableBans,
      guaranteedRetrievalHits,
      aliveStackingCoreCount,
      totalStackingCoreCount: stackUnits.length,
      alivePivotTargets,
    };

    const rec: RecommendedArchetypeResult = {
      card,
      status: hard.passed ? 'playable' : 'blocked',
      verificationBadge: card.verificationStatus,
      practical,
      score,
      missingBonds: hard.missingBonds,
      missingUnits: hard.missingUnits,
      availablePivotTargets: alivePivotTargets,
      warnings,
    };

    if (hard.passed) {
      playable.push(rec);
    } else {
      blocked.push(rec);
    }
  }

  playable.sort((a, b) => {
    const metricDiff = getSortMetric(b, sortBy) - getSortMetric(a, sortBy);
    if (Math.abs(metricDiff) > 1e-9) {
      return metricDiff;
    }
    const balancedDiff = b.score.finalScore - a.score.finalScore;
    if (Math.abs(balancedDiff) > 1e-9) {
      return balancedDiff;
    }
    if (a.verificationBadge !== b.verificationBadge) {
      const rank = { verified: 0, needs_review: 1, theorycrafted: 2 };
      return rank[a.verificationBadge] - rank[b.verificationBadge];
    }
    return a.card.archetypeId.localeCompare(b.card.archetypeId);
  });

  return {
    banResult,
    playable,
    blocked,
    filteredOut,
  };
}

/**
 * Compact deterministic match context packer (§4.5.2) for optional user-triggered AI deep chat.
 * Pure local function (zero network calls); caps output concisely for <= 2.5K tokens
 * and injects Ban-filtered practical tactical heuristics.
 */
export function packDeterministicContext(params: {
  bundle: StrongholdBundle;
  recommendations: RecommendResult;
  radar?: ForwardRadarResult;
  heuristics?: TacticalHeuristic[];
  userHeuristics?: TacticalHeuristic[];
  maxArchetypes?: number;
  maxGuaranteedOpps?: number;
  maxHeuristics?: number;
}): Record<string, unknown> {
  const {
    bundle,
    recommendations,
    radar,
    heuristics,
    userHeuristics,
    maxArchetypes = 3,
    maxGuaranteedOpps = 8,
    maxHeuristics = 6,
  } = params;
  const { banResult } = recommendations;

  const topPlayable = recommendations.playable.slice(0, maxArchetypes);
  const topArchetypeId = topPlayable[0]?.card.archetypeId;
  const focusBondIds = Array.from(
    new Set(
      topPlayable.flatMap((r) => [
        ...r.card.stackingEngine.primaryBonds,
        ...r.practical.econPluginsAlive,
      ]),
    ),
  );

  // Recall & strictly Ban-filter tactical heuristics (supports explicit list or bundle + user merge)
  const effectiveBundle: StrongholdBundle = heuristics
    ? { ...bundle, heuristics }
    : bundle;

  const recalled = recallHeuristics({
    bundle: effectiveBundle,
    banResult,
    archetypeId: topArchetypeId,
    focusBondIds,
    userHeuristics,
    maxResults: maxHeuristics,
  });

  // Collect compact mechanics compatibility notes for key stackers & amplifiers in top archetypes
  const keyUnitIds = new Set<string>();
  for (const rec of topPlayable) {
    for (const cu of rec.card.stackingEngine.coreUnits) {
      keyUnitIds.add(cu.charId);
    }
    for (const amp of rec.practical.supportAmplifiersAlive.slice(0, 3)) {
      keyUnitIds.add(amp);
    }
    for (const univ of rec.practical.universalStackersAlive.slice(0, 2)) {
      keyUnitIds.add(univ);
    }
  }
  const unitMechanicsNotes: Array<{
    charId: string;
    name: string;
    timings: string[];
    canReceiveCapMult: boolean;
    canBeCopiedBySaria: boolean;
    note: string;
  }> = [];
  for (const uid of keyUnitIds) {
    if (unitMechanicsNotes.length >= 6) break;
    const u = bundle.units.find((x) => x.charId === uid || x.chessId === uid);
    if (!u || u.isDiySlot) continue;
    const compat = computeUnitMechanicsCompatibility(u);
    unitMechanicsNotes.push({
      charId: u.charId,
      name: u.name,
      timings: compat.triggerTimings,
      canReceiveCapMult: compat.canReceiveCapMult,
      canBeCopiedBySaria: compat.canBeCopiedBySaria,
      note:
        compat.stackingSubjectNote.length > 68
          ? `${compat.stackingSubjectNote.slice(0, 68)}…`
          : compat.stackingSubjectNote,
    });
  }

  return {
    patch: `${bundle.manifest.seasonId}:${bundle.manifest.patchVersion}`,
    mode: banResult.modeName ?? banResult.modeId ?? 'custom',
    bannedBonds: banResult.effectiveBannedBondIds,
    aliveBonds: banResult.aliveBondIds,
    tierCompression: Object.fromEntries(
      ([1, 2, 3, 4, 5, 6] as const).map((t) => [
        `T${t}`,
        `${banResult.tierStats[t].aliveVisibleShopUnits}/${banResult.tierStats[t].totalVisibleShopUnits}`,
      ]),
    ),
    topArchetypes: topPlayable.map((r) => ({
      id: r.card.archetypeId,
      title: r.card.title,
      badge: r.verificationBadge,
      score: r.score.finalScore,
      formation: `${r.practical.formation.tier}(${r.practical.formation.score})`,
      ceiling: `${r.practical.ceiling.tier}(${r.practical.ceiling.score})`,
      econPluginsAlive: r.practical.econPluginsAlive,
      matchedFavorableBans: r.score.matchedFavorableBans,
      pivots: r.availablePivotTargets,
    })),
    guaranteedRetrievals: (radar?.guaranteed ?? [])
      .slice(0, maxGuaranteedOpps)
      .map((o) => ({
        anchor: o.anchor.name,
        target: o.target.name,
        level: o.shopLevelL,
        tool: o.tool,
        emptyFallback: o.isEmptySetFallback,
      })),
    unitMechanicsNotes,
    tacticalHeuristics: recalled.heuristics.map((h) => ({
      id: h.id,
      category: h.category,
      title: h.title,
      summary: h.summary,
    })),
  };
}
