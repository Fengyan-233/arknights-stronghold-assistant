import type { EdgeData, NodeData } from '@antv/g6';
import type {
  BanSimulationResult,
  BondCategory,
  BondDef,
  StrongholdBundle,
  UnitDef,
  UnitTier,
} from '@weishu/shared-types';
import {
  getBondIconFallbackUrl,
  getBondIconUrl,
  getCachedIconImage,
  getUnitIconFallbackUrl,
  getUnitIconUrl,
  preloadIconImages,
  type PreloadIconEntry,
} from '../platform/iconRegistry';

type NodeStyle = NonNullable<NodeData['style']>;
type EdgeStyle = NonNullable<EdgeData['style']>;

/**
 * Arknights / Rhodes Island dark tactical Canvas theme tokens & pure-Canvas sprite compositor
 * for AntV G6 v5.
 * Pure Canvas style tokens ONLY — ZERO HTML/DOM nodes inside G6.
 */

export const CANVAS_BG = '#0b0f17';

export const TIER_COLORS: Record<UnitTier, string> = {
  1: '#94a3b8', // Slate — 1阶
  2: '#22c55e', // Emerald — 2阶
  3: '#38bdf8', // Rhodes Cyan — 3阶
  4: '#a78bfa', // Violet — 4阶
  5: '#f59e0b', // Rhodes Gold — 5阶
  6: '#f97316', // Blazing Orange-Gold — 6阶
};

export const TIER_FILLS: Record<UnitTier, string> = {
  1: '#151d2b',
  2: '#10241b',
  3: '#0d2133',
  4: '#1d1633',
  5: '#2b1f0b',
  6: '#331a0c',
};

export const TIER_SIZES: Record<UnitTier, number> = {
  1: 28,
  2: 30,
  3: 32,
  4: 34,
  5: 38,
  6: 42,
};

export const BOND_CATEGORY_STYLE: Record<
  BondCategory,
  {
    stroke: string;
    fill: string;
    glow: string;
    label: string;
    size: number;
    shortTag: string;
  }
> = {
  core: {
    stroke: '#f59e0b',
    fill: '#261a07',
    glow: '#fbbf24',
    label: '#fef3c7',
    size: 54,
    shortTag: '核心',
  },
  sub_combat: {
    stroke: '#38bdf8',
    fill: '#0b2032',
    glow: '#7dd3fc',
    label: '#e0f2fe',
    size: 46,
    shortTag: '战斗',
  },
  sub_bench: {
    stroke: '#2dd4bf',
    fill: '#0a2422',
    glow: '#5eead4',
    label: '#ccfbf1',
    size: 46,
    shortTag: '整备',
  },
  special: {
    stroke: '#a855f7',
    fill: '#1f1030',
    glow: '#c084fc',
    label: '#f3e8ff',
    size: 44,
    shortTag: '特殊',
  },
};

export const EQUIP_STYLE = {
  fill: '#0c2330',
  stroke: '#22d3ee',
  isomerFill: '#24163b',
  isomerStroke: '#e879f9',
  size: 28,
  labelFill: '#cffafe',
} as const;

export const EDGE_PALETTE = {
  membership: '#334155',
  membershipFirst: '#64748b',
  membershipFirstCore: '#d97706',
  transfer: '#22d3ee',
  retrievalGuaranteed: '#facc15',
  retrievalHigh: '#38bdf8',
  retrievalPathActive: '#fbbf24',
  synergy: '#fb923c',
  mindmapLink: '#334155',
} as const;

export type MindmapBranchKey =
  | 'startup'
  | 'stacking'
  | 'retrieval'
  | 'carries'
  | 'pitfalls';

export const MINDMAP_BRANCH_COLORS: Record<
  MindmapBranchKey | 'root',
  {
    stroke: string;
    fill: string;
    leafFill: string;
    text: string;
    title: string;
  }
