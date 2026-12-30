import { describe, expect, it } from 'vitest';
import {
  calculateAttackFrames,
  calculateDps,
  calculateDpsCurve,
  calculateSingleTraitStacking,
  calculateStackingSetup,
  compareRankStacking,
  evaluateBondAtStacks,
  findReverseRetrievalPaths,
  packDeterministicContext,
  recommendArchetypes,
  scanRetrievalOpportunities,
  simulateBanPool,
} from '@weishu/core-engine';
import { getEmbeddedBundle } from '../../platform/bundleLoader';
import {
  buildImportedStackingSetup,
  buildStackingPreset,
  getTransferableBonds,
} from '../stackingPresets';
import {
  DEFAULT_DEF_SWEEP,
  DEFAULT_RES_SWEEP,
  getBondBuffSummary,
  parseNumberList,
  parseSafeNumber,
  safeFinite,
} from '../dpsHelpers';
import {
  filterOpportunities,
  formatProbPct,
  opportunityToChainPath,
} from '../retrievalHelpers';
import {
  buildChatCompletionsUrl,
  createUserHeuristicId,
  HEURISTIC_CATEGORY_LIST,
  isValidHttpUrl,
  parseHeuristicsJson,
  PRACTICAL_TIER_STYLE,
  QUICK_AI_HEURISTIC_PROMPTS,
  RECOMMEND_SORT_OPTIONS,
  serializeHeuristicsToYaml,
  VERIFICATION_BADGE_MAP,
} from '../recommendHelpers';

