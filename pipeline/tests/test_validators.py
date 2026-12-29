"""Comprehensive offline unit & integration tests for Stage L3 validators.

Runs against the real `data/dist/bundle.json`, `data/overrides/slang_dict.json`,
and `pipeline/config/patch_watermark.yaml` with zero network calls.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

import pytest

from weishu_pipeline.m3_models import WatermarkConfig, load_watermark_config
from weishu_pipeline.paths import DIST_DIR, OVERRIDES_DIR
from weishu_pipeline.validators.anti_hallucination import (
    save_to_review_queue,
    validate_archetype_draft,
)
from weishu_pipeline.validators.merger import (
    merge_archetype_cards,
    write_archetype_cards,
)
from weishu_pipeline.validators.normalizer import EntityNormalizer, load_slang_dict


@pytest.fixture(scope="module")
def bundle() -> dict[str, Any]:
    path = DIST_DIR / "bundle.json"
    assert path.exists(), f"Missing bundle: {path}"
    return json.loads(path.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def slang_dict() -> dict[str, Any]:
    return load_slang_dict(OVERRIDES_DIR / "slang_dict.json")


@pytest.fixture(scope="module")
def normalizer(bundle: dict[str, Any], slang_dict: dict[str, Any]) -> EntityNormalizer:
    return EntityNormalizer.from_bundle(bundle, slang_dict)


@pytest.fixture(scope="module")
def watermark() -> WatermarkConfig:
    return load_watermark_config()


def _make_valid_four_courtyard_draft() -> dict[str, Any]:
    """Realistic draft using community slang & Chinese names to test full L3 pipeline."""
    return {
        "archetypeId": "arch_sargon_skillful_courtyard",
        "title": "四合院灵巧萨尔贡转职叠层流",
        "origin": "community_extracted",
        "verificationStatus": "verified",
        "pregameRequirements": ["建议局外携带佩佩与凛御银灰"],
        "relatedArchetypeIds": ["arch_kjerag_swift_machinegun"],
        "reusedTransitionModuleIds": ["tm_kjerag_swift_early_1_4"],
        "meta": {
            "seasonId": "act3autochess",
            "patchVersion": "act3autochess:V3_1_1",
            "patchEffectiveDate": "2026-12-02T16:00:00+08:00",
            "applicableModes": ["mode_multi_hard", "mode_multi_abyss"],
            "status": "active",
            "confidence": 0.9,
            "freshnessWeight": 0.95,
        },
        "banConstraints": {
            "mustAliveBonds": ["萨尔贡", "灵巧", "谢"],
            "mustAliveUnits": ["佩佩", "凛御银灰", "血魔"],
            "favorableBans": ["伊比利亚", "阿戈尔"],
            "pivotTargets": ["arch_kjerag_swift_machinegun"],
        },
        "startupAndEconomy": {
            "recommendedStrategies": ["博学", "重点监护"],
            "recommendedDiyUnits": ["弦宝"],
            "earlyTransition": "1~3阶凑灵巧+萨尔贡稳血",
            "levelingRhythm": "速5本找四合院核心",
        },
        "stackingEngine": {
            "primaryBonds": ["萨尔贡", "灵巧"],
            "secondaryBonds": ["谢拉格"],
            "coreUnits": [
                {"charId": "佩佩", "preferRank": "elite", "role": "stacker", "note": "双独立特质"},
                {"charId": "异格银灰", "preferRank": "elite", "role": "cap_mult"},
                {"charId": "血魔", "preferRank": "白", "role": "grant_stacker", "note": "防合金降次"},
                {"charId": "兔兔", "preferRank": "elite", "role": "extra_pierce"},
            ],
            "positionTopology": [
                {"fromCharId": "凛御银灰", "toCharId": "佩佩", "relation": "back_of"},
                {"fromCharId": "华法琳", "toCharId": "佩佩", "relation": "back_of"},
            ],
        },
        "transferAndRetrieval": {
            "transfers": [
                {"carrierCharId": "佩佩", "equipId": "不融冰", "targetBondId": "谢"},
            ],
            "retrievalChains": [
                {
                    "anchorCharId": "角峰",
                    "tool": "寻呼模块",
                    "targetLevelL": 5,
                    "targetCharIds": ["凛御银灰", "初雪"],
                    "note": "角峰第一盟约谢拉格检索银灰/初雪",
                }
            ],
            "keyFusions": ["变形同构体"],
        },
        "terminalCarries": {
            "mainCarries": ["锏", "佩佩"],
            "subCarries": ["弦宝"],
            "substitutes": {"锏": ["帕拉斯"]},
            "requires9PopDoc": True,
        },
        "pitfallsAndCounters": {
            "pitfalls": ["白华法琳配双阿米娅勿盲目合金"],
            "bossCounters": [{"bossId": "boss_1", "tip": "高甲Boss补破甲装备"}],
        },
        "banBranches": [
            {
                "branchName": "精准被Ban缩池分支",
                "extraBans": ["精准"],
                "earlyMidPlan": "2阶靠谢拉格控场稳血",
                "stackers": ["佩佩", "血魔"],
                "searchAnchors": ["角峰"],
                "pivotTargets": ["arch_kjerag_swift_machinegun"],
            }
        ],
        "sources": [
            {
                "platform": "bilibili",
                "author": "测试UP主A",
                "title": "V3_1_1 四合院终极攻略",
                "url": "https://www.bilibili.com/video/BV1test001",
                "publishedAt": "2026-12-06T18:00:00+08:00",
                "timestamps": ["02:15", "06:40"],
            }
        ],
    }


# ---------------------------------------------------------------------------
# 1. Slang Dictionary & EntityNormalizer Tests
# ---------------------------------------------------------------------------


def test_slang_dict_all_entries_resolve_against_real_bundle(
    bundle: dict[str, Any], slang_dict: dict[str, Any]
) -> None:
    """Every operator, bond, equip, and strategy in slang_dict.json must exist in bundle.json."""
    unit_ids = {u["charId"] for u in bundle["units"]}
    bond_ids = {b["bondId"] for b in bundle["bonds"]}
    equip_names = {e["name"] for e in bundle["equips"]}
    equip_ids = {e["trapId"] for e in bundle["equips"]}
    strat_ids = {s["bandId"] for s in bundle["strategies"]}

    for alias, char_id in slang_dict["operators"].items():
        assert char_id in unit_ids, f"Slang operator {alias!r} -> {char_id!r} missing from bundle"
    for alias, bond_id in slang_dict["bonds"].items():
        assert bond_id in bond_ids, f"Slang bond {alias!r} -> {bond_id!r} missing from bundle"
    for alias, equip_ref in slang_dict["equips"].items():
        assert equip_ref in equip_names or equip_ref in equip_ids, (
            f"Slang equip {alias!r} -> {equip_ref!r} missing from bundle"
        )
    for alias, band_id in slang_dict.get("strategies", {}).items():
        assert band_id in strat_ids, f"Slang strategy {alias!r} -> {band_id!r} missing from bundle"


def test_entity_normalizer_slang_and_official_lookups(normalizer: EntityNormalizer) -> None:
    # Core slang assertions required by spec
    assert normalizer.normalize_unit("弦宝") == "char_332_archet"
    assert normalizer.normalize_unit("血魔") == "char_171_bldsk"
    assert normalizer.normalize_bond("谢") == "kjeragShip"

    # Additional ASR homophones, case-insensitivity, brackets, and chessId lookup
    assert normalizer.normalize_unit("冬河") == "char_4244_tocka"
    assert normalizer.normalize_unit("【凛御银灰】") == "char_1045_svash2"
    assert normalizer.normalize_unit("m3") == "char_4179_monstr"
    assert normalizer.normalize_unit("CHAR_4058_PEPE") == "char_4058_pepe"
    assert normalizer.normalize_unit("圣聆初雪") == "char_1046_sbell2"
    assert normalizer.normalize_unit("青枳") == "char_488_buildr"
    assert normalizer.normalize_unit("渡桥") == "char_4147_mitm"

    pepe = normalizer.get_unit("char_4058_pepe")
    assert pepe is not None
    assert normalizer.normalize_unit(pepe["chessId"]) == "char_4058_pepe"

    # Bonds, equips, strategies
    assert normalizer.normalize_bond("雪拉格") == "kjeragShip"
    assert normalizer.normalize_bond("熊") == "ursusShip"
    assert normalizer.normalize_equip("同构体") == "chess_item_6_03_e_a"
    assert normalizer.normalize_equip("不融冰") == "chess_item_4_10_e_a"
    assert normalizer.normalize_equip("9人口") == "chess_item_6_02_e_a"
    assert normalizer.normalize_strategy("博学") == "band_pepe"
    assert normalizer.normalize_strategy("众志合一") == "band_amiya"

    # Reverse helpers
    assert normalizer.get_bond("kjeragShip")["name"] == "谢拉格"
    assert normalizer.get_equip("chess_item_6_03_e_a")["name"] == "变形同构体"
    assert normalizer.get_strategy("band_pepe")["name"] == "博学多通"

    # Rotated-out / hallucinated entities must return None
    assert normalizer.normalize_bond("拉特兰") is None
    assert normalizer.normalize_unit("不存在的干员") is None
    assert normalizer.normalize_equip("不存在的装备") is None
    assert normalizer.normalize_strategy("不存在的策略") is None


def test_entity_normalizer_empty_slang_disables_aliases(bundle: dict[str, Any]) -> None:
    strict = EntityNormalizer.from_bundle(bundle, slang_dict={})
    assert strict.normalize_unit("空弦") == "char_332_archet"
    assert strict.normalize_unit("弦宝") is None
    assert strict.normalize_bond("谢拉格") == "kjeragShip"
    assert strict.normalize_bond("谢") is None


# ---------------------------------------------------------------------------
# 2. Full Valid Draft Normalization & Strict TS Schema Alignment
# ---------------------------------------------------------------------------


def test_validate_valid_draft_normalizes_all_entities_and_matches_ts_schema(
    bundle: dict[str, Any],
    watermark: WatermarkConfig,
    normalizer: EntityNormalizer,
) -> None:
    draft = _make_valid_four_courtyard_draft()
    res = validate_archetype_draft(draft, bundle, watermark, normalizer=normalizer)

    assert res.passed is True
    assert res.routed_to_review is False
    assert res.card is not None
    assert res.issues == []

    card = res.card
    # Exact top-level keys aligned with TS ArchetypeCard
    assert card["archetypeId"] == "arch_sargon_skillful_courtyard"
    assert card["origin"] == "community_extracted"
    assert card["verificationStatus"] == "verified"
    assert card["banConstraints"]["mustAliveBonds"] == [
        "sargonShip",
        "skillfulShip",
        "kjeragShip",
    ]
    assert card["banConstraints"]["mustAliveUnits"] == [
        "char_4058_pepe",
        "char_1045_svash2",
        "char_171_bldsk",
    ]
    assert card["startupAndEconomy"]["recommendedStrategies"] == [
        "band_pepe",
        "band_takecare",
    ]
    assert card["startupAndEconomy"]["recommendedDiyUnits"] == ["char_332_archet"]
    assert card["stackingEngine"]["coreUnits"][2] == {
        "charId": "char_171_bldsk",
        "preferRank": "normal",
        "role": "grant_stacker",
        "note": "防合金降次",
    }
    assert card["transferAndRetrieval"]["transfers"] == [
        {
            "carrierCharId": "char_4058_pepe",
            "equipId": "chess_item_4_10_e_a",
            "targetBondId": "kjeragShip",
        }
    ]
    assert card["transferAndRetrieval"]["retrievalChains"][0]["tool"] == "pager_module"
    assert card["transferAndRetrieval"]["retrievalChains"][0]["anchorCharId"] == "char_199_yak"
    assert card["terminalCarries"]["substitutes"] == {"char_4116_blkkgt": ["char_485_pallas"]}
    assert card["banBranches"][0]["extraBans"] == ["preciShip"]
    assert res.normalized_entities["units"]["弦宝"] == "char_332_archet"
    assert res.normalized_entities["bonds"]["谢"] == "kjeragShip"


# ---------------------------------------------------------------------------
# 3. Watermark / Outdated Repost 100% Interception
# ---------------------------------------------------------------------------


def test_outdated_flag_and_pre_watermark_repost_100_percent_intercepted(
    bundle: dict[str, Any],
    watermark: WatermarkConfig,
    normalizer: EntityNormalizer,
) -> None:
    # Case A: outdated_flag=True (e.g. L2 LLM detected pre-patch repost published after watermark)
    draft_repost = _make_valid_four_courtyard_draft()
    res_flag = validate_archetype_draft(
        draft_repost, bundle, watermark, normalizer=normalizer, outdated_flag=True
    )
    assert res_flag.passed is False
    assert res_flag.routed_to_review is True
    assert res_flag.card is None
    assert any(i.code == "OUTDATED_CONTENT" and i.severity == "error" for i in res_flag.issues)

    # Case B: Source publishedAt older than patch_effective_date - grace_window_hours
    draft_old = _make_valid_four_courtyard_draft()
    draft_old["sources"][0]["publishedAt"] = "2026-11-28T10:00:00+08:00"
    res_old = validate_archetype_draft(draft_old, bundle, watermark, normalizer=normalizer)
    assert res_old.passed is False
    assert res_old.routed_to_review is True
    assert res_old.card is None
    assert any(i.code == "OUTDATED_CONTENT" for i in res_old.issues)

    # Case C: Within 12h grace window (2026-12-02T16:00 - 12h = 04:00) passes
    draft_grace = _make_valid_four_courtyard_draft()
    draft_grace["sources"][0]["publishedAt"] = "2026-12-02T08:00:00+08:00"
    res_grace = validate_archetype_draft(draft_grace, bundle, watermark, normalizer=normalizer)
    assert res_grace.passed is True

    # Case D: Manual or PRTS errata-rescanned source exempt from hard cutoff
    draft_manual = _make_valid_four_courtyard_draft()
    draft_manual["origin"] = "manual"
    draft_manual["sources"][0]["publishedAt"] = "2026-11-20T10:00:00+08:00"
    res_manual = validate_archetype_draft(draft_manual, bundle, watermark, normalizer=normalizer)
    assert res_manual.passed is True

    draft_errata = _make_valid_four_courtyard_draft()
    draft_errata["sources"][0]["publishedAt"] = "2026-11-20T10:00:00+08:00"
    draft_errata["sources"][0]["errataRescanned"] = True
    res_errata = validate_archetype_draft(draft_errata, bundle, watermark, normalizer=normalizer)
    assert res_errata.passed is True


# ---------------------------------------------------------------------------
# 4. Unresolved Entity Whitelist Enforcement
# ---------------------------------------------------------------------------


def test_unresolved_entity_rejected_and_never_written(
    bundle: dict[str, Any],
    watermark: WatermarkConfig,
    normalizer: EntityNormalizer,
) -> None:
    draft = _make_valid_four_courtyard_draft()
    draft["banConstraints"]["mustAliveBonds"].append("拉特兰")  # rotated out
    draft["terminalCarries"]["mainCarries"].append("胡编干员XYZ")

    res = validate_archetype_draft(draft, bundle, watermark, normalizer=normalizer)
    assert res.passed is False
    assert res.routed_to_review is True
    assert res.card is None
    unresolved = [i for i in res.issues if i.code == "UNRESOLVED_ENTITY"]
    assert len(unresolved) == 2


# ---------------------------------------------------------------------------
# 5. Transfer Equip Truth Check (8 Non-Transferable Bonds + Mismatch)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "non_transfer_bond",
    ["远见", "奇迹", "投资人", "助力", "调和", "协防干员", "独行", "绝技"],
)
def test_hallucinated_non_transferable_bond_rejected(
    bundle: dict[str, Any],
    watermark: WatermarkConfig,
    normalizer: EntityNormalizer,
    non_transfer_bond: str,
) -> None:
    draft = _make_valid_four_courtyard_draft()
    draft["transferAndRetrieval"]["transfers"] = [
        {
            "carrierCharId": "佩佩",
            "equipId": "变形同构体",
            "targetBondId": non_transfer_bond,
        }
    ]
    res = validate_archetype_draft(draft, bundle, watermark, normalizer=normalizer)
    assert res.passed is False
    assert res.routed_to_review is True
    assert any(i.code == "INVALID_TRANSFER_EQUIP" for i in res.issues)


def test_mismatched_transfer_equip_rejected_and_victoria_variants_allowed(
    bundle: dict[str, Any],
    watermark: WatermarkConfig,
    normalizer: EntityNormalizer,
) -> None:
    # Mismatched: 萨尔贡浓茶 (sargonShip) paired with 谢拉格 (kjeragShip)
    draft_bad = _make_valid_four_courtyard_draft()
    draft_bad["transferAndRetrieval"]["transfers"] = [
        {
            "carrierCharId": "佩佩",
            "equipId": "萨尔贡浓茶",
            "targetBondId": "谢拉格",
        }
    ]
    res_bad = validate_archetype_draft(draft_bad, bundle, watermark, normalizer=normalizer)
    assert res_bad.passed is False
    assert any(i.code == "INVALID_TRANSFER_EQUIP" for i in res_bad.issues)

    # Valid variant: 终极维式重锤 also gives victoriaShip
    draft_vic = _make_valid_four_courtyard_draft()
    draft_vic["transferAndRetrieval"]["transfers"] = [
        {
            "carrierCharId": "佩佩",
            "equipId": "终极维式重锤",
            "targetBondId": "维多利亚",
        }
    ]
    res_vic = validate_archetype_draft(draft_vic, bundle, watermark, normalizer=normalizer)
    assert res_vic.passed is True


# ---------------------------------------------------------------------------
# 6. First-Bond Retrieval Anchor Truth Check & 魔王 Empty-Set Self-Retrieval
# ---------------------------------------------------------------------------


def test_hallucinated_first_bond_retrieval_rejected(
    bundle: dict[str, Any],
    watermark: WatermarkConfig,
    normalizer: EntityNormalizer,
) -> None:
    # Classic LLM hallucination: 佩佩 has bondIds=['sargonShip', 'skillfulShip'] and is
    # transferred to kjeragShip; trying to retrieve 华法琳 (skillfulShip) or 初雪 (kjeragShip)
    # via 佩佩's first bond MUST fail because 佩佩's firstBondId is strictly 'sargonShip'.
    draft = _make_valid_four_courtyard_draft()
    draft["transferAndRetrieval"]["retrievalChains"] = [
        {
            "anchorCharId": "佩佩",
            "tool": "pager_module",
            "targetLevelL": 5,
            "targetCharIds": ["华法琳", "初雪"],
        }
    ]
    res = validate_archetype_draft(draft, bundle, watermark, normalizer=normalizer)
    assert res.passed is False
    assert res.routed_to_review is True
    first_bond_errors = [i for i in res.issues if i.code == "INVALID_RETRIEVAL_FIRST_BOND"]
    assert len(first_bond_errors) == 2

    # Tier violation: 角峰 (kjeragShip) retrieving tier-6 锏 at shop level L=4
    draft_tier = _make_valid_four_courtyard_draft()
    draft_tier["transferAndRetrieval"]["retrievalChains"] = [
        {
            "anchorCharId": "角峰",
            "tool": "comm_device",
            "targetLevelL": 4,
            "targetCharIds": ["锏"],
        }
    ]
    res_tier = validate_archetype_draft(draft_tier, bundle, watermark, normalizer=normalizer)
    assert res_tier.passed is False
    assert any(i.code == "INVALID_RETRIEVAL_TIER" for i in res_tier.issues)


def test_cetsyr_empty_set_self_retrieval_allowed_only_for_comm_device(
    bundle: dict[str, Any],
    watermark: WatermarkConfig,
    normalizer: EntityNormalizer,
) -> None:
    # 魔王 (char_4134_cetsyr, tier=6, firstBondId='maniShip') has empty candidate pool
    # -> comm_device self-retrieval MUST pass even at targetLevelL=5 (< tier 6) or 6!
    for level in (5, 6):
        draft = _make_valid_four_courtyard_draft()
        draft["transferAndRetrieval"]["retrievalChains"] = [
            {
                "anchorCharId": "魔王",
                "tool": "comm_device",
                "targetLevelL": level,
                "targetCharIds": ["魔王"],
                "note": "调和候选集为空，简易通讯机100%回退返回魔王同名卡",
            }
        ]
        res = validate_archetype_draft(draft, bundle, watermark, normalizer=normalizer)
        assert res.passed is True, f"Expected 魔王 comm_device self-retrieval to pass at L={level}: {res.issues}"

    # Using pager_module for self-retrieval on 魔王 must still be rejected
    draft_pager = _make_valid_four_courtyard_draft()
    draft_pager["transferAndRetrieval"]["retrievalChains"] = [
        {
            "anchorCharId": "魔王",
            "tool": "pager_module",
            "targetLevelL": 6,
            "targetCharIds": ["魔王"],
        }
    ]
    res_pager = validate_archetype_draft(draft_pager, bundle, watermark, normalizer=normalizer)
    assert res_pager.passed is False
    assert any(i.code == "INVALID_RETRIEVAL_CHAIN" for i in res_pager.issues)

    # Non-empty pool anchor (角峰) cannot self-retrieve with comm_device
    draft_nonempty = _make_valid_four_courtyard_draft()
    draft_nonempty["transferAndRetrieval"]["retrievalChains"] = [
        {
            "anchorCharId": "角峰",
            "tool": "comm_device",
            "targetLevelL": 5,
            "targetCharIds": ["角峰"],
        }
    ]
    res_ne = validate_archetype_draft(draft_nonempty, bundle, watermark, normalizer=normalizer)
    assert res_ne.passed is False
    assert any(i.code == "INVALID_RETRIEVAL_CHAIN" for i in res_ne.issues)


# ---------------------------------------------------------------------------
# 7. Single-Core Implicit Ban Trap Detection (冻河 -> ursusShip)
# ---------------------------------------------------------------------------


def test_single_core_implicit_ban_trap_detected_and_auto_enriched(
    bundle: dict[str, Any],
    watermark: WatermarkConfig,
    normalizer: EntityNormalizer,
) -> None:
    draft = {
        "archetypeId": "arch_kjerag_swift_machinegun",
        "title": "迅捷雪猎冻河机关枪",
        "origin": "agent_synthesized",
        "verificationStatus": "verified",  # should be downgraded to theorycrafted!
        "meta": {
            "confidence": 0.85,
            "freshnessWeight": 1.0,
            "status": "active",
            "applicableModes": ["mode_multi_hard"],
        },
        "banConstraints": {
            # Deliberately omitted 'ursusShip' even though 冻河 is single-core ursusShip!
            "mustAliveBonds": ["谢拉格", "迅捷"],
            "mustAliveUnits": ["雪猎", "冻河"],
            "favorableBans": ["伊比利亚"],
            "pivotTargets": [],
        },
        "startupAndEconomy": {
            "recommendedStrategies": ["雪域礼赠"],
            "recommendedDiyUnits": [],
            "earlyTransition": "雪猎+青枳稳血",
            "levelingRhythm": "速5本找冻河",
        },
        "stackingEngine": {
            "primaryBonds": ["谢拉格", "迅捷"],
            "secondaryBonds": ["乌萨斯"],
            "coreUnits": [
                {"charId": "雪猎", "preferRank": "elite", "role": "stacker"},
                {"charId": "冻河", "preferRank": "elite", "role": "stacker"},
            ],
            "positionTopology": [],
        },
        "transferAndRetrieval": {
            "transfers": [],
            "retrievalChains": [],
            "keyFusions": [],
        },
        "terminalCarries": {
            "mainCarries": ["雪猎", "冻河"],
            "subCarries": [],
            "substitutes": {},
            "requires9PopDoc": False,
        },
        "pitfallsAndCounters": {
            "pitfalls": ["需局外切换冻河2技能"],
            "bossCounters": [],
        },
        "sources": [
            {
                "platform": "agent_synthesis",
                "author": "strategist",
                "title": "理论推演草稿",
                "url": "",
                "publishedAt": "2026-12-08T12:00:00+08:00",
            }
        ],
    }

    res = validate_archetype_draft(draft, bundle, watermark, normalizer=normalizer)
    assert res.passed is True
    assert res.card is not None

    # Implicit core-bond trap caught & ursusShip auto-added to mustAliveBonds
    assert any(
        i.code == "MISSING_IMPLICIT_CORE_BOND" and "ursusShip" in i.message
        for i in res.issues
    )
    assert "ursusShip" in res.card["banConstraints"]["mustAliveBonds"]

    # Governance guard: agent_synthesized cannot be auto-verified
    assert any(i.code == "GOVERNANCE_STATUS_DOWNGRADED" for i in res.issues)
    assert res.card["verificationStatus"] == "theorycrafted"

    # Confidence adjusted downward due to warnings (2 warnings: 0.85 -> 0.69)
    assert res.card["meta"]["confidence"] < 0.85


def test_multi_core_unit_and_same_tier_retrieval_rules(
    bundle: dict[str, Any],
    watermark: WatermarkConfig,
    normalizer: EntityNormalizer,
) -> None:
    # Multi-core 锏 ([kazimierzShip, kjeragShip, lethaniaShip]) covered by kjeragShip -> no warning
    draft_cov = _make_valid_four_courtyard_draft()
    draft_cov["banConstraints"]["mustAliveUnits"].append("锏")
    res_cov = validate_archetype_draft(draft_cov, bundle, watermark, normalizer=normalizer)
    assert res_cov.passed is True
    assert not any(i.code == "MISSING_IMPLICIT_CORE_BOND" for i in res_cov.issues)

    # Multi-core 锏 with none of its 3 core bonds in mustAliveBonds -> warning only, does not force all 3
    draft_uncov = _make_valid_four_courtyard_draft()
    draft_uncov["banConstraints"]["mustAliveBonds"] = ["sargonShip", "skillfulShip"]
    draft_uncov["banConstraints"]["mustAliveUnits"] = ["佩佩", "锏"]
    res_uncov = validate_archetype_draft(draft_uncov, bundle, watermark, normalizer=normalizer)
    assert res_uncov.passed is True
    assert any(i.code == "MISSING_IMPLICIT_CORE_BOND" for i in res_uncov.issues)
    assert res_uncov.card is not None
    assert "kjeragShip" not in res_uncov.card["banConstraints"]["mustAliveBonds"]

    # Same-tier tool (beacon): tier 5 -> tier 5 passes, tier 5 -> tier 6 fails
    draft_same = _make_valid_four_courtyard_draft()
    draft_same["transferAndRetrieval"]["retrievalChains"] = [
        {
            "anchorCharId": "佩佩",
            "tool": "beacon",
            "targetLevelL": 5,
            "targetCharIds": ["凛御银灰"],
        }
    ]
    assert validate_archetype_draft(draft_same, bundle, watermark, normalizer=normalizer).passed is True

    draft_diff = _make_valid_four_courtyard_draft()
    draft_diff["transferAndRetrieval"]["retrievalChains"] = [
        {
            "anchorCharId": "佩佩",
            "tool": "beacon",
            "targetLevelL": 6,
            "targetCharIds": ["锏"],
        }
    ]
    res_diff = validate_archetype_draft(draft_diff, bundle, watermark, normalizer=normalizer)
    assert res_diff.passed is False
    assert any(i.code == "INVALID_RETRIEVAL_TIER" for i in res_diff.issues)


# ---------------------------------------------------------------------------
# 8. Review-Queue Persistence
# ---------------------------------------------------------------------------


def test_save_to_review_queue_persists_structured_payload(
    bundle: dict[str, Any],
    watermark: WatermarkConfig,
    normalizer: EntityNormalizer,
    tmp_path: Path,
) -> None:
    draft = _make_valid_four_courtyard_draft()
    draft["banConstraints"]["mustAliveBonds"].append("不存在盟约")
    res = validate_archetype_draft(draft, bundle, watermark, normalizer=normalizer)
    assert res.passed is False

    saved_path = save_to_review_queue(res, draft, tmp_path / "review_queue")
    assert saved_path.exists()
    data = json.loads(saved_path.read_text(encoding="utf-8"))
    assert data["savedAt"]
    assert data["result"]["passed"] is False
    assert data["result"]["routed_to_review"] is True
    assert any(i["code"] == "UNRESOLVED_ENTITY" for i in data["result"]["issues"])
    assert data["rawDraft"]["archetypeId"] == draft["archetypeId"]


# ---------------------------------------------------------------------------
# 9. Multi-Source Fusion with ConflictNote & Deterministic File Output
# ---------------------------------------------------------------------------


def test_merge_archetype_cards_fuses_sources_and_records_conflict_notes(
    bundle: dict[str, Any],
    watermark: WatermarkConfig,
    normalizer: EntityNormalizer,
    tmp_path: Path,
) -> None:
    draft_a = _make_valid_four_courtyard_draft()
    # Newer, higher confidence -> becomes primary
    draft_a["meta"]["confidence"] = 0.92
    draft_a["sources"][0]["publishedAt"] = "2026-12-10T12:00:00+08:00"
    draft_a["banConstraints"]["favorableBans"] = ["伊比利亚"]
    draft_a["banConstraints"]["pivotTargets"] = ["arch_pivot_1"]
    draft_a["pitfallsAndCounters"]["pitfalls"] = ["白华法琳配双阿米娅勿盲目合金"]

    draft_b = copy.deepcopy(_make_valid_four_courtyard_draft())
    draft_b["meta"]["confidence"] = 0.80
    draft_b["sources"] = [
        {
            "platform": "nga",
            "author": "测试作者B",
            "title": "NGA 四合院节奏实测",
            "url": "https://bbs.nga.cn/read.php?tid=999999",
            "publishedAt": "2026-12-05T10:00:00+08:00",
        }
    ]
    # Deliberate key disagreements: strategy, preferRank on 华法琳, levelingRhythm
    draft_b["startupAndEconomy"]["recommendedStrategies"] = ["众志合一"]
    draft_b["startupAndEconomy"]["levelingRhythm"] = "卡4本寻呼找齐华法琳再上5本"
    draft_b["stackingEngine"]["coreUnits"][2]["preferRank"] = "elite"
    draft_b["banConstraints"]["favorableBans"] = ["阿戈尔"]
    draft_b["banConstraints"]["pivotTargets"] = ["arch_pivot_2"]
    draft_b["pitfallsAndCounters"]["pitfalls"] = ["佩佩前银灰后防错位"]

    res_a = validate_archetype_draft(draft_a, bundle, watermark, normalizer=normalizer)
    res_b = validate_archetype_draft(draft_b, bundle, watermark, normalizer=normalizer)
    assert res_a.passed and res_a.card is not None
    assert res_b.passed and res_b.card is not None

    merged_list = merge_archetype_cards(
        [res_b.card, res_a.card],
        patch_effective_date=watermark.patch_effective_date,
    )
    assert len(merged_list) == 1
    merged = merged_list[0]

    # Primary (newer + higher confidence) wins scalar rhythm & preferRank
    assert merged["startupAndEconomy"]["levelingRhythm"] == "速5本找四合院核心"
    warf_core = next(
        u for u in merged["stackingEngine"]["coreUnits"] if u["charId"] == "char_171_bldsk"
    )
    assert warf_core["preferRank"] == "normal"

    # Set-unions preserved
    assert set(merged["banConstraints"]["favorableBans"]) == {"iberiaShip", "egirShip"}
    assert set(merged["banConstraints"]["pivotTargets"]) == {"arch_pivot_1", "arch_pivot_2"}
    assert set(merged["pitfallsAndCounters"]["pitfalls"]) == {
        "白华法琳配双阿米娅勿盲目合金",
        "佩佩前银灰后防错位",
    }
    assert set(merged["startupAndEconomy"]["recommendedStrategies"]) == {
        "band_pepe",
        "band_takecare",
        "band_amiya",
    }

    # Explicit conflict notes recorded on merged sources
    assert len(merged["sources"]) == 2
    for src in merged["sources"]:
        note = src.get("conflictNote", "")
        assert "推荐策略分歧" in note
        assert "char_171_bldsk" in note
        assert "升本节奏分歧" in note

    # Deterministic UTF-8 persistence
    written = write_archetype_cards(merged_list, tmp_path / "archetypes")
    assert len(written) == 1
    assert written[0].name == "arch_sargon_skillful_courtyard.json"
    reloaded = json.loads(written[0].read_text(encoding="utf-8"))
    assert reloaded == merged
