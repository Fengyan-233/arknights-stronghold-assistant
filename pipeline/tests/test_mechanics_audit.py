"""Deterministic unit mechanics truth, pure bond-only title, and conflict audit tests."""

from __future__ import annotations

import copy
import json
from typing import Any

import pytest
import yaml

from weishu_pipeline.extractors.llm_deepseek import build_controlled_vocab_prompt, build_l2_messages
from weishu_pipeline.m3_models import RawGuideItem, load_watermark_config
from weishu_pipeline.mechanics_truth import (
    CHAR_AMIYA,
    CHAR_LISA,
    CHAR_MON3TR,
    CHAR_PEPE,
    CHAR_QIUBAI,
    CHAR_SARIA,
    CHAR_SVASH2,
    CHAR_WARFARIN,
    audit_archetype_mechanics,
    audit_heuristic_mechanics,
    audit_mechanics_conflicts,
    build_unit_mechanics_index,
    generate_unit_mechanics_truth_md,
    validate_pure_bond_title,
)
from weishu_pipeline.paths import ARCHETYPES_DIR, DIST_DIR, HEURISTICS_PATH, KNOWLEDGE_DIR
from weishu_pipeline.validators.anti_hallucination import validate_archetype_draft, validate_heuristics_list
from weishu_pipeline.validators.normalizer import EntityNormalizer


