/**
 * Offline-first hot-update engine and local bundle export helpers (WORK_PLAN §3.3).
 *
 * Red lines:
 * - ZERO automatic network calls on startup or modal open.
 * - Strict SHA-256 verification BEFORE touching local storage.
 * - Strict schema major version compatibility guard (`SUPPORTED_SCHEMA_MAJOR = 1`).
 */

import type { DataBundleManifest, StrongholdBundle } from '@weishu/shared-types';
import { getPlatformAdapter, type PlatformAdapter } from './adapter';
import { parseBundleJson } from './bundleLoader';

export const SUPPORTED_SCHEMA_MAJOR = 1;
export const MANIFEST_URL_STORAGE_KEY = 'weishu_manifest_url_v1';

const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;

// FIPS 180-4 SHA-256 round constants (first 32 bits of fractional parts of cube roots of first 64 primes)
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function encodeUtf8(text: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text);
  }
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = ((code - 0xd800) << 10) + (next - 0xdc00) + 0x10000;
        i++;
      }
    }
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return new Uint8Array(bytes);
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += (bytes[i] ?? 0).toString(16).padStart(2, '0');
  }
  return out;
}

function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

/**
 * Pure TypeScript FIPS 180-4 SHA-256 fallback for insecure HTTP contexts,
 * older WebViews, or environments without `crypto.subtle`.
 */
export function computeSha256HexPure(text: string): string {
  const data = encodeUtf8(text);
  const len = data.length;
  const bitLenHi = Math.floor(len / 0x20000000);
  const bitLenLo = (len << 3) >>> 0;

  // Total padded length is a multiple of 64 bytes (at least len + 1 + 8)
  const paddedLen = (((len + 9 + 63) >> 6) << 6);
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[len] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, bitLenHi, false);
  view.setUint32(paddedLen - 4, bitLenLo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const w15 = w[i - 15]!;
      const w2 = w[i - 2]!;
      const s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3);
      const s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return bytesToHex(out);
}

/**
 * Computes lowercase 64-char SHA-256 hex digest of UTF-8 text.
 * Uses Web Crypto `crypto.subtle.digest` when available and falls back to
 * `computeSha256HexPure` in insecure HTTP / non-subtle environments.
 */
export async function computeSha256Hex(text: string): Promise<string> {
  const bytes = encodeUtf8(text);
  const subtle =
    typeof globalThis !== 'undefined' ? globalThis.crypto?.subtle : undefined;
  if (subtle && typeof subtle.digest === 'function') {
    try {
      const buffer = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer;
      const digest = await subtle.digest('SHA-256', buffer);
      return bytesToHex(new Uint8Array(digest));
    } catch {
      // Fall back to pure-TS implementation
    }
  }
  return computeSha256HexPure(text);
}

/**
 * Parses the major version number from a semantic schemaVersion string (e.g. "1.0.0" -> 1).
 */
export function parseSchemaMajor(schemaVersion: string): number | null {
  if (typeof schemaVersion !== 'string') return null;
  const match = /^(\d+)(?:\.\d+)*$/.exec(schemaVersion.trim());
  if (!match) return null;
  const major = Number(match[1]);
  return Number.isSafeInteger(major) ? major : null;
}

/**
 * Checks whether a bundle's `schemaVersion` major version matches this client's supported major.
 */
export function isSchemaCompatible(
  schemaVersion: string,
  supportedMajor: number = SUPPORTED_SCHEMA_MAJOR,
): boolean {
  const major = parseSchemaMajor(schemaVersion);
  return major !== null && major === supportedMajor;
}

function readRequiredString(obj: Record<string, unknown>, field: string): string {
  const val = obj[field];
  if (typeof val !== 'string' || val.trim().length === 0) {
    throw new Error(`远端 manifest 缺少或格式错误字段: ${field}`);
  }
  return val.trim();
}

/**
 * Validates raw JSON parsed from a remote `manifest.json` against `DataBundleManifest`.
 */
