"""Static StrongholdBundle & manifest builder from archived snapshots + overrides."""

from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import yaml

from .paths import ARCHETYPES_DIR, DIST_DIR, HEURISTICS_PATH, OVERRIDES_DIR, SNAPSHOTS_DIR

TAG_RE = re.compile(r"<(?:[@$/][^>]*)>")
PLACEHOLDER_RE = re.compile(r"\{(\d+)(?::([^}]+))?\}")

ARTS_SUBPROFESSIONS = {
    "artsfghter",
    "artsprotector",
    "ritualist",
    "slower",
    "incantationmedic",
    "bard",
    "hexer",
    "summoner",
    "underminer",
    "blessing",
    "alchemist",
    "corecaster",
    "splashcaster",
    "chain",
    "mystic",
    "phalanx",
    "blastcaster",
    "mechcaster",
    "primcaster",
    "funnel",
}


def strip_rich_tags(text: str | None) -> str:
    """Strip Arknights rich-text markup tags while keeping readable text."""
    if not text:
        return ""
    cleaned = text.replace("\\n", "\n")
    cleaned = TAG_RE.sub("", cleaned)
    return cleaned.strip()


def format_placeholder_value(val: float, fmt: str | None) -> str:
    """Format a blackboard float according to Arknights C# format specifiers."""
    if fmt and "%" in fmt:
        pct = val * 100.0
        if abs(pct - round(pct)) < 1e-6:
            return f"{int(round(pct))}%"
        return f"{pct:.2f}".rstrip("0").rstrip(".") + "%"
    if abs(val - round(val)) < 1e-6:
        return str(int(round(val)))
    return f"{val:.3f}".rstrip("0").rstrip(".")


def render_bond_desc(
    effect_desc: str | None,
    fallback_desc: str | None,
    desc_param_info: dict[str, Any] | None,
    blackboard: dict[str, float],
) -> str:
    """Render bond description replacing {0:0%} placeholders from blackboard."""
    raw = effect_desc or fallback_desc or ""
    params = (desc_param_info or {}).get("descParamInfos") or []

    def _replace(match: re.Match[str]) -> str:
        idx = int(match.group(1))
        fmt = match.group(2)
        if 0 <= idx < len(params):
            p = params[idx]
            base_key = p.get("descParamBase")
            per_key = p.get("descParamPerStack")
            base_val = blackboard.get(base_key, 0.0) if base_key else 0.0
            per_val = blackboard.get(per_key, 0.0) if per_key else 0.0
            base_str = format_placeholder_value(base_val, fmt)
            if per_val and abs(per_val) > 1e-9:
                per_str = format_placeholder_value(per_val, fmt)
                return f"{base_str}(+{per_str}/层)"
            return base_str
        return match.group(0)

    rendered = PLACEHOLDER_RE.sub(_replace, raw)
    return strip_rich_tags(rendered)


def parse_bb(raw_list: list[dict[str, Any]] | None) -> dict[str, Any]:
    """Convert Arknights blackboard KV list to a flat dictionary."""
    result: dict[str, Any] = {}
    for entry in raw_list or []:
        key = entry.get("key")
        if not key:
            continue
        if entry.get("valueStr") is not None:
            result[key] = entry["valueStr"]
        else:
            result[key] = entry.get("value", 0.0)
    return result


def parse_numeric_bb_from_buffs(buff_list: list[dict[str, Any]] | None) -> dict[str, float]:
    """Extract all numeric blackboard parameters from effectBuffInfoDataDict entries."""
    result: dict[str, float] = {}
    for buff in buff_list or []:
        for kv in buff.get("blackboard") or []:
            key = kv.get("key")
            if not key or kv.get("valueStr") is not None:
                continue
            val = kv.get("value")
            if isinstance(val, (int, float)):
                result[key] = float(val)
    return result


def find_latest_snapshot(snapshots_dir: Path = SNAPSHOTS_DIR) -> Path:
    """Locate the latest archived snapshot directory by meta.json (sortId, startTime)."""
    candidates: list[tuple[tuple[int, int, str], Path]] = []
    if not snapshots_dir.exists():
        raise FileNotFoundError(f"Snapshots directory not found: {snapshots_dir}")
    for child in snapshots_dir.iterdir():
        meta_path = child / "meta.json"
        if child.is_dir() and meta_path.exists():
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            key = (
                int(meta.get("sortId") or 0),
                int(meta.get("startTime") or 0),
                child.name,
            )
            candidates.append((key, child))
    if not candidates:
        raise FileNotFoundError(f"No valid snapshots found under {snapshots_dir}")
    candidates.sort(key=lambda x: x[0], reverse=True)
    return candidates[0][1]


def classify_bond_category(
    bond_id: str,
    bond_raw: dict[str, Any],
    ban_rules: dict[str, Any],
) -> str:
    """Classify bond into 'core' | 'sub_combat' | 'sub_bench' | 'special'."""
    groups = ban_rules.get("bond_groups") or {}
    for cat in ("core", "sub_combat", "sub_bench", "special"):
        if bond_id in (groups.get(cat) or []):
            return cat
    if bond_raw.get("noStack"):
        return "special"
    identifier = int(bond_raw.get("identifier") or 0)
    if 1 <= identifier <= 10:
        return "core"
    if bond_raw.get("activeType") == "ALL":
        return "sub_bench"
    return "sub_combat"


