# 《卫戍协议》M4 双端构建、热更新与发布操作手册（M4_BUILD_AND_RELEASE）

> **适用范围**：`apps/web`（跨端运行时与热更 UI）、`apps/desktop`（Tauri 2.0 Windows `.exe`）、`apps/mobile`（Capacitor 6 Android `.apk`）、`scripts/`（PowerShell 5.1 打包/工具链脚本）与 `.github/workflows/build-release.yml`（GitHub Actions 云端发布流水线）。
> **离线与安全红线**：本系统默认 **100% 离线运行、零后台联网、零外部 CDN**；所有联网行为（一键热更新 / 可选缓存图标 / 自填 DeepSeek API Key）仅在用户主动点击后触发。

---

## 一、`PlatformAdapter` 跨端运行时检测架构

`apps/web/src/platform/` 采用**零原生包静态依赖**设计（不直接 `import @tauri-apps/*` 或 `@capacitor/*`，避免 Web / Vitest 打包报错），在 `App.tsx` 启动时先于 `hydratePersistedBundle()` 执行 `detectAndInitPlatformAdapter()` 自动绑定运行时适配器：

| 运行环境 | 判定条件 | 绑定适配器 | 本地数据包持久化位置 | 特有原生能力 |
| :--- | :--- | :--- | :--- | :--- |
| **Windows 桌面端 (Tauri 2.0)** | `window.__TAURI_INTERNALS__.invoke` 存在 | `TauriPlatformAdapter` (`tauriAdapter.ts`) | `%APPDATA%\com.weishu.stronghold\stronghold_bundle.json`（原子 `.tmp` + `sync_all` + 重命名） | `setAlwaysOnTop` 窗口置顶、原生文件选择、绝对路径查询 |
| **Android 移动端 (Capacitor 6)** | `window.Capacitor.isNativePlatform()` 或原生插件桥存在 | `CapacitorPlatformAdapter` (`capacitorAdapter.ts`) | `Directory.Data/stronghold_bundle.json`（UTF-8） | 原生 `Filesystem` / `Clipboard`、`FileProvider` 离线导入 |
| **Web / PWA（默认兜底）** | 非上述两类宿主 | `WebPlatformAdapter` (`adapter.ts`) | `localStorage` | 生产模式 `public/sw.js` 同源离线缓存 + `manifest.webmanifest` |

### 冻结的 Tauri 2.0 Rust IPC 命令契约（`apps/desktop/src-tauri/src/lib.rs` ↔ `tauriAdapter.ts`）

| Rust Command | 参数（JS → Rust） | 返回值 | 说明 |
| :--- | :--- | :--- | :--- |
| `read_local_bundle` | 无 | `Promise<string \| null>` | 读取本地热更数据包，不存在返回 `null` |
| `write_local_bundle` | `{ json: string }` | `Promise<void>` | `.tmp` 落盘 + `sync_all` + 原子重命名；传空串时安全删除恢复兜底包 |
| `get_bundle_storage_path` | 无 | `Promise<string>` | 返回当前用户数据目录下的 `stronghold_bundle.json` 绝对路径 |
| `set_always_on_top` | `{ alwaysOnTop: boolean }` | `Promise<void>` | 切换主窗口置顶状态（顶部 `BanTopBar` 的 `置顶` 按钮） |

---

## 二、一键数据包热更新（静态 `manifest.json` + SHA-256）

### 1. 维护者：生成并校验可发布数据包目录

在仓库根目录 `F:\weishuxieyi` 执行（PowerShell 5.1 请统一使用 `;` 与 `pnpm.cmd`）：

```powershell
# 1) 可选：重新同步官方解包并重建 data/dist/{bundle.json,manifest.json}
pipeline\.venv\Scripts\python.exe -m weishu_pipeline build

# 2) 一键校验 SHA-256 并打包标准发布目录 release-out\bundle-latest\
pnpm.cmd package:bundle
# 或指定托管后的静态下载地址注入 manifest.json 的 bundleUrl 字段：
# powershell -ExecutionPolicy Bypass -File scripts\package-bundle-release.ps1 -BundleUrl "https://<host>/bundle.json"
```

产物位于 `release-out/bundle-latest/`（已加入 `.gitignore`）：
- `bundle.json`：完整游戏解包 + 校验流派卡静态数据包；
- `manifest.json`：含 `schemaVersion`、`bundleVersion`、`patchVersion`、`gameDataVersion`、`seasonId`、`sha256`、`changelog`；
- `data_version.txt`：供脚本或 Release 说明直接引用的版本与 SHA-256 摘要。

