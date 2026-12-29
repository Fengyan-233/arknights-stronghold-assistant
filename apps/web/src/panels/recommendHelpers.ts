import type { VerificationStatus } from '@weishu/shared-types';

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

export interface ScoreDimensionMeta {
  key: 'coreScore' | 'banBonusScore' | 'stackCapScore' | 'pivotScore' | 'freshnessScore';
  label: string;
  weightLabel: string;
  barClass: string;
}

export const SCORE_DIMENSIONS: readonly ScoreDimensionMeta[] = [
  { key: 'coreScore', label: '核心完整度', weightLabel: '35%', barClass: 'bg-[#38bdf8]' },
  { key: 'banBonusScore', label: 'Ban 缩池/必出红利', weightLabel: '20%', barClass: 'bg-emerald-400' },
  { key: 'stackCapScore', label: '叠层上限潜力', weightLabel: '20%', barClass: 'bg-[#f59e0b]' },
  { key: 'pivotScore', label: '平滑转阵弹性', weightLabel: '15%', barClass: 'bg-purple-400' },
  { key: 'freshnessScore', label: '版本新鲜度', weightLabel: '10%', barClass: 'bg-slate-400' },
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
