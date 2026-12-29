# 《卫戍协议》助手开发进度与断点续传记录（CHECKPOINT）

> **用途**：用于在额度受限、会话切换或中断后无缝续接工作。每次续接时，请先阅读本文件、[WORK_PLAN.md](./WORK_PLAN.md) 与 [DEV_ENVIRONMENT.md](./DEV_ENVIRONMENT.md)，按「当前断点与下一步指令」直接继续，无需重复调研。
> **最后更新**：2026-12-29 13:02（**M2 完整验收闭环**：Phase 1 `apps/web` + AntV G6 v5 纯 Canvas 双模态图谱底座 + Phase 2 四大独立计算器/推荐面板与单测全链路通过，准备进入 M3）

---

## 一、总体里程碑看板

| 里程碑 | 内容 | 状态 | 验收状态与产物 |
| :--- | :--- | :--- | :--- |
| **调研与主方案** | PRTS/解包数据源、卫戍机制、社区采集、开源参考、双端图谱架构、M5 Skill 扩展 | ✅ 已完成 | `docs/WORK_PLAN.md`（9 章 / 919 行，已复验） |
| **M0：骨架与基础配置** | Git 初始化 (`main`)、Monorepo (`pnpm` + `packages/`)、`.gitignore`、`@weishu/shared-types` | ✅ 已完成 | `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `packages/shared-types/` |
| **M1.1：官方解包同步与归档** | Python `pipeline/`、`torappu.prts.wiki` 动态拉取、`act3autochess V3_1_1` 快照归档、生成 `data/dist/bundle.json` | ✅ 已完成 | `pipeline/`, `data/snapshots/act3autochess_V3_1_1/`, `data/overrides/`, `data/dist/bundle.json` (382 KB), `manifest.json` |
| **M1.2：纯 TS 确定性核心引擎** | Ban 推演、公式化叠层、DPS 乘区、双向+链式定向检索、玩法推荐打分（零运行时依赖） | ✅ 已完成 | `packages/core-engine/`（5 大引擎 + 26 个 Vitest 用例全绿） |
| **M1.3：端到端契约验收** | TS 引擎直连真实 `data/dist/bundle.json` 非 skip 联调 + `grant_garrison` 边界审计修复 | ✅ 已完成 | `pytest 10/10` + `pnpm.cmd typecheck/build/test 26/26` 全通过 |
| **M2：图谱前端与计算器 UI** | `apps/web/`：React + Vite + AntV G6 v5 纯 Canvas 关系网/思维导图 + PC 抽屉 / Android BottomSheet + 叠层/DPS/检索/推荐 4 大计算器面板 | ✅ 已完成 | **Phase 1**：`apps/web/` 底座（React 19 + Vite 6 + Tailwind v4 + Zustand 5 + `@antv/g6@5.1.1` 纯 Canvas 双模态图谱、顶部 Ban 芯片条、PC 抽屉 / Mobile 3 段 BottomSheet、节点详情与总览、`PlatformAdapter` 离线加载/导入、`store`/`graph` 14 单测）<br>**Phase 2**：4 大独立面板（`StackingCalculatorPanel.tsx` + `stackingPresets.ts`、`DpsCalculatorPanel.tsx` + `dpsHelpers.ts`、`RetrievalPanel.tsx` + `retrievalHelpers.ts`、`RecommendPanel.tsx` + `recommendHelpers.ts`）+ `panelsHelpers.test.ts`（13 单测），全仓 **53 TS + 10 Python 单测全绿**，桌面/Mobile `390×844` 端到端交互与离线红线（0 报错、空 API Key 0 外网请求）验收通过 |
| **M3：社区攻略离线采集管道** | B站/NGA/小黑盒混合采集 + `patch_watermark.yaml` + DeepSeek 结构化提炼 + 防幻觉校验 | ⬜ 未开始 | 依赖 M1（已就绪；M0+M1+M2 已闭环，下一阶段启动） |
| **M4：双端独立安装包与热更新** | Tauri 2.0 (`.exe`) + Capacitor (`.apk`) + `PlatformAdapter` + 数据包一键热更/本地导入 | ⬜ 未开始 | 依赖 M2（已就绪） |
| **M5（P2 低优先级扩展）** | `skills/stronghold-strategist/SKILL.md` + `packages/agent-bridge/` 启发式联想攻略研发 | ⬜ 未开始 | 依赖 M1 + M3 |

---

## 二、已验收实测数据与环境备忘

### 1. 本地开发环境与多通道配置（详见 [DEV_ENVIRONMENT.md](./DEV_ENVIRONMENT.md)）
- **工具链**：`git 2.53.0`、`Python 3.11.8`（虚拟环境位于 `pipeline/.venv/`）、`Node v24.14.1`、`gemini.cmd 0.74.1`
- **PowerShell 注意**：请统一用 **`pnpm.cmd` / `npm.cmd` / `gemini.cmd`** 避开 `.ps1` 执行策略拦截。
- **Git 私有仓库**：`main` 已推送至私有远端 `https://github.com/Fengyan-233/weishuxieyi.git`（已装官方 GitHub 插件；推送代码请单独运行原生 `git push`）。
- **已验证的三条独立模型通道**：
  1. **Antigravity 主控**：负责 M2 工程骨架、AntV G6 v5 纯 Canvas 核心画布、联调与验收；
  2. **Gemini Web + GemLatch 模式 1**（`0.8.2` + `ngrok` 固定域名 `flagship-zap-think.ngrok-free.dev`，严格单会话 `/devmode`、零 CDP、9 安全工具）：负责独立 UI 面板组件与代码 Review；
  3. **官方 `gemini.cmd` + AI Studio `GEMINI_API_KEY`**（推荐 `-m gemini-3.5-flash-lite` / `gemini-3.8-flash`）：负责终端轻量脚本、单测补全及 M3 提炼调试。

