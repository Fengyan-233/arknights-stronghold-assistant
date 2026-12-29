import type { StrongholdBundle } from '@weishu/shared-types';
import embeddedBundleJson from '../../../../data/dist/bundle.json';
import type { BundleSource } from '../panels/contracts';
import { getPlatformAdapter, type PlatformAdapter } from './adapter';

/**
 * Returns the embedded zero-network static StrongholdBundle compiled directly
 * from `data/dist/bundle.json` at build time.
 */
export function getEmbeddedBundle(): StrongholdBundle {
  return embeddedBundleJson as unknown as StrongholdBundle;
}

/**
 * Validates that an unknown object conforms to the core StrongholdBundle structure
 * before replacing the active runtime bundle.
 */
export function validateStrongholdBundle(raw: unknown): StrongholdBundle {
  if (!raw || typeof raw !== 'object') {
    throw new Error('数据包格式无效：根对象必须为 JSON Object');
  }
  const obj = raw as Record<string, unknown>;

  if (!obj.manifest || typeof obj.manifest !== 'object') {
    throw new Error('数据包缺少 manifest 元数据字段');
  }
  const manifest = obj.manifest as Record<string, unknown>;
  if (typeof manifest.schemaVersion !== 'string' || typeof manifest.bundleVersion !== 'string') {
    throw new Error('数据包 manifest 缺少 schemaVersion 或 bundleVersion');
  }

  const requiredArrays = [
    'modes',
    'bonds',
    'units',
    'equips',
    'strategies',
    'archetypes',
  ] as const;

  for (const field of requiredArrays) {
    if (!Array.isArray(obj[field])) {
      throw new Error(`数据包缺少必需数组字段: ${field}`);
    }
  }

  if (!obj.mechanicsConfig || typeof obj.mechanicsConfig !== 'object') {
    throw new Error('数据包缺少 mechanicsConfig 配置对象');
  }

  const bundle = raw as StrongholdBundle;
  if (bundle.bonds.length === 0 || bundle.units.length === 0) {
    throw new Error('数据包内容为空：bonds 与 units 不能为空');
  }

  return bundle;
}

/**
 * Parses and validates a JSON string representing a StrongholdBundle.
 */
export function parseBundleJson(jsonText: string): StrongholdBundle {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`数据包 JSON 解析失败: ${msg}`);
  }
  return validateStrongholdBundle(parsed);
}

/**
 * Loads the persisted imported bundle override from PlatformAdapter if present and valid;
 * otherwise falls back synchronously-safe to the embedded offline bundle.
 */
export async function loadInitialBundle(
  adapter: PlatformAdapter = getPlatformAdapter(),
): Promise<{ bundle: StrongholdBundle; source: BundleSource }> {
  try {
    const stored = await adapter.readBundle();
    if (stored && stored.trim().length > 0) {
      const validated = parseBundleJson(stored);
      return { bundle: validated, source: 'imported' };
    }
  } catch {
    // Corrupted local override falls back safely to embedded offline bundle
  }
  return { bundle: getEmbeddedBundle(), source: 'embedded' };
}

/**
 * Validates and persists a manually imported bundle (JSON text or parsed object)
 * via PlatformAdapter so it survives reloads offline.
 */
export async function saveImportedBundle(
  rawOrJson: string | StrongholdBundle,
  adapter: PlatformAdapter = getPlatformAdapter(),
): Promise<StrongholdBundle> {
  const bundle =
    typeof rawOrJson === 'string'
      ? parseBundleJson(rawOrJson)
      : validateStrongholdBundle(rawOrJson);
  const serialized = typeof rawOrJson === 'string' ? rawOrJson : JSON.stringify(bundle);
  await adapter.writeBundle(serialized);
  return bundle;
}

/**
 * Clears any locally persisted override and restores the embedded default bundle.
 */
export async function resetToEmbeddedBundle(
  adapter: PlatformAdapter = getPlatformAdapter(),
): Promise<StrongholdBundle> {
  await adapter.writeBundle('');
  return getEmbeddedBundle();
}
