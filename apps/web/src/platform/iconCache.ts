/**
 * Offline icon cache manager and deterministic Rhodes Island SVG badge generator
 * (WORK_PLAN §2.1 & §8.1 M4).
 *
 * Red lines:
 * - `getIcon()` NEVER triggers any network request automatically.
 * - `syncIcons()` is strictly opt-in / user-triggered.
 * - Missing icons fall back deterministically to zero-network tactical SVG badges.
 */

export const ICON_CACHE_NAME = 'weishu-icon-cache-v1';
const ICON_CACHE_META_KEY = 'weishu_icon_cache_meta_v1';
const CACHE_KEY_PREFIX = 'https://weishu.local/icon-cache/';

export interface IconCacheEntry {
  id: string;
  url: string;
}

export interface IconCacheStats {
  cachedCount: number;
  estimatedBytes: number;
  lastSyncedAt: string | null;
}

export interface IconSyncResult {
  synced: number;
  skipped: number;
  failed: number;
  stats: IconCacheStats;
}

interface CachedMemoryItem {
  dataUrl: string;
  bytes: number;
}

const TIER_COLORS: Record<number, { border: string; accent: string; badge: string }> = {
  1: { border: '#94a3b8', accent: '#cbd5e1', badge: '#64748b' },
  2: { border: '#38bdf8', accent: '#7dd3fc', badge: '#0284c7' },
  3: { border: '#60a5fa', accent: '#93c5fd', badge: '#2563eb' },
  4: { border: '#a78bfa', accent: '#c4b5fd', badge: '#7c3aed' },
  5: { border: '#f59e0b', accent: '#fcd34d', badge: '#d97706' },
  6: { border: '#f97316', accent: '#fdba74', badge: '#ea580c' },
};

const DEFAULT_TIER_COLOR = { border: '#22d3ee', accent: '#67e8f9', badge: '#0891b2' };

function escapeXml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function extractBadgeMonogram(label: string): string {
  const cleaned = label.trim();
  if (!cleaned) return 'RI';
  const chars = Array.from(cleaned);
  // Show up to 2 characters for CJK or up to 3 uppercase letters for ASCII identifiers
  const firstCode = chars[0]?.codePointAt(0) ?? 0;
  const isAscii = firstCode < 128;
  const raw = isAscii ? chars.slice(0, 3).join('').toUpperCase() : chars.slice(0, 2).join('');
  return escapeXml(raw);
}

/**
 * Generates a deterministic, zero-network Rhodes Island tactical SVG badge data URL
 * for any operator or equipment when offline or before icons are synced.
 */
export function createOfflineAvatarSvgDataUrl(label: string, tier?: number): string {
  const palette =
    typeof tier === 'number' && TIER_COLORS[tier] ? TIER_COLORS[tier]! : DEFAULT_TIER_COLOR;
  const monogram = extractBadgeMonogram(label);
  const tierText = typeof tier === 'number' && tier >= 1 && tier <= 6 ? `T${tier}` : 'RI';
  const fontSize = monogram.length >= 3 ? 16 : monogram.length === 2 ? 20 : 24;

  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">',
    '<rect width="64" height="64" rx="10" fill="#0b0f17"/>',
    `<polygon points="32,4 58,18 58,46 32,60 6,46 6,18" fill="#111827" stroke="${palette.border}" stroke-width="2.5"/>`,
    `<line x1="12" y1="14" x2="22" y2="14" stroke="${palette.accent}" stroke-width="1.5" stroke-opacity="0.7"/>`,
    `<line x1="42" y1="50" x2="52" y2="50" stroke="${palette.accent}" stroke-width="1.5" stroke-opacity="0.7"/>`,
    `<text x="32" y="37" text-anchor="middle" fill="#f8fafc" font-family="system-ui,-apple-system,sans-serif" font-size="${fontSize}" font-weight="700">${monogram}</text>`,
    `<rect x="20" y="48" width="24" height="11" rx="3" fill="${palette.badge}"/>`,
    `<text x="32" y="56.5" text-anchor="middle" fill="#0b0f17" font-family="ui-monospace,monospace" font-size="8.5" font-weight="700">${tierText}</text>`,
    '</svg>',
  ].join('');

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function makeCacheKey(id: string): string {
  return `${CACHE_KEY_PREFIX}${encodeURIComponent(id)}`;
}

function readLastSyncedAt(): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(ICON_CACHE_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { lastSyncedAt?: unknown };
    return typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null;
  } catch {
    return null;
  }
}

function writeLastSyncedAt(iso: string | null): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (!iso) {
      localStorage.removeItem(ICON_CACHE_META_KEY);
    } else {
      localStorage.setItem(ICON_CACHE_META_KEY, JSON.stringify({ lastSyncedAt: iso }));
    }
  } catch {
    // Ignore storage restriction errors
  }
}

export interface IconCacheManagerOptions {
  cacheName?: string;
  cacheStorage?: CacheStorage | null;
}

export class IconCacheManager {
  private readonly cacheName: string;
  private readonly customCacheStorage?: CacheStorage | null;
  private readonly memoryCache = new Map<string, CachedMemoryItem>();
  private lastSyncedAt: string | null;

  constructor(options: IconCacheManagerOptions = {}) {
    this.cacheName = options.cacheName ?? ICON_CACHE_NAME;
    this.customCacheStorage = options.cacheStorage;
    this.lastSyncedAt = readLastSyncedAt();
  }