def build_bonds(
    subtable: dict[str, Any],
    ban_rules: dict[str, Any],
) -> tuple[list[dict[str, Any]], dict[str, str]]:
    """Build normalized BondDef list and a bondId -> category lookup map."""
    bond_info_dict = subtable.get("bondInfoDict") or {}
    effect_info_dict = subtable.get("effectInfoDataDict") or {}
    effect_buff_dict = subtable.get("effectBuffInfoDataDict") or {}
    effect_desc_param_dict = subtable.get("effectDescParamDataDict") or {}
    trap_chess_dict = subtable.get("trapChessDataDict") or {}
    trap_shop_dict = subtable.get("trapShopChessDatas") or {}

    immune_set = set(ban_rules.get("immune_to_ban") or [])

    # Map giveBondId -> lowest-tier non-golden equip chessId
    transfer_equips: dict[str, tuple[int, str]] = {}
    for trap_id, td in trap_chess_dict.items():
        if td.get("isGolden"):
            continue
        gb = td.get("giveBondId")
        if not gb:
            continue
        shop_item = trap_shop_dict.get(trap_id) or {}
        tier = int(shop_item.get("itemLevel") or 99)
        prev = transfer_equips.get(gb)
        if prev is None or (tier, trap_id) < prev:
            transfer_equips[gb] = (tier, trap_id)

    bonds: list[dict[str, Any]] = []
    category_map: dict[str, str] = {}

    ordered = sorted(
        bond_info_dict.items(),
        key=lambda item: (int(item[1].get("identifier") or 999), item[0]),
    )
    for bond_id, raw in ordered:
        category = classify_bond_category(bond_id, raw, ban_rules)
        category_map[bond_id] = category

        effect_id = raw.get("effectId") or ""
        edp = effect_desc_param_dict.get(effect_id) or {}
        if edp.get("phaseType") == "PEOPLE_COUNT" and edp.get("bondPhaseCountList"):
            active_counts = [int(x) for x in edp["bondPhaseCountList"]]
        else:
            active_counts = [int(raw.get("activeCount") or 1)]

        raw_active_type = str(raw.get("activeType") or "BATTLE")
        active_type = "ALL" if raw_active_type == "ALL" else "BATTLE"

        bb = parse_numeric_bb_from_buffs(effect_buff_dict.get(effect_id))
        effect_desc = (effect_info_dict.get(effect_id) or {}).get("effectDesc")
        raw_template = strip_rich_tags(effect_desc or raw.get("desc") or "")
        desc_rendered = render_bond_desc(effect_desc, raw.get("desc"), edp, bb)

        # Extract exact placeholder formats from template (e.g. {0:0%}, {1:0.0%}, {2:0})
        fmt_by_idx: dict[int, str] = {}
        for m in PLACEHOLDER_RE.finditer(raw_template):
            p_idx = int(m.group(1))
            if m.group(2) and p_idx not in fmt_by_idx:
                fmt_by_idx[p_idx] = m.group(2)

        raw_param_infos = edp.get("descParamInfos") or []
        effect_params: list[dict[str, Any]] = []
        for p_idx, p_info in enumerate(raw_param_infos):
            base_key = p_info.get("descParamBase")
            per_key = p_info.get("descParamPerStack")
            base_val = float(bb.get(base_key, 0.0)) if base_key else 0.0
            per_val = float(bb.get(per_key, 0.0)) if per_key else 0.0
            p_entry: dict[str, Any] = {
                "index": p_idx,
                "base": base_val,
                "perStack": per_val,
            }
            if p_idx in fmt_by_idx:
                p_entry["format"] = fmt_by_idx[p_idx]
            if base_key:
                p_entry["baseKey"] = str(base_key)
            if per_key:
                p_entry["perStackKey"] = str(per_key)
            max_raw = p_info.get("descParamMax")
            if isinstance(max_raw, (int, float)) and float(max_raw) > 0:
                p_entry["maxValue"] = float(max_raw)
            effect_params.append(p_entry)

        bond_obj: dict[str, Any] = {
            "bondId": bond_id,
            "name": str(raw.get("name") or bond_id),
            "category": category,
            "identifier": int(raw.get("identifier") or 0),
            "activeCounts": active_counts,
            "activeType": active_type,
            "noStack": bool(raw.get("noStack", False)),
            "noSelect": bool(raw.get("noSelect", False)),
            "immuneToBan": bond_id in immune_set,
            "weight": int(raw.get("weight") or 0),
            "buffBlackboard": bb,
            "descRendered": desc_rendered,
            "effectTemplate": raw_template,
            "effectParams": effect_params,
        }
        if bond_id in transfer_equips:
            bond_obj["transferEquipId"] = transfer_equips[bond_id][1]
        bonds.append(bond_obj)

    return bonds, category_map


