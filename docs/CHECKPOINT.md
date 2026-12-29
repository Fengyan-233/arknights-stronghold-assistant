# 《卫戍协议》助手开发进度与断点续传记录（CHECKPOINT）

> **用途**：用于在额度受限、会话切换或中断后无缝续接工作。每次续接时，请先阅读本文件、[WORK_PLAN.md](./WORK_PLAN.md) 与 [DEV_ENVIRONMENT.md](./DEV_ENVIRONMENT.md)，按「当前断点与下一步指令」直接继续，无需重复调研。
> **最后更新**：2026-12-29 14:00（**M3 完整验收闭环**：离线攻略采集/提炼/L3 防幻觉校验管道全栈落地 + 3 张首批实战/理论流派卡合入 `bundle.json` + **163/163** 双端自动化测试与浏览器 E2E 全通过，准备进入 M4 双端打包与热更新）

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
| **M3：社区攻略离线采集管道** | B站/NGA/小黑盒混合采集 + `patch_watermark.yaml` + DeepSeek 结构化提炼 + 防幻觉校验 | ✅ 已完成 | `pipeline/config/`（`patch_watermark.yaml`、`sources.yaml`）、`patch_diff.py`、3 大采集器（`bilibili.py`、`nga.py`、`heybox_share.py` + 油猴收件箱脚本）、3 大提取器（`asr_funasr.py` 导出 422 热词、`vlm_image.py`、`llm_deepseek.py`）、L3 防幻觉校验与融合（`normalizer.py`、`anti_hallucination.py`、`merger.py` + 扩充 `slang_dict.json`）、CLI 8 子命令 + 3 张种子流派卡合入 `bundle.json`；**110 Python + 53 TS = 163/163 单测全绿**，浏览器实时 E2E 与离线/安全红线验收通过（详见 [M3_PIPELINE_GUIDE.md](./M3_PIPELINE_GUIDE.md)） |
| **M4：双端独立安装包与热更新** | Tauri 2.0 (`.exe`) + Capacitor (`.apk`) + `PlatformAdapter` + 数据包一键热更/本地导入 | ⬜ 未开始 | 依赖 M2 + M3（均已就绪；下一阶段启动） |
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
# 1) 重新同步官方解包、导出 FunASR 热词并构建静态数据包（含 3 张已校验流派卡）
pipeline\.venv\Scripts\python.exe -m weishu_pipeline sync
pipeline\.venv\Scripts\python.exe -m weishu_pipeline build
pipeline\.venv\Scripts\python.exe -m weishu_pipeline export-hotwords

# 2) 运行 Python 管道全量测试（110 passed / 7 test files，100% 离线 fixture 驱动）
pipeline\.venv\Scripts\pytest.exe -v pipeline\tests

# 3) 运行全仓 TS 类型检查、构建与单测（53 passed / 9 test files：@weishu/core-engine 6 files / 26 passed + @weishu/web 3 files / 27 passed）
pnpm.cmd typecheck; pnpm.cmd build; pnpm.cmd test

