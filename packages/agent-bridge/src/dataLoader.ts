import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  HeuristicCategory,
  StrongholdBundle,
  TacticalHeuristic,
} from '@weishu/shared-types';

export interface SlangDict {
  version: string;
  seasonId: string;
  operators: Record<string, string>;
  bonds: Record<string, string>;
  equips: Record<string, string>;
  strategies: Record<string, string>;
  archetypes: Record<string, string>;
}

export interface BridgeContextOptions {
  workspaceRoot?: string;
  bundlePath?: string;
  slangPath?: string;
  heuristicsPath?: string;
  draftsDir?: string;
  bundle?: StrongholdBundle;
  slangDict?: SlangDict;
}

export interface BridgeContext {
  workspaceRoot: string;
  bundlePath: string;
  slangPath: string;
  heuristicsPath: string;
  draftsDir: string;
  bundle: StrongholdBundle;
  slangDict: SlangDict;
}

interface FileCacheEntry<T> {
  mtimeMs: number;
  data: T;
}

const bundleCache = new Map<string, FileCacheEntry<StrongholdBundle>>();
const slangCache = new Map<string, FileCacheEntry<SlangDict>>();

const EMPTY_SLANG_DICT: SlangDict = {
  version: '0.0.0',
  seasonId: 'act3autochess',
  operators: {},
  bonds: {},
  equips: {},
  strategies: {},
  archetypes: {},
};

/**
 * Locate the monorepo root containing `data/dist/bundle.json`.
 */
export function resolveWorkspaceRoot(explicitRoot?: string): string {
  const candidates: string[] = [];
  if (explicitRoot) {
    candidates.push(path.resolve(explicitRoot));
  }
  if (process.env['WEISHU_ROOT']) {
    candidates.push(path.resolve(process.env['WEISHU_ROOT']));
  }
  candidates.push(process.cwd());

  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  candidates.push(moduleDir);

  for (const startDir of candidates) {
    let dir = startDir;
    for (let depth = 0; depth < 8; depth += 1) {
      if (fs.existsSync(path.join(dir, 'data', 'dist', 'bundle.json'))) {
        return dir;
      }
      const parent = path.dirname(dir);
      if (parent === dir) {
        break;
      }
      dir = parent;
    }
  }

  return explicitRoot ? path.resolve(explicitRoot) : process.cwd();
}

export function loadBundle(bundlePath?: string, workspaceRoot?: string): StrongholdBundle {
  const root = resolveWorkspaceRoot(workspaceRoot);
  const resolved = bundlePath
    ? path.resolve(bundlePath)
    : path.join(root, 'data', 'dist', 'bundle.json');

  const stat = fs.statSync(resolved);
  const cached = bundleCache.get(resolved);
  if (cached && cached.mtimeMs === stat.mtimeMs) {
    return cached.data;
  }

  const raw = fs.readFileSync(resolved, 'utf8');
  const parsed = JSON.parse(raw) as StrongholdBundle;
  bundleCache.set(resolved, { mtimeMs: stat.mtimeMs, data: parsed });
  return parsed;
}

export function loadSlangDict(slangPath?: string, workspaceRoot?: string): SlangDict {
  const root = resolveWorkspaceRoot(workspaceRoot);
  const resolved = slangPath
    ? path.resolve(slangPath)
    : path.join(root, 'data', 'overrides', 'slang_dict.json');

  if (!fs.existsSync(resolved)) {
    return { ...EMPTY_SLANG_DICT };
  }

  const stat = fs.statSync(resolved);
  const cached = slangCache.get(resolved);
  if (cached && cached.mtimeMs === stat.mtimeMs) {
    return cached.data;
  }

  const raw = fs.readFileSync(resolved, 'utf8');
  const parsed = JSON.parse(raw) as Partial<SlangDict>;
  const normalized: SlangDict = {
    version: parsed.version ?? EMPTY_SLANG_DICT.version,
    seasonId: parsed.seasonId ?? EMPTY_SLANG_DICT.seasonId,
    operators: parsed.operators ?? {},
    bonds: parsed.bonds ?? {},
    equips: parsed.equips ?? {},
    strategies: parsed.strategies ?? {},
    archetypes: parsed.archetypes ?? {},
  };
  slangCache.set(resolved, { mtimeMs: stat.mtimeMs, data: normalized });
  return normalized;
}

