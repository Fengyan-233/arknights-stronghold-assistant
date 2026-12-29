"""Multi-source ArchetypeCard fusion & deterministic persistence (WORK_PLAN §6.3 L3).

Groups validated `ArchetypeCard` dicts by `archetypeId`, weights sources by
recency & confidence, unions pitfalls / favorableBans / pivotTargets, and
explicitly records key author disagreements in `sources[].conflictNote`.
"""

from __future__ import annotations

import copy
import json
import math
import re
from datetime import datetime
from pathlib import Path
from typing import Any

from ..m3_models import CN_TIMEZONE, parse_iso_datetime

_ORIGIN_PRIORITY = {"manual": 3, "community_extracted": 2, "agent_synthesized": 1}
_VERIFY_PRIORITY = {"verified": 3, "needs_review": 2, "theorycrafted": 1}
_SAFE_ID_RE = re.compile(r"[^A-Za-z0-9_.-]+")


def _dedup_str(items: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for item in items:
        s = str(item).strip()
        if s and s not in seen:
            seen.add(s)
            out.append(s)
    return out


def _latest_source_dt(card: dict[str, Any]) -> datetime | None:
    best: datetime | None = None
    for src in card.get("sources") or []:
        pub = src.get("publishedAt")
        if not pub:
            continue
        try:
            dt = parse_iso_datetime(str(pub), default_tz=CN_TIMEZONE)
        except (TypeError, ValueError):
            continue
        if best is None or dt > best:
            best = dt
    if best is None:
        eff = (card.get("meta") or {}).get("patchEffectiveDate")
        if eff:
            try:
                best = parse_iso_datetime(str(eff), default_tz=CN_TIMEZONE)
            except (TypeError, ValueError):
                return None
    return best


def _recency_score(
    dt: datetime | None,
    newest_dt: datetime | None,
    patch_dt: datetime | None,
) -> float:
    if dt is None:
        return 0.5
    if newest_dt is not None and newest_dt > dt:
        days_behind = (newest_dt - dt).total_seconds() / 86400.0
        rel_score = math.exp(-days_behind / 30.0)
    else:
        rel_score = 1.0
    if patch_dt is not None and dt < patch_dt:
        rel_score *= 0.75
    return max(0.1, min(1.0, rel_score))


def _card_weight(
    card: dict[str, Any],
    newest_dt: datetime | None,
    patch_dt: datetime | None,
) -> float:
    conf = float((card.get("meta") or {}).get("confidence", 0.8))
    conf = max(0.0, min(1.0, conf))
    rec = _recency_score(_latest_source_dt(card), newest_dt, patch_dt)
    return 0.6 * conf + 0.4 * rec


def _detect_conflicts(
    primary: dict[str, Any],
    other: dict[str, Any],
) -> list[str]:
    """Detect meaningful strategic disagreements between two cards of the same archetype."""
    conflicts: list[str] = []

    # 1. Recommended strategies disagreement
    p_strats = list((primary.get("startupAndEconomy") or {}).get("recommendedStrategies") or [])
    o_strats = list((other.get("startupAndEconomy") or {}).get("recommendedStrategies") or [])
    if p_strats and o_strats and set(p_strats) != set(o_strats):
        conflicts.append(
            f"推荐策略分歧: {p_strats} vs {o_strats}"
        )

    # 2. preferRank disagreement for same charId in stackingEngine.coreUnits
    p_ranks = {
        u["charId"]: u.get("preferRank", "either")
        for u in (primary.get("stackingEngine") or {}).get("coreUnits") or []
        if isinstance(u, dict) and u.get("charId")
    }
    for u in (other.get("stackingEngine") or {}).get("coreUnits") or []:
        if not isinstance(u, dict) or not u.get("charId"):
            continue
        cid = u["charId"]
        o_rank = u.get("preferRank", "either")
        if cid in p_ranks and p_ranks[cid] != o_rank:
            conflicts.append(
                f"核心干员 {cid} 等阶偏好分歧: {p_ranks[cid]} vs {o_rank}"
            )

    # 3. Leveling rhythm disagreement
    p_rhythm = str((primary.get("startupAndEconomy") or {}).get("levelingRhythm") or "").strip()
    o_rhythm = str((other.get("startupAndEconomy") or {}).get("levelingRhythm") or "").strip()
    if p_rhythm and o_rhythm and p_rhythm.casefold() != o_rhythm.casefold():
        conflicts.append(
            f"升本节奏分歧: 「{p_rhythm}」 vs 「{o_rhythm}」"
        )

    # 4. 9-pop document requirement disagreement
    p_9pop = bool((primary.get("terminalCarries") or {}).get("requires9PopDoc", False))
    o_9pop = bool((other.get("terminalCarries") or {}).get("requires9PopDoc", False))
    if p_9pop != o_9pop:
        conflicts.append(
            f"9人口文档依赖分歧: {p_9pop} vs {o_9pop}"
        )

    return conflicts


def _append_conflict_note(source: dict[str, Any], note: str) -> None:
    if not note:
        return
    existing = str(source.get("conflictNote") or "").strip()
    if not existing:
        source["conflictNote"] = note
    elif note not in existing:
        source["conflictNote"] = f"{existing}; {note}"


def _merge_group(
    group: list[dict[str, Any]],
    patch_dt: datetime | None,
) -> dict[str, Any]:
    if len(group) == 1:
        single = copy.deepcopy(group[0])
        if patch_dt is not None:
            dt = _latest_source_dt(single)
            fw = _recency_score(dt, dt, patch_dt)
            meta = single.setdefault("meta", {})
            if "freshnessWeight" not in meta:
                meta["freshnessWeight"] = round(fw, 3)
        return single

    dts = [dt for c in group if (dt := _latest_source_dt(c)) is not None]
    newest_dt = max(dts) if dts else None

    ranked = sorted(
        group,
        key=lambda c: (
            _card_weight(c, newest_dt, patch_dt),
            _latest_source_dt(c) or datetime.min.replace(tzinfo=CN_TIMEZONE),
            float((c.get("meta") or {}).get("confidence", 0.0)),
        ),
        reverse=True,
    )
    primary = ranked[0]
    merged = copy.deepcopy(primary)

    # Governance & metadata merge
    merged["origin"] = max(
        (str(c.get("origin") or "community_extracted") for c in ranked),
        key=lambda o: _ORIGIN_PRIORITY.get(o, 0),
    )
    merged["verificationStatus"] = max(
        (str(c.get("verificationStatus") or "needs_review") for c in ranked),
        key=lambda v: _VERIFY_PRIORITY.get(v, 0),
    )

    weights = [_card_weight(c, newest_dt, patch_dt) for c in ranked]
    total_w = sum(weights) or 1.0
    weighted_conf = sum(
        float((c.get("meta") or {}).get("confidence", 0.8)) * w
        for c, w in zip(ranked, weights)
    ) / total_w
    weighted_fresh = sum(
        float((c.get("meta") or {}).get("freshnessWeight", 1.0)) * w
        for c, w in zip(ranked, weights)
    ) / total_w

    statuses = [str((c.get("meta") or {}).get("status") or "active") for c in ranked]
    if any(s == "active" for s in statuses):
        merged_status = "active"
    elif any(s == "needs_review" for s in statuses):
        merged_status = "needs_review"
    else:
        merged_status = "deprecated"

    merged["meta"]["applicableModes"] = _dedup_str(
        [m for c in ranked for m in ((c.get("meta") or {}).get("applicableModes") or [])]
    )
    merged["meta"]["status"] = merged_status
    merged["meta"]["confidence"] = round(max(0.0, min(1.0, weighted_conf)), 3)
    merged["meta"]["freshnessWeight"] = round(max(0.0, min(1.0, weighted_fresh)), 3)

    # banConstraints union
    merged["banConstraints"]["mustAliveBonds"] = _dedup_str(
        [b for c in ranked for b in ((c.get("banConstraints") or {}).get("mustAliveBonds") or [])]
    )
    merged["banConstraints"]["mustAliveUnits"] = _dedup_str(
        [u for c in ranked for u in ((c.get("banConstraints") or {}).get("mustAliveUnits") or [])]
    )
    must_alive_set = set(merged["banConstraints"]["mustAliveBonds"])
    merged["banConstraints"]["favorableBans"] = [
        b
        for b in _dedup_str(
            [b for c in ranked for b in ((c.get("banConstraints") or {}).get("favorableBans") or [])]
        )
        if b not in must_alive_set
    ]
    merged["banConstraints"]["pivotTargets"] = _dedup_str(
        [p for c in ranked for p in ((c.get("banConstraints") or {}).get("pivotTargets") or [])]
    )

    # startupAndEconomy merge (weighted primary wins scalar fields unless empty; union lists)
    merged["startupAndEconomy"]["recommendedStrategies"] = _dedup_str(
        [
            s
            for c in ranked
            for s in ((c.get("startupAndEconomy") or {}).get("recommendedStrategies") or [])
        ]
    )
    merged["startupAndEconomy"]["recommendedDiyUnits"] = _dedup_str(
        [
            u
            for c in ranked
            for u in ((c.get("startupAndEconomy") or {}).get("recommendedDiyUnits") or [])
        ]
    )
    for field_name in ("earlyTransition", "levelingRhythm"):
        if not str(merged["startupAndEconomy"].get(field_name) or "").strip():
            for c in ranked[1:]:
                val = str((c.get("startupAndEconomy") or {}).get(field_name) or "").strip()
                if val:
                    merged["startupAndEconomy"][field_name] = val
                    break

    # stackingEngine merge
    merged["stackingEngine"]["primaryBonds"] = _dedup_str(
        [b for c in ranked for b in ((c.get("stackingEngine") or {}).get("primaryBonds") or [])]
    )
    merged["stackingEngine"]["secondaryBonds"] = _dedup_str(
        [b for c in ranked for b in ((c.get("stackingEngine") or {}).get("secondaryBonds") or [])]
    )

    core_units_by_id: dict[str, dict[str, Any]] = {}
    core_units_order: list[str] = []
    for c in ranked:
        for cu in (c.get("stackingEngine") or {}).get("coreUnits") or []:
            if not isinstance(cu, dict) or not cu.get("charId"):
                continue
            cid = cu["charId"]
            if cid not in core_units_by_id:
                core_units_by_id[cid] = copy.deepcopy(cu)
                core_units_order.append(cid)
            else:
                note = str(cu.get("note") or "").strip()
                existing_note = str(core_units_by_id[cid].get("note") or "").strip()
                if note and note not in existing_note:
                    core_units_by_id[cid]["note"] = (
                        f"{existing_note}; {note}" if existing_note else note
                    )
    merged["stackingEngine"]["coreUnits"] = [core_units_by_id[cid] for cid in core_units_order]

    seen_topo: set[tuple[str, str, str]] = set()
    merged_topo: list[dict[str, Any]] = []
    for c in ranked:
        for pos in (c.get("stackingEngine") or {}).get("positionTopology") or []:
            key = (str(pos.get("fromCharId")), str(pos.get("toCharId")), str(pos.get("relation")))
            if key not in seen_topo:
                seen_topo.add(key)
                merged_topo.append(copy.deepcopy(pos))
    merged["stackingEngine"]["positionTopology"] = merged_topo

    # transferAndRetrieval merge
    seen_tr: set[tuple[str, str, str]] = set()
    merged_transfers: list[dict[str, Any]] = []
    for c in ranked:
        for tr in (c.get("transferAndRetrieval") or {}).get("transfers") or []:
            key = (str(tr.get("carrierCharId")), str(tr.get("equipId")), str(tr.get("targetBondId")))
            if key not in seen_tr:
                seen_tr.add(key)
                merged_transfers.append(copy.deepcopy(tr))
    merged["transferAndRetrieval"]["transfers"] = merged_transfers

    seen_rc: set[tuple[str, str, int, tuple[str, ...]]] = set()
    merged_chains: list[dict[str, Any]] = []
    for c in ranked:
        for rc in (c.get("transferAndRetrieval") or {}).get("retrievalChains") or []:
            key = (
                str(rc.get("anchorCharId")),
                str(rc.get("tool")),
                int(rc.get("targetLevelL", 0)),
                tuple(rc.get("targetCharIds") or []),
            )
            if key not in seen_rc:
                seen_rc.add(key)
                merged_chains.append(copy.deepcopy(rc))
    merged["transferAndRetrieval"]["retrievalChains"] = merged_chains
    merged["transferAndRetrieval"]["keyFusions"] = _dedup_str(
        [f for c in ranked for f in ((c.get("transferAndRetrieval") or {}).get("keyFusions") or [])]
    )

    # terminalCarries merge
    merged["terminalCarries"]["mainCarries"] = _dedup_str(
        [u for c in ranked for u in ((c.get("terminalCarries") or {}).get("mainCarries") or [])]
    )
    merged["terminalCarries"]["subCarries"] = _dedup_str(
        [u for c in ranked for u in ((c.get("terminalCarries") or {}).get("subCarries") or [])]
    )
    merged_subs: dict[str, list[str]] = {}
    for c in ranked:
        for k, vals in ((c.get("terminalCarries") or {}).get("substitutes") or {}).items():
            merged_subs[k] = _dedup_str(merged_subs.get(k, []) + list(vals or []))
    merged["terminalCarries"]["substitutes"] = merged_subs

    # pitfallsAndCounters union
    merged["pitfallsAndCounters"]["pitfalls"] = _dedup_str(
        [p for c in ranked for p in ((c.get("pitfallsAndCounters") or {}).get("pitfalls") or [])]
    )
    seen_bc: set[tuple[str, str]] = set()
    merged_bc: list[dict[str, Any]] = []
    for c in ranked:
        for bc in (c.get("pitfallsAndCounters") or {}).get("bossCounters") or []:
            key = (str(bc.get("bossId") or ""), str(bc.get("tip") or "").strip())
            if key[1] and key not in seen_bc:
                seen_bc.add(key)
                merged_bc.append(copy.deepcopy(bc))
    merged["pitfallsAndCounters"]["bossCounters"] = merged_bc

    # Optional fields merge
    for opt_list_key in ("pregameRequirements", "relatedArchetypeIds", "reusedTransitionModuleIds"):
        combined = _dedup_str([v for c in ranked for v in (c.get(opt_list_key) or [])])
        if combined:
            merged[opt_list_key] = combined

    seen_branches: set[str] = set()
    merged_branches: list[dict[str, Any]] = []
    for c in ranked:
        for br in c.get("banBranches") or []:
            bname = str(br.get("branchName") or "").strip()
            if bname and bname not in seen_branches:
                seen_branches.add(bname)
                merged_branches.append(copy.deepcopy(br))
    if merged_branches:
        merged["banBranches"] = merged_branches

    # Sources merge + explicit conflictNote annotation
    merged_sources: list[dict[str, Any]] = []
    source_index: dict[tuple[str, str, str, str], dict[str, Any]] = {}

    # Track conflicts between primary and each secondary card
    all_conflicts_for_primary: list[str] = []
    card_conflicts: list[tuple[dict[str, Any], list[str]]] = []
    for idx, card in enumerate(ranked):
        if idx == 0:
            card_conflicts.append((card, []))
        else:
            diffs = _detect_conflicts(primary, card)
            card_conflicts.append((card, diffs))
            all_conflicts_for_primary.extend(diffs)

    # Deduplicate summary conflict list for primary sources
    all_conflicts_for_primary = _dedup_str(all_conflicts_for_primary)

    for idx, (card, diffs) in enumerate(card_conflicts):
        note = "; ".join(all_conflicts_for_primary if idx == 0 else diffs)
        for src in card.get("sources") or []:
            if not isinstance(src, dict):
                continue
            src_copy = copy.deepcopy(src)
            if note:
                _append_conflict_note(src_copy, note)
            key = (
                str(src_copy.get("platform") or ""),
                str(src_copy.get("url") or ""),
                str(src_copy.get("author") or ""),
                str(src_copy.get("title") or ""),
            )
            if key in source_index:
                if src_copy.get("conflictNote"):
                    _append_conflict_note(source_index[key], str(src_copy["conflictNote"]))
            else:
                source_index[key] = src_copy
                merged_sources.append(src_copy)

    merged["sources"] = merged_sources
    return merged


def merge_archetype_cards(
    cards: list[dict[str, Any]],
    *,
    patch_effective_date: str | None = None,
) -> list[dict[str, Any]]:
    """Group validated ArchetypeCards by `archetypeId` and fuse multi-source evidence."""
    patch_dt: datetime | None = None
    if patch_effective_date:
        patch_dt = parse_iso_datetime(patch_effective_date, default_tz=CN_TIMEZONE)

    groups: dict[str, list[dict[str, Any]]] = {}
    for card in cards:
        if not isinstance(card, dict):
            continue
        aid = str(card.get("archetypeId") or "").strip()
        if not aid:
            continue
        groups.setdefault(aid, []).append(card)

    merged_cards: list[dict[str, Any]] = []
    for aid in sorted(groups.keys()):
        merged_cards.append(_merge_group(groups[aid], patch_dt))
    return merged_cards


def write_archetype_cards(cards: list[dict[str, Any]], out_dir: Path) -> list[Path]:
    """Write ArchetypeCards as deterministic UTF-8 formatted `<archetypeId>.json` files."""
    target_dir = Path(out_dir)
    target_dir.mkdir(parents=True, exist_ok=True)
    written: list[Path] = []
    for card in cards:
        aid = str(card.get("archetypeId") or "").strip()
        if not aid:
            raise ValueError("Cannot write ArchetypeCard without non-empty `archetypeId`")
        safe_name = _SAFE_ID_RE.sub("_", aid).strip("_")
        if not safe_name:
            raise ValueError(f"Invalid archetypeId for filename: {aid!r}")
        out_path = target_dir / f"{safe_name}.json"
        out_path.write_text(
            json.dumps(card, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        written.append(out_path)
    return written
