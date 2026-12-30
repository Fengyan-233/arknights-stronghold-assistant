---
name: stronghold-strategist
description: Heuristic archetype synthesis, deterministic Ban/Stacking/Retrieval verification, and bidirectional tactical heuristics workflow for Arknights Stronghold Protocol (卫戍协议·规程).
---

# Stronghold Strategist Skill (`stronghold-strategist`)

本 Skill 面向外部强推理 Agent（如 Gemini / GPT / Claude），用于在**零幻觉**前提下完成《明日方舟：卫戍协议·规程》（`act3autochess`）的新构筑研发、半成品终局 Combo 补全、多 Ban 分支推演，以及可复用跨流派实战技巧（`heuristics.yaml`）的双向检索与沉淀。

> **铁律（ZERO HALLUCINATION & MECHANICS TRUTH）**
> 1. **严禁凭记忆编造**干员等阶、有序盟约（尤其是第一盟约 `firstBondId`）、默认技能/模组、卫戍特质触发时机（`ON_GAIN` / `PREP_END` / `BATTLE_CONTINUOUS` / `GRANT` / `CAP_MOD` / `EXTRA_PIERCE`）、白/金数值、装备转职归属或检索池大小。
> 2. **前置真值核验（强制 Step 0）**：所有构筑推演与站位拓扑设计前，必须先查阅 `data/knowledge/unit_mechanics_truth.md` 与 `lookup_entity` 返回的 `mechanicsCompatibility` 字段（`triggerTimings`、`canReceiveCapMult`、`canBeCopiedBySaria`、`canReceiveAmiyaPierce`、`stackingSubjectNote`）：
>    - **严禁把 `cap_mult` / `cap_add` / `extra_pierce`（凛御银灰、Mon3tr、薇薇安娜、阿米娅）直接对准无持续战斗上限的 `ON_GAIN` 或 `PREP_END` 干员**（如原生仇白、雪猎、引星棘刺、涤火杰西卡、旅骨、风絮），除非同场明确配置 `grant_garrison` 干员（如华法琳 `char_171_bldsk`）先为其赋予战斗叠层特质！
>    - **凛御银灰 ↔ 佩佩 ↔ 仇白铁律**：佩佩是 `back_1` 叠层执行主体，有佩佩时凛御银灰必须对准**佩佩**（仇白站佩佩身后）；无佩佩时必须先由**华法琳**赋予仇白战斗特质，再由银灰对准仇白。
>    - **塞雷娅与铃兰红线**：二者均须部署上场（整备区不生效）；塞雷娅仅复制身前一格 `<休整期结束时>`（`canBeCopiedBySaria=true`），无法复制铃兰/空弦/青枳或任何战斗期干员；铃兰 `<进入休整期时>` 白卡触发身前 1 格、精锐触发身前 2 格 `<获得时>` 效果。
> 3. **纯盟约流派标题红线**：所有 `ArchetypeCard.title` 必须且只能由参与盟约的官方标准名以 ` · ` 连接（例如 `炎 · 谢拉格 · 灵巧`、`乌萨斯 · 不屈`、`远见 · 投资人 · 奇迹`），**严禁任何修饰词、形容词、黑话或干员名**（如“搏命”“灼燃”“稳血”“轮椅”“双户口”“机关枪”“叠层流”）。
> 4. 所有实体档案、Ban 池生存、叠层收益、定向检索概率与草稿落盘**必须通过本地确定性桥接层 `@weishu/agent-bridge` (`weishu-bridge`) 核验**。
> 5. 所有 Agent 研发的新流派草稿必须落盘至 `data/archetypes/drafts/<archetypeId>.json`，且强制标记 `origin: "agent_synthesized"` 与 `verificationStatus: "theorycrafted"`，**严禁直接修改正式流派库 `data/archetypes/act3autochess/`**。

---

## 1. 本地确定性桥接层调用方式（CLI & MCP）

前置构建（在仓库根目录 `F:\weishuxieyi` 执行一次即可）：

```powershell
pnpm.cmd --filter @weishu/shared-types build; pnpm.cmd --filter @weishu/core-engine build; pnpm.cmd --filter @weishu/agent-bridge build
```

### 方式 A：命令行调用（CLI）

```powershell
# 查看全部 8 个确定性工具及 JSON Schema
node packages/agent-bridge/dist/cli.js list

# 调用指定工具（推荐传入单行 JSON 或 --stdin）
node packages/agent-bridge/dist/cli.js call lookup_entity '{"query":"冻河"}'
node packages/agent-bridge/dist/cli.js call eval_ban_survival '{"targetUnitIds":["雪猎","冻河"],"targetBondIds":["谢拉格","迅捷"]}'
```

