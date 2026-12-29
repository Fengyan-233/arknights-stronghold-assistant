import type {
  ArchetypeCard,
  BondDef,
  EquipDef,
  GarrisonDef,
  ModeDef,
  StrongholdBundle,
  UnitDef,
} from '@weishu/shared-types';

function makeBond(partial: Partial<BondDef> & Pick<BondDef, 'bondId' | 'name' | 'category'>): BondDef {
  return {
    identifier: partial.category === 'core' ? 1 : 0,
    activeCounts: partial.category === 'core' ? [3, 6] : [2],
    activeType: 'BATTLE',
    noStack: partial.category === 'special',
    noSelect: false,
    immuneToBan: partial.category === 'special',
    weight: partial.category === 'special' ? 0 : 10,
    buffBlackboard: {},
    descRendered: `${partial.name}盟约`,
    ...partial,
  };
}

function makeUnit(
  partial: Partial<UnitDef> & Pick<UnitDef, 'chessId' | 'charId' | 'name' | 'tier' | 'bondIds'>,
): UnitDef {
  const coreIds = new Set([
    'yanShip',
    'sargonShip',
    'victoriaShip',
    'kjeragShip',
    'aegirShip',
    'siracusaShip',
    'kazimierzShip',
    'ursusShip',
    'iberiaShip',
    'leithanienShip',
  ]);
  return {
    buyCost: partial.tier === 1 ? 2 : partial.tier <= 4 ? 3 : 4,
    sellPrice: 1,
    firstBondId: partial.bondIds[0],
    coreBondIds: partial.bondIds.filter((b) => coreIds.has(b)),
    subBondIds: partial.bondIds.filter((b) => !coreIds.has(b)),
    isHidden: false,
    isSpecialPolicyUnit: false,
    isDiySlot: false,
    defaultSkillId: 'skchr_default_1',
    baseStats: {
      maxHp: 2000,
      atk: 800,
      def: 300,
      magicResistance: 0,
      baseAttackTime: 1.0,
      damageType: 'PHYS',
    },
    garrisons: { normal: [], elite: [] },
    ...partial,
  };
}

export const MOCK_BONDS: BondDef[] = [
  makeBond({ bondId: 'yanShip', name: '炎', category: 'core', identifier: 1, buffBlackboard: { atk_base: 0.23, atk_per_stack: 0.009 } }),
  makeBond({ bondId: 'sargonShip', name: '萨尔贡', category: 'core', identifier: 2, transferEquipId: 'trap_sargon_tea' }),
  makeBond({ bondId: 'victoriaShip', name: '维多利亚', category: 'core', identifier: 3 }),
  makeBond({
    bondId: 'kjeragShip',
    name: '谢拉格',
    category: 'core',
    identifier: 4,
    transferEquipId: 'trap_kjerag_ice',
    buffBlackboard: { indep_dmg_base: 1.35, indep_dmg_per_stack: 0.01 },
  }),
  makeBond({ bondId: 'aegirShip', name: '阿戈尔', category: 'core', identifier: 5 }),
  makeBond({ bondId: 'siracusaShip', name: '叙拉古', category: 'core', identifier: 6 }),
  makeBond({ bondId: 'kazimierzShip', name: '卡西米尔', category: 'core', identifier: 7 }),
  makeBond({ bondId: 'ursusShip', name: '乌萨斯', category: 'core', identifier: 8 }),
  makeBond({ bondId: 'iberiaShip', name: '伊比利亚', category: 'core', identifier: 9 }),
  makeBond({ bondId: 'leithanienShip', name: '莱塔尼亚', category: 'core', identifier: 10 }),

  makeBond({ bondId: 'precisionShip', name: '精准', category: 'sub_combat', buffBlackboard: { atk_base: 0.15, atk_per_stack: 0.005 } }),
  makeBond({ bondId: 'swiftShip', name: '迅捷', category: 'sub_combat', buffBlackboard: { aspd_base: 15, aspd_per_stack: 0.5 } }),
  makeBond({ bondId: 'skillfulShip', name: '灵巧', category: 'sub_combat' }),
  makeBond({ bondId: 'gatherShip', name: '聚合', category: 'sub_combat' }),
  makeBond({ bondId: 'arcaneShip', name: '奥术', category: 'sub_combat' }),
  makeBond({ bondId: 'guardShip', name: '坚守', category: 'sub_combat' }),

  makeBond({ bondId: 'investorShip', name: '投资人', category: 'sub_bench', activeCounts: [3], activeType: 'ALL', weight: 0 }),
  makeBond({ bondId: 'miracleShip', name: '奇迹', category: 'sub_bench', activeCounts: [2], activeType: 'ALL' }),

  makeBond({ bondId: 'harmonyShip', name: '调和', category: 'special', activeCounts: [1], noStack: true, immuneToBan: true }),
  makeBond({ bondId: 'assistShip', name: '协防干员', category: 'special', activeCounts: [2], noStack: true, immuneToBan: true }),
  makeBond({ bondId: 'soloShip', name: '独行', category: 'special', activeCounts: [1], noStack: true, immuneToBan: true }),
  makeBond({ bondId: 'ultimateShip', name: '绝技', category: 'special', activeCounts: [2, 5], noStack: true, noSelect: true, immuneToBan: true }),
];

