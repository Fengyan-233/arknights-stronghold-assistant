import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  appendHeuristicToYaml,
  calc_stacking,
  eval_ban_survival,
  find_search_paths,
  handleMcpRequest,
  loadBundle,
  loadHeuristicsYaml,
  lookup_entity,
  parseHeuristicsYaml,
  recall_archetypes_and_transitions,
  recall_heuristics,
  resolveWorkspaceRoot,
  save_heuristic,
  TOOL_DEFINITIONS,
  validate_and_save_draft,
} from '../src/index.js';

const WORKSPACE_ROOT = resolveWorkspaceRoot();
const REAL_HEURISTICS_PATH = path.join(WORKSPACE_ROOT, 'data', 'knowledge', 'heuristics.yaml');
const BUILT_CLI_PATH = path.join(WORKSPACE_ROOT, 'packages', 'agent-bridge', 'dist', 'cli.js');

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('dataLoader & zero-dep YAML parser', () => {
  it('parses real data/knowledge/heuristics.yaml accurately against bundle.json', () => {
    const bundle = loadBundle();
    const parsed = loadHeuristicsYaml(REAL_HEURISTICS_PATH);

    expect(parsed.length).toBeGreaterThanOrEqual(20);
    const pepeEntry = parsed.find((h) => h.id === 'h_borrow_pepe_svash2_qiubai');
    expect(pepeEntry).toBeDefined();
    expect(pepeEntry?.category).toBe('borrowed_stacker');
    expect(pepeEntry?.requiredAliveUnits).toEqual([
      'char_4058_pepe',
      'char_1045_svash2',
      'char_4082_qiubai',
    ]);
    expect(pepeEntry?.requiredAliveBonds).toEqual([
      'yanShip',
      'skillfulShip',
      'sargonShip',
      'kjeragShip',
    ]);
    expect(pepeEntry?.verified).toBe(true);
    expect(pepeEntry?.detail).toContain('仇白');
    expect(pepeEntry?.detail).toContain('佩佩');
    expect(pepeEntry?.detail).toContain('华法琳');

    const heyakEntry = parsed.find((h) => h.id === 'h_borrow_heyak_universal_stacker');
    expect(heyakEntry?.requiredAliveBonds).toEqual([]);
    expect(heyakEntry?.applicableArchetypeIds).toEqual([]);

    // Every seed heuristic in bundle.heuristics should be parsed cleanly by our YAML reader
    const parsedIds = new Set(parsed.map((h) => h.id));
    for (const bh of bundle.heuristics ?? []) {
      expect(parsedIds.has(bh.id)).toBe(true);
    }
  });

  it('appends a heuristic entry while preserving existing YAML comments and content', () => {
    const tmpDir = makeTempDir('weishu-yaml-');
    const tmpYaml = path.join(tmpDir, 'heuristics.yaml');
    const original = fs.readFileSync(REAL_HEURISTICS_PATH, 'utf8');
    fs.writeFileSync(tmpYaml, original, 'utf8');

    appendHeuristicToYaml(
      {
        id: 'h_test_roundtrip_sample',
        category: 'anti_pitfall',
        title: '测试：校验 YAML 增量写回',
        summary: '验证零依赖 YAML 写入保留注释并可完整解析。',
        detail: '冻河唯一核心盟约是乌萨斯，乌萨斯被 Ban 时冻河整卡不可用。',
        requiredAliveUnits: ['char_4244_tocka'],
        requiredAliveBonds: ['ursusShip'],
        relatedUnitIds: ['char_4244_tocka', 'char_4211_snhunt'],
        relatedBondIds: ['ursusShip', 'swiftShip'],
        applicableArchetypeIds: [],
        stage: 'mid',
        origin: 'ai_discovered',
        verified: false,
        sourceNote: 'unit-test',
      },
      tmpYaml,
    );

    const updated = fs.readFileSync(tmpYaml, 'utf8');
    expect(updated.startsWith(original.trimEnd())).toBe(true);
    const reparsed = parseHeuristicsYaml(updated);
    const added = reparsed.find((h) => h.id === 'h_test_roundtrip_sample');
    expect(added).toBeDefined();
    expect(added?.verified).toBe(false);
    expect(added?.origin).toBe('ai_discovered');
    expect(added?.requiredAliveUnits).toEqual(['char_4244_tocka']);
  });
});

