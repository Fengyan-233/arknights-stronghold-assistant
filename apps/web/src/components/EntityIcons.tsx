import { useMemo, useState } from 'react';
import type { BondDef, StrongholdBundle, UnitDef, UnitTier } from '@weishu/shared-types';
import {
  getBondIconFallbackUrl,
  getBondIconUrl,
  getUnitIconFallbackUrl,
  getUnitIconUrl,
} from '../platform/iconRegistry';

export type BondIconSize = '2xs' | 'xs' | 'sm' | 'md' | 'lg';
export type UnitAvatarSize = 'xs' | 'sm' | 'md' | 'lg';

export interface BondIconProps {
  bond: Pick<BondDef, 'bondId' | 'name'> & { category?: BondDef['category'] };
  size?: BondIconSize;
  banned?: boolean;
  className?: string;
  title?: string;
}

export interface UnitAvatarProps {
  unit: Pick<UnitDef, 'charId' | 'name' | 'tier' | 'coreBondIds'> & { isDiySlot?: boolean };
  bundle?: Pick<StrongholdBundle, 'bonds'>;
  size?: UnitAvatarSize;
  banned?: boolean;
  showCoreBadges?: boolean;
  showTierTag?: boolean;
  className?: string;
  title?: string;
}

const BOND_SIZE_CLASS: Record<BondIconSize, string> = {
  '2xs': 'h-2.5 w-2.5',
  xs: 'h-3.5 w-3.5',
  sm: 'h-[18px] w-[18px]',
  md: 'h-6 w-6',
  lg: 'h-8 w-8',
};

const UNIT_SIZE_CONFIG: Record<
  UnitAvatarSize,
  {
    box: string;
    radius: string;
    borderWidth: string;
    badgeWrap: string;
    badgeIconSize: BondIconSize;
    badgeOffset: string;
    tierTag: string;
  }
> = {
  xs: {
    box: 'h-7 w-7',
    radius: 'rounded-md',
    borderWidth: 'border-[1.5px]',
    badgeWrap: 'h-3.5 w-3.5',
    badgeIconSize: '2xs',
    badgeOffset: '-left-1 -top-1',
    tierTag: 'text-[8px] px-0.5 leading-tight',
  },
  sm: {
    box: 'h-9 w-9',
    radius: 'rounded-md',
    borderWidth: 'border-2',
    badgeWrap: 'h-4 w-4',
    badgeIconSize: '2xs',
    badgeOffset: '-left-1 -top-1',
    tierTag: 'text-[8px] px-1 leading-tight',
  },
  md: {
    box: 'h-12 w-12',
    radius: 'rounded-lg',
    borderWidth: 'border-2',
    badgeWrap: 'h-[18px] w-[18px]',
    badgeIconSize: 'xs',
    badgeOffset: '-left-1 -top-1',
    tierTag: 'text-[9px] px-1 leading-tight',
  },
  lg: {
    box: 'h-16 w-16',
    radius: 'rounded-xl',
    borderWidth: 'border-2',
    badgeWrap: 'h-5 w-5',
    badgeIconSize: 'xs',
    badgeOffset: '-left-1.5 -top-1.5',
    tierTag: 'text-[10px] px-1.5 leading-tight',
  },
};

const TIER_BORDER_CLASS: Record<UnitTier, string> = {
  1: 'border-slate-400/75',
  2: 'border-emerald-400/80',
  3: 'border-sky-400/85',
  4: 'border-violet-400/85',
  5: 'border-amber-400/90',
  6: 'border-orange-500/95',
};

const TIER_TAG_CLASS: Record<UnitTier, string> = {
  1: 'bg-slate-600 text-slate-50',
  2: 'bg-emerald-600 text-slate-950',
  3: 'bg-sky-500 text-slate-950',
  4: 'bg-violet-500 text-white',
  5: 'bg-amber-400 text-slate-950',
  6: 'bg-orange-500 text-slate-950',
};

/**
 * Reusable Stronghold Protocol bond emblem icon backed by bundled offline WebP assets
 * with deterministic zero-network SVG fallback on load failure.
 */
