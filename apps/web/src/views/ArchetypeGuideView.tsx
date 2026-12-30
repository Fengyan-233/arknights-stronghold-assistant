import { useEffect, useMemo, useRef, useState } from 'react';
import { packDeterministicContext, recallHeuristics } from '@weishu/core-engine';
import type {
  ArchetypeCard,
  BanSimulationResult,
  BondDef,
  BorrowedStackerGuideEntry,
  HeuristicCategory,
  RecommendResult,
  RecommendedArchetypeResult,
  StackerGuideEntry,
  StageBoardPlan,
  StageBoardUnitSlot,
  StrongholdBundle,
  TacticalHeuristic,
  TerminalGuideEntry,
  TransferTerminalGuideEntry,
} from '@weishu/shared-types';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookmarkPlus,
  BookOpen,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  GitBranch,
  Grid2x2,
  Layers,
  Loader2,
  Network,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Swords,
  TrendingUp,
} from 'lucide-react';
import { BondFormulaBox } from '../components/BondFormulaBox';
import { BondIcon, UnitAvatar } from '../components/EntityIcons';
import type { AiConfig, GraphMode, SelectedEntity } from '../panels/contracts';
import {
  buildChatCompletionsUrl,
  createUserHeuristicId,
  HEURISTIC_CATEGORY_LIST,
  HEURISTIC_CATEGORY_MAP,
  HEURISTIC_STAGE_LABELS,
  isValidHttpUrl,
  PRACTICAL_TIER_STYLE,
  VERIFICATION_BADGE_MAP,
} from '../panels/recommendHelpers';
import {
  selectArchetypeById,
  selectBondById,
  selectCoreBonds,
  selectEquipById,
  selectIsomerEquip,
  selectTransferEquipsByBond,
  selectUnitById,
} from '../store/selectors';

export interface ArchetypeGuideViewProps {
  bundle: StrongholdBundle;
  banResult: BanSimulationResult;
  recommendResult: RecommendResult;
  focusId: string | null;
  userHeuristics: TacticalHeuristic[];
  aiConfig: AiConfig;
  onChangeGraphMode: (mode: GraphMode) => void;
  onSelectFocus: (focusId: string | null) => void;
  onSelectEntity: (entity: SelectedEntity | null) => void;
  onImportStackingPreset: (unitIds: string[]) => void;
  onImportDpsPreset: (charId: string) => void;
  onOpenHeuristicsDrawer: () => void;
  onAddUserHeuristic: (h: TacticalHeuristic) => void;
  onOpenAiSettings: () => void;
}

type StageTabKey = 'midGame' | 'lateGame' | 'bossFight' | 'all';

const RANK_PILL_MAP: Record<
  'normal' | 'elite' | 'either',
  { label: string; className: string }
> = {
  normal: {
    label: '留白',
    className: 'border-sky-400/50 bg-sky-500/15 text-sky-200',
  },
  elite: {
    label: '精锐',
    className: 'border-amber-400/55 bg-amber-500/20 text-amber-200',
  },
  either: {
    label: '白/金皆可',
    className: 'border-slate-600/60 bg-slate-800/70 text-slate-300',
  },
};

const TOPOLOGY_LABEL_MAP: Record<'front_of' | 'back_of' | 'around_8', string> = {
  front_of: '站于身前 →',
  back_of: '站于身后 →',
  around_8: '周围8格 →',
};

function isUnitAlive(banResult: BanSimulationResult, id: string): boolean {
  if (banResult.unitStatuses[id]?.alive === true) return true;
  return (
    banResult.aliveUnitCharIds.includes(id) ||
    banResult.aliveUnitChessIds.includes(id)
  );
}

function getSignalChipClass(kind: 'positive' | 'neutral' | 'negative' | 'banned'): string {
  switch (kind) {
    case 'positive':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200';
    case 'banned':
      return 'border-red-500/45 bg-red-500/15 text-red-200';
    case 'negative':
      return 'border-amber-500/45 bg-amber-500/15 text-amber-200';
    default:
      return 'border-[#243247] bg-[#0b0f17]/80 text-slate-300';
  }
}

function deriveFallbackStageDrafting(
  bundle: StrongholdBundle,
  card: ArchetypeCard,
): {
  midGame: StageBoardPlan;
  lateGame: StageBoardPlan;
  bossFight: StageBoardPlan;
} {
  const diySlots: StageBoardUnitSlot[] = card.startupAndEconomy.recommendedDiyUnits.map((id) => ({
    charId: id,
    preferRank: 'either',
    note: '推荐局外 DIY / 前中期过渡核心',
  }));
  const coreStackSlots: StageBoardUnitSlot[] = card.stackingEngine.coreUnits.map((u) => ({
    charId: u.charId,
    preferRank: u.preferRank,
    note: u.note ?? `叠层引擎 (${u.role})`,
  }));
  const mainCarrySlots: StageBoardUnitSlot[] = card.terminalCarries.mainCarries.map((id) => ({
    charId: id,
    preferRank: 'elite',
    note: '终局主力输出终端',
  }));
  const subCarrySlots: StageBoardUnitSlot[] = card.terminalCarries.subCarries.map((id) => ({
    charId: id,
    preferRank: 'either',
    note: '终局副核 / 功能辅助',
  }));

  const transitionModules = (card.reusedTransitionModuleIds ?? [])
    .map((mid) => bundle.transitionModules?.find((m) => m.moduleId === mid))
    .filter((m): m is NonNullable<typeof m> => Boolean(m));
  const transitionSlots: StageBoardUnitSlot[] = transitionModules.flatMap((mod) =>
    mod.coreUnits.map((cu) => ({
      charId: cu.charId,
      preferRank: 'either' as const,
      note: `[${mod.name}] ${cu.note}`,
    })),
  );

  return {
    midGame: {
      summary: card.startupAndEconomy.earlyTransition || '道中稳血攒钱并启动基础叠层框架。',
      onBoard: transitionSlots.length > 0 ? transitionSlots.slice(0, 5) : diySlots.slice(0, 4),
      onBench: coreStackSlots.slice(0, 4),
      keyEquips: card.transferAndRetrieval.keyFusions.slice(0, 2),
    },
    lateGame: {
      summary: '高本补齐叠层增幅与关键检索链，逐步换入主力终端。',
      onBoard: [...coreStackSlots.slice(0, 4), ...mainCarrySlots.slice(0, 2)],
      onBench: subCarrySlots.slice(0, 3),
      keyEquips: card.transferAndRetrieval.transfers.map((t) => t.equipId),
    },
    bossFight: {
      summary: 'Boss 决战卸下纯经济组件，上满终局输出与决战对策干员。',
      onBoard: [...mainCarrySlots, ...subCarrySlots.slice(0, 3)],
      onBench: coreStackSlots.filter((s) => s.preferRank === 'normal').slice(0, 3),
      keyEquips: card.transferAndRetrieval.keyFusions,
    },
  };
}

function deriveFallbackStackingBreakdown(
  bundle: StrongholdBundle,
  card: ArchetypeCard,
): {
  nativeStackers: StackerGuideEntry[];
  supportAmplifiers: StackerGuideEntry[];
  borrowedStackers: BorrowedStackerGuideEntry[];
} {
  const primarySet = new Set([
    ...card.banConstraints.mustAliveBonds,
    ...card.stackingEngine.primaryBonds,
  ]);
  const nativeStackers: StackerGuideEntry[] = [];
  const supportAmplifiers: StackerGuideEntry[] = [];
  const borrowedStackers: BorrowedStackerGuideEntry[] = [];

  for (const cu of card.stackingEngine.coreUnits) {
    const unit = selectUnitById(bundle, cu.charId);
    const sharesPrimary = unit ? unit.bondIds.some((b) => primarySet.has(b)) : true;
    if (cu.role !== 'stacker') {
      supportAmplifiers.push({
        charId: cu.charId,
        preferRank: cu.preferRank,
        role: cu.role,
        mechanism: cu.note ?? `提供 ${cu.role} 叠层增幅/突破上限`,
      });
    } else if (sharesPrimary) {
      nativeStackers.push({
        charId: cu.charId,
        preferRank: cu.preferRank,
        role: cu.role,
        mechanism: cu.note ?? '本家核心叠层干员',
      });
    } else {
      borrowedStackers.push({
        charId: cu.charId,
        preferRank: cu.preferRank,
        role: cu.role,
        mechanism: cu.note ?? '跨阵营外借叠层组件',
        borrowWindow: '道中至后期过渡期',
        replaceNote: '终局叠层成型后按需替换为高上限决战终端',
      });
    }
  }

  return { nativeStackers, supportAmplifiers, borrowedStackers };
}

