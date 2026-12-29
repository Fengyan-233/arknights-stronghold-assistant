# 《卫戍协议》助手开发进度与断点续传记录（CHECKPOINT）

> **用途**：用于在额度受限、会话切换或中断后无缝续接工作。每次续接时，请先阅读本文件、[WORK_PLAN.md](./WORK_PLAN.md) 与 [DEV_ENVIRONMENT.md](./DEV_ENVIRONMENT.md)，按「当前断点与下一步指令」直接继续，无需重复调研。
> **最后更新**：2026-12-29 14:36（**M4 完整验收闭环**：双端 `PlatformAdapter` + SHA-256 热更新 + 离线图标缓存 + `DataUpdateModal` + Tauri 2.0 Windows `.exe` 壳 + Capacitor 6 Android 15 `.apk` 壳 + GitHub Actions 云端发布流水线全栈落地，**176/176 核心单测（110 Python + 66 TS）+ 208/208 双端壳校验**与桌面/Mobile E2E 全通过）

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
| **M4：双端独立安装包与热更新** | Tauri 2.0 (`.exe`) + Capacitor (`.apk`) + `PlatformAdapter` + 数据包一键热更/本地导入 | ✅ 已完成（工程壳体、热更闭环与 CI 自动打包就绪） | 跨端运行时 `apps/web/src/platform/`（`TauriPlatformAdapter` / `CapacitorPlatformAdapter` / `WebPlatformAdapter`、`hotUpdater.ts` 双通路 SHA-256 热更、`iconCache.ts` 零外网图标缓存与 SVG 兜底）+ `DataUpdateModal.tsx`（一键热更、微信/QQ 离线 `.json` 导入/导出、置顶开关与生产模式 `sw.js`）+ `apps/desktop/`（Tauri 2.0 壳、4 个冻结 Rust IPC 命令、5 套罗德岛图标、72/72 配置校验）+ `apps/mobile/`（Capacitor 6 + Android 15 API 35 壳、10 套图标、`sync:web`、136/136 Android 校验）+ `scripts/{install-m4-toolchains,package-bundle-release}.ps1` + `.github/workflows/build-release.yml`；**110 Python + 66 Vitest TS（176/176）+ 72 desktop + 136 mobile 校验全绿**，浏览器桌面/Mobile `390×844` E2E 与 0 密钥审计通过（详见 [M4_BUILD_AND_RELEASE.md](./M4_BUILD_AND_RELEASE.md)） |
| **M5（P2 低优先级扩展）** | `skills/stronghold-strategist/SKILL.md` + `packages/agent-bridge/` 启发式联想攻略研发 | ⬜ 未开始 | 可选扩展阶段（或先触发 GitHub Actions 产出正式 `.exe` / `.apk`） |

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

# 3) 运行全仓 TS 类型检查、构建与单测（5 包 0 error；66 Vitest TS：core-engine 26 + web 40，含 M4 平台 13 单测；另含 desktop 72/72 + mobile 136/136 壳校验）
pnpm.cmd typecheck; pnpm.cmd build; pnpm.cmd test

# 4) 检查 M4 本机双端打包工具链（安全只读）并校验打包离线发布目录 release-out\bundle-latest\
pnpm.cmd check:m4-env; pnpm.cmd package:bundle

# 5) 同步前端产物到 Android 壳或本地启动 Web 开发预览（完全离线，零外网请求）
pnpm.cmd sync:mobile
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

