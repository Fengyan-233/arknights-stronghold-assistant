# `@weishu/mobile` — 《卫戍协议助手》Capacitor Android (`.apk`) 壳工程

本目录为《卫戍协议》双端离线策略辅助系统的 **Android 原生壳工程**（基于 Capacitor 6 + 标准 Gradle + Android 15 / API 35）。它封装 `@weishu/web` 产出的纯前端静态构建产物，在断网 / 飞行模式下零延迟运行 AntV G6 v5 纯 Canvas 关系网络与确定性计算引擎。

## 核心架构与安全特性

- **Android 15（API 35）& 16KB 页对齐安全**：`compileSdkVersion = 35`、`targetSdkVersion = 35`、`minSdkVersion = 24`、`JavaVersion.VERSION_17`，纯 WebView + Capacitor 插件架构且设置 `jniLibs.useLegacyPackaging = false`，规避 Rust NDK 交叉编译与 `.so` 16KB 页对齐问题。
- **最小权限红线**：`AndroidManifest.xml` 仅申请 `android.permission.INTERNET`（仅供用户主动触发的数据包热更新或可选自填 DeepSeek API Key），强制 `usesCleartextTraffic="false"`、`allowMixedContent: false`、`webContentsDebuggingEnabled: false`。
- **离线本地 `.json` 导入**：内置 `androidx.core.content.FileProvider`（`@xml/file_paths`）与 `@capacitor/filesystem`（`Directory.Data`），支持直接导入微信 / QQ 传来的离线数据包，无需敏感存储权限。
- **沉浸式深色状态栏与安全区**：`MainActivity.java` 继承 `com.getcapacitor.BridgeActivity`，统一配置 `#0b0f17` 深色战术状态栏/导航栏与 `WindowCompat` Edge-to-Edge 安全区适配。

## 常用脚本命令

```powershell
# 1. 构建共享前端产物
pnpm.cmd --filter @weishu/web build

# 2. 离线同步前端资源至 android/app/src/main/assets/public（无需 Android Studio）
pnpm.cmd --filter @weishu/mobile sync:web

# 3. 校验 Android 壳配置、Manifest、Java 17 兼容性、PNG 图标与已同步资源
pnpm.cmd --filter @weishu/mobile test
```

## 构建正式 `.apk` 安装包

### 方式 A：本机构建（需 JDK 17 + Android SDK Platform 35）

1. 确保 `JAVA_HOME` 指向 JDK 17（仓库验证环境为 Microsoft OpenJDK 17.0.11）且已配置 `ANDROID_HOME`（可运行仓库根目录 `scripts/install-m4-toolchains.ps1` 检查）。
2. 执行完整构建与同步：

```powershell
pnpm.cmd --filter @weishu/web build
pnpm.cmd --filter @weishu/mobile sync:web
pnpm.cmd --filter @weishu/mobile sync:cap
cd apps\mobile\android
.\gradlew.bat assembleDebug
```

- Debug APK 输出路径：`apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk`
- Release APK 签名构建：配置环境变量 `WEISHU_KEYSTORE_PATH`、`WEISHU_KEYSTORE_PASSWORD`、`WEISHU_KEY_ALIAS`、`WEISHU_KEY_PASSWORD` 后执行 `.\gradlew.bat assembleRelease`。

### 方式 B：GitHub Actions 云端一键构建

推送 `v*` 标签或在 GitHub Actions 手动触发 `.github/workflows/build-release.yml`，其中的 `build-android-apk` 任务会自动装配 JDK 17 + Android SDK，执行 `sync:web`、`cap sync android` 与 `./gradlew assembleDebug` 并上传 `.apk` 构建产物。
