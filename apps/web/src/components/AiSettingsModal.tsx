import { useEffect, useState } from 'react';
import { Eye, EyeOff, RotateCcw, ShieldCheck, Sparkles, Wifi, X } from 'lucide-react';
import type { AiConfig } from '../panels/contracts';
import { DEFAULT_AI_CONFIG } from '../store/useStrongholdStore';

export interface AiSettingsModalProps {
  open: boolean;
  aiConfig: AiConfig;
  onSave: (partial: Partial<AiConfig>) => void;
  onClose: () => void;
}

export function AiSettingsModal({
  open,
  aiConfig,
  onSave,
  onClose,
}: AiSettingsModalProps) {
  const [baseUrl, setBaseUrl] = useState(aiConfig.baseUrl);
  const [model, setModel] = useState(aiConfig.model);
  const [apiKey, setApiKey] = useState(aiConfig.apiKey);
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    if (open) {
      setBaseUrl(aiConfig.baseUrl || DEFAULT_AI_CONFIG.baseUrl);
      setModel(aiConfig.model || DEFAULT_AI_CONFIG.model);
      setApiKey(aiConfig.apiKey || '');
      setShowKey(false);
    }
  }, [open, aiConfig]);

  if (!open) return null;

  const hasKey = apiKey.trim().length > 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      baseUrl: baseUrl.trim() || DEFAULT_AI_CONFIG.baseUrl,
      model: model.trim() || DEFAULT_AI_CONFIG.model,
      apiKey: apiKey.trim(),
    });
    onClose();
  };

  const handleResetOffline = () => {
    setBaseUrl(DEFAULT_AI_CONFIG.baseUrl);
    setModel(DEFAULT_AI_CONFIG.model);
    setApiKey('');
    onSave({ ...DEFAULT_AI_CONFIG });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="可选 AI 深聊设置"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl border border-[#243247] bg-[#111827] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#243247] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#38bdf8]" />
            <h2 className="text-sm font-semibold tracking-wide text-slate-100">
              可选 AI 深聊设置（OpenAI 兼容）
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
            aria-label="关闭弹窗"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {/* Privacy & Offline Guarantee Banner */}
          <div
            className={`flex items-start gap-3 rounded-lg border px-3.5 py-3 text-xs leading-relaxed ${
              hasKey
                ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
            }`}
          >
            {hasKey ? (
              <Wifi className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            ) : (
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            )}
            <div>
              <p className="font-semibold">
                {hasKey ? '已配置按需深聊 Key（仅主动触发时请求）' : '未配置 Key 时全程零外网请求'}
              </p>
              <p className="mt-0.5 text-[11px] opacity-85">
                所有 Ban 推演、叠层公式、DPS 乘区、定向检索与流派打分均在本地 0ms 确定性计算。API Key 仅保存在本机
                localStorage，未配置 Key 时全程零外网请求。
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-300" htmlFor="ai-base-url">
              API Base URL
            </label>
            <input
              id="ai-base-url"
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://api.deepseek.com/v1"
              className="w-full rounded-lg border border-[#243247] bg-[#0b0f17] px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none transition focus:border-[#38bdf8]"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-medium text-slate-300" htmlFor="ai-model">
                Model
              </label>
              <div className="flex gap-1.5">
                {['deepseek-chat', 'deepseek-reasoner'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setModel(preset)}
                    className={`rounded px-1.5 py-0.5 text-[10px] transition ${
                      model === preset
                        ? 'bg-[#38bdf8]/20 text-[#38bdf8] ring-1 ring-[#38bdf8]/40'
                        : 'bg-slate-800/80 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
            <input
              id="ai-model"
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="deepseek-chat"
              className="w-full rounded-lg border border-[#243247] bg-[#0b0f17] px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none transition focus:border-[#38bdf8]"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-300" htmlFor="ai-api-key">
              API Key（可选，留空保持完全离线）
            </label>
            <div className="relative">
              <input
                id="ai-api-key"
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="sk-...（仅存于本地 localStorage）"
                autoComplete="off"
                className="w-full rounded-lg border border-[#243247] bg-[#0b0f17] py-2 pl-3 pr-10 text-xs text-slate-100 placeholder-slate-500 outline-none transition focus:border-[#38bdf8]"
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-200"
                aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
              >
                {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-[#243247] pt-4">
            <button
              type="button"
              onClick={handleResetOffline}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#243247] bg-[#161f2e] px-3 py-2 text-xs text-slate-300 transition hover:border-slate-500 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              清空 Key（纯离线）
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg px-3 py-2 text-xs text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
              >
                取消
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#38bdf8] px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-sky-300"
              >
                保存设置
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