export const PEPE_NORMAL_GARRISONS: GarrisonDef[] = [
  {
    garrisonId: 'garrison_49',
    garrisonGroupKey: 'pepe_self',
    isElite: false,
    kind: 'bond_self',
    eventTypeDesc: '持续叠加',
    directionMasks: ['self'],
    baseDelta: 1,
    baseCap: 9,
    descRendered: '周围8格敌我沉睡/眩晕时，自身已激活盟约+1（上限9）',
  },
  {
    garrisonId: 'garrison_237',
    garrisonGroupKey: 'pepe_back',
    isElite: false,
    kind: 'bond_allinrange',
    eventTypeDesc: '持续叠加',
    directionMasks: ['back_1'],
    baseDelta: 1,
    baseCap: 9,
    descRendered: '周围8格敌我沉睡/眩晕时，身后一格干员已激活盟约+1（上限9）',
  },
];

export const PEPE_ELITE_GARRISONS: GarrisonDef[] = [
  {
    ...PEPE_NORMAL_GARRISONS[0]!,
    garrisonId: 'garrison_49_e',
    isElite: true,
    baseDelta: 2,
    baseCap: 18,
  },
  {
    ...PEPE_NORMAL_GARRISONS[1]!,
    garrisonId: 'garrison_237_e',
    isElite: true,
    baseDelta: 2,
    baseCap: 18,
  },
];

