import { useEffect, useMemo, useRef, useState } from 'react';
import { packDeterministicContext, recallHeuristics } from '@weishu/core-engine';
import type { HeuristicCategory } from '@weishu/shared-types';
import {
  BookmarkPlus,
  BookMarked,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Layers,
  Loader2,
  MessageSquare,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Swords,
} from 'lucide-react';
import { BondIcon } from '../components/EntityIcons';
import type { RecommendPanelProps } from './contracts';
import {
  selectArchetypeById,
  selectBondById,
  selectCoreBonds,
  selectUnitById,
} from '../store/selectors';
import {
  buildChatCompletionsUrl,
  createUserHeuristicId,
  HEURISTIC_CATEGORY_LIST,
  HEURISTIC_CATEGORY_MAP,
  isValidHttpUrl,
  PRACTICAL_TIER_STYLE,
  QUICK_AI_HEURISTIC_PROMPTS,
  RECOMMEND_SORT_OPTIONS,
  VERIFICATION_BADGE_MAP,
} from './recommendHelpers';

function getSignalClass(kind: 'positive' | 'neutral' | 'negative' | 'banned'): string {
  switch (kind) {
    case 'positive':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200';
    case 'banned':
      return 'border-red-500/45 bg-red-500/15 text-red-200';
    case 'negative':
      return 'border-amber-500/45 bg-amber-500/15 text-amber-200';
    default:
      return 'border-[#243247] bg-[#0b0f17] text-slate-300';
  }
}