def _infer_direction_masks(
    kind: str,
    bb: dict[str, Any],
    desc_clean: str,
) -> list[str]:
    """Map Arknights range_id / bond_range_id / dir / text cues to DirectionSlot[]."""
    bond_range_id = bb.get("bond_range_id")
    range_id = bb.get("range_id")
    direction = bb.get("dir")

    if kind == "bond_allinrange":
        if bond_range_id == "b-4" or "身后一格" in desc_clean:
            return ["back_1"]
        if bond_range_id == "1-1":
            return ["self", "front_1"]
        if bond_range_id == "1-5" or "身前一格" in desc_clean:
            return ["front_1"]
        if bond_range_id == "x-4" or "周围八格" in desc_clean:
            return ["around_8"]
        return ["self"]

    if kind in ("cap_mult", "cap_add"):
        if bb.get("use_global_range"):
            if bb.get("filter_bond_by_self") or "相同盟约" in desc_clean:
                return ["global_same_bond"]
            return ["ally_all"]
        if range_id == "1-1":
            return ["self", "front_1"]
        if range_id == "1-5":
            return ["front_1"]
        if range_id == "x-4" or "周围八格" in desc_clean:
            return ["around_8"]
        if "自身及身前一格" in desc_clean:
            return ["self", "front_1"]
        if "身前一格" in desc_clean:
            return ["front_1"]
        return ["self"]

    if kind in ("grant_garrison", "extra_stack_pierce"):
        if bb.get("check_bond_id") or "所有【" in desc_clean:
            return ["ally_all"]
        if "自身及身前一格" in desc_clean:
            return ["self", "front_1"]
        if "身前一格" in desc_clean:
            return ["front_1"]
        if "身后一格" in desc_clean:
            return ["back_1"]
        if "周围八格" in desc_clean:
            return ["around_8"]
        return ["front_1"]

    # bond_self / bond_by_id / other
    if direction == "front":
        return ["self", "front_1"]
    if direction == "behind":
        return ["self", "back_1"]
    if kind == "bond_self":
        return ["self"]
    if range_id == "1-1":
        return ["self", "front_1"]
    if range_id == "1-5":
        return ["front_1"]
    if bb.get("use_global_range"):
        return ["ally_all"]
    return ["self"]


def _split_csv(val: Any) -> list[str]:
    if not val:
        return []
    return [part.strip() for part in str(val).split(",") if part.strip()]


def parse_garrison(
    garrison_id: str,
    is_elite: bool,
    garrison_dict: dict[str, Any],
) -> dict[str, Any]:
    """Parse a single Arknights garrison entry into GarrisonDef."""
    raw = garrison_dict.get(garrison_id) or {}
    bb = parse_bb(raw.get("blackboard"))
    desc_clean = strip_rich_tags(raw.get("garrisonDesc") or raw.get("description") or "")
    eff_type = str(raw.get("effectType") or "")
    bond_type = str(bb.get("bond_type") or "")

    kind = "other"
    target_bond_ids: list[str] = []
    filter_bond_ids: list[str] = []
    base_delta: float | None = None
    base_cap: float | None = None
    max_factor: float | None = None
    max_add: float | None = None
    extra_cnt: float | None = None
    granted_id: str | None = None
    group_key = re.sub(r"_[ab]$", "", str(bb.get("garrison_key") or garrison_id))

    if "extra_cnt" in bb:
        kind = "extra_stack_pierce"
        extra_cnt = float(bb["extra_cnt"])
    elif "give_garrison_id" in bb:
        granted_id = str(bb["give_garrison_id"])
        granted_raw = garrison_dict.get(granted_id) or {}
        g_bb = parse_bb(granted_raw.get("blackboard"))
        group_key = re.sub(r"_[ab]$", "", str(g_bb.get("garrison_key") or granted_id))
        if "extra_cnt" in g_bb:
            kind = "extra_stack_pierce"
            extra_cnt = float(g_bb["extra_cnt"])
        else:
            kind = "grant_garrison"
            if "bond_add_count" in g_bb:
                base_delta = float(g_bb["bond_add_count"])
            if "max_add_count_per_battle" in g_bb:
                base_cap = float(g_bb["max_add_count_per_battle"])
            if g_bb.get("bond_id"):
                target_bond_ids = _split_csv(g_bb["bond_id"])
            if bb.get("check_bond_id"):
                filter_bond_ids = _split_csv(bb["check_bond_id"])
    elif "max_factor" in bb:
        kind = "cap_mult"
        max_factor = float(bb["max_factor"])
        if bb.get("filter_bond_ids"):
            filter_bond_ids = _split_csv(bb["filter_bond_ids"])
    elif "max_add" in bb:
        kind = "cap_add"
        max_add = float(bb["max_add"])
        if bb.get("filter_bond_ids"):
            filter_bond_ids = _split_csv(bb["filter_bond_ids"])
    elif bond_type == "bond_allinrange":
        kind = "bond_allinrange"
        if "bond_add_count" in bb:
            base_delta = float(bb["bond_add_count"])
        if "max_add_count_per_battle" in bb:
            base_cap = float(bb["max_add_count_per_battle"])
    elif bond_type == "bond_self":
        kind = "bond_self"
        if "bond_add_count" in bb:
            base_delta = float(bb["bond_add_count"])
        if "max_add_count_per_battle" in bb:
            base_cap = float(bb["max_add_count_per_battle"])
    elif bond_type == "bond_by_id":
        kind = "bond_by_id"
        target_bond_ids = _split_csv(bb.get("bond_id"))
        if "bond_add_count" in bb:
            base_delta = float(bb["bond_add_count"])
        if "max_add_count_per_battle" in bb:
            base_cap = float(bb["max_add_count_per_battle"])
    elif eff_type in ("SERVER_ADD_BOND", "SERVER_ADD_BOND_METHOD") and bb.get("bond"):
        kind = "bond_by_id"
        target_bond_ids = _split_csv(bb.get("bond"))
        if "count" in bb and isinstance(bb["count"], (int, float)):
            base_delta = float(bb["count"])
    elif eff_type in (
        "SERVER_ADD_BOND_CHESS_ALL",
        "SERVER_ADD_BOND_POSITION",
        "SERVER_ADD_BOND_POSITION_COUNT_SELL_PRICE",
        "SERVER_ADD_BOND_BOARD_SELL_PRICE",
        "SERVER_ADD_BOND_IN_HAND",
    ):
        kind = "bond_self"
        if "count" in bb and isinstance(bb["count"], (int, float)):
            base_delta = float(bb["count"])
    else:
        if "bond_add_count" in bb and isinstance(bb["bond_add_count"], (int, float)):
            base_delta = float(bb["bond_add_count"])
        elif "count" in bb and isinstance(bb["count"], (int, float)):
            base_delta = float(bb["count"])
        if "max_add_count_per_battle" in bb and isinstance(
            bb["max_add_count_per_battle"], (int, float)
        ):
            base_cap = float(bb["max_add_count_per_battle"])

    direction_masks = _infer_direction_masks(kind, bb, desc_clean)

    entry: dict[str, Any] = {
        "garrisonId": garrison_id,
        "garrisonGroupKey": group_key,
        "isElite": is_elite,
        "kind": kind,
        "eventTypeDesc": str(raw.get("eventTypeDesc") or raw.get("eventType") or ""),
        "directionMasks": direction_masks,
        "descRendered": desc_clean,
    }
    if target_bond_ids:
        entry["targetBondIds"] = target_bond_ids
    if filter_bond_ids:
        entry["filterBondIds"] = filter_bond_ids
    if base_delta is not None:
        entry["baseDelta"] = base_delta
    if base_cap is not None:
        entry["baseCap"] = base_cap
    if max_factor is not None:
        entry["maxFactor"] = max_factor
    if max_add is not None:
        entry["maxAdd"] = max_add
    if extra_cnt is not None:
        entry["extraCnt"] = extra_cnt
    if granted_id is not None:
        entry["grantedGarrisonId"] = granted_id

    return entry