export const MOCK_UNITS: UnitDef[] = [
  // Multi-core units
  makeUnit({
    chessId: 'chess_degenbrecher',
    charId: 'char_4116_blkkgt',
    name: '锏',
    tier: 6,
    bondIds: ['kjeragShip', 'kazimierzShip', 'leithanienShip'],
  }),
  makeUnit({
    chessId: 'chess_viviana',
    charId: 'char_4098_vvana',
    name: '薇薇安娜',
    tier: 5,
    bondIds: ['leithanienShip', 'kazimierzShip', 'arcaneShip'],
    garrisons: {
      normal: [
        {
          garrisonId: 'garrison_vvana_n',
          isElite: false,
          kind: 'cap_add',
          eventTypeDesc: '上限提升',
          directionMasks: ['global_same_bond'],
          maxAdd: 7,
          descRendered: '全图同盟约其他干员上限+7',
        },
      ],
      elite: [
        {
          garrisonId: 'garrison_vvana_e',
          isElite: true,
          kind: 'cap_add',
          eventTypeDesc: '上限提升',
          directionMasks: ['global_same_bond'],
          maxAdd: 14,
          descRendered: '全图同盟约其他干员上限+14',
        },
      ],
    },
  }),
  makeUnit({
    chessId: 'chess_blaze2',
    charId: 'char_1040_blaze2',
    name: '烛煌',
    tier: 5,
    bondIds: ['yanShip', 'victoriaShip', 'swiftShip'],
  }),

  // Four-courtyard stacking core units
  makeUnit({
    chessId: 'chess_pepe',
    charId: 'char_4058_pepe',
    name: '佩佩',
    tier: 5,
    bondIds: ['sargonShip', 'skillfulShip'],
    garrisons: {
      normal: PEPE_NORMAL_GARRISONS,
      elite: PEPE_ELITE_GARRISONS,
    },
  }),
  makeUnit({
    chessId: 'chess_svash2',
    charId: 'char_1045_svash2',
    name: '凛御银灰',
    tier: 5,
    bondIds: ['kjeragShip', 'skillfulShip', 'investorShip'],
    garrisons: {
      normal: [
        {
          garrisonId: 'garrison_svash2_n',
          isElite: false,
          kind: 'cap_mult',
          eventTypeDesc: '上限乘算',
          directionMasks: ['self', 'front_1'],
          filterBondIds: ['kjeragShip', 'skillfulShip'],
          maxFactor: 0.75,
          descRendered: '自身及身前一格【谢拉格】【灵巧】干员叠层上限+75%',
        },
      ],
      elite: [
        {
          garrisonId: 'garrison_svash2_e',
          isElite: true,
          kind: 'cap_mult',
          eventTypeDesc: '上限乘算',
          directionMasks: ['self', 'front_1'],
          filterBondIds: ['kjeragShip', 'skillfulShip'],
          maxFactor: 1.5,
          descRendered: '自身及身前一格【谢拉格】【灵巧】干员叠层上限+150%',
        },
      ],
    },
  }),
  makeUnit({
    chessId: 'chess_warfarin',
    charId: 'char_171_bldsk',
    name: '华法琳',
    tier: 4,
    bondIds: ['skillfulShip', 'gatherShip'],
    garrisons: {
      normal: [
        {
          garrisonId: 'garrison_warfarin_n',
          isElite: false,
          kind: 'grant_garrison',
          eventTypeDesc: '赋予特质',
          directionMasks: ['front_1'],
          grantedGarrisonId: 'garrison_143_a',
          descRendered: '赋予身前一格干员白华法琳叠层特质（+1，上限7）',
        },
      ],
      elite: [
        {
          garrisonId: 'garrison_warfarin_e',
          isElite: true,
          kind: 'grant_garrison',
          eventTypeDesc: '赋予特质',
          directionMasks: ['front_1'],
          grantedGarrisonId: 'garrison_143_b',
          descRendered: '赋予身前一格干员金华法琳叠层特质（+2，上限14）',
        },
      ],
    },
  }),
  makeUnit({
    chessId: 'chess_amiya',
    charId: 'char_002_amiya',
    name: '阿米娅',
    tier: 5,
    bondIds: ['miracleShip'],
    garrisons: {
      normal: [
        {
          garrisonId: 'garrison_235_a',
          isElite: false,
          kind: 'extra_stack_pierce',
          eventTypeDesc: '穿上限加算',
          directionMasks: ['front_1'],
          extraCnt: 1,
          descRendered: '身前一格干员每次叠层额外+1（无视上限）',
        },
      ],
      elite: [
        {
          garrisonId: 'garrison_235_b',
          isElite: true,
          kind: 'extra_stack_pierce',
          eventTypeDesc: '穿上限加算',
          directionMasks: ['front_1'],
          extraCnt: 2,
          descRendered: '身前一格干员每次叠层额外+2（无视上限）',
        },
      ],
    },
  }),
  makeUnit({
    chessId: 'chess_mon3tr',
    charId: 'char_4179_monstr',
    name: 'Mon3tr',
    tier: 5,
    bondIds: ['assistShip'],
    garrisons: {
      normal: [
        {
          garrisonId: 'garrison_mon3tr_n',
          isElite: false,
          kind: 'cap_mult',
          eventTypeDesc: '上限乘算',
          directionMasks: ['around_8'],
          maxFactor: 0.3,
          descRendered: '周围8格干员叠层上限+30%',
        },
      ],
      elite: [
        {
          garrisonId: 'garrison_mon3tr_e',
          isElite: true,
          kind: 'cap_mult',
          eventTypeDesc: '上限乘算',
          directionMasks: ['around_8'],
          maxFactor: 0.6,
          descRendered: '周围8格干员叠层上限+60%',
        },
      ],
    },
  }),

  // Immune & empty-set comm_device showcase
  makeUnit({
    chessId: 'chess_civilight',
    charId: 'char_4134_cetsyr',
    name: '魔王',
    tier: 6,
    bondIds: ['harmonyShip'],
  }),
  makeUnit({
    chessId: 'chess_special_iron',
    charId: 'char_special_iron',
    name: '暴躁铁皮',
    tier: 1,
    bondIds: ['harmonyShip'],
    isSpecialPolicyUnit: true,
  }),

  // Investor / Kjerag / Swift / Ursus retrieval & chain units
  makeUnit({
    chessId: 'chess_investor_t1',
    charId: 'char_inv_1',
    name: '投资锚点甲',
    tier: 1,
    bondIds: ['investorShip'],
  }),
  makeUnit({
    chessId: 'chess_investor_t2',
    charId: 'char_inv_2',
    name: '投资干员乙',
    tier: 2,
    bondIds: ['investorShip', 'yanShip'],
  }),
  makeUnit({
    chessId: 'chess_investor_t3',
    charId: 'char_inv_3',
    name: '投资干员丙',
    tier: 3,
    bondIds: ['investorShip', 'kjeragShip'],
  }),
  makeUnit({
    chessId: 'chess_investor_t4',
    charId: 'char_inv_4',
    name: '投资干员丁',
    tier: 4,
    bondIds: ['investorShip', 'victoriaShip'],
  }),
  makeUnit({
    chessId: 'chess_investor_t4b',
    charId: 'char_inv_4b',
    name: '投资干员戊',
    tier: 4,
    bondIds: ['investorShip', 'sargonShip'],
  }),

  // Snowhunt + Tocka + Kjerag/Swift units
  makeUnit({
    chessId: 'chess_snhunt',
    charId: 'char_4211_snhunt',
    name: '雪猎',
    tier: 2,
    bondIds: ['kjeragShip', 'precisionShip'],
  }),
  makeUnit({
    chessId: 'chess_pramanix',
    charId: 'char_174_slbell',
    name: '初雪',
    tier: 3,
    bondIds: ['kjeragShip', 'assistShip', 'swiftShip'],
    garrisons: {
      normal: [
        {
          garrisonId: 'garrison_pramanix_n',
          isElite: false,
          kind: 'bond_by_id',
          eventTypeDesc: '持续叠加',
          directionMasks: ['self'],
          targetBondIds: ['kjeragShip'],
          baseDelta: 1,
          baseCap: 16,
          descRendered: '攻击范围冻结敌人时，谢拉格+1（上限16）',
        },
      ],
      elite: [
        {
          garrisonId: 'garrison_pramanix_e',
          isElite: true,
          kind: 'bond_by_id',
          eventTypeDesc: '持续叠加',
          directionMasks: ['self'],
          targetBondIds: ['kjeragShip'],
          baseDelta: 2,
          baseCap: 32,
          descRendered: '攻击范围冻结敌人时，谢拉格+2（上限32）',
        },
      ],
    },
  }),
  makeUnit({
    chessId: 'chess_gnosis',
    charId: 'char_206_gnosis',
    name: '灵知',
    tier: 4,
    bondIds: ['kjeragShip'],
  }),
  makeUnit({
    chessId: 'chess_tocka',
    charId: 'char_4244_tocka',
    name: '冻河',
    tier: 5,
    bondIds: ['ursusShip', 'swiftShip'],
  }),
  makeUnit({
    chessId: 'chess_ursus_t1',
    charId: 'char_ursus_1',
    name: '折桠',
    tier: 1,
    bondIds: ['ursusShip'],
  }),
  makeUnit({
    chessId: 'chess_meteorite',
    charId: 'char_219_meteo',
    name: '陨星',
    tier: 1,
    bondIds: ['swiftShip'],
  }),
  makeUnit({
    chessId: 'chess_w',
    charId: 'char_113_cqbw',
    name: 'W',
    tier: 4,
    bondIds: ['swiftShip'],
  }),

  // Chain search bridge: T1(guardShip) -> T3(guardShip, ursusShip) -> T5(冻河 ursusShip)
  makeUnit({
    chessId: 'chess_guard_t1',
    charId: 'char_guard_1',
    name: '坚守起点',
    tier: 1,
    bondIds: ['guardShip'],
  }),
  makeUnit({
    chessId: 'chess_ursus_bridge_t3',
    charId: 'char_ursus_bridge_3',
    name: '乌萨斯中转',
    tier: 3,
    bondIds: ['ursusShip', 'guardShip'],
  }),

  // Operator exclusive pool: Gladiia + Abyssal Hunters
  makeUnit({
    chessId: 'chess_glady',
    charId: 'char_474_glady',
    name: '歌蕾蒂娅',
    tier: 5,
    bondIds: ['aegirShip'],
  }),
  makeUnit({
    chessId: 'chess_specter',
    charId: 'char_143_ghost',
    name: '幽灵鲨',
    tier: 3,
    bondIds: ['aegirShip'],
  }),
  makeUnit({
    chessId: 'chess_andreana',
    charId: 'char_204_platnm_and',
    name: '安哲拉',
    tier: 2,
    bondIds: ['aegirShip', 'precisionShip'],
  }),
  makeUnit({
    chessId: 'chess_ulpianus_sub',
    charId: 'char_deep_patrol',
    name: '深巡',
    tier: 3,
    bondIds: ['aegirShip', 'guardShip'],
  }),
  makeUnit({
    chessId: 'chess_skadi',
    charId: 'char_263_skadi',
    name: '斯卡蒂',
    tier: 4,
    bondIds: ['aegirShip'],
  }),

  // DIY slot unit
  makeUnit({
    chessId: 'chess_diy_yan',
    charId: 'char_diy_yan',
    name: '自选炎干员',
    tier: 6,
    bondIds: ['yanShip'],
    isDiySlot: true,
  }),
];