export function createBridgeContext(options: BridgeContextOptions = {}): BridgeContext {
  const workspaceRoot = resolveWorkspaceRoot(options.workspaceRoot);
  const bundlePath = options.bundlePath
    ? path.resolve(options.bundlePath)
    : path.join(workspaceRoot, 'data', 'dist', 'bundle.json');
  const slangPath = options.slangPath
    ? path.resolve(options.slangPath)
    : path.join(workspaceRoot, 'data', 'overrides', 'slang_dict.json');
  const heuristicsPath = options.heuristicsPath
    ? path.resolve(options.heuristicsPath)
    : path.join(workspaceRoot, 'data', 'knowledge', 'heuristics.yaml');
  const draftsDir = options.draftsDir
    ? path.resolve(options.draftsDir)
    : path.join(workspaceRoot, 'data', 'archetypes', 'drafts');

  const bundle = options.bundle ?? loadBundle(bundlePath, workspaceRoot);
  const slangDict = options.slangDict ?? loadSlangDict(slangPath, workspaceRoot);

  return {
    workspaceRoot,
    bundlePath,
    slangPath,
    heuristicsPath,
    draftsDir,
    bundle,
    slangDict,
  };
}

// ============================================================================
// Zero-Dependency YAML Reader & Appender for `data/knowledge/heuristics.yaml`
// ============================================================================

function countIndent(line: string): number {
  let count = 0;
  while (count < line.length && line[count] === ' ') {
    count += 1;
  }
  return count;
}

function stripInlineComment(raw: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === "'" && !inDouble) {
      if (inSingle && raw[i + 1] === "'") {
        i += 1;
        continue;
      }
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle) {
      if (inDouble && raw[i - 1] === '\\') {
        continue;
      }
      inDouble = !inDouble;
    } else if (ch === '#' && !inSingle && !inDouble) {
      if (i === 0 || raw[i - 1] === ' ' || raw[i - 1] === '\t') {
        return raw.slice(0, i).trimEnd();
      }
    }
  }
  return raw.trimEnd();
}

function parseYamlScalar(raw: string): string | boolean | number | null {
  const trimmed = stripInlineComment(raw).trim();
  if (trimmed === '' || trimmed === 'null' || trimmed === '~') {
    return null;
  }
  if (trimmed === 'true') {
    return true;
  }
  if (trimmed === 'false') {
    return false;
  }
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    try {
      return JSON.parse(trimmed) as string;
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(trimmed)) {
    return Number(trimmed);
  }
  return trimmed;
}

function parseInlineFlowArray(raw: string): string[] {
  const inner = raw.slice(1, -1).trim();
  if (!inner) {
    return [];
  }
  const items: string[] = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;

  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i]!;
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      current += ch;
    } else if (ch === '"' && !inSingle) {
      if (!(inDouble && inner[i - 1] === '\\')) {
        inDouble = !inDouble;
      }
      current += ch;
    } else if (ch === ',' && !inSingle && !inDouble) {
      const val = parseYamlScalar(current);
      if (val !== null && String(val).length > 0) {
        items.push(String(val));
      }
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim().length > 0) {
    const val = parseYamlScalar(current);
    if (val !== null && String(val).length > 0) {
      items.push(String(val));
    }
  }
  return items;
}

function splitKeyValue(text: string): { key: string; rawValue: string } | null {
  const match = /^([A-Za-z_][A-Za-z0-9_-]*)\s*:(?:\s(.*)|$)/.exec(text);
  if (!match) {
    return null;
  }
  return {
    key: match[1]!,
    rawValue: (match[2] ?? '').trimEnd(),
  };
}

