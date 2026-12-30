/**
 * Zero-network offline icon registry for Stronghold Protocol bundled PRTS WebP assets.
 *
 * Red lines:
 * - Synchronous lookups (`getUnitIconUrl`, `getBondIconUrl`) NEVER trigger external network requests.
 * - Bundled WebP files live in `apps/web/public/assets/icons/{units,bonds}/*.webp` and are served locally.
 * - Missing / DIY-slot / unknown IDs fall back deterministically to `createOfflineAvatarSvgDataUrl`.
 * - Canvas preloader (`preloadIconImages`) caches local `HTMLImageElement`s for G6 v5 Canvas rendering.
 */

import type { BondDef, UnitDef } from '@weishu/shared-types';
import { createOfflineAvatarSvgDataUrl } from './iconCache';

export interface IconManifest {
  generatedAt: string;
  units: Record<string, string>;
  bonds: Record<string, string>;
  missingUnits: string[];
  missingBonds: string[];
  totalBytes: number;
}

export type UnitIconInput = {
  charId: string;
  name?: string;
  tier?: UnitDef['tier'] | number;
  isDiySlot?: boolean;
};

export type BondIconInput = {
  bondId: string;
  name?: string;
  category?: BondDef['category'];
};

export interface PreloadIconEntry {
  url: string;
  fallbackUrl?: string;
}

export interface PreloadIconResult {
  loaded: number;
  failed: number;
  cache: Map<string, HTMLImageElement>;
}

const BUNDLED_UNIT_IDS: readonly string[] = [
  'char_002_amiya',
  'char_1012_skadi2',
  'char_1014_nearl2',
  'char_1016_agoat2',
  'char_1019_siege2',
  'char_1023_ghost2',
  'char_1027_greyy2',
  'char_1031_slent2',
  'char_1034_jesca2',
  'char_1036_fang2',
  'char_1038_whitw2',
  'char_1039_thorn2',
  'char_1040_blaze2',
  'char_1042_phatm2',
  'char_1045_svash2',
  'char_1046_sbell2',
  'char_1047_halo2',
  'char_1051_headb2',
  'char_113_cqbw',
  'char_127_estell',
  'char_129_bluep',
  'char_135_halo',
  'char_140_whitew',
  'char_143_ghost',
  'char_150_snakek',
  'char_171_bldsk',
  'char_174_slbell',
  'char_179_cgbird',
  'char_180_amgoat',
  'char_183_skgoat',
  'char_185_frncat',
  'char_188_helage',
  'char_193_frostl',
  'char_194_leto',
  'char_195_glassb',
  'char_199_yak',
  'char_2015_dusk',
  'char_2025_shu',
  'char_2026_yu',
  'char_202_demkni',
  'char_206_gnosis',
  'char_218_cuttle',
  'char_219_meteo',
  'char_237_gravel',
  'char_249_mlyss',
  'char_258_podego',
  'char_263_skadi',
  'char_264_f12yin',
  'char_274_astesi',
  'char_291_aglina',
  'char_293_thorns',
  'char_308_swire',
  'char_322_lmlee',
  'char_325_bison',
  'char_328_cammou',
  'char_332_archet',
  'char_333_sidero',
  'char_337_utage',
  'char_341_sntlla',
  'char_346_aosta',
  'char_347_jaksel',
  'char_350_surtr',
  'char_355_ethan',
  'char_358_lisa',
  'char_367_swllow',
  'char_381_bubble',
  'char_391_rosmon',
  'char_4009_irene',
  'char_400_weedy',
  'char_4010_etlchi',
  'char_4013_kjera',
  'char_4016_kazema',
  'char_4026_vulpis',
  'char_4027_heyak',
  'char_4031_liesel',
  'char_4037_demetr',
  'char_4041_chnut',
  'char_4042_lumen',
  'char_4046_ebnhlz',
  'char_4047_pianst',
  'char_4054_malist',
  'char_4055_bgsnow',
  'char_4058_pepe',
  'char_4064_mlynar',
  'char_4065_judge',
  'char_4066_highmo',
  'char_4072_ironmn',
  'char_4078_bdhkgt',
  'char_4082_qiubai',
  'char_4088_hodrer',
  'char_4098_vvana',
  'char_4114_harold',
  'char_4116_blkkgt',
  'char_4133_logos',
  'char_4134_cetsyr',
  'char_4137_udflow',
  'char_4139_papyrs',
  'char_4145_ulpia',
  'char_4146_nymph',
  'char_4147_mitm',
  'char_4151_tinman',
  'char_4162_cathy',
  'char_4163_rosesa',
  'char_4165_ctrail',
  'char_4166_varkis',
  'char_4169_caledo',
  'char_416_zumama',
  'char_4177_brigid',
  'char_4179_monstr',
  'char_4193_lemuen',
  'char_4198_christ',
  'char_4202_haruka',
  'char_4203_kichi',
  'char_4204_mantra',
  'char_4207_branch',
  'char_420_flamtl',
  'char_4211_snhunt',
  'char_4222_taraxa',
  'char_4224_turdus',
  'char_4226_veen',
  'char_4228_closur',
  'char_422_aurora',
  'char_4230_mcnist',
  'char_4231_clemnt',
  'char_4232_hbound',
  'char_423_blemsh',
  'char_4244_tocka',
  'char_4245_alga',
  'char_4247_oxi',
  'char_426_billro',
  'char_427_vigil',
  'char_430_fartth',
  'char_437_mizuki',
  'char_469_indigo',
  'char_472_pasngr',
  'char_474_glady',
  'char_484_robrta',
  'char_485_pallas',
  'char_488_buildr',
  'char_492_quercu',
  'char_496_wildmn',
  'char_499_kaitou',
  'char_616_pithst',
  'char_618_acrbot',
];

