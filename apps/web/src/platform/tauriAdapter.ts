/**
 * Tauri 2.0 Windows desktop PlatformAdapter.
 *
 * Uses `window.__TAURI_INTERNALS__.invoke` directly so Vite Web builds require
 * zero static `@tauri-apps/*` package imports.
 *
 * Frozen Rust command contract (aligned with `apps/desktop/src-tauri/src/lib.rs`):
 * - `read_local_bundle` -> `Promise<string | null>`
 * - `write_local_bundle` with `{ json: string }` -> `Promise<void>`
 * - `get_bundle_storage_path` -> `Promise<string>`
 * - `set_always_on_top` with `{ alwaysOnTop: boolean }` -> `Promise<void>`
 */

import { type PlatformAdapter, type PlatformKind, WebPlatformAdapter } from './adapter';

export type TauriInvokeFn = <T = unknown>(
  cmd: string,
  args?: Record<string, unknown>,
) => Promise<T>;

export interface TauriInternalsLike {
  invoke?: TauriInvokeFn;
}

interface WindowWithTauri {
  __TAURI_INTERNALS__?: TauriInternalsLike;
}

export const TAURI_COMMANDS = {
  readLocalBundle: 'read_local_bundle',
  writeLocalBundle: 'write_local_bundle',
  getBundleStoragePath: 'get_bundle_storage_path',
  setAlwaysOnTop: 'set_always_on_top',
} as const;

function getTauriInvoke(): TauriInvokeFn | null {
  if (typeof window === 'undefined') return null;
  const internals = (window as unknown as WindowWithTauri).__TAURI_INTERNALS__;
  return typeof internals?.invoke === 'function' ? internals.invoke : null;
}

/**
 * Returns true when running inside a Tauri 2.0 WebView runtime.
 */
export function isTauriRuntime(): boolean {
  return getTauriInvoke() !== null;
}

export interface TauriPlatformAdapterOptions {
  invoke?: TauriInvokeFn;
  fallback?: PlatformAdapter;
}

export class TauriPlatformAdapter implements PlatformAdapter {
  readonly platform: PlatformKind = 'tauri';
  private readonly customInvoke?: TauriInvokeFn;
  private readonly fallback: PlatformAdapter;

  constructor(options: TauriPlatformAdapterOptions = {}) {
    this.customInvoke = options.invoke;
    this.fallback = options.fallback ?? new WebPlatformAdapter();
  }

  private resolveInvoke(): TauriInvokeFn | null {
    return this.customInvoke ?? getTauriInvoke();
  }

  async readBundle(): Promise<string | null> {
    const invoke = this.resolveInvoke();
    if (!invoke) {
      return this.fallback.readBundle();
    }
    const result = await invoke<string | null>(TAURI_COMMANDS.readLocalBundle);
    return typeof result === 'string' && result.length > 0 ? result : null;
  }

  async writeBundle(json: string): Promise<void> {
    const invoke = this.resolveInvoke();
    if (!invoke) {
      await this.fallback.writeBundle(json);
      return;
    }
    await invoke<void>(TAURI_COMMANDS.writeLocalBundle, { json });
  }

  async pickLocalFile(accept = '.json,application/json'): Promise<string | null> {
    const invoke = this.resolveInvoke();
    if (invoke) {
      try {
        const extensions = accept
          .split(',')
          .map((token) => token.trim())
          .filter((token) => token.startsWith('.'))
          .map((token) => token.slice(1))
          .filter((ext) => ext.length > 0);

        const selected = await invoke<string | string[] | null>('plugin:dialog|open', {
          options: {
            multiple: false,
            directory: false,
            filters:
              extensions.length > 0
                ? [{ name: 'Stronghold Bundle', extensions }]
                : [{ name: 'JSON', extensions: ['json'] }],
          },
        });

        // User explicitly cancelled the native file picker.
        if (selected === null || selected === undefined) {
          return null;
        }
        const filePath = Array.isArray(selected) ? selected[0] : selected;
        if (typeof filePath === 'string' && filePath.length > 0) {
          const text = await invoke<string>('plugin:fs|read_text_file', {
            path: filePath,
          });
          if (typeof text === 'string') {
            return text;
          }
        }
      } catch {
        // Plugin command unavailable or denied -> fall back cleanly to HTML input picker
      }
    }
    return this.fallback.pickLocalFile(accept);
  }

  async fetchText(url: string): Promise<string> {
    try {
      return await this.fallback.fetchText(url);
    } catch (webErr) {
      const invoke = this.resolveInvoke();
      if (!invoke) {
        throw webErr;
      }
      // Optional Tauri HTTP plugin fallback if CORS blocks WebView fetch
      try {
        const response = await invoke<string | { data?: string; body?: string; status?: number }>(
          'plugin:http|fetch',
          { url, method: 'GET' },
        );
        if (typeof response === 'string') {
          return response;
        }
        if (response && typeof response === 'object') {
          if (typeof response.status === 'number' && response.status >= 400) {
            throw new Error(`HTTP ${response.status} fetching ${url}`);
          }
          if (typeof response.data === 'string') return response.data;
          if (typeof response.body === 'string') return response.body;
        }
      } catch {
        // Fall through and rethrow original WebView error
      }
      throw webErr;
    }
  }

  async copyText(text: string): Promise<void> {
    const invoke = this.resolveInvoke();
    if (invoke) {
      try {
        await invoke<void>('plugin:clipboard-manager|write_text', { text });
        return;
      } catch {
        // Fall back to navigator.clipboard / execCommand
      }
    }
    await this.fallback.copyText(text);
  }

  async setAlwaysOnTop(enabled: boolean): Promise<boolean> {
    const invoke = this.resolveInvoke();
    if (!invoke) {
      return false;
    }
    try {
      await invoke<void>(TAURI_COMMANDS.setAlwaysOnTop, { alwaysOnTop: enabled });
      return true;
    } catch {
      return false;
    }
  }

  async getStoragePath(): Promise<string | null> {
    const invoke = this.resolveInvoke();
    if (!invoke) {
      return null;
    }
    try {
      const path = await invoke<string>(TAURI_COMMANDS.getBundleStoragePath);
      return typeof path === 'string' && path.trim().length > 0 ? path : null;
    } catch {
      return null;
    }
  }
}