将以上 3 个文件上传至 **GitHub Release** 或任意支持 HTTPS 的静态文件托管即可对外提供热更。

### 2. 终端用户：应用内一键检查与原子热生效

1. 点击顶部 `BanTopBar` 的版本徽标（如 `V3_1_1`）或 **`数据包`** 按钮（亦可在概览面板点击 `热更新 / 数据管理`）打开 `DataUpdateModal`（打开弹窗本身 **0 网络请求**）。
2. 在「一键在线热更新」填入静态 `manifest.json` HTTPS 地址（自动记忆至 `weishu_manifest_url_v1`），点击 **`检查更新`**：
   - `checkRemoteUpdate()` 校验远端 JSON 结构与 `schemaVersion` 主版本（当前 `SUPPORTED_SCHEMA_MAJOR = 1`），对比 `bundleVersion` / `sha256` 并展示差异与更新日志。
3. 点击 **`验证 SHA-256 并热生效`**：
   - `downloadAndApplyBundle()` 拉取 `bundle.json` → 经 **Web Crypto API + 纯 TS `computeSha256HexPure` 双通路** 核验 SHA-256 → 校验完整结构 → 原子写入本地持久化 → 调用 `applyHotUpdatedBundle()` **零重启热刷新**图谱与全部计算器引擎。
   - 若哈希篡改、Schema 主版本不兼容或 JSON 损坏，**在写入存储前直接拦截报错**，不破坏当前可用数据。

---

## 三、纯断网离线导入 / 导出（微信 / QQ 传包闭环）

面向完全断网、校园网/公司内网或飞行模式场景：

- **导出分享**：在 `DataUpdateModal` 点击 **`导出当前数据包 (.json)`**（调用 `exportBundleToDownload`），可将当前生效包保存为 `stronghold-bundle-<bundleVersion>.json` 通过微信 / QQ 直接发给队友；也可直接转发 `release-out/bundle-latest/bundle.json`。
- **离线导入**：接收方在 `DataUpdateModal`（或概览面板快捷入口）点击 **`导入本地数据包 (.json)`** → `PlatformAdapter.pickLocalFile` 读取文件 → `validateStrongholdBundle` 校验通过后 `saveImportedBundle` 持久化并即时生效（Android 通过 `FileProvider` 读取，无需额外敏感存储权限）。
- **一键回滚**：点击 **`恢复内嵌兜底包`** 调用 `resetToEmbeddedBundle()` 清除本地覆盖，立即切回安装包内置基线版本。

---

## 四、离线图标缓存与生产模式 PWA

- **零自动联网图标策略（`apps/web/src/platform/iconCache.ts`）**：
  - `IconCacheManager` 使用浏览器/WebView 同源 Cache Storage（`weishu-icon-cache-v1`）。
  - `getIcon()` **严禁发起网络请求**：仅读本地缓存，未命中时即时返回 `createOfflineAvatarSvgDataUrl()` 生成的罗德岛战术 SVG 徽标 Data URL，确保飞行模式 0 破图、0 控制台报错。
  - 仅在用户显式触发 `syncIcons()` 时按需拉取，并可在 `DataUpdateModal` 中查看缓存统计或一键 **`清空本地图标缓存`**。
- **Web 生产模式离线 PWA（`apps/web/public/sw.js` & `manifest.webmanifest`）**：
  - `App.tsx` 仅在 `import.meta.env.PROD` 且运行于 Web 环境时注册 `./sw.js`（开发模式 Vite HMR 与 Tauri/Capacitor 原生壳均自动跳过，避免缓存干扰）。

---

## 五、本地双端打包构建（Windows `.exe` & Android `.apk`）

### 1. 本机工具链一键自检与按需安装

仓库根目录提供安全只读自检脚本 `scripts/install-m4-toolchains.ps1`（默认 `-CheckOnly`，**不修改系统**）：

```powershell
# 1) 只读检查本机 Windows/Android 打包环境（不安装任何软件）
pnpm.cmd check:m4-env

# 2) 按需显式安装缺失项（通过 winget）：
powershell -ExecutionPolicy Bypass -File scripts\install-m4-toolchains.ps1 -InstallRust
powershell -ExecutionPolicy Bypass -File scripts\install-m4-toolchains.ps1 -InstallAndroidSdk
```