export function BondIcon({
  bond,
  size = 'sm',
  banned = false,
  className = '',
  title,
}: BondIconProps) {
  const [failedBondId, setFailedBondId] = useState<string | null>(null);
  const useFallback = failedBondId === bond.bondId;
  const src = useFallback ? getBondIconFallbackUrl(bond) : getBondIconUrl(bond);

  return (
    <img
      src={src}
      alt={bond.name}
      title={title ?? bond.name}
      draggable={false}
      decoding="async"
      onError={() => {
        if (!useFallback) {
          setFailedBondId(bond.bondId);
        }
      }}
      className={`inline-block shrink-0 select-none object-contain ${BOND_SIZE_CLASS[size]} ${
        banned ? 'grayscale opacity-45' : ''
      } ${className}`.trim()}
    />
  );
}

/**
 * Reusable operator portrait avatar backed by bundled offline WebP assets,
 * tier-colored border, top-left core faction badge(s) (including multi-core operators),
 * banned grayscale/dimming state, and deterministic zero-network SVG fallback.
 */
export function UnitAvatar({
  unit,
  bundle,
  size = 'md',
  banned = false,
  showCoreBadges = true,
  showTierTag = false,
  className = '',
  title,
}: UnitAvatarProps) {
  const [failedCharId, setFailedCharId] = useState<string | null>(null);
  const useFallback = failedCharId === unit.charId;
  const src = useFallback ? getUnitIconFallbackUrl(unit) : getUnitIconUrl(unit);

  const cfg = UNIT_SIZE_CONFIG[size];
  const tierBorder = banned
    ? 'border-red-500/65'
    : (TIER_BORDER_CLASS[unit.tier] ?? 'border-cyan-400/80');
  const tierTagColor = TIER_TAG_CLASS[unit.tier] ?? 'bg-cyan-500 text-slate-950';

  const coreBonds = useMemo<BondIconProps['bond'][]>(() => {
    if (!showCoreBadges || !unit.coreBondIds || unit.coreBondIds.length === 0) {
      return [];
    }
    const bondLookup = new Map<string, BondDef>();
    if (bundle?.bonds) {
      for (const b of bundle.bonds) {
        bondLookup.set(b.bondId, b);
      }
    }
    return unit.coreBondIds.map((bondId) => {
      const found = bondLookup.get(bondId);
      return found
        ? { bondId: found.bondId, name: found.name, category: found.category }
        : { bondId, name: bondId, category: 'core' };
    });
  }, [showCoreBadges, unit.coreBondIds, bundle?.bonds]);

  return (
    <div
      title={title ?? `${unit.name} (${unit.tier}阶)`}
      className={`relative inline-flex shrink-0 select-none ${cfg.box} ${className}`.trim()}
    >
      {/* Portrait frame */}
      <div
        className={`relative h-full w-full overflow-hidden bg-[#0b0f17] ${cfg.radius} ${cfg.borderWidth} ${tierBorder}`}
      >
        <img
          src={src}
          alt={unit.name}
          draggable={false}
          loading="lazy"
          decoding="async"
          onError={() => {
            if (!useFallback) {
              setFailedCharId(unit.charId);
            }
          }}
          className={`h-full w-full object-cover transition ${
            banned ? 'grayscale opacity-45 contrast-75' : ''
          }`}
        />

        {banned && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-red-950/35"
          />
        )}

        {showTierTag && (
          <span
            className={`pointer-events-none absolute bottom-0 right-0 rounded-tl font-mono font-bold ${cfg.tierTag} ${
              banned ? 'bg-slate-700 text-slate-300' : tierTagColor
            }`}
          >
            T{unit.tier}
          </span>
        )}
      </div>

      {/* Top-left core faction corner badge(s), supports multi-core operators (2+ badges) */}
      {coreBonds.length > 0 && (
        <div
          className={`pointer-events-none absolute ${cfg.badgeOffset} z-10 flex items-center -space-x-1`}
        >
          {coreBonds.map((bond) => (
            <span
              key={bond.bondId}
              title={bond.name}
              className={`inline-flex items-center justify-center rounded-full border bg-[#0b0f17]/95 shadow-sm ring-1 ring-black/60 ${cfg.badgeWrap} ${
                banned ? 'border-red-500/50' : 'border-amber-400/70'
              }`}
            >
              <BondIcon
                bond={bond}
                size={cfg.badgeIconSize}
                banned={banned}
                title={bond.name}
              />
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
