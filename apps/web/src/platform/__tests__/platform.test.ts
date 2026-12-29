import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DataBundleManifest, StrongholdBundle } from '@weishu/shared-types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CAPACITOR_BUNDLE_PATH,
  CAPACITOR_DIRECTORY_DATA,
  CAPACITOR_ENCODING_UTF8,
  type CapacitorBridgeLike,
  CapacitorPlatformAdapter,
  checkRemoteUpdate,
  computeSha256Hex,
  computeSha256HexPure,
  createOfflineAvatarSvgDataUrl,
  detectAndInitPlatformAdapter,
  detectPlatformKind,
  downloadAndApplyBundle,
  exportBundleToDownload,
  getEmbeddedBundle,
  getPlatformAdapter,
  ICON_CACHE_NAME,
  IconCacheManager,
  isCapacitorRuntime,
  isSchemaCompatible,
  isTauriRuntime,
  loadInitialBundle,
  loadSavedManifestUrl,
  MANIFEST_URL_STORAGE_KEY,
  type PlatformAdapter,
  resolveBundleUrl,
  saveManifestUrl,
  setPlatformAdapter,
  SUPPORTED_SCHEMA_MAJOR,
  TAURI_COMMANDS,
  TauriPlatformAdapter,
  validateRemoteManifest,
  WebPlatformAdapter,
} from '../index';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../../../..');

function createMockMemoryAdapter(
  fetchMap: Record<string, string> = {},
): PlatformAdapter & {
  storedJson: string | null;
  writeCalls: string[];
  copiedTexts: string[];
  fetchCalls: string[];
} {
  const state = {
    platform: 'web' as const,
    storedJson: null as string | null,
    writeCalls: [] as string[],
    copiedTexts: [] as string[],
    fetchCalls: [] as string[],
    async readBundle(): Promise<string | null> {
      return state.storedJson;
    },
    async writeBundle(json: string): Promise<void> {
      state.writeCalls.push(json);
      state.storedJson = json || null;
    },
    async pickLocalFile(): Promise<string | null> {
      return null;
    },
    async fetchText(url: string): Promise<string> {
      state.fetchCalls.push(url);
      const hit = fetchMap[url];
      if (hit === undefined) {
        throw new Error(`HTTP 404 fetching ${url}`);
      }
      return hit;
    },
    async copyText(text: string): Promise<void> {
      state.copiedTexts.push(text);
    },
  };
  return state;
}

function createMockCacheStorage(): CacheStorage {
  const stores = new Map<string, Map<string, Response>>();

  const getStore = (name: string): Map<string, Response> => {
    let map = stores.get(name);
    if (!map) {
      map = new Map<string, Response>();
      stores.set(name, map);
    }
    return map;
  };

  const toKey = (req: RequestInfo | URL): string => {
    if (typeof req === 'string') return req;
    if (req instanceof URL) return req.toString();
    return req.url;
  };

  return {
    async open(cacheName: string): Promise<Cache> {
      const store = getStore(cacheName);
      return {
        async match(req: RequestInfo | URL): Promise<Response | undefined> {
          const hit = store.get(toKey(req));
          return hit ? hit.clone() : undefined;
        },
        async put(req: RequestInfo | URL, response: Response): Promise<void> {
          store.set(toKey(req), response.clone());
        },
        async keys(): Promise<readonly Request[]> {
          return Array.from(store.keys()).map((url) => new Request(url));
        },
        async delete(req: RequestInfo | URL): Promise<boolean> {
          return store.delete(toKey(req));
        },
      } as unknown as Cache;
    },
    async delete(cacheName: string): Promise<boolean> {
      return stores.delete(cacheName);
    },
    async has(cacheName: string): Promise<boolean> {
      return stores.has(cacheName);
    },
    async keys(): Promise<string[]> {
      return Array.from(stores.keys());
    },
    async match(): Promise<Response | undefined> {
      return undefined;
    },
  } as unknown as CacheStorage;
}

afterEach(() => {
  vi.unstubAllGlobals();
  setPlatformAdapter(new WebPlatformAdapter());
});