> **当前本机环境核验基线**：
> - ✅ **已就绪**：Microsoft OpenJDK `17.0.11`、Visual Studio MSVC C++ Build Tools、Microsoft Edge WebView2 Runtime `148.0.3967.54`；
> - ⏳ **按需补装或走云端 CI**：`rustc`/`cargo` 与 Android SDK (API 35 / `ANDROID_HOME`) 当前未在本机预装，可按上方 `-InstallRust` / `-InstallAndroidSdk` 一键安装，或直接用第六节 **GitHub Actions 云端一键构建**（零本机安装）。

### 2. 本地构建 Windows `.exe`（Tauri 2.0 NSIS）

前置条件：Rust (`rustc`/`cargo`) + VS MSVC Build Tools + WebView2 Runtime。

```powershell
# 配置/权限/Rust契约/图标二进制头校验（无 Rust 亦可运行）
pnpm.cmd --filter @weishu/desktop test

# 启动桌面壳开发模式（自动拉起 Vite 5173）
pnpm.cmd --filter @weishu/desktop dev:desktop

# 构建 Release NSIS 安装包（约 5–10 MB，自动先构建 @weishu/web）
pnpm.cmd build:desktop
# 产物位置：apps\desktop\src-tauri\target\release\bundle\nsis\*.exe
```

### 3. 本地构建 Android `.apk`（Capacitor 6 + Android 15 / API 35）

前置条件：JDK 17（`JAVA_HOME`）+ Android SDK Platform 35 & Build-Tools 35.0.0（`ANDROID_HOME`）。

```powershell
# 1) 构建共享前端并同步至 Android assets/public（无需 Android Studio 即可验证）
pnpm.cmd build:web; pnpm.cmd sync:mobile

# 2) 校验 Android 壳配置、Manifest、Java 17、10 张图标与同步产物
pnpm.cmd --filter @weishu/mobile test

# 3) 同步 Capacitor 插件并调用 Gradle 构建 Debug APK
pnpm.cmd --filter @weishu/mobile sync:cap
cd apps\mobile\android; .\gradlew.bat assembleDebug
# 产物位置：apps\mobile\android\app\build\outputs\apk\debug\app-debug.apk
```

- **本地签名 Release APK**：在当前 Shell 设置环境变量 `WEISHU_KEYSTORE_PATH`、`WEISHU_KEYSTORE_PASSWORD`、`WEISHU_KEY_ALIAS`、`WEISHU_KEY_PASSWORD`（严禁提交 `.keystore`/`.jks` 进 Git），再执行 `.\gradlew.bat assembleRelease`。

---

## 六、GitHub Actions 云端一键构建与发版（零本机安装）

流水线文件：[`.github/workflows/build-release.yml`](../.github/workflows/build-release.yml)

### 触发方式
1. **手动触发（推荐日常验证）**：在 GitHub 仓库打开 **Actions → Build and Release (M4 Dual-Platform) → Run workflow**（可选填 `release_tag` 备注），即可产出全套 Workflow Artifacts 下载体验。
2. **正式发版（打 Tag）**：本地推送 `v*` 标签（例如 `git tag v0.4.0; git push origin v0.4.0`），流水线会自动创建/更新对应 GitHub Release 并附带全部安装包与数据包文件。

### 4 大并行流水线任务（Jobs）

| Job | Runner | 执行内容 | 产出 Artifact / Release 附件 |
| :--- | :--- | :--- | :--- |
| `ci-verify` | `ubuntu-latest` | Python 3.11 `pytest -q pipeline/tests` + Node 24 `pnpm install --frozen-lockfile` + `typecheck` + `build` + `test` | 门禁校验（失败则阻断打包） |
| `publish-bundle` | `ubuntu-latest` | `python -m weishu_pipeline build` + 校验 `manifest.json` SHA-256 + 生成 `data_version.txt` | `stronghold-bundle-latest`（`bundle.json`, `manifest.json`, `data_version.txt`） |
| `build-windows-exe` | `windows-latest` | Rust stable + `cargo test` + `pnpm --filter @weishu/web build` + `pnpm --filter @weishu/desktop build:exe` | `stronghold-windows-exe`（NSIS `*.exe`） |
| `build-android-apk` | `ubuntu-latest` | Temurin JDK 17 + Android SDK 35 + Gradle 8.9 + `sync:web` + `npx cap sync android` + `assembleRelease`（若配置密钥）或 `assembleDebug` | `stronghold-android-apk`（`*.apk`） |

### 可选 Android Release 签名 Secrets（Repository Secrets）

未配置以下 Secrets 时，`build-android-apk` 自动降级产出可直接安装的 **Debug APK**；配置全部 4 项后自动切换签名 **Release APK**：
- `ANDROID_KEYSTORE_BASE64`（`.keystore` 文件的 Base64 编码）
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`