### 2. 一键回归命令（均已实测 0 退出码）
```powershell
# 1) 重新同步官方解包并构建静态数据包
pipeline\.venv\Scripts\python.exe -m weishu_pipeline sync
pipeline\.venv\Scripts\python.exe -m weishu_pipeline build

# 2) 运行 Python 数据完整性测试（10 passed）
pipeline\.venv\Scripts\pytest.exe -v pipeline\tests

# 3) 运行全仓 TS 类型检查、构建与单测（53 passed：core-engine 6 files / 26 passed + apps/web 3 files / 27 passed）
pnpm.cmd typecheck
pnpm.cmd build
pnpm.cmd test

# 4) 本地启动 Web 开发预览（完全离线加载本地 data/dist/bundle.json，零外网请求）
pnpm.cmd --filter @weishu/web dev --port 5173
```

### 3. 已落盘官方数据基线
- **数据版本**：`act3autochess` / `V3_1_1`（`VersionControl:80.4.0`）
- **离线归档**：`data/snapshots/act3autochess_V3_1_1/`（`meta.json`, `stronghold_raw.json`, `characters_subset.json`）
- **静态产物**：`data/dist/bundle.json`（382 KB）与 `data/dist/manifest.json`
- **SHA-256**：`74be00a79b7f239d9e2b8d0622148b8898122d3395182dcd46a5b96297629eb1`
- **数据规模**：26 盟约（10 核心 + 9 战斗附加 + 3 整备附加 + 4 特殊免疫 Ban）、156 干员（142 商店固定 + 12 DIY 槽 + 2 隐藏策略）、70 装备（含变形同构体 + 18 盟约转职装备 + 5 检索装备）、26 模式、61 策略。

---

## 三、已解决的关键边界缺陷记录