def build_unit_garrisons(
    garrison_ids: list[str] | None,
    is_elite: bool,
    garrison_dict: dict[str, Any],
) -> list[dict[str, Any]]:
    """Build normalized GarrisonDef list for normal/elite state, omitting redundant trigger wrappers."""
    ids = list(garrison_ids or [])
    id_set = set(ids)
    result: list[dict[str, Any]] = []
    for gid in ids:
        raw = garrison_dict.get(gid) or {}
        bb = parse_bb(raw.get("blackboard"))
        # Skip redundant battle-start trigger wrapper if its effect garrison is already attached
        if (
            bb.get("garrison_type") == "garrison_trigger_buff"
            and bb.get("garrison_trigger_buff_garrison_key") in id_set
        ):
            continue
        result.append(parse_garrison(gid, is_elite, garrison_dict))
    return result


def infer_damage_type(char_data: dict[str, Any]) -> str:
    """Infer primary damage type ('PHYS' | 'ARTS' | 'TRUE' | 'ELEMENTAL')."""
    prof = str(char_data.get("profession") or "")
    sub = str(char_data.get("subProfessionId") or "")
    desc = str(char_data.get("description") or "")

    if prof == "CASTER" or sub in ARTS_SUBPROFESSIONS:
        return "ARTS"
    if "法术伤害" in desc and "物理伤害" not in desc:
        return "ARTS"
    if "真实伤害" in desc and "物理伤害" not in desc and "法术伤害" not in desc:
        return "TRUE"
    return "PHYS"


def extract_base_stats(char_data: dict[str, Any]) -> dict[str, Any]:
    """Extract max-phase max-level base stats from character_table subset."""
    phases = char_data.get("phases") or []
    attr: dict[str, Any] = {}
    if phases:
        kfs = phases[-1].get("attributesKeyFrames") or []
        if kfs:
            attr = kfs[-1].get("data") or {}
    return {
        "maxHp": float(attr.get("maxHp") or 0),
        "atk": float(attr.get("atk") or 0),
        "def": float(attr.get("def") or 0),
        "magicResistance": float(attr.get("magicResistance") or 0),
        "baseAttackTime": float(attr.get("baseAttackTime") or 1.0),
        "damageType": infer_damage_type(char_data),
    }


