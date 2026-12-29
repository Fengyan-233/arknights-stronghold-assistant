/**
 * Capacitor Android mobile PlatformAdapter.
 *
 * Reads runtime bridge plugins from `window.Capacitor.Plugins` so Vite Web builds
 * require zero static `@capacitor/*` imports.
 */

import { type PlatformAdapter, type PlatformKind, WebPlatformAdapter } from './adapter';

export const CAPACITOR_BUNDLE_PATH = 'stronghold_bundle.json';
export const CAPACITOR_DIRECTORY_DATA = 'DATA';
export const CAPACITOR_ENCODING_UTF8 = 'utf8';

export interface CapacitorFilesystemPlugin {
  readFile(options: {
    path: string;
    directory?: string;
    encoding?: string;
  }): Promise<{ data: string | Blob }>;
  writeFile(options: {
    path: string;
    data: string;
    directory?: string;
    encoding?: string;
    recursive?: boolean;
  }): Promise<{ uri?: string }>;
  deleteFile?(options: { path: string; directory?: string }): Promise<void>;
  getUri?(options: { path: string; directory?: string }): Promise<{ uri: string }>;
}

export interface CapacitorClipboardPlugin {
  write(options: { string: string }): Promise<void>;
}

export interface CapacitorBridgeLike {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: {
    Filesystem?: CapacitorFilesystemPlugin;
    Clipboard?: CapacitorClipboardPlugin;
  };
}

interface WindowWithCapacitor {
  Capacitor?: CapacitorBridgeLike;
}

function getCapacitorBridge(): CapacitorBridgeLike | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as WindowWithCapacitor).Capacitor;
  return cap ?? null;
}

/**
 * Returns true when running inside a native Capacitor container (e.g. Android APK).
 */
export function isCapacitorRuntime(): boolean {
  const cap = getCapacitorBridge();
  return Boolean(cap?.isNativePlatform?.());
}

export interface CapacitorPlatformAdapterOptions {
  bridge?: CapacitorBridgeLike;
  fallback?: PlatformAdapter;
}

export class CapacitorPlatformAdapter implements PlatformAdapter {
  readonly platform: PlatformKind = 'capacitor';
  private readonly customBridge?: CapacitorBridgeLike;
  private readonly fallback: PlatformAdapter;

  constructor(options: CapacitorPlatformAdapterOptions = {}) {
    this.customBridge = options.bridge;
    this.fallback = options.fallback ?? new WebPlatformAdapter();
  }

  private resolveBridge(): CapacitorBridgeLike | null {
    return this.customBridge ?? getCapacitorBridge();
  }

  async readBundle(): Promise<string | null> {
    const fs = this.resolveBridge()?.Plugins?.Filesystem;
    if (fs?.readFile) {
      try {
        const res = await fs.readFile({
          path: CAPACITOR_BUNDLE_PATH,
          directory: CAPACITOR_DIRECTORY_DATA,
          encoding: CAPACITOR_ENCODING_UTF8,
        });
        if (typeof res.data === 'string') {
          return res.data.length > 0 ? res.data : null;
        }
        if (res.data && typeof (res.data as Blob).text === 'function') {
          const text = await (res.data as Blob).text();
          return text.length > 0 ? text : null;
        }
        return null;
      } catch {
        // File does not exist yet or plugin errored -> check web fallback (returns null if empty)
        return this.fallback.readBundle();
      }
    }
    return this.fallback.readBundle();
  }

  async writeBundle(json: string): Promise<void> {
    const fs = this.resolveBridge()?.Plugins?.Filesystem;
    if (fs?.writeFile) {
      if (!json || json.trim().length === 0) {
        try {
          if (fs.deleteFile) {
            await fs.deleteFile({
              path: CAPACITOR_BUNDLE_PATH,
              directory: CAPACITOR_DIRECTORY_DATA,
            });
          } else {
            await fs.writeFile({
              path: CAPACITOR_BUNDLE_PATH,
              data: '',
              directory: CAPACITOR_DIRECTORY_DATA,
              encoding: CAPACITOR_ENCODING_UTF8,
              recursive: true,
            });
          }
        } catch {
          // Ignore delete errors if file was not present
        }
        await this.fallback.writeBundle('');
        return;
      }

      try {
        await fs.writeFile({
          path: CAPACITOR_BUNDLE_PATH,
          data: json,
          directory: CAPACITOR_DIRECTORY_DATA,
          encoding: CAPACITOR_ENCODING_UTF8,
          recursive: true,
        });
        return;
      } catch {
        // Fall back to IndexedDB / localStorage when Filesystem write fails
      }
    }
    await this.fallback.writeBundle(json);
  }

  async pickLocalFile(accept = '.json,application/json'): Promise<string | null> {
    return this.fallback.pickLocalFile(accept);
  }

  async fetchText(url: string): Promise<string> {
    return this.fallback.fetchText(url);
  }

  async copyText(text: string): Promise<void> {
    const clipboard = this.resolveBridge()?.Plugins?.Clipboard;
    if (clipboard?.write) {
      try {
        await clipboard.write({ string: text });
        return;
      } catch {
        // Fall back to browser clipboard API
      }
    }
    await this.fallback.copyText(text);
  }

  async setAlwaysOnTop(_enabled: boolean): Promise<boolean> {
    return false;
  }

  async getStoragePath(): Promise<string | null> {
    const fs = this.resolveBridge()?.Plugins?.Filesystem;
    if (fs?.getUri) {
      try {
        const res = await fs.getUri({
          path: CAPACITOR_BUNDLE_PATH,
          directory: CAPACITOR_DIRECTORY_DATA,
        });
        if (typeof res?.uri === 'string' && res.uri.length > 0) {
          return res.uri;
        }
      } catch {
        // Fallback to symbolic Directory.Data path
      }
    }
    return `${CAPACITOR_DIRECTORY_DATA}/${CAPACITOR_BUNDLE_PATH}`;
  }
}
