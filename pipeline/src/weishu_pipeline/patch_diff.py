"""Snapshot Patch Diff, stale archetype marking, and watermark advancement."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .m3_models import (
    DEFAULT_WATERMARK_PATH,
    WatermarkConfig,
    load_watermark_config,
    parse_iso_datetime,
    save_watermark_config,
)

GRANTED_GARRISON_BB_KEYS = (
    "give_garrison_id",
    "garrison_trigger_buff_garrison_key",
)


def _load_snapshot(snapshot_dir: Path) -> tuple[dict[str, Any], dict[str, Any]]:
    raw_path = snapshot_dir / "stronghold_raw.json"
    if not raw_path.exists():
        raise FileNotFoundError(f"Missing stronghold_raw.json in {snapshot_dir}")
    raw = json.loads(raw_path.read_text(encoding="utf-8"))
    meta_path = snapshot_dir / "meta.json"
    meta = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}
    return raw, meta


def _extract_tables(raw: dict[str, Any]) -> dict[str, dict[str, Any]]:
    subtable = raw.get("subtable") if isinstance(raw.get("subtable"), dict) else raw
    auto_chess = raw.get("autoChessData") if isinstance(raw.get("autoChessData"), dict) else raw
    return {
        "bondInfoDict": dict(subtable.get("bondInfoDict") or {}),
        "charChessDataDict": dict(subtable.get("charChessDataDict") or {}),
        "charShopChessDatas": dict(subtable.get("charShopChessDatas") or {}),
        "garrisonDataDict": dict(subtable.get("garrisonDataDict") or {}),
        "trapChessDataDict": dict(subtable.get("trapChessDataDict") or {}),
        "trapShopChessDatas": dict(subtable.get("trapShopChessDatas") or {}),
        "bandDataDict": dict(
            auto_chess.get("bandDataDict")
            or subtable.get("bandDataDict")
            or raw.get("bandDataDict")
            or {}
        ),
    }


def _build_chess_to_char_map(tables: dict[str, dict[str, Any]]) -> dict[str, str]:
    mapping: dict[str, str] = {}
    for shop in tables["charShopChessDatas"].values():
        if not isinstance(shop, dict):
            continue
        char_id = shop.get("charId")
        if not char_id:
            continue
        for key_field in ("chessId", "goldenChessId"):
            chess_id = shop.get(key_field)
            if chess_id:
                mapping[str(chess_id)] = str(char_id)

    for chess_id, entry in tables["charChessDataDict"].items():
        if chess_id not in mapping and isinstance(entry, dict) and entry.get("charId"):
            mapping[str(chess_id)] = str(entry["charId"])
    return mapping


def _build_garrison_to_chars_map(
    tables: dict[str, dict[str, Any]],
    chess_to_char: dict[str, str],
) -> dict[str, set[str]]:
    garrison_to_chars: dict[str, set[str]] = {}
    for chess_id, entry in tables["charChessDataDict"].items():
        if not isinstance(entry, dict):
            continue
        owner_id = chess_to_char.get(chess_id) or str(entry.get("charId") or chess_id)
        for gid in entry.get("garrisonIds") or []:
            garrison_to_chars.setdefault(str(gid), set()).add(owner_id)

    # Propagate ownership to granted/triggered child garrisons (e.g. Warfarin -> garrison_143_a)
    garrisons = tables["garrisonDataDict"]
    changed = True
    while changed:
        changed = False
        for parent_gid, g_entry in garrisons.items():
            owners = garrison_to_chars.get(parent_gid)
            if not owners or not isinstance(g_entry, dict):
                continue
            for kv in g_entry.get("blackboard") or []:
                if not isinstance(kv, dict):
                    continue
                if kv.get("key") in GRANTED_GARRISON_BB_KEYS:
                    child_gid = kv.get("valueStr")
                    if child_gid and child_gid != parent_gid:
                        target_set = garrison_to_chars.setdefault(str(child_gid), set())
                        before = len(target_set)
                        target_set.update(owners)
                        if len(target_set) > before:
                            changed = True
    return garrison_to_chars


def _build_trap_chess_to_id_map(tables: dict[str, dict[str, Any]]) -> dict[str, str]:
    mapping: dict[str, str] = {}
    for shop in tables["trapShopChessDatas"].values():
        if not isinstance(shop, dict):
            continue
        trap_id = shop.get("trapId")
        if not trap_id:
            continue
        for key_field in ("itemId", "goldenItemId"):
            item_id = shop.get(key_field)
            if item_id:
                mapping[str(item_id)] = str(trap_id)

    for chess_id, entry in tables["trapChessDataDict"].items():
        if isinstance(entry, dict) and entry.get("charId"):
            mapping[str(chess_id)] = str(entry["charId"])
    return mapping


def _diff_dict_section(
    old_map: dict[str, Any],
    new_map: dict[str, Any],
) -> dict[str, Any]:
    old_keys = set(old_map.keys())
    new_keys = set(new_map.keys())
    added = sorted(new_keys - old_keys)
    removed = sorted(old_keys - new_keys)
    changed: list[str] = []
    field_diffs: dict[str, list[str]] = {}

    for key in sorted(old_keys & new_keys):
        old_val = old_map[key]
        new_val = new_map[key]
        if old_val != new_val:
            changed.append(key)
            if isinstance(old_val, dict) and isinstance(new_val, dict):
                diff_fields = sorted(
                    fk
                    for fk in (set(old_val.keys()) | set(new_val.keys()))
                    if old_val.get(fk) != new_val.get(fk)
                )
                field_diffs[key] = diff_fields
            else:
                field_diffs[key] = ["<value>"]

    return {
        "added": added,
        "removed": removed,
        "changed": changed,
        "field_diffs": field_diffs,
    }


def diff_snapshots(from_dir: Path, to_dir: Path) -> dict[str, Any]:
    """Compare two archived Stronghold Protocol snapshots across core raw dicts.

    Compares `bondInfoDict`, `charChessDataDict`, `garrisonDataDict`,
    `trapChessDataDict`, and `bandDataDict`, mapping garrison and chess changes
    back to owning `charId`s (and trap chess changes to `trapId`s).
    """
    from_path = Path(from_dir)
    to_path = Path(to_dir)
    from_raw, from_meta = _load_snapshot(from_path)
    to_raw, to_meta = _load_snapshot(to_path)

    from_tables = _extract_tables(from_raw)
    to_tables = _extract_tables(to_raw)

    from_chess_to_char = _build_chess_to_char_map(from_tables)
    to_chess_to_char = _build_chess_to_char_map(to_tables)
    combined_chess_to_char = {**from_chess_to_char, **to_chess_to_char}

    from_gar_to_chars = _build_garrison_to_chars_map(from_tables, from_chess_to_char)
    to_gar_to_chars = _build_garrison_to_chars_map(to_tables, to_chess_to_char)
    combined_gar_to_chars: dict[str, set[str]] = {}
    for src_map in (from_gar_to_chars, to_gar_to_chars):
        for gid, owners in src_map.items():
            combined_gar_to_chars.setdefault(gid, set()).update(owners)

    from_trap_to_id = _build_trap_chess_to_id_map(from_tables)
    to_trap_to_id = _build_trap_chess_to_id_map(to_tables)
    combined_trap_to_id = {**from_trap_to_id, **to_trap_to_id}

    section_names = (
        "bondInfoDict",
        "charChessDataDict",
        "garrisonDataDict",
        "trapChessDataDict",
        "bandDataDict",
    )
    sections: dict[str, dict[str, Any]] = {}
    for name in section_names:
        sections[name] = _diff_dict_section(from_tables[name], to_tables[name])

    # Map touched garrisons back to owning charIds
    gar_sec = sections["garrisonDataDict"]
    touched_garrisons = gar_sec["added"] + gar_sec["removed"] + gar_sec["changed"]
    garrison_to_char_ids: dict[str, list[str]] = {}
    affected_units: set[str] = set()
    for gid in touched_garrisons:
        owners = sorted(combined_gar_to_chars.get(gid) or [])
        garrison_to_char_ids[gid] = owners
        affected_units.update(owners)
    gar_sec["garrison_to_char_ids"] = garrison_to_char_ids

    # Map touched charChess entries to owning charIds
    chess_sec = sections["charChessDataDict"]
    for chess_id in chess_sec["added"] + chess_sec["removed"] + chess_sec["changed"]:
        affected_units.add(combined_chess_to_char.get(chess_id, chess_id))

    # Bonds
    bond_sec = sections["bondInfoDict"]
    affected_bonds = sorted(set(bond_sec["added"] + bond_sec["removed"] + bond_sec["changed"]))

    # Equips (trapIds)
    trap_sec = sections["trapChessDataDict"]
    affected_equips = sorted(
        {
            combined_trap_to_id.get(tid, tid)
            for tid in (trap_sec["added"] + trap_sec["removed"] + trap_sec["changed"])
        }
    )

    # Strategies (bandIds)
    band_sec = sections["bandDataDict"]
    affected_strategies = sorted(set(band_sec["added"] + band_sec["removed"] + band_sec["changed"]))

    changed_entities = {
        "bonds": affected_bonds,
        "units": sorted(affected_units),
        "equips": affected_equips,
        "strategies": affected_strategies,
    }

    has_changes = any(
        bool(sec["added"] or sec["removed"] or sec["changed"])
        for sec in sections.values()
    )

    summary: list[str] = []
    if affected_bonds:
        summary.append(f"bonds changed ({len(affected_bonds)}): {', '.join(affected_bonds)}")
    if affected_units:
        summary.append(
            f"units changed ({len(affected_units)}): {', '.join(sorted(affected_units))}"
        )
    if affected_equips:
        summary.append(f"equips changed ({len(affected_equips)}): {', '.join(affected_equips)}")
    if affected_strategies:
        summary.append(
            f"strategies changed ({len(affected_strategies)}): {', '.join(affected_strategies)}"
        )

    from_version = str(from_meta.get("versionId") or from_raw.get("versionId") or from_path.name)
    to_version = str(to_meta.get("versionId") or to_raw.get("versionId") or to_path.name)

    return {
        "from_snapshot": str(from_path),
        "to_snapshot": str(to_path),
        "from_version": from_version,
        "to_version": to_version,
        "sections": sections,
        "changed_entities": changed_entities,
        "has_changes": has_changes,
        "summary": summary,
    }


def _extract_archetype_references(card: dict[str, Any]) -> dict[str, set[str]]:
    """Collect all bondIds, charIds, equipIds, and strategy bandIds referenced by an ArchetypeCard."""
    bonds: set[str] = set()
    units: set[str] = set()
    equips: set[str] = set()
    strategies: set[str] = set()

    ban_constraints = card.get("banConstraints") or {}
    bonds.update(str(x) for x in (ban_constraints.get("mustAliveBonds") or []) if x)
    bonds.update(str(x) for x in (ban_constraints.get("favorableBans") or []) if x)
    units.update(str(x) for x in (ban_constraints.get("mustAliveUnits") or []) if x)

    startup = card.get("startupAndEconomy") or {}
    strategies.update(str(x) for x in (startup.get("recommendedStrategies") or []) if x)
    units.update(str(x) for x in (startup.get("recommendedDiyUnits") or []) if x)

    stacking = card.get("stackingEngine") or {}
    bonds.update(str(x) for x in (stacking.get("primaryBonds") or []) if x)
    bonds.update(str(x) for x in (stacking.get("secondaryBonds") or []) if x)
    for cu in stacking.get("coreUnits") or []:
        if isinstance(cu, dict) and cu.get("charId"):
            units.add(str(cu["charId"]))
    for edge in stacking.get("positionTopology") or []:
        if isinstance(edge, dict):
            if edge.get("fromCharId"):
                units.add(str(edge["fromCharId"]))
            if edge.get("toCharId"):
                units.add(str(edge["toCharId"]))

    transfer = card.get("transferAndRetrieval") or {}
    for tr in transfer.get("transfers") or []:
        if isinstance(tr, dict):
            if tr.get("carrierCharId"):
                units.add(str(tr["carrierCharId"]))
            if tr.get("equipId"):
                equips.add(str(tr["equipId"]))
            if tr.get("targetBondId"):
                bonds.add(str(tr["targetBondId"]))
    for chain in transfer.get("retrievalChains") or []:
        if isinstance(chain, dict):
            if chain.get("anchorCharId"):
                units.add(str(chain["anchorCharId"]))
            units.update(str(x) for x in (chain.get("targetCharIds") or []) if x)
    equips.update(str(x) for x in (transfer.get("keyFusions") or []) if x)

    carries = card.get("terminalCarries") or {}
    units.update(str(x) for x in (carries.get("mainCarries") or []) if x)
    units.update(str(x) for x in (carries.get("subCarries") or []) if x)
    subs = carries.get("substitutes") or {}
    if isinstance(subs, dict):
        for primary, alts in subs.items():
            if primary:
                units.add(str(primary))
            if isinstance(alts, list):
                units.update(str(x) for x in alts if x)

    for branch in card.get("banBranches") or []:
        if not isinstance(branch, dict):
            continue
        bonds.update(str(x) for x in (branch.get("extraBans") or []) if x)
        units.update(str(x) for x in (branch.get("stackers") or []) if x)
        units.update(str(x) for x in (branch.get("searchAnchors") or []) if x)

    return {
        "bonds": bonds,
        "units": units,
        "equips": equips,
        "strategies": strategies,
    }


def mark_stale_archetypes(
    changed_entities: dict[str, list[str]],
    archetypes_dir: Path,
    dry_run: bool = False,
) -> list[Path]:
    """Mark ArchetypeCard JSON files referencing any changed entity as needs_review.

    Sets both `meta.status = "needs_review"` and `verificationStatus = "needs_review"`.
    Returns the sorted list of affected file paths.
    """
    changed_sets = {
        "bonds": {str(x) for x in (changed_entities.get("bonds") or []) if x},
        "units": {str(x) for x in (changed_entities.get("units") or []) if x},
        "equips": {str(x) for x in (changed_entities.get("equips") or []) if x},
        "strategies": {str(x) for x in (changed_entities.get("strategies") or []) if x},
    }
    if not any(changed_sets.values()):
        return []

    root = Path(archetypes_dir)
    if not root.exists():
        return []

    stale_paths: list[Path] = []
    for json_path in sorted(root.rglob("*.json")):
        try:
            data = json.loads(json_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        if not isinstance(data, dict) or "archetypeId" not in data:
            continue

        refs = _extract_archetype_references(data)
        is_stale = any(bool(refs[key] & changed_sets[key]) for key in changed_sets)
        if not is_stale:
            continue

        stale_paths.append(json_path)
        if not dry_run:
            meta = data.get("meta")
            if not isinstance(meta, dict):
                meta = {}
                data["meta"] = meta
            meta["status"] = "needs_review"
            data["verificationStatus"] = "needs_review"
            json_path.write_text(
                json.dumps(data, ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8",
            )

    return stale_paths


def apply_diff_to_watermark(
    diff_result: dict[str, Any],
    watermark_path: Path = DEFAULT_WATERMARK_PATH,
    new_patch_version: str | None = None,
    new_effective_date: str | None = None,
) -> WatermarkConfig:
    """Update a patch_watermark.yaml file from a diff_snapshots() result and save it."""
    cfg = load_watermark_config(watermark_path)
    diff_entities = diff_result.get("changed_entities") or {}

    updated_entities: dict[str, list[str]] = {
        "bonds": sorted({str(x) for x in (diff_entities.get("bonds") or []) if x}),
        "units": sorted({str(x) for x in (diff_entities.get("units") or []) if x}),
        "equips": sorted({str(x) for x in (diff_entities.get("equips") or []) if x}),
    }
    if diff_entities.get("strategies"):
        updated_entities["strategies"] = sorted(
            {str(x) for x in diff_entities["strategies"] if x}
        )
    cfg.changed_entities = updated_entities

    if new_patch_version is not None:
        cfg.patch_version = str(new_patch_version)
    if new_effective_date is not None:
        parse_iso_datetime(new_effective_date)
        cfg.patch_effective_date = str(new_effective_date)

    for line in diff_result.get("summary") or []:
        text = str(line)
        if text and text not in cfg.major_changelog_summary:
            cfg.major_changelog_summary.append(text)

    save_watermark_config(cfg, watermark_path)
    return cfg