def build_units(
    subtable: dict[str, Any],
    characters_subset: dict[str, Any],
    bond_category_map: dict[str, str],
    ban_rules: dict[str, Any],
) -> list[dict[str, Any]]:
    """Build all shop + special policy UnitDef records."""
    shop_chars = subtable.get("charShopChessDatas") or {}
    char_chess_dict = subtable.get("charChessDataDict") or {}
    garrison_dict = subtable.get("garrisonDataDict") or {}
    tier_info_map = subtable.get("shopCharChessInfoData") or {}
    diy_chess_dict = subtable.get("diyChessDict") or {}

    special_policy_ids = set(ban_rules.get("special_policy_unit_char_ids") or [])

    ordered = sorted(
        shop_chars.items(),
        key=lambda item: (int(item[1].get("chessLevel") or 1), item[0]),
    )

    units: list[dict[str, Any]] = []
    for chess_id, shop_data in ordered:
        raw_char_id = str(shop_data.get("charId") or "")
        is_diy = (chess_id in diy_chess_dict) or (not raw_char_id)
        char_id = raw_char_id if raw_char_id else chess_id
        char_data = characters_subset.get(raw_char_id) or {}
        cc_normal = char_chess_dict.get(chess_id) or {}
        upgrade_id = cc_normal.get("upgradeChessId")
        cc_elite = char_chess_dict.get(upgrade_id) if upgrade_id else {}
        if not isinstance(cc_elite, dict):
            cc_elite = {}

        tier = int(shop_data.get("chessLevel") or 1)
        tier_entries = tier_info_map.get(str(tier)) or []
        normal_tier_info = tier_entries[0] if tier_entries else {}
        buy_cost = int(normal_tier_info.get("purchasePrice") or (2 if tier == 1 else 3 if tier <= 4 else 4))
        sell_price = int(normal_tier_info.get("chessSoldPrice") or 1)

        bond_ids = list(cc_normal.get("bondIds") or [])
        core_bond_ids = [b for b in bond_ids if bond_category_map.get(b) == "core"]
        sub_bond_ids = [b for b in bond_ids if bond_category_map.get(b) != "core"]

        is_hidden = bool(shop_data.get("isHidden", False))
        is_special_policy = is_hidden or (raw_char_id in special_policy_ids)

        skills = char_data.get("skills") or []
        skill_idx = int(shop_data.get("defaultSkillIndex") or 0)
        if 0 <= skill_idx < len(skills):
            default_skill_id = str(skills[skill_idx].get("skillId") or "")
        elif skills:
            default_skill_id = str(skills[0].get("skillId") or "")
        else:
            default_skill_id = ""

        if is_diy:
            m_diy = re.search(r"diy(\d+)", chess_id)
            slot_num = m_diy.group(1) if m_diy else "1"
            unit_name = f"自选干员槽 {tier}阶-{slot_num}"
        else:
            unit_name = str(char_data.get("name") or char_id)

        unit_obj: dict[str, Any] = {
            "chessId": chess_id,
            "charId": char_id,
            "name": unit_name,
            "tier": tier,
            "buyCost": buy_cost,
            "sellPrice": sell_price,
            "bondIds": bond_ids,
            "coreBondIds": core_bond_ids,
            "subBondIds": sub_bond_ids,
            "isHidden": is_hidden,
            "isSpecialPolicyUnit": is_special_policy,
            "isDiySlot": is_diy,
            "defaultSkillId": default_skill_id,
            "baseStats": extract_base_stats(char_data),
            "garrisons": {
                "normal": build_unit_garrisons(cc_normal.get("garrisonIds"), False, garrison_dict),
                "elite": build_unit_garrisons(cc_elite.get("garrisonIds"), True, garrison_dict),
            },
        }
        if bond_ids:
            unit_obj["firstBondId"] = bond_ids[0]
        if shop_data.get("backupCharId"):
            unit_obj["backupCharId"] = str(shop_data["backupCharId"])
        if shop_data.get("defaultUniEquipId"):
            unit_obj["defaultEquipId"] = str(shop_data["defaultUniEquipId"])

        units.append(unit_obj)

    return units


def _extract_equip_buff_effects(
    normal_bb: dict[str, float],
    elite_bb: dict[str, float],
) -> list[dict[str, Any]]:
    """Map raw equip blackboard keys into EquipBuffEffect[] for DPS engine consumption."""
    effects: list[dict[str, Any]] = []

    def _add(stat: str, key: str, transform=lambda x: x, predicate=lambda x: abs(x) > 1e-9) -> None:
        if key not in normal_bb:
            return
        val = transform(normal_bb[key])
        if not predicate(val):
            return
        item: dict[str, Any] = {"stat": stat, "value": round(val, 6)}
        if key in elite_bb:
            item["eliteValue"] = round(transform(elite_bb[key]), 6)
        effects.append(item)

    _add("atk_direct_mult", "atk")
    _add("aspd", "attack_speed")
    _add("def_ignore_pct", "def_penetrate")
    _add("res_ignore_pct", "magic_resist_penetrate")
    if "damage_scale" in normal_bb and normal_bb["damage_scale"] > 1.0:
        _add("indep_dmg", "damage_scale")
    if "atk_scale" in normal_bb and normal_bb["atk_scale"] > 1.0:
        _add("atk_final_mult", "atk_scale")

    return effects