export function validateRemoteManifest(raw: unknown): DataBundleManifest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('远端 manifest 格式无效：根节点必须为 JSON Object');
  }
  const obj = raw as Record<string, unknown>;

  const schemaVersion = readRequiredString(obj, 'schemaVersion');
  if (parseSchemaMajor(schemaVersion) === null) {
    throw new Error(`远端 manifest schemaVersion 非法: ${schemaVersion}`);
  }
  const bundleVersion = readRequiredString(obj, 'bundleVersion');
  const gameDataVersion = readRequiredString(obj, 'gameDataVersion');
  const seasonId = readRequiredString(obj, 'seasonId');
  const patchVersion = readRequiredString(obj, 'patchVersion');
  const patchEffectiveDate = readRequiredString(obj, 'patchEffectiveDate');
  const sha256Raw = readRequiredString(obj, 'sha256');
  if (!SHA256_HEX_RE.test(sha256Raw)) {
    throw new Error('远端 manifest sha256 字段格式无效（需为 64 位十六进制摘要）');
  }

  let changelogSummary: string[] = [];
  if (obj.changelogSummary !== undefined) {
    if (
      !Array.isArray(obj.changelogSummary) ||
      !obj.changelogSummary.every((item) => typeof item === 'string')
    ) {
      throw new Error('远端 manifest changelogSummary 必须为字符串数组');
    }
    changelogSummary = obj.changelogSummary;
  }

  const manifest: DataBundleManifest = {
    schemaVersion,
    bundleVersion,
    gameDataVersion,
    seasonId,
    patchVersion,
    patchEffectiveDate,
    changelogSummary,
    sha256: sha256Raw.toLowerCase(),
  };

  if (typeof obj.bundleUrl === 'string' && obj.bundleUrl.trim().length > 0) {
    manifest.bundleUrl = obj.bundleUrl.trim();
  }
  if (typeof obj.generatedAt === 'string' && obj.generatedAt.trim().length > 0) {
    manifest.generatedAt = obj.generatedAt.trim();
  }
  if (typeof obj.dataVersion === 'string' && obj.dataVersion.trim().length > 0) {
    manifest.dataVersion = obj.dataVersion.trim();
  }

  return manifest;
}

/**
 * Resolves the target bundle download URL from `manifestUrl` and optional `remoteManifest.bundleUrl`.
 */
export function resolveBundleUrl(
  manifestUrl: string,
  remoteManifest: DataBundleManifest,
): string {
  const target = remoteManifest.bundleUrl?.trim() || 'bundle.json';
  const trimmedManifestUrl = manifestUrl.trim();

  if (/^https?:\/\//i.test(target)) {
    return target;
  }

  try {
    return new URL(target, trimmedManifestUrl).toString();
  } catch {
    // Handle relative paths like `/data/manifest.json`
    const slashIdx = trimmedManifestUrl.lastIndexOf('/');
    const baseDir = slashIdx >= 0 ? trimmedManifestUrl.slice(0, slashIdx + 1) : '';
    const cleanedTarget = target.startsWith('./') ? target.slice(2) : target;
    return `${baseDir}${cleanedTarget}`;
  }
}

export type UpdateCheckReason =
  | 'update_available'
  | 'up_to_date'
  | 'incompatible_schema';

export interface UpdateCheckResult {
  hasUpdate: boolean;
  remoteManifest: DataBundleManifest;
  reason: UpdateCheckReason;
  schemaCompatible: boolean;
  resolvedBundleUrl: string;
}

/**
 * Explicitly checks a user-supplied static `manifest.json` URL against the active manifest.
 * NEVER invoked automatically on app startup.
 */