describe('SHA-256 & Manifest Validation (hotUpdater.ts)', () => {
  it('matches standard NIST SHA-256 test vectors in both Web Crypto and pure-TS fallback', async () => {
    const vectors: Array<[string, string]> = [
      ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
      ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
      [
        'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq',
        '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
      ],
    ];

    for (const [input, expected] of vectors) {
      expect(computeSha256HexPure(input)).toBe(expected);
      expect(await computeSha256Hex(input)).toBe(expected);
    }

    // Multi-byte UTF-8 consistency between Web Crypto and pure-TS implementation
    const utf8Sample = '卫戍协议·规程 act3autochess V3_1_1 凛御银灰 105 vs 84';
    expect(await computeSha256Hex(utf8Sample)).toBe(computeSha256HexPure(utf8Sample));
  });

  it('matches the real data/dist/bundle.json SHA-256 digest in both Web Crypto and pure-TS', async () => {
    const bundlePath = path.join(repoRoot, 'data', 'dist', 'bundle.json');
    const manifestPath = path.join(repoRoot, 'data', 'dist', 'manifest.json');
    const rawBundle = fs.readFileSync(bundlePath, 'utf8');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as DataBundleManifest;

    // Dynamically verify against the freshly built manifest.json SHA-256 (timestamped per build)
    expect(manifest.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(await computeSha256Hex(rawBundle)).toBe(manifest.sha256);
    expect(computeSha256HexPure(rawBundle)).toBe(manifest.sha256);
  });

  it('falls back cleanly to pure-TS SHA-256 when crypto.subtle is unavailable', async () => {
    vi.stubGlobal('crypto', {});
    const digest = await computeSha256Hex('abc');
    expect(digest).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('enforces schema major version compatibility and validates remote manifest fields', () => {
    expect(SUPPORTED_SCHEMA_MAJOR).toBe(1);
    expect(isSchemaCompatible('1.0.0')).toBe(true);
    expect(isSchemaCompatible('1.4.2')).toBe(true);
    expect(isSchemaCompatible('2.0.0')).toBe(false);
    expect(isSchemaCompatible('0.9.9')).toBe(false);
    expect(isSchemaCompatible('not-a-version')).toBe(false);

    const valid = validateRemoteManifest({
      schemaVersion: '1.0.0',
      bundleVersion: '2026.12.30.V3_1_2',
      gameDataVersion: 'VersionControl:80.5.0',
      seasonId: 'act3autochess',
      patchVersion: 'V3_1_2',
      patchEffectiveDate: '2026-12-30T16:00:00+08:00',
      changelogSummary: ['热修测试'],
      sha256: 'A'.repeat(64),
      bundleUrl: './stronghold_bundle_latest.json',
    });
    expect(valid.sha256).toBe('a'.repeat(64));
    expect(
      resolveBundleUrl('https://static.example.com/weishu/manifest.json', valid),
    ).toBe('https://static.example.com/weishu/stronghold_bundle_latest.json');

    expect(() => validateRemoteManifest({ schemaVersion: '1.0.0' })).toThrow();
    expect(() =>
      validateRemoteManifest({
        ...valid,
        sha256: 'short-invalid-hash',
      }),
    ).toThrow(/sha256/i);
  });
});

describe('Hot-Update Engine End-to-End (hotUpdater.ts)', () => {
  it('checks update, verifies SHA-256, persists atomically, and reloads via loadInitialBundle', async () => {
    const currentBundle = getEmbeddedBundle();
    const updatedBundle: StrongholdBundle = structuredClone(currentBundle);
    updatedBundle.manifest = {
      ...currentBundle.manifest,
      bundleVersion: '2026.12.30.V3_1_2',
      patchVersion: 'V3_1_2',
      changelogSummary: ['M4 热更测试：新增平衡热修数据'],
    };
    const updatedJson = JSON.stringify(updatedBundle);
    const updatedSha256 = await computeSha256Hex(updatedJson);

    const remoteManifest: DataBundleManifest = {
      ...updatedBundle.manifest,
      sha256: updatedSha256,
      bundleUrl: './stronghold_bundle_v312.json',
    };

    const manifestUrl = 'https://cdn.example.test/weishu/manifest.json';
    const expectedBundleUrl = 'https://cdn.example.test/weishu/stronghold_bundle_v312.json';
    const adapter = createMockMemoryAdapter({
      [manifestUrl]: JSON.stringify(remoteManifest),
      [expectedBundleUrl]: updatedJson,
    });

    const check = await checkRemoteUpdate(manifestUrl, currentBundle.manifest, adapter);
    expect(check.hasUpdate).toBe(true);
    expect(check.reason).toBe('update_available');
    expect(check.schemaCompatible).toBe(true);
    expect(check.resolvedBundleUrl).toBe(expectedBundleUrl);

    // Check alone must NEVER write to local storage
    expect(adapter.writeCalls.length).toBe(0);

    const applied = await downloadAndApplyBundle(check, adapter);
    expect(applied.manifest.bundleVersion).toBe('2026.12.30.V3_1_2');
    expect(adapter.writeCalls.length).toBe(1);

    // Reloading through bundleLoader picks up the newly persisted hot-updated bundle
    const reloaded = await loadInitialBundle(adapter);
    expect(reloaded.source).toBe('imported');
    expect(reloaded.bundle.manifest.bundleVersion).toBe('2026.12.30.V3_1_2');

    // Re-checking against the newly applied manifest reports up_to_date
    const secondCheck = await checkRemoteUpdate(
      manifestUrl,
      { ...reloaded.bundle.manifest, sha256: updatedSha256 },
      adapter,
    );
    expect(secondCheck.hasUpdate).toBe(false);
    expect(secondCheck.reason).toBe('up_to_date');
  });

  it('rejects tampered bundle on SHA-256 mismatch BEFORE touching local storage', async () => {
    const currentBundle = getEmbeddedBundle();
    const legitBundle = structuredClone(currentBundle);
    legitBundle.manifest.bundleVersion = '2026.12.31.legit';
    const legitSha = await computeSha256Hex(JSON.stringify(legitBundle));

    const tamperedBundle = structuredClone(legitBundle);
    tamperedBundle.manifest.patchVersion = 'TAMPERED';
    const tamperedJson = JSON.stringify(tamperedBundle);

    const manifestUrl = 'https://cdn.example.test/manifest.json';
    const bundleUrl = 'https://cdn.example.test/bundle.json';
    const adapter = createMockMemoryAdapter({
      [manifestUrl]: JSON.stringify({
        ...legitBundle.manifest,
        sha256: legitSha,
      }),
      [bundleUrl]: tamperedJson,
    });

    const check = await checkRemoteUpdate(manifestUrl, currentBundle.manifest, adapter);
    expect(check.hasUpdate).toBe(true);

    await expect(downloadAndApplyBundle(check, adapter)).rejects.toThrow(/SHA-256/);
    expect(adapter.writeCalls.length).toBe(0);
    expect(adapter.storedJson).toBeNull();
  });

  it('rejects incompatible schema major version before downloading or writing', async () => {
    const currentBundle = getEmbeddedBundle();
    const manifestUrl = 'https://cdn.example.test/v2/manifest.json';
    const adapter = createMockMemoryAdapter({
      [manifestUrl]: JSON.stringify({
        ...currentBundle.manifest,
        schemaVersion: '2.0.0',
        bundleVersion: '2027.02.01.S2',
        sha256: 'b'.repeat(64),
      }),
    });

    const check = await checkRemoteUpdate(manifestUrl, currentBundle.manifest, adapter);
    expect(check.hasUpdate).toBe(false);
    expect(check.schemaCompatible).toBe(false);
    expect(check.reason).toBe('incompatible_schema');

    await expect(downloadAndApplyBundle(check, adapter)).rejects.toThrow(/Schema/i);
    expect(adapter.fetchCalls).toEqual([manifestUrl]);
    expect(adapter.writeCalls.length).toBe(0);
  });

  it('persists manifest URL in localStorage and serializes exportBundleToDownload cleanly', () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k),
    });

    expect(loadSavedManifestUrl()).toBe('');
    saveManifestUrl('  https://example.com/manifest.json  ');
    expect(storage.get(MANIFEST_URL_STORAGE_KEY)).toBe('https://example.com/manifest.json');
    expect(loadSavedManifestUrl()).toBe('https://example.com/manifest.json');
    saveManifestUrl('   ');
    expect(loadSavedManifestUrl()).toBe('');

    const exported = exportBundleToDownload(getEmbeddedBundle());
    const reparsed = JSON.parse(exported) as StrongholdBundle;
    expect(reparsed.manifest.bundleVersion).toBe(getEmbeddedBundle().manifest.bundleVersion);
  });
});