export const MOCK_EQUIPS: EquipDef[] = [
  {
    trapId: 'trap_isomer',
    name: '变形同构体',
    tier: 6,
    price: 3,
    isNonShop: false,
    noMerge: false,
    canGiveBond: true,
    canFuse: false,
    buffEffects: [],
    descRendered: '配合含盟约装备为携带者新增对应盟约（不改第一盟约）',
  },
  {
    trapId: 'trap_sargon_tea',
    name: '萨尔贡浓茶',
    tier: 3,
    price: 3,
    isNonShop: false,
    noMerge: false,
    canGiveBond: false,
    giveBondId: 'sargonShip',
    canFuse: false,
    buffEffects: [{ stat: 'atk_direct_mult', value: 0.2, eliteValue: 0.4 }],
    descRendered: '攻击力+20%（进阶+40%），可配合变形同构体转职萨尔贡',
  },
  {
    trapId: 'trap_kjerag_ice',
    name: '谢拉格不融冰',
    tier: 3,
    price: 3,
    isNonShop: false,
    noMerge: false,
    canGiveBond: false,
    giveBondId: 'kjeragShip',
    canFuse: false,
    buffEffects: [{ stat: 'indep_dmg', value: 0.25, eliteValue: 0.5 }],
    descRendered: '独立增伤+25%（进阶+50%），可配合变形同构体转职谢拉格',
  },
  {
    trapId: 'trap_comm_device',
    name: '简易通讯机',
    tier: 2,
    price: 2,
    isNonShop: false,
    noMerge: false,
    canGiveBond: false,
    canFuse: false,
    retrievalKind: 'comm_device',
    buffEffects: [],
    descRendered: '销毁干员获取同第一盟约干员；空集时100%返还同名干员',
  },
  {
    trapId: 'trap_pager',
    name: '寻呼模块',
    tier: 4,
    price: 4,
    isNonShop: false,
    noMerge: true,
    canGiveBond: false,
    canFuse: false,
    retrievalKind: 'pager_module',
    buffEffects: [],
    descRendered: '展示至多3名同第一盟约候选干员，免费3选1',
  },
];

