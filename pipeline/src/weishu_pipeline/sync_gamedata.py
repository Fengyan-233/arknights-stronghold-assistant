"""Incremental official Arknights gamedata sync and snapshot archiver."""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

from .paths import RAW_CACHE_DIR, SNAPSHOTS_DIR

PRIMARY_BASE_URL = "https://torappu.prts.wiki/gamedata/latest/excel/"
FALLBACK_BASE_URL = (
    "https://raw.githubusercontent.com/ArknightsAssets/"
    "ArknightsGamedata/master/cn/gamedata/excel/"
)

REQUIRED_RAW_FILES = ("activity_table.json", "character_table.json")


def parse_data_version(text: str) -> dict[str, str]:
    """Parse Arknights 85-byte data_version.txt into structured fields."""
    parsed: dict[str, str] = {
        "raw": text.strip(),
        "stream": "",
        "change": "",
        "versionControl": "",
    }
    for line in text.splitlines():
        line = line.strip()
        if line.startswith("Stream://"):
            parsed["stream"] = line
        elif line.startswith("Change:"):
            parsed["change"] = line.split("Change:", 1)[1].strip()
        elif line.startswith("VersionControl:"):
            parsed["versionControl"] = line
    if not parsed["versionControl"]:
        m = re.search(r"VersionControl:[^\s]+", text)
        if m:
            parsed["versionControl"] = m.group(0)
    return parsed


def fetch_bytes_with_fallback(
    filename: str,
    timeout: float = 60.0,
    sources: tuple[str, ...] = (PRIMARY_BASE_URL, FALLBACK_BASE_URL),
) -> tuple[bytes, str]:
    """Download a file from primary source, falling back automatically on failure."""
    headers = {
        "User-Agent": "weishu-pipeline/0.1.0 (+https://github.com/local/weishuxieyi)",
        "Accept": "*/*",
    }
    errors: list[str] = []
    with httpx.Client(timeout=timeout, follow_redirects=True, headers=headers) as client:
        for base in sources:
            url = base.rstrip("/") + "/" + filename.lstrip("/")
            try:
                resp = client.get(url)
                resp.raise_for_status()
                return resp.content, url
            except Exception as exc:  # noqa: BLE001
                errors.append(f"{url}: {exc}")
    raise RuntimeError(f"Failed to download {filename} from all sources: {'; '.join(errors)}")


def detect_latest_version(activity_table: dict[str, Any]) -> dict[str, Any]:
    """Dynamically locate the latest Stronghold Protocol activityId and versionId.

    Never hardcodes season or hotfix keys; reads `autoChessData.versionInfoDict`
    sorted by `(sortId, startTime, versionId)` and resolves the corresponding
    subtable under `activity.AUTOCHESS*`.
    """
    activity_root = activity_table.get("activity", {})
    autochess_containers: list[tuple[str, dict[str, Any]]] = [
        (k, v)
        for k, v in activity_root.items()
        if "AUTOCHESS" in k.upper() and isinstance(v, dict)
    ]
    if not autochess_containers:
        raise ValueError("No AUTOCHESS container found in activity_table['activity']")

    auto_chess_data = activity_table.get("autoChessData", {})
    version_info_dict = auto_chess_data.get("versionInfoDict") or {}

    candidates: list[tuple[tuple[int, int, str], dict[str, Any]]] = []
    for vid, info in version_info_dict.items():
        if not isinstance(info, dict):
            continue
        sort_id = int(info.get("sortId") or 0)
        start_time = int(info.get("startTime") or 0)
        act_id = str(info.get("activityId") or "")
        version_id = str(info.get("versionId") or vid)
        if not act_id:
            continue
        candidates.append(
            (
                (sort_id, start_time, version_id),
                {
                    "activityId": act_id,
                    "versionId": version_id,
                    "versionInfo": info,
                },
            )
        )

    candidates.sort(key=lambda item: item[0], reverse=True)

    for _, cand in candidates:
        act_id = cand["activityId"]
        ver_id = cand["versionId"]
        for container_key, container in autochess_containers:
            act_node = container.get(act_id)
            if isinstance(act_node, dict):
                if ver_id in act_node and isinstance(act_node[ver_id], dict):
                    return {
                        "containerKey": container_key,
                        "activityId": act_id,
                        "versionId": ver_id,
                        "versionInfo": cand["versionInfo"],
                        "subtable": act_node[ver_id],
                    }
                # Legacy flat layout (e.g. AUTOCHESS_SEASON.act1autochess)
                if "bondInfoDict" in act_node:
                    return {
                        "containerKey": container_key,
                        "activityId": act_id,
                        "versionId": ver_id,
                        "versionInfo": cand["versionInfo"],
                        "subtable": act_node,
                    }

    # Structural fallback if versionInfoDict is ever removed or mismatched
    for container_key, container in autochess_containers:
        for act_id in sorted(container.keys(), reverse=True):
            act_node = container[act_id]
            if not isinstance(act_node, dict):
                continue
            if "bondInfoDict" in act_node:
                return {
                    "containerKey": container_key,
                    "activityId": act_id,
                    "versionId": "default",
                    "versionInfo": {"activityId": act_id, "versionId": "default"},
                    "subtable": act_node,
                }
            for ver_id in sorted(act_node.keys(), reverse=True):
                if isinstance(act_node[ver_id], dict) and "bondInfoDict" in act_node[ver_id]:
                    return {
                        "containerKey": container_key,
                        "activityId": act_id,
                        "versionId": ver_id,
                        "versionInfo": {"activityId": act_id, "versionId": ver_id},
                        "subtable": act_node[ver_id],
                    }

    raise ValueError("Unable to locate any valid Stronghold Protocol version subtable")


