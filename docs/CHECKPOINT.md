# 《卫戍协议》助手开发进度与断点续传记录（CHECKPOINT）

> **用途**：用于在额度受限、会话切换或中断后无缝续接工作。每次续接时，请先阅读本文件、[WORK_PLAN.md](./WORK_PLAN.md) 与 [DEV_ENVIRONMENT.md](./DEV_ENVIRONMENT.md)，按「当前断点与下一步指令」直接继续，无需重复调研。
> **最后更新**：2026-12-29 11:18（M0 + M1 全链路复验通过 + 私有 GitHub 仓库与三通道环境部署验收完成）

---

## 一、总体里程碑看板

| 里程碑 | 内容 | 状态 | 验收状态与产物 |
| :--- | :--- | :--- | :--- |
| **调研与主方案** | PRTS/解包数据源、卫戍机制、社区采集、开源参考、双端图谱架构、M5 Skill 扩展 | ✅ 已完成 | `docs/WORK_PLAN.md`（9 章 / 919 行，已复验） |
| **M0：骨架与基础配置** | Git 初始化 (`main`)、Monorepo (`pnpm` + `packages/`)、`.gitignore`、`@weishu/shared-types` | ✅ 已完成 | `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `packages/shared-types/` |
| **M1.1：官方解包同步与归档** | Python `pipeline/`、`torappu.prts.wiki` 动态拉取、`act3autochess V3_1_1` 快照归档、生成 `data/dist/bundle.json` | ✅ 已完成 | `pipeline/`, `data/snapshots/act3autochess_V3_1_1/`, `data/overrides/`, `data/dist/bundle.json` (382 KB), `manifest.json` |
| **M1.2：纯 TS 确定性核心引擎** | Ban 推演、公式化叠层、DPS 乘区、双向+链式定向检索、玩法推荐打分（零运行时依赖） | ✅ 已完成 | `packages/core-engine/`（5 大引擎 + 26 个 Vitest 用例全绿） |
| **M1.3：端到端契约验收** | TS 引擎直连真实 `data/dist/bundle.json` 非 skip 联调 + `grant_garrison` 边界审计修复 | ✅ 已完成 | `pytest 10/10` + `pnpm.cmd typecheck/build/test 26/26` 全通过 |
| **M2：图谱前端与计算器 UI** | `apps/web/`：React + Vite + AntV G6 v5 纯 Canvas 关系网/思维导图 + PC 抽屉 / Android BottomSheet + 叠层/DPS/检索计算器 | ⬜ **下一阶段** | 依赖 M1（已就绪，可直接开工） |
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

# 3) 运行 TS 类型检查、构建与单测/真实 bundle 集成测试（26 passed）
pnpm.cmd typecheck
pnpm.cmd build
pnpm.cmd test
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

---

## 四、当前断点与下一步续接指令

- **当前断点**：**M0 + M1 已 100% 验收闭环**，所有官方卫戍数据与纯 TS 核心计算引擎均已落盘并经端到端联调通过。
- **下一步目标（M2：前端关系网络/思维导图与计算器 UI）**：
  1. 在 `apps/web/` 初始化 React + TypeScript + Vite + Tailwind + Zustand 工程，引入 `@weishu/shared-types`、`@weishu/core-engine` 与 `AntV G6 v5`（仅启用纯 Canvas 渲染器）。
  2. 实现顶部 Ban 盟约快速点选栏 + 难度模式切换器，实时驱动纯 Canvas 关系网络/思维导图剪枝高亮（节点状态：`alive`/`banned`/`focused`/`dimmed`）。
  3. 实现响应式详情面板（PC 右侧抽屉 / Android 底部 BottomSheet）：
     - 盟约与剩余干员/叠层主力总览
     - 公式化叠层计算器（含佩佩/凛御银灰/华法琳/阿米娅预设与白/金降次预警）
     - DPS 乘区计算器
     - 双向+链式定向检索面板（点击一键高亮检索路径）
     - 玩法思路推荐列表（含 `verified` / `theorycrafted` 徽章）+ 可选 DeepSeek 深聊设置入口。
- **新开对话窗口直接发送以下指令即可无缝开工 M2**：
  > 「请先阅读 `docs/CHECKPOINT.md`、`docs/DEV_ENVIRONMENT.md` 和 `docs/WORK_PLAN.md`（第 5 章与 M2 里程碑），从当前断点开始执行 M2：先由你搭建 `apps/web`（React + Vite + Tailwind + Zustand + AntV G6 v5 纯 Canvas 关系网/思维导图核心与状态层），并按文件边界拆出可交给 Gemini Web（GemLatch 模式 1）或 `gemini.cmd` 并行编写的独立计算器面板任务清单。」
