# 《卫戍协议》本地开发环境与多通道模型协作手册（DEV_ENVIRONMENT）

> **最后核验时间**：2026-12-29 11:18（全部链路实测通过）
> **工作区路径**：`F:\weishuxieyi`
> **安全红线**：本文件**严禁写入任何 API Key、Authtoken、Cookie 或完整 `/mcp/<key>` URL**。

---

## 一、基础开发工具链（Windows PowerShell 5.1）

| 工具 / 运行时 | 实测版本 / 路径 | 说明与避坑备忘 |
| :--- | :--- | :--- |
| **OS / Shell** | Windows / PowerShell 5.1 | 不支持 `&&`/`||`，统一使用 `;`；JS/CLI 工具一律用 **`pnpm.cmd` / `npm.cmd` / `gemini.cmd`** 避开 `.ps1` 执行策略拦截 |
| **Git** | `2.53.0` | 本地 `main` 分支已初始化并追踪私有远端；局部作者配置在 `.git/config` |
| **Node.js** | `v24.14.1` | 全局已装 `pnpm` 与 `@google/gemini-cli` |
| **Python** | `3.11.8` | 独立虚拟环境位于 `pipeline\.venv\`，调用 `pipeline\.venv\Scripts\python.exe` / `pytest.exe` |
| **待 M4 阶段补装** | `cargo` / `rustc`、Android SDK / Gradle | 当前未安装，M2/M3 不依赖；进入 M4 打包 Tauri 2.0 `.exe` / Capacitor `.apk` 时再装 |

### 一键回归验证命令（M0+M1 基线全绿）

```powershell
pipeline\.venv\Scripts\pytest.exe -q pipeline\tests   # 10 passed
pnpm.cmd typecheck                                     # 0 error
pnpm.cmd build                                         # 0 error
pnpm.cmd test                                          # 6 files / 26 passed
```

---

## 二、Git 私有仓库与安全隔离策略

- **私有远端**：`origin` → `https://github.com/Fengyan-233/weishuxieyi.git`（`isPrivate: true`，`main` 分支已同步）
- **GitHub 工具**：
  - Antigravity 已安装并连接官方 **GitHub 插件**（账号 `Fengyan-233`），可用于 PR / Issue / 仓库元数据操作；
  - **避坑**：在 Windows + `http.sslbackend=schannel` 环境下，推送代码请直接执行原生 `git push`（不要与插件 `gh.cmd` 混在同一条命令，避免插件沙盒代理触发 `SEC_E_UNTRUSTED_ROOT`）。
- **`.gitignore` 强制隔离目录/文件**（严禁提交进 Git）：
  - `.tools/`（本地便携工具与 GemLatch 二进制/脚本）、`.runtime/`（`secret.key`、`current-mcp-url.txt`、日志）
  - `.mcp-trash/`（GemLatch 快照回收站）、`*.key`、`secret.key`、`.env*`、`*cookies*`
  - `data/raw_cache/`、`node_modules/`、`pipeline/.venv/`、`*.egg-info/`、`dist/`

---

## 三、已实测跑通的三条独立模型额度通道

> **已淘汰/不可用通道记录（勿重复折腾）**：
> - `jules.google`：已于 2026-11-11 进入只读并将于 2026-12-31 永久关停（整合进 Antigravity）。
> - `gemini.cmd` 个人 OAuth（`Gemini Code Assist for individuals`）：已被 Google 停用并整合进 Antigravity。
> - GemLatch 多 Worker CDP 自动委派模式：存在账号风控与并发写冲突风险，**本项目明确禁用**。

### 通道 1：Antigravity（主力核心大脑）
- **定位**：项目总控、M2 核心难点（`apps/web` 初始化、**AntV G6 v5 纯 Canvas 关系网/思维导图**、状态机联动）、跨包集成联调、浏览器视觉验收、Git 提交与 `CHECKPOINT.md` 维护。
- **提效建议**：每个里程碑/子模块尽量单独开新会话，长会话适时使用 `/compact` 压缩上下文。