function coerceHeuristicRecord(raw: Record<string, unknown>): TacticalHeuristic | null {
  const id = typeof raw['id'] === 'string' ? raw['id'].trim() : '';
  if (!id) {
    return null;
  }
  const toStringArray = (val: unknown): string[] =>
    Array.isArray(val) ? val.map((x) => String(x)).filter((x) => x.length > 0) : [];

  const heuristic: TacticalHeuristic = {
    id,
    category: String(raw['category'] ?? 'anti_pitfall') as HeuristicCategory,
    title: String(raw['title'] ?? ''),
    summary: String(raw['summary'] ?? ''),
    detail: String(raw['detail'] ?? ''),
    requiredAliveUnits: toStringArray(raw['requiredAliveUnits']),
    requiredAliveBonds: toStringArray(raw['requiredAliveBonds']),
    relatedUnitIds: toStringArray(raw['relatedUnitIds']),
    relatedBondIds: toStringArray(raw['relatedBondIds']),
    applicableArchetypeIds: toStringArray(raw['applicableArchetypeIds']),
    stage: String(raw['stage'] ?? 'any') as TacticalHeuristic['stage'],
    origin: String(raw['origin'] ?? 'manual') as TacticalHeuristic['origin'],
    verified: Boolean(raw['verified']),
  };
  if (typeof raw['sourceNote'] === 'string' && raw['sourceNote'].length > 0) {
    heuristic.sourceNote = raw['sourceNote'];
  }
  return heuristic;
}

/**
 * Parse `data/knowledge/heuristics.yaml` (or JSON-compatible YAML) into TacticalHeuristic[].
 * Supports comments, folded (`>` / `>-`) & literal (`|` / `|-`) block scalars,
 * block arrays (`- item`), inline flow arrays (`[]` / `[a, b]`), booleans, and quoted strings.
 */
export function parseHeuristicsYaml(content: string): TacticalHeuristic[] {
  const trimmedStart = content.trimStart();
  if (!trimmedStart) {
    return [];
  }

  // JSON-compatible YAML support
  if (trimmedStart.startsWith('{') || trimmedStart.startsWith('[')) {
    const parsed = JSON.parse(content) as unknown;
    const list = Array.isArray(parsed)
      ? parsed
      : typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as { heuristics?: unknown }).heuristics)
        ? (parsed as { heuristics: unknown[] }).heuristics
        : [];
    return list
      .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
      .map(coerceHeuristicRecord)
      .filter((item): item is TacticalHeuristic => item !== null);
  }

  const lines = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const records: Record<string, unknown>[] = [];
  let inHeuristics = false;
  let itemIndent = -1;
  let current: Record<string, unknown> | null = null;

  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (!trimmed || trimmed.startsWith('#')) {
      i += 1;
      continue;
    }

    const indent = countIndent(line);

    if (!inHeuristics) {
      const kv = splitKeyValue(trimmed);
      if (kv && kv.key === 'heuristics') {
        inHeuristics = true;
        if (stripInlineComment(kv.rawValue).trim() === '[]') {
          return [];
        }
      }
      i += 1;
      continue;
    }

    // Left the `heuristics:` section if another top-level key appears at indent 0
    if (indent === 0 && !trimmed.startsWith('-')) {
      break;
    }

    // New list item in `heuristics:`
    if (trimmed.startsWith('- ') && (itemIndent === -1 || indent === itemIndent)) {
      itemIndent = indent;
      if (current) {
        records.push(current);
      }
      current = {};
      const afterDash = trimmed.slice(2).trim();
      if (afterDash.length > 0) {
        const kv = splitKeyValue(afterDash);
        if (kv) {
          i = parseEntryField(lines, i, indent + 2, kv.key, kv.rawValue, current);
          continue;
        }
      }
      i += 1;
      continue;
    }

    // Property belonging to the current heuristic object
    if (current && indent > itemIndent) {
      const kv = splitKeyValue(trimmed);
      if (kv) {
        i = parseEntryField(lines, i, indent, kv.key, kv.rawValue, current);
        continue;
      }
    }

    i += 1;
  }

  if (current) {
    records.push(current);
  }

  return records
    .map(coerceHeuristicRecord)
    .filter((item): item is TacticalHeuristic => item !== null);
}

