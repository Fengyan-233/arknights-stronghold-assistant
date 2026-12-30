import type {
  HeuristicCategory,
  PracticalRatingTier,
  RecommendSortMode,
  TacticalHeuristic,
  VerificationStatus,
} from '@weishu/shared-types';

export interface BadgeStyleSpec {
  label: string;
  className: string;
}

export const VERIFICATION_BADGE_MAP: Record<VerificationStatus, BadgeStyleSpec> = {
  verified: {
    label: '实战已验',
    className: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200',
  },
  needs_review: {
    label: '热修待复核',
    className: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
  },
  theorycrafted: {
    label: '理论构筑·降权',
    className: 'border-purple-500/40 bg-purple-500/15 text-purple-200',
  },
};

export interface PracticalTierStyleSpec {
  tier: PracticalRatingTier;
  label: string;
  pillClass: string;
  cardClass: string;
  scoreClass: string;
}

export const PRACTICAL_TIER_STYLE: Record<PracticalRatingTier, PracticalTierStyleSpec> = {
  S: {
    tier: 'S',
    label: 'S',
    pillClass: 'border-amber-400/60 bg-amber-500/20 text-amber-200',
    cardClass: 'border-amber-400/45 bg-amber-500/10',
    scoreClass: 'text-amber-300',
  },
  A: {
    tier: 'A',
    label: 'A',
    pillClass: 'border-[#38bdf8]/55 bg-[#38bdf8]/15 text-sky-200',
    cardClass: 'border-[#38bdf8]/40 bg-[#38bdf8]/10',
    scoreClass: 'text-[#38bdf8]',
  },
  B: {
    tier: 'B',
    label: 'B',
    pillClass: 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200',
    cardClass: 'border-emerald-500/35 bg-emerald-500/10',
    scoreClass: 'text-emerald-300',
  },
  C: {
    tier: 'C',
    label: 'C',
    pillClass: 'border-slate-500/50 bg-slate-700/40 text-slate-300',
    cardClass: 'border-slate-600/50 bg-slate-800/40',
    scoreClass: 'text-slate-300',
  },
};

export interface RecommendSortOption {
  id: RecommendSortMode;
  label: string;
  shortDesc: string;
}

export const RECOMMEND_SORT_OPTIONS: readonly RecommendSortOption[] = [
  { id: 'balanced', label: '综合推荐', shortDesc: '成型与上限均衡' },
  { id: 'formation', label: '最易成型', shortDesc: '优先经济与检索平滑' },
  { id: 'ceiling', label: '最高上限', shortDesc: '优先叠层与增幅手存活' },
];

export interface HeuristicCategoryMeta {
  id: HeuristicCategory;
  label: string;
  shortLabel: string;
  badgeClass: string;
}

export const HEURISTIC_CATEGORY_LIST: readonly HeuristicCategoryMeta[] = [
  {
    id: 'borrowed_stacker',
    label: '外借叠层手',
    shortLabel: '外借叠层',
    badgeClass: 'border-amber-500/45 bg-amber-500/15 text-amber-200',
  },
  {
    id: 'cross_bond_aim',
    label: '跨阵营站位对准',
    shortLabel: '站位对准',
    badgeClass: 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200',
  },
  {
    id: 'economy_plugin',
    label: '经济外挂插件',
    shortLabel: '经济外挂',
    badgeClass: 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200',
  },
  {
    id: 'transfer_terminal',
    label: '转职终局终端',
    shortLabel: '转职终端',
    badgeClass: 'border-purple-500/45 bg-purple-500/15 text-purple-200',
  },
  {
    id: 'anti_pitfall',
    label: '避坑与机制陷阱',
    shortLabel: '避坑机制',
    badgeClass: 'border-rose-500/45 bg-rose-500/15 text-rose-200',
  },
  {
    id: 'pivot_rule',
    label: 'Ban位变阵与平转',
    shortLabel: '变阵平转',
    badgeClass: 'border-indigo-500/45 bg-indigo-500/15 text-indigo-200',
  },
];

export const HEURISTIC_CATEGORY_MAP: Record<HeuristicCategory, HeuristicCategoryMeta> =
  Object.fromEntries(
    HEURISTIC_CATEGORY_LIST.map((item) => [item.id, item]),
  ) as Record<HeuristicCategory, HeuristicCategoryMeta>;

export const HEURISTIC_STAGE_LABELS: Record<TacticalHeuristic['stage'], string> = {
  early: '前期 (1-3本)',
  mid: '道中 (4-5本)',
  late: '后期 (6本成型)',
  boss: 'Boss 决战',
  any: '全阶段',
};

export interface QuickAiPromptSpec {
  id: string;
  label: string;
  category: HeuristicCategory;
  prompt: string;
}

export const QUICK_AI_HEURISTIC_PROMPTS: readonly QuickAiPromptSpec[] = [
  {
    id: 'borrowed_stacker_scan',
    label: '🔍 挖掘本局外借叠层与外挂',
    category: 'borrowed_stacker',
    prompt:
      '基于当前 Ban 池与存活的通用/辅助叠层手，帮我挖掘前 2 个推荐流派在道中与后期可外借的跨阵营叠层手、站位对准方案与替换时机（严禁编造被 Ban 干员）。',
  },
  {
    id: 'ban_pivot_econ',
    label: '⚖️ Ban池变阵与经济位优化',
    category: 'economy_plugin',
    prompt:
      '结合当前存活的远见/奇迹/投资人经济外挂与被 Ban 阻塞情况，给出本局最优的前中期经济插件挂法、升本判断节点以及防卡死平转预案。',
  },
];

