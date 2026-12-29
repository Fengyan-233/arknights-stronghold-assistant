#!/usr/bin/env node
/**
 * Verification script for @weishu/desktop (Tauri 2.0 Windows shell).
 *
 * Validates package.json, tauri.conf.json, Cargo.toml, capabilities/default.json,
 * Rust command contract in src-tauri/src/lib.rs, and binary headers of all
 * generated PNG/ICO icons so `pnpm -r test/typecheck/build` stay green even
 * on machines without Rust/Cargo installed.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const desktopRoot = path.resolve(__dirname, '..');
const tauriRoot = path.join(desktopRoot, 'src-tauri');

const errors = [];
const passed = [];

function check(condition, okMsg, failMsg) {
  if (condition) {
    passed.push(okMsg);
  } else {
    errors.push(failMsg);
  }
}

function readJson(filePath, label) {
  if (!fs.existsSync(filePath)) {
    errors.push(`Missing file: ${label} (${filePath})`);
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    errors.push(`Invalid JSON in ${label}: ${err.message}`);
    return null;
  }
}

function readText(filePath, label) {
  if (!fs.existsSync(filePath)) {
    errors.push(`Missing file: ${label} (${filePath})`);
    return null;
  }
  return fs.readFileSync(filePath, 'utf8');
}

// 1. Validate apps/desktop/package.json
const pkg = readJson(path.join(desktopRoot, 'package.json'), 'apps/desktop/package.json');
if (pkg) {
  check(pkg.name === '@weishu/desktop', 'package.json name is @weishu/desktop', `Expected name "@weishu/desktop", got "${pkg.name}"`);
  check(pkg.private === true, 'package.json is private', 'package.json must set private: true');
  check(pkg.type === 'module', 'package.json type is module', `Expected type "module", got "${pkg.type}"`);
  for (const script of ['typecheck', 'test', 'build', 'dev:desktop', 'build:exe', 'build:exe:debug']) {
    check(
      typeof pkg.scripts?.[script] === 'string' && pkg.scripts[script].length > 0,
      `package.json script "${script}" configured`,
      `package.json missing script "${script}"`,
    );
  }
  check(
    typeof pkg.devDependencies?.['@tauri-apps/cli'] === 'string',
    '@tauri-apps/cli declared in devDependencies',
    'package.json missing devDependency "@tauri-apps/cli"',
  );
}

// 2. Validate src-tauri/tauri.conf.json
const tauriConf = readJson(path.join(tauriRoot, 'tauri.conf.json'), 'src-tauri/tauri.conf.json');
if (tauriConf) {
  check(tauriConf.productName === '卫戍协议助手', 'tauri.conf.json productName verified', `Unexpected productName: ${tauriConf.productName}`);
  check(tauriConf.identifier === 'com.weishu.stronghold', 'tauri.conf.json identifier verified', `Unexpected identifier: ${tauriConf.identifier}`);
  check(
    typeof tauriConf.version === 'string' && /^\d+\.\d+\.\d+/.test(tauriConf.version) && (!pkg?.version || tauriConf.version === pkg.version),
    `tauri.conf.json version matches package.json (${tauriConf.version})`,
    `Unexpected or mismatched version: tauri=${tauriConf.version}, pkg=${pkg?.version}`,
  );
  check(tauriConf.build?.frontendDist === '../../web/dist', 'tauri.conf.json frontendDist points to ../../web/dist', `Unexpected frontendDist: ${tauriConf.build?.frontendDist}`);
  check(tauriConf.build?.devUrl === 'http://localhost:5173', 'tauri.conf.json devUrl is http://localhost:5173', `Unexpected devUrl: ${tauriConf.build?.devUrl}`);
  check(
    typeof tauriConf.build?.beforeDevCommand === 'string' && tauriConf.build.beforeDevCommand.includes('@weishu/web'),
    'tauri.conf.json beforeDevCommand targets @weishu/web',
    `Unexpected beforeDevCommand: ${tauriConf.build?.beforeDevCommand}`,
  );
  check(
    typeof tauriConf.build?.beforeBuildCommand === 'string' && tauriConf.build.beforeBuildCommand.includes('@weishu/web'),
    'tauri.conf.json beforeBuildCommand targets @weishu/web',
    `Unexpected beforeBuildCommand: ${tauriConf.build?.beforeBuildCommand}`,
  );

  const mainWin = Array.isArray(tauriConf.app?.windows) ? tauriConf.app.windows[0] : null;
  check(Boolean(mainWin), 'tauri.conf.json defines main window', 'tauri.conf.json missing app.windows[0]');
  if (mainWin) {
    check(mainWin.title === '卫戍协议·规程 战术助手', 'main window title verified', `Unexpected window title: ${mainWin.title}`);
    check(mainWin.width === 1360 && mainWin.height === 860, 'main window default size 1360x860', `Unexpected window size: ${mainWin.width}x${mainWin.height}`);
    check(mainWin.minWidth === 960 && mainWin.minHeight === 640, 'main window min size 960x640', `Unexpected min size: ${mainWin.minWidth}x${mainWin.minHeight}`);
    check(mainWin.resizable === true, 'main window is resizable', 'main window must be resizable');
    check(mainWin.backgroundColor === '#0b0f17', 'main window backgroundColor is #0b0f17', `Unexpected backgroundColor: ${mainWin.backgroundColor}`);
  }

  check(tauriConf.bundle?.active === true, 'tauri.conf.json bundle.active is true', 'bundle.active must be true');
  check(
    Array.isArray(tauriConf.bundle?.targets) && tauriConf.bundle.targets.includes('nsis'),
    'tauri.conf.json bundle.targets includes nsis',
    'bundle.targets must include "nsis"',
  );
  check(
    tauriConf.bundle?.windows?.nsis?.installMode === 'currentUser',
    'NSIS installMode is currentUser',
    `Unexpected NSIS installMode: ${tauriConf.bundle?.windows?.nsis?.installMode}`,
  );
  const langs = tauriConf.bundle?.windows?.nsis?.languages ?? [];
  check(
    Array.isArray(langs) && langs.includes('SimpChinese') && langs.includes('English'),
    'NSIS languages include SimpChinese & English',
    `Unexpected NSIS languages: ${JSON.stringify(langs)}`,
  );

  const configuredIcons = Array.isArray(tauriConf.bundle?.icon) ? tauriConf.bundle.icon : [];
  check(configuredIcons.length === 5, 'tauri.conf.json lists all 5 icon assets', `Expected 5 icons in bundle.icon, got ${configuredIcons.length}`);
  for (const relIcon of configuredIcons) {
    const absIcon = path.join(tauriRoot, relIcon);
    check(fs.existsSync(absIcon), `bundle icon exists: ${relIcon}`, `Missing bundle icon referenced in tauri.conf.json: ${relIcon}`);
  }
}

// 3. Validate src-tauri/Cargo.toml
const cargoToml = readText(path.join(tauriRoot, 'Cargo.toml'), 'src-tauri/Cargo.toml');
if (cargoToml) {
  const requiredSnippets = [
    ['tauri =', 'Cargo.toml declares tauri dependency'],
    ['tauri-build =', 'Cargo.toml declares tauri-build dependency'],
    ['tauri-plugin-fs = "2"', 'Cargo.toml declares tauri-plugin-fs v2'],
    ['tauri-plugin-dialog = "2"', 'Cargo.toml declares tauri-plugin-dialog v2'],
    ['tauri-plugin-clipboard-manager = "2"', 'Cargo.toml declares tauri-plugin-clipboard-manager v2'],
    ['serde = { version = "1", features = ["derive"] }', 'Cargo.toml declares serde with derive'],
    ['serde_json = "1"', 'Cargo.toml declares serde_json'],
    ['[profile.release]', 'Cargo.toml defines [profile.release]'],
    ['panic = "abort"', 'release profile sets panic = "abort"'],
    ['codegen-units = 1', 'release profile sets codegen-units = 1'],
    ['lto = true', 'release profile sets lto = true'],
    ['opt-level = "s"', 'release profile sets opt-level = "s"'],
    ['strip = true', 'release profile sets strip = true'],
  ];
  for (const [snippet, label] of requiredSnippets) {
    check(cargoToml.includes(snippet), label, `Cargo.toml missing expected entry: ${snippet}`);
  }
}

// 4. Validate src-tauri/capabilities/default.json
const capability = readJson(
  path.join(tauriRoot, 'capabilities', 'default.json'),
  'src-tauri/capabilities/default.json',
);
if (capability) {
  check(capability.identifier === 'default', 'capability identifier is default', `Unexpected capability identifier: ${capability.identifier}`);
  check(
    Array.isArray(capability.windows) && capability.windows.includes('main'),
    'capability applies to main window',
    'capability windows must include "main"',
  );
  const perms = Array.isArray(capability.permissions) ? capability.permissions : [];
  const requiredPerms = [
    'core:default',
    'core:window:allow-set-always-on-top',
    'fs:allow-app-read-recursive',
    'fs:allow-app-write-recursive',
    'dialog:allow-open',
    'clipboard-manager:allow-write-text',
  ];
  for (const perm of requiredPerms) {
    check(perms.includes(perm), `capability grants ${perm}`, `capabilities/default.json missing permission "${perm}"`);
  }
}

// 5. Validate build.rs, main.rs, and frozen Rust command contract in lib.rs
const buildRs = readText(path.join(tauriRoot, 'build.rs'), 'src-tauri/build.rs');
if (buildRs) {
  check(buildRs.includes('tauri_build::build()'), 'build.rs invokes tauri_build::build()', 'build.rs missing tauri_build::build()');
}

const mainRs = readText(path.join(tauriRoot, 'src', 'main.rs'), 'src-tauri/src/main.rs');
if (mainRs) {
  check(mainRs.includes('windows_subsystem = "windows"'), 'main.rs sets windows_subsystem for release builds', 'main.rs missing windows_subsystem attribute');
  check(mainRs.includes('weishu_desktop_lib::run()'), 'main.rs delegates to weishu_desktop_lib::run()', 'main.rs missing weishu_desktop_lib::run()');
}

const libRs = readText(path.join(tauriRoot, 'src', 'lib.rs'), 'src-tauri/src/lib.rs');
if (libRs) {
  const requiredCommands = [
    'fn read_local_bundle(app: tauri::AppHandle) -> Result<Option<String>, String>',
    'fn write_local_bundle(app: tauri::AppHandle, json: String) -> Result<(), String>',
    'fn get_bundle_storage_path(app: tauri::AppHandle) -> Result<String, String>',
    'fn set_always_on_top(window: tauri::WebviewWindow, always_on_top: bool) -> Result<(), String>',
  ];
  for (const sig of requiredCommands) {
    check(libRs.includes(sig), `lib.rs exposes command: ${sig.split('(')[0]}`, `lib.rs missing frozen command signature: ${sig}`);
  }
  for (const plugin of ['tauri_plugin_fs::init()', 'tauri_plugin_dialog::init()', 'tauri_plugin_clipboard_manager::init()']) {
    check(libRs.includes(plugin), `lib.rs registers ${plugin}`, `lib.rs missing plugin registration: ${plugin}`);
  }
  check(libRs.includes('tauri::generate_handler!['), 'lib.rs registers invoke_handler', 'lib.rs missing tauri::generate_handler!');
  check(libRs.includes('#[cfg(test)]'), 'lib.rs includes Rust unit tests', 'lib.rs missing #[cfg(test)] unit tests');
}

// 6. Validate PNG & ICO binary headers
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function verifyPngIcon(filename, expectedWidth, expectedHeight) {
  const fullPath = path.join(tauriRoot, 'icons', filename);
  if (!fs.existsSync(fullPath)) {
    errors.push(`Missing PNG icon: icons/${filename}`);
    return;
  }
  const buf = fs.readFileSync(fullPath);
  if (buf.length < 33) {
    errors.push(`PNG icon too small: icons/${filename} (${buf.length} bytes)`);
    return;
  }
  const sigOk = buf.subarray(0, 8).equals(PNG_SIGNATURE);
  const chunkType = buf.subarray(12, 16).toString('ascii');
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const bitDepth = buf.readUInt8(24);
  const colorType = buf.readUInt8(25);
  const iendOk = buf.subarray(buf.length - 8, buf.length - 4).toString('ascii') === 'IEND';

  check(
    sigOk && chunkType === 'IHDR' && width === expectedWidth && height === expectedHeight && bitDepth === 8 && colorType === 6 && iendOk,
    `PNG verified: icons/${filename} (${width}x${height} RGBA 8-bit, ${buf.length}B)`,
    `Invalid PNG icons/${filename}: sig=${sigOk}, chunk=${chunkType}, dims=${width}x${height} (expected ${expectedWidth}x${expectedHeight}), bitDepth=${bitDepth}, colorType=${colorType}, iend=${iendOk}`,
  );
}

verifyPngIcon('32x32.png', 32, 32);
verifyPngIcon('128x128.png', 128, 128);
verifyPngIcon('128x128@2x.png', 256, 256);
verifyPngIcon('icon.png', 512, 512);

function verifyIcoIcon(filename) {
  const fullPath = path.join(tauriRoot, 'icons', filename);
  if (!fs.existsSync(fullPath)) {
    errors.push(`Missing ICO icon: icons/${filename}`);
    return;
  }
  const buf = fs.readFileSync(fullPath);
  if (buf.length < 22) {
    errors.push(`ICO icon too small: icons/${filename} (${buf.length} bytes)`);
    return;
  }
  const reserved = buf.readUInt16LE(0);
  const type = buf.readUInt16LE(2);
  const count = buf.readUInt16LE(4);
  check(
    reserved === 0 && type === 1 && count >= 4,
    `ICO header verified: icons/${filename} (${count} embedded images, ${buf.length}B)`,
    `Invalid ICO header in icons/${filename}: reserved=${reserved}, type=${type}, count=${count}`,
  );

  if (reserved === 0 && type === 1 && count > 0) {
    const sizes = [];
    let allEntriesValid = true;
    for (let i = 0; i < count; i += 1) {
      const entryOffset = 6 + i * 16;
      if (entryOffset + 16 > buf.length) {
        allEntriesValid = false;
        errors.push(`ICO entry #${i} truncated`);
        break;
      }
      const wRaw = buf.readUInt8(entryOffset);
      const hRaw = buf.readUInt8(entryOffset + 1);
      const w = wRaw === 0 ? 256 : wRaw;
      const h = hRaw === 0 ? 256 : hRaw;
      const bytesInRes = buf.readUInt32LE(entryOffset + 8);
      const imgOffset = buf.readUInt32LE(entryOffset + 12);
      if (bytesInRes === 0 || imgOffset + bytesInRes > buf.length) {
        allEntriesValid = false;
        errors.push(`ICO entry #${i} (${w}x${h}) out of bounds: offset=${imgOffset}, size=${bytesInRes}`);
        continue;
      }
      const payload = buf.subarray(imgOffset, imgOffset + bytesInRes);
      const isPng = payload.length >= 8 && payload.subarray(0, 8).equals(PNG_SIGNATURE);
      const isDib = payload.length >= 40 && payload.readUInt32LE(0) === 40;
      if (!isPng && !isDib) {
        allEntriesValid = false;
        errors.push(`ICO entry #${i} (${w}x${h}) payload is neither valid PNG nor 40-byte BITMAPINFOHEADER DIB`);
        continue;
      }
      sizes.push(`${w}x${h}(${isPng ? 'PNG' : 'DIB'})`);
    }
    check(
      allEntriesValid && sizes.length === count,
      `ICO directory entries verified: ${sizes.join(', ')}`,
      `One or more ICO entries failed validation in icons/${filename}`,
    );
  }
}

verifyIcoIcon('icon.ico');

// Print summary
console.log(`\n[@weishu/desktop] verify-config.mjs summary: ${passed.length} passed, ${errors.length} failed`);
for (const msg of passed) {
  console.log(`  [PASS] ${msg}`);
}
if (errors.length > 0) {
  console.error('\nFailures:');
  for (const err of errors) {
    console.error(`  [FAIL] ${err}`);
  }
  process.exit(1);
}
console.log('\nAll Tauri 2.0 desktop shell configuration, Rust contract, and binary icon checks passed.');