function parseEntryField(
  lines: readonly string[],
  lineIdx: number,
  keyIndent: number,
  key: string,
  rawValue: string,
  target: Record<string, unknown>,
): number {
  const cleanedVal = stripInlineComment(rawValue).trim();

  // Block scalar: `>-`, `>`, `|-`, `|`
  if (cleanedVal === '>-' || cleanedVal === '>' || cleanedVal === '|-' || cleanedVal === '|') {
    const isFolded = cleanedVal.startsWith('>');
    const stripTrailing = cleanedVal.endsWith('-');
    const blockLines: Array<{ indent: number; text: string; empty: boolean }> = [];
    let j = lineIdx + 1;
    let blockIndent = -1;

    while (j < lines.length) {
      const nextLine = lines[j]!;
      const nextTrimmed = nextLine.trim();
      if (nextTrimmed === '') {
        blockLines.push({ indent: 0, text: '', empty: true });
        j += 1;
        continue;
      }
      const nextIndent = countIndent(nextLine);
      if (nextIndent <= keyIndent) {
        break;
      }
      if (blockIndent === -1) {
        blockIndent = nextIndent;
      }
      blockLines.push({
        indent: nextIndent,
        text: nextLine.slice(Math.min(blockIndent, nextLine.length)),
        empty: false,
      });
      j += 1;
    }

    // Trim trailing empty lines when chomping indicator is `-`
    while (blockLines.length > 0 && blockLines[blockLines.length - 1]!.empty) {
      blockLines.pop();
    }

    let rendered: string;
    if (isFolded) {
      const parts: string[] = [];
      let pendingNewlines = 0;
      for (const bl of blockLines) {
        if (bl.empty) {
          pendingNewlines += 1;
          continue;
        }
        if (parts.length > 0) {
          if (pendingNewlines > 0) {
            parts.push('\n'.repeat(pendingNewlines));
          } else {
            parts.push(' ');
          }
        }
        pendingNewlines = 0;
        parts.push(bl.text);
      }
      rendered = parts.join('');
    } else {
      rendered = blockLines.map((bl) => (bl.empty ? '' : bl.text)).join('\n');
    }

    if (!stripTrailing && rendered.length > 0) {
      rendered += '\n';
    }
    target[key] = rendered;
    return j;
  }

  // Inline flow array: `[]` or `[a, b]`
  if (cleanedVal.startsWith('[') && cleanedVal.endsWith(']')) {
    target[key] = parseInlineFlowArray(cleanedVal);
    return lineIdx + 1;
  }

  // Empty value -> check if followed by block list (`- item`)
  // Note: YAML allows sequence items under a mapping key at `nextIndent >= keyIndent`
  // (PyYAML safe_dump uses 0-offset: `nextIndent === keyIndent`; hand-formatted YAML uses `keyIndent + 2`).
  if (cleanedVal === '') {
    const items: string[] = [];
    let j = lineIdx + 1;
    let listIndent = -1;

    while (j < lines.length) {
      const nextLine = lines[j]!;
      const nextTrimmed = nextLine.trim();
      if (!nextTrimmed || nextTrimmed.startsWith('#')) {
        j += 1;
        continue;
      }
      const nextIndent = countIndent(nextLine);
      if (nextIndent < keyIndent) {
        break;
      }
      if (nextTrimmed.startsWith('- ')) {
        if (listIndent === -1) {
          listIndent = nextIndent;
        }
        if (nextIndent !== listIndent) {
          break;
        }
        const scalar = parseYamlScalar(nextTrimmed.slice(2));
        if (scalar !== null) {
          items.push(String(scalar));
        }
        j += 1;
        continue;
      }
      break;
    }

    target[key] = items;
    return j;
  }

  // Regular scalar value — also fold YAML multi-line continuation lines (e.g. PyYAML wrapped plain/quoted scalars)
  let j = lineIdx + 1;
  const continuationParts: string[] = [cleanedVal];
  let pendingBlankLines = 0;

  while (j < lines.length) {
    const nextLine = lines[j]!;
    const nextTrimmed = nextLine.trim();
    if (nextTrimmed === '') {
      pendingBlankLines += 1;
      j += 1;
      continue;
    }
    if (nextTrimmed.startsWith('#')) {
      break;
    }
    const nextIndent = countIndent(nextLine);
    if (nextIndent <= keyIndent) {
      break;
    }
    const nextClean = stripInlineComment(nextTrimmed).trim();
    if (pendingBlankLines > 0) {
      continuationParts.push('\n'.repeat(pendingBlankLines) + nextClean);
      pendingBlankLines = 0;
    } else {
      continuationParts.push(nextClean);
    }
    j += 1;
  }

  if (continuationParts.length === 1) {
    target[key] = parseYamlScalar(rawValue);
  } else {
    const joined = continuationParts
      .map((part, idx) => (idx === 0 || part.startsWith('\n') ? part : ` ${part}`))
      .join('');
    target[key] = parseYamlScalar(joined);
  }
  return j;
}