> = {
  root: {
    stroke: '#f59e0b',
    fill: '#2a1c08',
    leafFill: '#1e1609',
    text: '#fef3c7',
    title: '核心体系',
  },
  startup: {
    stroke: '#38bdf8',
    fill: '#0d2236',
    leafFill: '#101a28',
    text: '#e0f2fe',
    title: '开局与节奏',
  },
  stacking: {
    stroke: '#fb923c',
    fill: '#2e190b',
    leafFill: '#1f1510',
    text: '#ffedd5',
    title: '叠层引擎',
  },
  retrieval: {
    stroke: '#facc15',
    fill: '#2b2309',
    leafFill: '#1e1b0f',
    text: '#fef9c3',
    title: '转职与检索链',
  },
  carries: {
    stroke: '#f43f5e',
    fill: '#2e0f1a',
    leafFill: '#201119',
    text: '#ffe4e6',
    title: '终端主C与替代',
  },
  pitfalls: {
    stroke: '#a855f7',
    fill: '#211133',
    leafFill: '#181124',
    text: '#f3e8ff',
    title: '避坑与转阵分支',
  },
};

export const FONT_FAMILY =
  "'Inter', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', system-ui, sans-serif";

/**
 * Declarative G6 v5 node state styles for Modal 1 (Network, pure Canvas image & diamond nodes).
 */
export const NETWORK_NODE_STATES: Record<string, NodeStyle> = {
  alive: {
    opacity: 1,
    labelOpacity: 0.95,
  },
  banned: {
    opacity: 0.34,
    labelFill: '#64748b',
    labelOpacity: 0.5,
    halo: false,
  },
  focused: {
    opacity: 1,
    labelOpacity: 1,
    halo: true,
    haloStroke: '#38bdf8',
    haloLineWidth: 8,
    haloStrokeOpacity: 0.48,
    zIndex: 20,
  },
  dimmed: {
    opacity: 0.14,
    labelOpacity: 0.16,
    halo: false,
  },
  'path-active': {
    opacity: 1,
    labelOpacity: 1,
    halo: true,
    haloStroke: '#facc15',
    haloLineWidth: 9,
    haloStrokeOpacity: 0.55,
    zIndex: 25,
  },
  wanted: {
    halo: true,
    haloStroke: '#22c55e',
    haloLineWidth: 7,
    haloStrokeOpacity: 0.5,
  },
};

/**
 * Declarative G6 v5 edge state styles for Modal 1 (Network).
 */
export const NETWORK_EDGE_STATES: Record<string, EdgeStyle> = {
  alive: {
    opacity: 0.78,
  },
  banned: {
    opacity: 0.08,
    stroke: '#ef4444',
  },
  focused: {
    opacity: 1,
    lineWidth: 2.6,
    zIndex: 15,
  },
  dimmed: {
    opacity: 0.05,
    labelOpacity: 0,
  },
  'path-active': {
    opacity: 1,
    stroke: '#facc15',
    lineWidth: 3.6,
    halo: true,
    haloStroke: '#facc15',
    haloLineWidth: 7,
    haloStrokeOpacity: 0.42,
    labelOpacity: 1,
    zIndex: 30,
  },
};

/**
 * Declarative G6 v5 node state styles for legacy Mindmap tests.
 */
export const MINDMAP_NODE_STATES: Record<string, NodeStyle> = {
  alive: {
    opacity: 1,
  },
  banned: {
    opacity: 0.45,
    stroke: '#ef4444',
    lineDash: [4, 3],
  },
  focused: {
    opacity: 1,
    lineWidth: 2.6,
    halo: true,
    haloStroke: '#38bdf8',
    haloLineWidth: 6,
    haloStrokeOpacity: 0.4,
  },
  dimmed: {
    opacity: 0.35,
  },
  'path-active': {
    opacity: 1,
    stroke: '#facc15',
    lineWidth: 2.8,
    halo: true,
    haloStroke: '#facc15',
    haloLineWidth: 6,
    haloStrokeOpacity: 0.45,
  },
};

