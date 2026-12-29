#!/usr/bin/env node
/**
 * Validates the Capacitor Android (.apk) shell project under apps/mobile/.
 * Runs offline without requiring Android SDK or Gradle so `pnpm -r typecheck/test/build`
 * stays deterministic across developer workstations and CI runners.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const mobileRoot = path.resolve(__dirname, '..');
const androidRoot = path.join(mobileRoot, 'android');
const appRoot = path.join(androidRoot, 'app');
const mainRoot = path.join(appRoot, 'src', 'main');

const requireSynced = process.argv.includes('--require-synced');

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const EXPECTED_MIPMAPS = [
  { dir: 'mipmap-mdpi', size: 48 },
  { dir: 'mipmap-hdpi', size: 72 },
  { dir: 'mipmap-xhdpi', size: 96 },
  { dir: 'mipmap-xxhdpi', size: 144 },
  { dir: 'mipmap-xxxhdpi', size: 192 },
];

const failures = [];
let passed = 0;

function check(condition, label, detail = '') {
  if (condition) {
    passed += 1;
  } else {
    failures.push(detail ? `${label}: ${detail}` : label);
  }
}

function readText(relPath) {
  const fullPath = path.join(mobileRoot, relPath);
  if (!fs.existsSync(fullPath)) {
    failures.push(`Missing required file: apps/mobile/${relPath}`);
    return null;
  }
  return fs.readFileSync(fullPath, 'utf8');
}

// IEEE 802.3 CRC32 for PNG chunk verification
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function verifyPng(relPath, expectedSize) {
  const fullPath = path.join(mobileRoot, relPath);
  if (!fs.existsSync(fullPath)) {
    failures.push(`Missing launcher icon: apps/mobile/${relPath}`);
    return;
  }
  const buf = fs.readFileSync(fullPath);
  check(buf.length > 33, `${relPath} size`, `only ${buf.length} bytes`);
  if (buf.length <= 33) return;

  check(buf.subarray(0, 8).equals(PNG_SIGNATURE), `${relPath} PNG signature`);

  const ihdrLen = buf.readUInt32BE(8);
  const ihdrType = buf.subarray(12, 16).toString('ascii');
  check(ihdrLen === 13 && ihdrType === 'IHDR', `${relPath} IHDR header`);

  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const bitDepth = buf[24];
  const colorType = buf[25];
  check(
    width === expectedSize && height === expectedSize,
    `${relPath} dimensions`,
    `expected ${expectedSize}x${expectedSize}, got ${width}x${height}`
  );
  check(
    bitDepth === 8 && colorType === 6,
    `${relPath} RGBA format`,
    `expected 8-bit RGBA (colorType=6), got bitDepth=${bitDepth}, colorType=${colorType}`
  );

  const expectedCrc = buf.readUInt32BE(29);
  const actualCrc = crc32(buf.subarray(12, 29));
  check(
    expectedCrc === actualCrc,
    `${relPath} IHDR CRC32`,
    `expected 0x${expectedCrc.toString(16)}, computed 0x${actualCrc.toString(16)}`
  );

  const iendTrailer = buf.subarray(buf.length - 12);
  const iendType = iendTrailer.subarray(4, 8).toString('ascii');
  check(iendType === 'IEND', `${relPath} IEND trailer`);
}

function main() {
  // 1. package.json
  const pkgRaw = readText('package.json');
  if (pkgRaw) {
    const pkg = JSON.parse(pkgRaw);
    check(pkg.name === '@weishu/mobile', 'package.json name === @weishu/mobile');
    check(pkg.private === true, 'package.json private === true');
    check(pkg.type === 'module', 'package.json type === module');
    for (const script of [
      'typecheck',
      'test',
      'build',
      'sync:web',
      'sync:cap',
      'build:apk:debug',
      'build:apk:release',
    ]) {
      check(typeof pkg.scripts?.[script] === 'string', `package.json script "${script}"`);
    }
    for (const dep of [
      '@capacitor/core',
      '@capacitor/android',
      '@capacitor/filesystem',
      '@capacitor/clipboard',
      '@capacitor/app',
    ]) {
      check(typeof pkg.dependencies?.[dep] === 'string', `package.json dependency "${dep}"`);
    }
    check(
      typeof pkg.devDependencies?.['@capacitor/cli'] === 'string',
      'package.json devDependency "@capacitor/cli"'
    );
  }

  // 2. capacitor.config.ts
  const capConfig = readText('capacitor.config.ts');
  if (capConfig) {
    check(capConfig.includes("appId: 'com.weishu.stronghold'"), 'capacitor.config appId');
    check(capConfig.includes("appName: '卫戍协议助手'"), 'capacitor.config appName');
    check(capConfig.includes("webDir: '../web/dist'"), 'capacitor.config webDir');
    check(capConfig.includes("androidScheme: 'https'"), 'capacitor.config androidScheme=https');
    check(capConfig.includes('cleartext: false'), 'capacitor.config cleartext=false');
    check(capConfig.includes("backgroundColor: '#0b0f17'"), 'capacitor.config backgroundColor');
    check(capConfig.includes('allowMixedContent: false'), 'capacitor.config allowMixedContent=false');
    check(
      capConfig.includes('webContentsDebuggingEnabled: false'),
      'capacitor.config webContentsDebuggingEnabled=false'
    );
  }

  // 3. Gradle configuration (Android 15 / API 35 + Java 17)
  const variablesGradle = readText('android/variables.gradle');
  if (variablesGradle) {
    check(/minSdkVersion\s*=\s*24/.test(variablesGradle), 'variables.gradle minSdkVersion=24');
    check(/compileSdkVersion\s*=\s*35/.test(variablesGradle), 'variables.gradle compileSdkVersion=35');
    check(/targetSdkVersion\s*=\s*35/.test(variablesGradle), 'variables.gradle targetSdkVersion=35');
  }

  const rootGradle = readText('android/build.gradle');
  if (rootGradle) {
    check(
      rootGradle.includes('com.android.tools.build:gradle:8.'),
      'android/build.gradle AGP 8.x classpath'
    );
    check(rootGradle.includes('apply from: "variables.gradle"'), 'android/build.gradle variables');
  }

  const settingsGradle = readText('android/settings.gradle');
  if (settingsGradle) {
    check(settingsGradle.includes("include ':app'"), 'android/settings.gradle includes :app');
    check(
      settingsGradle.includes('capacitor.settings.gradle'),
      'android/settings.gradle references capacitor.settings.gradle'
    );
  }

  const gradleProps = readText('android/gradle.properties');
  if (gradleProps) {
    check(gradleProps.includes('android.useAndroidX=true'), 'gradle.properties useAndroidX=true');
  }

  const wrapperProps = readText('android/gradle/wrapper/gradle-wrapper.properties');
  if (wrapperProps) {
    check(
      /distributionUrl=.*gradle-8\.\d+/.test(wrapperProps),
      'gradle-wrapper.properties Gradle 8.x distributionUrl'
    );
  }

  const appGradle = readText('android/app/build.gradle');
  if (appGradle) {
    check(appGradle.includes('namespace "com.weishu.stronghold"'), 'app/build.gradle namespace');
    check(
      appGradle.includes('applicationId "com.weishu.stronghold"'),
      'app/build.gradle applicationId'
    );
    check(
      appGradle.includes('sourceCompatibility JavaVersion.VERSION_17'),
      'app/build.gradle Java 17 sourceCompatibility'
    );
    check(
      appGradle.includes('targetCompatibility JavaVersion.VERSION_17'),
      'app/build.gradle Java 17 targetCompatibility'
    );
    check(
      appGradle.includes('useLegacyPackaging = false'),
      'app/build.gradle Android 15 16KB page-size safe jniLibs packaging'
    );
    check(appGradle.includes('proguard-rules.pro'), 'app/build.gradle proguard-rules.pro');
  }

  const proguard = readText('android/app/proguard-rules.pro');
  if (proguard) {
    check(proguard.includes('com.getcapacitor.**'), 'proguard keeps Capacitor runtime');
    check(proguard.includes('com.weishu.stronghold.**'), 'proguard keeps app package');
  }

  // 4. AndroidManifest.xml
  const manifest = readText('android/app/src/main/AndroidManifest.xml');
  if (manifest) {
    const permissions = [...manifest.matchAll(/<uses-permission\s+android:name="([^"]+)"/g)].map(
      (m) => m[1]
    );
    check(
      permissions.length === 1 && permissions[0] === 'android.permission.INTERNET',
      'AndroidManifest.xml INTERNET permission ONLY',
      `found permissions: [${permissions.join(', ')}]`
    );
    check(
      manifest.includes('android:usesCleartextTraffic="false"'),
      'AndroidManifest.xml usesCleartextTraffic=false'
    );
    check(
      manifest.includes(
        'android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode"'
      ),
      'AndroidManifest.xml required configChanges'
    );
    check(
      manifest.includes('android:name="com.weishu.stronghold.MainActivity"'),
      'AndroidManifest.xml MainActivity declaration'
    );
    check(
      manifest.includes('androidx.core.content.FileProvider') &&
        manifest.includes('@xml/file_paths'),
      'AndroidManifest.xml FileProvider for local .json import'
    );
  }

  // 5. MainActivity.java
  const mainActivity = readText(
    'android/app/src/main/java/com/weishu/stronghold/MainActivity.java'
  );
  if (mainActivity) {
    check(mainActivity.includes('package com.weishu.stronghold;'), 'MainActivity package');
    check(
      mainActivity.includes('public class MainActivity extends BridgeActivity'),
      'MainActivity extends BridgeActivity'
    );
    check(mainActivity.includes('#0b0f17'), 'MainActivity dark tactical bar color #0b0f17');
    check(
      mainActivity.includes('WindowCompat.setDecorFitsSystemWindows(window, false)'),
      'MainActivity edge-to-edge safe-area support'
    );
  }

  // 6. XML resources
  const stringsXml = readText('android/app/src/main/res/values/strings.xml');
  if (stringsXml) {
    check(stringsXml.includes('卫戍协议助手'), 'strings.xml app_name');
    check(stringsXml.includes('com.weishu.stronghold'), 'strings.xml package_name');
  }
  const stylesXml = readText('android/app/src/main/res/values/styles.xml');
  if (stylesXml) {
    check(stylesXml.includes('AppTheme.NoActionBarLaunch'), 'styles.xml AppTheme.NoActionBarLaunch');
  }
  const colorsXml = readText('android/app/src/main/res/values/colors.xml');
  if (colorsXml) {
    check(colorsXml.includes('#0b0f17'), 'colors.xml tactical dark background');
  }
  const filePathsXml = readText('android/app/src/main/res/xml/file_paths.xml');
  if (filePathsXml) {
    check(filePathsXml.includes('<files-path'), 'file_paths.xml files-path entry');
  }

  // 7. Launcher PNG icons across all 5 mipmap densities
  for (const { dir, size } of EXPECTED_MIPMAPS) {
    verifyPng(`android/app/src/main/res/${dir}/ic_launcher.png`, size);
    verifyPng(`android/app/src/main/res/${dir}/ic_launcher_round.png`, size);
  }

  // 8. Assets directory & synced web assets
  const gitkeepPath = path.join(mainRoot, 'assets', 'public', '.gitkeep');
  check(fs.existsSync(gitkeepPath), 'assets/public/.gitkeep exists');

  const syncedIndexPath = path.join(mainRoot, 'assets', 'public', 'index.html');
  const hasSyncedWeb = fs.existsSync(syncedIndexPath);
  if (hasSyncedWeb || requireSynced) {
    check(hasSyncedWeb, 'assets/public/index.html synced');
    const syncedCapConfigPath = path.join(mainRoot, 'assets', 'capacitor.config.json');
    const syncedCapPluginsPath = path.join(mainRoot, 'assets', 'capacitor.plugins.json');
    check(fs.existsSync(syncedCapConfigPath), 'assets/capacitor.config.json exists');
    check(fs.existsSync(syncedCapPluginsPath), 'assets/capacitor.plugins.json exists');

    if (fs.existsSync(syncedCapConfigPath)) {
      const cfg = JSON.parse(fs.readFileSync(syncedCapConfigPath, 'utf8'));
      check(cfg.appId === 'com.weishu.stronghold', 'synced capacitor.config.json appId');
      check(cfg.server?.androidScheme === 'https', 'synced capacitor.config.json androidScheme');
      check(cfg.server?.cleartext === false, 'synced capacitor.config.json cleartext=false');
    }
    if (fs.existsSync(syncedCapPluginsPath)) {
      const plugins = JSON.parse(fs.readFileSync(syncedCapPluginsPath, 'utf8'));
      const pkgs = Array.isArray(plugins) ? plugins.map((p) => p.pkg) : [];
      check(pkgs.includes('@capacitor/app'), 'synced capacitor.plugins.json @capacitor/app');
      check(
        pkgs.includes('@capacitor/clipboard'),
        'synced capacitor.plugins.json @capacitor/clipboard'
      );
      check(
        pkgs.includes('@capacitor/filesystem'),
        'synced capacitor.plugins.json @capacitor/filesystem'
      );
    }
  } else {
    console.log(
      '[verify-android] INFO: Web assets not synced yet (run "pnpm --filter @weishu/mobile sync:web" after building @weishu/web).'
    );
  }

  // 9. README.md
  const readme = readText('README.md');
  if (readme) {
    check(readme.trim().length > 100, 'apps/mobile/README.md documented');
  }

  if (failures.length > 0) {
    console.error(`[verify-android] FAILED (${failures.length} error(s), ${passed} passed):`);
    for (const err of failures) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log(
    `[verify-android] OK: ${passed} checks passed (Android API 35 / minSdk 24 / Java 17 / 10 RGBA launcher PNGs / syncedWeb=${hasSyncedWeb}).`
  );
}

main();