describe('Cross-Platform Runtime Detection & Adapters (Web / Tauri 2.0 / Capacitor)', () => {
  it('defaults to Web runtime when neither Tauri nor Capacitor globals exist', () => {
    vi.stubGlobal('window', {});
    expect(isTauriRuntime()).toBe(false);
    expect(isCapacitorRuntime()).toBe(false);
    expect(detectPlatformKind()).toBe('web');

    const adapter = detectAndInitPlatformAdapter();
    expect(adapter).toBeInstanceOf(WebPlatformAdapter);
    expect(adapter.platform).toBe('web');
    expect(getPlatformAdapter()).toBe(adapter);
  });

  it('detects Tauri 2.0 runtime and invokes all 4 frozen Rust commands', async () => {
    const invokeMock = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
      switch (cmd) {
        case TAURI_COMMANDS.readLocalBundle:
          return '{"mock":"tauri-bundle"}';
        case TAURI_COMMANDS.writeLocalBundle:
          return undefined;
        case TAURI_COMMANDS.getBundleStoragePath:
          return 'C:\\Users\\Doctor\\AppData\\Roaming\\com.weishu.stronghold\\stronghold_bundle.json';
        case TAURI_COMMANDS.setAlwaysOnTop:
          return undefined;
        case 'plugin:clipboard-manager|write_text':
          return undefined;
        case 'plugin:dialog|open':
          return 'C:\\Users\\Doctor\\Downloads\\bundle.json';
        case 'plugin:fs|read_text_file':
          return `read:${String(args?.path ?? '')}`;
        default:
          throw new Error(`Unexpected command: ${cmd}`);
      }
    });

    vi.stubGlobal('window', {
      __TAURI_INTERNALS__: {
        invoke: invokeMock,
      },
    });

    expect(isTauriRuntime()).toBe(true);
    expect(isCapacitorRuntime()).toBe(false);
    expect(detectPlatformKind()).toBe('tauri');

    const adapter = detectAndInitPlatformAdapter();
    expect(adapter).toBeInstanceOf(TauriPlatformAdapter);
    expect(adapter.platform).toBe('tauri');

    expect(await adapter.readBundle()).toBe('{"mock":"tauri-bundle"}');
    expect(invokeMock).toHaveBeenCalledWith('read_local_bundle');

    await adapter.writeBundle('{"updated":true}');
    expect(invokeMock).toHaveBeenCalledWith('write_local_bundle', { json: '{"updated":true}' });

    expect(await adapter.getStoragePath?.()).toContain('stronghold_bundle.json');
    expect(invokeMock).toHaveBeenCalledWith('get_bundle_storage_path');

    expect(await adapter.setAlwaysOnTop?.(true)).toBe(true);
    expect(invokeMock).toHaveBeenCalledWith('set_always_on_top', { alwaysOnTop: true });

    await adapter.copyText('bb2be24a');
    expect(invokeMock).toHaveBeenCalledWith('plugin:clipboard-manager|write_text', {
      text: 'bb2be24a',
    });

    expect(await adapter.pickLocalFile()).toBe('read:C:\\Users\\Doctor\\Downloads\\bundle.json');
  });

  it('detects Capacitor native runtime and delegates to Filesystem & Clipboard plugins with fallback', async () => {
    const readFile = vi.fn(async () => ({ data: '{"mock":"cap-bundle"}' }));
    const writeFile = vi.fn(async () => ({ uri: 'file:///data/user/0/com.weishu/stronghold_bundle.json' }));
    const deleteFile = vi.fn(async () => undefined);
    const getUri = vi.fn(async () => ({ uri: 'file:///data/user/0/com.weishu/stronghold_bundle.json' }));
    const clipboardWrite = vi.fn(async () => undefined);

    const capBridge: CapacitorBridgeLike = {
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      Plugins: {
        Filesystem: { readFile, writeFile, deleteFile, getUri },
        Clipboard: { write: clipboardWrite },
      },
    };

    vi.stubGlobal('window', { Capacitor: capBridge });

    expect(isTauriRuntime()).toBe(false);
    expect(isCapacitorRuntime()).toBe(true);
    expect(detectPlatformKind()).toBe('capacitor');

    const adapter = detectAndInitPlatformAdapter();
    expect(adapter).toBeInstanceOf(CapacitorPlatformAdapter);
    expect(adapter.platform).toBe('capacitor');

    expect(await adapter.readBundle()).toBe('{"mock":"cap-bundle"}');
    expect(readFile).toHaveBeenCalledWith({
      path: CAPACITOR_BUNDLE_PATH,
      directory: CAPACITOR_DIRECTORY_DATA,
      encoding: CAPACITOR_ENCODING_UTF8,
    });

    await adapter.writeBundle('{"android":1}');
    expect(writeFile).toHaveBeenCalledWith({
      path: CAPACITOR_BUNDLE_PATH,
      data: '{"android":1}',
      directory: CAPACITOR_DIRECTORY_DATA,
      encoding: CAPACITOR_ENCODING_UTF8,
      recursive: true,
    });

    await adapter.writeBundle('');
    expect(deleteFile).toHaveBeenCalledWith({
      path: CAPACITOR_BUNDLE_PATH,
      directory: CAPACITOR_DIRECTORY_DATA,
    });

    await adapter.copyText('sha256-test');
    expect(clipboardWrite).toHaveBeenCalledWith({ string: 'sha256-test' });
    expect(await adapter.getStoragePath?.()).toBe(
      'file:///data/user/0/com.weishu/stronghold_bundle.json',
    );
    expect(await adapter.setAlwaysOnTop?.(true)).toBe(false);

    // Graceful fallback when Capacitor plugins are missing
    const fallback = createMockMemoryAdapter();
    const fallbackAdapter = new CapacitorPlatformAdapter({
      bridge: { isNativePlatform: () => true, Plugins: {} },
      fallback,
    });
    await fallbackAdapter.writeBundle('{"fallback":true}');
    expect(await fallbackAdapter.readBundle()).toBe('{"fallback":true}');
    await fallbackAdapter.copyText('copied-via-fallback');
    expect(fallback.copiedTexts).toEqual(['copied-via-fallback']);
  });
});