1. **荒芜拉普兰德群体赋予特质（`garrison_79_b -> garrison_145_a`）**：初验时发现其 `directionMasks` 误判为 `global_same_bond` 且 TS 引擎回退分支丢失 `filterBondIds` 与 `bond_by_id`；已在 `build_bundle.py` 修复为 `ally_all` + `filterBondIds: ["siracusaShip"]`，在 `stackingEngine.ts` 补齐过滤与目标盟约保护，并在双端测试中新增回归断言。
2. **React 19 StrictMode 下 AntV G6 v5.1.1 生命周期竞态**：`StrongholdCanvas.tsx` 初验时在 StrictMode 双挂载卸载瞬间触发未完成首帧渲染的 `stopLayout()` 空指针与销毁后 `render()` 控制台报错；已通过 `safeStopLayout` / `safeDestroyGraph`（`graph.rendered && !graph.destroyed` 保护）及 `requestAnimationFrame` + `cancelled` 延迟首帧调度彻底清零（浏览器实测 0 console errors / 0 exceptions / 0 failed requests）。
3. **M2 Phase 2 四大面板集成审计修复**：
   - **叠层面板（`stackingPresets.ts` / `StackingCalculatorPanel.tsx`）**：修正 `warfarin_downgrade` 预设（艾雅法拉前置承接白华法琳 + 双金阿米娅 + 薇薇安娜），使真实 `calculateStackingSetup` 直接产出 `奥术 105 层` 与引擎级 `ELITE_DOWNGRADE_LOSS`（`105 → 84`，净亏 `21`）；修正 `high_spec` 预设让佩佩经 `变形同构体` 转职 `奥术`（保留第一盟约 `萨尔贡`）并修复 `hasIsomer` 门控与导入拓扑自动推演；
   - **DPS 面板（`dpsHelpers.ts` / `DpsCalculatorPanel.tsx`）**：修复 `parseNumberList` 尾随/前导逗号被解析为 `0` 归零乘区的问题，补充有限数校验防 `NaN`/`Infinity`，并补齐真实 `bundle` 攻速/攻击 `buffBlackboard` 键映射与叠层面板联动同步；
   - **检索与推荐面板（`RetrievalPanel.tsx` / `RecommendPanel.tsx` / `recommendHelpers.ts`）**：补齐从节点详情跳转自动切至 `reverse` 子页与 G6 画布链路高亮/一键清除闭环；核验空 API Key 严格零 `fetch` 离线门禁、修复 `buildChatCompletionsUrl` 重复后缀边界，并解决 396px 抽屉与 Mobile `390×844` BottomSheet 横向溢出。

---

## 四、当前断点与下一步续接指令

- **当前断点**：**M0 + M1 + M2 已 100% 验收闭环**。
  - **全仓静态与单测全绿**：`pnpm.cmd typecheck`（0 error across `@weishu/shared-types` / `@weishu/core-engine` / `@weishu/web`）、`pnpm.cmd build`（`vite build` 2875 modules，0 error）、`pnpm.cmd test`（**53 passed**：`packages/core-engine` 6 files / 26 passed + `apps/web` 3 files / 27 passed，含 `builders.test.ts` 9 + `store.test.ts` 5 + `panelsHelpers.test.ts` 13）、`pytest`（**10 passed**）。
  - **双端交互与离线红线实测通过**（无头 Chrome CDP，PC 桌面端 + Mobile `390×844`）：**0 console errors / 0 page exceptions / 0 failed requests / 0 external network requests**；四合院（`灵巧 126 层`）一键推至 DPS 面板实时更新（`74 → 177`，30fps `34 帧 / 1.133s`，物理防御与法抗曲线无 `NaN`）、白/金华法琳降次红警（`105 → 84`，净亏 `21`）、L6 反向多步链式检索高亮 G6 画布与清除、推荐面板 10 核心盟约入口与 `theorycrafted` 开关及空 API Key 离线门禁均已实测通过。
  - **M2 完整交付产物**：
    - Phase 1：`apps/web/src/platform/`、`apps/web/src/store/`、`apps/web/src/graph/`、`apps/web/src/components/`、`apps/web/src/panels/contracts.ts`；
    - Phase 2：`apps/web/src/panels/StackingCalculatorPanel.tsx` + `stackingPresets.ts`、`DpsCalculatorPanel.tsx` + `dpsHelpers.ts`、`RetrievalPanel.tsx` + `retrievalHelpers.ts`、`RecommendPanel.tsx` + `recommendHelpers.ts`、`apps/web/src/panels/__tests__/panelsHelpers.test.ts`。
