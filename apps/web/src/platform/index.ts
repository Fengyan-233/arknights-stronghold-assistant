export {
  detectAndInitPlatformAdapter,
  detectPlatformKind,
  getPlatformAdapter,
  type PlatformAdapter,
  type PlatformKind,
  setPlatformAdapter,
  WebPlatformAdapter,
} from './adapter';

export {
  getEmbeddedBundle,
  loadInitialBundle,
  parseBundleJson,
  resetToEmbeddedBundle,
  saveImportedBundle,
  validateStrongholdBundle,
} from './bundleLoader';

export {
  isTauriRuntime,
  TAURI_COMMANDS,
  type TauriInternalsLike,
  type TauriInvokeFn,
  TauriPlatformAdapter,
  type TauriPlatformAdapterOptions,
} from './tauriAdapter';

export {
  CAPACITOR_BUNDLE_PATH,
  CAPACITOR_DIRECTORY_DATA,
  CAPACITOR_ENCODING_UTF8,
  type CapacitorBridgeLike,
  type CapacitorClipboardPlugin,
  type CapacitorFilesystemPlugin,
  CapacitorPlatformAdapter,
  type CapacitorPlatformAdapterOptions,
  isCapacitorRuntime,
} from './capacitorAdapter';

export {
  checkRemoteUpdate,
  computeSha256Hex,
  computeSha256HexPure,
  downloadAndApplyBundle,
  exportBundleToDownload,
  isSchemaCompatible,
  loadSavedManifestUrl,
  MANIFEST_URL_STORAGE_KEY,
  parseSchemaMajor,
  resolveBundleUrl,
  saveManifestUrl,
  SUPPORTED_SCHEMA_MAJOR,
  type UpdateCheckReason,
  type UpdateCheckResult,
  validateRemoteManifest,
} from './hotUpdater';

export {
  createOfflineAvatarSvgDataUrl,
  getIconCacheManager,
  ICON_CACHE_NAME,
  type IconCacheEntry,
  IconCacheManager,
  type IconCacheManagerOptions,
  type IconCacheStats,
  type IconSyncResult,
} from './iconCache';

export {
  type BondIconInput,
  BUNDLED_ICON_MANIFEST,
  clearIconImageCache,
  getActiveIconManifest,
  getBondIconFallbackUrl,
  getBondIconUrl,
  getCachedIconImage,
  getUnitIconFallbackUrl,
  getUnitIconUrl,
  hasBundledBondIcon,
  hasBundledUnitIcon,
  type IconManifest,
  type PreloadIconEntry,
  type PreloadIconResult,
  preloadIconImage,
  preloadIconImages,
  registerIconManifest,
  resetIconManifest,
  type UnitIconInput,
} from './iconRegistry';