def build_equips(
    subtable: dict[str, Any],
    characters_subset: dict[str, Any],
    mechanics_overrides: dict[str, Any],
) -> list[dict[str, Any]]:
    """Build all non-golden EquipDef records (shop equips + fused/non-shop equips)."""
    trap_chess_dict = subtable.get("trapChessDataDict") or {}
    trap_shop_dict = subtable.get("trapShopChessDatas") or {}
    effect_info_dict = subtable.get("effectInfoDataDict") or {}
    effect_buff_dict = subtable.get("effectBuffInfoDataDict") or {}
    search_rules_map = mechanics_overrides.get("equip_search_rules") or {}

    equips: list[dict[str, Any]] = []
    # Exclude only golden upgrade duplicates referenced as another equip's upgradeChessId.
    # Keep fused 6-tier results (e.g., 天马之耀) even though their isGolden flag is True.
    golden_upgrade_ids = {
        str(td["upgradeChessId"])
        for td in trap_chess_dict.values()
        if td.get("upgradeChessId")
    }
    base_items = [
        (tid, td)
        for tid, td in trap_chess_dict.items()
        if tid not in golden_upgrade_ids
    ]
    base_items.sort(
        key=lambda item: (
            int((trap_shop_dict.get(item[0]) or {}).get("itemLevel") or 6),
            item[0],
        )
    )

    for chess_id, td in base_items:
        shop_item = trap_shop_dict.get(chess_id)
        effect_id = str(td.get("effectId") or "")
        eff_info = effect_info_dict.get(effect_id) or {}
        char_id = str(td.get("charId") or "")

        name = (
            eff_info.get("effectName")
            or (characters_subset.get(char_id) or {}).get("name")
            or chess_id
        )

        # Infer tier from shop itemLevel or chessId pattern chess_item_<tier>_...
        if shop_item and shop_item.get("itemLevel"):
            tier = int(shop_item["itemLevel"])
        else:
            m = re.match(r"chess_item_(\d+)_", chess_id)
            tier = int(m.group(1)) if m else 6

        is_non_shop = (shop_item is None) or bool(shop_item.get("hideInShop", False))
        upgrade_id = td.get("upgradeChessId")
        no_merge = (upgrade_id is None) or (int(td.get("upgradeNum") or 0) == 0)

        normal_bb = parse_numeric_bb_from_buffs(effect_buff_dict.get(effect_id))
        elite_bb: dict[str, float] = {}
        if upgrade_id and upgrade_id in trap_chess_dict:
            elite_eff_id = str(trap_chess_dict[upgrade_id].get("effectId") or "")
            elite_bb = parse_numeric_bb_from_buffs(effect_buff_dict.get(elite_eff_id))

        fuse_with_raw = td.get("fuseWith")
        fuse_with = _split_csv(fuse_with_raw) if fuse_with_raw else []
        fuse_result = td.get("fuseResult")

        equip_obj: dict[str, Any] = {
            "trapId": chess_id,
            "name": str(name),
            "tier": tier,
            "price": int(td.get("purchasePrice") or 0),
            "isNonShop": is_non_shop,
            "noMerge": no_merge,
            "canGiveBond": bool(td.get("canGiveBond", False)),
            "canFuse": bool(td.get("canFuse", False)),
            "buffEffects": _extract_equip_buff_effects(normal_bb, elite_bb),
            "descRendered": strip_rich_tags(eff_info.get("effectDesc") or ""),
        }
        if td.get("giveBondId"):
            equip_obj["giveBondId"] = str(td["giveBondId"])
        if fuse_with:
            equip_obj["fuseWith"] = fuse_with
        if fuse_result:
            equip_obj["fuseResult"] = str(fuse_result)

        override_rule = search_rules_map.get(str(name))
        if isinstance(override_rule, dict):
            if override_rule.get("retrievalKind"):
                equip_obj["retrievalKind"] = override_rule["retrievalKind"]
            if override_rule.get("searchRule"):
                equip_obj["searchRule"] = override_rule["searchRule"]

        equips.append(equip_obj)

    return equips


def build_strategies(
    stronghold_raw: dict[str, Any],
    mechanics_overrides: dict[str, Any],
) -> list[dict[str, Any]]:
    """Build StrategyDef list from bandDataListDict + autoChessData.bandDataDict."""
    subtable = stronghold_raw.get("subtable") or {}
    band_list_dict = subtable.get("bandDataListDict") or {}
    band_meta_dict = (stronghold_raw.get("autoChessData") or {}).get("bandDataDict") or {}
    notes_map = mechanics_overrides.get("strategy_mechanics_notes") or {}

    ordered = sorted(
        band_list_dict.items(),
        key=lambda item: (int(item[1].get("sortId") or 999), item[0]),
    )
    strategies: list[dict[str, Any]] = []
    for band_id, raw in ordered:
        meta = band_meta_dict.get(band_id) or {}
        desc_clean = strip_rich_tags(raw.get("bandDesc") or "")
        # Extract strategy title from 【策略名】 if present
        title_match = re.search(r"【([^】]+)】", desc_clean)
        name = title_match.group(1) if title_match else str(meta.get("bandName") or band_id)

        entry: dict[str, Any] = {
            "bandId": band_id,
            "name": name,
            "hp": int(raw.get("totalHp") or 0),
            "effectsDesc": desc_clean,
        }
        if meta.get("bandName"):
            entry["initiatorCharId"] = str(meta["bandName"])
        if band_id in notes_map:
            entry["mechanicsNotes"] = str(notes_map[band_id])
        strategies.append(entry)

    return strategies


def build_modes(
    subtable: dict[str, Any],
    ban_rules: dict[str, Any],
) -> list[dict[str, Any]]:
    """Build ModeDef list from modeDataDict + ban_rules default quotas."""
    mode_dict = subtable.get("modeDataDict") or {}
    quotas = ban_rules.get("mode_default_ban_quotas") or {}
    default_high = quotas.get("default_high_difficulty")

    modes: list[dict[str, Any]] = []
    for mode_id, raw in mode_dict.items():
        active_list = list(raw.get("activeBondIdList") or [])
        inactive_list = list(raw.get("inactiveBondIdList") or [])
        entry: dict[str, Any] = {
            "modeId": mode_id,
            "name": str(raw.get("name") or mode_id),
            "activeBondIdList": active_list,
            "inactiveBondIdList": inactive_list,
        }
        if mode_id in quotas:
            entry["defaultBanQuota"] = dict(quotas[mode_id])
        elif len(inactive_list) == 0 and len(active_list) >= 26 and default_high:
            entry["defaultBanQuota"] = dict(default_high)
        modes.append(entry)

    return modes


