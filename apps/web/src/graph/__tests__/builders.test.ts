import { describe, expect, it } from 'vitest';
import {
  findReverseRetrievalPaths,
  recommendArchetypes,
  scanRetrievalOpportunities,
  simulateBanPool,
} from '@weishu/core-engine';
import type { ArchetypeCard, StrongholdBundle } from '@weishu/shared-types';
import { getEmbeddedBundle } from '../../platform/bundleLoader';
import { DEFAULT_EDGE_TOGGLES } from '../../store/useStrongholdStore';
import { buildMindmapGraphData, type MindmapNodeMeta } from '../mindmapBuilder';
import {
  buildNetworkGraphData,
  computeNetworkStates,
  parseGraphNodeId,
  toGraphNodeId,
  type NetworkEdgeMeta,
  type NetworkNodeMeta,
} from '../networkBuilder';

const bundle: StrongholdBundle = getEmbeddedBundle();

function makeContext(bannedBondIds: string[] = [], shopLevelL: 1 | 2 | 3 | 4 | 5 | 6 = 5) {
  const banResult = simulateBanPool({
    bundle,
    modeId: 'mode_multi_normal',
    bannedBondIds,
  });
  const forwardRadar = scanRetrievalOpportunities({
    bundle,
    banResult,
    levels: [shopLevelL],
  });
  const recommendResult = recommendArchetypes({
    bundle,
    banResult,
    shopLevelL,
    includeTheorycrafted: true,
  });
  return { banResult, forwardRadar, recommendResult };
}