def extract_characters_subset(
    subtable: dict[str, Any],
    character_table: dict[str, Any],
) -> dict[str, Any]:
    """Extract only characters referenced by Stronghold Protocol into a compact subset."""
    referenced_ids: set[str] = set()

    for shop_entry in (subtable.get("charShopChessDatas") or {}).values():
        if isinstance(shop_entry, dict):
            if shop_entry.get("charId"):
                referenced_ids.add(str(shop_entry["charId"]))
            if shop_entry.get("backupCharId"):
                referenced_ids.add(str(shop_entry["backupCharId"]))

    for chess_entry in (subtable.get("charChessDataDict") or {}).values():
        if isinstance(chess_entry, dict) and chess_entry.get("charId"):
            referenced_ids.add(str(chess_entry["charId"]))

    for trap_entry in (subtable.get("trapChessDataDict") or {}).values():
        if isinstance(trap_entry, dict) and trap_entry.get("charId"):
            referenced_ids.add(str(trap_entry["charId"]))

    subset: dict[str, Any] = {}
    for cid in sorted(referenced_ids):
        raw = character_table.get(cid)
        if not isinstance(raw, dict):
            continue
        phases_compact: list[dict[str, Any]] = []
        for ph in raw.get("phases") or []:
            if not isinstance(ph, dict):
                continue
            kfs = ph.get("attributesKeyFrames") or []
            phases_compact.append(
                {
                    "maxLevel": ph.get("maxLevel"),
                    "attributesKeyFrames": kfs[-1:] if kfs else [],
                }
            )
        skills_compact = [
            {"skillId": s.get("skillId")}
            for s in (raw.get("skills") or [])
            if isinstance(s, dict) and s.get("skillId")
        ]
        subset[cid] = {
            "name": raw.get("name"),
            "appellation": raw.get("appellation"),
            "description": raw.get("description"),
            "profession": raw.get("profession"),
            "subProfessionId": raw.get("subProfessionId"),
            "rarity": raw.get("rarity"),
            "position": raw.get("position"),
            "nationId": raw.get("nationId"),
            "groupId": raw.get("groupId"),
            "teamId": raw.get("teamId"),
            "skills": skills_compact,
            "phases": phases_compact,
        }
    return subset


