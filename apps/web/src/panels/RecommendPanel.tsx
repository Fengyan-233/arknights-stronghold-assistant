import { useEffect, useMemo, useRef, useState } from 'react';
import { packDeterministicContext } from '@weishu/core-engine';
import {
  ChevronDown,
  ChevronUp,
  GitBranch,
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
import type { RecommendPanelProps } from './contracts';
import {
  selectArchetypeById,
  selectBondById,
  selectCoreBonds,
  selectUnitById,
} from '../store/selectors';
import {
  buildChatCompletionsUrl,
  isValidHttpUrl,
  SCORE_DIMENSIONS,
  VERIFICATION_BADGE_MAP,
} from './recommendHelpers';

export function RecommendPanel({
  bundle,
  banResult,
  recommendResult,
  includeTheorycrafted,
  aiConfig,
  onToggleIncludeTheorycrafted,
  onOpenMindmap,
  onImportStacking,
  onImportDps,
  onOpenAiSettings,
}: RecommendPanelProps) {
  const aiEnabled = aiConfig.apiKey.trim().length > 0;
  const [expandedScores, setExpandedScores] = useState<Record<string, boolean>>({});
  const [showBlocked, setShowBlocked] = useState(false);

  // Optional AI deep chat state
  const [showContextPreview, setShowContextPreview] = useState(false);
  const [chatQuestion, setChatQuestion] = useState('');
  const [chatReply, setChatReply] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatLoading, setChatLoading] = useState(false);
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

  const packedContext = useMemo(
    () =>
      packDeterministicContext({
        bundle,
        recommendations: recommendResult,
      }),
    [bundle, recommendResult],
  );

  const toggleScoreBreakdown = (id: string) => {
    setExpandedScores((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleSendChat = async () => {
    // Hard offline safety gate: never fetch when API key is empty or URL is invalid
    const apiKey = aiConfig.apiKey.trim();
    if (!apiKey || !chatQuestion.trim()) return;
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
                '你是《明日方舟：卫戍协议·规程》战术顾问。严格依据以下本地确定性推演摘要回答，不要编造被Ban干员或未出现的数据。\n' +
                JSON.stringify(packedContext),
            },
            {
              role: 'user',
              content: chatQuestion.trim(),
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

  const isEmptyLibrary = bundle.archetypes.length === 0;

  return (
    <div className="space-y-3">
      {/* Governance Filter Toolbar + Counts */}
      <div className="rounded-xl border border-[#243247] bg-[#161f2e]/85 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-200">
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

        {/* Badge legend */}
        <div className="mt-2 flex flex-wrap gap-1.5 text-[10px]">
          {(['verified', 'needs_review', 'theorycrafted'] as const).map((status) => (
            <span
              key={status}
              className={`rounded border px-1.5 py-0.5 ${VERIFICATION_BADGE_MAP[status].className}`}
            >
              {VERIFICATION_BADGE_MAP[status].label}
            </span>
          ))}
        </div>

        <div className="mt-2.5 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg border border-[#243247] bg-[#0b0f17] p-2">
            <div className="text-[10px] text-slate-400">本局可玩</div>
            <div className="font-mono text-base font-bold text-emerald-300">
              {recommendResult.playable.length}
            </div>
          </div>
          <div className="rounded-lg border border-[#243247] bg-[#0b0f17] p-2">
            <div className="text-[10px] text-slate-400">核心被Ban</div>
            <div className="font-mono text-base font-bold text-red-300">
              {recommendResult.blocked.length}
            </div>
          </div>
          <div className="rounded-lg border border-[#243247] bg-[#0b0f17] p-2">
            <div className="text-[10px] text-slate-400">已过滤</div>
            <div className="font-mono text-base font-bold text-slate-400">
              {recommendResult.filteredOut.length}
            </div>
          </div>
        </div>
      </div>

      {/* Empty Archetype Library Fallback (M2 Offline Preview) */}
      {isEmptyLibrary ? (
        <div className="rounded-xl border border-[#38bdf8]/35 bg-[#161f2e]/85 p-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#38bdf8]">
            <Sparkles className="h-3.5 w-3.5" />
            <span>当前为 M2 离线内核预览</span>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
            M3 社区攻略流水线尚未灌入正式流派卡。以下按本局存活的核心盟约提供思维导图与叠层核速通入口：
          </p>
          <div className="mt-2.5 space-y-1.5">
            {aliveCoreBonds.length === 0 ? (
              <p className="py-2 text-center text-[11px] text-slate-500">
                当前核心盟约已全部被 Ban，可尝试在顶部重置 Ban 池。
              </p>
            ) : (
              aliveCoreBonds.map((bond) => {
                const stackerIds = (
                  banResult.bondSummaries[bond.bondId]?.stackerChessIds ?? []
                ).slice(0, 4);
                return (
                  <div
                    key={bond.bondId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#243247] bg-[#0b0f17]/80 px-2.5 py-2"
                  >
                    <span className="min-w-0 truncate text-xs font-medium text-slate-100">
                      {bond.name}
                    </span>
                    <div className="flex shrink-0 gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenMindmap(bond.bondId)}
                        className="inline-flex items-center gap-1 rounded border border-[#38bdf8]/40 bg-[#38bdf8]/10 px-2 py-1 text-[10px] text-[#38bdf8] hover:bg-[#38bdf8]/20"
                      >
                        <GitBranch className="h-3 w-3" />
                        思维导图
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
              })
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Playable Archetype Cards */}
          {recommendResult.playable.length === 0 ? (
            <div className="rounded-xl border border-[#243247] bg-[#161f2e]/85 p-3 text-center text-[11px] text-slate-400">
              当前 Ban 池或筛选条件下暂无可玩流派（可尝试开启「包含理论构筑」或查看下方被 Ban 阻塞流派的转阵建议）。
            </div>
          ) : (
          <div className="space-y-2">
            {recommendResult.playable.map((item) => {
              const badge = VERIFICATION_BADGE_MAP[item.verificationBadge];
              const isExpanded = Boolean(expandedScores[item.card.archetypeId]);
              const stackingIds = item.card.stackingEngine.coreUnits.map((u) => u.charId);
              const mainCarryId = item.card.terminalCarries.mainCarries[0];

              return (
                <div
                  key={item.card.archetypeId}
                  className="rounded-xl border border-[#243247] bg-[#161f2e]/85 p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-slate-100">
                        {item.card.title}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px]">
                        <span className={`rounded border px-1.5 py-0.5 ${badge.className}`}>
                          {badge.label}
                        </span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                          必出检索 {item.score.guaranteedRetrievalHits}
                        </span>
                        {item.score.matchedFavorableBans.length > 0 && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">
                            利好Ban: {item.score.matchedFavorableBans.length}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-mono text-lg font-bold text-[#f59e0b]">
                        {item.score.finalScore.toFixed(1)}
                      </div>
                      <div className="text-[9px] text-slate-500">满分 100</div>
                    </div>
                  </div>

                  {/* Pregame Requirements */}
                  {item.card.pregameRequirements && item.card.pregameRequirements.length > 0 && (
                    <div className="mt-2 break-words rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-200">
                      局外预设：{item.card.pregameRequirements.join(' / ')}
                    </div>
                  )}

                  {/* Warnings */}
                  {item.warnings.length > 0 && (
                    <div className="mt-1.5 space-y-0.5 text-[10px] text-slate-400">
                      {item.warnings.map((w, i) => (
                        <div key={i}>• {w}</div>
                      ))}
                    </div>
                  )}

                  {/* 5-Dimension Score Breakdown Toggle */}
                  <button
                    type="button"
                    onClick={() => toggleScoreBreakdown(item.card.archetypeId)}
                    className="mt-2 flex w-full items-center justify-between rounded-lg border border-[#243247] bg-[#0b0f17]/75 px-2.5 py-1.5 text-[10px] text-slate-300 hover:border-[#38bdf8]/50"
                  >
                    <span>
                      5 维透明打分详情（治理系数 ×{item.score.governanceMultiplier.toFixed(2)}）
                    </span>
                    {isExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>

                  {isExpanded && (
                    <div className="mt-2 space-y-1.5 rounded-lg border border-[#243247] bg-[#0b0f17]/80 p-2.5">
                      {SCORE_DIMENSIONS.map((dim) => {
                        const val = item.score[dim.key];
                        return (
                          <div key={dim.key} className="space-y-0.5">
                            <div className="flex items-center justify-between text-[10px]">
                              <span className="text-slate-300">
                                {dim.label} ({dim.weightLabel})
                              </span>
                              <span className="font-mono text-slate-200">{val.toFixed(1)}</span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                              <div
                                style={{ width: `${Math.max(0, Math.min(100, val))}%` }}
                                className={`h-full rounded-full ${dim.barClass}`}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Quick Actions */}
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenMindmap(item.card.archetypeId)}
                      className="inline-flex min-h-[30px] items-center gap-1 rounded border border-[#38bdf8]/45 bg-[#38bdf8]/10 px-2 py-1 text-[11px] text-[#38bdf8] hover:bg-[#38bdf8]/20"
                    >
                      <GitBranch className="h-3 w-3" />
                      切入思维导图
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
                          onClick={() => onOpenMindmap(pivotId)}
                          className="max-w-full truncate rounded border border-purple-500/40 bg-purple-500/10 px-2 py-1 text-[10px] text-purple-200 hover:bg-purple-500/20"
                        >
                          转阵：{pivotTitle}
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
                      <div className="font-semibold text-slate-200">{bItem.card.title}</div>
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
                                onClick={() => onOpenMindmap(pid)}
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

      {/* Optional On-Demand AI Deep Chat (Strictly Offline when API Key is Empty) */}
      <div className="rounded-xl border border-[#243247] bg-[#0b0f17]/90 p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2 text-xs">
            <ShieldCheck
              className={`h-4 w-4 shrink-0 ${aiEnabled ? 'text-amber-400' : 'text-emerald-400'}`}
            />
            <span className="truncate font-medium text-slate-200">
              {aiEnabled ? `按需深聊已就绪 (${aiConfig.model})` : '未配置 Key 时全程零外网请求'}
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
                仅点击发送时附带 ≤2.5K 确定性摘要请求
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

            <textarea
              rows={2}
              value={chatQuestion}
              onChange={(e) => setChatQuestion(e.target.value)}
              placeholder="输入想追问的运营/转阵问题..."
              className="w-full rounded-lg border border-[#243247] bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#38bdf8] focus:outline-none"
            />

            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={chatLoading || !chatQuestion.trim()}
                onClick={handleSendChat}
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
              <div className="whitespace-pre-wrap break-words rounded-lg border border-[#243247] bg-[#111827] p-2.5 text-xs leading-relaxed text-slate-200">
                {chatReply}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

