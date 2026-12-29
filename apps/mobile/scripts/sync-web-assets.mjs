#!/usr/bin/env node
/**
 * Offline-safe web asset sync for @weishu/mobile (Capacitor Android shell).
 * Copies apps/web/dist into apps/mobile/android/app/src/main/assets/public and
 * generates capacitor.config.json & capacitor.plugins.json without requiring Android Studio.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const mobileRoot = path.resolve(__dirname, '..');
const webDistDir = path.resolve(mobileRoot, '..', 'web', 'dist');
const androidAssetsDir = path.join(mobileRoot, 'android', 'app', 'src', 'main', 'assets');
const publicAssetsDir = path.join(androidAssetsDir, 'public');

const CAPACITOR_RUNTIME_CONFIG = {
  appId: 'com.weishu.stronghold',
  appName: '卫戍协议助手',
  webDir: '../web/dist',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    backgroundColor: '#0b0f17',
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
};

const CAPACITOR_PLUGINS = [
  {
    pkg: '@capacitor/app',
    classpath: 'com.capacitorjs.plugins.app.AppPlugin',
  },
  {
    pkg: '@capacitor/clipboard',
    classpath: 'com.capacitorjs.plugins.clipboard.ClipboardPlugin',
  },
  {
    pkg: '@capacitor/filesystem',
    classpath: 'com.capacitorjs.plugins.filesystem.FilesystemPlugin',
  },
];

function cleanDirPreservingGitkeep(dir) {
  fs.mkdirSync(dir, { recursive: true });
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.gitkeep') continue;
    fs.rmSync(path.join(dir, entry.name), { recursive: true, force: true });
  }
}

function copyRecursive(srcDir, destDir) {
  let files = 0;
  let bytes = 0;
  fs.mkdirSync(destDir, { recursive: true });

  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      const sub = copyRecursive(srcPath, destPath);
      files += sub.files;
      bytes += sub.bytes;
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
      files += 1;
      bytes += fs.statSync(destPath).size;
    }
  }
  return { files, bytes };
}

function main() {
  const indexHtmlPath = path.join(webDistDir, 'index.html');
  if (!fs.existsSync(indexHtmlPath)) {
    console.error(`[sync-web-assets] Missing web build output: ${indexHtmlPath}`);
    console.error('Run "pnpm --filter @weishu/web build" first.');
    process.exit(1);
  }

  cleanDirPreservingGitkeep(publicAssetsDir);
  const { files, bytes } = copyRecursive(webDistDir, publicAssetsDir);

  const capConfigPath = path.join(androidAssetsDir, 'capacitor.config.json');
  const capPluginsPath = path.join(androidAssetsDir, 'capacitor.plugins.json');

  fs.writeFileSync(capConfigPath, `${JSON.stringify(CAPACITOR_RUNTIME_CONFIG, null, 2)}\n`, 'utf8');
  fs.writeFileSync(capPluginsPath, `${JSON.stringify(CAPACITOR_PLUGINS, null, 2)}\n`, 'utf8');

  const sizeKb = (bytes / 1024).toFixed(1);
  console.log(
    `[sync-web-assets] Synced ${files} files (${sizeKb} KB) from apps/web/dist -> android/app/src/main/assets/public`
  );
  console.log('[sync-web-assets] Generated capacitor.config.json and capacitor.plugins.json');
}

main();
