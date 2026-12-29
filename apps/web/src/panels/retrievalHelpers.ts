import type {
  RetrievalChainPath,
  RetrievalOpportunity,
  SearchToolType,
  UnitTier,
} from '@weishu/shared-types';

export const SHOP_LEVELS: readonly UnitTier[] = [1, 2, 3, 4, 5, 6];

export const ALL_SEARCH_TOOLS: readonly SearchToolType[] = [
  'comm_device',
  'pager_module',
  'beacon',
  'hr_record',
  'mimic',
  'operator_exclusive',
];

export const SEARCH_TOOL_LABELS: Record<SearchToolType, string> = {
  comm_device: '简易通讯机',
  pager_module: '寻呼模块',
  hr_record: '人事部记录',
  beacon: '信标',
  mimic: '拟态物质',
  operator_exclusive: '专属检索',
};

export function opportunityToChainPath(opp: RetrievalOpportunity): RetrievalChainPath {
  return {
    steps: [
      {
        stepIndex: 0,
        anchor: opp.anchor,
        firstBondId: opp.firstBondId,
        target: opp.target,
        shopLevelL: opp.shopLevelL,
        tool: opp.tool,
        probability: opp.probability,
        candidateCount: opp.candidateCount,
        candidates: opp.candidates,
        isEmptySetFallback: opp.isEmptySetFallback,
        note: opp.note,
      },
    ],
    combinedProbability: opp.probability,
    scoreCost: 0,
    isGuaranteed: opp.isGuaranteed,
  };
}

export function formatProbPct(prob: number): string {
  if (prob >= 1 - 1e-9) return '100%';
  return `${(prob * 100).toFixed(1)}%`;
}

export function filterOpportunities(
  list: readonly RetrievalOpportunity[],
  toolFilter: SearchToolType | 'all',
  query: string,
): RetrievalOpportunity[] {
  const q = query.trim().toLowerCase();
  return list.filter((opp) => {
    if (toolFilter !== 'all' && opp.tool !== toolFilter) return false;
    if (!q) return true;
    return (
      opp.anchor.name.toLowerCase().includes(q) ||
      opp.target.name.toLowerCase().includes(q) ||
      opp.anchor.charId.toLowerCase().includes(q) ||
      opp.target.charId.toLowerCase().includes(q)
    );
  });
}