function deriveFallbackTerminalBreakdown(
  card: ArchetypeCard,
): {
  nativeTerminals: TerminalGuideEntry[];
  transferTerminals: TransferTerminalGuideEntry[];
} {
  const transferCarrySet = new Set(
    card.transferAndRetrieval.transfers.map((t) => t.carrierCharId),
  );
  const nativeTerminals: TerminalGuideEntry[] = [];

  for (const charId of card.terminalCarries.mainCarries) {
    if (transferCarrySet.has(charId)) continue;
    const subs = card.terminalCarries.substitutes[charId];
    nativeTerminals.push({
      charId,
      preferRank: 'elite',
      role: '本家主C',
      note:
        subs && subs.length > 0
          ? `本家终局主核（下位替代：${subs.join(' / ')}）`
          : '本家终局主力输出终端',
    });
  }
  for (const charId of card.terminalCarries.subCarries) {
    if (transferCarrySet.has(charId)) continue;
    nativeTerminals.push({
      charId,
      preferRank: 'either',
      role: '本家副C / 辅助',
      note: '提供补伤、控场或关键决战功能',
    });
  }

  const transferTerminals: TransferTerminalGuideEntry[] = card.transferAndRetrieval.transfers.map(
    (t) => ({
      charId: t.carrierCharId,
      preferRank: 'elite',
      role: '转职终局终端',
      equipId: t.equipId,
      targetBondId: t.targetBondId,
      requiresIsomer: true,
      note: '携带变形同构体与对应转职装备，继承高叠层盟约面板。',
    }),
  );

  return { nativeTerminals, transferTerminals };
}