@pytest.fixture(scope="module")
def bundle() -> dict[str, Any]:
    path = DIST_DIR / "bundle.json"
    assert path.exists(), f"Missing bundle: {path}"
    return json.loads(path.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def all_21_archetypes() -> list[dict[str, Any]]:
    season_dir = ARCHETYPES_DIR / "act3autochess"
    files = sorted(season_dir.glob("*.json"))
    assert len(files) == 21
    return [json.loads(p.read_text(encoding="utf-8")) for p in files]


@pytest.fixture(scope="module")
def all_heuristics() -> list[dict[str, Any]]:
    raw = yaml.safe_load(HEURISTICS_PATH.read_text(encoding="utf-8")) or {}
    items = raw.get("heuristics") or []
    assert len(items) >= 28
    return items


def test_unit_mechanics_truth_classifications_for_key_operators(bundle: dict[str, Any]) -> None:
    index = build_unit_mechanics_index(bundle)
    assert len(index) == 144

    # 仇白: ON_GAIN only, NO continuous cap -> cannot receive cap_mult or Amiya pierce natively!
    qiubai = index[CHAR_QIUBAI]
    assert qiubai.trigger_timing == "ON_GAIN"
    assert qiubai.can_receive_cap_mult is False
    assert qiubai.can_receive_amiya_pierce is False
    assert qiubai.can_be_copied_by_saria is False
    assert qiubai.can_be_triggered_by_lisa is True
    assert qiubai.first_bond_id == "yanShip"

    # 佩佩: BATTLE_CONTINUOUS dual cap (self + back_1) -> CAN receive cap_mult & Amiya pierce!
    pepe = index[CHAR_PEPE]
    assert pepe.trigger_timing == "BATTLE_CONTINUOUS"
    assert pepe.can_receive_cap_mult is True
    assert pepe.can_receive_amiya_pierce is True
    assert pepe.can_be_copied_by_saria is False
    assert "back_1" in pepe.direction_masks
    assert pepe.normal_base_caps == (9.0, 9.0)
    assert pepe.elite_base_caps == (18.0, 18.0)

    # 凛御银灰: CAP_MOD self + front_1
    svash = index[CHAR_SVASH2]
    assert svash.trigger_timing == "CAP_MOD"
    assert svash.can_receive_cap_mult is False
    assert set(svash.direction_masks) == {"self", "front_1"}
    assert set(svash.filter_bond_ids) == {"kjeragShip", "skillfulShip"}

    # 华法琳: GRANT front_1
    warf = index[CHAR_WARFARIN]
    assert warf.trigger_timing == "GRANT"
    assert warf.direction_masks == ("front_1",)

    # 塞雷娅: copies PREP_END only; 風絮/夕/引星棘刺/涤火杰西卡/W/可露希尔/棘刺/旅骨/帕拉斯/隐德来希/安洁莉娜 are PREP_END
    saria = index[CHAR_SARIA]
    assert saria.can_be_copied_by_saria is False
    for prep_end_id in (
        "char_4222_taraxa",  # 风絮
        "char_2015_dusk",    # 夕
        "char_1039_thorn2",  # 引星棘刺
        "char_1034_jesca2",  # 涤火杰西卡
        "char_113_cqbw",     # W
        "char_4228_closur",  # 可露希尔
        "char_293_thorns",   # 棘刺
        "char_4232_hbound",  # 旅骨
        "char_485_pallas",   # 帕拉斯
        "char_4010_etlchi",  # 隐德来希
        "char_291_aglina",   # 安洁莉娜
    ):
        assert index[prep_end_id].can_be_copied_by_saria is True, f"{prep_end_id} should be Saria-copyable"
        assert index[prep_end_id].can_receive_cap_mult is False, f"{prep_end_id} has no battle cap"

    # Non-PREP_END units MUST NOT be Saria-copyable
    for non_saria_id in (
        CHAR_LISA,           # 铃兰 (<进入休整期时>)
        "char_332_archet",   # 空弦 (<进入休整期时>)
        "char_488_buildr",   # 青枳 (<进入休整期时>)
        "char_143_ghost",    # 幽灵鲨 (<战斗中>)
        "char_4016_kazema",  # 风丸 (<战斗中>)
        "char_174_slbell",   # 初雪 (<战斗中>)
        "char_4098_vvana",   # 薇薇安娜 (cap_add)
        CHAR_QIUBAI,         # 仇白 (<获得时>)
    ):
        assert index[non_saria_id].can_be_copied_by_saria is False, f"{non_saria_id} must NOT be Saria-copyable"

    # 铃兰: triggers ON_GAIN (<获得时>) on front_1 (normal) / front_2 (elite)
    assert index[CHAR_LISA].works_on_bench is False
    assert "身前两格" in index[CHAR_LISA].stacking_subject_note
    assert index["char_346_aosta"].can_be_triggered_by_lisa is True
    assert index["char_4211_snhunt"].can_be_triggered_by_lisa is True
    assert index["char_4211_snhunt"].can_receive_cap_mult is False

    # 云迹 & 淬羽赫默 do NOT work on bench; 老鲤 DOES work on bench and firstBondId is investShip
    assert index["char_4165_ctrail"].works_on_bench is False
    assert index["char_4165_ctrail"].can_receive_cap_mult is True
    assert index["char_1031_slent2"].works_on_bench is False
    assert index["char_322_lmlee"].works_on_bench is True
    assert index["char_322_lmlee"].first_bond_id == "investShip"


def test_unit_mechanics_truth_md_generated_and_up_to_date(bundle: dict[str, Any]) -> None:
    md_path = KNOWLEDGE_DIR / "unit_mechanics_truth.md"
    assert md_path.exists(), f"Missing generated truth reference: {md_path}"
    content = md_path.read_text(encoding="utf-8")
    expected = generate_unit_mechanics_truth_md(bundle)
    assert content == expected
    assert "char_4082_qiubai" in content
    assert "char_1045_svash2" in content
    assert "char_4058_pepe" in content
    assert "char_171_bldsk" in content
    assert "身前两格" in content


def test_all_21_archetypes_pure_bond_only_unique_titles(
    bundle: dict[str, Any],
    all_21_archetypes: list[dict[str, Any]],
) -> None:
    valid_bond_names = {b["name"] for b in bundle["bonds"]}
    titles: list[str] = []
    forbidden_flavor_words = (
        "搏命",
        "灼燃",
        "稳血",
        "轮椅",
        "双户口",
        "机关枪",
        "吞噬",
        "永控",
        "叠层流",
        "倒转流",
        "四合院",
        "兜底",
        "速攻",
        "法爆",
        "控场",
        "群叠",
        "防Ban",
        "流",
    )
    for card in all_21_archetypes:
        title = card["title"]
        err = validate_pure_bond_title(title, valid_bond_names)
        assert err is None, f"{card['archetypeId']} invalid title {title!r}: {err}"
        for bad in forbidden_flavor_words:
            assert bad not in title, f"{card['archetypeId']} title {title!r} contains flavor word {bad!r}"
        titles.append(title)

    assert len(titles) == 21
    assert len(set(titles)) == 21, f"Duplicate archetype titles found: {titles}"


def test_all_21_archetypes_and_heuristics_pass_mechanics_audit_with_zero_errors(
    bundle: dict[str, Any],
    all_21_archetypes: list[dict[str, Any]],
    all_heuristics: list[dict[str, Any]],
) -> None:
    conflicts = audit_mechanics_conflicts(bundle, all_21_archetypes, all_heuristics)
    assert conflicts == [], "Mechanics conflicts found:\n" + "\n".join(conflicts)


def test_svash2_qiubai_pepe_warfarin_mechanics_enforcement(bundle: dict[str, Any]) -> None:
    """Critical user-reported rule:
    - 凛御银灰 -> 仇白 (NO 华法琳) MUST BE FLAGGED as an error!
    - 凛御银灰 -> 佩佩 (with 仇白 behind 佩佩) MUST PASS!
    - 凛御银灰 -> 仇白 (WITH 华法琳 granting battle garrison) MUST PASS!
    """
    base_card = {
        "archetypeId": "test_yan_kjerag",
        "title": "炎 · 谢拉格 · 灵巧",
        "stackingEngine": {
            "primaryBonds": ["yanShip", "kjeragShip"],
            "secondaryBonds": ["skillfulShip"],
            "coreUnits": [],
            "positionTopology": [],
        },
        "transferAndRetrieval": {"transfers": [], "retrievalChains": [], "keyFusions": []},
    }

    # Case 1: 凛御银灰 -> 原生仇白 WITHOUT 华法琳 => MUST FAIL
    bad_card = copy.deepcopy(base_card)
    bad_card["stackingEngine"]["positionTopology"] = [
        {"fromCharId": CHAR_SVASH2, "toCharId": CHAR_QIUBAI, "relation": "front_of"},
    ]
    bad_errs = audit_archetype_mechanics(bad_card, bundle)
    assert any("CAP_MULT_ON_NON_CONTINUOUS" in e for e in bad_errs), f"Expected cap_mult error, got: {bad_errs}"

    # Case 2: 凛御银灰 -> 佩佩 (仇白 behind 佩佩) => MUST PASS
    pepe_card = copy.deepcopy(base_card)
    pepe_card["stackingEngine"]["positionTopology"] = [
        {"fromCharId": CHAR_SVASH2, "toCharId": CHAR_PEPE, "relation": "front_of"},
        {"fromCharId": CHAR_PEPE, "toCharId": CHAR_QIUBAI, "relation": "back_of"},
    ]
    assert audit_archetype_mechanics(pepe_card, bundle) == []

    # Case 3: 凛御银灰 -> 仇白 WITH 华法琳 granting battle garrison => MUST PASS
    warfarin_card = copy.deepcopy(base_card)
    warfarin_card["stackingEngine"]["positionTopology"] = [
        {"fromCharId": CHAR_WARFARIN, "toCharId": CHAR_QIUBAI, "relation": "front_of"},
        {"fromCharId": CHAR_SVASH2, "toCharId": CHAR_QIUBAI, "relation": "front_of"},
        {"fromCharId": CHAR_AMIYA, "toCharId": CHAR_QIUBAI, "relation": "front_of"},
    ]
    assert audit_archetype_mechanics(warfarin_card, bundle) == []

    # Heuristic-level check: claiming 银灰 -> 仇白 without 华法琳 MUST FAIL
    bad_h = {
        "id": "h_bad_svash_qiubai",
        "category": "borrowed_stacker",
        "title": "银灰对准仇白叠层",
        "summary": "让凛御银灰站仇白身后放大上限。",
        "detail": "直接让凛御银灰站仇白身后吃+150%叠层上限。",
        "requiredAliveUnits": [CHAR_SVASH2, CHAR_QIUBAI],
        "requiredAliveBonds": ["yanShip", "kjeragShip"],
        "relatedUnitIds": [CHAR_SVASH2, CHAR_QIUBAI],
        "relatedBondIds": ["yanShip", "kjeragShip"],
        "applicableArchetypeIds": [],
        "stage": "mid",
        "origin": "manual",
        "verified": False,
    }
    h_errs = audit_heuristic_mechanics(bad_h, bundle)
    assert any("SVASH2_DIRECT_QIUBAI_WITHOUT_WARFARIN" in e for e in h_errs)


def test_saria_mon3tr_amiya_and_title_rejection_in_l3_validator(bundle: dict[str, Any]) -> None:
    watermark = load_watermark_config()
    normalizer = EntityNormalizer.from_bundle(bundle)

    seed = json.loads((ARCHETYPES_DIR / "act3autochess" / "yan_kjerag_dual_cap.json").read_text(encoding="utf-8"))

    # 1. Flavor-word title rejected by L3 validator
    bad_title = copy.deepcopy(seed)
    bad_title["title"] = "炎谢双核高上限叠层流"
    res_t = validate_archetype_draft(bad_title, bundle, watermark, normalizer=normalizer)
    assert res_t.passed is False
    assert any(i.code == "TITLE_NOT_BOND_ONLY" for i in res_t.issues)

    # 2. 塞雷娅 -> 铃兰 rejected by L3 validator
    bad_saria = copy.deepcopy(seed)
    bad_saria["stackingEngine"]["positionTopology"].append(
        {"fromCharId": CHAR_SARIA, "toCharId": CHAR_LISA, "relation": "front_of"}
    )
    res_s = validate_archetype_draft(bad_saria, bundle, watermark, normalizer=normalizer)
    assert res_s.passed is False
    assert any(i.code == "MECHANICS_CONFLICT" and "SARIA_INVALID_TARGET" in i.message for i in res_s.issues)

    # 3. Mon3tr -> 引星棘刺 (PREP_END) without 华法琳 rejected by L3 validator
    bad_mon3tr = copy.deepcopy(seed)
    bad_mon3tr["stackingEngine"]["positionTopology"].append(
        {"fromCharId": CHAR_MON3TR, "toCharId": "char_1039_thorn2", "relation": "around_8"}
    )
    res_m = validate_archetype_draft(bad_mon3tr, bundle, watermark, normalizer=normalizer)
    assert res_m.passed is False
    assert any(i.code == "MECHANICS_CONFLICT" and "CAP_MULT_ON_NON_CONTINUOUS" in i.message for i in res_m.issues)

    # 4. Heuristic hallucination (云迹 on bench) rejected by validate_heuristics_list
    bad_heuristics = [
        {
            "id": "h_bad_ctrail",
            "category": "borrowed_stacker",
            "title": "云迹整备区自动叠层",
            "summary": "云迹在整备区即可触发奇迹叠层。",
            "detail": "放整备区就能自动叠层，不要上场。",
            "requiredAliveUnits": ["char_4165_ctrail"],
            "requiredAliveBonds": ["skillfulShip", "miraShip"],
            "relatedUnitIds": ["char_4165_ctrail"],
            "relatedBondIds": ["skillfulShip", "miraShip"],
            "applicableArchetypeIds": [],
            "stage": "mid",
            "origin": "community_extracted",
            "verified": False,
        }
    ]
    valid_h, issues_h = validate_heuristics_list(bad_heuristics, bundle, normalizer=normalizer)
    assert valid_h == []
    assert any(i.code == "MECHANICS_CONFLICT" and "CTRAIL_BENCH_HALLUCINATION" in i.message for i in issues_h)


def test_l2_prompt_injects_bond_only_title_rule_and_mechanics_truth(bundle: dict[str, Any]) -> None:
    watermark = load_watermark_config()
    vocab = build_controlled_vocab_prompt(bundle)
    assert "关键干员机制真值" in vocab
    assert "char_4082_qiubai" in vocab
    assert "capMult=False" in vocab

    item = RawGuideItem(
        platform="bilibili",
        source_id="BV1test",
        url="https://www.bilibili.com/video/BV1test",
        title="炎谢实测",
        author="tester",
        published_at="2026-12-10T12:00:00+08:00",
        text_body="测试正文",
    )
    msgs = build_l2_messages(item, watermark, vocab)
    sys_prompt = msgs[0]["content"]
    assert "纯盟约名" in sys_prompt
    assert "炎 · 谢拉格 · 灵巧" in sys_prompt
    assert "关键干员机制真值" in sys_prompt
