"""Data integrity and schema compliance tests for Stronghold Protocol bundle."""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

import pytest

from weishu_pipeline.m3_models import load_watermark_config
from weishu_pipeline.paths import ARCHETYPES_DIR, DIST_DIR, OVERRIDES_DIR, SNAPSHOTS_DIR
from weishu_pipeline.sync_gamedata import detect_latest_version, parse_data_version
from weishu_pipeline.validators.anti_hallucination import validate_archetype_draft
from weishu_pipeline.validators.normalizer import EntityNormalizer, load_slang_dict


@pytest.fixture(scope="module")
def bundle() -> dict:
    path = DIST_DIR / "bundle.json"
    assert path.exists(), f"Missing generated bundle: {path}"
    return json.loads(path.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def manifest() -> dict:
    path = DIST_DIR / "manifest.json"
    assert path.exists(), f"Missing generated manifest: {path}"
    return json.loads(path.read_text(encoding="utf-8"))


def test_snapshot_archived_and_offline_reproducible() -> None:
    snap_dirs = [p for p in SNAPSHOTS_DIR.iterdir() if p.is_dir() and (p / "meta.json").exists()]
    assert snap_dirs, "At least one archived snapshot directory must exist"
    latest = snap_dirs[0]
    for required in ("meta.json", "stronghold_raw.json", "characters_subset.json"):
        assert (latest / required).exists(), f"Missing {required} in snapshot {latest}"
    meta = json.loads((latest / "meta.json").read_text(encoding="utf-8"))
    assert meta["activityId"] == "act3autochess"
    assert meta["versionId"].startswith("V3_")
    assert meta["gameDataVersion"].startswith("VersionControl:")


def test_overrides_files_present() -> None:
    for fn in ("ban_rules.yaml", "mechanics_overrides.yaml", "slang_dict.json"):
        assert (OVERRIDES_DIR / fn).exists(), f"Missing override file: {fn}"


def test_manifest_and_sha256_integrity(bundle: dict, manifest: dict) -> None:
    bundle_bytes = (DIST_DIR / "bundle.json").read_bytes()
    actual_sha256 = hashlib.sha256(bundle_bytes).hexdigest()
    assert manifest["sha256"] == actual_sha256
    for field in (
        "schemaVersion",
        "bundleVersion",
        "gameDataVersion",
        "dataVersion",
        "seasonId",
        "patchVersion",
        "patchEffectiveDate",
        "generatedAt",
        "sha256",
    ):
        assert manifest.get(field), f"Manifest field {field} must be non-empty"
    assert bundle["manifest"]["seasonId"] == manifest["seasonId"]
    assert bundle["manifest"]["patchVersion"] == manifest["patchVersion"]


def test_top_level_schema_and_mechanics_config(bundle: dict) -> None:
    for key in (
        "manifest",
        "modes",
        "bonds",
        "units",
        "equips",
        "strategies",
        "archetypes",
        "transitionModules",
        "mechanicsConfig",
    ):
        assert key in bundle, f"Missing top-level bundle key: {key}"
    assert isinstance(bundle["archetypes"], list)
    assert isinstance(bundle["transitionModules"], list)
    mc = bundle["mechanicsConfig"]
    assert mc["multiCapMultMode"] in ("additive_in_bucket", "multiplicative_chain")
    assert mc["capRemainderMode"] in ("truncate_to_cap", "allow_overflow", "strict_floor")
    assert isinstance(mc["warfarinMixedCapShared"], bool)
    assert mc["pepeBackAmiyaTarget"] in ("pepe", "back_unit")
    assert mc["retrievalSamplingWeight"] in ("uniform", "remaining_copies")


def test_all_26_bonds_complete_and_clean(bundle: dict) -> None:
    bonds = bundle["bonds"]
    assert len(bonds) == 26
    cats = {"core": 0, "sub_combat": 0, "sub_bench": 0, "special": 0}
    immune_ids = set()
    transfer_count = 0

    for b in bonds:
        assert b["bondId"]
        assert b["name"]
        assert b["category"] in cats
        cats[b["category"]] += 1
        assert b["activeType"] in ("BATTLE", "ALL")
        assert len(b["activeCounts"]) >= 1
        assert b["descRendered"]
        assert not re.search(r"\{\d|<[@$/]", b["descRendered"]), (
            f"Unresolved placeholder/tag in bond {b['bondId']}: {b['descRendered']}"
        )
        assert isinstance(b["buffBlackboard"], dict)
        if b["immuneToBan"]:
            immune_ids.add(b["bondId"])
        if b.get("transferEquipId"):
            transfer_count += 1

    assert cats == {"core": 10, "sub_combat": 9, "sub_bench": 3, "special": 4}
    assert immune_ids == {"emptyShip", "soloShip", "suntShip", "maniShip"}
    assert transfer_count == 18

    by_id = {b["bondId"]: b for b in bonds}
    assert by_id["yanShip"]["buffBlackboard"]["atk_base"] == pytest.approx(0.23)
    assert by_id["yanShip"]["buffBlackboard"]["atk_per_stack"] == pytest.approx(0.009)
    assert by_id["kjeragShip"]["activeCounts"] == [3, 6]
    assert by_id["suntShip"]["noSelect"] is True
    assert by_id["maniShip"]["noStack"] is True


def test_units_counts_and_invariants(bundle: dict) -> None:
    units = bundle["units"]
    bond_ids_set = {b["bondId"] for b in bundle["bonds"]}
    assert len(units) == 156  # 142 visible operators + 2 hidden special + 12 DIY slots
    visible_non_hidden = [u for u in units if not u["isHidden"]]
    assert len(visible_non_hidden) == 154
    real_ops = [u for u in units if not u["isDiySlot"]]
    assert len(real_ops) == 144  # 142 visible + 2 hidden policy units
    diy_slots = [u for u in units if u["isDiySlot"]]
    assert len(diy_slots) == 12

    for u in real_ops:
        assert u["chessId"]
        assert u["charId"]
        assert u["name"]
        assert 1 <= u["tier"] <= 6
        assert len(u["bondIds"]) >= 1
        assert u["firstBondId"] == u["bondIds"][0]
        for bid in u["bondIds"]:
            assert bid in bond_ids_set
        assert u["baseStats"]["atk"] > 0
        assert u["baseStats"]["maxHp"] > 0
        assert u["baseStats"]["baseAttackTime"] > 0
        assert u["baseStats"]["damageType"] in ("PHYS", "ARTS", "TRUE", "ELEMENTAL")


def test_nine_key_operators_exact_extraction(bundle: dict) -> None:
    by_name = {u["name"]: u for u in bundle["units"]}

    # 1. 佩佩 (5阶 萨尔贡/灵巧, normal 49_a + 237_a 独立 1/9, elite 2/18)
    pepe = by_name["佩佩"]
    assert pepe["charId"] == "char_4058_pepe"
    assert pepe["tier"] == 5
    assert pepe["bondIds"] == ["sargonShip", "skillfulShip"]
    assert pepe["firstBondId"] == "sargonShip"
    pn = {g["garrisonId"]: g for g in pepe["garrisons"]["normal"]}
    pe = {g["garrisonId"]: g for g in pepe["garrisons"]["elite"]}
    assert pn["garrison_49_a"]["kind"] == "bond_self"
    assert pn["garrison_49_a"]["baseDelta"] == 1
    assert pn["garrison_49_a"]["baseCap"] == 9
    assert pn["garrison_49_a"]["directionMasks"] == ["self"]
    assert pn["garrison_237_a"]["kind"] == "bond_allinrange"
    assert pn["garrison_237_a"]["baseDelta"] == 1
    assert pn["garrison_237_a"]["baseCap"] == 9
    assert pn["garrison_237_a"]["directionMasks"] == ["back_1"]
    assert pe["garrison_49_b"]["baseDelta"] == 2 and pe["garrison_49_b"]["baseCap"] == 18
    assert pe["garrison_237_b"]["baseDelta"] == 2 and pe["garrison_237_b"]["baseCap"] == 18

    # 2. 凛御银灰 (5阶 谢拉格/灵巧/投资人, V3_1_1 自身及身前一格 +75%/+150%)
    svash = by_name["凛御银灰"]
    assert svash["charId"] == "char_1045_svash2"
    assert svash["tier"] == 5
    assert svash["bondIds"] == ["kjeragShip", "skillfulShip", "investShip"]
    assert svash["firstBondId"] == "kjeragShip"
    sn = svash["garrisons"]["normal"][0]
    se = svash["garrisons"]["elite"][0]
    assert sn["kind"] == "cap_mult"
    assert sn["maxFactor"] == pytest.approx(0.75)
    assert sn["directionMasks"] == ["self", "front_1"]
    assert sn["filterBondIds"] == ["kjeragShip", "skillfulShip"]
    assert se["kind"] == "cap_mult"
    assert se["maxFactor"] == pytest.approx(1.5)
    assert se["directionMasks"] == ["self", "front_1"]

    # 3. 华法琳 (4阶 灵巧/聚合, 赋予身前一格 garrison_143_a/b, 1/7 -> 2/14)
    warf = by_name["华法琳"]
    assert warf["charId"] == "char_171_bldsk"
    assert warf["tier"] == 4
    assert warf["bondIds"] == ["skillfulShip", "docShip"]
    wn = warf["garrisons"]["normal"][0]
    we = warf["garrisons"]["elite"][0]
    assert wn["kind"] == "grant_garrison"
    assert wn["grantedGarrisonId"] == "garrison_143_a"
    assert wn["baseDelta"] == 1 and wn["baseCap"] == 7
    assert wn["directionMasks"] == ["front_1"]
    assert we["grantedGarrisonId"] == "garrison_143_b"
    assert we["baseDelta"] == 2 and we["baseCap"] == 14

    # 4. 阿米娅 (5阶 奇迹, extra_stack_pierce +1/+2 赋予 235_a/b)
    amiya = by_name["阿米娅"]
    assert amiya["charId"] == "char_002_amiya"
    assert amiya["tier"] == 5
    assert amiya["bondIds"] == ["miraShip"]
    an = amiya["garrisons"]["normal"][0]
    ae = amiya["garrisons"]["elite"][0]
    assert an["kind"] == "extra_stack_pierce"
    assert an["extraCnt"] == 1
    assert an["grantedGarrisonId"] == "garrison_235_a"
    assert an["directionMasks"] == ["front_1"]
    assert ae["extraCnt"] == 2
    assert ae["grantedGarrisonId"] == "garrison_235_b"

    # 5. Mon3tr (5阶 协防干员, 周围八格 +30%/+60%)
    mon3tr = by_name["Mon3tr"]
    assert mon3tr["charId"] == "char_4179_monstr"
    assert mon3tr["tier"] == 5
    assert mon3tr["bondIds"] == ["emptyShip"]
    mn = mon3tr["garrisons"]["normal"][0]
    me = mon3tr["garrisons"]["elite"][0]
    assert mn["kind"] == "cap_mult" and mn["maxFactor"] == pytest.approx(0.3)
    assert mn["directionMasks"] == ["around_8"]
    assert me["kind"] == "cap_mult" and me["maxFactor"] == pytest.approx(0.6)

    # 6. 薇薇安娜 (5阶 莱塔尼亚/卡西米尔/奥术, 全图同盟约 +7/+14)
    vv = by_name["薇薇安娜"]
    assert vv["charId"] == "char_4098_vvana"
    assert vv["tier"] == 5
    assert vv["bondIds"] == ["lethaniaShip", "kazimierzShip", "arcaneShip"]
    assert vv["coreBondIds"] == ["lethaniaShip", "kazimierzShip"]
    vn = vv["garrisons"]["normal"][0]
    ve = vv["garrisons"]["elite"][0]
    assert vn["kind"] == "cap_add" and vn["maxAdd"] == 7
    assert vn["directionMasks"] == ["global_same_bond"]
    assert ve["kind"] == "cap_add" and ve["maxAdd"] == 14

    # 7. 魔王 (6阶 调和, 全10核心 +10/+20)
    cetsyr = by_name["魔王"]
    assert cetsyr["charId"] == "char_4134_cetsyr"
    assert cetsyr["tier"] == 6
    assert cetsyr["bondIds"] == ["maniShip"]
    assert cetsyr["firstBondId"] == "maniShip"
    cn = cetsyr["garrisons"]["normal"][0]
    ce = cetsyr["garrisons"]["elite"][0]
    assert cn["kind"] == "bond_by_id" and len(cn["targetBondIds"]) == 10 and cn["baseDelta"] == 10
    assert ce["kind"] == "bond_by_id" and ce["baseDelta"] == 20

    # 8. 雪猎 (2阶 谢拉格/精准, 单次 +4/+8, 默认2技能)
    snhunt = by_name["雪猎"]
    assert snhunt["charId"] == "char_4211_snhunt"
    assert snhunt["tier"] == 2
    assert snhunt["bondIds"] == ["kjeragShip", "preciShip"]
    assert snhunt["defaultSkillId"] == "skchr_snhunt_2"
    assert snhunt["garrisons"]["normal"][0]["baseDelta"] == 4
    assert snhunt["garrisons"]["elite"][0]["baseDelta"] == 8

    # 9. 冻河 (5阶 乌萨斯/迅捷, 双特质 1/16+1/8 -> 2/32+2/16, 默认3技能)
    tocka = by_name["冻河"]
    assert tocka["charId"] == "char_4244_tocka"
    assert tocka["tier"] == 5
    assert tocka["bondIds"] == ["ursusShip", "swiftShip"]
    assert tocka["defaultSkillId"] == "skchr_tocka_3"
    tn = {g["targetBondIds"][0]: g for g in tocka["garrisons"]["normal"]}
    te = {g["targetBondIds"][0]: g for g in tocka["garrisons"]["elite"]}
    assert tn["ursusShip"]["baseDelta"] == 1 and tn["ursusShip"]["baseCap"] == 16
    assert tn["swiftShip"]["baseDelta"] == 1 and tn["swiftShip"]["baseCap"] == 8
    assert te["ursusShip"]["baseDelta"] == 2 and te["ursusShip"]["baseCap"] == 32
    assert te["swiftShip"]["baseDelta"] == 2 and te["swiftShip"]["baseCap"] == 16

    # 10. 荒芜拉普兰德精锐 grant_garrison 边界校验 (garrison_79_b -> garrison_145_a, ally_all + filterBondIds=['siracusaShip'])
    lappland2 = by_name["荒芜拉普兰德"]
    le = {g["garrisonId"]: g for g in lappland2["garrisons"]["elite"]}
    g79 = le["garrison_79_b"]
    assert g79["kind"] == "grant_garrison"
    assert g79["grantedGarrisonId"] == "garrison_145_a"
    assert g79["directionMasks"] == ["ally_all"]
    assert g79["filterBondIds"] == ["siracusaShip"]
    assert g79["targetBondIds"] == ["siracusaShip"]
    assert g79["baseDelta"] == 4 and g79["baseCap"] == 40


def test_equips_transfer_fusion_and_search_rules(bundle: dict) -> None:
    equips = bundle["equips"]
    assert len(equips) == 70
    by_id = {e["trapId"]: e for e in equips}
    by_name = {e["name"]: e for e in equips}

    # 变形同构体
    morph = by_name["变形同构体"]
    assert morph["canGiveBond"] is True
    assert morph["tier"] == 6

    # 18 transferable bonds covered by giveBondId
    give_bonds = {e["giveBondId"] for e in equips if e.get("giveBondId")}
    assert len(give_bonds) == 18

    # Every canFuse equip's fuseWith and fuseResult must resolve cleanly
    fusable = [e for e in equips if e["canFuse"]]
    assert len(fusable) == 10  # 5 pairs
    for e in fusable:
        assert e.get("fuseWith")
        for partner in e["fuseWith"]:
            assert partner in by_id, f"Missing fuseWith partner {partner}"
        assert e["fuseResult"] in by_id, f"Missing fuseResult {e['fuseResult']}"

    # Retrieval equips & searchRule overrides
    comm = by_name["简易通讯机"]
    assert comm["retrievalKind"] == "comm_device"
    assert comm["searchRule"]["emptySetFallbackToSelf"] is True
    assert comm["searchRule"]["usesFirstBond"] is True

    pager = by_name["寻呼模块"]
    assert pager["retrievalKind"] == "pager_module"
    assert pager["searchRule"]["choiceCount"] == 3
    assert pager["noMerge"] is True

    hr = by_name["人事部记录"]
    assert hr["retrievalKind"] == "hr_record"

    beacon = by_name["信标"]
    assert beacon["retrievalKind"] == "beacon"
    assert beacon["searchRule"]["sameTierOnly"] is True
    assert beacon["searchRule"]["choiceCount"] == 2

    mimic = by_name["拟态物质"]
    assert mimic["retrievalKind"] == "mimic"
    assert mimic["searchRule"]["minOwnedCopiesForGuaranteedCopy"] == 2


def test_modes_and_strategies_present(bundle: dict) -> None:
    modes = {m["modeId"]: m for m in bundle["modes"]}
    assert len(modes) == 26
    assert "mode_multi_funny" in modes
    assert set(modes["mode_multi_funny"]["inactiveBondIdList"]) == {
        "egirShip",
        "kazimierzShip",
        "skillfulShip",
        "miraShip",
        "investShip",
        "raidShip",
        "soloShip",
        "suntShip",
    }
    assert len(bundle["strategies"]) == 61
    strat_by_id = {s["bandId"]: s for s in bundle["strategies"]}
    assert strat_by_id["band_amiya"]["name"] == "众志合一"
    assert strat_by_id["band_amiya"]["hp"] == 25


def test_dynamic_version_detection_and_data_version_parser() -> None:
    parsed = parse_data_version(
        "Stream://torappu-data/v080/rel80.0\nChange:130719 on 2026/12/08\nVersionControl:80.4.0\n"
    )
    assert parsed["versionControl"] == "VersionControl:80.4.0"
    assert parsed["change"] == "130719 on 2026/12/08"

    fake_table = {
        "autoChessData": {
            "versionInfoDict": {
                "V4_0": {"versionId": "V4_0", "activityId": "act4autochess", "sortId": 1, "startTime": 100},
                "V4_1": {"versionId": "V4_1", "activityId": "act4autochess", "sortId": 2, "startTime": 200},
            }
        },
        "activity": {
            "AUTOCHESS": {
                "act4autochess": {
                    "V4_0": {"bondInfoDict": {"old": {}}},
                    "V4_1": {"bondInfoDict": {"new": {}}},
                }
            }
        },
    }
    detected = detect_latest_version(fake_table)
    assert detected["activityId"] == "act4autochess"
    assert detected["versionId"] == "V4_1"
    assert "new" in detected["subtable"]["bondInfoDict"]


def test_all_21_archetypes_have_w5_rich_fields_and_zero_l3_issues(bundle: dict) -> None:
    season_dir = ARCHETYPES_DIR / "act3autochess"
    card_files = sorted(season_dir.glob("*.json"))
    assert len(card_files) == 21
    assert len(bundle["archetypes"]) == 21

    slang = load_slang_dict(OVERRIDES_DIR / "slang_dict.json")
    normalizer = EntityNormalizer.from_bundle(bundle, slang)
    watermark = load_watermark_config()

    for card in bundle["archetypes"]:
        aid = card["archetypeId"]
        for field in (
            "practicalEval",
            "levelingGuide",
            "stageDrafting",
            "stackingBreakdown",
            "terminalBreakdown",
        ):
            assert card.get(field), f"Archetype {aid} missing W5 field: {field}"

        assert len(card["levelingGuide"]) >= 3, f"{aid} levelingGuide too short"
        for phase in ("midGame", "lateGame", "bossFight"):
            plan = card["stageDrafting"][phase]
            assert plan.get("summary"), f"{aid} missing stageDrafting.{phase}.summary"
            assert plan.get("onBoard"), f"{aid} missing stageDrafting.{phase}.onBoard"
            assert plan.get("onBench"), f"{aid} missing stageDrafting.{phase}.onBench"

        sb = card["stackingBreakdown"]
        assert isinstance(sb.get("nativeStackers"), list)
        assert isinstance(sb.get("supportAmplifiers"), list)
        assert isinstance(sb.get("borrowedStackers"), list)
        assert len(sb["nativeStackers"]) + len(sb["supportAmplifiers"]) + len(sb["borrowedStackers"]) >= 2

        tb = card["terminalBreakdown"]
        assert isinstance(tb.get("nativeTerminals"), list) and len(tb["nativeTerminals"]) >= 1
        assert isinstance(tb.get("transferTerminals"), list)

        res = validate_archetype_draft(card, bundle, watermark, normalizer=normalizer)
        assert res.passed is True, f"Archetype {aid} failed L3: {[i.to_dict() for i in res.issues]}"
        assert res.issues == [], f"Archetype {aid} has L3 warnings: {[i.to_dict() for i in res.issues]}"

    # Expanded heuristics check
    heuristics = bundle.get("heuristics") or []
    assert len(heuristics) >= 28, f"Expected >=28 expanded heuristics, got {len(heuristics)}"