const YAML_NEEDS_QUOTE_RE =
  /^[\s\-?:,\[\]{}#&*!|>'"%@`]|[\s]$|:\s|\s#|\n|\r|^(?:true|false|null|yes|no|on|off|~|-?(?:0|[1-9]\d*)(?:\.\d+)?)$/i;

function formatYamlScalar(value: string): string {
  if (value === '' || YAML_NEEDS_QUOTE_RE.test(value)) {
    return JSON.stringify(value);
  }
  return value;
}

function formatYamlStringList(
  key: string,
  values: readonly string[],
  propPrefix: string,
  listPrefix: string,
): string[] {
  if (values.length === 0) {
    return [`${propPrefix}${key}: []`];
  }
  const out = [`${propPrefix}${key}:`];
  for (const v of values) {
    out.push(`${listPrefix}- ${formatYamlScalar(v)}`);
  }
  return out;
}

export interface YamlSerializeOptions {
  /** Leading spaces before `- id:` (0 for PyYAML safe_dump, 2 for indented style). Default: 2. */
  itemIndent?: number;
  /** Extra spaces before nested `- item` under array keys (0 for PyYAML, 2 for indented style). Default: 2. */
  listIndentOffset?: number;
}

/**
 * Format a single TacticalHeuristic as a YAML list entry.
 * Respects `itemIndent` and `listIndentOffset` so appended entries match both
 * PyYAML `safe_dump` (0-indent) and hand-formatted 2-space indented files.
 */
export function serializeHeuristicYamlEntry(
  h: TacticalHeuristic,
  options: YamlSerializeOptions = {},
): string {
  const itemIndent = options.itemIndent ?? 2;
  const listIndentOffset = options.listIndentOffset ?? 2;
  const itemPrefix = ' '.repeat(itemIndent);
  const propPrefix = ' '.repeat(itemIndent + 2);
  const listPrefix = ' '.repeat(itemIndent + 2 + listIndentOffset);
  const blockPrefix = ' '.repeat(itemIndent + 4);

  const lines: string[] = [];
  lines.push(`${itemPrefix}- id: ${formatYamlScalar(h.id)}`);
  lines.push(`${propPrefix}category: ${formatYamlScalar(h.category)}`);
  lines.push(`${propPrefix}title: ${formatYamlScalar(h.title)}`);
  lines.push(`${propPrefix}summary: ${formatYamlScalar(h.summary)}`);

  if (h.detail.includes('\n')) {
    lines.push(`${propPrefix}detail: |-`);
    for (const detailLine of h.detail.replace(/\r\n/g, '\n').split('\n')) {
      lines.push(detailLine.length > 0 ? `${blockPrefix}${detailLine}` : '');
    }
  } else if (h.detail.length > 0 && !/^\s|\s$/.test(h.detail)) {
    lines.push(`${propPrefix}detail: >-`);
    lines.push(`${blockPrefix}${h.detail}`);
  } else {
    lines.push(`${propPrefix}detail: ${formatYamlScalar(h.detail)}`);
  }

  lines.push(...formatYamlStringList('requiredAliveUnits', h.requiredAliveUnits, propPrefix, listPrefix));
  lines.push(...formatYamlStringList('requiredAliveBonds', h.requiredAliveBonds, propPrefix, listPrefix));
  lines.push(...formatYamlStringList('relatedUnitIds', h.relatedUnitIds, propPrefix, listPrefix));
  lines.push(...formatYamlStringList('relatedBondIds', h.relatedBondIds, propPrefix, listPrefix));
  lines.push(...formatYamlStringList('applicableArchetypeIds', h.applicableArchetypeIds, propPrefix, listPrefix));
  lines.push(`${propPrefix}stage: ${formatYamlScalar(h.stage)}`);
  lines.push(`${propPrefix}origin: ${formatYamlScalar(h.origin)}`);
  lines.push(`${propPrefix}verified: ${h.verified ? 'true' : 'false'}`);
  if (h.sourceNote !== undefined && h.sourceNote.length > 0) {
    lines.push(`${propPrefix}sourceNote: ${formatYamlScalar(h.sourceNote)}`);
  }

  return lines.join('\n');
}

function detectExistingYamlIndent(existing: string): YamlSerializeOptions {
  const lines = existing.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  let inHeuristics = false;
  let itemIndent: number | undefined;
  let listIndentOffset: number | undefined;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (!inHeuristics) {
      if (/^heuristics\s*:/.test(trimmed)) {
        inHeuristics = true;
      }
      continue;
    }

    const indent = countIndent(line);
    if (itemIndent === undefined && trimmed.startsWith('- ')) {
      itemIndent = indent;
      continue;
    }

    if (itemIndent !== undefined && listIndentOffset === undefined) {
      const propIndent = itemIndent + 2;
      if (indent === propIndent && trimmed.endsWith(':')) {
        // Peek next non-empty line for a sequence item
        for (let j = i + 1; j < lines.length; j += 1) {
          const next = lines[j]!;
          const nextTrimmed = next.trim();
          if (!nextTrimmed || nextTrimmed.startsWith('#')) continue;
          const nextIndent = countIndent(next);
          if (nextTrimmed.startsWith('- ') && nextIndent >= propIndent) {
            listIndentOffset = nextIndent - propIndent;
          }
          break;
        }
      }
    }

    if (itemIndent !== undefined && listIndentOffset !== undefined) {
      break;
    }
  }

  return {
    itemIndent: itemIndent ?? 2,
    listIndentOffset: listIndentOffset ?? (itemIndent === 0 ? 0 : 2),
  };
}