export function ArchetypeGuideView({
  bundle,
  banResult,
  recommendResult,
  focusId,
  userHeuristics,
  aiConfig,
  onChangeGraphMode,
  onSelectFocus,
  onSelectEntity,
  onImportStackingPreset,
  onImportDpsPreset,
  onOpenHeuristicsDrawer,
  onAddUserHeuristic,
  onOpenAiSettings,
}: ArchetypeGuideViewProps) {
  const [stageTab, setStageTab] = useState<StageTabKey>('midGame');
  const [showPrimaryFormulas, setShowPrimaryFormulas] = useState<boolean>(false);

  // Optional on-demand AI diagnosis inside guide (0 network calls unless API key set & button clicked)
  const aiEnabled = aiConfig.apiKey.trim().length > 0;
  const [aiLoading, setAiLoading] = useState(false);
  const [aiReply, setAiReply] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [savingAiDraft, setSavingAiDraft] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftCategory, setDraftCategory] = useState<HeuristicCategory>('borrowed_stacker');
  const [draftSummary, setDraftSummary] = useState('');
  const [draftSavedMsg, setDraftSavedMsg] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  // Reset AI reply when switching guide focus
  useEffect(() => {
    abortRef.current?.abort();
    setAiReply(null);
    setAiError(null);
    setSavingAiDraft(false);
    setDraftSavedMsg(null);
  }, [focusId]);

  // Resolve target: either explicit archetype, explicit bond, or fallback to top playable archetype
  const resolvedFocus = useMemo<
    | { kind: 'archetype'; card: ArchetypeCard; rec?: RecommendedArchetypeResult }
    | { kind: 'bond'; bond: BondDef }
    | null
  >(() => {
    const allRecs = [...recommendResult.playable, ...recommendResult.blocked];
    if (focusId) {
      const arch = selectArchetypeById(bundle, focusId);
      if (arch) {
        const rec = allRecs.find((r) => r.card.archetypeId === arch.archetypeId);
        return { kind: 'archetype', card: arch, rec };
      }
      const bond = selectBondById(bundle, focusId);
      if (bond) {
        return { kind: 'bond', bond };
      }
    }
    const topRec = recommendResult.playable[0] ?? recommendResult.blocked[0];
    if (topRec) {
      return { kind: 'archetype', card: topRec.card, rec: topRec };
    }
    if (bundle.archetypes[0]) {
      return { kind: 'archetype', card: bundle.archetypes[0] };
    }
    const firstCore = selectCoreBonds(bundle)[0];
    if (firstCore) {
      return { kind: 'bond', bond: firstCore };
    }
    return null;
  }, [bundle, focusId, recommendResult]);

  const coreBonds = useMemo(() => selectCoreBonds(bundle), [bundle]);
  const isomerEquip = useMemo(() => selectIsomerEquip(bundle), [bundle]);
  const transferEquipsByBond = useMemo(() => selectTransferEquipsByBond(bundle), [bundle]);

  // Offline heuristic recall for the currently displayed guide
  const recalled = useMemo(() => {
    if (!resolvedFocus) {
      return recallHeuristics({ bundle, banResult, userHeuristics, maxResults: 8 });
    }
    if (resolvedFocus.kind === 'archetype') {
      return recallHeuristics({
        bundle,
        banResult,
        archetypeId: resolvedFocus.card.archetypeId,
        userHeuristics,
        maxResults: 12,
      });
    }
    return recallHeuristics({
      bundle,
      banResult,
      focusBondIds: [resolvedFocus.bond.bondId],
      userHeuristics,
      maxResults: 12,
    });
  }, [bundle, banResult, resolvedFocus, userHeuristics]);

  const handleRunGuideAiDiagnosis = async (card: ArchetypeCard) => {
    const apiKey = aiConfig.apiKey.trim();
    if (!apiKey) return;
    if (!isValidHttpUrl(aiConfig.baseUrl)) {
      setAiError('请先在 AI 设置中配置有效的 Base URL (http:// 或 https://)。');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setAiLoading(true);
    setAiError(null);
    setAiReply(null);
    setSavingAiDraft(false);
    setDraftSavedMsg(null);

    try {
      const context = packDeterministicContext({
        bundle,
        recommendations: recommendResult,
        heuristics: recalled.heuristics,
        userHeuristics,
      });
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
                '你是《明日方舟：卫戍协议·规程》实战战术教练。严格基于以下本地确定性 Ban 池与经验库摘要回答，严禁编造已被 Ban 的干员或不存在的装备。\n' +
                JSON.stringify(context),
            },
            {
              role: 'user',
              content: `请针对流派「${card.title}」(${card.archetypeId})在当前 Ban 池下做一次实战变阵与外挂诊断：1) 道中可外借的跨阵营叠层手与站位对准；2) 经济插件位(远见/奇迹/投资人)最优选择；3) 需警惕的 Ban 位断链或平转时机。`,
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
      setAiReply(content || '模型返回了空内容。');
    } catch (err) {
      if ((err as { name?: string }).name === 'AbortError') {
        setAiError('已取消本次诊断请求。');
      } else {
        setAiError(err instanceof Error ? err.message : '请求失败，请检查网络或 API 配置。');
      }
    } finally {
      setAiLoading(false);
    }
  };

  const openSaveAiHeuristic = (card: ArchetypeCard) => {
    if (!aiReply) return;
    const firstLine =
      aiReply
        .split('\n')
        .map((l) => l.replace(/^#+\s*|\*\*/g, '').trim())
        .find((l) => l.length > 4) ?? `${card.title} 变阵与外挂笔记`;
    setDraftTitle(`${card.title}：${firstLine.slice(0, 26)}`);
    setDraftCategory('borrowed_stacker');
    setDraftSummary(firstLine.slice(0, 80));
    setSavingAiDraft(true);
    setDraftSavedMsg(null);
  };

  const handleSaveAiHeuristic = (card: ArchetypeCard) => {
    if (!aiReply || !draftTitle.trim() || !draftSummary.trim()) return;
    onAddUserHeuristic({
      id: createUserHeuristicId('ai'),
      category: draftCategory,
      title: draftTitle.trim(),
      summary: draftSummary.trim(),
      detail: aiReply,
      requiredAliveUnits: [],
      requiredAliveBonds: [...card.banConstraints.mustAliveBonds],
      relatedUnitIds: card.stackingEngine.coreUnits.slice(0, 4).map((u) => u.charId),
      relatedBondIds: [...card.stackingEngine.primaryBonds],
      applicableArchetypeIds: [card.archetypeId],
      stage: 'any',
      origin: 'ai_discovered',
      verified: false,
      sourceNote: `AI 诊断收录 (${aiConfig.model})`,
    });
    setSavingAiDraft(false);
    setDraftSavedMsg('已收录到本地经验库（localStorage），可在经验库中编辑或导出 YAML。');
  };

  const currentSelectValue =
    resolvedFocus?.kind === 'archetype'
      ? resolvedFocus.card.archetypeId
      : resolvedFocus?.kind === 'bond'
        ? resolvedFocus.bond.bondId
        : '';

  const renderUnitSlotCard = (
    slot: {
      charId: string;
      preferRank?: 'normal' | 'elite' | 'either';
      role?: string;
      note?: string;
      mechanism?: string;
      borrowWindow?: string;
      replaceNote?: string;
    },
    idx: number,
  ) => {
    const unit = selectUnitById(bundle, slot.charId);
    const banned = !isUnitAlive(banResult, slot.charId);
    const rankInfo = slot.preferRank ? RANK_PILL_MAP[slot.preferRank] : null;

    return (
      <button
        key={`${slot.charId}_${idx}`}
        type="button"
        onClick={() =>
          onSelectEntity({
            kind: 'unit',
            id: unit?.chessId ?? slot.charId,
          })
        }
        className={`flex w-full items-start gap-3 rounded-xl border p-2.5 text-left transition ${
          banned
            ? 'border-red-500/45 bg-red-950/20 hover:border-red-400/70'
            : 'border-[#243247] bg-[#0b0f17]/85 hover:border-[#38bdf8]/60 hover:bg-[#111827]'
        }`}
      >
        {unit ? (
          <UnitAvatar
            unit={unit}
            bundle={bundle}
            size="sm"
            banned={banned}
            showCoreBadges
            showTierTag
            className="mt-0.5"
          />
        ) : (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#243247] bg-slate-800 text-[10px] text-slate-300">
            ?
          </div>
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`text-xs font-bold ${
                banned ? 'text-red-300 line-through' : 'text-slate-100'
              }`}
            >
              {unit?.name ?? slot.charId}
            </span>
            {unit && (
              <span className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[10px] text-slate-400">
                {unit.tier}阶
              </span>
            )}
            {rankInfo && (
              <span className={`rounded border px-1.5 py-0.5 text-[10px] ${rankInfo.className}`}>
                {rankInfo.label}
              </span>
            )}
            {slot.role && (
              <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] text-indigo-200">
                {slot.role}
              </span>
            )}
            {banned && (
              <span className="rounded border border-red-500/50 bg-red-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-red-200">
                本局被Ban
              </span>
            )}
          </div>
          {(slot.mechanism || slot.note) && (
            <p className="break-words text-xs leading-relaxed text-slate-300">
              {slot.mechanism ?? slot.note}
            </p>
          )}
          {slot.mechanism && slot.note && (
            <p className="break-words text-[11px] leading-relaxed text-slate-400">{slot.note}</p>
          )}
          {slot.borrowWindow && (
            <div className="flex flex-wrap gap-1.5 pt-0.5 text-[11px]">
              <span className="rounded border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 text-amber-200">
                借用窗口：{slot.borrowWindow}
              </span>
              {slot.replaceNote && (
                <span className="rounded border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 text-slate-300">
                  替换时机：{slot.replaceNote}
                </span>
              )}
            </div>
          )}
        </div>
      </button>
    );
  };

  return (
    <div className="flex h-full w-full flex-col bg-[#0b0f17] text-slate-100">
      {/* Sticky Top Mode Switcher & Archetype Quick-Switcher */}
      <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 border-b border-[#243247] bg-[#111827]/95 px-3 py-2.5 backdrop-blur-md sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          {/* 3-Mode Pill Switcher */}
          <div className="inline-flex rounded-lg border border-[#243247] bg-[#0b0f17] p-0.5">
            <button
              type="button"
              onClick={() => onChangeGraphMode('network')}
              className="inline-flex min-h-[30px] items-center gap-1 rounded-md px-2.5 py-1 text-xs text-slate-300 transition hover:bg-slate-800 hover:text-white"
            >
              <Network className="h-3.5 w-3.5" />
              关系网络
            </button>
            <button
              type="button"
              onClick={() => onChangeGraphMode('matrix')}
              className="inline-flex min-h-[30px] items-center gap-1 rounded-md px-2.5 py-1 text-xs text-slate-300 transition hover:bg-slate-800 hover:text-white"
            >
              <Grid2x2 className="h-3.5 w-3.5" />
              阵营矩阵
            </button>
            <button
              type="button"
              onClick={() => onChangeGraphMode('guide')}
              className="inline-flex min-h-[30px] items-center gap-1 rounded-md bg-[#38bdf8] px-2.5 py-1 text-xs font-semibold text-slate-950"
            >
              <BookOpen className="h-3.5 w-3.5" />
              玩法攻略
            </button>
          </div>

          <button
            type="button"
            onClick={() => onChangeGraphMode('network')}
            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#243247] bg-[#161f2e] px-2.5 py-1 text-xs text-slate-200 transition hover:border-[#38bdf8]/60 hover:text-[#38bdf8]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回网络
          </button>
        </div>

        {/* Archetype / Core Bond Quick-Switcher */}
        <div className="flex min-w-[200px] flex-1 items-center justify-end gap-2 sm:flex-initial">
          <select
            aria-label="切换流派或核心盟约攻略"
            value={currentSelectValue}
            onChange={(e) => onSelectFocus(e.target.value || null)}
            className="min-h-[32px] w-full max-w-xs rounded-lg border border-[#243247] bg-[#0b0f17] px-2.5 py-1 text-xs text-slate-100 focus:border-[#38bdf8] focus:outline-none sm:w-64"
          >
            {recommendResult.playable.length > 0 && (
              <optgroup label={`本局可玩流派 (${recommendResult.playable.length})`}>
                {recommendResult.playable.map((r) => (
                  <option key={r.card.archetypeId} value={r.card.archetypeId}>
                    [{r.practical.formation.tier}/{r.practical.ceiling.tier}] {r.card.title}
                  </option>
                ))}
              </optgroup>
            )}
            {recommendResult.blocked.length > 0 && (
              <optgroup label={`核心被Ban流派 (${recommendResult.blocked.length})`}>
                {recommendResult.blocked.map((r) => (
                  <option key={r.card.archetypeId} value={r.card.archetypeId}>
                    [被Ban] {r.card.title}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="核心盟约图鉴概览 (10)">
              {coreBonds.map((b) => (
                <option key={b.bondId} value={b.bondId}>
                  阵营：{b.name}
                  {banResult.bondSummaries[b.bondId]?.isBanned ? ' (已Ban)' : ''}
                </option>
              ))}
            </optgroup>
          </select>
        </div>
      </div>

      {/* Main Scrollable Illustrated Guide Body */}
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6 sm:py-5">
        {!resolvedFocus ? (
          <div className="mx-auto max-w-3xl rounded-2xl border border-[#243247] bg-[#161f2e]/80 p-8 text-center text-sm text-slate-400">
            当前离线数据包中暂无可展示的流派攻略或盟约数据。
          </div>
        ) : resolvedFocus.kind === 'bond' ? (
          /* ===================== CORE BOND OVERVIEW GUIDE ===================== */
          (() => {
            const bond = resolvedFocus.bond;
            const summary = banResult.bondSummaries[bond.bondId];
            const isBanned = Boolean(summary?.isBanned);
            const transferEquips = transferEquipsByBond[bond.bondId] ?? [];
            const relatedArchetypes = bundle.archetypes.filter(
              (a) =>
                a.banConstraints.mustAliveBonds.includes(bond.bondId) ||
                a.stackingEngine.primaryBonds.includes(bond.bondId) ||
                a.stackingEngine.secondaryBonds.includes(bond.bondId),
            );
            const aliveUnits = (summary?.aliveUnits ?? []).filter((u) => !u.isDiySlot);
            const bannedUnits = (summary?.bannedUnits ?? []).filter((u) => !u.isDiySlot);
            const stackerIds = new Set(summary?.stackerChessIds ?? []);

            return (
              <div className="mx-auto max-w-5xl space-y-5 pb-12">
                {/* Bond Banner */}
                <section className="rounded-2xl border border-[#243247] bg-[#161f2e]/90 p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <BondIcon bond={bond} size="lg" banned={isBanned} className="mt-0.5" />
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h1 className="text-lg font-bold text-slate-50 sm:text-xl">
                            {bond.name} 盟约实战图鉴
                          </h1>
                          <span
                            className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${
                              isBanned
                                ? 'border-red-500/50 bg-red-500/15 text-red-200'
                                : 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
                            }`}
                          >
                            {isBanned ? '本局已 Ban' : '本局存活'}
                          </span>
                          {bond.activeCounts.length > 0 && (
                            <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-xs text-slate-300">
                              激活档位：{bond.activeCounts.join(' / ')}
                            </span>
                          )}
                        </div>
                        <p className="break-words text-xs leading-relaxed text-slate-300 sm:text-sm">
                          {bond.descRendered || '暂无盟约文本说明。'}
                        </p>
                      </div>
                    </div>

                    {summary && summary.stackerChessIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onImportStackingPreset(summary.stackerChessIds.slice(0, 5))}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-500/45 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
                      >
                        <Layers className="h-4 w-4" />
                        导入本阵营叠层核
                      </button>
                    )}
                  </div>

                  <BondFormulaBox bond={bond} defaultStacks={100} banned={isBanned} className="mt-3" />

                  {transferEquips.length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-purple-500/30 bg-purple-500/10 px-3 py-2 text-xs text-purple-200">
                      <span className="font-semibold">转职装备：</span>
                      {transferEquips.map((eq) => (
                        <span
                          key={eq.trapId}
                          className="rounded border border-purple-400/40 bg-[#0b0f17]/80 px-2 py-0.5"
                        >
                          {eq.name} ({eq.tier}阶)
                        </span>
                      ))}
                      {isomerEquip && (
                        <span className="text-[11px] text-purple-300/90">
                          · 需配合「{isomerEquip.name}」传递盟约
                        </span>
                      )}
                    </div>
                  )}
                </section>

                {/* Related Archetypes */}
                {relatedArchetypes.length > 0 && (
                  <section className="rounded-2xl border border-[#243247] bg-[#161f2e]/85 p-4 sm:p-5">
                    <h2 className="text-sm font-bold text-[#38bdf8]">
                      关联流派图文攻略 ({relatedArchetypes.length})
                    </h2>
                    <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {relatedArchetypes.map((arch) => {
                        const rec =
                          recommendResult.playable.find(
                            (r) => r.card.archetypeId === arch.archetypeId,
                          ) ??
                          recommendResult.blocked.find(
                            (r) => r.card.archetypeId === arch.archetypeId,
                          );
                        return (
                          <button
                            key={arch.archetypeId}
                            type="button"
                            onClick={() => onSelectFocus(arch.archetypeId)}
                            className="flex items-center justify-between gap-2 rounded-xl border border-[#243247] bg-[#0b0f17]/85 p-3 text-left transition hover:border-[#38bdf8]/60"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-100">{arch.title}</div>
                              {rec && (
                                <div className="mt-1 flex flex-wrap gap-1.5 text-[10px]">
                                  <span
                                    className={`rounded border px-1.5 py-0.5 ${
                                      PRACTICAL_TIER_STYLE[rec.practical.formation.tier].pillClass
                                    }`}
                                  >
                                    成型 {rec.practical.formation.tier}
                                  </span>
                                  <span
                                    className={`rounded border px-1.5 py-0.5 ${
                                      PRACTICAL_TIER_STYLE[rec.practical.ceiling.tier].pillClass
                                    }`}
                                  >
                                    上限 {rec.practical.ceiling.tier}
                                  </span>
                                </div>
                              )}
                            </div>
                            <ArrowRight className="h-4 w-4 shrink-0 text-[#38bdf8]" />
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Alive & Banned Units */}
                <section className="rounded-2xl border border-[#243247] bg-[#161f2e]/85 p-4 sm:p-5">
                  <h2 className="text-sm font-bold text-slate-100">
                    本局干员存活总览（存活 {aliveUnits.length} / 被Ban {bannedUnits.length}）
                  </h2>
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {[...aliveUnits, ...bannedUnits]
                      .sort((a, b) => a.tier - b.tier)
                      .map((unit) => {
                        const unitBanned = !isUnitAlive(banResult, unit.chessId);
                        const isStacker = stackerIds.has(unit.chessId);
                        return (
                          <button
                            key={unit.chessId}
                            type="button"
                            onClick={() => onSelectEntity({ kind: 'unit', id: unit.chessId })}
                            className={`flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition ${
                              unitBanned
                                ? 'border-red-500/40 bg-red-950/20'
                                : 'border-[#243247] bg-[#0b0f17]/85 hover:border-[#38bdf8]/60'
                            }`}
                          >
                            <UnitAvatar
                              unit={unit}
                              bundle={bundle}
                              size="sm"
                              banned={unitBanned}
                              showCoreBadges
                              showTierTag
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`text-xs font-bold ${
                                    unitBanned ? 'text-red-300 line-through' : 'text-slate-100'
                                  }`}
                                >
                                  {unit.name}
                                </span>
                                {isStacker && (
                                  <span className="rounded border border-amber-400/50 bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-200">
                                    叠层核
                                  </span>
                                )}
                                {unit.firstBondId === bond.bondId && (
                                  <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-200">
                                    第一盟约
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 text-[11px] text-slate-400">
                                {unit.garrisons.normal[0]?.descRendered || '暂无常规特质说明'}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                  </div>
                </section>

                {/* Offline Recalled Heuristics for Bond */}
                <section className="rounded-2xl border border-[#243247] bg-[#161f2e]/85 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-emerald-300">
                      本局命中实战经验（离线实时召回 · {recalled.items.length} 条）
                    </h2>
                    <button
                      type="button"
                      onClick={onOpenHeuristicsDrawer}
                      className="rounded-lg border border-[#38bdf8]/40 bg-[#38bdf8]/10 px-2.5 py-1 text-xs text-[#38bdf8] hover:bg-[#38bdf8]/20"
                    >
                      管理 / 新增经验库
                    </button>
                  </div>
                  <div className="mt-3 space-y-2.5">
                    {recalled.items.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        当前 Ban 池下该盟约暂无额外命中经验条目。
                      </p>
                    ) : (
                      recalled.items.map(({ heuristic: h, matchedReasons }) => (
                        <div
                          key={h.id}
                          className="rounded-xl border border-[#243247] bg-[#0b0f17]/85 p-3"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[10px] ${
                                HEURISTIC_CATEGORY_MAP[h.category].badgeClass
                              }`}
                            >
                              {HEURISTIC_CATEGORY_MAP[h.category].label}
                            </span>
                            {matchedReasons.map((reason, idx) => (
                              <span
                                key={idx}
                                className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300"
                              >
                                {reason}
                              </span>
                            ))}
                          </div>
                          <div className="mt-1 text-xs font-bold text-slate-100">{h.title}</div>
                          <p className="mt-1 break-words text-xs leading-relaxed text-sky-200">
                            {h.summary}
                          </p>
                          {h.detail && h.detail !== h.summary && (
                            <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-300">
                              {h.detail}
                            </p>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>
            );
          })()
        ) : (
          /* ===================== FULL ILLUSTRATED ARCHETYPE GUIDE ===================== */
          (() => {
            const { card, rec } = resolvedFocus;
            const badge = VERIFICATION_BADGE_MAP[card.verificationStatus];
            const isBlocked = rec?.status === 'blocked';
            const stackingIds = card.stackingEngine.coreUnits.map((u) => u.charId);
            const mainCarryId =
              card.terminalBreakdown?.nativeTerminals[0]?.charId ??
              card.terminalCarries.mainCarries[0] ??
              card.terminalBreakdown?.transferTerminals[0]?.charId;

            const stageDrafting = card.stageDrafting ?? deriveFallbackStageDrafting(bundle, card);
            const stackingBreakdown =
              card.stackingBreakdown ?? deriveFallbackStackingBreakdown(bundle, card);
            const terminalBreakdown =
              card.terminalBreakdown ?? deriveFallbackTerminalBreakdown(card);

            const stagesToRender: Array<{
              key: 'midGame' | 'lateGame' | 'bossFight';
              title: string;
              subtitle: string;
              plan: StageBoardPlan;
            }> = [
              {
                key: 'midGame',
                title: '道中过渡（3-5本）',
                subtitle: '稳血吃经济、铺垫叠层框架',
                plan: stageDrafting.midGame,
              },
              {
                key: 'lateGame',
                title: '后期成型（5-6本）',
                subtitle: '拉满增幅叠层手、定型核心阵型',
                plan: stageDrafting.lateGame,
              },
              {
                key: 'bossFight',
                title: 'Boss 决战',
                subtitle: '卸下纯经济组件、换入决战终端与对策卡',
                plan: stageDrafting.bossFight,
              },
            ];

            const visibleStages =
              stageTab === 'all'
                ? stagesToRender
                : stagesToRender.filter((s) => s.key === stageTab);

            return (
              <div className="mx-auto max-w-5xl space-y-5 pb-12">
                {/* ==================== HEADER BANNER ==================== */}
                <section className="rounded-2xl border border-[#243247] bg-[#161f2e]/90 p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h1 className="text-lg font-bold text-slate-50 sm:text-2xl">
                          {card.title}
                        </h1>
                        <span className={`rounded border px-2 py-0.5 text-xs ${badge.className}`}>
                          {badge.label}
                        </span>
                        {isBlocked ? (
                          <span className="inline-flex items-center gap-1 rounded border border-red-500/50 bg-red-500/15 px-2 py-0.5 text-xs font-semibold text-red-200">
                            <ShieldAlert className="h-3.5 w-3.5" />
                            当前 Ban 池核心阻塞
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded border border-emerald-500/45 bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-200">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            本局可玩
                          </span>
                        )}
                      </div>

                      {/* Primary / Must Alive Bonds */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {Array.from(
                          new Set([
                            ...card.banConstraints.mustAliveBonds,
                            ...card.stackingEngine.primaryBonds,
                          ]),
                        ).map((bId) => {
                          const bond = selectBondById(bundle, bId);
                          const isBanned = Boolean(banResult.bondSummaries[bId]?.isBanned);
                          if (!bond) return null;
                          return (
                            <button
                              key={bId}
                              type="button"
                              onClick={() => onSelectFocus(bond.bondId)}
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs transition ${
                                isBanned
                                  ? 'border-red-500/50 bg-red-950/35 text-red-300 line-through'
                                  : 'border-[#243247] bg-[#0b0f17] text-slate-200 hover:border-[#38bdf8]/60'
                              }`}
                            >
                              <BondIcon bond={bond} size="xs" banned={isBanned} />
                              {bond.name}
                            </button>
                          );
                        })}
                        <span className="rounded bg-slate-800/90 px-2 py-0.5 font-mono text-[11px] text-slate-400">
                          补丁 {card.meta.patchVersion}
                        </span>
                      </div>
                    </div>

                    {/* One-click Calculator Import Buttons */}
                    <div className="flex flex-wrap gap-2">
                      {stackingIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => onImportStackingPreset(stackingIds)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25"
                        >
                          <Layers className="h-4 w-4" />
                          导入叠层计算器
                        </button>
                      )}
                      {mainCarryId && (
                        <button
                          type="button"
                          onClick={() => onImportDpsPreset(mainCarryId)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-rose-500/50 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25"
                        >
                          <Swords className="h-4 w-4" />
                          导入DPS计算器
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Blocked Missing Reason Banner */}
                  {isBlocked && rec && (
                    <div className="mt-3 rounded-xl border border-red-500/40 bg-red-950/30 p-3 text-xs text-red-200">
                      <div className="font-semibold">当前 Ban 池缺失核心条件：</div>
                      <div className="mt-1 space-y-0.5">
                        {rec.missingBonds.length > 0 && (
                          <div>
                            • 缺失必活盟约：
                            {rec.missingBonds
                              .map((id) => selectBondById(bundle, id)?.name ?? id)
                              .join('、')}
                          </div>
                        )}
                        {rec.missingUnits.length > 0 && (
                          <div>
                            • 缺失必活干员：
                            {rec.missingUnits
                              .map((id) => selectUnitById(bundle, id)?.name ?? id)
                              .join('、')}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Pregame Requirements Warning */}
                  {card.pregameRequirements && card.pregameRequirements.length > 0 && (
                    <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                      <div className="space-y-0.5">
                        <span className="font-semibold">局外预设与门槛提醒：</span>
                        <span className="break-words">
                          {card.pregameRequirements.join('；')}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Recommended Strategies & DIY Units */}
                  <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="rounded-xl border border-[#243247] bg-[#0b0f17]/80 p-3">
                      <div className="text-[11px] font-semibold text-slate-400">推荐策略</div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {card.startupAndEconomy.recommendedStrategies.length === 0 ? (
                          <span className="text-xs text-slate-400">通用策略均可</span>
                        ) : (
                          card.startupAndEconomy.recommendedStrategies.map((stId) => {
                            const strategy = bundle.strategies.find(
                              (s) => s.bandId === stId || s.name === stId,
                            );
                            return (
                              <span
                                key={stId}
                                title={strategy?.effectsDesc}
                                className="rounded-md border border-[#38bdf8]/35 bg-[#38bdf8]/10 px-2 py-0.5 text-xs text-sky-200"
                              >
                                {strategy?.name ?? stId}
                              </span>
                            );
                          })
                        )}
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#243247] bg-[#0b0f17]/80 p-3">
                      <div className="text-[11px] font-semibold text-slate-400">推荐 DIY 编队干员</div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {card.startupAndEconomy.recommendedDiyUnits.length === 0 ? (
                          <span className="text-xs text-slate-400">无强制 DIY 绑定</span>
                        ) : (
                          card.startupAndEconomy.recommendedDiyUnits.map((uId) => {
                            const unit = selectUnitById(bundle, uId);
                            const banned = !isUnitAlive(banResult, uId);
                            if (!unit) {
                              return (
                                <span
                                  key={uId}
                                  className="rounded border border-[#243247] bg-slate-800 px-2 py-0.5 text-xs text-slate-300"
                                >
                                  {uId}
                                </span>
                              );
                            }
                            return (
                              <button
                                key={uId}
                                type="button"
                                onClick={() => onSelectEntity({ kind: 'unit', id: unit.chessId })}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[#243247] bg-[#161f2e] px-2 py-1 text-xs text-slate-200 hover:border-[#38bdf8]/60"
                              >
                                <UnitAvatar
                                  unit={unit}
                                  bundle={bundle}
                                  size="xs"
                                  banned={banned}
                                  showCoreBadges={false}
                                />
                                <span className={banned ? 'text-red-300 line-through' : ''}>
                                  {unit.name}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Live Ban-Recalculated 2-Axis Practical Rating Cards */}
                  {(() => {
                    const primaryFormulaBonds = Array.from(
                      new Set([
                        ...card.stackingEngine.primaryBonds,
                        ...card.banConstraints.mustAliveBonds,
                      ]),
                    )
                      .map((id) => selectBondById(bundle, id))
                      .filter((b): b is BondDef => Boolean(b));

                    if (primaryFormulaBonds.length === 0) return null;

                    return (
                      <div className="mt-3 rounded-xl border border-[#243247] bg-[#0b0f17]/75">
                        <button
                          type="button"
                          onClick={() => setShowPrimaryFormulas((v) => !v)}
                          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-[#38bdf8] hover:bg-[#111827]/70"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <Calculator className="h-3.5 w-3.5" />
                            本流派主盟约公式速查 ({primaryFormulaBonds.map((b) => b.name).join(' / ')})
                          </span>
                          {showPrimaryFormulas ? (
                            <ChevronUp className="h-4 w-4 text-slate-400" />
                          ) : (
                            <ChevronDown className="h-4 w-4 text-slate-400" />
                          )}
                        </button>
                        {showPrimaryFormulas && (
                          <div className="grid grid-cols-1 gap-2.5 border-t border-[#243247] p-3 md:grid-cols-2">
                            {primaryFormulaBonds.map((bond) => (
                              <BondFormulaBox
                                key={bond.bondId}
                                bond={bond}
                                defaultStacks={100}
                                compact
                                showHeader
                                banned={Boolean(banResult.bondSummaries[bond.bondId]?.isBanned)}
                                onSelectBond={() => onSelectFocus(bond.bondId)}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {rec && (
                    <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                      {/* Formation Axis */}
                      <div
                        className={`rounded-xl border p-3.5 ${
                          PRACTICAL_TIER_STYLE[rec.practical.formation.tier].cardClass
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-semibold text-slate-300">
                              成型难易度（经济 + 插件空位 + 检索平滑）
                            </div>
                            <p className="mt-0.5 break-words text-xs text-slate-200">
                              {rec.practical.formation.summary}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-baseline gap-1.5">
                            <span
                              className={`rounded-lg border px-2.5 py-0.5 font-mono text-lg font-extrabold ${
                                PRACTICAL_TIER_STYLE[rec.practical.formation.tier].pillClass
                              }`}
                            >
                              {rec.practical.formation.tier}
                            </span>
                            <span
                              className={`font-mono text-xs font-bold ${
                                PRACTICAL_TIER_STYLE[rec.practical.formation.tier].scoreClass
                              }`}
                            >
                              {rec.practical.formation.score.toFixed(0)}
                            </span>
                          </div>
                        </div>
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {rec.practical.formation.signals.map((sig, i) => (
                            <span
                              key={i}
                              title={sig.detail}
                              className={`rounded-md border px-2 py-0.5 text-[11px] ${getSignalChipClass(
                                sig.kind,
                              )}`}
                            >
                              {sig.label}
                            </span>
                          ))}
                        </div>
                      </div>

                      {/* Ceiling Axis */}
                      <div
                        className={`rounded-xl border p-3.5 ${
                          PRACTICAL_TIER_STYLE[rec.practical.ceiling.tier].cardClass
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-semibold text-slate-300">
                              上限高度（通用叠层 + 辅助增幅 + 终端上限）
                            </div>
                            <p className="mt-0.5 break-words text-xs text-slate-200">
                              {rec.practical.ceiling.summary}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-baseline gap-1.5">
                            <span
                              className={`rounded-lg border px-2.5 py-0.5 font-mono text-lg font-extrabold ${
                                PRACTICAL_TIER_STYLE[rec.practical.ceiling.tier].pillClass
                              }`}
                            >
                              {rec.practical.ceiling.tier}
                            </span>
                            <span
                              className={`font-mono text-xs font-bold ${
                                PRACTICAL_TIER_STYLE[rec.practical.ceiling.tier].scoreClass
                              }`}
                            >
                              {rec.practical.ceiling.score.toFixed(0)}
                            </span>
                          </div>
                        </div>
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {rec.practical.ceiling.signals.map((sig, i) => (
                            <span
                              key={i}
                              title={sig.detail}
                              className={`rounded-md border px-2 py-0.5 text-[11px] ${getSignalChipClass(
                                sig.kind,
                              )}`}
                            >
                              {sig.label}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </section>

                {/* ==================== SECTION 1: LEVELING RHYTHM ==================== */}
                <section className="rounded-2xl border border-[#243247] bg-[#161f2e]/85 p-4 sm:p-5">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-[#38bdf8]" />
                    <h2 className="text-sm font-bold text-slate-100 sm:text-base">
                      一、升本节奏与判断条件
                    </h2>
                  </div>

                  {card.levelingGuide && card.levelingGuide.length > 0 ? (
                    <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                      {card.levelingGuide.map((step, i) => (
                        <div
                          key={`${step.targetLevel}_${i}`}
                          className="rounded-xl border border-[#243247] bg-[#0b0f17]/85 p-3.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center rounded-md border border-[#38bdf8]/45 bg-[#38bdf8]/15 px-2 py-0.5 font-mono text-xs font-bold text-[#38bdf8]">
                              目标 {step.targetLevel} 本 (L{step.targetLevel})
                            </span>
                            <span className="text-xs font-medium text-amber-200">
                              {step.timing}
                            </span>
                          </div>
                          <div className="mt-2.5 space-y-2 text-xs leading-relaxed">
                            <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-2">
                              <span className="font-semibold text-emerald-300">何时升本：</span>
                              <span className="break-words text-slate-200">
                                {step.upgradeCondition}
                              </span>
                            </div>
                            <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 p-2">
                              <span className="font-semibold text-amber-300">何时停本 / D牌：</span>
                              <span className="break-words text-slate-200">
                                {step.holdOrRollCondition}
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                      <div className="rounded-xl border border-[#243247] bg-[#0b0f17]/85 p-3.5">
                        <div className="text-xs font-semibold text-[#38bdf8]">升本节奏</div>
                        <p className="mt-1.5 whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-200">
                          {card.startupAndEconomy.levelingRhythm || '按常规利息节奏稳步升本。'}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#243247] bg-[#0b0f17]/85 p-3.5">
                        <div className="text-xs font-semibold text-emerald-300">前期过渡思路</div>
                        <p className="mt-1.5 whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-200">
                          {card.startupAndEconomy.earlyTransition || '优先保血与挂经济插件。'}
                        </p>
                      </div>
                    </div>
                  )}
                </section>

                {/* ==================== SECTION 2: STAGE DRAFTING ==================== */}
                <section className="rounded-2xl border border-[#243247] bg-[#161f2e]/85 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Compass className="h-4 w-4 text-emerald-400" />
                      <h2 className="text-sm font-bold text-slate-100 sm:text-base">
                        二、分阶段干员抓位（道中 / 后期 / Boss）
                      </h2>
                    </div>

                    <div className="flex flex-wrap gap-1 rounded-lg border border-[#243247] bg-[#0b0f17] p-0.5">
                      {(
                        [
                          { id: 'midGame', label: '道中' },
                          { id: 'lateGame', label: '后期' },
                          { id: 'bossFight', label: 'Boss 战' },
                          { id: 'all', label: '全部展开' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setStageTab(tab.id)}
                          className={`min-h-[28px] rounded-md px-2.5 py-1 text-xs transition ${
                            stageTab === tab.id
                              ? 'bg-[#38bdf8] font-semibold text-slate-950'
                              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="mt-3 space-y-4">
                    {visibleStages.map(({ key, title, subtitle, plan }) => (
                      <div
                        key={key}
                        className="rounded-xl border border-[#243247] bg-[#111827]/70 p-3.5"
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-bold text-sky-200">{title}</h3>
                            <p className="mt-0.5 break-words text-xs leading-relaxed text-slate-300">
                              {plan.summary || subtitle}
                            </p>
                          </div>
                          {plan.keyEquips && plan.keyEquips.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="text-[11px] text-slate-400">关键装备：</span>
                              {plan.keyEquips.map((eqId, idx) => {
                                const eq = selectEquipById(bundle, eqId);
                                return (
                                  <span
                                    key={`${eqId}_${idx}`}
                                    className="rounded border border-purple-500/35 bg-purple-500/10 px-1.5 py-0.5 text-[11px] text-purple-200"
                                  >
                                    {eq?.name ?? eqId}
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
                          {/* On Board */}
                          <div className="space-y-2 rounded-xl border border-emerald-500/25 bg-[#0b0f17]/50 p-3">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-emerald-300">
                                【场上上阵】({plan.onBoard.length})
                              </span>
                              <span className="text-[10px] text-slate-500">点击头像查看详情</span>
                            </div>
                            {plan.onBoard.length === 0 ? (
                              <p className="text-xs text-slate-500">暂无特定上阵要求</p>
                            ) : (
                              <div className="space-y-2">
                                {plan.onBoard.map((slot, idx) => renderUnitSlotCard(slot, idx))}
                              </div>
                            )}
                          </div>

                          {/* On Bench */}
                          <div className="space-y-2 rounded-xl border border-amber-500/25 bg-[#0b0f17]/50 p-3">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-amber-300">
                                【场下整备 / 吃特质】({plan.onBench.length})
                              </span>
                              <span className="text-[10px] text-slate-500">备战区吃叠层/经济</span>
                            </div>
                            {plan.onBench.length === 0 ? (
                              <p className="text-xs text-slate-500">
                                按需留位置给远见/奇迹/投资人或备战叠层组件
                              </p>
                            ) : (
                              <div className="space-y-2">
                                {plan.onBench.map((slot, idx) => renderUnitSlotCard(slot, idx))}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                {/* ==================== SECTION 3: STACKING BREAKDOWN (3 COLUMNS) ==================== */}
                <section className="rounded-2xl border border-[#243247] bg-[#161f2e]/85 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Layers className="h-4 w-4 text-amber-400" />
                      <h2 className="text-sm font-bold text-slate-100 sm:text-base">
                        三、叠层手全解（本家 / 辅助增幅 / 外借过渡）
                      </h2>
                    </div>
                    {stackingIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onImportStackingPreset(stackingIds)}
                        className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs text-amber-200 hover:bg-amber-500/20"
                      >
                        一键导入叠层计算器
                      </button>
                    )}
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-3">
                    {/* Column 1: Native Stackers */}
                    <div className="space-y-2 rounded-xl border border-[#38bdf8]/30 bg-[#111827]/75 p-3">
                      <div className="text-xs font-bold text-[#38bdf8]">
                        ① 本家叠层手 ({stackingBreakdown.nativeStackers.length})
                      </div>
                      {stackingBreakdown.nativeStackers.length === 0 ? (
                        <p className="text-xs text-slate-500">本流派主要依赖跨阵营或外借叠层。</p>
                      ) : (
                        <div className="space-y-2">
                          {stackingBreakdown.nativeStackers.map((entry, idx) =>
                            renderUnitSlotCard(entry, idx),
                          )}
                        </div>
                      )}
                    </div>

                    {/* Column 2: Support Amplifiers */}
                    <div className="space-y-2 rounded-xl border border-emerald-500/30 bg-[#111827]/75 p-3">
                      <div className="text-xs font-bold text-emerald-300">
                        ② 辅助 / 增幅叠层手 ({stackingBreakdown.supportAmplifiers.length})
                      </div>
                      {stackingBreakdown.supportAmplifiers.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          可按本局存活情况自由外挂 Mon3tr / 塞雷娅 / 铃兰 / 阿米娅 / 华法琳。
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {stackingBreakdown.supportAmplifiers.map((entry, idx) =>
                            renderUnitSlotCard(entry, idx),
                          )}
                        </div>
                      )}
                    </div>

                    {/* Column 3: Borrowed Stackers */}
                    <div className="space-y-2 rounded-xl border border-amber-500/30 bg-[#111827]/75 p-3">
                      <div className="text-xs font-bold text-amber-300">
                        ③ 外借过渡叠层手 ({stackingBreakdown.borrowedStackers.length})
                      </div>
                      {stackingBreakdown.borrowedStackers.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          若道中缺本家叠层手，可优先借用存活的佩佩、霍尔海雅或同副盟约叠层组件。
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {stackingBreakdown.borrowedStackers.map((entry, idx) =>
                            renderUnitSlotCard(entry, idx),
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Position Topology Alignment Rows */}
                  {card.stackingEngine.positionTopology.length > 0 && (
                    <div className="mt-4 rounded-xl border border-[#243247] bg-[#0b0f17]/80 p-3">
                      <div className="text-xs font-bold text-cyan-300">关键站位对准拓扑</div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {card.stackingEngine.positionTopology.map((rel, idx) => {
                          const fromUnit = selectUnitById(bundle, rel.fromCharId);
                          const toUnit = selectUnitById(bundle, rel.toCharId);
                          return (
                            <div
                              key={`${rel.fromCharId}_${rel.toCharId}_${idx}`}
                              className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-cyan-500/30 bg-[#161f2e] px-2.5 py-1.5 text-xs"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  onSelectEntity({
                                    kind: 'unit',
                                    id: fromUnit?.chessId ?? rel.fromCharId,
                                  })
                                }
                                className="inline-flex items-center gap-1.5 font-semibold text-slate-100 hover:text-[#38bdf8]"
                              >
                                {fromUnit && (
                                  <UnitAvatar
                                    unit={fromUnit}
                                    bundle={bundle}
                                    size="xs"
                                    banned={!isUnitAlive(banResult, fromUnit.chessId)}
                                    showCoreBadges={false}
                                  />
                                )}
                                {fromUnit?.name ?? rel.fromCharId}
                              </button>
                              <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[11px] font-medium text-cyan-200">
                                {TOPOLOGY_LABEL_MAP[rel.relation]}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  onSelectEntity({
                                    kind: 'unit',
                                    id: toUnit?.chessId ?? rel.toCharId,
                                  })
                                }
                                className="inline-flex items-center gap-1.5 font-semibold text-slate-100 hover:text-[#38bdf8]"
                              >
                                {toUnit && (
                                  <UnitAvatar
                                    unit={toUnit}
                                    bundle={bundle}
                                    size="xs"
                                    banned={!isUnitAlive(banResult, toUnit.chessId)}
                                    showCoreBadges={false}
                                  />
                                )}
                                {toUnit?.name ?? rel.toCharId}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </section>

                {/* ==================== SECTION 4: TERMINALS (NATIVE VS TRANSFER) ==================== */}
                <section className="rounded-2xl border border-[#243247] bg-[#161f2e]/85 p-4 sm:p-5">
                  <div className="flex items-center gap-2">
                    <Swords className="h-4 w-4 text-rose-400" />
                    <h2 className="text-sm font-bold text-slate-100 sm:text-base">
                      四、终局终端（本家终端 vs 转职后终端）
                    </h2>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {/* Native Terminals */}
                    <div className="space-y-2.5 rounded-xl border border-[#243247] bg-[#111827]/75 p-3.5">
                      <div className="text-xs font-bold text-sky-300">
                        本家终局终端 ({terminalBreakdown.nativeTerminals.length})
                      </div>
                      {terminalBreakdown.nativeTerminals.length === 0 ? (
                        <p className="text-xs text-slate-500">该体系以转职终端为主力收尾。</p>
                      ) : (
                        terminalBreakdown.nativeTerminals.map((entry, idx) => {
                          const unit = selectUnitById(bundle, entry.charId);
                          const banned = !isUnitAlive(banResult, entry.charId);
                          const rankInfo = entry.preferRank ? RANK_PILL_MAP[entry.preferRank] : null;
                          return (
                            <div
                              key={`${entry.charId}_${idx}`}
                              className={`rounded-xl border p-3 ${
                                banned
                                  ? 'border-red-500/40 bg-red-950/20'
                                  : 'border-[#243247] bg-[#0b0f17]/85'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSelectEntity({
                                      kind: 'unit',
                                      id: unit?.chessId ?? entry.charId,
                                    })
                                  }
                                  className="flex min-w-0 items-start gap-2.5 text-left"
                                >
                                  {unit && (
                                    <UnitAvatar
                                      unit={unit}
                                      bundle={bundle}
                                      size="sm"
                                      banned={banned}
                                      showCoreBadges
                                      showTierTag
                                    />
                                  )}
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span
                                        className={`text-xs font-bold ${
                                          banned ? 'text-red-300 line-through' : 'text-slate-100'
                                        }`}
                                      >
                                        {unit?.name ?? entry.charId}
                                      </span>
                                      {rankInfo && (
                                        <span
                                          className={`rounded border px-1.5 py-0.5 text-[10px] ${rankInfo.className}`}
                                        >
                                          {rankInfo.label}
                                        </span>
                                      )}
                                      {entry.role && (
                                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                                          {entry.role}
                                        </span>
                                      )}
                                    </div>
                                    <p className="mt-1 break-words text-xs leading-relaxed text-slate-300">
                                      {entry.note}
                                    </p>
                                  </div>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onImportDpsPreset(unit?.charId ?? entry.charId)}
                                  className="shrink-0 rounded-md border border-rose-500/45 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-500/20"
                                >
                                  导入DPS
                                </button>
                              </div>

                              {entry.keyEquips && entry.keyEquips.length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-1">
                                  {entry.keyEquips.map((eqId, eqIdx) => {
                                    const eq = selectEquipById(bundle, eqId);
                                    return (
                                      <span
                                        key={`${eqId}_${eqIdx}`}
                                        className="rounded border border-[#243247] bg-[#161f2e] px-1.5 py-0.5 text-[10px] text-slate-300"
                                      >
                                        {eq?.name ?? eqId}
                                      </span>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>

                    {/* Transfer Terminals */}
                    <div className="space-y-2.5 rounded-xl border border-purple-500/30 bg-[#111827]/75 p-3.5">
                      <div className="text-xs font-bold text-purple-300">
                        转职后终端 ({terminalBreakdown.transferTerminals.length})
                      </div>
                      {terminalBreakdown.transferTerminals.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          本流派以本家终端为主，无需强制转职；若高本胡到强力六星也可配变形同构体吃叠层。
                        </p>
                      ) : (
                        terminalBreakdown.transferTerminals.map((entry, idx) => {
                          const unit = selectUnitById(bundle, entry.charId);
                          const equip = selectEquipById(bundle, entry.equipId);
                          const targetBond = selectBondById(bundle, entry.targetBondId);
                          const banned = !isUnitAlive(banResult, entry.charId);
                          const bondBanned = Boolean(
                            banResult.bondSummaries[entry.targetBondId]?.isBanned,
                          );

                          return (
                            <div
                              key={`${entry.charId}_${entry.equipId}_${idx}`}
                              className={`rounded-xl border p-3 ${
                                banned
                                  ? 'border-red-500/40 bg-red-950/20'
                                  : 'border-purple-500/30 bg-[#0b0f17]/85'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSelectEntity({
                                      kind: 'unit',
                                      id: unit?.chessId ?? entry.charId,
                                    })
                                  }
                                  className="flex min-w-0 items-start gap-2.5 text-left"
                                >
                                  {unit && (
                                    <UnitAvatar
                                      unit={unit}
                                      bundle={bundle}
                                      size="sm"
                                      banned={banned}
                                      showCoreBadges
                                      showTierTag
                                    />
                                  )}
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span
                                        className={`text-xs font-bold ${
                                          banned ? 'text-red-300 line-through' : 'text-slate-100'
                                        }`}
                                      >
                                        {unit?.name ?? entry.charId}
                                      </span>
                                      {entry.role && (
                                        <span className="rounded bg-purple-500/15 px-1.5 py-0.5 text-[10px] text-purple-200">
                                          {entry.role}
                                        </span>
                                      )}
                                    </div>

                                    {/* Isomer + Transfer Equip + Target Bond */}
                                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                                      {entry.requiresIsomer && (
                                        <span className="rounded border border-amber-500/45 bg-amber-500/15 px-1.5 py-0.5 font-medium text-amber-200">
                                          {isomerEquip?.name ?? '变形同构体'}
                                        </span>
                                      )}
                                      <span className="rounded border border-purple-400/45 bg-purple-500/15 px-1.5 py-0.5 text-purple-200">
                                        {equip?.name ?? entry.equipId}
                                      </span>
                                      <span className="text-slate-500">→</span>
                                      {targetBond ? (
                                        <span
                                          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 ${
                                            bondBanned
                                              ? 'border-red-500/50 bg-red-950/35 text-red-300'
                                              : 'border-[#38bdf8]/40 bg-[#38bdf8]/10 text-sky-200'
                                          }`}
                                        >
                                          <BondIcon bond={targetBond} size="xs" banned={bondBanned} />
                                          {targetBond.name}
                                        </span>
                                      ) : (
                                        <span className="text-sky-200">{entry.targetBondId}</span>
                                      )}
                                    </div>

                                    <p className="mt-1.5 break-words text-xs leading-relaxed text-slate-300">
                                      {entry.note}
                                    </p>
                                  </div>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => onImportDpsPreset(unit?.charId ?? entry.charId)}
                                  className="shrink-0 rounded-md border border-rose-500/45 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-500/20"
                                >
                                  导入DPS
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* Retrieval Chains Summary */}
                  {card.transferAndRetrieval.retrievalChains.length > 0 && (
                    <div className="mt-4 rounded-xl border border-[#243247] bg-[#0b0f17]/80 p-3">
                      <div className="text-xs font-bold text-emerald-300">定向检索链路</div>
                      <div className="mt-2 space-y-1.5">
                        {card.transferAndRetrieval.retrievalChains.map((ch, idx) => {
                          const anchor = selectUnitById(bundle, ch.anchorCharId);
                          const targets = ch.targetCharIds.map(
                            (id) => selectUnitById(bundle, id)?.name ?? id,
                          );
                          return (
                            <div
                              key={idx}
                              className="flex flex-wrap items-center gap-1.5 text-xs text-slate-200"
                            >
                              <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-amber-200">
                                L{ch.targetLevelL}
                              </span>
                              <span className="font-semibold text-sky-200">
                                {anchor?.name ?? ch.anchorCharId}
                              </span>
                              <span className="text-slate-500">+</span>
                              <span className="rounded border border-[#243247] bg-[#161f2e] px-1.5 py-0.5 text-[11px] text-slate-300">
                                {ch.tool}
                              </span>
                              <span className="text-slate-500">→</span>
                              <span className="font-semibold text-emerald-300">
                                {targets.join(' / ')}
                              </span>
                              {ch.note && (
                                <span className="break-words text-[11px] text-slate-400">
                                  （{ch.note}）
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </section>

                {/* ==================== SECTION 5: PITFALLS, BOSS COUNTERS, BAN BRANCHES & PIVOTS ==================== */}
                <section className="rounded-2xl border border-[#243247] bg-[#161f2e]/85 p-4 sm:p-5">
                  <div className="flex items-center gap-2">
                    <GitBranch className="h-4 w-4 text-purple-400" />
                    <h2 className="text-sm font-bold text-slate-100 sm:text-base">
                      五、避坑指南、Boss 对策、Ban 位分支与平转
                    </h2>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                    {/* Pitfalls */}
                    <div className="rounded-xl border border-rose-500/30 bg-[#0b0f17]/80 p-3.5">
                      <div className="text-xs font-bold text-rose-300">避坑指南（严禁踩雷）</div>
                      {card.pitfallsAndCounters.pitfalls.length === 0 ? (
                        <p className="mt-1.5 text-xs text-slate-500">暂无特别避坑记录。</p>
                      ) : (
                        <ul className="mt-2 space-y-2 text-xs leading-relaxed text-slate-200">
                          {card.pitfallsAndCounters.pitfalls.map((p, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-400" />
                              <span className="break-words">{p}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    {/* Boss Counters */}
                    <div className="rounded-xl border border-amber-500/30 bg-[#0b0f17]/80 p-3.5">
                      <div className="text-xs font-bold text-amber-300">Boss 决战对策</div>
                      {card.pitfallsAndCounters.bossCounters.length === 0 ? (
                        <p className="mt-1.5 text-xs text-slate-500">暂无特定 Boss 对策。</p>
                      ) : (
                        <div className="mt-2 space-y-2 text-xs leading-relaxed text-slate-200">
                          {card.pitfallsAndCounters.bossCounters.map((bc, idx) => (
                            <div
                              key={idx}
                              className="rounded-lg border border-[#243247] bg-[#161f2e]/70 p-2"
                            >
                              {bc.bossId && (
                                <span className="mr-1.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                                  {bc.bossId}
                                </span>
                              )}
                              <span className="break-words">{bc.tip}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Ban Branches */}
                  {card.banBranches && card.banBranches.length > 0 && (
                    <div className="mt-3 space-y-2.5">
                      <div className="text-xs font-bold text-purple-300">Ban 位变阵分支</div>
                      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                        {card.banBranches.map((br, idx) => (
                          <div
                            key={idx}
                            className="rounded-xl border border-purple-500/30 bg-[#0b0f17]/85 p-3 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="font-bold text-purple-200">{br.branchName}</span>
                              {br.extraBans.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1">
                                  <span className="text-[10px] text-slate-400">针对 Ban：</span>
                                  {br.extraBans.map((bId) => {
                                    const b = selectBondById(bundle, bId);
                                    return (
                                      <span
                                        key={bId}
                                        className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/10 px-1.5 py-0.5 text-[10px] text-red-200"
                                      >
                                        {b && <BondIcon bond={b} size="2xs" />}
                                        {b?.name ?? bId}
                                      </span>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                            <p className="mt-1.5 break-words leading-relaxed text-slate-300">
                              {br.earlyMidPlan}
                            </p>
                            {br.pivotTargets.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {br.pivotTargets.map((pid) => {
                                  const targetArch = selectArchetypeById(bundle, pid);
                                  return (
                                    <button
                                      key={pid}
                                      type="button"
                                      onClick={() => onSelectFocus(pid)}
                                      className="inline-flex items-center gap-1 rounded border border-purple-400/45 bg-purple-500/15 px-2 py-0.5 text-[11px] text-purple-200 hover:bg-purple-500/25"
                                    >
                                      平转：{targetArch?.title ?? pid}
                                      <ArrowRight className="h-3 w-3" />
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Pivot Targets */}
                  {card.banConstraints.pivotTargets.length > 0 && (
                    <div className="mt-3 rounded-xl border border-[#243247] bg-[#0b0f17]/80 p-3">
                      <div className="text-xs font-bold text-emerald-300">
                        平滑转阵路线（点击直接切换攻略）
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {card.banConstraints.pivotTargets.map((pid) => {
                          const targetArch = selectArchetypeById(bundle, pid);
                          const isAlivePivot = recommendResult.playable.some(
                            (r) => r.card.archetypeId === pid,
                          );
                          return (
                            <button
                              key={pid}
                              type="button"
                              onClick={() => onSelectFocus(pid)}
                              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                                isAlivePivot
                                  ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                                  : 'border-red-500/35 bg-red-950/20 text-red-300 hover:border-red-400/60'
                              }`}
                            >
                              <span>{targetArch?.title ?? pid}</span>
                              <span className="text-[10px] opacity-80">
                                {isAlivePivot ? '(本局可转)' : '(核心被Ban)'}
                              </span>
                              <ArrowRight className="h-3.5 w-3.5" />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </section>

                {/* ==================== SECTION 6: OFFLINE RECALLED HEURISTICS + OPTIONAL AI ==================== */}
                <section className="rounded-2xl border border-[#243247] bg-[#161f2e]/85 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-emerald-400" />
                      <h2 className="text-sm font-bold text-slate-100 sm:text-base">
                        六、本局命中实战经验（离线实时召回）
                      </h2>
                      <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
                        命中 {recalled.items.length} 条
                      </span>
                      {recalled.filteredByBanCount > 0 && (
                        <span className="rounded bg-red-500/15 px-2 py-0.5 font-mono text-[11px] text-red-300">
                          已屏蔽被Ban {recalled.filteredByBanCount} 条
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={onOpenHeuristicsDrawer}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#38bdf8]/45 bg-[#38bdf8]/10 px-2.5 py-1 text-xs text-[#38bdf8] hover:bg-[#38bdf8]/20"
                      >
                        打开经验库 / 新增
                      </button>

                      {aiEnabled ? (
                        <button
                          type="button"
                          disabled={aiLoading}
                          onClick={() => void handleRunGuideAiDiagnosis(card)}
                          className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1 text-xs font-semibold text-slate-950 transition hover:bg-amber-300 disabled:opacity-50"
                        >
                          {aiLoading ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              诊断中...
                            </>
                          ) : (
                            <>
                              <Sparkles className="h-3.5 w-3.5" />
                              用 AI 诊断本局变阵/外挂
                            </>
                          )}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={onOpenAiSettings}
                          className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#243247] bg-[#0b0f17] px-2.5 py-1 text-xs text-slate-300 hover:border-[#38bdf8]/50"
                        >
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                          离线零请求 · 可选配 AI 诊断
                        </button>
                      )}
                    </div>
                  </div>

                  {/* AI Diagnosis Output (only when triggered with API key) */}
                  {aiLoading && (
                    <div className="mt-3 flex items-center justify-between rounded-xl border border-amber-500/35 bg-[#0b0f17] p-3 text-xs text-amber-200">
                      <span>正在结合本局 Ban 池与存活经验库诊断「{card.title}」变阵与外挂...</span>
                      <button
                        type="button"
                        onClick={() => abortRef.current?.abort()}
                        className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/15 px-2 py-1 text-red-200"
                      >
                        <Square className="h-3 w-3" />
                        取消
                      </button>
                    </div>
                  )}

                  {aiError && (
                    <div className="mt-3 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">
                      {aiError}
                    </div>
                  )}

                  {aiReply && (
                    <div className="mt-3 space-y-2.5 rounded-xl border border-amber-500/35 bg-[#0b0f17]/95 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-amber-300">
                          AI 本局变阵 / 外挂诊断结果
                        </span>
                        <button
                          type="button"
                          onClick={() => openSaveAiHeuristic(card)}
                          className="inline-flex items-center gap-1 rounded-md border border-emerald-500/45 bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25"
                        >
                          <BookmarkPlus className="h-3.5 w-3.5" />
                          收录为本地经验
                        </button>
                      </div>
                      <div className="whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-200">
                        {aiReply}
                      </div>

                      {savingAiDraft && (
                        <div className="space-y-2 rounded-lg border border-emerald-500/35 bg-[#161f2e] p-3">
                          <div className="text-xs font-semibold text-emerald-300">
                            快速收录到本地实战经验库
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <input
                              type="text"
                              value={draftTitle}
                              onChange={(e) => setDraftTitle(e.target.value)}
                              placeholder="经验标题"
                              className="rounded border border-[#243247] bg-[#0b0f17] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#38bdf8] focus:outline-none"
                            />
                            <select
                              value={draftCategory}
                              onChange={(e) =>
                                setDraftCategory(e.target.value as HeuristicCategory)
                              }
                              className="rounded border border-[#243247] bg-[#0b0f17] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#38bdf8] focus:outline-none"
                            >
                              {HEURISTIC_CATEGORY_LIST.map((cat) => (
                                <option key={cat.id} value={cat.id}>
                                  {cat.label}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              value={draftSummary}
                              onChange={(e) => setDraftSummary(e.target.value)}
                              placeholder="一句话要点"
                              className="rounded border border-[#243247] bg-[#0b0f17] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#38bdf8] focus:outline-none sm:col-span-2"
                            />
                          </div>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setSavingAiDraft(false)}
                              className="rounded px-2.5 py-1 text-xs text-slate-400 hover:text-white"
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveAiHeuristic(card)}
                              className="rounded bg-emerald-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                            >
                              确认收录
                            </button>
                          </div>
                        </div>
                      )}

                      {draftSavedMsg && (
                        <div className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs text-emerald-200">
                          {draftSavedMsg}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Offline Recalled Heuristic Cards */}
                  <div className="mt-3 space-y-2.5">
                    {recalled.items.length === 0 ? (
                      <div className="rounded-xl border border-[#243247] bg-[#0b0f17]/70 p-4 text-xs text-slate-400">
                        当前 Ban 池下暂无与该流派直接命中的经验条目，可点击「打开经验库 / 新增」浏览全库或记录个人实战心得。
                      </div>
                    ) : (
                      recalled.items.map(({ heuristic: h, matchedReasons }) => {
                        const catMeta = HEURISTIC_CATEGORY_MAP[h.category];
                        return (
                          <div
                            key={h.id}
                            className="rounded-xl border border-[#243247] bg-[#0b0f17]/85 p-3.5"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${catMeta.badgeClass}`}
                              >
                                {catMeta.label}
                              </span>
                              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                                {HEURISTIC_STAGE_LABELS[h.stage]}
                              </span>
                              {matchedReasons.map((r, i) => (
                                <span
                                  key={i}
                                  className="rounded bg-[#161f2e] px-1.5 py-0.5 text-[10px] text-sky-300"
                                >
                                  {r}
                                </span>
                              ))}
                            </div>
                            <h3 className="mt-1.5 text-xs font-bold text-slate-100 sm:text-sm">
                              {h.title}
                            </h3>
                            <p className="mt-1 break-words text-xs font-medium leading-relaxed text-sky-200">
                              {h.summary}
                            </p>
                            {h.detail && h.detail !== h.summary && (
                              <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-300">
                                {h.detail}
                              </p>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </section>

                {/* Sources Footer */}
                {card.sources.length > 0 && (
                  <section className="rounded-xl border border-[#243247] bg-[#111827]/70 px-4 py-3 text-[11px] text-slate-400">
                    <div className="font-semibold text-slate-300">攻略参考来源</div>
                    <div className="mt-1 space-y-1">
                      {card.sources.map((src, idx) => (
                        <div key={idx} className="break-words">
                          [{src.platform}] {src.author} — {src.title} ({src.publishedAt})
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            );
          })()
        )}
      </div>
    </div>
  );
}
