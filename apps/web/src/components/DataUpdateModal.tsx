import { useEffect, useMemo, useState } from 'react';
import type { StrongholdBundle } from '@weishu/shared-types';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  CloudDownload,
  Copy,
  Database,
  Download,
  FileUp,
  Globe,
  HardDrive,
  Image as ImageIcon,
  Monitor,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import type { BundleSource } from '../panels/contracts';
import {
  checkRemoteUpdate,
  createOfflineAvatarSvgDataUrl,
  downloadAndApplyBundle,
  exportBundleToDownload,
  getIconCacheManager,
  getPlatformAdapter,
  loadSavedManifestUrl,
  saveManifestUrl,
  SUPPORTED_SCHEMA_MAJOR,
  validateStrongholdBundle,
  type IconCacheStats,
  type PlatformKind,
  type UpdateCheckResult,
} from '../platform';

export interface DataUpdateModalProps {
  open: boolean;
  bundle: StrongholdBundle;
  bundleSource: BundleSource;
  platformKind: PlatformKind;
  onApplyHotUpdatedBundle: (bundle: StrongholdBundle, source?: BundleSource) => void;
  onImportCustomBundle: (rawOrJson: string | StrongholdBundle) => Promise<void>;
  onResetBundleToEmbedded: () => Promise<void>;
  onClose: () => void;
}

interface StatusFeedback {
  kind: 'idle' | 'loading' | 'success' | 'error';
  message?: string;
}

function getPlatformMeta(kind: PlatformKind): { label: string; toneClass: string } {
  switch (kind) {
    case 'tauri':
      return {
        label: 'Windows 桌面端 (Tauri 2.0)',
        toneClass: 'border-sky-400/45 bg-sky-500/15 text-sky-200',
      };
    case 'capacitor':
      return {
        label: 'Android 移动端 (Capacitor)',
        toneClass: 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200',
      };
    case 'web':
    default:
      return {
        label: 'Web',
        toneClass: 'border-amber-400/45 bg-amber-500/15 text-amber-200',
      };
  }
}