export async function checkRemoteUpdate(
  manifestUrl: string,
  currentManifest: DataBundleManifest,
  adapter: PlatformAdapter = getPlatformAdapter(),
): Promise<UpdateCheckResult> {
  const trimmedUrl = manifestUrl.trim();
  if (!trimmedUrl) {
    throw new Error('请先输入远端 manifest.json 地址');
  }

  const rawText = await adapter.fetchText(trimmedUrl);
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`远端 manifest JSON 解析失败: ${msg}`);
  }

  const remoteManifest = validateRemoteManifest(parsed);
  const schemaCompatible = isSchemaCompatible(remoteManifest.schemaVersion);
  const resolvedBundleUrl = resolveBundleUrl(trimmedUrl, remoteManifest);

  if (!schemaCompatible) {
    return {
      hasUpdate: false,
      remoteManifest,
      reason: 'incompatible_schema',
      schemaCompatible: false,
      resolvedBundleUrl,
    };
  }

  const currentHash = (currentManifest.sha256 ?? '').trim().toLowerCase();
  const remoteHash = remoteManifest.sha256.trim().toLowerCase();
  const versionChanged = remoteManifest.bundleVersion !== currentManifest.bundleVersion;
  const hashChanged = currentHash.length > 0 && remoteHash !== currentHash;
  const hasUpdate = versionChanged || hashChanged;

  return {
    hasUpdate,
    remoteManifest,
    reason: hasUpdate ? 'update_available' : 'up_to_date',
    schemaCompatible: true,
    resolvedBundleUrl,
  };
}

/**
 * Downloads the bundle referenced by `check`, strictly verifies SHA-256 and
 * `StrongholdBundle` schema BEFORE touching local storage, then persists atomically
 * via `adapter.writeBundle()` and returns the hot-reloaded bundle.
 */
export async function downloadAndApplyBundle(
  check: UpdateCheckResult,
  adapter: PlatformAdapter = getPlatformAdapter(),
): Promise<StrongholdBundle> {
  if (!check.schemaCompatible || !isSchemaCompatible(check.remoteManifest.schemaVersion)) {
    throw new Error(
      `远端数据包 Schema 版本不兼容（远端 ${check.remoteManifest.schemaVersion}，当前客户端支持 ${SUPPORTED_SCHEMA_MAJOR}.x），请更新安装包`,
    );
  }

  const rawBundleJson = await adapter.fetchText(check.resolvedBundleUrl);
  const actualSha256 = (await computeSha256Hex(rawBundleJson)).toLowerCase();
  const expectedSha256 = check.remoteManifest.sha256.trim().toLowerCase();

  if (actualSha256 !== expectedSha256) {
    throw new Error(
      `数据包 SHA-256 校验失败，已中止写入！期望 ${expectedSha256.slice(0, 12)}…，实际 ${actualSha256.slice(0, 12)}…`,
    );
  }

  const validatedBundle = parseBundleJson(rawBundleJson);
  if (!isSchemaCompatible(validatedBundle.manifest.schemaVersion)) {
    throw new Error(
      `数据包内部 schemaVersion 不兼容（${validatedBundle.manifest.schemaVersion}），已中止写入`,
    );
  }

  await adapter.writeBundle(rawBundleJson);
  return validatedBundle;
}

/**
 * Loads the persisted remote `manifest.json` URL from localStorage.
 */
export function loadSavedManifestUrl(): string {
  if (typeof localStorage === 'undefined') return '';
  try {
    return localStorage.getItem(MANIFEST_URL_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

/**
 * Persists (or clears when blank) the remote `manifest.json` URL in localStorage.
 */
export function saveManifestUrl(url: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const trimmed = url.trim();
    if (!trimmed) {
      localStorage.removeItem(MANIFEST_URL_STORAGE_KEY);
    } else {
      localStorage.setItem(MANIFEST_URL_STORAGE_KEY, trimmed);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

/**
 * Triggers a client-side `.json` file download of the active `StrongholdBundle`
 * so players can share the static bundle directly with friends via WeChat/QQ offline.
 */
export function exportBundleToDownload(
  bundle: StrongholdBundle,
  filename?: string,
): string {
  const safeVersion = bundle.manifest.bundleVersion.replace(/[^a-zA-Z0-9._-]/g, '_');
  const resolvedName = filename ?? `stronghold_bundle_${safeVersion}.json`;
  const json = JSON.stringify(bundle, null, 2);

  if (typeof document !== 'undefined' && typeof URL !== 'undefined' && typeof Blob !== 'undefined') {
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    try {
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = resolvedName;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  return json;
}