export const MINDMAP_EDGE_STATES: Record<string, EdgeStyle> = {
  alive: {
    opacity: 0.72,
  },
  focused: {
    opacity: 1,
    lineWidth: 2.2,
  },
  dimmed: {
    opacity: 0.2,
  },
};

// ================= Pure-Canvas Offscreen Sprite Compositor =================

const spriteCache = new Map<string, string>();

export function clearSpriteCache(): void {
  spriteCache.clear();
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export interface ComposeUnitSpriteOptions {
  unit: UnitDef;
  banned: boolean;
  isStackerCore: boolean;
  isGuaranteedAnchor: boolean;
  bondLookup: Map<string, BondDef>;
}

/**
 * Composites a HiDPI pure-Canvas sprite (rounded-square portrait + tier border +
 * top-left core faction corner badge(s) + banned overlay/X) as a cached PNG dataURL
 * for G6 v5 `type: 'image'` Canvas nodes (ZERO HTML/DOM nodes inside G6).
 */
export function composeUnitNodeSprite(opts: ComposeUnitSpriteOptions): string | null {
  if (typeof document === 'undefined') return null;

  const { unit, banned, isStackerCore, isGuaranteedAnchor, bondLookup } = opts;
  const cacheKey = `u:${unit.charId}:t${unit.tier}:c${unit.coreBondIds.join(',')}:b${
    banned ? 1 : 0
  }:s${isStackerCore ? 1 : 0}:g${isGuaranteedAnchor ? 1 : 0}`;

  const cached = spriteCache.get(cacheKey);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  const size = 128;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const pad = 10;
  const box = size - pad * 2;
  const tierColor = banned ? '#ef4444' : TIER_COLORS[unit.tier];
  const tierFill = banned ? '#111827' : TIER_FILLS[unit.tier];

  // Portrait rounded frame
  ctx.save();
  drawRoundedRectPath(ctx, pad, pad, box, box, 20);
  ctx.fillStyle = tierFill;
  ctx.fill();
  ctx.clip();

  const unitUrl = getUnitIconUrl(unit);
  const portraitImg = getCachedIconImage(unitUrl);
  if (portraitImg) {
    if (banned) {
      ctx.filter = 'grayscale(100%) brightness(58%)';
    }
    ctx.drawImage(portraitImg, pad, pad, box, box);
    ctx.filter = 'none';
  } else {
    // Fallback monogram when image is unavailable
    ctx.fillStyle = '#e2e8f0';
    ctx.font = `700 32px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(unit.name.slice(0, 2), size / 2, size / 2);
  }

  if (banned) {
    ctx.fillStyle = 'rgba(127, 29, 29, 0.35)';
    ctx.fillRect(pad, pad, box, box);
    // Crisp red diagonal ban X
    ctx.strokeStyle = 'rgba(248, 113, 113, 0.85)';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(pad + 22, pad + 22);
    ctx.lineTo(pad + box - 22, pad + box - 22);
    ctx.moveTo(pad + box - 22, pad + 22);
    ctx.lineTo(pad + 22, pad + box - 22);
    ctx.stroke();
  }
  ctx.restore();

  // Tier border stroke
  ctx.save();
  drawRoundedRectPath(ctx, pad, pad, box, box, 20);
  ctx.strokeStyle = tierColor;
  ctx.lineWidth = unit.coreBondIds.length >= 2 ? 7 : 5.5;
  if (banned) {
    ctx.setLineDash([10, 6]);
  }
  ctx.stroke();
  ctx.restore();

  // Top-left core faction icon corner badge(s) — supports 1, 2, or 3 core bonds!
  const coreIds = unit.coreBondIds.slice(0, 3);
  if (coreIds.length > 0) {
    const badgeRadius = coreIds.length === 1 ? 21 : coreIds.length === 2 ? 17 : 14.5;
    const stepX = coreIds.length === 1 ? 0 : coreIds.length === 2 ? 27 : 23;
    const startX = pad + 11;
    const centerY = pad + 11;

    coreIds.forEach((bondId, idx) => {
      const cx = startX + idx * stepX;
      const cy = centerY;
      const bondDef = bondLookup.get(bondId);
      const bondUrl = getBondIconUrl(bondDef ?? { bondId, name: bondId, category: 'core' });
      const bondImg = getCachedIconImage(bondUrl);

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, badgeRadius, 0, Math.PI * 2);
      ctx.fillStyle = '#0b0f17';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = banned ? '#ef4444' : '#f59e0b';
      ctx.stroke();

      if (bondImg) {
        ctx.beginPath();
        ctx.arc(cx, cy, badgeRadius - 2, 0, Math.PI * 2);
        ctx.clip();
        if (banned) {
          ctx.filter = 'grayscale(100%) brightness(65%)';
        }
        const iconDim = (badgeRadius - 3.5) * 2;
        ctx.drawImage(bondImg, cx - iconDim / 2, cy - iconDim / 2, iconDim, iconDim);
        ctx.filter = 'none';
      } else {
        ctx.fillStyle = '#fde68a';
        ctx.font = `700 ${Math.round(badgeRadius)}px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText((bondDef?.name ?? bondId).slice(0, 1), cx, cy + 1);
      }
      ctx.restore();
    });
  }

  // Top-right tactical indicator badge (`叠` stacker core or `必` guaranteed anchor)
  if (!banned && (isStackerCore || isGuaranteedAnchor)) {
    const cx = size - pad - 10;
    const cy = pad + 10;
    const r = 15;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = isStackerCore ? '#ea580c' : '#ca8a04';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#0b0f17';
    ctx.stroke();
    ctx.fillStyle = '#fff7ed';
    ctx.font = `700 16px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isStackerCore ? '叠' : '必', cx, cy + 1);
    ctx.restore();
  }

  try {
    const dataUrl = canvas.toDataURL('image/png');
    spriteCache.set(cacheKey, dataUrl);
    return dataUrl;
  } catch {
    return null;
  }
}

export interface ComposeBondSpriteOptions {
  bond: BondDef;
  banned: boolean;
  isWanted: boolean;
}

/**
 * Composites a HiDPI pure-Canvas circular tactical emblem for a Stronghold bond hub node
 * with its real PRTS WebP bond icon centered inside.
 */
export function composeBondNodeSprite(opts: ComposeBondSpriteOptions): string | null {
  if (typeof document === 'undefined') return null;

  const { bond, banned, isWanted } = opts;
  const cacheKey = `b:${bond.bondId}:cat${bond.category}:b${banned ? 1 : 0}:w${isWanted ? 1 : 0}:im${
    bond.immuneToBan ? 1 : 0
  }`;
  const cached = spriteCache.get(cacheKey);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  const size = 112;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const catStyle = BOND_CATEGORY_STYLE[bond.category];
  const cx = size / 2;
  const cy = size / 2;
  const radius = size / 2 - 10;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = banned ? '#111827' : catStyle.fill;
  ctx.fill();

  const bondUrl = getBondIconUrl(bond);
  const bondImg = getCachedIconImage(bondUrl);
  if (bondImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius - 6, 0, Math.PI * 2);
    ctx.clip();
    if (banned) {
      ctx.filter = 'grayscale(100%) brightness(55%)';
    }
    const iconDim = radius * 1.38;
    ctx.drawImage(bondImg, cx - iconDim / 2, cy - iconDim / 2, iconDim, iconDim);
    ctx.filter = 'none';
    ctx.restore();
  } else {
    ctx.fillStyle = catStyle.label;
    ctx.font = `700 28px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(bond.name.slice(0, 2), cx, cy);
  }

  // Outer tactical ring
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.lineWidth = bond.category === 'core' ? 6.5 : 5;
  ctx.strokeStyle = banned ? '#ef4444' : isWanted ? '#4ade80' : catStyle.stroke;
  if (banned) {
    ctx.setLineDash([9, 6]);
  }
  ctx.stroke();
  ctx.restore();

  // Top-right status micro-badge (免 / 禁 / ★)
  const statusBadge = bond.immuneToBan
    ? { text: '免', bg: '#7e22ce', fg: '#f3e8ff' }
    : banned
      ? { text: '禁', bg: '#dc2626', fg: '#fee2e2' }
      : isWanted
        ? { text: '★', bg: '#16a34a', fg: '#dcfce7' }
        : null;

  if (statusBadge) {
    const bx = size - 20;
    const by = 20;
    ctx.save();
    ctx.beginPath();
    ctx.arc(bx, by, 14, 0, Math.PI * 2);
    ctx.fillStyle = statusBadge.bg;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#0b0f17';
    ctx.stroke();
    ctx.fillStyle = statusBadge.fg;
    ctx.font = `700 15px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(statusBadge.text, bx, by + 1);
    ctx.restore();
  }

  try {
    const dataUrl = canvas.toDataURL('image/png');
    spriteCache.set(cacheKey, dataUrl);
    return dataUrl;
  } catch {
    return null;
  }
}

/**
 * Preloads all bundled local WebP icons for the bundle and composites cached G6 Canvas sprites
 * (units with tier borders + top-left core faction badges, bonds with circular tactical emblems).
 * Strictly zero external network requests.
 */
export async function buildNetworkSpriteMap(params: {
  bundle: StrongholdBundle;
  banResult: BanSimulationResult;
  lockedWantBondIds: string[];
  guaranteedAnchorChessIds: Set<string>;
}): Promise<Record<string, string>> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return {};
  }

  const { bundle, banResult, lockedWantBondIds, guaranteedAnchorChessIds } = params;
  const preloadEntries: PreloadIconEntry[] = [];

  for (const bond of bundle.bonds) {
    preloadEntries.push({
      url: getBondIconUrl(bond),
      fallbackUrl: getBondIconFallbackUrl(bond),
    });
  }
  for (const unit of bundle.units) {
    if (unit.isDiySlot) continue;
    preloadEntries.push({
      url: getUnitIconUrl(unit),
      fallbackUrl: getUnitIconFallbackUrl(unit),
    });
  }

  await preloadIconImages(preloadEntries);

  const bondLookup = new Map(bundle.bonds.map((b) => [b.bondId, b]));
  const effectiveBannedSet = new Set(banResult.effectiveBannedBondIds);
  const wantedSet = new Set(lockedWantBondIds);
  const spriteMap: Record<string, string> = {};

  for (const bond of bundle.bonds) {
    const summary = banResult.bondSummaries[bond.bondId];
    const banned =
      effectiveBannedSet.has(bond.bondId) ||
      Boolean(summary?.isBanned) ||
      Boolean(summary?.isModeInactive);
    const sprite = composeBondNodeSprite({
      bond,
      banned,
      isWanted: wantedSet.has(bond.bondId),
    });
    if (sprite) {
      spriteMap[`bond:${bond.bondId}`] = sprite;
    }
  }

  for (const unit of bundle.units) {
    if (unit.isDiySlot) continue;
    const status = banResult.unitStatuses[unit.chessId];
    const alive = status ? status.alive : true;
    const sprite = composeUnitNodeSprite({
      unit,
      banned: !alive,
      isStackerCore: Boolean(status?.isStackerCore),
      isGuaranteedAnchor: alive && guaranteedAnchorChessIds.has(unit.chessId),
      bondLookup,
    });
    if (sprite) {
      spriteMap[`unit:${unit.chessId}`] = sprite;
    }
  }

  return spriteMap;
}
