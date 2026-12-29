# 《卫戍协议》助手开发进度与断点续传记录（CHECKPOINT）

> **用途**：用于在额度受限、会话切换或中断后无缝续接工作。每次续接时，请先阅读本文件、[WORK_PLAN.md](./WORK_PLAN.md) 与 [DEV_ENVIRONMENT.md](./DEV_ENVIRONMENT.md)，按「当前断点与下一步指令」直接继续，无需重复调研。
> **最后更新**：2026-12-29 11:46（M2 Phase 1 `apps/web` 底座、AntV G6 v5 纯 Canvas 关系网/思维导图、响应式外壳与并行分流手册全链路验收通过）

---

## 一、总体里程碑看板

| 里程碑 | 内容 | 状态 | 验收状态与产物 |
| :--- | :--- | :--- | :--- |
| **调研与主方案** | PRTS/解包数据源、卫戍机制、社区采集、开源参考、双端图谱架构、M5 Skill 扩展 | ✅ 已完成 | `docs/WORK_PLAN.md`（9 章 / 919 行，已复验） |
| **M0：骨架与基础配置** | Git 初始化 (`main`)、Monorepo (`pnpm` + `packages/`)、`.gitignore`、`@weishu/shared-types` | ✅ 已完成 | `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `packages/shared-types/` |
| **M1.1：官方解包同步与归档** | Python `pipeline/`、`torappu.prts.wiki` 动态拉取、`act3autochess V3_1_1` 快照归档、生成 `data/dist/bundle.json` | ✅ 已完成 | `pipeline/`, `data/snapshots/act3autochess_V3_1_1/`, `data/overrides/`, `data/dist/bundle.json` (382 KB), `manifest.json` |
| **M1.2：纯 TS 确定性核心引擎** | Ban 推演、公式化叠层、DPS 乘区、双向+链式定向检索、玩法推荐打分（零运行时依赖） | ✅ 已完成 | `packages/core-engine/`（5 大引擎 + 26 个 Vitest 用例全绿） |
| **M1.3：端到端契约验收** | TS 引擎直连真实 `data/dist/bundle.json` 非 skip 联调 + `grant_garrison` 边界审计修复 | ✅ 已完成 | `pytest 10/10` + `pnpm.cmd typecheck/build/test 26/26` 全通过 |
| **M2：图谱前端与计算器 UI** | `apps/web/`：React + Vite + AntV G6 v5 纯 Canvas 关系网/思维导图 + PC 抽屉 / Android BottomSheet + 叠层/DPS/检索计算器 | 🟡 进行中（Phase 1 底座与纯 Canvas 图谱已完成；Phase 2 独立计算器面板已按文件边界拆出待并行） | `apps/web/`（React 19 + Vite 6 + Tailwind v4 + Zustand 5 + `@antv/g6@5.1.1` 纯 Canvas 双模态图谱、顶部 Ban 芯片条、PC 抽屉 / Mobile 3 段 BottomSheet、节点详情与总览面板、4 个冻结契约面板槽位、`store/graph` 14 单测全绿）+ `docs/M2_PARALLEL_TASKS.md` |
| **M3：社区攻略离线采集管道** | B站/NGA/小黑盒混合采集 + `patch_watermark.yaml` + DeepSeek 结构化提炼 + 防幻觉校验 | ⬜ 未开始 | 依赖 M1（已就绪） |
| **M4：双端独立安装包与热更新** | Tauri 2.0 (`.exe`) + Capacitor (`.apk`) + `PlatformAdapter` + 数据包一键热更/本地导入 | ⬜ 未开始 | 依赖 M2 |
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

# 3) 运行全仓 TS 类型检查、构建与单测（40 passed：core-engine 26 + apps/web 14）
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

---

## 四、当前断点与下一步续接指令

- **当前断点**：**M0 + M1 已 100% 验收闭环，M2 Phase 1（`apps/web` 完整底座与 AntV G6 v5 纯 Canvas 关系网/思维导图）已验收通过**（40 个 TS 单测 + 10 个 Python 单测全绿，Chrome 实测 PC 桌面端 + Mobile 390×844 均 0 报错、空 API Key 全程零外网请求）。
  - 核心产物：`apps/web/src/platform/`（`PlatformAdapter` + 离线包加载/本地手动导入）、`apps/web/src/store/`（Zustand 状态机与实时 Ban/雷达/推荐计算）、`apps/web/src/graph/`（纯 Canvas G6 v5 关系网 + 5 分支思维导图 + HUD 工具栏）、`apps/web/src/components/`（`BanTopBar` / `ResponsivePanelShell` / `NodeInspectorCard` / `AiSettingsModal`）、`apps/web/src/panels/contracts.ts`（冻结契约）及 4 个严格类型化面板槽位，以及分流任务手册 [M2_PARALLEL_TASKS.md](./M2_PARALLEL_TASKS.md)。
- **下一步目标（M2 Phase 2：按零重叠文件边界并行填充 4 个计算器/推荐面板 + 补齐单测）**：
  - 详细冻结文件边界、GemLatch 模式 1 `allowlist.toml` 追加片段（`tsc_web_check` / `vitest_web`）、真实 `@weishu/core-engine` 导出速查表与 5 个即贴即用 Prompt 均已写入 **[docs/M2_PARALLEL_TASKS.md](./M2_PARALLEL_TASKS.md)**：
    - **Task A（Gemini Web + GemLatch 模式 1）**：`apps/web/src/panels/StackingCalculatorPanel.tsx`（四合院预设、拓扑编辑器、`MechanicsConfig` 边界开关、白/金华法琳 105→84 降次预警）
    - **Task B（Gemini Web + GemLatch 模式 1）**：`apps/web/src/panels/DpsCalculatorPanel.tsx`（四段面板、破甲/法穿四步顺序、30fps 攻速帧 `aspdToNextFrame` 指示、盟约层数注入与防/抗对比）
    - **Task C（Gemini Web + GemLatch 模式 1）**：`apps/web/src/panels/RetrievalPanel.tsx`（正向 100%/≥50% 雷达 + 反向多步链式检索 `findReverseRetrievalPaths` + 候选池抽屉 + 点击高亮 G6 画布链路）
    - **Task D（Gemini Web + GemLatch 模式 1 或 `gemini.cmd`）**：`apps/web/src/panels/RecommendPanel.tsx`（5 维透明打分条、`verified`/`needs_review`/`theorycrafted` 徽章过滤、平滑转阵与可选 DeepSeek 深聊）
    - **Task E（`gemini.cmd -m gemini-3.8-flash` / `gemini-3.5-flash-lite`）**：`apps/web/src/panels/__tests__/**` 面板单测与离线红线巡检
- **分流执行与回收验收指令**：
  1. **Gemini Web + GemLatch 模式 1**：确认 `git status` 干净后运行 `powershell -ExecutionPolicy Bypass -File .\.tools\gemlatch\start-weishu-safe.ps1`，打开 `https://gemini.google.com/devmode`，直接复制粘贴 `docs/M2_PARALLEL_TASKS.md` 中的 **Task A / B / C / D** Prompt 逐项完成并人工点选 Allow；用完务必运行 `stop-weishu.ps1`。
  2. **官方 `gemini.cmd`**：在 `F:\weishuxieyi` 执行 `gemini.cmd --skip-trust -m gemini-3.8-flash -p "请阅读 docs/M2_PARALLEL_TASKS.md 的 Task E 并执行。"`。
  3. **回到 Antigravity 统一验收**：发送以下指令做收口验证并提交推送：
     > 「请先阅读 `docs/CHECKPOINT.md` 和 `docs/M2_PARALLEL_TASKS.md`，检查当前 `git diff` 是否严守文件写边界，运行全仓 `pnpm.cmd typecheck; pnpm.cmd build; pnpm.cmd test; pipeline\.venv\Scripts\pytest.exe -q pipeline\tests` 及浏览器联调验收（PC + Mobile），通过后更新 `CHECKPOINT.md` 并提交推送，随后准备进入 M3。」