  private async openCache(): Promise<Cache | null> {
    const storage =
      this.customCacheStorage !== undefined
        ? this.customCacheStorage
        : typeof caches !== 'undefined'
          ? caches
          : null;
    if (!storage || typeof storage.open !== 'function') {
      return null;
    }
    try {
      return await storage.open(this.cacheName);
    } catch {
      return null;
    }
  }

  /**
   * Returns a cached icon data URL if present in memory or Cache API; otherwise
   * returns a deterministic offline Rhodes SVG badge.
   * NEVER triggers any network request.
   */
  async getIcon(id: string, fallbackLabel: string, tier?: number): Promise<string> {
    const memHit = this.memoryCache.get(id);
    if (memHit) {
      return memHit.dataUrl;
    }

    const cache = await this.openCache();
    if (cache) {
      try {
        const key = makeCacheKey(id);
        const matched = await cache.match(key);
        if (matched) {
          const contentType = matched.headers.get('content-type') || 'image/png';
          const buf = await matched.arrayBuffer();
          const dataUrl = `data:${contentType};base64,${arrayBufferToBase64(buf)}`;
          this.memoryCache.set(id, { dataUrl, bytes: buf.byteLength });
          return dataUrl;
        }
      } catch {
        // Fall through to deterministic SVG badge
      }
    }

    return createOfflineAvatarSvgDataUrl(fallbackLabel, tier);
  }

  /**
   * Explicit user-triggered batch sync that downloads icons and persists them
   * into the local Cache API (`weishu-icon-cache-v1`) and memory cache.
   */
  async syncIcons(
    entries: IconCacheEntry[],
    fetchFn?: (input: string) => Promise<Response>,
  ): Promise<IconSyncResult> {
    const fetcher =
      fetchFn ??
      (typeof globalThis !== 'undefined' && typeof globalThis.fetch === 'function'
        ? (input: string) => globalThis.fetch(input)
        : null);

    let synced = 0;
    let skipped = 0;
    let failed = 0;

    if (!fetcher) {
      return {
        synced: 0,
        skipped: 0,
        failed: entries.length,
        stats: await this.getStats(),
      };
    }

    const cache = await this.openCache();

    for (const entry of entries) {
      if (!entry.id || !entry.url) {
        skipped++;
        continue;
      }

      if (this.memoryCache.has(entry.id)) {
        skipped++;
        continue;
      }

      try {
        const res = await fetcher(entry.url);
        if (!res.ok) {
          failed++;
          continue;
        }
        const contentType = res.headers.get('content-type') || 'image/png';
        const buf = await res.arrayBuffer();
        const dataUrl = `data:${contentType};base64,${arrayBufferToBase64(buf)}`;
        this.memoryCache.set(entry.id, { dataUrl, bytes: buf.byteLength });

        if (cache) {
          try {
            const cacheRes = new Response(buf, {
              status: 200,
              headers: {
                'content-type': contentType,
                'x-weishu-bytes': String(buf.byteLength),
              },
            });
            await cache.put(makeCacheKey(entry.id), cacheRes);
          } catch {
            // Keep memory cache even if Cache API quota is exceeded
          }
        }
        synced++;
      } catch {
        failed++;
      }
    }

    if (synced > 0) {
      this.lastSyncedAt = new Date().toISOString();
      writeLastSyncedAt(this.lastSyncedAt);
    }

    const stats = await this.getStats();
    return { synced, skipped, failed, stats };
  }

  /**
   * Returns current local icon cache statistics (count, estimated bytes, last sync time).
   */
  async getStats(): Promise<IconCacheStats> {
    const countedIds = new Set<string>();
    let cachedCount = 0;
    let estimatedBytes = 0;

    const cache = await this.openCache();
    if (cache) {
      try {
        const keys = await cache.keys();
        for (const req of keys) {
          const url = typeof req === 'string' ? req : req.url;
          const id = url.startsWith(CACHE_KEY_PREFIX)
            ? decodeURIComponent(url.slice(CACHE_KEY_PREFIX.length))
            : url;
          countedIds.add(id);
          cachedCount++;

          const mem = this.memoryCache.get(id);
          if (mem) {
            estimatedBytes += mem.bytes;
            continue;
          }

          const res = await cache.match(req);
          if (res) {
            const headerBytes = Number(res.headers.get('x-weishu-bytes'));
            if (Number.isFinite(headerBytes) && headerBytes > 0) {
              estimatedBytes += headerBytes;
            } else {
              const buf = await res.arrayBuffer();
              estimatedBytes += buf.byteLength;
            }
          }
        }
      } catch {
        // Fall through to memory-only count
      }
    }

    for (const [id, item] of this.memoryCache.entries()) {
      if (!countedIds.has(id)) {
        cachedCount++;
        estimatedBytes += item.bytes;
      }
    }

    return {
      cachedCount,
      estimatedBytes,
      lastSyncedAt: this.lastSyncedAt,
    };
  }

  /**
   * Clears all locally cached icons from both memory and Cache API.
   */
  async clearCache(): Promise<void> {
    this.memoryCache.clear();
    this.lastSyncedAt = null;
    writeLastSyncedAt(null);

    const storage =
      this.customCacheStorage !== undefined
        ? this.customCacheStorage
        : typeof caches !== 'undefined'
          ? caches
          : null;

    if (storage && typeof storage.delete === 'function') {
      try {
        await storage.delete(this.cacheName);
      } catch {
        // Ignore cache delete failures
      }
    }
  }
}

let defaultIconCacheManager: IconCacheManager | null = null;

export function getIconCacheManager(): IconCacheManager {
  if (!defaultIconCacheManager) {
    defaultIconCacheManager = new IconCacheManager();
  }
  return defaultIconCacheManager;
}