export const MOCK_MODES: ModeDef[] = [
  {
    modeId: 'mode_multi_funny',
    name: '标准模拟',
    activeBondIdList: ['yanShip', 'sargonShip', 'victoriaShip', 'kjeragShip', 'siracusaShip', 'ursusShip', 'iberiaShip', 'leithanienShip', 'precisionShip', 'swiftShip', 'gatherShip', 'arcaneShip', 'guardShip', 'harmonyShip', 'assistShip'],
    inactiveBondIdList: ['aegirShip', 'kazimierzShip', 'skillfulShip', 'miracleShip', 'investorShip', 'soloShip', 'ultimateShip'],
  },
  {
    modeId: 'mode_endless',
    name: '绝境模拟',
    activeBondIdList: MOCK_BONDS.map((b) => b.bondId),
    inactiveBondIdList: [],
    defaultBanQuota: { coreBanCount: 3, subBanCount: 3 },
  },
];

export function makeArchetype(
  partial: Partial<ArchetypeCard> & Pick<ArchetypeCard, 'archetypeId' | 'title'>,
): ArchetypeCard {
  return {
    origin: 'community_extracted',
    verificationStatus: 'verified',
    meta: {
      seasonId: 'act3autochess',
      patchVersion: 'V3_1_1',
      patchEffectiveDate: '2026-12-02T16:00:00+08:00',
      applicableModes: ['mode_endless'],
      status: 'active',
      confidence: 0.9,
      freshnessWeight: 0.95,
    },
    banConstraints: {
      mustAliveBonds: ['kjeragShip'],
      mustAliveUnits: ['char_4116_blkkgt'],
      favorableBans: ['yanShip', 'victoriaShip'],
      pivotTargets: [],
    },
    startupAndEconomy: {
      recommendedStrategies: [],
      recommendedDiyUnits: [],
      earlyTransition: '1-3阶谢拉格过渡',
      levelingRhythm: '4本搜灵知，5本找核心',
    },
    stackingEngine: {
      primaryBonds: ['kjeragShip'],
      secondaryBonds: [],
      coreUnits: [{ charId: 'char_174_slbell', preferRank: 'elite', role: 'stacker' }],
      positionTopology: [],
    },
    transferAndRetrieval: {
      transfers: [],
      retrievalChains: [],
      keyFusions: [],
    },
    terminalCarries: {
      mainCarries: ['char_4116_blkkgt'],
      subCarries: ['char_206_gnosis'],
      substitutes: {},
      requires9PopDoc: false,
    },
    pitfallsAndCounters: {
      pitfalls: [],
      bossCounters: [],
    },
    sources: [],
    ...partial,
  };
}

export function createMockBundle(archetypes: ArchetypeCard[] = []): StrongholdBundle {
  return {
    manifest: {
      schemaVersion: '1.0.0',
      bundleVersion: '2026.12.28.1',
      gameDataVersion: 'VersionControl:80.4.0',
      seasonId: 'act3autochess',
      patchVersion: 'V3_1_1',
      patchEffectiveDate: '2026-12-02T16:00:00+08:00',
      changelogSummary: ['测试数据包'],
      sha256: 'mock-sha256',
    },
    modes: MOCK_MODES,
    bonds: MOCK_BONDS,
    units: MOCK_UNITS,
    equips: MOCK_EQUIPS,
    strategies: [],
    archetypes,
    transitionModules: [],
    mechanicsConfig: {
      multiCapMultMode: 'additive_in_bucket',
      capRemainderMode: 'truncate_to_cap',
      warfarinMixedCapShared: false,
      pepeBackAmiyaTarget: 'pepe',
      retrievalSamplingWeight: 'uniform',
    },
  };
}