const BUNDLED_BOND_IDS: readonly string[] = [
  'arcaneShip',
  'deputShip',
  'docShip',
  'egirShip',
  'emptyShip',
  'iberiaShip',
  'indomShip',
  'investShip',
  'kazimierzShip',
  'kjeragShip',
  'lethaniaShip',
  'maniShip',
  'miraShip',
  'preciShip',
  'raidShip',
  'sargonShip',
  'siracusaShip',
  'skillfulShip',
  'soloShip',
  'steadShip',
  'suntShip',
  'swiftShip',
  'ursusShip',
  'victoriaShip',
  'visiShip',
  'yanShip',
];

function buildDefaultManifest(): IconManifest {
  const units: Record<string, string> = {};
  for (const charId of BUNDLED_UNIT_IDS) {
    units[charId] = `assets/icons/units/${charId}.webp`;
  }
  const bonds: Record<string, string> = {};
  for (const bondId of BUNDLED_BOND_IDS) {
    bonds[bondId] = `assets/icons/bonds/${bondId}.webp`;
  }
  return {
    generatedAt: '2026-12-30T01:33:27.994687+00:00',
    units,
    bonds,
    missingUnits: [],
    missingBonds: [],
    totalBytes: 769666,
  };
}

/**
 * Static bundled icon manifest mirrored from `apps/web/public/assets/icons/icon-manifest.json`
 * so Vite builds cleanly without importing files from `public/`.
 */
export const BUNDLED_ICON_MANIFEST: Readonly<IconManifest> = Object.freeze(buildDefaultManifest());

let activeManifest: Readonly<IconManifest> = BUNDLED_ICON_MANIFEST;

export function getActiveIconManifest(): Readonly<IconManifest> {
  return activeManifest;
}

export function registerIconManifest(manifest: Readonly<IconManifest>): void {
  activeManifest = manifest;
}

export function resetIconManifest(): void {
  activeManifest = BUNDLED_ICON_MANIFEST;
}

function toLocalAssetUrl(relativePath: string): string {
  const trimmed = relativePath.replace(/^\.?\//, '');
  return `./${trimmed}`;
}

function isLocalOrDataUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('data:image/')) return true;
  if (trimmed.startsWith('./') || trimmed.startsWith('/')) {
    return !trimmed.startsWith('//');
  }
  // Reject any external network protocol (http:, https:, ws:, etc.)
  return !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
}

export function hasBundledUnitIcon(charId: string): boolean {
  return Boolean(charId && Object.prototype.hasOwnProperty.call(activeManifest.units, charId));
}

export function hasBundledBondIcon(bondId: string): boolean {
  return Boolean(bondId && Object.prototype.hasOwnProperty.call(activeManifest.bonds, bondId));
}