describe('networkBuilder (AntV G6 v5 Pure Canvas Modal 1)', () => {
  it('builds 26 bond hubs + 142 visible non-DIY units with zero equip nodes and zero HTML nodes when unfocused', () => {
    const { banResult, forwardRadar } = makeContext();
    const result = buildNetworkGraphData({
      bundle,
      banResult,
      forwardRadar,
      hideBannedNodes: false,
      edgeToggles: DEFAULT_EDGE_TOGGLES,
      selectedEntity: null,
      lockedWantBondIds: [],
      highlightedRetrievalPath: null,
    });

    const nodes = result.data.nodes ?? [];
    const edges = result.data.edges ?? [];

    expect(result.stats.bondNodes).toBe(26);
    expect(result.stats.unitNodes).toBe(142);
    expect(result.stats.equipNodes).toBe(0);
    expect(nodes.length).toBe(168);
    expect(edges.length).toBeGreaterThan(200);

    // Ensure disconnected DIY slots are excluded from the default network graph
    const diyChessIds = new Set(bundle.units.filter((u) => u.isDiySlot).map((u) => `unit:${u.chessId}`));
    expect(nodes.some((n) => diyChessIds.has(String(n.id)))).toBe(false);

    // Pure Canvas red line: NEVER 'html' nodes
    expect(nodes.every((n) => n.type !== 'html')).toBe(true);
    expect(nodes.filter((n) => n.type === 'circle').length).toBe(168);

    // Bond labels include remaining alive count, e.g. "谢拉格 (10)"
    const kjeragNode = nodes.find((n) => n.id === 'bond:kjeragShip');
    expect(kjeragNode).toBeDefined();
    expect(kjeragNode?.style?.labelText).toMatch(/^谢拉格 \(\d+\)$/);
  });

  it('marks firstBondId membership edges distinctly as retrieval anchors', () => {
    const { banResult, forwardRadar } = makeContext();
    const result = buildNetworkGraphData({
      bundle,
      banResult,
      forwardRadar,
      hideBannedNodes: false,
      edgeToggles: DEFAULT_EDGE_TOGGLES,
      selectedEntity: null,
      lockedWantBondIds: [],
      highlightedRetrievalPath: null,
    });

    const pepe = bundle.units.find((u) => u.charId === 'char_4058_pepe')!;
    const firstBond = pepe.firstBondId ?? pepe.bondIds[0];
    const memEdges = (result.data.edges ?? []).filter(
      (e) =>
        e.source === `unit:${pepe.chessId}` &&
        (e.data as unknown as NetworkEdgeMeta)?.kind === 'membership',
    );

    expect(memEdges.length).toBe(pepe.bondIds.length);
    const firstEdge = memEdges.find((e) => e.target === `bond:${firstBond}`);
    const secondaryEdge = memEdges.find((e) => e.target !== `bond:${firstBond}`);
    expect((firstEdge?.data as unknown as NetworkEdgeMeta)?.isFirstBond).toBe(true);
    expect((secondaryEdge?.data as unknown as NetworkEdgeMeta)?.isFirstBond).toBe(false);
    expect(Number(firstEdge?.style?.lineWidth)).toBeGreaterThan(
      Number(secondaryEdge?.style?.lineWidth),
    );
  });

  it('expands diamond equip nodes on-demand ONLY when a bond or unit is focused', () => {
    const { banResult, forwardRadar } = makeContext();

    const bondFocusResult = buildNetworkGraphData({
      bundle,
      banResult,
      forwardRadar,
      hideBannedNodes: false,
      edgeToggles: DEFAULT_EDGE_TOGGLES,
      selectedEntity: { kind: 'bond', id: 'kjeragShip' },
      lockedWantBondIds: [],
      highlightedRetrievalPath: null,
    });

    const equipNodes = (bondFocusResult.data.nodes ?? []).filter(
      (n) => (n.data as unknown as NetworkNodeMeta)?.kind === 'equip',
    );
    expect(equipNodes.length).toBeGreaterThanOrEqual(2); // 变形同构体 + 谢拉格不融冰
    expect(equipNodes.every((n) => n.type === 'diamond')).toBe(true);
    expect(equipNodes.some((n) => n.style?.labelText === '变形同构体')).toBe(true);
  });

  it('applies Ban states accurately and supports hideBannedNodes while keeping multi-core units alive', () => {
    const { banResult, forwardRadar } = makeContext(['kjeragShip']);

    const translucentResult = buildNetworkGraphData({
      bundle,
      banResult,
      forwardRadar,
      hideBannedNodes: false,
      edgeToggles: DEFAULT_EDGE_TOGGLES,
      selectedEntity: null,
      lockedWantBondIds: ['sargonShip'],
      highlightedRetrievalPath: null,
    });

    expect(translucentResult.statesById['bond:kjeragShip']).toContain('banned');
    expect(translucentResult.statesById['bond:sargonShip']).toContain('wanted');

    // 锏 has core bonds ['kazimierzShip', 'kjeragShip', 'lethaniaShip'] -> MUST stay alive when only kjeragShip is banned!
    const degen = bundle.units.find((u) => u.charId === 'char_4116_blkkgt')!;
    expect(translucentResult.statesById[`unit:${degen.chessId}`]).toContain('alive');
    expect(translucentResult.statesById[`unit:${degen.chessId}`]).not.toContain('banned');

    // Hide banned mode removes banned bond & purely-banned units cleanly
    const hiddenResult = buildNetworkGraphData({
      bundle,
      banResult,
      forwardRadar,
      hideBannedNodes: true,
      edgeToggles: DEFAULT_EDGE_TOGGLES,
      selectedEntity: null,
      lockedWantBondIds: [],
      highlightedRetrievalPath: null,
    });

    const hiddenNodeIds = new Set((hiddenResult.data.nodes ?? []).map((n) => n.id));
    expect(hiddenNodeIds.has('bond:kjeragShip')).toBe(false);
    expect(hiddenNodeIds.has(`unit:${degen.chessId}`)).toBe(true);
    expect(hiddenResult.stats.unitNodes).toBeLessThan(142);
  });

  it('highlights 1-2 hop neighborhood on focus, dims distant nodes, and runs state updates in <50ms', () => {
    const { banResult, forwardRadar } = makeContext();
    const pepe = bundle.units.find((u) => u.charId === 'char_4058_pepe')!;

    const result = buildNetworkGraphData({
      bundle,
      banResult,
      forwardRadar,
      hideBannedNodes: false,
      edgeToggles: DEFAULT_EDGE_TOGGLES,
      selectedEntity: { kind: 'unit', id: pepe.chessId },
      lockedWantBondIds: [],
      highlightedRetrievalPath: null,
    });

    const pepeNodeId = `unit:${pepe.chessId}`;
    expect(result.statesById[pepeNodeId]).toContain('focused');
    expect(result.statesById['bond:sargonShip']).not.toContain('dimmed');

    const dimmedCount = Object.values(result.statesById).filter((st) =>
      st.includes('dimmed'),
    ).length;
    expect(dimmedCount).toBeGreaterThan(50);

    // Synergy arcs include 凛御银灰 -> 佩佩
    const svash2 = bundle.units.find((u) => u.charId === 'char_1045_svash2')!;
    const hasSvashPepeSynergy = (result.data.edges ?? []).some(
      (e) =>
        e.source === `unit:${svash2.chessId}` &&
        e.target === pepeNodeId &&
        (e.data as unknown as NetworkEdgeMeta)?.kind === 'synergy',
    );
    expect(hasSvashPepeSynergy).toBe(true);

    // Performance check: computeNetworkStates completes well under 50ms
    const t0 = performance.now();
    computeNetworkStates({
      nodes: result.data.nodes ?? [],
      edges: result.data.edges ?? [],
      selectedEntity: { kind: 'unit', id: pepe.chessId },
      highlightedRetrievalPath: null,
      bundle,
    });
    const elapsed = performance.now() - t0;
    expect(elapsed).toBeLessThan(50);
  });

  it('marks active highlightedRetrievalPath nodes and edges as path-active', () => {
    const { banResult, forwardRadar } = makeContext(['yanShip', 'kjeragShip'], 4);
    const pepe = bundle.units.find((u) => u.charId === 'char_4058_pepe')!;
    const reverse = findReverseRetrievalPaths({
      bundle,
      banResult,
      targetId: pepe.chessId,
      maxLevelL: 5,
      maxSteps: 2,
    });

    const path = reverse.allPaths[0] ?? null;
    expect(path).not.toBeNull();

    const result = buildNetworkGraphData({
      bundle,
      banResult,
      forwardRadar,
      hideBannedNodes: false,
      edgeToggles: DEFAULT_EDGE_TOGGLES,
      selectedEntity: null,
      lockedWantBondIds: [],
      highlightedRetrievalPath: path,
    });

    const firstStep = path!.steps[0]!;
    expect(firstStep).toBeDefined();
    expect(result.statesById[`unit:${firstStep.anchor.chessId}`]).toContain('path-active');
    expect(result.statesById[`unit:${firstStep.target.chessId}`]).toContain('path-active');
  });

  it('round-trips node IDs via toGraphNodeId and parseGraphNodeId', () => {
    expect(parseGraphNodeId(toGraphNodeId({ kind: 'bond', id: 'kjeragShip' }))).toEqual({
      kind: 'bond',
      id: 'kjeragShip',
    });
    expect(parseGraphNodeId(toGraphNodeId({ kind: 'unit', id: 'chess_char_5_06_a' }))).toEqual({
      kind: 'unit',
      id: 'chess_char_5_06_a',
    });
    expect(parseGraphNodeId(toGraphNodeId({ kind: 'equip', id: 'chess_item_6_03_e_a' }))).toEqual({
      kind: 'equip',
      id: 'chess_item_6_03_e_a',
    });
  });
});