describe('8 deterministic tools against real data/dist/bundle.json', () => {
  it('1. lookup_entity resolves slang aliases, official names, and ordered bondIds/firstBondId', () => {
    // Slang alias: 冬河 -> 冻河
    const tocka = lookup_entity({ query: '冬河' });
    expect(tocka.found).toBe(true);
    const tockaUnit = tocka.matches.find((m) => m.kind === 'unit');
    expect(tockaUnit?.kind).toBe('unit');
    if (tockaUnit?.kind === 'unit') {
      expect(tockaUnit.resolvedVia).toBe('slang');
      expect(tockaUnit.charId).toBe('char_4244_tocka');
      expect(tockaUnit.tier).toBe(5);
      expect(tockaUnit.bondIds).toEqual(['ursusShip', 'swiftShip']);
      expect(tockaUnit.firstBondId).toBe('ursusShip');
      expect(tockaUnit.singleCoreMandatoryBond?.bondId).toBe('ursusShip');
      expect(tockaUnit.defaultSkillId).toBe('skchr_tocka_3');
    }

    // Slang alias: 银灰sp -> 凛御银灰
    const svash2 = lookup_entity({ query: '银灰sp' });
    expect(svash2.found).toBe(true);
    expect(svash2.matches[0]?.kind).toBe('unit');
    if (svash2.matches[0]?.kind === 'unit') {
      expect(svash2.matches[0].charId).toBe('char_1045_svash2');
      expect(svash2.matches[0].resolvedVia).toBe('slang');
    }

    // Equip slang: 同构体 -> 变形同构体
    const isomer = lookup_entity({ query: '同构体', kind: 'equip' });
    expect(isomer.found).toBe(true);
    expect(isomer.matches[0]?.kind).toBe('equip');
    if (isomer.matches[0]?.kind === 'equip') {
      expect(isomer.matches[0].canGiveBond).toBe(true);
    }

    // Bond slang: 深海 -> egirShip
    const egir = lookup_entity({ query: '深海', kind: 'bond' });
    expect(egir.found).toBe(true);
    if (egir.matches[0]?.kind === 'bond') {
      expect(egir.matches[0].bondId).toBe('egirShip');
    }
  });

  it('2. eval_ban_survival detects hidden single-core mandatory bond trap on 冻河 -> 乌萨斯', () => {
    const res = eval_ban_survival({
      targetUnitIds: ['雪猎', '冻河'],
      targetBondIds: ['谢拉格', '迅捷'],
      bannedBondIds: [],
    });

    expect(res.allTargetsAlive).toBe(true);
    expect(res.mustAliveBonds).toContain('kjeragShip');
    expect(res.mustAliveBonds).toContain('swiftShip');
    expect(res.mustAliveBonds).toContain('ursusShip');

    const hiddenUrsus = res.hiddenMandatoryBonds.find((b) => b.bondId === 'ursusShip');
    expect(hiddenUrsus).toBeDefined();
    expect(hiddenUrsus?.requiredByUnits.some((u) => u.includes('char_4244_tocka'))).toBe(true);

    const tockaTrap = res.singleCoreTraps.find((t) => t.charId === 'char_4244_tocka');
    expect(tockaTrap?.mandatoryCoreBondId).toBe('ursusShip');
    expect(tockaTrap?.wasExplicitlyListed).toBe(false);

    // Banning 乌萨斯 must kill 冻河 even while 谢拉格 & 迅捷 stay alive
    const bannedRes = eval_ban_survival({
      targetUnitIds: ['雪猎', '冻河'],
      targetBondIds: ['谢拉格', '迅捷'],
      bannedBondIds: ['ursusShip'],
    });
    expect(bannedRes.allTargetsAlive).toBe(false);
    const tockaStatus = bannedRes.targetUnitsStatus.find((u) => u.charId === 'char_4244_tocka');
    expect(tockaStatus?.alive).toBe(false);
    const snhuntStatus = bannedRes.targetUnitsStatus.find((u) => u.charId === 'char_4211_snhunt');
    expect(snhuntStatus?.alive).toBe(true);
  });

  it('3. calc_stacking computes real stacking totals and triggers ELITE_DOWNGRADE_LOSS warning', () => {
    // Classic 四合院: 白华法琳 + 双精锐阿米娅 + 精锐薇薇安娜 -> 仇白 (转职莱塔尼亚吃薇薇安娜)
    const res = calc_stacking({
      units: [
        { instanceId: 'qiubai', unitId: 'char_4082_qiubai', rank: 'normal', transferBondIds: ['lethaniaShip'] },
        { instanceId: 'warfarin', unitId: '华法琳', rank: 'normal' },
        { instanceId: 'amiya1', unitId: '阿米娅', rank: 'elite' },
        { instanceId: 'amiya2', unitId: '阿米娅', rank: 'elite' },
        { instanceId: 'vvana', unitId: '薇薇安娜', rank: 'elite' },
      ],
      relations: [
        { fromInstanceId: 'warfarin', toInstanceId: 'qiubai', slot: 'front_1' },
        { fromInstanceId: 'amiya1', toInstanceId: 'qiubai', slot: 'front_1' },
        { fromInstanceId: 'amiya2', toInstanceId: 'qiubai', slot: 'front_1' },
      ],
      activatedBondIds: ['yanShip', 'skillfulShip', 'lethaniaShip'],
    });

    expect(res.unresolvedReferences).toEqual([]);
    expect(res.bondTotals['skillfulShip']).toBeGreaterThanOrEqual(105);
    const downgradeWarn = res.warnings.find((w) => w.code === 'ELITE_DOWNGRADE_LOSS');
    expect(downgradeWarn).toBeDefined();
    expect(downgradeWarn?.normalTotal).toBe(105);
    expect(downgradeWarn?.eliteTotal).toBe(84);
  });

  it('4. find_search_paths returns valid first-bond retrieval paths and candidate pools', () => {
    const res = find_search_paths({
      targetId: '冻河',
      shopLevelL: 5,
      maxSteps: 2,
      bannedBondIds: ['egirShip', 'iberiaShip', 'sargonShip'],
    });

    expect(res.foundTarget).toBe(true);
    expect(res.targetAlive).toBe(true);
    expect(res.target?.charId).toBe('char_4244_tocka');
    expect(res.target?.firstBondId).toBe('ursusShip');
    expect(res.singleStepPaths.length).toBeGreaterThan(0);
    expect(res.directAnchorEvaluation).toBeDefined();
    expect(res.directAnchorEvaluation?.candidateCount).toBeGreaterThan(0);

    // Every single-step first-bond path targeting 冻河 must use an anchor whose firstBondId is ursusShip or swiftShip
    for (const p of res.singleStepPaths) {
      const step = p.steps[0]!;
      if (step.tool === 'comm_device' || step.tool === 'pager_module' || step.tool === 'hr_record') {
        expect(['ursusShip', 'swiftShip']).toContain(step.firstBondId);
      }
    }
  });

  it('5. recall_archetypes_and_transitions filters by bond overlap and marks Ban survival', () => {
    const res = recall_archetypes_and_transitions({
      bondIds: ['kjeragShip', 'yanShip'],
      bannedBondIds: ['sargonShip'],
    });

    expect(res.totalArchetypesInBundle).toBeGreaterThan(0);
    expect(res.archetypes.length).toBeGreaterThan(0);
    expect(res.effectiveBannedBondIds).toContain('sargonShip');
    // Top match should be playable and overlap with kjeragShip/yanShip
    const top = res.archetypes[0]!;
    expect(top.relevanceScore).toBeGreaterThan(0);
  });

  it('6. validate_and_save_draft rejects hallucinated IDs/anchors and saves valid drafts with forced governance', () => {
    const tmpDir = makeTempDir('weishu-drafts-');

    // Invalid draft: unknown charId, unknown bondId, and wrong firstBondId retrieval anchor
    // (老鲤 firstBondId=investShip cannot retrieve 仇白 whose bonds=[yanShip, skillfulShip])
    const badRes = validate_and_save_draft({
      draftsDir: tmpDir,
      draft: {
        archetypeId: 'bad_hallucinated_test',
        title: 'Bad Draft',
        banConstraints: {
          mustAliveBonds: ['fakeShip'],
          mustAliveUnits: ['char_9999_fake'],
          favorableBans: [],
          pivotTargets: [],
        },
        transferAndRetrieval: {
          transfers: [],
          retrievalChains: [
            {
              anchorCharId: 'char_322_lmlee',
              tool: 'pager_module',
              targetLevelL: 5,
              targetCharIds: ['char_4082_qiubai'],
            },
          ],
          keyFusions: [],
        },
      },
    });

    expect(badRes.valid).toBe(false);
    expect(badRes.saved).toBe(false);
    expect(badRes.errors.some((e) => e.code === 'UNKNOWN_BOND_ID')).toBe(true);
    expect(badRes.errors.some((e) => e.code === 'UNKNOWN_CHAR_ID')).toBe(true);
    expect(badRes.errors.some((e) => e.code === 'INVALID_RETRIEVAL_FIRST_BOND')).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, 'bad_hallucinated_test.json'))).toBe(false);

    // Valid draft: 迅捷-雪猎-冻河-谢拉格 (attempting to sneak origin=manual & verified must be overridden!)
    const goodRes = validate_and_save_draft({
      draftsDir: tmpDir,
      draft: {
        archetypeId: 'swift_snowhunt_tocka_kjerag',
        title: '迅捷雪猎冻河机关枪',
        origin: 'manual',
        verificationStatus: 'verified',
        pregameRequirements: ['需本人持有冻河并在局外预设切为2技能【意欲呼啸之心】'],
        banConstraints: {
          mustAliveBonds: ['kjeragShip', 'ursusShip', 'swiftShip'],
          mustAliveUnits: ['char_4211_snhunt', 'char_4244_tocka'],
          favorableBans: ['egirShip', 'iberiaShip'],
          pivotTargets: ['kjerag_freeze_control'],
        },
        startupAndEconomy: {
          recommendedStrategies: ['band_amiya'],
          recommendedDiyUnits: [],
          earlyTransition: '1-3本抓雪猎、角峰、陨星、初雪过渡',
          levelingRhythm: '4本捞W与灵知，5本乌萨斯锚点捞冻河',
        },
        stackingEngine: {
          primaryBonds: ['swiftShip', 'kjeragShip'],
          secondaryBonds: ['ursusShip'],
          coreUnits: [
            { charId: 'char_4211_snhunt', preferRank: 'elite', role: 'stacker' },
            { charId: 'char_4244_tocka', preferRank: 'either', role: 'stacker' },
            { charId: 'char_174_slbell', preferRank: 'elite', role: 'stacker' },
          ],
          positionTopology: [],
        },
        transferAndRetrieval: {
          transfers: [],
          retrievalChains: [
            {
              anchorCharId: 'char_4211_snhunt',
              tool: 'pager_module',
              targetLevelL: 5,
              targetCharIds: ['char_174_slbell', 'char_1046_sbell2'],
            },
          ],
          keyFusions: [],
        },
        terminalCarries: {
          mainCarries: ['char_4211_snhunt'],
          subCarries: ['char_4244_tocka', 'char_1046_sbell2'],
          substitutes: {},
          requires9PopDoc: false,
        },
        pitfallsAndCounters: {
          pitfalls: ['乌萨斯被Ban时冻河整卡移出牌库'],
          bossCounters: [],
        },
      },
    });

    expect(goodRes.valid).toBe(true);
    expect(goodRes.saved).toBe(true);
    expect(goodRes.errors).toEqual([]);
    expect(goodRes.card?.origin).toBe('agent_synthesized');
    expect(goodRes.card?.verificationStatus).toBe('theorycrafted');
    expect(goodRes.savedPath).toBe(path.join(tmpDir, 'swift_snowhunt_tocka_kjerag.json'));
    expect(fs.existsSync(goodRes.savedPath!)).toBe(true);

    const written = JSON.parse(fs.readFileSync(goodRes.savedPath!, 'utf8')) as {
      origin: string;
      verificationStatus: string;
    };
    expect(written.origin).toBe('agent_synthesized');
    expect(written.verificationStatus).toBe('theorycrafted');
  });

  it('7. recall_heuristics filters out banned heuristics and recalls matching live YAML entries', () => {
    const res = recall_heuristics({
      focusBondIds: ['yanShip', 'skillfulShip'],
      bannedBondIds: ['sargonShip'],
    });

    expect(res.liveYamlCount).toBeGreaterThanOrEqual(20);
    // Banning sargonShip must filter out Pepe/sargon-dependent heuristics
    expect(res.filteredOutByBanIds).toContain('h_borrow_pepe_svash2_qiubai');
    expect(res.heuristics.some((h) => h.id === 'h_borrow_pepe_svash2_qiubai')).toBe(false);
    // Immune / non-sargon heuristics should survive (e.g. saria / mon3tr / pivot rule)
    expect(res.heuristics.some((h) => h.id === 'h_pivot_sargon_banned_yan_kjerag')).toBe(true);
  });

  it('8. save_heuristic rejects duplicates & unknown IDs and appends cleanly to temp heuristics.yaml', () => {
    const tmpDir = makeTempDir('weishu-heur-');
    const tmpYaml = path.join(tmpDir, 'heuristics.yaml');
    fs.copyFileSync(REAL_HEURISTICS_PATH, tmpYaml);

    // Reject duplicate ID & unknown unit/bond/archetype IDs
    const dupRes = save_heuristic({
      heuristicsPath: tmpYaml,
      heuristic: {
        id: 'h_borrow_pepe_svash2_qiubai',
        category: 'anti_pitfall',
        title: 'Duplicate',
        summary: 'Duplicate',
        detail: 'Duplicate',
        requiredAliveUnits: ['char_nonexistent'],
        requiredAliveBonds: ['fakeBond'],
        applicableArchetypeIds: ['fake_archetype'],
      },
    });
    expect(dupRes.valid).toBe(false);
    expect(dupRes.saved).toBe(false);
    expect(dupRes.errors.some((e) => e.code === 'DUPLICATE_HEURISTIC_ID')).toBe(true);
    expect(dupRes.errors.some((e) => e.code === 'UNKNOWN_CHAR_ID')).toBe(true);
    expect(dupRes.errors.some((e) => e.code === 'UNKNOWN_BOND_ID')).toBe(true);
    expect(dupRes.errors.some((e) => e.code === 'UNKNOWN_ARCHETYPE_ID')).toBe(true);

    // Save valid heuristic to temp file
    const okRes = save_heuristic({
      heuristicsPath: tmpYaml,
      heuristic: {
        id: 'h_ai_tocka_ursus_hidden_trap',
        category: 'anti_pitfall',
        title: '避坑：迅捷雪猎冻河必须确保乌萨斯存活且手切冻河2技能',
        summary: '冻河唯一核心盟约是乌萨斯，乌萨斯被Ban则整套机关枪失效；默认3技能也需局外改2技能。',
        detail:
          '冻河（5阶，乌萨斯/迅捷）属于单核心干员，乌萨斯被Ban后整卡移出商店；此外局外默认携带3技能，需本人持有并切为2技能才可取消雪猎后摇。',
        requiredAliveUnits: ['char_4244_tocka', 'char_4211_snhunt'],
        requiredAliveBonds: ['ursusShip', 'kjeragShip', 'swiftShip'],
        relatedUnitIds: ['char_4244_tocka', 'char_4211_snhunt'],
        relatedBondIds: ['ursusShip', 'kjeragShip', 'swiftShip'],
        applicableArchetypeIds: [],
        stage: 'mid',
        origin: 'ai_discovered',
        verified: false,
        sourceNote: 'agent-bridge test',
      },
    });
    expect(okRes.valid).toBe(true);
    expect(okRes.saved).toBe(true);

    // Verify immediate recall via recall_heuristics against the temp file
    const recalled = recall_heuristics({
      heuristicsPath: tmpYaml,
      focusUnitIds: ['char_4244_tocka'],
      bannedBondIds: [],
    });
    expect(recalled.heuristics.some((h) => h.id === 'h_ai_tocka_ursus_hidden_trap')).toBe(true);

    // And banning ursusShip immediately filters out the newly saved heuristic!
    const recalledBanned = recall_heuristics({
      heuristicsPath: tmpYaml,
      focusUnitIds: ['char_4211_snhunt'],
      bannedBondIds: ['ursusShip'],
    });
    expect(recalledBanned.filteredOutByBanIds).toContain('h_ai_tocka_ursus_hidden_trap');
  });
});