function truncateSha256(sha?: string): string {
  const clean = (sha ?? '').trim();
  if (!clean) return '未提供摘要';
  if (clean.length <= 20) return clean;
  return `${clean.slice(0, 12)}…${clean.slice(-8)}`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DataUpdateModal({
  open,
  bundle,
  bundleSource,
  platformKind,
  onApplyHotUpdatedBundle,
  onImportCustomBundle,
  onResetBundleToEmbedded,
  onClose,
}: DataUpdateModalProps) {
  const [manifestUrl, setManifestUrl] = useState('');
  const [copiedSha, setCopiedSha] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [storagePath, setStoragePath] = useState<string | null>(null);

  const [checkResult, setCheckResult] = useState<UpdateCheckResult | null>(null);
  const [remoteStatus, setRemoteStatus] = useState<StatusFeedback>({ kind: 'idle' });
  const [localStatus, setLocalStatus] = useState<StatusFeedback>({ kind: 'idle' });
  const [iconStats, setIconStats] = useState<IconCacheStats>({
    cachedCount: 0,
    estimatedBytes: 0,
    lastSyncedAt: null,
  });
  const [iconCacheBusy, setIconCacheBusy] = useState(false);
  const [iconNotice, setIconNotice] = useState<string | null>(null);

  const offlineBadgePreview = useMemo(() => createOfflineAvatarSvgDataUrl('罗德', 6), []);

  // Load ONLY local state on modal open — strictly ZERO automatic network requests!
  useEffect(() => {
    if (!open) return;
    let active = true;

    setManifestUrl(loadSavedManifestUrl());
    setCopiedSha(false);
    setExportNotice(null);
    setCheckResult(null);
    setRemoteStatus({ kind: 'idle' });
    setLocalStatus({ kind: 'idle' });
    setIconNotice(null);

    void getIconCacheManager()
      .getStats()
      .then((stats) => {
        if (active) setIconStats(stats);
      })
      .catch(() => {
        // Keep zero defaults if Cache API is unavailable
      });

    const adapter = getPlatformAdapter();
    if (adapter.getStoragePath) {
      void adapter
        .getStoragePath()
        .then((path) => {
          if (active) setStoragePath(path);
        })
        .catch(() => {
          if (active) setStoragePath(null);
        });
    } else {
      setStoragePath(null);
    }

    return () => {
      active = false;
    };
  }, [open]);

  if (!open) return null;

  const platformMeta = getPlatformMeta(platformKind);
  const fullSha256 = (bundle.manifest.sha256 ?? '').trim();
  const isRemoteBusy = remoteStatus.kind === 'loading';
  const isLocalBusy = localStatus.kind === 'loading';

  const handleCopySha = async () => {
    if (!fullSha256) return;
    try {
      await getPlatformAdapter().copyText(fullSha256);
      setCopiedSha(true);
      window.setTimeout(() => setCopiedSha(false), 1800);
    } catch {
      setExportNotice('复制 SHA-256 失败，请手动复制');
    }
  };

  const handleExportCurrentBundle = () => {
    try {
      exportBundleToDownload(bundle);
      setExportNotice(`已导出 stronghold_bundle_${bundle.manifest.bundleVersion}.json（可直接离线发给好友导入）`);
      window.setTimeout(() => setExportNotice(null), 4000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '导出失败';
      setExportNotice(`导出失败：${msg}`);
    }
  };

  const handleCheckUpdate = async () => {
    const trimmed = manifestUrl.trim();
    saveManifestUrl(trimmed);
    if (!trimmed) {
      setCheckResult(null);
      setRemoteStatus({ kind: 'error', message: '请先输入静态 manifest.json 地址' });
      return;
    }

    setRemoteStatus({ kind: 'loading', message: '正在检查远端 manifest.json…' });
    setCheckResult(null);
    try {
      const res = await checkRemoteUpdate(trimmed, bundle.manifest, getPlatformAdapter());
      setCheckResult(res);
      if (!res.schemaCompatible) {
        setRemoteStatus({
          kind: 'error',
          message: `Schema 主版本不兼容：远端为 v${res.remoteManifest.schemaVersion}，当前客户端仅支持 ${SUPPORTED_SCHEMA_MAJOR}.x，请升级主程序安装包。`,
        });
      } else if (res.hasUpdate) {
        setRemoteStatus({
          kind: 'success',
          message: `检测到新数据包 ${res.remoteManifest.bundleVersion}（补丁 ${res.remoteManifest.patchVersion}），请确认 SHA-256 后点击热生效。`,
        });
      } else {
        setRemoteStatus({
          kind: 'success',
          message: `远端版本 ${res.remoteManifest.bundleVersion} 与当前数据包一致，无需重复更新。`,
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '检查更新失败，请确认网络或 URL 地址有效';
      setRemoteStatus({ kind: 'error', message });
    }
  };

  const handleDownloadAndApply = async () => {
    if (!checkResult) return;
    setRemoteStatus({ kind: 'loading', message: '正在下载数据包并严格校验 SHA-256…' });
    try {
      const nextBundle = await downloadAndApplyBundle(checkResult, getPlatformAdapter());
      onApplyHotUpdatedBundle(nextBundle, 'imported');
      setRemoteStatus({
        kind: 'success',
        message: `SHA-256 校验通过！数据包 ${nextBundle.manifest.bundleVersion} 已原子热生效（免重启）。`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '下载或校验失败，当前本地数据未受影响';
      setRemoteStatus({ kind: 'error', message });
    }
  };

  const handlePickLocalJson = async () => {
    setLocalStatus({ kind: 'loading', message: '正在读取并校验本地 JSON 数据包…' });
    try {
      const raw = await getPlatformAdapter().pickLocalFile('.json,application/json');
      if (!raw) {
        setLocalStatus({ kind: 'idle' });
        return;
      }
      // Explicitly parse & validate before persisting through the store action
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch (parseErr) {
        const parseMsg = parseErr instanceof Error ? parseErr.message : String(parseErr);
        throw new Error(`本地 JSON 解析失败：${parseMsg}`);
      }
      validateStrongholdBundle(parsed);
      await onImportCustomBundle(raw);
      setLocalStatus({
        kind: 'success',
        message: '本地 JSON 数据包校验通过并已离线保存热生效（无需重启）。',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '导入失败，请确认 JSON 数据包结构完整';
      setLocalStatus({ kind: 'error', message });
    }
  };

  const handleResetEmbedded = async () => {
    setLocalStatus({ kind: 'loading', message: '正在恢复内嵌兜底包…' });
    try {
      await onResetBundleToEmbedded();
      setLocalStatus({
        kind: 'success',
        message: '已清除本地热更覆盖并恢复为内嵌兜底包。',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '恢复失败';
      setLocalStatus({ kind: 'error', message });
    }
  };

  const handleClearIconCache = async () => {
    setIconCacheBusy(true);
    setIconNotice(null);
    try {
      const manager = getIconCacheManager();
      await manager.clearCache();
      const nextStats = await manager.getStats();
      setIconStats(nextStats);
      setIconNotice('已清空本地图标缓存（离线时自动回退为罗德岛 SVG 战术徽章）。');
    } catch {
      setIconNotice('清空缓存失败，请稍后重试。');
    } finally {
      setIconCacheBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="数据包状态与免重装热更新"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-[#243247] bg-[#111827] shadow-2xl sm:max-h-[88vh] sm:rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#243247] px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <Database className="h-4 w-4 shrink-0 text-[#38bdf8]" />
            <h2 className="truncate text-sm font-semibold tracking-wide text-slate-100">
              数据包管理与免重装热更新
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
            aria-label="关闭数据包弹窗"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto overflow-x-hidden p-4 sm:p-5">
          {/* ================= SECTION 1: 当前数据包状态 ================= */}
          <section className="rounded-xl border border-[#243247] bg-[#161f2e]/75 p-3.5 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-100">
                <HardDrive className="h-3.5 w-3.5 text-[#38bdf8]" />
                当前数据包状态
              </h3>
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  data-testid="platform-badge"
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${platformMeta.toneClass}`}
                >
                  {platformKind === 'tauri' ? (
                    <Monitor className="h-3 w-3 shrink-0" />
                  ) : platformKind === 'capacitor' ? (
                    <Smartphone className="h-3 w-3 shrink-0" />
                  ) : (
                    <Globe className="h-3 w-3 shrink-0" />
                  )}
                  <span>{platformMeta.label}</span>
                </span>
                <span
                  className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                    bundleSource === 'imported'
                      ? 'border-amber-400/45 bg-amber-500/15 text-amber-200'
                      : 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200'
                  }`}
                >
                  {bundleSource === 'imported' ? '本地热更包' : '内嵌兜底包'}
                </span>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2 rounded-lg border border-[#243247] bg-[#0b0f17]/80 p-3 text-xs sm:grid-cols-2">
              <div className="min-w-0">
                <div className="text-[10px] text-slate-500">数据包版本 (bundleVersion)</div>
                <div className="mt-0.5 truncate font-mono font-semibold text-slate-100">
                  {bundle.manifest.bundleVersion}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[10px] text-slate-500">游戏补丁 (patchVersion)</div>
                <div className="mt-0.5 truncate font-mono font-semibold text-[#f59e0b]">
                  {bundle.manifest.patchVersion}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[10px] text-slate-500">游戏数据版本 (gameDataVersion)</div>
                <div className="mt-0.5 truncate font-mono text-slate-200">
                  {bundle.manifest.gameDataVersion}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[10px] text-slate-500">内置流派策略库</div>
                <div className="mt-0.5 font-mono text-slate-200">
                  <strong className="text-[#38bdf8]">{bundle.archetypes.length}</strong> 套流派 ·{' '}
                  {bundle.bonds.length} 盟约 · {bundle.units.length} 干员
                </div>
              </div>
            </div>

            {/* SHA-256 Fingerprint & Copy + Export */}
            <div className="mt-2.5 flex flex-col gap-2 rounded-lg border border-[#243247] bg-[#0b0f17]/80 p-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="text-[10px] text-slate-500">当前包 SHA-256 指纹</div>
                <div
                  className="mt-0.5 truncate font-mono text-[11px] text-slate-200"
                  title={fullSha256 || undefined}
                >
                  {truncateSha256(fullSha256)}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!fullSha256}
                  onClick={() => void handleCopySha()}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#243247] bg-[#161f2e] px-2.5 py-1.5 text-xs text-slate-200 transition hover:border-[#38bdf8]/60 hover:text-white disabled:opacity-40"
                >
                  {copiedSha ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      <span className="text-emerald-300">已复制</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>复制 SHA-256</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleExportCurrentBundle}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#38bdf8]/45 bg-[#38bdf8]/15 px-3 py-1.5 text-xs font-medium text-[#38bdf8] transition hover:bg-[#38bdf8]/25"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>导出当前数据包 (.json)</span>
                </button>
              </div>
            </div>

            {storagePath && (
              <div className="mt-2 truncate font-mono text-[10px] text-slate-500" title={storagePath}>
                本地持久化路径：{storagePath}
              </div>
            )}

            {exportNotice && (
              <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-2 text-[11px] text-emerald-200">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span className="min-w-0 break-words">{exportNotice}</span>
              </div>
            )}
          </section>

          {/* ================= SECTION 2: 一键在线热更新（唯一按需联网入口） ================= */}
          <section className="rounded-xl border border-[#243247] bg-[#161f2e]/75 p-3.5 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-100">
                <CloudDownload className="h-3.5 w-3.5 text-[#f59e0b]" />
                一键在线热更新（唯一按需联网入口）
              </h3>
              <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                <ShieldCheck className="h-3 w-3" />
                启动零自动联网
              </span>
            </div>

            <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
              仅在您手动点击下方按钮时请求静态 <code className="text-slate-300">manifest.json</code>，下载前严格校验{' '}
              <code className="text-slate-300">SHA-256</code> 与 Schema 版本兼容性（当前支持 {SUPPORTED_SCHEMA_MAJOR}.x）。
            </p>

            <div className="mt-3 space-y-2">
              <label className="block text-[11px] font-medium text-slate-300" htmlFor="manifest-url-input">
                静态 manifest.json 地址
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  id="manifest-url-input"
                  type="url"
                  value={manifestUrl}
                  onChange={(e) => {
                    const next = e.target.value;
                    setManifestUrl(next);
                    saveManifestUrl(next);
                  }}
                  placeholder="https://example.com/weishu/manifest.json"
                  className="min-h-[40px] min-w-0 flex-1 rounded-lg border border-[#243247] bg-[#0b0f17] px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none transition focus:border-[#38bdf8]"
                />
                <button
                  type="button"
                  disabled={isRemoteBusy}
                  onClick={() => void handleCheckUpdate()}
                  className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#f59e0b]/50 bg-[#f59e0b]/15 px-3.5 py-2 text-xs font-semibold text-[#f59e0b] transition hover:bg-[#f59e0b]/25 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isRemoteBusy ? 'animate-spin' : ''}`} />
                  <span>检查更新</span>
                </button>
              </div>
            </div>

            {/* Remote Check Result Diff Card */}
            {checkResult && (
              <div className="mt-3 space-y-2.5 rounded-lg border border-[#243247] bg-[#0b0f17]/85 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-100">远端版本比对</span>
                  <span
                    className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                      !checkResult.schemaCompatible
                        ? 'bg-red-500/20 text-red-200'
                        : checkResult.hasUpdate
                          ? 'bg-amber-500/20 text-amber-200'
                          : 'bg-emerald-500/20 text-emerald-200'
                    }`}
                  >
                    {!checkResult.schemaCompatible
                      ? 'Schema 不兼容'
                      : checkResult.hasUpdate
                        ? '可热更新'
                        : '已是最新'}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-1.5 font-mono text-[11px] sm:grid-cols-2">
                  <div className="min-w-0 truncate text-slate-300">
                    版本：{bundle.manifest.bundleVersion} →{' '}
                    <span className="text-[#38bdf8]">{checkResult.remoteManifest.bundleVersion}</span>
                  </div>
                  <div className="min-w-0 truncate text-slate-300">
                    补丁：{bundle.manifest.patchVersion} →{' '}
                    <span className="text-[#f59e0b]">{checkResult.remoteManifest.patchVersion}</span>
                  </div>
                  <div className="min-w-0 truncate text-slate-400">
                    Schema：v{checkResult.remoteManifest.schemaVersion}（
                    {checkResult.schemaCompatible ? '兼容' : '不兼容'}）
                  </div>
                  <div
                    className="min-w-0 truncate text-slate-400"
                    title={checkResult.remoteManifest.sha256}
                  >
                    远端 SHA：{truncateSha256(checkResult.remoteManifest.sha256)}
                  </div>
                </div>

                {checkResult.remoteManifest.changelogSummary.length > 0 && (
                  <div className="border-t border-[#243247] pt-2">
                    <div className="text-[11px] font-medium text-slate-300">更新日志摘要</div>
                    <ul className="mt-1 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-slate-400">
                      {checkResult.remoteManifest.changelogSummary.map((line, idx) => (
                        <li key={idx} className="break-words">
                          {line}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#243247] pt-2.5">
                  <button
                    type="button"
                    disabled={isRemoteBusy || !checkResult.schemaCompatible}
                    onClick={() => void handleDownloadAndApply()}
                    className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-[#38bdf8] px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-sky-300 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>验证 SHA-256 并热生效</span>
                  </button>
                </div>
              </div>
            )}

            {remoteStatus.kind !== 'idle' && remoteStatus.message && (
              <div
                role={remoteStatus.kind === 'error' ? 'alert' : 'status'}
                className={`mt-2.5 flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] leading-relaxed ${
                  remoteStatus.kind === 'error'
                    ? 'border-red-500/45 bg-red-500/10 text-red-200'
                    : remoteStatus.kind === 'success'
                      ? 'border-emerald-500/45 bg-emerald-500/10 text-emerald-200'
                      : 'border-[#243247] bg-[#0b0f17] text-slate-300'
                }`}
              >
                {remoteStatus.kind === 'error' ? (
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                ) : remoteStatus.kind === 'success' ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                ) : (
                  <RefreshCw className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-[#38bdf8]" />
                )}
                <span className="min-w-0 break-words">{remoteStatus.message}</span>
              </div>
            )}
          </section>

          {/* ================= SECTION 3: 纯断网本地导入 & 离线图标缓存 ================= */}
          <section className="rounded-xl border border-[#243247] bg-[#161f2e]/75 p-3.5 sm:p-4">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-100">
              <FileUp className="h-3.5 w-3.5 text-emerald-400" />
              纯断网本地导入 & 离线图标缓存
            </h3>

            <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
              支持直接导入通过微信 / QQ 接收的离线 <code className="text-slate-300">bundle.json</code>，零外网校验并立即覆盖生效。
            </p>

            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                disabled={isLocalBusy}
                onClick={() => void handlePickLocalJson()}
                className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-emerald-400/45 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-50"
              >
                <FileUp className="h-3.5 w-3.5" />
                <span>导入本地 JSON 数据包</span>
              </button>

              <button
                type="button"
                disabled={isLocalBusy || bundleSource !== 'imported'}
                onClick={() => void handleResetEmbedded()}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#243247] bg-[#0b0f17] px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>恢复内嵌兜底包</span>
              </button>
            </div>

            {localStatus.kind !== 'idle' && localStatus.message && (
              <div
                role={localStatus.kind === 'error' ? 'alert' : 'status'}
                className={`mt-2.5 flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] leading-relaxed ${
                  localStatus.kind === 'error'
                    ? 'border-red-500/45 bg-red-500/10 text-red-200'
                    : localStatus.kind === 'success'
                      ? 'border-emerald-500/45 bg-emerald-500/10 text-emerald-200'
                      : 'border-[#243247] bg-[#0b0f17] text-slate-300'
                }`}
              >
                {localStatus.kind === 'error' ? (
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                ) : (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                )}
                <span className="min-w-0 break-words">{localStatus.message}</span>
              </div>
            )}

            {/* Offline Icon Cache Sub-Panel */}
            <div className="mt-3.5 rounded-lg border border-[#243247] bg-[#0b0f17]/80 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <img
                    src={offlineBadgePreview}
                    alt="离线 SVG 战术徽章预览"
                    className="h-9 w-9 shrink-0 rounded-md border border-[#243247]"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
                      <ImageIcon className="h-3.5 w-3.5 text-[#38bdf8]" />
                      <span>离线图标缓存</span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-400">
                      已缓存 <strong className="text-slate-100">{iconStats.cachedCount}</strong> 项 ·{' '}
                      {formatBytes(iconStats.estimatedBytes)}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={iconCacheBusy}
                  onClick={() => void handleClearIconCache()}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#243247] bg-[#161f2e] px-2.5 py-1.5 text-xs text-slate-300 transition hover:border-red-400/50 hover:text-red-200 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>清空本地图标缓存</span>
                </button>
              </div>

              <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
                离线回退策略：未命中本地缓存时自动渲染零外网罗德岛 SVG 战术徽章，绝不后台静默拉取外部图片。
              </p>

              {iconNotice && (
                <div className="mt-2 text-[11px] text-emerald-300">{iconNotice}</div>
              )}
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[#243247] px-4 py-3 sm:px-5">
          <span className="truncate font-mono text-[10px] text-slate-500">
            Schema v{bundle.manifest.schemaVersion} · {bundle.manifest.seasonId}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] rounded-lg bg-[#161f2e] px-4 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800 hover:text-white"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