describe('mindmapBuilder (AntV G6 v5 Pure Canvas Modal 2)', () => {
  it('synthesizes a rich 5-branch Core Bond mindmap when bundle.archetypes is empty', () => {
    const emptyBundle: StrongholdBundle = { ...bundle, archetypes: [] };
    const { banResult, forwardRadar } = makeContext();
    const recommendResult = recommendArchetypes({
      bundle: emptyBundle,
      banResult,
      shopLevelL: 5,
    });

    const result = buildMindmapGraphData({
      bundle: emptyBundle,
      banResult,
      forwardRadar,
      recommendResult,
      mindmapFocusId: 'kjeragShip',
      shopLevelL: 5,
    });

    const nodes = result.data.nodes ?? [];
    const edges = result.data.edges ?? [];

    expect(result.target.kind).toBe('bond');
    expect(result.target.id).toBe('kjeragShip');
    expect(result.branchTitles).toEqual([
      '开局与节奏',
      '叠层引擎',
      '转职与检索链',
      '终端主C与替代',
      '避坑与转阵分支',
    ]);

    // Pure Canvas rect nodes only — zero HTML nodes
    expect(nodes.length).toBeGreaterThan(15);
    expect(edges.length).toBe(nodes.length - 1);
    expect(nodes.every((n) => n.type === 'rect')).toBe(true);

    // Interactive actions exist for stacking import, DPS import, and pivot mindmap switch
    const metas = nodes.map((n) => n.data as unknown as MindmapNodeMeta);
    expect(metas.some((m) => m.action.type === 'import_stacking')).toBe(true);
    expect(metas.some((m) => m.action.type === 'import_dps')).toBe(true);
    expect(metas.some((m) => m.action.type === 'pivot_mindmap')).toBe(true);
  });

  it('builds a 5-branch mindmap from an ArchetypeCard when bundle.archetypes is populated', () => {
    const sampleCard: ArchetypeCard = {
      archetypeId: 'arch_sihaiyuan_sargon',
      title: '四合院灵巧萨尔贡转职叠层流',
      origin: 'manual',
      verificationStatus: 'verified',
      meta: {
        seasonId: 'act3autochess',
        patchVersion: 'V3_1_1',
        patchEffectiveDate: '2026-12-02T16:00:00+08:00',
        applicableModes: ['mode_multi_normal'],
        status: 'active',
        confidence: 0.95,
        freshnessWeight: 1,
      },
      banConstraints: {
        mustAliveBonds: ['sargonShip', 'skillfulShip'],
        mustAliveUnits: ['char_4058_pepe'],
        favorableBans: ['yanShip'],
        pivotTargets: ['kjeragShip'],
      },
      startupAndEconomy: {
        recommendedStrategies: ['band_01'],
        recommendedDiyUnits: [],
        earlyTransition: '1-3阶灵巧稳血',
        levelingRhythm: '速5本凑四合院',
      },
      stackingEngine: {
        primaryBonds: ['sargonShip', 'skillfulShip'],
        secondaryBonds: ['kjeragShip'],
        coreUnits: [
          { charId: 'char_4058_pepe', preferRank: 'elite', role: 'stacker' },
          { charId: 'char_171_bldsk', preferRank: 'normal', role: 'grant_stacker', note: '留白防降次' },
        ],
        positionTopology: [],
      },
      transferAndRetrieval: {
        transfers: [
          {
            carrierCharId: 'char_4058_pepe',
            equipId: 'chess_item_4_10_e_a',
            targetBondId: 'kjeragShip',
          },
        ],
        retrievalChains: [
          {
            anchorCharId: 'char_4058_pepe',
            tool: 'pager_module',
            targetLevelL: 5,
            targetCharIds: ['char_1045_svash2'],
          },
        ],
        keyFusions: [],
      },
      terminalCarries: {
        mainCarries: ['char_4058_pepe'],
        subCarries: ['char_4116_blkkgt'],
        substitutes: {},
        requires9PopDoc: false,
      },
      pitfallsAndCounters: {
        pitfalls: ['华法琳严禁盲目合金(105->84)'],
        bossCounters: [],
      },
      sources: [],
    };

    const augmentedBundle: StrongholdBundle = {
      ...bundle,
      archetypes: [sampleCard],
    };
    const banResult = simulateBanPool({
      bundle: augmentedBundle,
      modeId: 'mode_multi_normal',
      bannedBondIds: [],
    });
    const forwardRadar = scanRetrievalOpportunities({
      bundle: augmentedBundle,
      banResult,
      levels: [5],
    });

    const result = buildMindmapGraphData({
      bundle: augmentedBundle,
      banResult,
      forwardRadar,
      mindmapFocusId: sampleCard.archetypeId,
      shopLevelL: 5,
    });

    expect(result.target.kind).toBe('archetype');
    expect(result.target.id).toBe(sampleCard.archetypeId);
    expect(
      result.data.nodes?.some((n) => String(n.style?.labelText ?? '').includes('华法琳 [留白]')),
    ).toBe(true);
    expect(result.data.nodes?.every((n) => n.type === 'rect')).toBe(true);
  });
});