# 4) 本地启动 Web 开发预览（完全离线加载本地 data/dist/bundle.json，零外网请求）
pnpm.cmd --filter @weishu/web dev --port 5173
```

### 3. 已落盘官方数据与流派基线
- **数据版本**：`act3autochess` / `V3_1_1`（`VersionControl:80.4.0`，`bundleVersion: 2026.12.29.V3_1_1`）
- **离线归档**：`data/snapshots/act3autochess_V3_1_1/`（`meta.json`, `stronghold_raw.json`, `characters_subset.json`）
- **静态产物**：`data/dist/bundle.json`（405,432 bytes / ~396 KB）、`data/dist/manifest.json`、`data/dist/funasr_hotword.txt`（422 条热词）
- **SHA-256**：`bb2be24a5951799745b62e2593d31c3bd524ea42fef9901691edc9aa31c5ed87`
- **数据规模**：26 模式、26 盟约（10 核心 + 9 战斗附加 + 3 整备附加 + 4 特殊免疫 Ban）、156 干员（142 商店固定 + 12 DIY 槽 + 2 隐藏策略）、70 装备（含变形同构体 + 18 盟约转职装备 + 5 检索装备）、61 策略、**3 张已校验流派卡**（`data/archetypes/act3autochess/`：`siheyuan_sargon_skillful.json`、`siracusa_lappland_swarm.json` 2 张 `verified` + `kjerag_swift_snhunt_tocka.json` 1 张 `theorycrafted`）。

---

## 三、已解决的关键边界缺陷记录

1. **荒芜拉普兰德群体赋予特质（`garrison_79_b -> garrison_145_a`）**：初验时发现其 `directionMasks` 误判为 `global_same_bond` 且 TS 引擎回退分支丢失 `filterBondIds` 与 `bond_by_id`；已在 `build_bundle.py` 修复为 `ally_all` + `filterBondIds: ["siracusaShip"]`，在 `stackingEngine.ts` 补齐过滤与目标盟约保护，并在双端测试中新增回归断言。
2. **React 19 StrictMode 下 AntV G6 v5.1.1 生命周期竞态**：`StrongholdCanvas.tsx` 初验时在 StrictMode 双挂载卸载瞬间触发未完成首帧渲染的 `stopLayout()` 空指针与销毁后 `render()` 控制台报错；已通过 `safeStopLayout` / `safeDestroyGraph`（`graph.rendered && !graph.destroyed` 保护）及 `requestAnimationFrame` + `cancelled` 延迟首帧调度彻底清零（浏览器实测 0 console errors / 0 exceptions / 0 failed requests）。
3. **M2 Phase 2 四大面板集成审计修复**：
   - **叠层面板（`stackingPresets.ts` / `StackingCalculatorPanel.tsx`）**：修正 `warfarin_downgrade` 预设（艾雅法拉前置承接白华法琳 + 双金阿米娅 + 薇薇安娜），使真实 `calculateStackingSetup` 直接产出 `奥术 105 层` 与引擎级 `ELITE_DOWNGRADE_LOSS`（`105 → 84`，净亏 `21`）；修正 `high_spec` 预设让佩佩经 `变形同构体` 转职 `奥术`（保留第一盟约 `萨尔贡`）并修复 `hasIsomer` 门控与导入拓扑自动推演；
   - **DPS 面板（`dpsHelpers.ts` / `DpsCalculatorPanel.tsx`）**：修复 `parseNumberList` 尾随/前导逗号被解析为 `0` 归零乘区的问题，补充有限数校验防 `NaN`/`Infinity`，并补齐真实 `bundle` 攻速/攻击 `buffBlackboard` 键映射与叠层面板联动同步；
   - **检索与推荐面板（`RetrievalPanel.tsx` / `RecommendPanel.tsx` / `recommendHelpers.ts`）**：补齐从节点详情跳转自动切至 `reverse` 子页与 G6 画布链路高亮/一键清除闭环；核验空 API Key 严格零 `fetch` 离线门禁、修复 `buildChatCompletionsUrl` 重复后缀边界，并解决 396px 抽屉与 Mobile `390×844` BottomSheet 横向溢出。

4. **M3 词典对齐与跨端回归修复**：
   - 修正 `data/overrides/slang_dict.json` 中 4 个历史错配 `charId`（`圣聆初雪`/`异格初雪` → `char_1046_sbell2`、`青枳` → `char_488_buildr`、`渡桥` → `char_4147_mitm`），并补充方舟卫戍常用黑话与 ASR 谐音条目（100% 校验对齐 `bundle.json`）；
   - 将 `apps/web/src/graph/__tests__/builders.test.ts` 中 M2 遗留的空流派断言改造为显式构造 `emptyBundle = { ...bundle, archetypes: [] }`，在 `bundle.json` 合入 3 张真实流派卡后同时保留空流派降级回归覆盖。

---

## 四、当前断点与下一步续接指令

- **当前断点**：**M0 + M1 + M2 + M3 已 100% 验收闭环**（操作运行手册详见 [M3_PIPELINE_GUIDE.md](./M3_PIPELINE_GUIDE.md)）。
  - **全仓静态与自动化单测全绿（163/163 passed）**：
    - Python `pipeline\.venv\Scripts\pytest.exe -v pipeline\tests`：**110/110 passed**（7 个测试文件：`test_bundle.py` 10、`test_cli_e2e.py` 14、`test_collector_bilibili.py` 18、`test_collectors_nga_heybox.py` 18、`test_extractors.py` 21、`test_validators.py` 21、`test_watermark_diff.py` 8）；
    - TypeScript `pnpm.cmd typecheck`（0 errors across `@weishu/shared-types` / `@weishu/core-engine` / `@weishu/web`）、`pnpm.cmd build`（0 errors）、`pnpm.cmd test`：**53/53 passed**（9 个测试文件：`@weishu/core-engine` 6 files / 26 passed + `@weishu/web` 3 files / 27 passed）。
  - **真实流派端到端浏览器验收与安全合规审计通过**（`http://localhost:5173/`，`1440×960`）：
    - **0 console errors / 0 page exceptions / 0 failed requests / 0 external network requests**；
    - `RecommendPanel` 真实加载 3 张已校验流派卡：关闭 `包含理论构筑 (theorycrafted)` 显示 2 张 `实战已验` 卡（`四合院灵巧萨尔贡叠层流` 83.7、`叙拉古荒芜拉普兰德群叠流` 81.8，`已过滤: 1`）并支持 5 维透明评分条展开；开启开关显示第 3 张 `迅捷雪猎冻河机关枪`（66.0，带 `理论构筑·降权` 紫标与 `局外预设` 提示）；
    - 点选 Ban `乌萨斯` 后，`迅捷雪猎冻河机关枪` 即时移入 `被 Ban 阻塞流派 (1)` 并精确提示 `缺失盟约：乌萨斯`、`缺失干员：冻河` 与 `平滑转阵` 目标；点击 `切入思维导图` 无缝渲染纯 Canvas G6 v5 五分支导图（29 节点）；
    - 安全与合规审计通过：0 硬编码 API Key/Cookie/Secret（仅环境变量引用 `BILI_COOKIE`/`NGA_COOKIE`/`DEEPSEEK_API_KEY`/`VLM_API_KEY`），小黑盒零 Native `hkey` 爬取，水位线旧样本拦截率 100%。
  - **M3 完整交付产物**：
    - 配置与基座：`pipeline/config/patch_watermark.yaml`、`pipeline/config/sources.yaml`、`pipeline/src/weishu_pipeline/{paths.py,m3_models.py,patch_diff.py,build_bundle.py,cli.py}`；
    - 采集/提取/校验模块：`pipeline/src/weishu_pipeline/collectors/{bilibili.py,nga.py,heybox_share.py,userscript/weishu_heybox_exporter.user.js}`、`extractors/{asr_funasr.py,vlm_image.py,llm_deepseek.py}`、`validators/{normalizer.py,anti_hallucination.py,merger.py}`；
    - 数据与文档：`data/overrides/slang_dict.json`、`data/archetypes/act3autochess/*.json`（3 张种子卡）、`data/dist/{bundle.json,manifest.json,funasr_hotword.txt}`、`docs/M3_PIPELINE_GUIDE.md`。
