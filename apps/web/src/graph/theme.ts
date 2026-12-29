import type { EdgeData, NodeData } from '@antv/g6';
import type { BondCategory, UnitTier } from '@weishu/shared-types';

type NodeStyle = NonNullable<NodeData['style']>;
type EdgeStyle = NonNullable<EdgeData['style']>;

/**
 * Arknights / Rhodes Island dark tactical Canvas theme tokens for AntV G6 v5.
 * Pure Canvas style tokens ONLY — no HTML/DOM nodes inside G6.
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
  1: 22,
  2: 24,
  3: 26,
  4: 28,
  5: 32,
  6: 36,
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
    size: 52,
    shortTag: '核心',
  },
  sub_combat: {
    stroke: '#38bdf8',
    fill: '#0b2032',
    glow: '#7dd3fc',
    label: '#e0f2fe',
    size: 40,
    shortTag: '战斗',
  },
  sub_bench: {
    stroke: '#2dd4bf',
    fill: '#0a2422',
    glow: '#5eead4',
    label: '#ccfbf1',
    size: 38,
    shortTag: '整备',
  },
  special: {
    stroke: '#a855f7',
    fill: '#1f1030',
    glow: '#c084fc',
    label: '#f3e8ff',
    size: 38,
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
 * Declarative G6 v5 node state styles for Modal 1 (Network).
 */
export const NETWORK_NODE_STATES: Record<string, NodeStyle> = {
  alive: {
    opacity: 1,
    labelOpacity: 0.95,
  },
  banned: {
    opacity: 0.22,
    fill: '#111827',
    stroke: '#ef4444',
    lineDash: [4, 3],
    labelFill: '#64748b',
    labelOpacity: 0.45,
    halo: false,
  },
  focused: {
    opacity: 1,
    labelOpacity: 1,
    lineWidth: 3.5,
    halo: true,
    haloStroke: '#38bdf8',
    haloLineWidth: 8,
    haloStrokeOpacity: 0.42,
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
    stroke: '#facc15',
    lineWidth: 3.5,
    halo: true,
    haloStroke: '#facc15',
    haloLineWidth: 9,
    haloStrokeOpacity: 0.5,
    zIndex: 25,
  },
  wanted: {
    halo: true,
    haloStroke: '#22c55e',
    haloLineWidth: 7,
    haloStrokeOpacity: 0.48,
    stroke: '#4ade80',
    lineWidth: 3.5,
  },
};

/**
 * Declarative G6 v5 edge state styles for Modal 1 (Network).
 */
export const NETWORK_EDGE_STATES: Record<string, EdgeStyle> = {
  alive: {
    opacity: 0.8,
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
    opacity: 0.06,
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
 * Declarative G6 v5 node state styles for Modal 2 (Mindmap).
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
