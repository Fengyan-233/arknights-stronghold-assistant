/**
 * Thin cross-platform abstraction layer (WORK_PLAN §2.1).
 * Encapsulates exactly 5 primitives so business logic & engines stay platform-agnostic
 * across Web preview, Tauri 2.0 Windows (.exe), and Capacitor Android (.apk).
 */

export interface PlatformAdapter {
  readBundle(): Promise<string | null>;
  writeBundle(json: string): Promise<void>;
  pickLocalFile(accept?: string): Promise<string | null>;
  fetchText(url: string): Promise<string>;
  copyText(text: string): Promise<void>;
}

const IDB_NAME = 'weishu_stronghold_storage';
const IDB_STORE = 'kv';
const BUNDLE_KEY = 'weishu_imported_bundle_v1';

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet(key: string): Promise<string | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet(key: string, value: string): Promise<boolean> {
  const db = await openDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const req = value ? store.put(value, key) : store.delete(key);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export class WebPlatformAdapter implements PlatformAdapter {
  async readBundle(): Promise<string | null> {
    const fromIdb = await idbGet(BUNDLE_KEY);
    if (fromIdb) return fromIdb;
    if (typeof localStorage === 'undefined') return null;
    try {
      return localStorage.getItem(BUNDLE_KEY);
    } catch {
      return null;
    }
  }

  async writeBundle(json: string): Promise<void> {
    const savedToIdb = await idbSet(BUNDLE_KEY, json);
    if (typeof localStorage === 'undefined') return;
    try {
      if (!json) {
        localStorage.removeItem(BUNDLE_KEY);
      } else if (!savedToIdb) {
        localStorage.setItem(BUNDLE_KEY, json);
      }
    } catch {
      // Ignore quota errors when IndexedDB already succeeded or storage is restricted
    }
  }

  async pickLocalFile(accept = '.json,application/json'): Promise<string | null> {
    if (typeof document === 'undefined') return null;
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = accept;
      input.style.display = 'none';
      const cleanup = () => input.remove();
      input.onchange = async () => {
        const file = input.files?.[0];
        cleanup();
        resolve(file ? await file.text() : null);
      };
      input.oncancel = () => {
        cleanup();
        resolve(null);
      };
      document.body.appendChild(input);
      input.click();
    });
  }

  async fetchText(url: string): Promise<string> {
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching ${url}`);
    }
    return res.text();
  }

  async copyText(text: string): Promise<void> {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
    if (typeof document === 'undefined') return;
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
}

let activeAdapter: PlatformAdapter = new WebPlatformAdapter();

export function getPlatformAdapter(): PlatformAdapter {
  return activeAdapter;
}

export function setPlatformAdapter(adapter: PlatformAdapter): void {
  activeAdapter = adapter;
}
