import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { StrongholdBundle } from '@weishu/shared-types';
import { simulateBanPool } from '../src/banEngine.js';
import { calculateDps } from '../src/dpsEngine.js';
import {
  evaluateRetrievalCandidates,
  findReverseRetrievalPaths,
  scanRetrievalOpportunities,
} from '../src/searchEngine.js';
import { calculateStackingSetup } from '../src/stackingEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BUNDLE_PATH = path.resolve(__dirname, '../../../data/dist/bundle.json');
const hasRealBundle = fs.existsSync(BUNDLE_PATH);

describe('Real Bundle Contract Integration (data/dist/bundle.json)', () => {
  it.skipIf(!hasRealBundle)(
    'validates real bundle schema, Ban engine, 魔王 empty-set retrieval, 4-courtyard stacking & DPS end-to-end',
    () => {
      const raw = fs.readFileSync(BUNDLE_PATH, 'utf-8');
      const bundle = JSON.parse(raw) as StrongholdBundle;

      // 1. Contract & counts validation
      expect(bundle.manifest.schemaVersion).toBe('1.0.0');
      expect(bundle.manifest.seasonId).toBe('act3autochess');
      expect(bundle.manifest.patchVersion).toBeTruthy();
      expect(bundle.manifest.sha256).toHaveLength(64);
      expect(bundle.bonds.length).toBe(26);
      expect(bundle.units.length).toBeGreaterThanOrEqual(154);
      expect(bundle.equips.some((e) => e.canGiveBond)).toBe(true);
      expect(bundle.equips.filter((e) => Boolean(e.giveBondId)).length).toBeGreaterThanOrEqual(18);
      expect(bundle.modes.length).toBeGreaterThan(0);

      // 2. Ban simulation on real data
      const banAllOpen = simulateBanPool({
        bundle,
        bannedBondIds: [],
      });
      // 156 total = 142 fixed visible shop units + 12 DIY slots (= 154 !isHidden) + 2 hidden special units
      expect(bundle.units.filter((u) => !u.isHidden).length).toBe(154);
      expect(banAllOpen.totalVisibleShopUnits).toBe(142);

      // Multi-core survival on real 锏 & 薇薇安娜
      const degenbrecher = bundle.units.find((u) => u.name === '锏')!;
      expect(degenbrecher).toBeDefined();
      expect(degenbrecher.coreBondIds).toHaveLength(3);
      const degenPartialBan = simulateBanPool({
        bundle,
        bannedBondIds: degenbrecher.coreBondIds.slice(0, 2),
      });
      expect(degenPartialBan.unitStatuses[degenbrecher.chessId]?.alive).toBe(true);
      const degenFullBan = simulateBanPool({
        bundle,
        bannedBondIds: degenbrecher.coreBondIds,
      });
      expect(degenFullBan.unitStatuses[degenbrecher.chessId]?.alive).toBe(false);

      // Hidden core Ban on real 冻河 (ursusShip + swiftShip)
      const tocka = bundle.units.find((u) => u.name === '冻河')!;
      expect(tocka).toBeDefined();
      expect(tocka.firstBondId).toBe('ursusShip');
      const banUrsus = simulateBanPool({ bundle, bannedBondIds: ['ursusShip'] });
      expect(banUrsus.unitStatuses[tocka.chessId]?.alive).toBe(false);

      // 3. Real 魔王 immune protection & 简易通讯机 empty-set 100% self-fallback
      const civilight = bundle.units.find((u) => u.name === '魔王')!;
      expect(civilight).toBeDefined();
      const banImmuneAttempt = simulateBanPool({
        bundle,
        bannedBondIds: [civilight.firstBondId!],
      });
      expect(banImmuneAttempt.unitStatuses[civilight.chessId]?.alive).toBe(true);

      const commRes = evaluateRetrievalCandidates({
        bundle,
        banResult: banAllOpen,
        anchorChessId: civilight.chessId,
        shopLevelL: 6,
        tool: 'comm_device',
      });
      expect(commRes.isEmptySetFallback).toBe(true);
      expect(commRes.candidates).toHaveLength(1);
      expect(commRes.candidates[0]?.unit.chessId).toBe(civilight.chessId);
      expect(commRes.candidates[0]?.probability).toBe(1);

      // 4. Forward radar & reverse search on real 154+ unit pool
      const radar = scanRetrievalOpportunities({
        bundle,
        banResult: banAllOpen,
        levels: [4, 5, 6],
        tools: ['comm_device', 'pager_module'],
      });
      expect(radar.totalScannedEvaluations).toBeGreaterThan(0);
      expect(
        radar.guaranteed.some(
          (o) => o.anchor.chessId === civilight.chessId && o.isEmptySetFallback,
        ),
      ).toBe(true);

      const reverseTocka = findReverseRetrievalPaths({
        bundle,
        banResult: banAllOpen,
        targetId: tocka.chessId,
        maxLevelL: 5,
        maxSteps: 2,
        tools: ['comm_device', 'pager_module'],
      });
      expect(reverseTocka.targetAlive).toBe(true);
      expect(reverseTocka.singleStepPaths.length).toBeGreaterThan(0);

      // 5. Real 白华法琳 (105) vs 金华法琳 (84) using actual bundle.json units!
      const pepe = bundle.units.find((u) => u.name === '佩佩')!;
      const svash2 = bundle.units.find((u) => u.name === '凛御银灰')!;
      const warfarin = bundle.units.find((u) => u.name === '华法琳')!;
      const amiya = bundle.units.find((u) => u.name === '阿米娅')!;
      const viviana = bundle.units.find((u) => u.name === '薇薇安娜')!;
      const isomer = bundle.equips.find((e) => e.canGiveBond)!;
      const lethaniaEquip = bundle.equips.find((e) => e.giveBondId === 'lethaniaShip');

      expect(pepe).toBeDefined();
      expect(svash2).toBeDefined();
      expect(warfarin).toBeDefined();
      expect(amiya).toBeDefined();
      expect(viviana).toBeDefined();
      expect(isomer).toBeDefined();

      // Setup: Pepe transferred to lethaniaShip (receives elite Viviana +14) + 2x elite Amiya (+4) + Warfarin
      const runWarfarinCase = (warfarinRank: 'normal' | 'elite') =>
        calculateStackingSetup({
          bundle,
          activatedBondIds: ['sargonShip', 'skillfulShip', 'lethaniaShip'],
          units: [
            {
              instanceId: 'pepe',
              unit: pepe,
              rank: 'normal',
              equips: lethaniaEquip ? [isomer, lethaniaEquip] : [isomer],
              transferBondIds: ['lethaniaShip'],
              customGarrisons: [],
            },
            { instanceId: 'warfarin', unit: warfarin, rank: warfarinRank },
            { instanceId: 'amiya1', unit: amiya, rank: 'elite' },
            { instanceId: 'amiya2', unit: amiya, rank: 'elite' },
            { instanceId: 'viviana', unit: viviana, rank: 'elite' },
          ],
          relations: [
            { fromInstanceId: 'warfarin', toInstanceId: 'pepe', slot: 'front_1' },
            { fromInstanceId: 'amiya1', toInstanceId: 'pepe', slot: 'front_1' },
            { fromInstanceId: 'amiya2', toInstanceId: 'pepe', slot: 'front_1' },
          ],
        });

      const normalWarfRes = runWarfarinCase('normal');
      const eliteWarfRes = runWarfarinCase('elite');
      expect(normalWarfRes.bondTotals['sargonShip']).toBe(105);
      expect(eliteWarfRes.bondTotals['sargonShip']).toBe(84);
      expect(
        normalWarfRes.warnings.some((w) => w.code === 'ELITE_DOWNGRADE_LOSS'),
      ).toBe(true);

      // 6. Real 荒芜拉普兰德 elite grant_garrison (garrison_79_b -> garrison_145_a) with filterBondIds & bond_by_id
      const lapplandAlter = bundle.units.find((u) => u.name === '荒芜拉普兰德')!;
      const siracusaAlly = bundle.units.find(
        (u) => u.bondIds.includes('siracusaShip') && u.chessId !== lapplandAlter.chessId,
      )!;
      expect(lapplandAlter).toBeDefined();
      expect(siracusaAlly).toBeDefined();
      const lappRes = calculateStackingSetup({
        bundle,
        activatedBondIds: ['siracusaShip', 'arcaneShip', 'lethaniaShip'],
        units: [
          { instanceId: 'lapp2', unit: lapplandAlter, rank: 'elite' },
          { instanceId: 'sira_ally', unit: siracusaAlly, rank: 'normal', customGarrisons: [] },
          { instanceId: 'viviana_non_sira', unit: viviana, rank: 'normal', customGarrisons: [] },
        ],
      });
      // Only Siracusa units (lapp2 + sira_ally) receive garrison_145_a, NOT viviana (shares arcaneShip only)
      expect(lappRes.perTraitResults.map((t) => t.ownerInstanceId).sort()).toEqual([
        'lapp2',
        'sira_ally',
      ]);
      expect(lappRes.perTraitResults.every((t) => t.kind === 'bond_by_id')).toBe(true);
      expect(lappRes.bondTotals['siracusaShip']).toBe(80);
      expect(lappRes.bondTotals['arcaneShip']).toBeUndefined();

      // 7. Real DPS with real bond blackboards (炎 atk + 灵巧 aspd + 维多利亚 damage_scale)
      const dpsRes = calculateDps({
        bundle,
        baseAtk: 900,
        baseAttackTime: 1.0,
        damageType: 'PHYS',
        enemyDef: 400,
        enemyRes: 0,
        bondStacks: [
          { bondId: 'yanShip', stacks: 50 },
          { bondId: 'skillfulShip', stacks: 40 },
          { bondId: 'victoriaShip', stacks: 50 },
        ],
      });
      expect(dpsRes.atkPanel).toBeGreaterThan(900);
      expect(dpsRes.effectiveAspd).toBeGreaterThan(100);
      expect(dpsRes.indepDmgProduct).toBeGreaterThan(1);
      expect(dpsRes.dps).toBeGreaterThan(0);
    },
  );
});
