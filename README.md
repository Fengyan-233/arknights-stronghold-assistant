# arknights-stronghold-assistant

明日方舟「卫戍协议」（Arknights: Stronghold Protocol）双端离线助手与策略引擎，支持 Windows（Tauri 2.0）与 Android（Capacitor）。

> **说明 / Disclaimer**
> 本项目纯靠 AI（**Gemini-Neon**）编写。代码与思路欢迎参考，但**请自行掂量代码质量**，不保证最佳实践或生产级稳定性。

## 主要功能

- **离线数据包与图鉴**：基于本地构建的静态离线数据包，展示干员、羁绊、装备与机制数据（含 PRTS 图标）。
- **双轴推荐与策略引擎**：支持阵容推荐、子羁绊关系图与矩阵、图文攻略参考。
- **双端打包**：通过 GitHub Actions 自动构建离线数据包、Windows `.exe` 安装包与 Android `.apk`。

## 目录结构

- `apps/web`：前端界面（React + Vite）
- `apps/desktop`：Windows 桌面端壳（Tauri 2.0）
- `apps/mobile`：Android 移动端壳（Capacitor）
- `packages/`：共享类型与策略推荐引擎
- `pipeline/`：Python 数据同步、图标处理与离线数据包构建管线

## 发行版本

前往 [Releases](https://github.com/Fengyan-233/arknights-stronghold-assistant/releases) 下载对应平台的安装包与离线数据包。
