import { useMemo, useRef, useState } from 'react';
import type {
  BanSimulationResult,
  HeuristicCategory,
  StrongholdBundle,
  TacticalHeuristic,
} from '@weishu/shared-types';
import {
  BookMarked,
  Check,
  Copy,
  Download,
  Edit3,
  FileCode2,
  Filter,
  Plus,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { SelectedEntity } from '../panels/contracts';
import {
  createUserHeuristicId,
  HEURISTIC_CATEGORY_LIST,
  HEURISTIC_CATEGORY_MAP,
  HEURISTIC_STAGE_LABELS,
  parseHeuristicsJson,
  serializeHeuristicsToYaml,
} from '../panels/recommendHelpers';
import { selectBondById, selectUnitById } from '../store/selectors';
import { BondIcon, UnitAvatar } from './EntityIcons';

export interface HeuristicsDrawerProps {
  open: boolean;
  bundle: StrongholdBundle;
  banResult: BanSimulationResult;
  userHeuristics: TacticalHeuristic[];
  focusArchetypeId?: string | null;
  onAdd: (h: TacticalHeuristic) => void;
  onUpdate: (id: string, patch: Partial<TacticalHeuristic>) => void;
  onDelete: (id: string) => void;
  onImport: (items: TacticalHeuristic[], mode?: 'merge' | 'replace') => void;
  onSelectEntity?: (entity: SelectedEntity) => void;
  onClose: () => void;
}

interface HeuristicFormState {
  id: string | null;
  title: string;
  category: HeuristicCategory;
  stage: TacticalHeuristic['stage'];
  summary: string;
  detail: string;
  unitIdsText: string;
  bondIdsText: string;
  archetypeIdsText: string;
  sourceNote: string;
}

function emptyFormState(defaultArchetypeId?: string | null): HeuristicFormState {
  return {
    id: null,
    title: '',
    category: 'borrowed_stacker',
    stage: 'any',
    summary: '',
    detail: '',
    unitIdsText: '',
    bondIdsText: '',
    archetypeIdsText: defaultArchetypeId ?? '',
    sourceNote: '',
  };
}

function parseCsvIds(text: string): string[] {
  return Array.from(
    new Set(
      text
        .split(/[,，\s]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  );
}

function resolveUnitIdsInput(bundle: StrongholdBundle, rawText: string): string[] {
  const tokens = parseCsvIds(rawText);
  return tokens.map((token) => {
    const byId = bundle.units.find((u) => u.charId === token || u.chessId === token);
    if (byId) return byId.charId;
    const byName = bundle.units.find((u) => u.name === token);
    return byName ? byName.charId : token;
  });
}

function resolveBondIdsInput(bundle: StrongholdBundle, rawText: string): string[] {
  const tokens = parseCsvIds(rawText);
  return tokens.map((token) => {
    const byId = bundle.bonds.find((b) => b.bondId === token);
    if (byId) return byId.bondId;
    const byName = bundle.bonds.find((b) => b.name === token);
    return byName ? byName.bondId : token;
  });
}

function isUnitAlive(banResult: BanSimulationResult, id: string): boolean {
  if (banResult.unitStatuses[id]?.alive === true) return true;
  return (
    banResult.aliveUnitCharIds.includes(id) ||
    banResult.aliveUnitChessIds.includes(id)
  );
}

function triggerDownload(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function HeuristicsDrawer({
  open,
  bundle,
  banResult,
  userHeuristics,
  focusArchetypeId,
  onAdd,
  onUpdate,
  onDelete,
  onImport,
  onSelectEntity,
  onClose,
}: HeuristicsDrawerProps) {
  const [selectedCategory, setSelectedCategory] = useState<HeuristicCategory | 'all'>('all');
  const [onlyAlive, setOnlyAlive] = useState(true);
  const [onlyMine, setOnlyMine] = useState(false);
  const [query, setQuery] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<HeuristicFormState>(() => emptyFormState(focusArchetypeId));
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [yamlPreview, setYamlPreview] = useState<string | null>(null);
  const [copiedYaml, setCopiedYaml] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const userIdSet = useMemo(() => new Set(userHeuristics.map((h) => h.id)), [userHeuristics]);

  const bannedBondSet = useMemo(
    () => new Set([...banResult.effectiveBannedBondIds, ...banResult.modeInactiveBondIds]),
    [banResult.effectiveBannedBondIds, banResult.modeInactiveBondIds],
  );

  const allEntries = useMemo(() => {
    const map = new Map<string, { heuristic: TacticalHeuristic; isUser: boolean }>();
    for (const h of bundle.heuristics ?? []) {
      map.set(h.id, { heuristic: h, isUser: false });
    }
    for (const h of userHeuristics) {
      map.set(h.id, { heuristic: h, isUser: true });
    }

    return Array.from(map.values()).map(({ heuristic, isUser }) => {
      const bannedBonds = heuristic.requiredAliveBonds.filter((b) => bannedBondSet.has(b));
      const bannedUnits = heuristic.requiredAliveUnits.filter((u) => !isUnitAlive(banResult, u));
      const alive = bannedBonds.length === 0 && bannedUnits.length === 0;
      return {
        heuristic,
        isUser,
        alive,
        bannedBonds,
        bannedUnits,
      };
    });
  }, [bundle.heuristics, userHeuristics, bannedBondSet, banResult]);

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allEntries.filter((entry) => {
      if (onlyAlive && !entry.alive) return false;
      if (onlyMine && !entry.isUser) return false;
      if (selectedCategory !== 'all' && entry.heuristic.category !== selectedCategory) return false;
      if (q) {
        const hay =
          `${entry.heuristic.title} ${entry.heuristic.summary} ${entry.heuristic.detail} ${entry.heuristic.id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allEntries, onlyAlive, onlyMine, selectedCategory, query]);

  const stats = useMemo(() => {
    const total = allEntries.length;
    const aliveCount = allEntries.filter((e) => e.alive).length;
    return {
      total,
      aliveCount,
      bannedCount: total - aliveCount,
      builtInCount: (bundle.heuristics ?? []).length,
      userCount: userHeuristics.length,
    };
  }, [allEntries, bundle.heuristics, userHeuristics.length]);

  if (!open) return null;

  const openNewForm = () => {
    setForm(emptyFormState(focusArchetypeId));
    setShowForm(true);
    setFeedback(null);
  };

  const openEditForm = (h: TacticalHeuristic) => {
    setForm({
      id: h.id,
      title: h.title,
      category: h.category,
      stage: h.stage,
      summary: h.summary,
      detail: h.detail,
      unitIdsText: Array.from(new Set([...h.requiredAliveUnits, ...h.relatedUnitIds])).join(', '),
      bondIdsText: Array.from(new Set([...h.requiredAliveBonds, ...h.relatedBondIds])).join(', '),
      archetypeIdsText: h.applicableArchetypeIds.join(', '),
      sourceNote: h.sourceNote ?? '',
    });
    setShowForm(true);
    setFeedback(null);
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    const title = form.title.trim();
    const summary = form.summary.trim();
    const detail = form.detail.trim() || summary;
    if (!title || !summary) {
      setFeedback({ kind: 'err', text: '请填写经验标题与一句话摘要。' });
      return;
    }

    const resolvedUnits = resolveUnitIdsInput(bundle, form.unitIdsText);
    const resolvedBonds = resolveBondIdsInput(bundle, form.bondIdsText);
    const archetypeIds = parseCsvIds(form.archetypeIdsText);

    if (form.id && userIdSet.has(form.id)) {
      onUpdate(form.id, {
        title,
        category: form.category,
        stage: form.stage,
        summary,
        detail,
        requiredAliveUnits: resolvedUnits,
        relatedUnitIds: resolvedUnits,
        requiredAliveBonds: resolvedBonds,
        relatedBondIds: resolvedBonds,
        applicableArchetypeIds: archetypeIds,
        sourceNote: form.sourceNote.trim() || undefined,
      });
      setFeedback({ kind: 'ok', text: `已更新本地经验「${title}」。` });
    } else {
      const next: TacticalHeuristic = {
        id: createUserHeuristicId('user'),
        category: form.category,
        title,
        summary,
        detail,
        requiredAliveUnits: resolvedUnits,
        requiredAliveBonds: resolvedBonds,
        relatedUnitIds: resolvedUnits,
        relatedBondIds: resolvedBonds,
        applicableArchetypeIds: archetypeIds,
        stage: form.stage,
        origin: 'manual',
        verified: false,
        sourceNote: form.sourceNote.trim() || '本地手录实战经验',
      };
      onAdd(next);
      setFeedback({ kind: 'ok', text: `已保存本地经验「${title}」（已写入 localStorage）。` });
    }

    setShowForm(false);
    setForm(emptyFormState(focusArchetypeId));
  };

  const handleExportYaml = () => {
    const targetList = userHeuristics.length > 0 ? userHeuristics : allEntries.map((e) => e.heuristic);
    const yaml = serializeHeuristicsToYaml(targetList);
    setYamlPreview(yaml);
    triggerDownload(
      userHeuristics.length > 0 ? 'my_heuristics.yaml' : 'weishu_heuristics_all.yaml',
      yaml,
      'text/yaml;charset=utf-8',
    );
    setFeedback({
      kind: 'ok',
      text: `已导出 ${targetList.length} 条经验为 YAML（可直接合并到 data/knowledge/heuristics.yaml）。`,
    });
  };

  const handleCopyYaml = async () => {
    if (!yamlPreview) return;
    try {
      await navigator.clipboard.writeText(yamlPreview);
      setCopiedYaml(true);
      setTimeout(() => setCopiedYaml(false), 1800);
    } catch {
      setFeedback({ kind: 'err', text: '浏览器限制了剪贴板访问，请从下方预览框手动复制。' });
    }
  };

  const handleExportJson = () => {
    const targetList = userHeuristics.length > 0 ? userHeuristics : allEntries.map((e) => e.heuristic);
    triggerDownload(
      'weishu_user_heuristics.json',
      JSON.stringify({ heuristics: targetList }, null, 2),
      'application/json;charset=utf-8',
    );
    setFeedback({ kind: 'ok', text: `已导出 ${targetList.length} 条经验为 JSON。` });
  };

  const handleImportJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseHeuristicsJson(text);
      onImport(parsed, 'merge');
      setFeedback({ kind: 'ok', text: `成功导入并合并 ${parsed.length} 条本地经验！` });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : '导入 JSON 失败。',
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="实战战术经验库管理"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-2xl flex-col border-l border-[#243247] bg-[#0b0f17] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#243247] bg-[#111827] px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <BookMarked className="h-4 w-4 shrink-0 text-[#38bdf8]" />
              <h2 className="truncate text-sm font-bold text-slate-100">
                实战战术经验库（双层 Ban 过滤召回）
              </h2>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-400">
              内置 {stats.builtInCount} 条 · 本地 {stats.userCount} 条 · 本局存活{' '}
              <span className="font-mono text-emerald-300">{stats.aliveCount}</span> 条（已过滤被 Ban{' '}
              <span className="font-mono text-red-300">{stats.bannedCount}</span> 条）
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-800 hover:text-white"
            aria-label="关闭经验库抽屉"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Action & Filter Toolbar */}
        <div className="space-y-2.5 border-b border-[#243247] bg-[#111827]/70 px-4 py-3 sm:px-5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={openNewForm}
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg bg-[#38bdf8] px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-sky-300"
            >
              <Plus className="h-3.5 w-3.5" />
              新增本地经验
            </button>
            <button
              type="button"
              onClick={handleExportYaml}
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-amber-500/45 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-200 transition hover:bg-amber-500/20"
            >
              <FileCode2 className="h-3.5 w-3.5" />
              导出 YAML
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-[#243247] bg-[#161f2e] px-2.5 py-1.5 text-xs text-slate-200 transition hover:border-[#38bdf8]/50"
            >
              <Download className="h-3.5 w-3.5" />
              导出 JSON
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-[#243247] bg-[#161f2e] px-2.5 py-1.5 text-xs text-slate-200 transition hover:border-[#38bdf8]/50"
            >
              <Upload className="h-3.5 w-3.5" />
              导入 JSON
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) => void handleImportJsonFile(e)}
              className="hidden"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[180px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索标题、干员名或技巧关键词..."
                className="w-full rounded-lg border border-[#243247] bg-[#0b0f17] py-1.5 pl-8 pr-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#38bdf8] focus:outline-none"
              />
            </div>

            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#243247] bg-[#161f2e] px-2.5 py-1.5 text-[11px] text-slate-200">
              <input
                type="checkbox"
                checked={onlyAlive}
                onChange={(e) => setOnlyAlive(e.target.checked)}
                className="accent-[#38bdf8]"
              />
              仅看本局存活
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#243247] bg-[#161f2e] px-2.5 py-1.5 text-[11px] text-slate-200">
              <input
                type="checkbox"
                checked={onlyMine}
                onChange={(e) => setOnlyMine(e.target.checked)}
                className="accent-amber-400"
              />
              仅看本地 ({stats.userCount})
            </label>
          </div>

          {/* Category Filter Chips */}
          <div className="flex flex-wrap items-center gap-1.5">
            <Filter className="h-3.5 w-3.5 text-slate-500" />
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`rounded-md border px-2 py-1 text-[11px] transition ${
                selectedCategory === 'all'
                  ? 'border-[#38bdf8]/60 bg-[#38bdf8]/20 font-semibold text-[#38bdf8]'
                  : 'border-[#243247] bg-[#0b0f17] text-slate-400 hover:text-slate-200'
              }`}
            >
              全部
            </button>
            {HEURISTIC_CATEGORY_LIST.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`rounded-md border px-2 py-1 text-[11px] transition ${
                  selectedCategory === cat.id
                    ? `${cat.badgeClass} font-semibold`
                    : 'border-[#243247] bg-[#0b0f17] text-slate-400 hover:text-slate-200'
                }`}
              >
                {cat.shortLabel}
              </button>
            ))}
          </div>

          {feedback && (
            <div
              className={`rounded-lg border px-3 py-2 text-xs ${
                feedback.kind === 'ok'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                  : 'border-red-500/40 bg-red-500/10 text-red-200'
              }`}
            >
              {feedback.text}
            </div>
          )}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3.5 sm:px-5">
          {/* YAML Preview Box */}
          {yamlPreview && (
            <div className="rounded-xl border border-amber-500/35 bg-[#111827] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-amber-200">
                  YAML 导出预览（可直接粘贴到 data/knowledge/heuristics.yaml）
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyYaml()}
                    className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-2 py-1 text-[11px] text-amber-200 hover:bg-amber-500/25"
                  >
                    {copiedYaml ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copiedYaml ? '已复制' : '复制 YAML'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setYamlPreview(null)}
                    className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <pre className="mt-2 max-h-48 overflow-auto rounded-lg border border-[#243247] bg-[#0b0f17] p-2.5 font-mono text-[10px] leading-relaxed text-slate-300">
                {yamlPreview}
              </pre>
            </div>
          )}

          {/* Create / Edit Form */}
          {showForm && (
            <form
              onSubmit={handleSubmitForm}
              className="space-y-3 rounded-xl border border-[#38bdf8]/45 bg-[#161f2e]/95 p-4"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#38bdf8]">
                  {form.id ? '编辑本地实战经验' : '新增本地实战经验（离线持久化）'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="space-y-1 sm:col-span-2">
                  <label className="block text-[11px] text-slate-300">标题 *</label>
                  <input
                    type="text"
                    required
                    value={form.title}
                    onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                    placeholder="例：炎阵道中借用佩佩+凛御银灰帮仇白叠灵巧"
                    className="w-full rounded-lg border border-[#243247] bg-[#0b0f17] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#38bdf8] focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] text-slate-300">经验分类</label>
                  <select
                    value={form.category}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, category: e.target.value as HeuristicCategory }))
                    }
                    className="w-full rounded-lg border border-[#243247] bg-[#0b0f17] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#38bdf8] focus:outline-none"
                  >
                    {HEURISTIC_CATEGORY_LIST.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] text-slate-300">适用阶段</label>
                  <select
                    value={form.stage}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        stage: e.target.value as TacticalHeuristic['stage'],
                      }))
                    }
                    className="w-full rounded-lg border border-[#243247] bg-[#0b0f17] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#38bdf8] focus:outline-none"
                  >
                    {(['any', 'early', 'mid', 'late', 'boss'] as const).map((st) => (
                      <option key={st} value={st}>
                        {HEURISTIC_STAGE_LABELS[st]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label className="block text-[11px] text-slate-300">一句话要点 *</label>
                  <input
                    type="text"
                    required
                    value={form.summary}
                    onChange={(e) => setForm((f) => ({ ...f, summary: e.target.value }))}
                    placeholder="简明概括触发条件与收益..."
                    className="w-full rounded-lg border border-[#243247] bg-[#0b0f17] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#38bdf8] focus:outline-none"
                  />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label className="block text-[11px] text-slate-300">详细操作与站位说明</label>
                  <textarea
                    rows={3}
                    value={form.detail}
                    onChange={(e) => setForm((f) => ({ ...f, detail: e.target.value }))}
                    placeholder="记录站位对准、升本/替换节点或 Ban 位应对细节..."
                    className="w-full rounded-lg border border-[#243247] bg-[#0b0f17] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#38bdf8] focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] text-slate-300">
                    关联/需存活干员（支持干员中文名或 charId，逗号分隔）
                  </label>
                  <input
                    type="text"
                    value={form.unitIdsText}
                    onChange={(e) => setForm((f) => ({ ...f, unitIdsText: e.target.value }))}
                    placeholder="例：佩佩, 凛御银灰, 仇白"
                    className="w-full rounded-lg border border-[#243247] bg-[#0b0f17] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#38bdf8] focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] text-slate-300">
                    关联/需存活盟约（支持中文名或 bondId，逗号分隔）
                  </label>
                  <input
                    type="text"
                    value={form.bondIdsText}
                    onChange={(e) => setForm((f) => ({ ...f, bondIdsText: e.target.value }))}
                    placeholder="例：炎, 灵巧, 远见"
                    className="w-full rounded-lg border border-[#243247] bg-[#0b0f17] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#38bdf8] focus:outline-none"
                  />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label className="block text-[11px] text-slate-300">
                    适用流派 ID（留空表示全流派通用，多个用逗号分隔）
                  </label>
                  <input
                    type="text"
                    value={form.archetypeIdsText}
                    onChange={(e) => setForm((f) => ({ ...f, archetypeIdsText: e.target.value }))}
                    placeholder="留空 = 全流派通用；或填 archetypeId"
                    className="w-full rounded-lg border border-[#243247] bg-[#0b0f17] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#38bdf8] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="rounded-lg border border-[#243247] px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#38bdf8] px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-300"
                >
                  {form.id ? '保存修改' : '保存到本地经验库'}
                </button>
              </div>
            </form>
          )}

          {/* Heuristics Cards */}
          {filteredEntries.length === 0 ? (
            <div className="rounded-xl border border-[#243247] bg-[#161f2e]/60 p-8 text-center text-xs text-slate-400">
              当前筛选条件下暂无匹配的实战经验。可取消「仅看本局存活」或点击「新增本地经验」录入。
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredEntries.map(({ heuristic: h, isUser, alive, bannedBonds, bannedUnits }) => {
                const catMeta = HEURISTIC_CATEGORY_MAP[h.category];
                const allUnits = Array.from(new Set([...h.requiredAliveUnits, ...h.relatedUnitIds]));
                const allBonds = Array.from(new Set([...h.requiredAliveBonds, ...h.relatedBondIds]));

                return (
                  <div
                    key={h.id}
                    className={`rounded-xl border p-3.5 transition ${
                      alive
                        ? 'border-[#243247] bg-[#161f2e]/85'
                        : 'border-red-500/35 bg-red-950/15 opacity-75'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${catMeta.badgeClass}`}
                          >
                            {catMeta.label}
                          </span>
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                            {HEURISTIC_STAGE_LABELS[h.stage]}
                          </span>
                          {isUser ? (
                            <span className="inline-flex items-center gap-0.5 rounded border border-amber-400/50 bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-200">
                              <Sparkles className="h-2.5 w-2.5" />
                              {h.origin === 'ai_discovered' ? 'AI 收录' : '本地经验'}
                            </span>
                          ) : (
                            <span className="rounded border border-slate-600/60 bg-slate-800/70 px-1.5 py-0.5 text-[10px] text-slate-300">
                              内置库
                            </span>
                          )}
                          {!alive && (
                            <span className="inline-flex items-center gap-0.5 rounded border border-red-500/50 bg-red-500/15 px-1.5 py-0.5 text-[10px] text-red-200">
                              <ShieldAlert className="h-2.5 w-2.5" />
                              本局已被 Ban 屏蔽
                            </span>
                          )}
                        </div>
                        <h3 className="mt-1.5 text-sm font-bold text-slate-100">{h.title}</h3>
                      </div>

                      {isUser && (
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditForm(h)}
                            className="rounded-md border border-[#243247] bg-[#0b0f17] p-1.5 text-slate-300 hover:border-[#38bdf8]/50 hover:text-[#38bdf8]"
                            title="编辑"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDelete(h.id)}
                            className="rounded-md border border-[#243247] bg-[#0b0f17] p-1.5 text-slate-300 hover:border-red-500/50 hover:text-red-300"
                            title="删除"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    <p className="mt-1.5 text-xs font-medium text-sky-200">{h.summary}</p>
                    {h.detail && h.detail !== h.summary && (
                      <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-slate-300">
                        {h.detail}
                      </p>
                    )}

                    {!alive && (
                      <div className="mt-2 rounded-lg border border-red-500/30 bg-red-950/30 px-2.5 py-1.5 text-[11px] text-red-200">
                        失效原因：
                        {bannedBonds.length > 0 &&
                          ` 盟约被Ban(${bannedBonds.map((b) => selectBondById(bundle, b)?.name ?? b).join('、')})`}
                        {bannedUnits.length > 0 &&
                          ` 干员被Ban(${bannedUnits.map((u) => selectUnitById(bundle, u)?.name ?? u).join('、')})`}
                      </div>
                    )}

                    {/* Unit & Bond Tags */}
                    {(allUnits.length > 0 || allBonds.length > 0) && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        {allBonds.map((bId) => {
                          const bond = selectBondById(bundle, bId);
                          const isBanned = bannedBondSet.has(bId);
                          if (!bond) {
                            return (
                              <span
                                key={bId}
                                className="rounded border border-[#243247] bg-[#0b0f17] px-1.5 py-0.5 text-[10px] text-slate-400"
                              >
                                {bId}
                              </span>
                            );
                          }
                          return (
                            <button
                              key={bId}
                              type="button"
                              onClick={() => onSelectEntity?.({ kind: 'bond', id: bond.bondId })}
                              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] transition ${
                                isBanned
                                  ? 'border-red-500/40 bg-red-950/30 text-red-300 line-through'
                                  : 'border-[#243247] bg-[#0b0f17] text-slate-200 hover:border-[#38bdf8]/50'
                              }`}
                            >
                              <BondIcon bond={bond} size="xs" banned={isBanned} />
                              {bond.name}
                            </button>
                          );
                        })}

                        {allUnits.map((uId) => {
                          const unit = selectUnitById(bundle, uId);
                          const isBanned = !isUnitAlive(banResult, uId);
                          if (!unit) {
                            return (
                              <span
                                key={uId}
                                className="rounded border border-[#243247] bg-[#0b0f17] px-1.5 py-0.5 text-[10px] text-slate-400"
                              >
                                {uId}
                              </span>
                            );
                          }
                          return (
                            <button
                              key={uId}
                              type="button"
                              onClick={() => onSelectEntity?.({ kind: 'unit', id: unit.chessId })}
                              className={`inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-[10px] transition ${
                                isBanned
                                  ? 'border-red-500/40 bg-red-950/30 text-red-300 line-through'
                                  : 'border-[#243247] bg-[#0b0f17] text-slate-200 hover:border-[#38bdf8]/50'
                              }`}
                            >
                              <UnitAvatar
                                unit={unit}
                                bundle={bundle}
                                size="xs"
                                banned={isBanned}
                                showCoreBadges={false}
                              />
                              {unit.name}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
