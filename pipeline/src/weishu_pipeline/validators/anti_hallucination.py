"""Stage L3 deterministic anti-hallucination validator for Stronghold Protocol.

Implements WORK_PLAN §6.3 L3 verification gates strictly aligned with the
TypeScript `ArchetypeCard` contract in `packages/shared-types/src/bundle.ts`:
  1. Watermark / outdated-repost hard interception
  2. Entity normalization & official bundle whitelist enforcement
  3. Transfer equip truth verification (rejects non-transferable bonds & mismatched equips)
  4. First-bond retrieval anchor truth verification (incl. `comm_device` empty-set self-fallback)
  5. Single-core implicit ban trap detection & auto-enrichment
  6. Confidence & governance guard + strict TS schema normalization
"""

from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from ..m3_models import (
    ValidatedArchetypeResult,
    ValidationIssue,
    WatermarkConfig,
    is_within_watermark,
)
from .normalizer import EntityNormalizer

VALID_ORIGINS = frozenset({"community_extracted", "manual", "agent_synthesized"})
VALID_VERIFICATION_STATUSES = frozenset({"verified", "needs_review", "theorycrafted"})
VALID_LIFECYCLE_STATUSES = frozenset({"active", "needs_review", "deprecated"})
VALID_PREFER_RANKS = frozenset({"normal", "elite", "either"})
VALID_STACKING_ROLES = frozenset(
    {"stacker", "cap_mult", "cap_add", "extra_pierce", "grant_stacker"}
)
VALID_TOPOLOGY_RELATIONS = frozenset({"front_of", "back_of", "around_8"})
VALID_RETRIEVAL_TOOLS = frozenset(
    {"comm_device", "pager_module", "hr_record", "beacon", "mimic"}
)
FIRST_BOND_TOOLS = frozenset({"comm_device", "pager_module", "hr_record"})
SAME_TIER_TOOLS = frozenset({"beacon", "mimic"})
VALID_SOURCE_PLATFORMS = frozenset(
    {"bilibili", "nga", "heybox", "prts", "agent_synthesis"}
)

_PREFER_RANK_ALIASES: dict[str, str] = {
    "normal": "normal",
    "white": "normal",
    "白": "normal",
    "白卡": "normal",
    "初始": "normal",
    "elite": "elite",
    "gold": "elite",
    "金": "elite",
    "金卡": "elite",
    "精锐": "elite",
    "either": "either",
    "any": "either",
    "任意": "either",
    "皆可": "either",
}

_RETRIEVAL_TOOL_ALIASES: dict[str, str] = {
    "comm_device": "comm_device",
    "简易通讯机": "comm_device",
    "通讯机": "comm_device",
    "pager_module": "pager_module",
    "寻呼模块": "pager_module",
    "寻呼": "pager_module",
    "寻呼机": "pager_module",
    "hr_record": "hr_record",
    "人事部记录": "hr_record",
    "记录": "hr_record",
    "beacon": "beacon",
    "信标": "beacon",
    "mimic": "mimic",
    "拟态物质": "mimic",
    "拟态": "mimic",
}

_TOPOLOGY_ALIASES: dict[str, str] = {
    "front_of": "front_of",
    "front_1": "front_of",
    "front": "front_of",
    "身前": "front_of",
    "back_of": "back_of",
    "back_1": "back_of",
    "back": "back_of",
    "身后": "back_of",
    "around_8": "around_8",
    "around": "around_8",
    "周围8格": "around_8",
    "周围八格": "around_8",
}

_WARNING_CONFIDENCE_PENALTY = 0.08
_SAFE_FILENAME_RE = re.compile(r"[^A-Za-z0-9_.-]+")