### 方式 B：本地标准 stdio MCP Server

```powershell
pnpm.cmd --filter @weishu/agent-bridge mcp
# 等价于: node packages/agent-bridge/dist/cli.js mcp
```

标准 MCP 客户端配置示例：

```json
{
  "mcpServers": {
    "weishu-stronghold": {
      "command": "node",
      "args": ["F:/weishuxieyi/packages/agent-bridge/dist/cli.js", "mcp"],
      "env": {
        "WEISHU_ROOT": "F:/weishuxieyi"
      }
    }
  }
}
```

---

## 2. 八大确定性工具契约（Deterministic Tool Schemas）

| # | 工具名 | 核心职责 | 关键入参 |
| :--- | :--- | :--- | :--- |
| 1 | `lookup_entity` | 按 ID、官方名或 `slang_dict.json` 黑话别名精确查询干员/盟约/装备/策略；返回有序 `bondIds`（首元素 `firstBondId`）、等阶、默认技能/模组、白/金卫戍特质、`singleCoreMandatoryBond` 与盟约 `buffBlackboard`。 | `{ query: string, kind?: "unit"\|"bond"\|"equip"\|"strategy"\|"all" }` |
| 2 | `eval_ban_survival` | 调用 `@weishu/core-engine` `simulateBanPool`，严格按 §4.1 集合禁用公式计算生存状态，自动反推 `mustAliveBonds`、**隐形单核心 Ban 陷阱**（`hiddenMandatoryBonds` / `singleCoreTraps`）与反向利好缩池 Ban（`favorableBans`）。 | `{ modeId?, bannedBondIds?, targetUnitIds?, targetBondIds? }` |
| 3 | `calc_stacking` | 调用 `calculateStackingSetup` 计算给定站位拓扑与转职装备的单场叠层收益（`bondTotals`、`perTraitResults`），自动触发 `ELITE_DOWNGRADE_LOSS`（如白华法琳 105 > 金华法琳 84）与 `MISSING_ISOMER` 预警。 | `{ units: [{ instanceId?, unitId, rank?, hasIsomer?, equipIds?, transferBondIds? }], relations?: [{ fromInstanceId, toInstanceId, slot }], activatedBondIds?, mechanicsConfig? }` |
| 4 | `find_search_paths` | 调用 `findReverseRetrievalPaths` + `evaluateRetrievalCandidates`，按第一盟约不可变公理计算 1~3 步定向检索路径、候选池明细 `|C|` 与命中率（含简易通讯机空集回退规则）。 | `{ targetId, bannedBondIds?, modeId?, shopLevelL?, maxSteps?, anchorId?, tool?, isUpgraded?, ownedCopies?, anchorRank?, maxResults? }` |
| 5 | `recall_archetypes_and_transitions` | 沿盟约交集、共享干员、关键词与 Ban 池生存过滤，多维召回 `bundle.archetypes` 与可复用 1~4 阶 `bundle.transitionModules`。 | `{ bondIds?, unitIds?, keyword?, bannedBondIds?, modeId?, includeBlocked?, limit? }` |
| 6 | `validate_and_save_draft` | 对完整 `ArchetypeCard` 草稿执行 L3 级防幻觉校验（核验全部 `bondId`、`charId`、`trapId`、`bandId`、转职装备合法性与第一盟约检索锚点），强制写入 `origin: "agent_synthesized"`、`verificationStatus: "theorycrafted"` 并保存至 `data/archetypes/drafts/<archetypeId>.json`。 | `{ draft: ArchetypeCard, draftsDir?, dryRun? }` |
| 7 | `recall_heuristics` | 合并 `bundle.heuristics` 与实时 `data/knowledge/heuristics.yaml`，调用 `recallHeuristics` 严格剔除被 Ban 失效的技巧并按流派/盟约/干员相关度排序返回。 | `{ archetypeId?, focusBondIds?, focusUnitIds?, categories?, stage?, bannedBondIds?, modeId?, verifiedOnly?, limit?, heuristicsPath? }` |
| 8 | `save_heuristic` | 严格校验新技巧中的全部 `requiredAliveUnits`、`requiredAliveBonds`、`relatedUnitIds`、`relatedBondIds`、`applicableArchetypeIds` 均存在于 `bundle.json` 且 `id` 不重复，以保留原注释与格式的增量方式追加至 `data/knowledge/heuristics.yaml`。 | `{ heuristic: TacticalHeuristic, heuristicsPath?, dryRun? }` |

---

## 3. 五步启发式联想推演闭环（MANDATORY WORKFLOW）

收到玩家的新构筑种子或半成品 Combo 想法（例如「我想玩迅捷-雪猎-冻河-谢拉格」）后，**必须严格按以下 5 步依次调用工具并完成推演，禁止跳步**：

