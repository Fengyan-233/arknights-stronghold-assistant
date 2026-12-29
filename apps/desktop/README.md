# `@weishu/desktop` — 卫戍协议助手（Tauri 2.0 Windows 桌面壳）

基于 **Tauri 2.0** 的 Windows 离线桌面端（`.exe` / NSIS 安装包），复用系统 WebView2 运行 `@weishu/web` 前端工作台，release 包体优化至 **~5–10 MB**。

## 目录结构

```text
apps/desktop/
├── package.json                       # @weishu/desktop 脚本与 @tauri-apps/cli
├── scripts/
│   └── verify-config.mjs              # 无 Rust 环境也可执行的配置/Rust契约/图标二进制校验脚本
└── src-tauri/
    ├── Cargo.toml                     # Tauri 2.0 依赖 + 体积优化 [profile.release]
    ├── build.rs                       # tauri_build 入口
    ├── tauri.conf.json                # 窗口、构建桥接与 NSIS 安装器配置
    ├── capabilities/default.json      # 最小权限集 (fs / dialog / clipboard / always-on-top)
    ├── icons/                         # 32x32 / 128x128 / 128x128@2x / icon.png / icon.ico
    └── src/
        ├── main.rs                    # Windows GUI 入口 (release 隐藏控制台窗口)
        └── lib.rs                     # 冻结 Rust IPC 命令实现 + 原子读写单元测试
```

## 本地构建前置条件（Windows）

1. **Node.js 20+ & pnpm**（前端 `@weishu/web` 由 Tauri `beforeDevCommand` / `beforeBuildCommand` 自动驱动）。
2. **Rust Toolchain**（`rustup`，MSRV `1.77.2`+，默认 `x86_64-pc-windows-msvc`）。
3. **Visual Studio Build Tools**（勾选 *Desktop development with C++* / Windows SDK）。
4. **Microsoft Edge WebView2 Runtime**（Windows 10/11 通常已预装）。

> 若本机暂未安装 Rust/Cargo，工作区根级的 `pnpm.cmd typecheck` / `test` / `build` 会自动执行 `node ./scripts/verify-config.mjs` 进行配置、权限、Rust 契约与图标二进制头校验，不阻塞前端开发。

## 常用命令

```powershell
# 1. 校验 Tauri 配置、最小权限、Rust 命令契约与 PNG/ICO 二进制头（无需 Rust）
pnpm.cmd --filter @weishu/desktop test

# 2. 启动 Tauri 2.0 桌面开发模式（自动拉起 Vite 5173）
pnpm.cmd --filter @weishu/desktop dev:desktop

# 3. 打包 Windows NSIS 正式安装包（Release 体积优化）
pnpm.cmd --filter @weishu/desktop build:exe

# 4. 打包 Windows NSIS 调试安装包
pnpm.cmd --filter @weishu/desktop build:exe:debug

# 5. 运行 Rust 侧原子落盘与删除单元测试（需安装 Cargo）
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml
```

## 冻结的 Rust IPC 命令契约

与 `apps/web/src/platform/tauriAdapter.ts` 严格对齐：

| Tauri Command | 参数（JS → Rust） | 返回值 | 语义说明 |
| :--- | :--- | :--- | :--- |
| `read_local_bundle` | 无 | `Promise<string \| null>` | 读取 `%APPDATA%\com.weishu.stronghold\stronghold_bundle.json`，文件不存在返回 `null` |
| `write_local_bundle` | `{ json: string }` | `Promise<void>` | 经 `.tmp` 落盘并 `sync_all` + 原子重命名写入；若 `json.trim().is_empty()` 则安全删除本地文件 |
| `get_bundle_storage_path` | 无 | `Promise<string>` | 返回当前平台解析出的 `stronghold_bundle.json` 绝对路径 |
| `set_always_on_top` | `{ alwaysOnTop: boolean }` | `Promise<void>` | 切换主窗口置顶状态（适配窗口化游戏旁观/双屏） |

## 安全与最小权限策略

`src-tauri/capabilities/default.json` 仅向 `main` 窗口开放以下最小权限：

- `core:default`
- `core:window:allow-set-always-on-top`
- `fs:allow-app-read-recursive`
- `fs:allow-app-write-recursive`
- `dialog:allow-open`
- `clipboard-manager:allow-write-text`