export function loadHeuristicsYaml(
  heuristicsPath?: string,
  workspaceRoot?: string,
): TacticalHeuristic[] {
  const root = resolveWorkspaceRoot(workspaceRoot);
  const resolved = heuristicsPath
    ? path.resolve(heuristicsPath)
    : path.join(root, 'data', 'knowledge', 'heuristics.yaml');

  if (!fs.existsSync(resolved)) {
    return [];
  }
  const content = fs.readFileSync(resolved, 'utf8');
  return parseHeuristicsYaml(content);
}

/**
 * Append a validated TacticalHeuristic entry to `heuristics.yaml`, preserving
 * all existing file comments, ordering, indentation style, and formatting verbatim.
 */
export function appendHeuristicToYaml(
  heuristic: TacticalHeuristic,
  heuristicsPath?: string,
  workspaceRoot?: string,
): string {
  const root = resolveWorkspaceRoot(workspaceRoot);
  const resolved = heuristicsPath
    ? path.resolve(heuristicsPath)
    : path.join(root, 'data', 'knowledge', 'heuristics.yaml');

  fs.mkdirSync(path.dirname(resolved), { recursive: true });

  if (!fs.existsSync(resolved)) {
    const entryYaml = serializeHeuristicYamlEntry(heuristic);
    const fresh = `# Tactical Heuristics Knowledge Base\n\nheuristics:\n${entryYaml}\n`;
    fs.writeFileSync(resolved, fresh, 'utf8');
    return resolved;
  }

  const existing = fs.readFileSync(resolved, 'utf8');
  const trimmed = existing.trim();

  if (trimmed.length === 0) {
    const entryYaml = serializeHeuristicYamlEntry(heuristic);
    fs.writeFileSync(resolved, `heuristics:\n${entryYaml}\n`, 'utf8');
    return resolved;
  }

  // Handle empty inline `heuristics: []`
  if (/^heuristics:\s*\[\s*\]\s*$/m.test(existing)) {
    const entryYaml = serializeHeuristicYamlEntry(heuristic);
    const replaced = existing.replace(/^heuristics:\s*\[\s*\]\s*$/m, `heuristics:\n${entryYaml}`);
    fs.writeFileSync(resolved, replaced.endsWith('\n') ? replaced : `${replaced}\n`, 'utf8');
    return resolved;
  }

  const style = detectExistingYamlIndent(existing);
  const entryYaml = serializeHeuristicYamlEntry(heuristic, style);
  const eol = existing.includes('\r\n') ? '\r\n' : '\n';
  const entryWithEol = eol === '\r\n' ? entryYaml.replace(/\n/g, '\r\n') : entryYaml;
  const separator = existing.endsWith(`${eol}${eol}`)
    ? ''
    : existing.endsWith(eol)
      ? eol
      : `${eol}${eol}`;

  fs.writeFileSync(resolved, `${existing}${separator}${entryWithEol}${eol}`, 'utf8');
  return resolved;
}