### 通道 2：Gemini Web + GemLatch 模式 1（单会话 `/devmode`，零 CDP）
- **实测状态**：✅ 全链路已验证（本地 `/health`、`ngrok` 公网 HTTPS `initialize 2025-11-25`、`tools/list` 9 工具、`workspace_snapshot`、`gemlatch doctor --skip-cdp`、Gemini Web 实测读取正常）。
- **本地组件位置**（均在 `.tools/` 内，已 gitignore）：
  - 网关：`gemlatch 0.8.2`（`.tools\gemlatch\gemlatch-v0.8.2-windows-x86_64\gemlatch.exe`）
  - 隧道：`ngrok 3.39.17`（同目录 `ngrok.exe`），已绑定免费固定域名 **`flagship-zap-think.ngrok-free.dev`**（已缓存至 `.runtime\ngrok-domain.txt`）
  - 定制白名单：`.tools\gemlatch\gemlatch-v0.8.2-windows-x86_64\allowlist.toml`
    - 安全模式锁定：`delegate = false`、`allow_shell_exec = false`、`allow_unrestricted_fs = false`、`redaction.enabled = true`
    - 写保护禁区：`forbidden_paths` 禁止写入 `.git/**`、`.tools/**`、`.runtime/**`、`.mcp-trash/**`、`data/raw_cache/**`、`pipeline/.venv/**`、`node_modules/**`
    - 已配 Windows `scoped_exec` 预设：`tsc_types_check`、`tsc_core_check`、`vitest_core`、`pytest_pipeline`、`git_readonly`（后续新建 `apps/web` 后可按需追加 `tsc_web_check`）
- **日常启停与自检命令**（在 `F:\weishuxieyi` PowerShell 执行）：
  ```powershell
  # 启动（自动清代理环境变量避开 ERR_NGROK_9009，并将私密 URL 复制到剪贴板）
  powershell -ExecutionPolicy Bypass -File .\.tools\gemlatch\start-weishu-safe.ps1

  # 健康自检（跳过 CDP 检查）
  powershell -ExecutionPolicy Bypass -File .\.tools\gemlatch\status-weishu.ps1

  # 不用时务必关闭公网隧道
  powershell -ExecutionPolicy Bypass -File .\.tools\gemlatch\stop-weishu.ps1
  ```
- **Gemini Web 使用要点**：
  - 入口：`https://gemini.google.com/devmode`（账号语言 **English (United States)**，协议 `Streamable HTTP`，认证 `None`）；
  - 新开对话首句 `@<App名>` 激活，每次写文件均由人工点选官方 **Allow / Deny** 卡片；
  - **推荐分工**：M2 独立 UI 面板组件（叠层计算器表单、DPS 乘区拆解、定向检索面板、Ban 芯片栏）、M3 独立采集/校验模块、代码 Review。

### 通道 3：官方 Gemini CLI（`gemini.cmd 0.74.1` + AI Studio Free Tier `GEMINI_API_KEY`）
- **实测状态**：✅ 已实测通过（`gemini.cmd --skip-trust -m gemini-3.5-flash-lite -p "..."` 返回 `GEMINI_CLI_OK`，直连 `generativelanguage.googleapis.com` 返回 `HTTP 200`）。
- **认证与模型避坑**：
  - 认证方式已在 `%USERPROFILE%\.gemini\settings.json` 设为 `"selectedType": "gemini-api-key"`；
  - 通过用户级环境变量 `GEMINI_API_KEY` 提供（切勿写入项目文件）；
  - 旧模型 `gemini-2.5-flash` 已下线（404），推荐使用 **`-m gemini-3.5-flash-lite`** 或 **`-m gemini-3.8-flash`**；
- **推荐分工**：终端轻量任务（样式微调、批量补 Vitest/Pytest 单测、脚手架小改）及 **M3 离线攻略提炼管道的免费调试联调**。

---

## 四、M2 阶段推荐协作纪律（防文件冲突）

1. **先提交再分流**：每次把独立组件交给 Gemini Web（GemLatch）或 `gemini.cmd` 编写前，先确保 `git status` 干净（或切独立功能分支），便于随时审阅 `git diff` 与回滚。
2. **明确写文件边界**：
   - Antigravity 独占：`apps/web/` 工程骨架、`src/store/` 状态层、`src/graph/` AntV G6 v5 纯 Canvas 画布、主布局与集成联调；
   - Gemini Web / `gemini.cmd` 分流：`src/components/` 或 `src/panels/` 下接口契约已定稿的独立纯展示/表单子组件与对应单测文件。
3. **统一验收口径**：外部通道写完代码后，回到 Antigravity 统一执行 `pnpm.cmd typecheck`、`pnpm.cmd build`、`pnpm.cmd test` 与浏览器可视化检查，验收通过后再 `git commit` & `git push`。