export function getUnitIconFallbackUrl(unit: UnitIconInput): string {
  const label = unit.name?.trim() || unit.charId || 'RI';
  return createOfflineAvatarSvgDataUrl(label, unit.tier);
}

export function getBondIconFallbackUrl(bond: BondIconInput): string {
  const label = bond.name?.trim() || bond.bondId || '盟';
  return createOfflineAvatarSvgDataUrl(label);
}

/**
 * Zero-network synchronous lookup for an operator portrait icon URL.
 * Returns `./assets/icons/units/<charId>.webp` when present in the bundled manifest,
 * or a deterministic Rhodes Island SVG data URL otherwise.
 */
export function getUnitIconUrl(unit: UnitIconInput): string {
  if (!unit.isDiySlot && hasBundledUnitIcon(unit.charId)) {
    const rel = activeManifest.units[unit.charId];
    if (rel) {
      return toLocalAssetUrl(rel);
    }
  }
  return getUnitIconFallbackUrl(unit);
}

/**
 * Zero-network synchronous lookup for a Stronghold bond icon URL.
 * Returns `./assets/icons/bonds/<bondId>.webp` when present in the bundled manifest,
 * or a deterministic SVG data URL otherwise.
 */
export function getBondIconUrl(bond: BondIconInput): string {
  if (hasBundledBondIcon(bond.bondId)) {
    const rel = activeManifest.bonds[bond.bondId];
    if (rel) {
      return toLocalAssetUrl(rel);
    }
  }
  return getBondIconFallbackUrl(bond);
}

// ================= Canvas HTMLImageElement Preloader (for G6 v5 Canvas) =================

const imageElementCache = new Map<string, HTMLImageElement>();
const pendingImageLoads = new Map<string, Promise<HTMLImageElement | null>>();

export function getCachedIconImage(url: string): HTMLImageElement | undefined {
  return imageElementCache.get(url);
}

export function clearIconImageCache(): void {
  imageElementCache.clear();
  pendingImageLoads.clear();
}

function loadSingleImageElement(src: string): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') {
    return Promise.resolve(null);
  }
  if (!isLocalOrDataUrl(src)) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Preloads a single local bundled icon (or data URL) into an `HTMLImageElement`
 * and caches it under `url`. Never loads external HTTP(S) URLs.
 */
export function preloadIconImage(
  url: string,
  fallbackUrl?: string,
): Promise<HTMLImageElement | null> {
  const cached = imageElementCache.get(url);
  if (cached) {
    return Promise.resolve(cached);
  }
  const inflight = pendingImageLoads.get(url);
  if (inflight) {
    return inflight;
  }

  const task = (async () => {
    let img = await loadSingleImageElement(url);
    if (!img && fallbackUrl && fallbackUrl !== url) {
      img = await loadSingleImageElement(fallbackUrl);
    }
    if (img) {
      imageElementCache.set(url, img);
    }
    pendingImageLoads.delete(url);
    return img;
  })();

  pendingImageLoads.set(url, task);
  return task;
}

/**
 * Batch-preloads local bundled icon URLs into cached `HTMLImageElement`s ready for
 * synchronous Canvas / G6 v5 rendering. Deduplicates requests and caps concurrency.
 */
export async function preloadIconImages(
  items: Iterable<string | PreloadIconEntry>,
  concurrency = 16,
): Promise<PreloadIconResult> {
  const deduped: PreloadIconEntry[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const entry: PreloadIconEntry = typeof item === 'string' ? { url: item } : item;
    if (!entry.url || seen.has(entry.url)) continue;
    seen.add(entry.url);
    deduped.push(entry);
  }

  let loaded = 0;
  let failed = 0;
  let cursor = 0;
  const workerCount = Math.max(1, Math.min(concurrency, deduped.length || 1));

  const runWorker = async () => {
    while (cursor < deduped.length) {
      const current = deduped[cursor++];
      if (!current) break;
      const img = await preloadIconImage(current.url, current.fallbackUrl);
      if (img) {
        loaded++;
      } else {
        failed++;
      }
    }
  };

  if (deduped.length > 0) {
    await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  }

  return {
    loaded,
    failed,
    cache: imageElementCache,
  };
}