describe('Offline Icon Cache Manager (iconCache.ts)', () => {
  it('generates deterministic zero-network Rhodes SVG badges and escapes XML safely', () => {
    const svgA = createOfflineAvatarSvgDataUrl('凛御银灰', 5);
    const svgB = createOfflineAvatarSvgDataUrl('凛御银灰', 5);
    expect(svgA).toBe(svgB);
    expect(svgA.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);

    const decoded = decodeURIComponent(svgA.slice('data:image/svg+xml;charset=utf-8,'.length));
    expect(decoded).toContain('凛御');
    expect(decoded).toContain('T5');

    const unsafe = createOfflineAvatarSvgDataUrl('<script>&"', 6);
    const decodedUnsafe = decodeURIComponent(
      unsafe.slice('data:image/svg+xml;charset=utf-8,'.length),
    );
    expect(decodedUnsafe).not.toContain('<script>');
    expect(decodedUnsafe).toContain('&lt;');
  });

  it('never fetches automatically on getIcon miss, caches on explicit syncIcons, and clears cleanly', async () => {
    const globalFetchSpy = vi.fn(() => {
      throw new Error('Automatic network fetch is forbidden during getIcon!');
    });
    vi.stubGlobal('fetch', globalFetchSpy);

    const mockCacheStorage = createMockCacheStorage();
    const manager = new IconCacheManager({
      cacheName: ICON_CACHE_NAME,
      cacheStorage: mockCacheStorage,
    });

    // Miss returns offline SVG without touching network
    const missUrl = await manager.getIcon('char_1045_svash2', '凛御银灰', 5);
    expect(missUrl.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    expect(globalFetchSpy).not.toHaveBeenCalled();

    const initialStats = await manager.getStats();
    expect(initialStats.cachedCount).toBe(0);
    expect(initialStats.estimatedBytes).toBe(0);

    // Explicit user-triggered syncCaches entries
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const syncFetch = vi.fn(async (url: string) => {
      if (url.includes('fail')) {
        return new Response(null, { status: 404 });
      }
      return new Response(pngBytes, {
        status: 200,
        headers: { 'content-type': 'image/png' },
      });
    });

    const syncResult = await manager.syncIcons(
      [
        { id: 'char_1045_svash2', url: 'https://assets.example.test/svash2.png' },
        { id: 'char_missing', url: 'https://assets.example.test/fail.png' },
      ],
      syncFetch,
    );

    expect(syncResult.synced).toBe(1);
    expect(syncResult.failed).toBe(1);
    expect(syncResult.stats.cachedCount).toBe(1);
    expect(syncResult.stats.estimatedBytes).toBe(pngBytes.byteLength);
    expect(syncResult.stats.lastSyncedAt).not.toBeNull();

    // Hit returns base64 PNG data URL from memory
    const hitUrl = await manager.getIcon('char_1045_svash2', '凛御银灰', 5);
    expect(hitUrl.startsWith('data:image/png;base64,')).toBe(true);

    // A fresh manager instance reads the persisted entry directly from Cache API without network
    const freshManager = new IconCacheManager({
      cacheName: ICON_CACHE_NAME,
      cacheStorage: mockCacheStorage,
    });
    const persistedHit = await freshManager.getIcon('char_1045_svash2', '凛御银灰', 5);
    expect(persistedHit).toBe(hitUrl);
    expect(globalFetchSpy).not.toHaveBeenCalled();

    // Clearing cache removes all entries and restores SVG fallback
    await freshManager.clearCache();
    const clearedStats = await freshManager.getStats();
    expect(clearedStats.cachedCount).toBe(0);
    expect(clearedStats.estimatedBytes).toBe(0);
    expect(clearedStats.lastSyncedAt).toBeNull();

    const afterClear = await freshManager.getIcon('char_1045_svash2', '凛御银灰', 5);
    expect(afterClear.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
  });
});