def sync_gamedata(
    raw_cache_dir: Path = RAW_CACHE_DIR,
    snapshots_dir: Path = SNAPSHOTS_DIR,
    force: bool = False,
    offline: bool = False,
) -> Path:
    """Sync official gamedata incrementally and archive the latest Stronghold snapshot.

    Returns the archived snapshot directory path.
    """
    raw_cache_dir.mkdir(parents=True, exist_ok=True)
    snapshots_dir.mkdir(parents=True, exist_ok=True)

    version_cache_path = raw_cache_dir / "data_version.txt"
    source_urls: dict[str, str] = {}

    if offline:
        if not version_cache_path.exists():
            raise FileNotFoundError(f"Offline sync requested but {version_cache_path} is missing")
        version_text = version_cache_path.read_text(encoding="utf-8")
        source_urls["data_version.txt"] = "local_cache"
    else:
        version_bytes, version_url = fetch_bytes_with_fallback("data_version.txt", timeout=20.0)
        version_text = version_bytes.decode("utf-8")
        source_urls["data_version.txt"] = version_url

    version_info = parse_data_version(version_text)
    cached_version = (
        version_cache_path.read_text(encoding="utf-8").strip()
        if version_cache_path.exists()
        else ""
    )

    need_download = force or (cached_version != version_info["raw"])
    for fn in REQUIRED_RAW_FILES:
        if not (raw_cache_dir / fn).exists():
            need_download = True

    if need_download and not offline:
        version_cache_path.write_text(version_text, encoding="utf-8")
        for fn in REQUIRED_RAW_FILES:
            data_bytes, used_url = fetch_bytes_with_fallback(fn, timeout=90.0)
            (raw_cache_dir / fn).write_bytes(data_bytes)
            source_urls[fn] = used_url
    else:
        for fn in REQUIRED_RAW_FILES:
            source_urls[fn] = "local_cache"

    activity_table = json.loads(
        (raw_cache_dir / "activity_table.json").read_text(encoding="utf-8")
    )
    character_table = json.loads(
        (raw_cache_dir / "character_table.json").read_text(encoding="utf-8")
    )

    detected = detect_latest_version(activity_table)
    act_id = detected["activityId"]
    ver_id = detected["versionId"]
    subtable = detected["subtable"]
    ver_meta = detected["versionInfo"]

    snapshot_dir = snapshots_dir / f"{act_id}_{ver_id}"
    snapshot_dir.mkdir(parents=True, exist_ok=True)

    auto_chess_data = activity_table.get("autoChessData", {})
    stronghold_raw = {
        "activityId": act_id,
        "versionId": ver_id,
        "containerKey": detected["containerKey"],
        "versionInfo": ver_meta,
        "autoChessData": {
            "versionInfoDict": auto_chess_data.get("versionInfoDict", {}),
            "bandDataDict": auto_chess_data.get("bandDataDict", {}),
            "constData": auto_chess_data.get("constData", {}),
            "bossInfoDict": auto_chess_data.get("bossInfoDict", {}),
        },
        "subtable": subtable,
    }
    characters_subset = extract_characters_subset(subtable, character_table)

    meta = {
        "activityId": act_id,
        "versionId": ver_id,
        "containerKey": detected["containerKey"],
        "seasonName": ver_meta.get("seasonName", ""),
        "enrollId": ver_meta.get("enrollId"),
        "sortId": int(ver_meta.get("sortId") or 0),
        "startTime": int(ver_meta.get("startTime") or 0),
        "endTime": int(ver_meta.get("endTime") or 0),
        "gameDataVersion": version_info["versionControl"],
        "change": version_info["change"],
        "stream": version_info["stream"],
        "dataVersionRaw": version_info["raw"],
        "sourceUrls": source_urls,
        "syncedAt": datetime.now(timezone.utc).isoformat(),
        "counts": {
            "bonds": len(subtable.get("bondInfoDict") or {}),
            "shopChars": len(subtable.get("charShopChessDatas") or {}),
            "charChess": len(subtable.get("charChessDataDict") or {}),
            "garrisons": len(subtable.get("garrisonDataDict") or {}),
            "shopTraps": len(subtable.get("trapShopChessDatas") or {}),
            "trapChess": len(subtable.get("trapChessDataDict") or {}),
            "modes": len(subtable.get("modeDataDict") or {}),
            "strategies": len(subtable.get("bandDataListDict") or {}),
            "charactersSubset": len(characters_subset),
        },
    }

    (snapshot_dir / "meta.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    (snapshot_dir / "stronghold_raw.json").write_text(
        json.dumps(stronghold_raw, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    (snapshot_dir / "characters_subset.json").write_text(
        json.dumps(characters_subset, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    return snapshot_dir