- **下一步目标（M3：社区攻略离线采集与提炼流水线，依据 [WORK_PLAN.md](./WORK_PLAN.md) 第 6 章）**：
  1. **版本水位线一等公民与 Diff 驱动**：在 `pipeline/config/` 落地 `patch_watermark.yaml`（`patch_effective_date`、`grace_window_hours`、`allow_pinned_errata_rescan`、`major_changelog_summary`、`changed_entities`）与 `sources.yaml`（B站白名单 UP 主、NGA 版块 `fid`、限流参数），并实现 `weishu_pipeline diff` 自动比对历史快照产出变动实体与标废列表。
  2. **多源混合采集器（`pipeline/collectors/`）**：
     - `bilibili.py`：WBI 签名 + Cookie/限流防 `-352/-412`，按 L0（水位线硬截断 + 收藏/播放比）→ L1（官方 AI 总结）→ L2（官方字幕优先 + `yt-dlp -f 30216` 64kbps m4a 音频 + 简介/UP 主置顶勘误评论/Opus 长图）分层采集；
     - `nga.py`：`thread.php` / `read.php` + `__output=11` JSON 直出（限流时自动降级 HTML 解析）；
     - `heybox_share.py`（+ 轻量浏览器导出收件箱）：仅解析用户提供的小黑盒分享链接 H5 `initial_state` 与原图，严禁硬磕全站 `hkey`。
  3. **多模态转写与低成本 LLM 漏斗提炼（`pipeline/extractors/`）**：
     - `asr_funasr.py`：从官方 `bundle.json` 自动导出全量干员/盟约/装备/策略热词表 `hotword.txt`，驱动本地 FunASR 转写；
     - `vlm_image.py`：仅对高价值一图流/站位表长图按需调用 VLM；
     - `llm_deepseek.py`：基于 `openai` 兼容接口实现 L1 轻量判重打分与 L2 Structured Outputs / JSON Mode 精抽（注入 `patch_effective_date` 与 `major_changelog_summary`，强制输出 `outdated_content_detected` 与 `evidence_quotes`）。
  4. **L3 确定性防幻觉校验与静态包合入（`pipeline/validators/` + `build`）**：
     - 落地 `data/overrides/slang_dict.json` 黑话/ASR 谐音归一化词典、受控实体 ID 白名单校验、第一盟约与解包 `blackboard` 真值强覆写、同流派多源融合（保留 `sources[].conflictNote`），输出标准 `ArchetypeCard` 写入 `data/archetypes/` 并合入 `data/dist/bundle.json`（与前端 `RecommendPanel` 无缝联动）。
  5. **离线可回归测试与低成本验证**：在 `pipeline/tests/` 补齐水位线旧样本 100% 拦截、黑话归一化与幻觉拦截、多源融合与 `bundle.json` Schema 契约测试（纯离线 fixture 驱动，不依赖实时外网）。
- **新会话一键续接指令（进入 M3）**：
  > 「请先阅读 `docs/CHECKPOINT.md`、`docs/WORK_PLAN.md`（重点第 6 章与第 3.2 节 `ArchetypeCard` Schema）和 `docs/DEV_ENVIRONMENT.md`。当前 M0+M1+M2 已 100% 闭环（53 TS + 10 Python 单测全绿），现在正式启动 **M3：社区攻略离线采集与提炼流水线**。请先检查 `pipeline/` 现有结构与依赖，拆解 M3 实施计划（优先落地 `patch_watermark.yaml` + `diff`、`slang_dict.json` + L3 防幻觉校验器、`llm_deepseek.py` 漏斗与 B站/NGA/小黑盒采集器及离线 pytest 回归集），遵循 `DEV_ENVIRONMENT.md` 多通道低打扰协作纪律开始推进。」