def load_archetypes(
    season_id: str,
    include_drafts: bool = True,
    *,
    archetypes_dir: Path = ARCHETYPES_DIR,
    drafts_dir: Path | None = None,
) -> list[dict[str, Any]]:
    """Load validated ArchetypeCard JSON files for `season_id` (plus optional theorycrafted drafts)."""
    cards: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    season_dir = Path(archetypes_dir) / season_id
    if season_dir.exists() and season_dir.is_dir():
        for json_path in sorted(season_dir.glob("*.json")):
            try:
                raw = json.loads(json_path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue
            if not isinstance(raw, dict):
                continue
            aid = str(raw.get("archetypeId") or "").strip()
            if not aid or aid in seen_ids:
                continue
            seen_ids.add(aid)
            cards.append(raw)

    if include_drafts:
        resolved_drafts = Path(drafts_dir) if drafts_dir is not None else (Path(archetypes_dir) / "drafts")
        if resolved_drafts.exists() and resolved_drafts.is_dir():
            for json_path in sorted(resolved_drafts.glob("*.json")):
                try:
                    raw = json.loads(json_path.read_text(encoding="utf-8"))
                except (OSError, json.JSONDecodeError):
                    continue
                if not isinstance(raw, dict):
                    continue
                aid = str(raw.get("archetypeId") or "").strip()
                if not aid or aid in seen_ids:
                    continue
                card_season = str((raw.get("meta") or {}).get("seasonId") or "").strip()
                if card_season and card_season != season_id:
                    continue
                # Drafts must retain their governance badge so frontend applies theorycrafted weighting
                draft_card = dict(raw)
                draft_card["verificationStatus"] = "theorycrafted"
                seen_ids.add(aid)
                cards.append(draft_card)

    return cards


VALID_HEURISTIC_CATEGORIES = {
    "borrowed_stacker",
    "cross_bond_aim",
    "economy_plugin",
    "transfer_terminal",
    "anti_pitfall",
    "pivot_rule",
}
VALID_HEURISTIC_STAGES = {"early", "mid", "late", "boss", "any"}
VALID_HEURISTIC_ORIGINS = {"manual", "community_extracted", "ai_discovered"}


def load_and_validate_heuristics(
    heuristics_path: Path | None,
    *,
    valid_char_ids: set[str],
    valid_bond_ids: set[str],
    valid_archetype_ids: set[str],
) -> list[dict[str, Any]]:
    """Load data/knowledge/heuristics.yaml and strictly validate all referenced IDs.

    Raises ValueError immediately if any charId, bondId, or archetypeId does not exist
    in the built bundle.
    """
    if heuristics_path is None or not Path(heuristics_path).exists():
        return []

    raw = yaml.safe_load(Path(heuristics_path).read_text(encoding="utf-8"))
    if raw is None:
        return []

    entries = raw.get("heuristics") if isinstance(raw, dict) else raw
    if not isinstance(entries, list):
        raise ValueError(f"Invalid heuristics YAML structure in {heuristics_path}: expected list")

    validated: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    for idx, item in enumerate(entries):
        if not isinstance(item, dict):
            raise ValueError(f"Heuristic entry #{idx} must be a mapping")

        hid = str(item.get("id") or "").strip()
        if not hid:
            raise ValueError(f"Heuristic entry #{idx} missing required 'id'")
        if hid in seen_ids:
            raise ValueError(f"Duplicate heuristic id: {hid}")
        seen_ids.add(hid)

        category = str(item.get("category") or "").strip()
        if category not in VALID_HEURISTIC_CATEGORIES:
            raise ValueError(f"Heuristic '{hid}' has invalid category: {category!r}")

        stage = str(item.get("stage") or "any").strip()
        if stage not in VALID_HEURISTIC_STAGES:
            raise ValueError(f"Heuristic '{hid}' has invalid stage: {stage!r}")

        origin = str(item.get("origin") or "manual").strip()
        if origin not in VALID_HEURISTIC_ORIGINS:
            raise ValueError(f"Heuristic '{hid}' has invalid origin: {origin!r}")

        title = str(item.get("title") or "").strip()
        summary = str(item.get("summary") or "").strip()
        detail = str(item.get("detail") or "").strip()
        if not title or not summary or not detail:
            raise ValueError(f"Heuristic '{hid}' must have non-empty title, summary, and detail")

        def _str_list(field: str) -> list[str]:
            val = item.get(field) or []
            if not isinstance(val, list):
                raise ValueError(f"Heuristic '{hid}' field '{field}' must be a list")
            return [str(x).strip() for x in val if str(x).strip()]

        req_units = _str_list("requiredAliveUnits")
        req_bonds = _str_list("requiredAliveBonds")
        rel_units = _str_list("relatedUnitIds")
        rel_bonds = _str_list("relatedBondIds")
        app_archs = _str_list("applicableArchetypeIds")

        for uid in (*req_units, *rel_units):
            if uid not in valid_char_ids:
                raise ValueError(
                    f"Heuristic '{hid}' references unknown charId/chessId: {uid!r}"
                )
        for bid in (*req_bonds, *rel_bonds):
            if bid not in valid_bond_ids:
                raise ValueError(
                    f"Heuristic '{hid}' references unknown bondId: {bid!r}"
                )
        for aid in app_archs:
            if aid not in valid_archetype_ids:
                raise ValueError(
                    f"Heuristic '{hid}' references unknown archetypeId: {aid!r}"
                )

        normalized: dict[str, Any] = {
            "id": hid,
            "category": category,
            "title": title,
            "summary": summary,
            "detail": detail,
            "requiredAliveUnits": req_units,
            "requiredAliveBonds": req_bonds,
            "relatedUnitIds": rel_units,
            "relatedBondIds": rel_bonds,
            "applicableArchetypeIds": app_archs,
            "stage": stage,
            "origin": origin,
            "verified": bool(item.get("verified", False)),
        }
        if item.get("sourceNote"):
            normalized["sourceNote"] = str(item["sourceNote"]).strip()

        validated.append(normalized)

    return validated


_DEFAULT_HEURISTICS: object = object()


def build_bundle(
    snapshot_dir: Path | None = None,
    overrides_dir: Path = OVERRIDES_DIR,
    dist_dir: Path = DIST_DIR,
    archetypes_dir: Path = ARCHETYPES_DIR,
    include_drafts: bool = True,
    heuristics_path: Path | None | object = _DEFAULT_HEURISTICS,
) -> tuple[Path, Path]:
    """Build data/dist/bundle.json and data/dist/manifest.json from a snapshot.

    Returns `(bundle_path, manifest_path)`.
    """
    snap = snapshot_dir or find_latest_snapshot()
    meta = json.loads((snap / "meta.json").read_text(encoding="utf-8"))
    stronghold_raw = json.loads((snap / "stronghold_raw.json").read_text(encoding="utf-8"))
    characters_subset = json.loads((snap / "characters_subset.json").read_text(encoding="utf-8"))

    ban_rules = yaml.safe_load((overrides_dir / "ban_rules.yaml").read_text(encoding="utf-8")) or {}
    mechanics_overrides = (
        yaml.safe_load((overrides_dir / "mechanics_overrides.yaml").read_text(encoding="utf-8"))
        or {}
    )

    subtable = stronghold_raw["subtable"]
    season_id = str(meta["activityId"])
    patch_version = str(meta["versionId"])
    game_data_version = str(meta.get("gameDataVersion") or "")

    bonds, bond_category_map = build_bonds(subtable, ban_rules)
    units = build_units(subtable, characters_subset, bond_category_map, ban_rules)
    equips = build_equips(subtable, characters_subset, mechanics_overrides)
    strategies = build_strategies(stronghold_raw, mechanics_overrides)
    modes = build_modes(subtable, ban_rules)
    archetypes = load_archetypes(
        season_id,
        include_drafts=include_drafts,
        archetypes_dir=archetypes_dir,
    )

    if heuristics_path is _DEFAULT_HEURISTICS:
        resolved_heuristics_path: Path | None = (
            HEURISTICS_PATH
            if Path(archetypes_dir).resolve() == ARCHETYPES_DIR.resolve()
            else None
        )
    else:
        resolved_heuristics_path = (
            Path(heuristics_path) if isinstance(heuristics_path, (str, Path)) else None
        )

    valid_char_ids = {str(u["charId"]) for u in units} | {str(u["chessId"]) for u in units}
    valid_bond_ids = {str(b["bondId"]) for b in bonds}
    valid_archetype_ids = {str(a["archetypeId"]) for a in archetypes}
    heuristics = load_and_validate_heuristics(
        resolved_heuristics_path,
        valid_char_ids=valid_char_ids,
        valid_bond_ids=valid_bond_ids,
        valid_archetype_ids=valid_archetype_ids,
    )

    mechanics_config = dict(mechanics_overrides.get("mechanics_config") or {})
    patch_meta = (
        (mechanics_overrides.get("patch_meta") or {})
        .get(season_id, {})
        .get(patch_version, {})
    )
    now_iso = datetime.now(timezone.utc).isoformat()
    today_tag = datetime.now(timezone.utc).strftime("%Y.%m.%d")

    payload_body = {
        "modes": modes,
        "bonds": bonds,
        "units": units,
        "equips": equips,
        "strategies": strategies,
        "archetypes": archetypes,
        "transitionModules": [],
        "heuristics": heuristics,
        "mechanicsConfig": mechanics_config,
    }
    body_sha256 = hashlib.sha256(
        json.dumps(payload_body, ensure_ascii=False, sort_keys=True).encode("utf-8")
    ).hexdigest()

    manifest_inside: dict[str, Any] = {
        "schemaVersion": str(mechanics_overrides.get("schema_version") or "1.0.0"),
        "bundleVersion": f"{today_tag}.{patch_version}",
        "gameDataVersion": game_data_version,
        "dataVersion": game_data_version,
        "seasonId": season_id,
        "patchVersion": patch_version,
        "patchEffectiveDate": str(
            patch_meta.get("patchEffectiveDate") or now_iso
        ),
        "changelogSummary": list(patch_meta.get("changelogSummary") or []),
        "generatedAt": now_iso,
        "sha256": body_sha256,
    }

    bundle = {
        "manifest": manifest_inside,
        **payload_body,
    }

    dist_dir.mkdir(parents=True, exist_ok=True)
    bundle_path = dist_dir / "bundle.json"
    manifest_path = dist_dir / "manifest.json"

    bundle_bytes = (json.dumps(bundle, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    bundle_path.write_bytes(bundle_bytes)

    # Standalone manifest.json carries the exact file SHA-256 of data/dist/bundle.json
    file_sha256 = hashlib.sha256(bundle_bytes).hexdigest()
    standalone_manifest = {
        **manifest_inside,
        "sha256": file_sha256,
    }
    manifest_path.write_text(
        json.dumps(standalone_manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    return bundle_path, manifest_path