### 步骤 0 — 查阅机制真值表（MANDATORY PRE-CHECK）
1. 阅读 `data/knowledge/unit_mechanics_truth.md` 顶部铁律与目标干员行，确认每个核心叠层手与增幅手的真实 `triggerTiming`、`canReceiveCapMult`、`canBeCopiedBySaria`、`canReceiveAmiyaPierce` 与方向掩码。
2. 明确后续所有 `title` 均严格采用纯盟约名（`盟约A · 盟约B`）。

### 步骤 1 — 种子实体归一化、真值锚定与隐形陷阱挖掘
1. 将自然语言种子拆解为干员、盟约、装备、策略意图，逐一调用 `lookup_entity` 获取精确 `charId`、`bondIds`、`firstBondId`、`tier`、`defaultSkillId`、`defaultEquipId`、`garrisons` 与 `mechanicsCompatibility`。
2. 立即调用 `eval_ban_survival({ targetUnitIds, targetBondIds, bannedBondIds, modeId })`：
   - 检查 `hiddenMandatoryBonds` 与 `singleCoreTraps`：若目标干员为单核心干员且其核心盟约未在口述中提及（例如 **冻河** 唯一核心盟约是 **`ursusShip` 乌萨斯**），必须将其纳入真实 `mustAliveBonds`！
   - 检查**局外 Box 与默认技能预设陷阱**：比对 `defaultSkillId` 与核心机制所需技能（如冻河默认 3 技能 `skchr_tocka_3`，若玩法依赖 2 技能自动触发则必须写入 `pregameRequirements`）。
   - 记录 `favorableBans`（不伤核心且高压缩率的外围 Ban 位）。

### 步骤 2 — 知识图谱与实战技巧库多维召回
1. 调用 `recall_archetypes_and_transitions({ bondIds, unitIds, keyword, bannedBondIds })`：
   - 从「核心/附加盟约交集」「共享关键干员」「同类独立乘区耦合」「升本/卡本节奏」四个维度召回近亲 `ArchetypeCard` 与可复用 1~4 阶 `TransitionModule`。
   - 将可参考/可平转流派记录到 `relatedArchetypeIds`、`pivotTargets` 与 `reusedTransitionModuleIds`。
2. 调用 `recall_heuristics({ focusBondIds, focusUnitIds, bannedBondIds })`：
   - 主动召回当前 Ban 池下依然存活的**借核叠层**（`borrowed_stacker`，如中期借佩佩/霍尔海雅）、**跨阵营瞄准**（`cross_bond_aim`，如铃兰对准获得时干员、塞雷娅站休整期结束干员身后、Mon3tr 周围 8 格、阿米娅站身后穿上限）、**经济外挂位**（`economy_plugin`，远见/奇迹/投资人）与**避坑红线**（`anti_pitfall`）。

### 步骤 3 — Ban 位分叉推演与 5~6 阶向 1~4 阶反向补全
围绕终局启动门槛（如迅捷 40 层全员回 SP / 229 层 100% 永动、谢拉格冻结乘区、关键 5~6 阶核心到位），反向设计完整局内运营：
- **升本节奏（`levelingGuide`）**：给出 3~5 个明确本数节点（`targetLevel`、`timing`、`upgradeCondition`、`holdOrRollCondition`）。
- **分阶段抓牌（`stageDrafting`）**：拆解 `midGame`、`lateGame`、`bossFight` 各自的 `onBoard[]`（上场主力/叠层阵型）与 `onBench[]`（备战经济/特刷/转职插件）。
- **叠层三分类（`stackingBreakdown`）**：明确区分 `nativeStackers`（本家叠层核）、`supportAmplifiers`（塞雷娅/铃兰/Mon3tr/华法琳/阿米娅/凛御银灰等辅助增幅器）与 `borrowedStackers`（跨阵营借用叠层手及 `borrowWindow` / `replaceNote`）。
- **终局终端分类（`terminalBreakdown`）**：区分 `nativeTerminals` 与 `transferTerminals`（明确 `equipId`、`targetBondId`、`requiresIsomer`）。
- **多 Ban 分支（`banBranches`）**：构造 2~3 条典型额外 Ban 分支，并在搜不到核心或缺少局外 Box 预设时指定平滑切换的 `pivotTargets`。

### 步骤 4 — 确定性引擎数学闭环校验
1. 调用 `calc_stacking` 校验核心叠层站位拓扑与单场层数产出：
   - 若返回 `ELITE_DOWNGRADE_LOSS` 预警（如白华法琳搭配阿米娅优于金华法琳），必须在 `coreUnits[].preferRank` 与 `pitfalls` 中显式标明 `normal`（严禁默认合金）。
   - 核验变形同构体 + 转职装备仅追加叠层目标盟约，**绝不改变 `firstBondId`**。