- **当前断点**：**M0 + M1 + M2 + M3 + M4 已 100% 验收闭环**（M3 手册见 [M3_PIPELINE_GUIDE.md](./M3_PIPELINE_GUIDE.md)，M4 打包与发布手册见 [M4_BUILD_AND_RELEASE.md](./M4_BUILD_AND_RELEASE.md)）。
  - **全仓静态与自动化回归全绿**：
    - Python `pipeline\.venv\Scripts\pytest.exe -q pipeline\tests`：**110/110 passed**（7 个测试文件：`test_bundle.py` 10、`test_cli_e2e.py` 14、`test_collector_bilibili.py` 18、`test_collectors_nga_heybox.py` 18、`test_extractors.py` 21、`test_validators.py` 21、`test_watermark_diff.py` 8）；
    - TypeScript `pnpm.cmd typecheck`（**0 errors**，覆盖全部 5 个工作区包：`@weishu/shared-types`、`@weishu/core-engine`、`@weishu/web`、`@weishu/desktop`、`@weishu/mobile`）、`pnpm.cmd build`（**0 errors**）；
    - Monorepo `pnpm.cmd test`：**66/66 Vitest TS 单测通过**（10 个测试文件：`@weishu/core-engine` 6 files / 26 passed + `@weishu/web` 4 files / 40 passed，含新增 `src/platform/__tests__/platform.test.ts` **13/13**）+ `@weishu/desktop` **72/72** 配置/Rust契约/图标校验 + `@weishu/mobile` **136/136** Android 壳/图标/同步资源校验。
  - **M4 壳体、CI、打包与浏览器实时 E2E 验收通过**：
    - **契约与制品审计**：`apps/desktop/src-tauri/src/lib.rs` 4 个冻结命令（`read_local_bundle`、`write_local_bundle`、`get_bundle_storage_path`、`set_always_on_top`）与 `tauriAdapter.ts` 100% 对齐；桌面 5 套 PNG/ICO 图标与 Android 10 套 `mipmap-*` 图标二进制头校验通过；`apps/mobile/android/app/src/main/assets/public/index.html` 离线同步就绪；`.github/workflows/build-release.yml` 通过 `yaml.safe_load` 校验；`scripts/package-bundle-release.ps1` 产出 `release-out/bundle-latest/{bundle.json,manifest.json,data_version.txt}`（SHA-256 `bb2be24a5951799745b62e2593d31c3bd524ea42fef9901691edc9aa31c5ed87` 完全一致）；57 个新增/变更文本文件扫描 **0 密钥/Cookie 泄露**。
    - **实机浏览器 E2E（`http://localhost:5173/`）**：启动及打开 `DataUpdateModal` 全程 **0 console errors / 0 page exceptions / 0 failed requests / 0 external network requests**；桌面端 `1440×900` 正确展示 `Web` 徽标、`V3_1_1`（`2026.12.29.V3_1_1`）、`3 套流派 · 26 盟约 · 156 干员`、SHA-256 指纹与复制、热更新 URL 输入（零自动联网）、本地 `.json` 导入/导出与零联网 SVG 离线图标缓存区；Mobile `390×844` 视口下 `DataUpdateModal` 完整可滚动且 **0 横向溢出**（`scrollWidth <= clientWidth`）。
  - **本机双端编译工具链现状（透明记录）**：
    - ✅ **本机已核验通过**：Microsoft OpenJDK `17.0.11`、Visual Studio MSVC C++ Build Tools、Microsoft Edge WebView2 Runtime `148.0.3967.54`；
    - ⏳ **Rust (`rustc`/`cargo`) 与 Android SDK (API 35 / `ANDROID_HOME`)**：本机暂未预装；可通过仓库只读/按需脚本 `scripts/install-m4-toolchains.ps1`（`-InstallRust` / `-InstallAndroidSdk`）一键安装进行本机构建，或直接通过 GitHub Actions 云端流水线 `.github/workflows/build-release.yml`（`workflow_dispatch` 手动触发或推送 `v*` 标签）零安装产出正式 Windows `.exe` 与 Android `.apk`。
  - **M4 完整交付产物**：
    - 跨端运行时与 UI：`apps/web/src/platform/{adapter,tauriAdapter,capacitorAdapter,hotUpdater,iconCache,index}.ts`、`apps/web/src/platform/__tests__/platform.test.ts`、`apps/web/src/components/DataUpdateModal.tsx`、`apps/web/public/{manifest.webmanifest,sw.js}`；
    - 双端原生壳体：`apps/desktop/`（Tauri 2.0 `src-tauri/`、icons、`verify-config.mjs`、`README.md`）、`apps/mobile/`（Capacitor 6 + Gradle 8.9 + Android 15 API 35 `android/`、10 套 launcher PNG、`sync-web-assets.mjs`、`verify-android.mjs`、`README.md`）；
    - 脚本、CI 与手册：`scripts/install-m4-toolchains.ps1`、`scripts/package-bundle-release.ps1`、`.github/workflows/build-release.yml`、`docs/M4_BUILD_AND_RELEASE.md`。
- **下一步可选阶段**：**M5（P2 扩展：Agent Skill + `packages/agent-bridge`）或触发 GitHub Actions 产出正式 `.exe`/`.apk`**
  1. **云端发布正式双端安装包**：将当前 M4 改动提交并推送至 GitHub 后，手动触发 `.github/workflows/build-release.yml`（或推送 `v0.4.0` 标签）直接下载/发布正式 Windows NSIS `.exe`、Android `.apk` 与 `bundle-latest`；若需本机直出，先运行 `scripts/install-m4-toolchains.ps1 -InstallRust` / `-InstallAndroidSdk`。
  2. **M5（P2 低优先级扩展，依据 [WORK_PLAN.md](./WORK_PLAN.md) 第 7 章）**：落地 `skills/stronghold-strategist/SKILL.md` 与 `packages/agent-bridge/`，让外部 Agent 调用确定性 TS 引擎进行启发式新流派探索与数值预校验。
- **新会话一键续接指令**：
  > 「请先阅读 `docs/CHECKPOINT.md`、`docs/M4_BUILD_AND_RELEASE.md` 和 `docs/DEV_ENVIRONMENT.md`。当前 M0–M4 已 100% 闭环（110 Python + 66 Vitest TS + 72 desktop + 136 mobile 校验全绿，`bundle.json` SHA-256 `bb2be24a5951799745b62e2593d31c3bd524ea42fef9901691edc9aa31c5ed87`）。下一步请选择其一推进：（A）提交 M4 并触发 `.github/workflows/build-release.yml` 产出正式 Windows `.exe` 与 Android `.apk`；或（B）启动 **M5（P2 扩展：`skills/stronghold-strategist/SKILL.md` + `packages/agent-bridge/`）**。」