- **下一步目标（M4：双端独立安装包与热更新，依据 [WORK_PLAN.md](./WORK_PLAN.md) 第 2.1 / 3.3 / 5.2 / 8.1 节）**：
  1. **Windows 桌面壳工程（`apps/desktop/` — Tauri 2.0 `.exe`）**：
     - 初始化 Tauri 2.0 壳工程复用 `apps/web` 构建产物（WebView2），集成原生 `fs` / `dialog` / `http`（或安全 fetch）插件，配置窗口尺寸、小窗贴边与快捷键置顶能力，目标安装包体控制在实际轻量区间（~5–10 MB）。
  2. **Android 移动壳工程（`apps/mobile/` — Capacitor `.apk`）**：
     - 初始化 Capacitor Android 工程挂载 `apps/web` 构建产物，配置标准 Gradle 构建、安全区 `env(safe-area-inset-*)`、`text-size-adjust: 100%` 防 OEM 字体缩放破坏布局，目标 `.apk` 包体轻量可控（~8–15 MB）。
  3. **双端 `PlatformAdapter` 原生实现与离线热更新闭环**：
     - 补齐 `apps/web/src/platform/` 下 Tauri 2.0 与 Capacitor 适配器实现（`readBundle`、`writeBundle`、`pickLocalFile`、`fetchText`、`copyText`）；
     - 完整落地内嵌兜底包启动 → 「一键检查热更」（拉取 `manifest.json` 对比 `bundleVersion` → 下载 `bundle.json` → 校验 `SHA-256` 与 `schemaVersion` → 原子落盘 `appDataDir` / `Directory.Data` 并零重启重载引擎与图谱）；
     - 完整落地纯断网「手动导入本地 `.json` 数据包」链路与干员/装备图标本地缓存策略，确保飞行模式完全离线可用。
  4. **双端打包构建与断网实测验收**：
     - 在本机验证 Windows `.exe`（NSIS/便携产物）与 Android `.apk` 构建流程，执行断网/飞行模式、热更替换、本地 JSON 导入与全仓单测回归验收。
- **新会话一键续接指令（进入 M4）**：
  > 「请先阅读 `docs/CHECKPOINT.md`、`docs/WORK_PLAN.md`（重点第 2.1、3.3、5.2、8.1 节）和 `docs/DEV_ENVIRONMENT.md`。当前 M0+M1+M2+M3 已 100% 闭环（110 Python + 53 TS = 163/163 单测全绿，`bundle.json` 已合入 3 张流派卡，SHA-256 `bb2be24a5951799745b62e2593d31c3bd524ea42fef9901691edc9aa31c5ed87`），现在正式启动 **M4：双端独立安装包与热更新（Tauri 2.0 `.exe` + Capacitor `.apk`）**。请先检查本机 Rust/Cargo、Android SDK/JDK/Gradle 工具链现状以及 `apps/web/src/platform/` 现有适配器接口，制定 M4 实施计划并推进双端壳工程、原生 `PlatformAdapter`、SHA-256 热更新与断网本地导入闭环。」