describe('M2 Phase 2 Panels — Pure Logic & Engine Integration Tests', () => {
  const bundle = getEmbeddedBundle();
  const baseBan = simulateBanPool({ bundle, bannedBondIds: [] });

  describe('Task A: StackingCalculatorPanel helpers & real calculateStackingSetup presets', () => {
    it('detects Warfarin downgrade loss (105 normal vs 84 elite = 21 loss)', () => {
      const cmp = compareRankStacking({
        normal: { baseDelta: 1, baseCap: 7 },
        elite: { baseDelta: 2, baseCap: 14 },
        maxAdds: [14],
        extraCnts: [2, 2],
      });
      expect(cmp.normal.total).toBe(105);
      expect(cmp.elite.total).toBe(84);
      expect(cmp.eliteIsWorse).toBe(true);
      expect(cmp.stackLossOnUpgrade).toBe(21);
      expect(cmp.warningMessage).toContain('严禁合金降次预警');
    });

    it('varies output across MechanicsConfig modes', () => {
      const addMode = calculateSingleTraitStacking({
        baseDelta: 2,
        baseCap: 10,
        maxFactors: [0.5, 0.5],
        multiCapMultMode: 'additive_in_bucket',
      });
      const chainMode = calculateSingleTraitStacking({
        baseDelta: 2,
        baseCap: 10,
        maxFactors: [0.5, 0.5],
        multiCapMultMode: 'multiplicative_chain',
      });
      expect(chainMode.capEff).toBeGreaterThan(addMode.capEff);

      const truncate = calculateSingleTraitStacking({
        baseDelta: 3,
        baseCap: 10,
        capRemainderMode: 'truncate_to_cap',
      });
      const overflow = calculateSingleTraitStacking({
        baseDelta: 3,
        baseCap: 10,
        capRemainderMode: 'allow_overflow',
      });
      const strictFloor = calculateSingleTraitStacking({
        baseDelta: 3,
        baseCap: 10,
        capRemainderMode: 'strict_floor',
      });
      expect(truncate.baseTotal).toBe(10);
      expect(overflow.baseTotal).toBe(12);
      expect(strictFloor.baseTotal).toBe(9);
    });

    it('runs calculateStackingSetup on siheyuan preset with non-zero real bondTotals and traits', () => {
      let seq = 1;
      const siheyuan = buildStackingPreset(bundle, 'siheyuan', () => `s_${seq++}`);
      expect(siheyuan.missingNames).toEqual([]);
      expect(siheyuan.units.length).toBe(4);
      expect(siheyuan.relations.length).toBe(4);

      const res = calculateStackingSetup({
        bundle,
        units: siheyuan.units,
        relations: siheyuan.relations,
      });
      expect(res.perTraitResults.length).toBe(3);
      expect(res.activatedBondIds).toContain('skillfulShip');
      expect(res.bondTotals['skillfulShip']).toBeGreaterThan(100);
    });

    it('runs calculateStackingSetup on warfarin_downgrade preset and emits real ELITE_DOWNGRADE_LOSS (105 -> 84)', () => {
      let seq = 1;
      const wf = buildStackingPreset(bundle, 'warfarin_downgrade', () => `w_${seq++}`);
      expect(wf.missingNames).toEqual([]);
      expect(wf.units.length).toBe(5);
      expect(wf.relations.length).toBe(3);

      const normalResult = calculateStackingSetup({
        bundle,
        units: wf.units,
        relations: wf.relations,
      });

      expect(normalResult.perTraitResults.length).toBe(1);
      const trait = normalResult.perTraitResults[0]!;
      expect(trait.ownerName).toBe('艾雅法拉');
      expect(trait.sourceName).toBe('华法琳');
      expect(trait.isGranted).toBe(true);
      expect(trait.garrisonId).toBe('garrison_143_a');
      expect(trait.formula.capEff).toBe(21);
      expect(trait.formula.triggersK).toBe(21);
      expect(trait.formula.total).toBe(105);
      expect(normalResult.bondTotals['arcaneShip']).toBe(105);

      const downgradeWarn = normalResult.warnings.find((w) => w.code === 'ELITE_DOWNGRADE_LOSS');
      expect(downgradeWarn).toBeDefined();
      expect(downgradeWarn?.normalTotal).toBe(105);
      expect(downgradeWarn?.eliteTotal).toBe(84);
      expect(downgradeWarn?.loss).toBe(21);

      // Upgrading Warfarin to elite drops real output from 105 to 84 while keeping the downgrade warning
      const eliteUnits = wf.units.map((u) =>
        u.unit.name === '华法琳' ? { ...u, rank: 'elite' as const } : u,
      );
      const eliteResult = calculateStackingSetup({
        bundle,
        units: eliteUnits,
        relations: wf.relations,
      });
      expect(eliteResult.bondTotals['arcaneShip']).toBe(84);
      expect(eliteResult.warnings.some((w) => w.code === 'ELITE_DOWNGRADE_LOSS')).toBe(true);
    });

    it('runs calculateStackingSetup on high_spec preset with real transfer bond, cap_mult, cap_add, and pierce', () => {
      let seq = 1;
      const highSpec = buildStackingPreset(bundle, 'high_spec', () => `h_${seq++}`);
      expect(highSpec.missingNames).toEqual([]);
      expect(highSpec.units.length).toBe(6);

      const addResult = calculateStackingSetup({
        bundle,
        units: highSpec.units,
        relations: highSpec.relations,
        mechanicsConfig: { multiCapMultMode: 'additive_in_bucket' },
      });
      const chainResult = calculateStackingSetup({
        bundle,
        units: highSpec.units,
        relations: highSpec.relations,
        mechanicsConfig: { multiCapMultMode: 'multiplicative_chain' },
      });

      const pepeUnit = highSpec.units.find((u) => u.unit.name === '佩佩')!;
      const pepeBonds = addResult.unitEffectiveBonds[pepeUnit.instanceId]!;
      expect(pepeBonds.firstBondId).toBe('sargonShip');
      expect(pepeBonds.transferredBondIds).toContain('arcaneShip');

      expect(addResult.perTraitResults.length).toBe(3);
      expect(addResult.bondTotals['skillfulShip']).toBeGreaterThan(0);
      expect(addResult.bondTotals['arcaneShip']).toBeGreaterThan(0);
      expect(chainResult.bondTotals['skillfulShip']!).toBeGreaterThan(
        addResult.bondTotals['skillfulShip']!,
      );

      // Verify Pepe's self trait receives SilverAsh + Mon3tr cap_mult, Viviana cap_add, and Amiya pierce
      const pepeSelfTrait = addResult.perTraitResults.find(
        (t) => t.ownerInstanceId === pepeUnit.instanceId && !t.isGranted,
      )!;
      expect(pepeSelfTrait.appliedModifiers.capMultSources.length).toBe(2);
      expect(pepeSelfTrait.appliedModifiers.capAddSources.length).toBe(1);
      expect(pepeSelfTrait.appliedModifiers.extraPierceSources.length).toBe(1);
    });

    it('infers default directional links on imported stacker units and exposes transferable stackable bonds', () => {
      let seq = 1;
      const imported = buildImportedStackingSetup(
        bundle,
        ['char_4058_pepe', 'char_1045_svash2', 'char_171_bldsk', 'char_002_amiya'],
        () => `imp_${seq++}`,
      );
      expect(imported.units.length).toBe(4);
      expect(imported.relations.length).toBeGreaterThanOrEqual(3);

      const res = calculateStackingSetup({
        bundle,
        units: imported.units,
        relations: imported.relations,
      });
      expect(res.bondTotals['skillfulShip']).toBeGreaterThan(0);

      const transferable = getTransferableBonds(bundle);
      expect(transferable.length).toBeGreaterThanOrEqual(10);
      expect(transferable.every((b) => !b.noStack && Boolean(b.transferEquipId))).toBe(true);
    });
  });

  describe('Task B: DpsCalculatorPanel helpers & 30fps / scratch / NaN-safety rules', () => {
    it('computes 4-stage ATK, 4-step DEF shred, 5% scratch floor, and 30fps frames', () => {
      const res = calculateDps({
        baseAtk: 1000,
        baseAttackTime: 1.0,
        damageType: 'PHYS',
        enemyDef: 1000,
        enemyRes: 0,
        directAdd: [100],
        directMult: [0.5],
        finalAdd: [200],
        finalMult: [1.2],
        defShredFlat: [200],
        defShredPct: [0.2],
        defIgnoreFlat: [100],
        defIgnorePct: [0.5],
      });

      expect(res.atkStages.afterDirectAdd).toBe(1100);
      expect(res.atkStages.afterDirectMult).toBeCloseTo(1650);
      expect(res.atkStages.afterFinalAdd).toBeCloseTo(1850);
      expect(res.atkStages.finalPanelAtk).toBeCloseTo(2220);

      // (1000 - 200) * 0.8 = 640 -> 640 - 100 = 540 -> 540 * 0.5 = 270
      expect(res.defenseResolution.effectiveDef).toBeCloseTo(270);
      expect(res.isScratchFloor).toBe(false);

      const scratch = calculateDps({
        baseAtk: 500,
        baseAttackTime: 1.0,
        damageType: 'PHYS',
        enemyDef: 5000,
        enemyRes: 0,
      });
      expect(scratch.isScratchFloor).toBe(true);
      expect(scratch.damagePerHit).toBeCloseTo(25);

      const frame = calculateAttackFrames(1.0, 0);
      expect(frame.attackFrames).toBe(30);
      expect(frame.aspdToNextFrame).not.toBeNull();
    });

    it('sanitizes empty/trailing-comma/invalid numeric inputs without producing NaN or Infinity', () => {
      // Trailing or leading commas/spaces must NOT inject 0 into multiplicative buckets
      expect(parseNumberList('1.3, ')).toEqual([1.3]);
      expect(parseNumberList(' , 100, 0.5，30 , ')).toEqual([100, 0.5, 30]);
      expect(parseNumberList('abc, NaN, Infinity, -Infinity, 2.5')).toEqual([2.5]);
      expect(parseNumberList('   ')).toEqual([]);

      expect(parseSafeNumber('', 800, 0, 1e7)).toBe(800);
      expect(parseSafeNumber('Infinity', 1.0, 0.05, 60)).toBe(1.0);
      expect(parseSafeNumber('-50', 0, 0, 100)).toBe(0);
      expect(parseSafeNumber('250', 0, 0, 100)).toBe(100);
      expect(safeFinite(Number.NaN, 0)).toBe(0);
      expect(safeFinite(Number.POSITIVE_INFINITY, 0)).toBe(0);

      // Edge case: zero ATK & clamped tiny attack time never produce NaN/Infinity
      const edgeRes = calculateDps({
        baseAtk: parseSafeNumber('', 0, 0, 1e7),
        baseAttackTime: parseSafeNumber('', 1.0, 0.05, 60),
        damageType: 'PHYS',
        enemyDef: parseSafeNumber('', 0, 0, 1e7),
        enemyRes: parseSafeNumber('', 0, 0, 100),
      });
      expect(Number.isFinite(edgeRes.dps)).toBe(true);
      expect(Number.isFinite(edgeRes.atkPanel)).toBe(true);
      expect(Number.isFinite(edgeRes.attackFrames)).toBe(true);
    });

    it('summarizes real bond blackboard scaling keys accurately', () => {
      const skillful = bundle.bonds.find((b) => b.bondId === 'skillfulShip')!;
      const preci = bundle.bonds.find((b) => b.bondId === 'preciShip')!;
      const arcane = bundle.bonds.find((b) => b.bondId === 'arcaneShip')!;
      expect(getBondBuffSummary(skillful)).toContain('攻速 10+1/层');
      expect(getBondBuffSummary(preci)).toContain('ATK 0.1+0.012/层');
      expect(getBondBuffSummary(arcane)).toContain('ATK 0.2+0.004/层');
    });

    it('produces monotonic DEF/RES DPS curves', () => {
      const defCurve = calculateDpsCurve(
        { baseAtk: 1200, baseAttackTime: 1.0, damageType: 'PHYS', enemyDef: 0, enemyRes: 0 },
        'enemyDef',
        DEFAULT_DEF_SWEEP,
      );
      expect(defCurve.length).toBe(DEFAULT_DEF_SWEEP.length);
      for (let i = 1; i < defCurve.length; i++) {
        expect(Number.isFinite(defCurve[i]!.dps)).toBe(true);
        expect(defCurve[i]!.dps).toBeLessThanOrEqual(defCurve[i - 1]!.dps);
      }

      const resCurve = calculateDpsCurve(
        { baseAtk: 1200, baseAttackTime: 1.0, damageType: 'ARTS', enemyDef: 0, enemyRes: 0 },
        'enemyRes',
        DEFAULT_RES_SWEEP,
      );
      for (let i = 1; i < resCurve.length; i++) {
        expect(Number.isFinite(resCurve[i]!.dps)).toBe(true);
        expect(resCurve[i]!.dps).toBeLessThanOrEqual(resCurve[i - 1]!.dps);
      }
    });
  });

  describe('Task C: RetrievalPanel helpers & forward/reverse search', () => {
    it('filters opportunities, formats probabilities, and builds highlight paths', () => {
      const radar = scanRetrievalOpportunities({ bundle, banResult: baseBan, levels: [5] });
      expect(radar.totalScannedEvaluations).toBeGreaterThan(0);

      expect(formatProbPct(1)).toBe('100%');
      expect(formatProbPct(0.5)).toBe('50.0%');

      if (radar.guaranteed.length > 0) {
        const opp = radar.guaranteed[0]!;
        const filtered = filterOpportunities(radar.guaranteed, opp.tool, opp.target.name);
        expect(filtered.length).toBeGreaterThanOrEqual(1);
        const path = opportunityToChainPath(opp);
        expect(path.steps.length).toBe(1);
        expect(path.combinedProbability).toBe(opp.probability);
      }
    });

    it('runs reverse chain search on an alive unit and reports banned status cleanly', () => {
      const target = baseBan.aliveUnits.find((u) => u.tier === 6 && !u.isHidden && !u.isDiySlot);
      if (target) {
        const rev = findReverseRetrievalPaths({
          bundle,
          banResult: baseBan,
          targetId: target.chessId,
          maxLevelL: 6,
          maxSteps: 2,
        });
        expect(rev.targetAlive).toBe(true);
        expect(Array.isArray(rev.singleStepPaths)).toBe(true);
        expect(Array.isArray(rev.multiStepPaths)).toBe(true);
      }
    });
  });

  describe('Task D: RecommendPanel helpers, 2-axis practical ratings & heuristics YAML/JSON round-trip', () => {
    it('packs compact deterministic context with zero network calls and normalizes chat URL', () => {
      const rec = recommendArchetypes({
        bundle,
        banResult: baseBan,
        sortBy: 'formation',
        includeTheorycrafted: false,
      });
      const packed = packDeterministicContext({ bundle, recommendations: rec });
      expect(packed).toHaveProperty('patch');
      expect(packed).toHaveProperty('tierCompression');
      expect(packed).toHaveProperty('tacticalHeuristics');
      expect(JSON.stringify(packed).length).toBeLessThan(8000);

      expect(VERIFICATION_BADGE_MAP.verified.label).toBe('实战已验');
      expect(VERIFICATION_BADGE_MAP.needs_review.label).toBe('热修待复核');
      expect(VERIFICATION_BADGE_MAP.theorycrafted.label).toBe('理论构筑·降权');

      expect(RECOMMEND_SORT_OPTIONS.map((o) => o.id)).toEqual([
        'balanced',
        'formation',
        'ceiling',
      ]);
      expect(Object.keys(PRACTICAL_TIER_STYLE)).toEqual(['S', 'A', 'B', 'C']);
      expect(HEURISTIC_CATEGORY_LIST.length).toBe(6);
      expect(QUICK_AI_HEURISTIC_PROMPTS.length).toBe(2);

      expect(buildChatCompletionsUrl('https://api.deepseek.com/v1/')).toBe(
        'https://api.deepseek.com/v1/chat/completions',
      );
      expect(buildChatCompletionsUrl('https://api.deepseek.com/v1/chat/completions')).toBe(
        'https://api.deepseek.com/v1/chat/completions',
      );
      expect(isValidHttpUrl('https://api.deepseek.com/v1')).toBe(true);
      expect(isValidHttpUrl('http://localhost:11434/v1')).toBe(true);
      expect(isValidHttpUrl('')).toBe(false);
      expect(isValidHttpUrl('/relative/path')).toBe(false);
      expect(isValidHttpUrl('javascript:alert(1)')).toBe(false);
    });

    it('serializes heuristics to clean YAML and parses/validates imported heuristics JSON', () => {
      const sample = [
        {
          id: createUserHeuristicId('test'),
          category: 'borrowed_stacker' as const,
          title: '道中借佩佩叠灵巧',
          summary: '四本可先借用佩佩配合凛御银灰拉高层数',
          detail: '第一行细节\n第二行站位：凛御银灰对准佩佩',
          requiredAliveUnits: ['char_4058_pepe'],
          requiredAliveBonds: ['skillfulShip'],
          relatedUnitIds: ['char_4058_pepe', 'char_1045_svash2'],
          relatedBondIds: ['skillfulShip'],
          applicableArchetypeIds: [],
          stage: 'mid' as const,
          origin: 'manual' as const,
          verified: false,
          sourceNote: 'unit-test',
        },
      ];

      const yaml = serializeHeuristicsToYaml(sample);
      expect(yaml).toContain('heuristics:');
      expect(yaml).toContain('category: borrowed_stacker');
      expect(yaml).toContain('requiredAliveUnits: ["char_4058_pepe"]');
      expect(yaml).toContain('detail: |');

      const parsedFromObj = parseHeuristicsJson(JSON.stringify({ heuristics: sample }));
      expect(parsedFromObj.length).toBe(1);
      expect(parsedFromObj[0]!.title).toBe('道中借佩佩叠灵巧');

      const parsedFromArr = parseHeuristicsJson(JSON.stringify(sample));
      expect(parsedFromArr.length).toBe(1);

      expect(() => parseHeuristicsJson('{bad json')).toThrow();
      expect(() => parseHeuristicsJson('{"heuristics": []}')).toThrow();
    });

    it('evaluates real bundle bond formulas at custom stack counts including noStack bonds', () => {
      const swift = bundle.bonds.find((b) => b.bondId === 'swiftShip');
      expect(swift).toBeDefined();
      if (swift) {
        const at0 = evaluateBondAtStacks(swift, 0);
        const at229 = evaluateBondAtStacks(swift, 229);
        expect(at0.noStack).toBe(false);
        expect(at229.stacks).toBe(229);
        expect(at229.renderedAtStacks.length).toBeGreaterThan(0);
        expect(at229.renderedAtStacks).not.toBe(at0.renderedAtStacks);
      }

      const noStackBond = bundle.bonds.find((b) => b.noStack);
      if (noStackBond) {
        const fixed = evaluateBondAtStacks(noStackBond, 100);
        expect(fixed.noStack).toBe(true);
        expect(fixed.renderedAtStacks.length).toBeGreaterThan(0);
      }
    });
  });
});