2. 对每一条计划写入的 `retrievalChains` 调用 `find_search_paths`：
   - 确认 `anchor.firstBondId ∈ target.bondIds`（或合法的 `comm_device` 空集回退）且 `target.tier <= targetLevelL`；
   - 记录实际候选池大小 `|C|` 与命中率（例如 4 本以 1 阶 `陨星` 第一盟约 `swiftShip` 捞 4 阶 `W`；5 本以 1 阶乌萨斯第一盟约低阶卡捞 `冻河`）。

### 步骤 5 — `theorycrafted` 草稿落盘与双向技巧沉淀
1. 组装严格符合 `ArchetypeCard` Schema 的完整草稿，调用 `validate_and_save_draft({ draft })`：
   - 工具会自动拦截任何未知 `charId`/`bondId`/`trapId`/`bandId`、非法转职装备或错误第一盟约检索锚点；
   - 校验通过后强制写入 `origin: "agent_synthesized"`、`verificationStatus: "theorycrafted"` 并保存至 `data/archetypes/drafts/<archetypeId>.json`。
   - 若校验返回 `errors`，**必须逐条修正并重新调用 `validate_and_save_draft` 直至 `valid: true, saved: true`**。
2. **双向技巧沉淀（`heuristics.yaml` 写回）**：
   - 若在本次推演中发现了**跨流派可复用**的借核叠层、跨阵营瞄准、经济外挂、转职终局或避坑规律，调用 `save_heuristic({ heuristic })` 将其写入 `data/knowledge/heuristics.yaml`（设置 `origin: "ai_discovered"`、`verified: false`，等待玩家实战核验）。
   - 切勿写入仅对单一冷门局面有效的一次性废话或重复 `id`。

---

## 4. 实战验证与转正 SOP（`promote-draft`）

草稿落盘后，客户端打包时会对 `verificationStatus === "theorycrafted"` 卡片自动挂载「理论构筑」徽章并降权展示。待玩家局内实战验证通过后，按以下 SOP 转正：

```powershell
# 1. 运行 pipeline promote-draft 将草稿从 drafts/ 校验并转正至正式流派库
pipeline\.venv\Scripts\python.exe -m weishu_pipeline promote-draft <archetypeId>

# 2. 若沉淀的新 heuristic 也已实战核验，可将 data/knowledge/heuristics.yaml 中对应条目改为 verified: true

# 3. 重建离线数据包（更新 data/dist/bundle.json 与 manifest.json）
pipeline\.venv\Scripts\python.exe -m weishu_pipeline build

# 4. 同步离线发布包与客户端测试
pnpm.cmd package:bundle; pnpm.cmd test
```

---

## 5. 标准推演速查样例：「迅捷-雪猎-冻河-谢拉格」

1. `lookup_entity({"query":"雪猎"})` -> `char_4211_snhunt`（Ⅱ阶，`bondIds: ["kjeragShip", "preciShip"]`，`firstBondId: "kjeragShip"`，默认 2 技能 `skchr_snhunt_2`）。
2. `lookup_entity({"query":"冻河"})` -> `char_4244_tocka`（Ⅴ阶，`bondIds: ["ursusShip", "swiftShip"]`，`firstBondId: "ursusShip"`，默认 3 技能 `skchr_tocka_3`）。
3. `eval_ban_survival({"targetUnitIds":["雪猎","冻河"],"targetBondIds":["谢拉格","迅捷"]})` -> 自动挖出隐形单核心 Ban 陷阱：**`ursusShip`（乌萨斯）必活**，且需写入 `pregameRequirements`（玩家需持有冻河并手切 2 技能【意欲呼啸之心】）。
4. `recall_archetypes_and_transitions({"bondIds":["kjeragShip","swiftShip"]})` + `recall_heuristics({"focusBondIds":["kjeragShip","swiftShip"],"focusUnitIds":["char_4211_snhunt","char_4244_tocka"]})` -> 召回谢拉格冻结流、铃兰对准雪猎复读获得时、变形同构体转谢拉格独立乘区等技巧。
5. `find_search_paths({"targetId":"冻河","shopLevelL":5})` -> 确认 5 本捞冻河需使用第一盟约为 `ursusShip` 的锚点（而非 `swiftShip`）。
6. `validate_and_save_draft` -> 落盘 `data/archetypes/drafts/swift_snowhunt_tocka_kjerag.json`（`origin: "agent_synthesized"`，`verificationStatus: "theorycrafted"`）。
