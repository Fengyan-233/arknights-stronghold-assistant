# 《卫戍协议》本地开发环境与多通道模型协作手册（DEV_ENVIRONMENT）

> **最后核验时间**：2026-12-30（v0.5.1 W1–W6 全链路实测通过：128 Python + 87 Vitest TS + 72 desktop + 136 mobile 全绿，170 张 PRTS WebP 图标离线就绪，新增根目录 `启动测试版.bat` 一键测试入口）
> **工作区路径**：`F:\weishuxieyi`
> **安全红线**：本文件**严禁写入任何 API Key、Authtoken、Cookie 或完整 `/mcp/<key>` URL**。

---

## 零、一键启动测试版入口（长期规范）

> **长期交付规范**：以后所有测试版都必须保持根目录 **`启动测试版.bat`** 一键直达可用，交付前自动验通，**不再要求用户在 PowerShell 中手动敲命令**。

- **日常体验测试版（零命令行）**：
  1. 在文件资源管理器中进入 `F:\weishuxieyi\`，直接**双击 `启动测试版.bat`**（也可以右键「发送到 → 桌面快捷方式」放到桌面）。
  2. 脚本自动检查 `5173` 端口：
     - 若服务已在运行，直接弹出默认浏览器打开 `http://localhost:5173` 并自动退出；
     - 若未运行，自动拉起前端本地测试服务（绑定 `0.0.0.0:5173`），就绪后自动在 PC 默认浏览器打开 `http://localhost:5173`，同时在终端横幅打印**手机同 Wi-Fi 测试地址**（`http://<局域网IP>:5173`），方便手机扫码/直连验真机滑动与双指缩放。
  3. 测试完毕后，直接**关闭该黑色命令行窗口**即可干净停止 Vite 测试服务，不留后台残留进程。
- **底层实现**：根目录 `启动测试版.bat`（纯 ASCII 批处理包装，规避中文路径/编码问题）→ 调用 `scripts/launch-test-web.ps1`（UTF-8 with BOM，Windows PowerShell 5.1 零乱码，支持 `-NoBrowser` 静默自动化冒烟参数）。

---

## 一、基础开发工具链（Windows PowerShell 5.1）

| 工具 / 运行时 | 实测版本 / 路径 | 说明与避坑备忘 |
| :--- | :--- | :--- |
| **OS / Shell** | Windows / PowerShell 5.1 | 不支持 `&&`/`||`，统一使用 `;`；JS/CLI 工具一律用 **`pnpm.cmd` / `npm.cmd` / `gemini.cmd`** 避开 `.ps1` 执行策略拦截 |
| **Git** | `2.53.0` | 本地 `main` 分支已初始化并追踪私有远端；局部作者配置在 `.git/config` |
| **Node.js** | `v24.14.1` | 全局已装 `pnpm` 与 `@google/gemini-cli` |
| **Python** | `3.11.8` | 独立虚拟环境位于 `pipeline\.venv\`，调用 `pipeline\.venv\Scripts\python.exe` / `pytest.exe` |
| **M4 双端打包工具链** | **已核验**：Microsoft OpenJDK `17.0.11`、VS MSVC Build Tools、WebView2 `148.0.3967.54`<br>**按需安装**：`rustc`/`cargo`、Android SDK (API 35) | 运行 `pnpm.cmd check:m4-env`（调用 `scripts/install-m4-toolchains.ps1 -CheckOnly`）只读巡检；需本机编译时显式传 `-InstallRust` / `-InstallAndroidSdk`，或直接触发 GitHub Actions `.github/workflows/build-release.yml` 零安装云端产出 `.exe` 与 `.apk`（详见 [M4_BUILD_AND_RELEASE.md](./M4_BUILD_AND_RELEASE.md)） |

### 一键回归验证命令（v0.5.1 W1–W6 基线全绿）

```powershell
pipeline\.venv\Scripts\pytest.exe -q pipeline\tests   # 128 passed
pnpm.cmd typecheck                                     # 0 error (6 workspace packages)
pnpm.cmd build                                         # 0 error (shared-types/core-engine/agent-bridge/web/desktop/mobile)
pnpm.cmd test                                          # 87 Vitest TS passed (core-engine 32 + web 43 + agent-bridge 12) + desktop 72/72 + mobile 136/136
pnpm.cmd check:m4-env                                  # Read-only M4 toolchain inspection
pnpm.cmd package:bundle                                # Verify SHA-256 & stage release-out/bundle-latest/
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
    - 已配 Windows `scoped_exec` 预设：`tsc_types_check`、`tsc_core_check`、`tsc_web_check`、`vitest_core`、`vitest_web`、`pytest_pipeline`、`git_readonly`（本地 `allowlist.toml` 已实装 `tsc_web_check` 与 `vitest_web`）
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

## 四、多通道协作纪律与低打扰派单准则（全阶段通用）

> **核心偏好**：在**严禁 CDP 自动化**（保护个人 Google 主账号安全）的前提下，把网页端人工介入压到最低，避免维护者反复守在 Gemini Web 界面前点确认或来回传话。

1. **网页端坚持「低频、大颗粒度、打包版自包含 Prompt」**：
   - 不把零散小改动拆成多次网页端交互；拆外部任务时，Antigravity 默认将同一阶段内无冲突的独立文件/模块合并为 **1 份可直接整段粘贴的打包版 Prompt**（写全文件边界、冻结区、真实导出符号与验收标准），让每个里程碑的网页端介入收敛到 1～2 次，用完即关隧道。
   - 派往 Gemini Web 的 Prompt 末尾必须固定附带**免中途打扰指令**：
     > 「需求与契约已给全，不要中途停下询问或分步确认；请直接按文件边界一次性完成全部目标文件编写，并调用 `scoped_exec`（如 `tsc_web_check` / `vitest_web` / `pytest_pipeline`）自检并修完所有报错后再统一汇报。」
2. **让网页端本地自检闭环，减少人工传话**：
   - 每次新增工程模块或测试目标时，先在本地 `.tools\gemlatch\...\allowlist.toml` 补齐对应的只读/测试 `scoped_exec` 预设并重启 GemLatch，使网页端可直接自检并修复报错，无需人工在 PowerShell 与网页间来回复制日志。
3. **按交互频率合理分流三通道**：
   - **Antigravity（主控）**：核心架构与难点模块（如 G6 v5 纯 Canvas 画布、状态层、跨包联调）、浏览器可视化验收、Git 提交与 `CHECKPOINT.md` 维护；
   - **Gemini Web + GemLatch 模式 1（低频重活）**：仅承接长上下文、一次性大块独立代码产出（如整组独立 UI 面板、整模块 Review）；
   - **官方 `gemini.cmd`（高频全自动）**：终端无弹窗全自动执行，承接高频、琐碎、需反复调试的改动（单测补齐、局部修补、M3 离线脚本与提炼调试），免去守在网页端点 Allow。
4. **先提交、严边界、回主控统一验收（防文件冲突）**：
   - 每次外派任务前先确保 `git status` 干净（或切独立分支），便于随时审阅 `git diff` 与回滚；
   - 明确冻结区与外部独占写边界（外部通道严禁触碰冻结契约与核心主控文件）；
   - 外部通道完成后，回到 Antigravity 统一执行全仓 `pnpm.cmd typecheck`、`pnpm.cmd build`、`pnpm.cmd test`、`pytest` 与浏览器可视化验收，通过后再提交。