def _dedup_preserve(items: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for item in items:
        if item not in seen:
            seen.add(item)
            out.append(item)
    return out


def _as_str_list(value: Any) -> list[str]:
    if not isinstance(value, list):
        return []
    return [str(x).strip() for x in value if x is not None and str(x).strip()]


def _clamp_float(value: Any, default: float, lo: float = 0.0, hi: float = 1.0) -> float:
    try:
        num = float(value)
    except (TypeError, ValueError):
        return default
    return max(lo, min(hi, num))


def _is_unit_alive_under_bans(unit: dict[str, Any], banned_bonds: set[str], immune_bonds: set[str]) -> bool:
    effective_bans = banned_bonds - immune_bonds
    core_bonds = list(unit.get("coreBondIds") or [])
    if core_bonds:
        return not all(b in effective_bans for b in core_bonds)
    sub_bonds = list(unit.get("subBondIds") or [])
    if sub_bonds:
        return not all(b in effective_bans for b in sub_bonds)
    return True


def _first_bond_candidates(
    bundle: dict[str, Any],
    anchor: dict[str, Any],
    first_bond_id: str,
    target_level: int,
    banned_bonds: set[str] | None = None,
) -> list[dict[str, Any]]:
    """Compute valid non-special, non-DIY first-bond retrieval candidates for `anchor` at `target_level`."""
    immune_bonds = {
        b["bondId"]
        for b in (bundle.get("bonds") or [])
        if b.get("immuneToBan")
    }
    bans = banned_bonds or set()
    anchor_char_id = anchor.get("charId")
    candidates: list[dict[str, Any]] = []
    for unit in bundle.get("units") or []:
        if unit.get("isDiySlot") or unit.get("isHidden") or unit.get("isSpecialPolicyUnit"):
            continue
        if unit.get("charId") == anchor_char_id:
            continue
        if int(unit.get("tier") or 99) > target_level:
            continue
        if first_bond_id not in (unit.get("bondIds") or []):
            continue
        if bans and not _is_unit_alive_under_bans(unit, bans, immune_bonds):
            continue
        candidates.append(unit)
    return candidates


def validate_archetype_draft(
    draft: dict[str, Any],
    bundle: dict[str, Any],
    watermark: WatermarkConfig,
    *,
    normalizer: EntityNormalizer | None = None,
    outdated_flag: bool = False,
) -> ValidatedArchetypeResult:
    """Validate and normalize a raw ArchetypeCard draft against official bundle truth.

    Never silently emits garbage entity IDs: any `error`-severity issue fails
    validation (`passed=False`, `routed_to_review=True`, `card=None`).
    """
    if not isinstance(draft, dict):
        return ValidatedArchetypeResult(
            passed=False,
            routed_to_review=True,
            card=None,
            issues=[
                ValidationIssue(
                    severity="error",
                    code="INVALID_DRAFT_TYPE",
                    field="$",
                    message=f"Expected draft dict, got {type(draft).__name__}",
                )
            ],
            normalized_entities={},
        )

    norm = normalizer if normalizer is not None else EntityNormalizer.from_bundle(bundle)
    issues: list[ValidationIssue] = []
    normalized_entities: dict[str, dict[str, str]] = {
        "units": {},
        "bonds": {},
        "equips": {},
        "strategies": {},
    }

    # ------------------------------------------------------------------
    # 1. Watermark / Outdated Gate (immediate rejection on failure)
    # ------------------------------------------------------------------
    if outdated_flag or bool(draft.get("outdated_content_detected")) or bool(draft.get("is_outdated_repost")):
        reason = draft.get("outdated_reason") or "flagged as outdated or reposted pre-patch content"
        return ValidatedArchetypeResult(
            passed=False,
            routed_to_review=True,
            card=None,
            issues=[
                ValidationIssue(
                    severity="error",
                    code="OUTDATED_CONTENT",
                    field="outdated_flag",
                    message=f"Rejected outdated content: {reason}",
                )
            ],
            normalized_entities=normalized_entities,
        )

    origin_raw = str(draft.get("origin") or "community_extracted").strip()
    raw_sources = draft.get("sources")
    sources_list = raw_sources if isinstance(raw_sources, list) else []

    outdated_issues: list[ValidationIssue] = []
    for idx, src in enumerate(sources_list):
        if not isinstance(src, dict):
            continue
        platform = str(src.get("platform") or "").strip()
        errata_rescanned = bool(src.get("errataRescanned") or src.get("errata_rescanned"))
        exempt = (
            origin_raw == "manual"
            or platform == "prts"
            or (watermark.allow_pinned_errata_rescan and errata_rescanned)
        )
        if exempt:
            continue
        pub_at = src.get("publishedAt") or src.get("published_at")
        if not pub_at:
            outdated_issues.append(
                ValidationIssue(
                    severity="error",
                    code="OUTDATED_CONTENT",
                    field=f"sources[{idx}].publishedAt",
                    message="Missing publishedAt timestamp on non-manual source; cannot verify watermark.",
                )
            )
            continue
        within, wm_reason = is_within_watermark(str(pub_at), watermark)
        if not within:
            outdated_issues.append(
                ValidationIssue(
                    severity="error",
                    code="OUTDATED_CONTENT",
                    field=f"sources[{idx}].publishedAt",
                    message=f"Source timestamp failed watermark gate: {wm_reason}",
                )
            )

    # Also check top-level publishedAt if sources list is empty on community_extracted draft
    if not sources_list and origin_raw != "manual":
        top_pub = draft.get("publishedAt") or draft.get("published_at")
        if top_pub:
            within, wm_reason = is_within_watermark(str(top_pub), watermark)
            if not within:
                outdated_issues.append(
                    ValidationIssue(
                        severity="error",
                        code="OUTDATED_CONTENT",
                        field="publishedAt",
                        message=f"Draft timestamp failed watermark gate: {wm_reason}",
                    )
                )

    if outdated_issues:
        return ValidatedArchetypeResult(
            passed=False,
            routed_to_review=True,
            card=None,
            issues=outdated_issues,
            normalized_entities=normalized_entities,
        )

    # ------------------------------------------------------------------
    # Helper closures for strict entity normalization + error recording
    # ------------------------------------------------------------------
    def _norm_unit(raw: Any, field_path: str) -> str | None:
        text = str(raw).strip() if raw is not None else ""
        if not text:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="UNRESOLVED_ENTITY",
                    field=field_path,
                    message="Empty unit reference.",
                )
            )
            return None
        resolved = norm.normalize_unit(text)
        if resolved is None:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="UNRESOLVED_ENTITY",
                    field=field_path,
                    message=f"Unresolved operator reference: {text!r}",
                )
            )
            return None
        normalized_entities["units"][text] = resolved
        return resolved

    def _norm_bond(raw: Any, field_path: str) -> str | None:
        text = str(raw).strip() if raw is not None else ""
        if not text:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="UNRESOLVED_ENTITY",
                    field=field_path,
                    message="Empty bond reference.",
                )
            )
            return None
        resolved = norm.normalize_bond(text)
        if resolved is None:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="UNRESOLVED_ENTITY",
                    field=field_path,
                    message=f"Unresolved bond reference: {text!r}",
                )
            )
            return None
        normalized_entities["bonds"][text] = resolved
        return resolved

    def _norm_equip(raw: Any, field_path: str) -> str | None:
        text = str(raw).strip() if raw is not None else ""
        if not text:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="UNRESOLVED_ENTITY",
                    field=field_path,
                    message="Empty equip reference.",
                )
            )
            return None
        resolved = norm.normalize_equip(text)
        if resolved is None:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="UNRESOLVED_ENTITY",
                    field=field_path,
                    message=f"Unresolved equip reference: {text!r}",
                )
            )
            return None
        normalized_entities["equips"][text] = resolved
        return resolved

    def _norm_strategy(raw: Any, field_path: str) -> str | None:
        text = str(raw).strip() if raw is not None else ""
        if not text:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="UNRESOLVED_ENTITY",
                    field=field_path,
                    message="Empty strategy reference.",
                )
            )
            return None
        resolved = norm.normalize_strategy(text)
        if resolved is None:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="UNRESOLVED_ENTITY",
                    field=field_path,
                    message=f"Unresolved strategy reference: {text!r}",
                )
            )
            return None
        normalized_entities["strategies"][text] = resolved
        return resolved

    def _norm_list(raw_list: Any, fn: Any, field_path: str) -> list[str]:
        if not isinstance(raw_list, list):
            return []
        out: list[str] = []
        for idx, item in enumerate(raw_list):
            res = fn(item, f"{field_path}[{idx}]")
            if res is not None:
                out.append(res)
        return _dedup_preserve(out)

    # ------------------------------------------------------------------
    # 2. Required Identity + Entity Normalization & Whitelist Check
    # ------------------------------------------------------------------
    archetype_id = str(draft.get("archetypeId") or "").strip()
    title = str(draft.get("title") or "").strip()
    if not archetype_id:
        issues.append(
            ValidationIssue(
                severity="error",
                code="MISSING_REQUIRED_FIELD",
                field="archetypeId",
                message="ArchetypeCard requires a non-empty `archetypeId`.",
            )
        )
    if not title:
        issues.append(
            ValidationIssue(
                severity="error",
                code="MISSING_REQUIRED_FIELD",
                field="title",
                message="ArchetypeCard requires a non-empty `title`.",
            )
        )

    # banConstraints
    bc_raw = draft.get("banConstraints") or {}
    must_alive_bonds = _norm_list(
        bc_raw.get("mustAliveBonds"), _norm_bond, "banConstraints.mustAliveBonds"
    )
    must_alive_units = _norm_list(
        bc_raw.get("mustAliveUnits"), _norm_unit, "banConstraints.mustAliveUnits"
    )
    favorable_bans = _norm_list(
        bc_raw.get("favorableBans"), _norm_bond, "banConstraints.favorableBans"
    )
    pivot_targets = _dedup_preserve(_as_str_list(bc_raw.get("pivotTargets")))

    # startupAndEconomy
    se_raw = draft.get("startupAndEconomy") or {}
    recommended_strategies = _norm_list(
        se_raw.get("recommendedStrategies"),
        _norm_strategy,
        "startupAndEconomy.recommendedStrategies",
    )
    recommended_diy_units = _norm_list(
        se_raw.get("recommendedDiyUnits"),
        _norm_unit,
        "startupAndEconomy.recommendedDiyUnits",
    )
    early_transition = str(se_raw.get("earlyTransition") or "").strip()
    leveling_rhythm = str(se_raw.get("levelingRhythm") or "").strip()

    # stackingEngine
    stk_raw = draft.get("stackingEngine") or {}
    primary_bonds = _norm_list(
        stk_raw.get("primaryBonds"), _norm_bond, "stackingEngine.primaryBonds"
    )
    secondary_bonds = _norm_list(
        stk_raw.get("secondaryBonds"), _norm_bond, "stackingEngine.secondaryBonds"
    )

    core_units_out: list[dict[str, Any]] = []
    for idx, cu in enumerate(stk_raw.get("coreUnits") or []):
        if not isinstance(cu, dict):
            continue
        cid = _norm_unit(cu.get("charId"), f"stackingEngine.coreUnits[{idx}].charId")
        raw_rank = str(cu.get("preferRank") or "either").strip().casefold()
        prefer_rank = _PREFER_RANK_ALIASES.get(raw_rank)
        if prefer_rank is None:
            issues.append(
                ValidationIssue(
                    severity="warning",
                    code="INVALID_ENUM_NORMALIZED",
                    field=f"stackingEngine.coreUnits[{idx}].preferRank",
                    message=f"Unknown preferRank {cu.get('preferRank')!r}; defaulted to 'either'.",
                )
            )
            prefer_rank = "either"
        role = str(cu.get("role") or "stacker").strip()
        if role not in VALID_STACKING_ROLES:
            issues.append(
                ValidationIssue(
                    severity="warning",
                    code="INVALID_ENUM_NORMALIZED",
                    field=f"stackingEngine.coreUnits[{idx}].role",
                    message=f"Unknown stacking role {role!r}; defaulted to 'stacker'.",
                )
            )
            role = "stacker"
        if cid is not None:
            entry: dict[str, Any] = {
                "charId": cid,
                "preferRank": prefer_rank,
                "role": role,
            }
            note = str(cu.get("note") or "").strip()
            if note:
                entry["note"] = note
            core_units_out.append(entry)

    position_topology_out: list[dict[str, Any]] = []
    for idx, pos in enumerate(stk_raw.get("positionTopology") or []):
        if not isinstance(pos, dict):
            continue
        from_id = _norm_unit(
            pos.get("fromCharId"), f"stackingEngine.positionTopology[{idx}].fromCharId"
        )
        to_id = _norm_unit(
            pos.get("toCharId"), f"stackingEngine.positionTopology[{idx}].toCharId"
        )
        raw_rel = str(pos.get("relation") or "").strip().casefold()
        rel = _TOPOLOGY_ALIASES.get(raw_rel)
        if rel is None:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="INVALID_TOPOLOGY_RELATION",
                    field=f"stackingEngine.positionTopology[{idx}].relation",
                    message=f"Unsupported topology relation: {pos.get('relation')!r}",
                )
            )
            continue
        if from_id is not None and to_id is not None:
            position_topology_out.append(
                {"fromCharId": from_id, "toCharId": to_id, "relation": rel}
            )

    # transferAndRetrieval
    tr_raw = draft.get("transferAndRetrieval") or {}
    transfers_out: list[dict[str, Any]] = []
    for idx, tr in enumerate(tr_raw.get("transfers") or []):
        if not isinstance(tr, dict):
            continue
        carrier_id = _norm_unit(
            tr.get("carrierCharId"), f"transferAndRetrieval.transfers[{idx}].carrierCharId"
        )
        equip_id = _norm_equip(
            tr.get("equipId"), f"transferAndRetrieval.transfers[{idx}].equipId"
        )
        target_bond_id = _norm_bond(
            tr.get("targetBondId"), f"transferAndRetrieval.transfers[{idx}].targetBondId"
        )
        if carrier_id is not None and equip_id is not None and target_bond_id is not None:
            transfers_out.append(
                {
                    "carrierCharId": carrier_id,
                    "equipId": equip_id,
                    "targetBondId": target_bond_id,
                }
            )

    retrieval_chains_out: list[dict[str, Any]] = []
    for idx, rc in enumerate(tr_raw.get("retrievalChains") or []):
        if not isinstance(rc, dict):
            continue
        anchor_id = _norm_unit(
            rc.get("anchorCharId"),
            f"transferAndRetrieval.retrievalChains[{idx}].anchorCharId",
        )
        raw_tool = str(rc.get("tool") or "").strip()
        tool = _RETRIEVAL_TOOL_ALIASES.get(raw_tool) or _RETRIEVAL_TOOL_ALIASES.get(
            raw_tool.casefold()
        )
        if tool not in VALID_RETRIEVAL_TOOLS:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="INVALID_RETRIEVAL_TOOL",
                    field=f"transferAndRetrieval.retrievalChains[{idx}].tool",
                    message=f"Unsupported retrieval tool: {raw_tool!r}",
                )
            )
            continue
        try:
            target_level = int(rc.get("targetLevelL"))
        except (TypeError, ValueError):
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="INVALID_RETRIEVAL_LEVEL",
                    field=f"transferAndRetrieval.retrievalChains[{idx}].targetLevelL",
                    message=f"Invalid targetLevelL: {rc.get('targetLevelL')!r}",
                )
            )
            continue
        if not (1 <= target_level <= 6):
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="INVALID_RETRIEVAL_LEVEL",
                    field=f"transferAndRetrieval.retrievalChains[{idx}].targetLevelL",
                    message=f"targetLevelL must be between 1 and 6, got {target_level}",
                )
            )
            continue
        target_char_ids = _norm_list(
            rc.get("targetCharIds"),
            _norm_unit,
            f"transferAndRetrieval.retrievalChains[{idx}].targetCharIds",
        )
        if anchor_id is not None:
            chain_entry: dict[str, Any] = {
                "anchorCharId": anchor_id,
                "tool": tool,
                "targetLevelL": target_level,
                "targetCharIds": target_char_ids,
            }
            note = str(rc.get("note") or "").strip()
            if note:
                chain_entry["note"] = note
            retrieval_chains_out.append(chain_entry)

    key_fusions = _norm_list(
        tr_raw.get("keyFusions"), _norm_equip, "transferAndRetrieval.keyFusions"
    )

    # terminalCarries
    tc_raw = draft.get("terminalCarries") or {}
    main_carries = _norm_list(
        tc_raw.get("mainCarries"), _norm_unit, "terminalCarries.mainCarries"
    )
    sub_carries = _norm_list(
        tc_raw.get("subCarries"), _norm_unit, "terminalCarries.subCarries"
    )
    substitutes_out: dict[str, list[str]] = {}
    raw_subs = tc_raw.get("substitutes")
    if isinstance(raw_subs, dict):
        for raw_k, raw_vals in raw_subs.items():
            norm_k = _norm_unit(raw_k, f"terminalCarries.substitutes[{raw_k!r}]")
            norm_vals = _norm_list(
                raw_vals, _norm_unit, f"terminalCarries.substitutes[{raw_k!r}]"
            )
            if norm_k is not None:
                existing = substitutes_out.get(norm_k, [])
                substitutes_out[norm_k] = _dedup_preserve(existing + norm_vals)
    requires_9pop_doc = bool(tc_raw.get("requires9PopDoc", False))

    # Optional banBranches
    ban_branches_out: list[dict[str, Any]] | None = None
    if isinstance(draft.get("banBranches"), list):
        ban_branches_out = []
        for idx, br in enumerate(draft["banBranches"]):
            if not isinstance(br, dict):
                continue
            ban_branches_out.append(
                {
                    "branchName": str(br.get("branchName") or f"branch_{idx + 1}").strip(),
                    "extraBans": _norm_list(
                        br.get("extraBans"), _norm_bond, f"banBranches[{idx}].extraBans"
                    ),
                    "earlyMidPlan": str(br.get("earlyMidPlan") or "").strip(),
                    "stackers": _norm_list(
                        br.get("stackers"), _norm_unit, f"banBranches[{idx}].stackers"
                    ),
                    "searchAnchors": _norm_list(
                        br.get("searchAnchors"),
                        _norm_unit,
                        f"banBranches[{idx}].searchAnchors",
                    ),
                    "pivotTargets": _dedup_preserve(_as_str_list(br.get("pivotTargets"))),
                }
            )

    # ------------------------------------------------------------------
    # 3. Transfer Equip Truth Check
    # ------------------------------------------------------------------
    for idx, tr in enumerate(transfers_out):
        equip = norm.get_equip(tr["equipId"])
        bond = norm.get_bond(tr["targetBondId"])
        if equip is None or bond is None:
            continue
        bond_transfer_equip_id = bond.get("transferEquipId")
        equip_give_bond_id = equip.get("giveBondId")
        if not bond_transfer_equip_id:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="INVALID_TRANSFER_EQUIP",
                    field=f"transferAndRetrieval.transfers[{idx}]",
                    message=(
                        f"Bond {bond['name']} ({tr['targetBondId']}) is non-transferable "
                        f"(no transferEquipId in official bundle)."
                    ),
                )
            )
        elif equip_give_bond_id != tr["targetBondId"]:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="INVALID_TRANSFER_EQUIP",
                    field=f"transferAndRetrieval.transfers[{idx}]",
                    message=(
                        f"Equip {equip['name']} ({tr['equipId']}) has giveBondId="
                        f"{equip_give_bond_id!r}, which does not match targetBondId="
                        f"{tr['targetBondId']!r}."
                    ),
                )
            )

    # ------------------------------------------------------------------
    # 4. First-Bond Retrieval Anchor Truth Check
    # ------------------------------------------------------------------
    favorable_ban_set = set(favorable_bans)
    for idx, rc in enumerate(retrieval_chains_out):
        anchor = norm.get_unit(rc["anchorCharId"])
        if anchor is None:
            continue
        tool = rc["tool"]
        target_level = rc["targetLevelL"]
        anchor_bonds = list(anchor.get("bondIds") or [])
        first_bond_id = anchor.get("firstBondId") or (anchor_bonds[0] if anchor_bonds else None)

        if tool in FIRST_BOND_TOOLS:
            if not first_bond_id:
                issues.append(
                    ValidationIssue(
                        severity="error",
                        code="INVALID_RETRIEVAL_ANCHOR",
                        field=f"transferAndRetrieval.retrievalChains[{idx}].anchorCharId",
                        message=f"Anchor unit {anchor['name']} ({anchor['charId']}) has no firstBondId.",
                    )
                )
                continue

            base_candidates = _first_bond_candidates(bundle, anchor, first_bond_id, target_level)
            fav_candidates = (
                _first_bond_candidates(
                    bundle, anchor, first_bond_id, target_level, banned_bonds=favorable_ban_set
                )
                if favorable_ban_set
                else base_candidates
            )
            empty_set_self_fallback_possible = tool == "comm_device" and (
                len(base_candidates) == 0 or len(fav_candidates) == 0
            )

            for t_idx, target_id in enumerate(rc["targetCharIds"]):
                target = norm.get_unit(target_id)
                if target is None:
                    continue
                if target["charId"] == anchor["charId"]:
                    if empty_set_self_fallback_possible:
                        # Valid comm_device empty-set self-retrieval (e.g. 魔王 -> 魔王)
                        continue
                    issues.append(
                        ValidationIssue(
                            severity="error",
                            code="INVALID_RETRIEVAL_CHAIN",
                            field=f"transferAndRetrieval.retrievalChains[{idx}].targetCharIds[{t_idx}]",
                            message=(
                                f"Self-retrieval of {anchor['name']} ({anchor['charId']}) via {tool} "
                                f"is only valid for comm_device when first-bond candidate pool is empty."
                            ),
                        )
                    )
                    continue

                if target.get("isSpecialPolicyUnit") or target.get("isHidden"):
                    issues.append(
                        ValidationIssue(
                            severity="error",
                            code="INVALID_RETRIEVAL_TARGET",
                            field=f"transferAndRetrieval.retrievalChains[{idx}].targetCharIds[{t_idx}]",
                            message=(
                                f"Target {target['name']} ({target['charId']}) is a hidden/special policy unit "
                                f"and cannot be retrieved from the shop pool."
                            ),
                        )
                    )
                    continue

                target_bonds = list(target.get("bondIds") or [])
                if first_bond_id not in target_bonds:
                    issues.append(
                        ValidationIssue(
                            severity="error",
                            code="INVALID_RETRIEVAL_FIRST_BOND",
                            field=f"transferAndRetrieval.retrievalChains[{idx}].targetCharIds[{t_idx}]",
                            message=(
                                f"Anchor {anchor['name']} ({anchor['charId']}) has firstBondId="
                                f"{first_bond_id!r}, which is NOT in target {target['name']} "
                                f"({target['charId']}) bondIds={target_bonds} "
                                f"(transferred or secondary bonds do not change firstBondId)."
                            ),
                        )
                    )
                    continue

                if int(target.get("tier") or 99) > target_level:
                    issues.append(
                        ValidationIssue(
                            severity="error",
                            code="INVALID_RETRIEVAL_TIER",
                            field=f"transferAndRetrieval.retrievalChains[{idx}].targetCharIds[{t_idx}]",
                            message=(
                                f"Target {target['name']} ({target['charId']}) has tier="
                                f"{target.get('tier')} > targetLevelL={target_level}."
                            ),
                        )
                    )

        elif tool in SAME_TIER_TOOLS:
            anchor_tier = int(anchor.get("tier") or 0)
            for t_idx, target_id in enumerate(rc["targetCharIds"]):
                target = norm.get_unit(target_id)
                if target is None:
                    continue
                target_tier = int(target.get("tier") or 0)
                if target_tier != anchor_tier:
                    issues.append(
                        ValidationIssue(
                            severity="error",
                            code="INVALID_RETRIEVAL_TIER",
                            field=f"transferAndRetrieval.retrievalChains[{idx}].targetCharIds[{t_idx}]",
                            message=(
                                f"Same-tier tool {tool} requires target tier ({target_tier}) "
                                f"to equal anchor tier ({anchor_tier})."
                            ),
                        )
                    )

    # ------------------------------------------------------------------
    # 5. Single-Core Implicit Ban Check
    # ------------------------------------------------------------------
    must_alive_bond_set = set(must_alive_bonds)
    for unit_id in must_alive_units:
        unit = norm.get_unit(unit_id)
        if unit is None:
            continue
        core_bonds = list(unit.get("coreBondIds") or [])
        if not core_bonds:
            continue
        if not any(b in must_alive_bond_set for b in core_bonds):
            if len(core_bonds) == 1:
                sole_core = core_bonds[0]
                bond_obj = norm.get_bond(sole_core)
                bond_label = f"{bond_obj['name']} ({sole_core})" if bond_obj else sole_core
                issues.append(
                    ValidationIssue(
                        severity="warning",
                        code="MISSING_IMPLICIT_CORE_BOND",
                        field="banConstraints.mustAliveBonds",
                        message=(
                            f"Single-core unit {unit['name']} ({unit['charId']}) in mustAliveUnits "
                            f"is implicitly banned if {bond_label} is banned; auto-added to mustAliveBonds."
                        ),
                    )
                )
                must_alive_bonds.append(sole_core)
                must_alive_bond_set.add(sole_core)
            else:
                issues.append(
                    ValidationIssue(
                        severity="warning",
                        code="MISSING_IMPLICIT_CORE_BOND",
                        field="banConstraints.mustAliveUnits",
                        message=(
                            f"Multi-core unit {unit['name']} ({unit['charId']}) in mustAliveUnits "
                            f"has none of its core bonds ({core_bonds}) listed in mustAliveBonds; "
                            f"at least one core bond must remain unbanned."
                        ),
                    )
                )

    for b_id in must_alive_bonds:
        if b_id in favorable_ban_set:
            issues.append(
                ValidationIssue(
                    severity="warning",
                    code="CONFLICTING_FAVORABLE_BAN",
                    field="banConstraints.favorableBans",
                    message=(
                        f"Bond {b_id!r} appears in both mustAliveBonds and favorableBans; "
                        f"removed from favorableBans."
                    ),
                )
            )
            favorable_bans = [x for x in favorable_bans if x != b_id]
            favorable_ban_set.discard(b_id)

    # ------------------------------------------------------------------
    # 6. Confidence & Governance Guard + Strict ArchetypeCard Assembly
    # ------------------------------------------------------------------
    if origin_raw not in VALID_ORIGINS:
        issues.append(
            ValidationIssue(
                severity="error",
                code="INVALID_GOVERNANCE_FIELD",
                field="origin",
                message=f"Invalid origin {origin_raw!r}; expected one of {sorted(VALID_ORIGINS)}.",
            )
        )
        origin = "community_extracted"
    else:
        origin = origin_raw

    ver_raw = draft.get("verificationStatus")
    if ver_raw is None or not str(ver_raw).strip():
        if origin == "agent_synthesized":
            verification_status = "theorycrafted"
        elif origin == "manual":
            verification_status = "verified"
        else:
            verification_status = "needs_review"
    else:
        ver_str = str(ver_raw).strip()
        if ver_str not in VALID_VERIFICATION_STATUSES:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="INVALID_GOVERNANCE_FIELD",
                    field="verificationStatus",
                    message=(
                        f"Invalid verificationStatus {ver_str!r}; expected one of "
                        f"{sorted(VALID_VERIFICATION_STATUSES)}."
                    ),
                )
            )
            verification_status = "needs_review"
        else:
            verification_status = ver_str

    if origin == "agent_synthesized" and verification_status == "verified":
        issues.append(
            ValidationIssue(
                severity="warning",
                code="GOVERNANCE_STATUS_DOWNGRADED",
                field="verificationStatus",
                message=(
                    "agent_synthesized archetypes cannot be auto-marked 'verified'; "
                    "downgraded to 'theorycrafted'."
                ),
            )
        )
        verification_status = "theorycrafted"

    # Normalize sources strictly matching TS ArchetypeCard['sources']
    sources_out: list[dict[str, Any]] = []
    for idx, src in enumerate(sources_list):
        if not isinstance(src, dict):
            continue
        plat = str(src.get("platform") or "").strip()
        if plat not in VALID_SOURCE_PLATFORMS:
            if origin == "agent_synthesized":
                plat = "agent_synthesis"
            elif origin == "manual":
                plat = "prts"
            else:
                issues.append(
                    ValidationIssue(
                        severity="warning",
                        code="INVALID_ENUM_NORMALIZED",
                        field=f"sources[{idx}].platform",
                        message=f"Unknown source platform {src.get('platform')!r}; defaulted to 'prts'.",
                    )
                )
                plat = "prts"
        src_entry: dict[str, Any] = {
            "platform": plat,
            "author": str(src.get("author") or "unknown").strip(),
            "title": str(src.get("title") or title or archetype_id).strip(),
            "url": str(src.get("url") or "").strip(),
            "publishedAt": str(
                src.get("publishedAt") or src.get("published_at") or watermark.patch_effective_date
            ).strip(),
        }
        timestamps = _as_str_list(src.get("timestamps"))
        if timestamps:
            src_entry["timestamps"] = timestamps
        conflict_note = str(src.get("conflictNote") or "").strip()
        if conflict_note:
            src_entry["conflictNote"] = conflict_note
        sources_out.append(src_entry)

    # pitfallsAndCounters
    pc_raw = draft.get("pitfallsAndCounters") or {}
    pitfalls = _dedup_preserve(_as_str_list(pc_raw.get("pitfalls")))
    boss_counters_out: list[dict[str, Any]] = []
    for bc in pc_raw.get("bossCounters") or []:
        if not isinstance(bc, dict):
            continue
        tip = str(bc.get("tip") or "").strip()
        if not tip:
            continue
        bc_entry: dict[str, Any] = {"tip": tip}
        boss_id = str(bc.get("bossId") or "").strip()
        if boss_id:
            bc_entry["bossId"] = boss_id
        boss_counters_out.append(bc_entry)

    # meta
    manifest = bundle.get("manifest") or {}
    meta_raw = draft.get("meta") or {}
    season_id = str(
        meta_raw.get("seasonId") or watermark.season_id or manifest.get("seasonId") or "act3autochess"
    ).strip()
    default_patch_ver = f"{season_id}:{watermark.patch_version}"
    patch_version = str(meta_raw.get("patchVersion") or default_patch_ver).strip()
    patch_effective_date = str(
        meta_raw.get("patchEffectiveDate")
        or watermark.patch_effective_date
        or manifest.get("patchEffectiveDate")
        or ""
    ).strip()
    applicable_modes = _dedup_preserve(_as_str_list(meta_raw.get("applicableModes")))
    lifecycle_status = str(meta_raw.get("status") or "active").strip()
    if lifecycle_status not in VALID_LIFECYCLE_STATUSES:
        issues.append(
            ValidationIssue(
                severity="warning",
                code="INVALID_ENUM_NORMALIZED",
                field="meta.status",
                message=f"Unknown meta.status {lifecycle_status!r}; defaulted to 'needs_review'.",
            )
        )
        lifecycle_status = "needs_review"

    warning_count = sum(1 for iss in issues if iss.severity == "warning")
    error_count = sum(1 for iss in issues if iss.severity == "error")

    base_confidence = _clamp_float(meta_raw.get("confidence"), default=0.85)
    adjusted_confidence = round(
        max(0.1, base_confidence - warning_count * _WARNING_CONFIDENCE_PENALTY), 3
    )
    freshness_weight = round(_clamp_float(meta_raw.get("freshnessWeight"), default=1.0), 3)

    if error_count > 0:
        return ValidatedArchetypeResult(
            passed=False,
            routed_to_review=True,
            card=None,
            issues=issues,
            normalized_entities=normalized_entities,
        )

    card: dict[str, Any] = {
        "archetypeId": archetype_id,
        "title": title,
        "origin": origin,
        "verificationStatus": verification_status,
        "meta": {
            "seasonId": season_id,
            "patchVersion": patch_version,
            "patchEffectiveDate": patch_effective_date,
            "applicableModes": applicable_modes,
            "status": lifecycle_status,
            "confidence": adjusted_confidence,
            "freshnessWeight": freshness_weight,
        },
        "banConstraints": {
            "mustAliveBonds": _dedup_preserve(must_alive_bonds),
            "mustAliveUnits": _dedup_preserve(must_alive_units),
            "favorableBans": _dedup_preserve(favorable_bans),
            "pivotTargets": pivot_targets,
        },
        "startupAndEconomy": {
            "recommendedStrategies": recommended_strategies,
            "recommendedDiyUnits": recommended_diy_units,
            "earlyTransition": early_transition,
            "levelingRhythm": leveling_rhythm,
        },
        "stackingEngine": {
            "primaryBonds": primary_bonds,
            "secondaryBonds": secondary_bonds,
            "coreUnits": core_units_out,
            "positionTopology": position_topology_out,
        },
        "transferAndRetrieval": {
            "transfers": transfers_out,
            "retrievalChains": retrieval_chains_out,
            "keyFusions": key_fusions,
        },
        "terminalCarries": {
            "mainCarries": main_carries,
            "subCarries": sub_carries,
            "substitutes": substitutes_out,
            "requires9PopDoc": requires_9pop_doc,
        },
        "pitfallsAndCounters": {
            "pitfalls": pitfalls,
            "bossCounters": boss_counters_out,
        },
        "sources": sources_out,
    }

    # Optional TS fields preserved cleanly when present
    pregame_reqs = _dedup_preserve(_as_str_list(draft.get("pregameRequirements")))
    if pregame_reqs:
        card["pregameRequirements"] = pregame_reqs
    related_ids = _dedup_preserve(_as_str_list(draft.get("relatedArchetypeIds")))
    if related_ids:
        card["relatedArchetypeIds"] = related_ids
    reused_modules = _dedup_preserve(_as_str_list(draft.get("reusedTransitionModuleIds")))
    if reused_modules:
        card["reusedTransitionModuleIds"] = reused_modules
    if ban_branches_out is not None:
        card["banBranches"] = ban_branches_out

    return ValidatedArchetypeResult(
        passed=True,
        routed_to_review=False,
        card=card,
        issues=issues,
        normalized_entities=normalized_entities,
    )


def save_to_review_queue(
    result: ValidatedArchetypeResult,
    raw_draft: dict[str, Any],
    review_dir: Path,
) -> Path:
    """Persist a rejected or review-routed draft alongside its validation issues."""
    target_dir = Path(review_dir)
    target_dir.mkdir(parents=True, exist_ok=True)

    raw_id = str((raw_draft or {}).get("archetypeId") or "unknown_draft").strip()
    safe_id = _SAFE_FILENAME_RE.sub("_", raw_id).strip("_") or "unknown_draft"
    digest = hashlib.sha256(
        json.dumps(raw_draft, ensure_ascii=False, sort_keys=True).encode("utf-8")
    ).hexdigest()[:10]
    out_path = target_dir / f"{safe_id}_{digest}.json"

    payload = {
        "savedAt": datetime.now(timezone.utc).isoformat(),
        "result": result.to_dict(),
        "rawDraft": raw_draft,
    }
    out_path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return out_path