export function RecommendPanel({
  bundle,
  banResult,
  recommendResult,
  includeTheorycrafted,
  sortBy,
  userHeuristics,
  aiConfig,
  onToggleIncludeTheorycrafted,
  onChangeSortBy,
  onAddUserHeuristic,
  onOpenHeuristicsDrawer,
  onOpenGuide,
  onOpenMindmap,
  onImportStacking,
  onImportDps,
  onOpenAiSettings,
}: RecommendPanelProps) {
  const openGuide = onOpenGuide ?? onOpenMindmap;
  const aiEnabled = aiConfig.apiKey.trim().length > 0;
  const [expandedDiag, setExpandedDiag] = useState<Record<string, boolean>>({});
  const [showBlocked, setShowBlocked] = useState(false);

  // Optional AI deep chat state (strictly 0 network calls when API key is empty)
  const [showContextPreview, setShowContextPreview] = useState(false);
  const [chatQuestion, setChatQuestion] = useState('');
  const [chatReply, setChatReply] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatLoading, setChatLoading] = useState(false);
  const [showQuickSave, setShowQuickSave] = useState(false);
  const [quickTitle, setQuickTitle] = useState('');
  const [quickCategory, setQuickCategory] = useState<HeuristicCategory>('borrowed_stacker');
  const [quickSummary, setQuickSummary] = useState('');
  const [quickSavedNotice, setQuickSavedNotice] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const aliveCoreBonds = useMemo(
    () =>
      selectCoreBonds(bundle).filter(
        (b) => !banResult.bondSummaries[b.bondId]?.isBanned,
      ),
    [bundle, banResult.bondSummaries],
  );

  const topPlayableId = recommendResult.playable[0]?.card.archetypeId;

  // Offline dual-layer tactical heuristic recall (bundle.heuristics + userHeuristics)
  const recalled = useMemo(
    () =>
      recallHeuristics({
        bundle,
        banResult,
        archetypeId: topPlayableId,
        userHeuristics,
        maxResults: 6,
      }),
    [bundle, banResult, topPlayableId, userHeuristics],
  );

  const packedContext = useMemo(
    () =>
      packDeterministicContext({
        bundle,
        recommendations: recommendResult,
        heuristics: recalled.heuristics,
        userHeuristics,
      }),
    [bundle, recommendResult, recalled.heuristics, userHeuristics],
  );

  const toggleDiagnosis = (id: string) => {
    setExpandedDiag((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleSendChat = async (overridePrompt?: string) => {
    // Hard offline safety gate: never fetch when API key is empty or URL is invalid
    const apiKey = aiConfig.apiKey.trim();
    const promptToSend = (overridePrompt ?? chatQuestion).trim();
    if (!apiKey || !promptToSend) return;
    if (!isValidHttpUrl(aiConfig.baseUrl)) {
      setChatError('请先在 AI 设置中配置有效的 Base URL (http:// 或 https://)。');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setChatLoading(true);
    setChatError(null);
    setChatReply(null);
    setShowQuickSave(false);
    setQuickSavedNotice(null);

    try {
      const endpoint = buildChatCompletionsUrl(aiConfig.baseUrl);
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: aiConfig.model,
          messages: [
            {
              role: 'system',
              content:
                '你是《明日方舟：卫戍协议·规程》战术顾问。严格依据以下本地确定性 Ban 池推演与存活实战经验摘要回答，严禁编造被 Ban 干员或未出现的数据。\n' +
                JSON.stringify(packedContext),
            },
            {
              role: 'user',
              content: promptToSend,
            },
          ],
          temperature: 0.3,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`HTTP ${response.status}${text ? `: ${text.slice(0, 120)}` : ''}`);
      }

      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content?.trim();
      setChatReply(content || '模型返回了空内容。');
    } catch (err) {
      if ((err as { name?: string }).name === 'AbortError') {
        setChatError('已取消本次请求。');
      } else {
        setChatError(err instanceof Error ? err.message : '请求失败，请检查 Base URL 与网络。');
      }
    } finally {
      setChatLoading(false);
    }
  };

  const handleAbortChat = () => {
    abortRef.current?.abort();
    abortRef.current = null;
  };

  const openQuickSaveForm = () => {
    if (!chatReply) return;
    const firstLine =
      chatReply
        .split('\n')
        .map((line) => line.replace(/^#+\s*|\*\*/g, '').trim())
        .find((line) => line.length > 4) ?? 'AI 本局实战变阵经验';
    setQuickTitle(firstLine.slice(0, 32));
    setQuickSummary(firstLine.slice(0, 90));
    setShowQuickSave(true);
    setQuickSavedNotice(null);
  };

  const handleSaveQuickHeuristic = () => {
    if (!chatReply || !quickTitle.trim() || !quickSummary.trim()) return;
    onAddUserHeuristic({
      id: createUserHeuristicId('ai'),
      category: quickCategory,
      title: quickTitle.trim(),
      summary: quickSummary.trim(),
      detail: chatReply,
      requiredAliveUnits: [],
      requiredAliveBonds: [],
      relatedUnitIds: [],
      relatedBondIds: [],
      applicableArchetypeIds: topPlayableId ? [topPlayableId] : [],
      stage: 'any',
      origin: 'ai_discovered',
      verified: false,
      sourceNote: `AI 深聊收录 (${aiConfig.model})`,
    });
    setShowQuickSave(false);
    setQuickSavedNotice('已收录到本地经验库（离线持久化），点击上方「管理经验库」可编辑或导出 YAML。');
  };

  const isEmptyLibrary = bundle.archetypes.length === 0;

  return (
    <div className="space-y-3">
      {/* 3-Way Practical Sort Tabs + Governance Filter */}
      <div className="rounded-xl border border-[#243247] bg-[#161f2e]/85 p-3">
        <div className="grid grid-cols-3 gap-1 rounded-lg border border-[#243247] bg-[#0b0f17] p-0.5">
          {RECOMMEND_SORT_OPTIONS.map((opt) => {
            const active = sortBy === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeSortBy(opt.id)}
                title={opt.shortDesc}
                className={`min-h-[32px] rounded-md px-2 py-1 text-xs font-semibold transition ${
                  active
                    ? 'bg-[#38bdf8] text-slate-950 shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-slate-300">
            包含理论构筑 (theorycrafted)
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={includeTheorycrafted}
            onClick={() => onToggleIncludeTheorycrafted()}
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${
              includeTheorycrafted ? 'bg-[#38bdf8]' : 'bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
                includeTheorycrafted ? 'translate-x-[18px]' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="mt-2.5 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg border border-[#243247] bg-[#0b0f17] p-1.5">
            <div className="text-[10px] text-slate-400">本局可玩</div>
            <div className="font-mono text-sm font-bold text-emerald-300">
              {recommendResult.playable.length}
            </div>
          </div>
          <div className="rounded-lg border border-[#243247] bg-[#0b0f17] p-1.5">
            <div className="text-[10px] text-slate-400">核心被Ban</div>
            <div className="font-mono text-sm font-bold text-red-300">
              {recommendResult.blocked.length}
            </div>
          </div>
          <div className="rounded-lg border border-[#243247] bg-[#0b0f17] p-1.5">
            <div className="text-[10px] text-slate-400">已过滤</div>
            <div className="font-mono text-sm font-bold text-slate-400">
              {recommendResult.filteredOut.length}
            </div>
          </div>
        </div>
      </div>

      {/* Compact Offline Recalled Tactical Heuristics Strip */}
      <div className="rounded-xl border border-emerald-500/30 bg-[#161f2e]/85 p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <BookMarked className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <span className="truncate text-xs font-bold text-emerald-200">
              本局命中经验库 ({recalled.items.length} 条存活)
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenHeuristicsDrawer}
            className="shrink-0 rounded-md border border-[#38bdf8]/45 bg-[#38bdf8]/10 px-2 py-1 text-[10px] font-medium text-[#38bdf8] hover:bg-[#38bdf8]/20"
          >
            浏览 / 新增 / 导出
          </button>
        </div>

        {recalled.items.length === 0 ? (
          <p className="mt-1.5 text-[11px] text-slate-400">
            离线经验库实时按当前 Ban 池过滤；点击右上按钮可查看全库或记录个人实战心得。
          </p>
        ) : (
          <div className="mt-2 space-y-1.5">
            {recalled.items.slice(0, 3).map(({ heuristic: h }) => {
              const catMeta = HEURISTIC_CATEGORY_MAP[h.category];
              return (
                <button
                  key={h.id}
                  type="button"
                  onClick={onOpenHeuristicsDrawer}
                  className="block w-full rounded-lg border border-[#243247] bg-[#0b0f17]/80 px-2.5 py-1.5 text-left transition hover:border-emerald-400/50"
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`shrink-0 rounded border px-1 py-0.5 text-[9px] ${catMeta.badgeClass}`}
                    >
                      {catMeta.shortLabel}
                    </span>
                    <span className="truncate text-[11px] font-semibold text-slate-100">
                      {h.title}
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-[10px] leading-relaxed text-slate-400">
                    {h.summary}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Empty Archetype Library Fallback */}
      {isEmptyLibrary ? (
        <div className="rounded-xl border border-[#38bdf8]/35 bg-[#161f2e]/85 p-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#38bdf8]">
            <Sparkles className="h-3.5 w-3.5" />
            <span>离线核心盟约攻略入口</span>
          </div>
          <div className="mt-2.5 space-y-1.5">
            {aliveCoreBonds.map((bond) => {
              const stackerIds = (
                banResult.bondSummaries[bond.bondId]?.stackerChessIds ?? []
              ).slice(0, 4);
              return (
                <div
                  key={bond.bondId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#243247] bg-[#0b0f17]/80 px-2.5 py-2"
                >
                  <span className="inline-flex min-w-0 items-center gap-1.5 truncate text-xs font-medium text-slate-100">
                    <BondIcon bond={bond} size="xs" />
                    {bond.name}
                  </span>
                  <div className="flex shrink-0 gap-1.5">
                    <button
                      type="button"
                      onClick={() => openGuide?.(bond.bondId)}
                      className="inline-flex items-center gap-1 rounded border border-[#38bdf8]/40 bg-[#38bdf8]/10 px-2 py-1 text-[10px] text-[#38bdf8] hover:bg-[#38bdf8]/20"
                    >
                      <BookOpen className="h-3 w-3" />
                      查看攻略
                    </button>
                    {stackerIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onImportStacking(stackerIds)}
                        className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-200 hover:bg-amber-500/20"
                      >
                        <Layers className="h-3 w-3" />
                        导入叠层核
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <>
          {/* Playable Archetype Cards (2-Axis Practical Rating) */}
          {recommendResult.playable.length === 0 ? (
            <div className="rounded-xl border border-[#243247] bg-[#161f2e]/85 p-3 text-center text-[11px] text-slate-400">
              当前 Ban 池或筛选条件下暂无可玩流派（可尝试开启「包含理论构筑」或查看下方被 Ban 阻塞流派的转阵建议）。
            </div>
          ) : (
            <div className="space-y-2.5">
              {recommendResult.playable.map((item) => {
                const badge = VERIFICATION_BADGE_MAP[item.verificationBadge];
                const formStyle = PRACTICAL_TIER_STYLE[item.practical.formation.tier];
                const ceilStyle = PRACTICAL_TIER_STYLE[item.practical.ceiling.tier];
                const isExpanded = Boolean(expandedDiag[item.card.archetypeId]);
                const stackingIds = item.card.stackingEngine.coreUnits.map((u) => u.charId);
                const mainCarryId =
                  item.card.terminalBreakdown?.nativeTerminals[0]?.charId ??
                  item.card.terminalCarries.mainCarries[0];

                return (
                  <div
                    key={item.card.archetypeId}
                    className="rounded-xl border border-[#243247] bg-[#161f2e]/90 p-3 transition hover:border-[#38bdf8]/45"
                  >
                    {/* Clickable Header -> Opens Illustrated ArchetypeGuideView */}
                    <button
                      type="button"
                      onClick={() => openGuide?.(item.card.archetypeId)}
                      className="flex w-full items-start justify-between gap-2 text-left"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="break-words text-xs font-bold text-slate-100 hover:text-[#38bdf8]">
                          {item.card.title}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px]">
                          <span className={`rounded border px-1.5 py-0.5 ${badge.className}`}>
                            {badge.label}
                          </span>
                          {item.score.guaranteedRetrievalHits > 0 && (
                            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">
                              必出检索×{item.score.guaranteedRetrievalHits}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* 2-Axis Side-by-Side Rating Pills (成型 & 上限) */}
                      <div className="flex shrink-0 items-center gap-1.5">
                        <div
                          className={`rounded-lg border px-2 py-1 text-center ${formStyle.pillClass}`}
                          title={item.practical.formation.summary}
                        >
                          <div className="text-[9px] leading-none opacity-85">成型</div>
                          <div className="mt-0.5 font-mono text-sm font-extrabold leading-none">
                            {item.practical.formation.tier}
                          </div>
                        </div>
                        <div
                          className={`rounded-lg border px-2 py-1 text-center ${ceilStyle.pillClass}`}
                          title={item.practical.ceiling.summary}
                        >
                          <div className="text-[9px] leading-none opacity-85">上限</div>
                          <div className="mt-0.5 font-mono text-sm font-extrabold leading-none">
                            {item.practical.ceiling.tier}
                          </div>
                        </div>
                      </div>
                    </button>

                    {/* Live Ban-Pool Practical Signal Chips */}
                    <div className="mt-2 flex flex-wrap gap-1 text-[10px]">
                      {item.practical.econPluginsAlive.length > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 text-emerald-200">
                          经济外挂：
                          {item.practical.econPluginsAlive
                            .map((b) => selectBondById(bundle, b)?.name ?? b)
                            .join('/')}
                        </span>
                      ) : (
                        <span className="rounded border border-red-500/40 bg-red-500/10 px-1.5 py-0.5 text-red-200">
                          远/奇/投全Ban
                        </span>
                      )}

                      {item.practical.universalStackersAlive.length > 0 && (
                        <span className="rounded border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 text-amber-200">
                          通用叠层：
                          {item.practical.universalStackersAlive
                            .slice(0, 3)
                            .map((u) => selectUnitById(bundle, u)?.name ?? u)
                            .join('/')}
                        </span>
                      )}

                      {item.practical.supportAmplifiersAlive.length > 0 && (
                        <span className="rounded border border-sky-500/35 bg-sky-500/10 px-1.5 py-0.5 text-sky-200">
                          辅助增幅：
                          {item.practical.supportAmplifiersAlive
                            .slice(0, 3)
                            .map((u) => selectUnitById(bundle, u)?.name ?? u)
                            .join('/')}
                        </span>
                      )}

                      {item.practical.universalStackersBanned.length > 0 && (
                        <span className="rounded border border-red-500/35 bg-red-950/30 px-1.5 py-0.5 text-red-300">
                          被Ban叠层：
                          {item.practical.universalStackersBanned
                            .slice(0, 2)
                            .map((u) => selectUnitById(bundle, u)?.name ?? u)
                            .join('/')}
                        </span>
                      )}
                    </div>

                    {/* Pregame Requirements */}
                    {item.card.pregameRequirements && item.card.pregameRequirements.length > 0 && (
                      <div className="mt-2 break-words rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-200">
                        局外预设：{item.card.pregameRequirements.join(' / ')}
                      </div>
                    )}

                    {/* Expandable 2-Axis Practical Diagnosis */}
                    <button
                      type="button"
                      onClick={() => toggleDiagnosis(item.card.archetypeId)}
                      className="mt-2 flex w-full items-center justify-between rounded-lg border border-[#243247] bg-[#0b0f17]/75 px-2.5 py-1.5 text-[10px] text-slate-300 hover:border-[#38bdf8]/50"
                    >
                      <span>
                        2 维实战诊断（成型 {item.practical.formation.score.toFixed(0)} · 上限{' '}
                        {item.practical.ceiling.score.toFixed(0)}）
                      </span>
                      {isExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>

                    {isExpanded && (
                      <div className="mt-2 space-y-2 rounded-lg border border-[#243247] bg-[#0b0f17]/85 p-2.5 text-[10px]">
                        <div>
                          <div className="font-semibold text-emerald-300">
                            成型难易度 ({item.practical.formation.tier} ·{' '}
                            {item.practical.formation.score.toFixed(1)})
                          </div>
                          <p className="mt-0.5 text-slate-300">
                            {item.practical.formation.summary}
                          </p>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {item.practical.formation.signals.map((sig, i) => (
                              <span
                                key={i}
                                title={sig.detail}
                                className={`rounded border px-1.5 py-0.5 ${getSignalClass(sig.kind)}`}
                              >
                                {sig.label}
                              </span>
                            ))}
                          </div>
                        </div>

                        <div className="border-t border-[#243247] pt-2">
                          <div className="font-semibold text-amber-300">
                            上限高度 ({item.practical.ceiling.tier} ·{' '}
                            {item.practical.ceiling.score.toFixed(1)})
                          </div>
                          <p className="mt-0.5 text-slate-300">
                            {item.practical.ceiling.summary}
                          </p>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {item.practical.ceiling.signals.map((sig, i) => (
                              <span
                                key={i}
                                title={sig.detail}
                                className={`rounded border px-1.5 py-0.5 ${getSignalClass(sig.kind)}`}
                              >
                                {sig.label}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Quick Actions */}
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => openGuide?.(item.card.archetypeId)}
                        className="inline-flex min-h-[30px] items-center gap-1 rounded border border-[#38bdf8]/50 bg-[#38bdf8]/15 px-2.5 py-1 text-[11px] font-semibold text-[#38bdf8] hover:bg-[#38bdf8]/25"
                      >
                        <BookOpen className="h-3 w-3" />
                        查看图文攻略
                      </button>
                      {stackingIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => onImportStacking(stackingIds)}
                          className="inline-flex min-h-[30px] items-center gap-1 rounded border border-amber-500/45 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-200 hover:bg-amber-500/20"
                        >
                          <Layers className="h-3 w-3" />
                          导入叠层
                        </button>
                      )}
                      {mainCarryId && (
                        <button
                          type="button"
                          onClick={() => onImportDps(mainCarryId)}
                          className="inline-flex min-h-[30px] items-center gap-1 rounded border border-rose-500/45 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-200 hover:bg-rose-500/20"
                        >
                          <Swords className="h-3 w-3" />
                          导入DPS
                        </button>
                      )}
                      {item.availablePivotTargets.map((pivotId) => {
                        const pivotTitle = selectArchetypeById(bundle, pivotId)?.title ?? pivotId;
                        return (
                          <button
                            key={pivotId}
                            type="button"
                            onClick={() => openGuide?.(pivotId)}
                            className="max-w-full truncate rounded border border-purple-500/40 bg-purple-500/10 px-2 py-1 text-[10px] text-purple-200 hover:bg-purple-500/20"
                          >
                            平转：{pivotTitle}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Blocked Archetypes Collapsible */}
          {recommendResult.blocked.length > 0 && (
            <div className="rounded-xl border border-red-500/30 bg-[#161f2e]/85">
              <button
                type="button"
                onClick={() => setShowBlocked((v) => !v)}
                className="flex w-full items-center justify-between px-3 py-2.5 text-xs font-semibold text-red-200"
              >
                <span className="flex items-center gap-1.5">
                  <ShieldAlert className="h-3.5 w-3.5 text-red-400" />
                  被 Ban 阻塞流派 ({recommendResult.blocked.length})
                </span>
                {showBlocked ? (
                  <ChevronUp className="h-4 w-4 text-slate-400" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-slate-400" />
                )}
              </button>

              {showBlocked && (
                <div className="space-y-2 border-t border-red-500/20 p-3">
                  {recommendResult.blocked.map((bItem) => (
                    <div
                      key={bItem.card.archetypeId}
                      className="rounded-lg border border-red-500/25 bg-[#0b0f17]/80 p-2.5 text-[11px]"
                    >
                      <button
                        type="button"
                        onClick={() => openGuide?.(bItem.card.archetypeId)}
                        className="font-semibold text-slate-200 hover:text-[#38bdf8]"
                      >
                        {bItem.card.title}
                      </button>
                      {bItem.missingBonds.length > 0 && (
                        <div className="mt-1 text-[10px] text-red-300">
                          缺失盟约：
                          {bItem.missingBonds
                            .map((id) => selectBondById(bundle, id)?.name ?? id)
                            .join('、')}
                        </div>
                      )}
                      {bItem.missingUnits.length > 0 && (
                        <div className="mt-0.5 text-[10px] text-red-300">
                          缺失干员：
                          {bItem.missingUnits
                            .map((id) => selectUnitById(bundle, id)?.name ?? id)
                            .join('、')}
                        </div>
                      )}
                      {bItem.availablePivotTargets.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {bItem.availablePivotTargets.map((pid) => {
                            const pivotTitle = selectArchetypeById(bundle, pid)?.title ?? pid;
                            return (
                              <button
                                key={pid}
                                type="button"
                                onClick={() => openGuide?.(pid)}
                                className="max-w-full truncate rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-200"
                              >
                                平滑转阵：{pivotTitle}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Optional On-Demand AI Deep Chat (Strictly 0 Network Calls when API Key is Empty) */}
      <div className="rounded-xl border border-[#243247] bg-[#0b0f17]/90 p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2 text-xs">
            <ShieldCheck
              className={`h-4 w-4 shrink-0 ${aiEnabled ? 'text-amber-400' : 'text-emerald-400'}`}
            />
            <span className="truncate font-medium text-slate-200">
              {aiEnabled ? `AI 启发式深聊就绪 (${aiConfig.model})` : '未配置 Key 时全程零外网请求'}
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenAiSettings}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#243247] bg-[#161f2e] px-2 py-1 text-[11px] text-slate-300 hover:border-[#38bdf8]/60 hover:text-[#38bdf8]"
          >
            <Settings className="h-3 w-3" />
            {aiEnabled ? '设置' : '配置 API Key'}
          </button>
        </div>

        {aiEnabled && (
          <div className="mt-2.5 space-y-2 border-t border-[#243247] pt-2.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1 text-[10px] text-slate-400">
                <MessageSquare className="h-3 w-3 text-[#38bdf8]" />
                附带 Ban 过滤经验库摘要（仅点击发送触发）
              </span>
              <button
                type="button"
                onClick={() => setShowContextPreview((v) => !v)}
                className="text-[10px] text-[#38bdf8] hover:underline"
              >
                {showContextPreview ? '隐藏摘要JSON' : '预览摘要JSON'}
              </button>
            </div>

            {showContextPreview && (
              <pre className="max-h-40 overflow-auto rounded border border-[#243247] bg-[#111827] p-2 font-mono text-[9px] text-slate-300">
                {JSON.stringify(packedContext, null, 2)}
              </pre>
            )}

            {/* 2 One-Click Heuristic Prompt Buttons */}
            <div className="grid grid-cols-1 gap-1.5">
              {QUICK_AI_HEURISTIC_PROMPTS.map((qp) => (
                <button
                  key={qp.id}
                  type="button"
                  disabled={chatLoading}
                  onClick={() => {
                    setChatQuestion(qp.prompt);
                    setQuickCategory(qp.category);
                    void handleSendChat(qp.prompt);
                  }}
                  className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-left text-[11px] font-medium text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-45"
                >
                  {qp.label}
                </button>
              ))}
            </div>

            <textarea
              rows={2}
              value={chatQuestion}
              onChange={(e) => setChatQuestion(e.target.value)}
              placeholder="输入想追问的运营/外借叠层/变阵问题..."
              className="w-full rounded-lg border border-[#243247] bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#38bdf8] focus:outline-none"
            />

            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={chatLoading || !chatQuestion.trim()}
                onClick={() => void handleSendChat()}
                className="inline-flex min-h-[34px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#38bdf8] px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-sky-300 disabled:opacity-40"
              >
                {chatLoading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    思考中...
                  </>
                ) : (
                  <>
                    <Send className="h-3.5 w-3.5" />
                    发送提问
                  </>
                )}
              </button>
              {chatLoading && (
                <button
                  type="button"
                  onClick={handleAbortChat}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/15 px-3 text-xs text-red-200"
                >
                  <Square className="h-3 w-3" />
                  取消
                </button>
              )}
            </div>

            {chatError && (
              <div className="rounded border border-red-500/40 bg-red-500/10 p-2 text-[11px] text-red-200">
                {chatError}
              </div>
            )}

            {chatReply && (
              <div className="space-y-2 rounded-lg border border-[#243247] bg-[#111827] p-2.5">
                <div className="whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-200">
                  {chatReply}
                </div>

                <div className="flex items-center justify-end border-t border-[#243247] pt-2">
                  <button
                    type="button"
                    onClick={openQuickSaveForm}
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-500/45 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/25"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" />
                    收录为本地经验
                  </button>
                </div>

                {showQuickSave && (
                  <div className="space-y-2 rounded-lg border border-emerald-500/35 bg-[#0b0f17] p-2.5">
                    <div className="text-[11px] font-semibold text-emerald-300">
                      保存此回答到本地经验库
                    </div>
                    <input
                      type="text"
                      value={quickTitle}
                      onChange={(e) => setQuickTitle(e.target.value)}
                      placeholder="经验标题"
                      className="w-full rounded border border-[#243247] bg-[#161f2e] px-2 py-1 text-xs text-slate-100 focus:border-[#38bdf8] focus:outline-none"
                    />
                    <select
                      value={quickCategory}
                      onChange={(e) => setQuickCategory(e.target.value as HeuristicCategory)}
                      className="w-full rounded border border-[#243247] bg-[#161f2e] px-2 py-1 text-xs text-slate-100 focus:border-[#38bdf8] focus:outline-none"
                    >
                      {HEURISTIC_CATEGORY_LIST.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={quickSummary}
                      onChange={(e) => setQuickSummary(e.target.value)}
                      placeholder="一句话摘要"
                      className="w-full rounded border border-[#243247] bg-[#161f2e] px-2 py-1 text-xs text-slate-100 focus:border-[#38bdf8] focus:outline-none"
                    />
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setShowQuickSave(false)}
                        className="rounded px-2 py-1 text-[11px] text-slate-400 hover:text-white"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveQuickHeuristic}
                        className="rounded bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-emerald-400"
                      >
                        保存经验
                      </button>
                    </div>
                  </div>
                )}

                {quickSavedNotice && (
                  <div className="rounded border border-emerald-500/40 bg-emerald-500/10 p-2 text-[10px] text-emerald-200">
                    {quickSavedNotice}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