export function isValidHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const url = new URL(trimmed);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function buildChatCompletionsUrl(baseUrl: string): string {
  const cleaned = baseUrl.trim().replace(/\/+$/, '');
  if (cleaned.endsWith('/chat/completions')) {
    return cleaned;
  }
  return `${cleaned}/chat/completions`;
}

function escapeYamlScalar(value: string): string {
  const normalized = value.replace(/\r\n/g, '\n');
  if (normalized.includes('\n')) {
    const indented = normalized
      .split('\n')
      .map((line) => `      ${line}`)
      .join('\n');
    return `|\n${indented}`;
  }
  return JSON.stringify(normalized);
}

function formatYamlStringList(items: string[]): string {
  if (items.length === 0) return '[]';
  return `[${items.map((item) => JSON.stringify(item)).join(', ')}]`;
}

/**
 * Serializes heuristics into clean YAML ready to paste/merge into `data/knowledge/heuristics.yaml`.
 */
export function serializeHeuristicsToYaml(items: TacticalHeuristic[]): string {
  if (items.length === 0) {
    return 'heuristics: []\n';
  }
  const lines: string[] = ['heuristics:'];
  for (const h of items) {
    lines.push(`  - id: ${JSON.stringify(h.id)}`);
    lines.push(`    category: ${h.category}`);
    lines.push(`    title: ${escapeYamlScalar(h.title)}`);
    lines.push(`    summary: ${escapeYamlScalar(h.summary)}`);
    lines.push(`    detail: ${escapeYamlScalar(h.detail)}`);
    lines.push(`    requiredAliveUnits: ${formatYamlStringList(h.requiredAliveUnits)}`);
    lines.push(`    requiredAliveBonds: ${formatYamlStringList(h.requiredAliveBonds)}`);
    lines.push(`    relatedUnitIds: ${formatYamlStringList(h.relatedUnitIds)}`);
    lines.push(`    relatedBondIds: ${formatYamlStringList(h.relatedBondIds)}`);
    lines.push(`    applicableArchetypeIds: ${formatYamlStringList(h.applicableArchetypeIds)}`);
    lines.push(`    stage: ${h.stage}`);
    lines.push(`    origin: ${h.origin}`);
    lines.push(`    verified: ${h.verified ? 'true' : 'false'}`);
    if (h.sourceNote && h.sourceNote.trim()) {
      lines.push(`    sourceNote: ${escapeYamlScalar(h.sourceNote.trim())}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

const VALID_CATEGORIES = new Set<string>(HEURISTIC_CATEGORY_LIST.map((c) => c.id));
const VALID_STAGES = new Set<string>(['early', 'mid', 'late', 'boss', 'any']);
const VALID_ORIGINS = new Set<string>(['manual', 'community_extracted', 'ai_discovered']);

export function parseHeuristicsJson(raw: string): TacticalHeuristic[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('JSON 解析失败，请检查格式是否正确。');
  }

  const list = Array.isArray(parsed)
    ? parsed
    : parsed &&
        typeof parsed === 'object' &&
        Array.isArray((parsed as { heuristics?: unknown }).heuristics)
      ? (parsed as { heuristics: unknown[] }).heuristics
      : null;

  if (!list) {
    throw new Error('JSON 必须是经验数组 [...] 或包含 heuristics 数组的对象。');
  }

  const toStrArray = (v: unknown): string[] =>
    Array.isArray(v)
      ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim())
      : [];

  const result: TacticalHeuristic[] = [];
  for (let i = 0; i < list.length; i++) {
    const item = list[i] as Partial<TacticalHeuristic> | null;
    if (!item || typeof item !== 'object') continue;
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    const summary = typeof item.summary === 'string' ? item.summary.trim() : '';
    if (!title || !summary) continue;

    const id =
      typeof item.id === 'string' && item.id.trim()
        ? item.id.trim()
        : `user_import_${Date.now()}_${i}`;

    result.push({
      id,
      category:
        typeof item.category === 'string' && VALID_CATEGORIES.has(item.category)
          ? (item.category as HeuristicCategory)
          : 'anti_pitfall',
      title,
      summary,
      detail:
        typeof item.detail === 'string' && item.detail.trim()
          ? item.detail.trim()
          : summary,
      requiredAliveUnits: toStrArray(item.requiredAliveUnits),
      requiredAliveBonds: toStrArray(item.requiredAliveBonds),
      relatedUnitIds: toStrArray(item.relatedUnitIds),
      relatedBondIds: toStrArray(item.relatedBondIds),
      applicableArchetypeIds: toStrArray(item.applicableArchetypeIds),
      stage:
        typeof item.stage === 'string' && VALID_STAGES.has(item.stage)
          ? (item.stage as TacticalHeuristic['stage'])
          : 'any',
      origin:
        typeof item.origin === 'string' && VALID_ORIGINS.has(item.origin)
          ? (item.origin as TacticalHeuristic['origin'])
          : 'manual',
      verified: Boolean(item.verified),
      sourceNote:
        typeof item.sourceNote === 'string' && item.sourceNote.trim()
          ? item.sourceNote.trim()
          : undefined,
    });
  }

  if (result.length === 0) {
    throw new Error('未解析到有效的经验条目（每条至少需要 title 和 summary）。');
  }
  return result;
}

export function createUserHeuristicId(prefix = 'user'): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}