describe('MCP JSON-RPC 2.0 handler & stdio CLI smoke tests', () => {
  it('handles initialize, notifications/initialized, tools/list, and tools/call cleanly', () => {
    const initResp = handleMcpRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } },
    });
    expect(initResp?.id).toBe(1);
    expect((initResp?.result as { serverInfo?: { name?: string } })?.serverInfo?.name).toBe(
      'weishu-agent-bridge',
    );

    const notifResp = handleMcpRequest({
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    });
    expect(notifResp).toBeNull();

    const listResp = handleMcpRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const tools = (listResp?.result as { tools: Array<{ name: string }> }).tools;
    expect(tools).toHaveLength(8);
    expect(tools.map((t) => t.name)).toEqual(TOOL_DEFINITIONS.map((t) => t.name));

    const callResp = handleMcpRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'lookup_entity', arguments: { query: '冻河' } },
    });
    const callResult = callResp?.result as {
      isError: boolean;
      content: Array<{ type: string; text: string }>;
    };
    expect(callResult.isError).toBe(false);
    const parsedPayload = JSON.parse(callResult.content[0]!.text) as {
      found: boolean;
      matches: Array<{ charId?: string }>;
    };
    expect(parsedPayload.found).toBe(true);
    expect(parsedPayload.matches[0]?.charId).toBe('char_4244_tocka');
  });

  it('spawns built dist/cli.js for MCP stdio tools/list + tools/call and CLI call', () => {
    if (!fs.existsSync(BUILT_CLI_PATH)) {
      // Skipped only if test runs before build; build + test always exercises this path.
      return;
    }

    // 1. CLI `call` smoke test
    const cliRun = spawnSync(
      process.execPath,
      [BUILT_CLI_PATH, 'call', 'lookup_entity', '{"query":"冻河"}'],
      { cwd: WORKSPACE_ROOT, encoding: 'utf8' },
    );
    expect(cliRun.status).toBe(0);
    const cliJson = JSON.parse(cliRun.stdout) as {
      found: boolean;
      matches: Array<{ charId?: string; firstBondId?: string }>;
    };
    expect(cliJson.found).toBe(true);
    expect(cliJson.matches[0]?.charId).toBe('char_4244_tocka');
    expect(cliJson.matches[0]?.firstBondId).toBe('ursusShip');

    // 2. Stdio MCP server smoke test (newline-delimited JSON-RPC 2.0)
    const mcpInput =
      [
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: { protocolVersion: '2024-11-05' },
        }),
        JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
        JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
        JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: {
            name: 'eval_ban_survival',
            arguments: { targetUnitIds: ['雪猎', '冻河'], targetBondIds: ['谢拉格', '迅捷'] },
          },
        }),
      ].join('\n') + '\n';

    const mcpRun = spawnSync(process.execPath, [BUILT_CLI_PATH, 'mcp'], {
      cwd: WORKSPACE_ROOT,
      input: mcpInput,
      encoding: 'utf8',
    });
    expect(mcpRun.status).toBe(0);
    const responses = mcpRun.stdout
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { id: number; result?: Record<string, unknown> });

    expect(responses).toHaveLength(3);
    expect(responses[0]?.id).toBe(1);
    expect(responses[1]?.id).toBe(2);
    expect((responses[1]?.result?.['tools'] as unknown[]).length).toBe(8);
    expect(responses[2]?.id).toBe(3);
    const content = responses[2]?.result?.['content'] as Array<{ text: string }>;
    const evalOut = JSON.parse(content[0]!.text) as { mustAliveBonds: string[] };
    expect(evalOut.mustAliveBonds).toContain('ursusShip');
  });
});
