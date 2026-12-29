"""End-to-end CLI and seed archetype validation tests for M3 pipeline."""

from __future__ import annotations

import copy
import hashlib
import json
import shutil
from pathlib import Path

import pytest

from weishu_pipeline.build_bundle import load_archetypes
from weishu_pipeline.cli import main as cli_main
from weishu_pipeline.m3_models import load_watermark_config
from weishu_pipeline.paths import (
    ARCHETYPES_DIR,
    CONFIG_DIR,
    DIST_DIR,
    SNAPSHOTS_DIR,
)
from weishu_pipeline.validators.anti_hallucination import validate_archetype_draft


def _latest_snapshot_dir() -> Path:
    snaps = sorted(
        p for p in SNAPSHOTS_DIR.iterdir() if p.is_dir() and (p / "stronghold_raw.json").exists()
    )
    assert snaps, "Expected at least one archived snapshot under data/snapshots"
    return snaps[-1]


@pytest.mark.parametrize(
    "argv",
    [
        ["--help"],
        ["sync", "--help"],
        ["build", "--help"],
        ["all", "--help"],
        ["diff", "--help"],
        ["export-hotwords", "--help"],
        ["crawl", "--help"],
        ["extract", "--help"],
        ["validate", "--help"],
    ],
)
def test_cli_help_all_subcommands(argv: list[str], capsys: pytest.CaptureFixture[str]) -> None:
    with pytest.raises(SystemExit) as exc_info:
        cli_main(argv)
    assert exc_info.value.code == 0
    captured = capsys.readouterr()
    assert "usage:" in captured.out.lower()


def test_cli_export_hotwords(tmp_path: Path) -> None:
    out_path = tmp_path / "funasr_hotword.txt"
    rc = cli_main(
        [
            "export-hotwords",
            "--bundle",
            str(DIST_DIR / "bundle.json"),
            "--out",
            str(out_path),
        ]
    )
    assert rc == 0
    assert out_path.exists()
    text = out_path.read_text(encoding="utf-8")
    for expected in ("凛御银灰", "佩佩", "华法琳", "雪猎", "冻河", "谢拉格", "变形同构体"):
        assert expected in text, f"Missing expected hotword {expected!r}"


def test_cli_diff_update_watermark_and_mark_stale(tmp_path: Path) -> None:
    base_snap = _latest_snapshot_dir()
    snap_a = tmp_path / "snap_a"
    snap_b = tmp_path / "snap_b"
    shutil.copytree(base_snap, snap_a)
    shutil.copytree(base_snap, snap_b)

    # Mutate a garrison owned by 凛御银灰 (char_1045_svash2) in snap_b
    raw_b_path = snap_b / "stronghold_raw.json"
    raw_b = json.loads(raw_b_path.read_text(encoding="utf-8"))
    sub_b = raw_b["subtable"]
    svash_chess = next(
        s["chessId"]
        for s in sub_b["charShopChessDatas"].values()
        if s.get("charId") == "char_1045_svash2"
    )
    svash_garrison_id = sub_b["charChessDataDict"][svash_chess]["garrisonIds"][0]
    sub_b["garrisonDataDict"][svash_garrison_id]["garrisonDesc"] = "MODIFIED_FOR_DIFF_TEST"
    raw_b_path.write_text(json.dumps(raw_b, ensure_ascii=False), encoding="utf-8")

    # Copy watermark & archetypes to tmp_path so real workspace files stay untouched
    tmp_watermark = tmp_path / "patch_watermark.yaml"
    shutil.copyfile(CONFIG_DIR / "patch_watermark.yaml", tmp_watermark)

    tmp_archetypes = tmp_path / "archetypes"
    shutil.copytree(ARCHETYPES_DIR / "act3autochess", tmp_archetypes / "act3autochess")

    rc = cli_main(
        [
            "diff",
            "--from",
            str(snap_a),
            "--to",
            str(snap_b),
            "--update-watermark",
            "--mark-stale",
            "--watermark",
            str(tmp_watermark),
            "--archetypes-dir",
            str(tmp_archetypes),
            "--patch-version",
            "V3_1_2",
        ]
    )
    assert rc == 0

    updated_wm = load_watermark_config(tmp_watermark)
    assert updated_wm.patch_version == "V3_1_2"
    assert "char_1045_svash2" in updated_wm.changed_entities["units"]

    # Archetypes referencing char_1045_svash2 must be marked needs_review; siracusa should stay active
    siheyuan = json.loads(
        (tmp_archetypes / "act3autochess" / "siheyuan_sargon_skillful.json").read_text(
            encoding="utf-8"
        )
    )
    siracusa = json.loads(
        (tmp_archetypes / "act3autochess" / "siracusa_lappland_swarm.json").read_text(
            encoding="utf-8"
        )
    )
    assert siheyuan["meta"]["status"] == "needs_review"
    assert siheyuan["verificationStatus"] == "needs_review"
    assert siracusa["meta"]["status"] == "active"
    assert siracusa["verificationStatus"] == "verified"


def test_cli_crawl_heybox_inbox_enforces_watermark(tmp_path: Path) -> None:
    inbox_dir = tmp_path / "inbox"
    inbox_dir.mkdir()

    # Post-watermark item (should be kept)
    (inbox_dir / "post_new.json").write_text(
        json.dumps(
            {
                "platform": "heybox",
                "source_id": "hb_new_001",
                "url": "https://www.xiaoheihe.cn/a/new001",
                "title": "V3_1_1 四合院实测",
                "author": "TesterA",
                "published_at": "2026-12-05T10:00:00+08:00",
                "text_body": "佩佩+凛御银灰+白华法琳实测",
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    # Pre-watermark item (must be intercepted 100%)
    (inbox_dir / "post_old.json").write_text(
        json.dumps(
            {
                "platform": "heybox",
                "source_id": "hb_old_001",
                "url": "https://www.xiaoheihe.cn/a/old001",
                "title": "旧版本拉特兰攻略",
                "author": "TesterB",
                "published_at": "2026-11-20T10:00:00+08:00",
                "text_body": "旧版本内容",
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    out_json = tmp_path / "crawled.json"
    rc = cli_main(
        [
            "crawl",
            "--source",
            "heybox",
            "--inbox",
            str(inbox_dir),
            "--out",
            str(out_json),
        ]
    )
    assert rc == 0
    items = json.loads(out_json.read_text(encoding="utf-8"))
    assert len(items) == 1
    assert items[0]["source_id"] == "hb_new_001"


def test_cli_validate_merge_and_build_roundtrip(tmp_path: Path) -> None:
    seed_card = json.loads(
        (ARCHETYPES_DIR / "act3autochess" / "siheyuan_sargon_skillful.json").read_text(
            encoding="utf-8"
        )
    )

    # Draft 1: community_extracted with slang alias ("血魔" -> 华法琳), preferRank="normal"
    draft_1 = copy.deepcopy(seed_card)
    draft_1["archetypeId"] = "e2e_merged_siheyuan"
    draft_1["origin"] = "community_extracted"
    draft_1["verificationStatus"] = "verified"
    draft_1["stackingEngine"]["coreUnits"][2]["charId"] = "血魔"
    draft_1["sources"] = [
        {
            "platform": "bilibili",
            "author": "UP_A",
            "title": "四合院白华法琳实测",
            "url": "https://www.bilibili.com/video/BV1testA",
            "publishedAt": "2026-12-05T12:00:00+08:00",
        }
    ]

    # Draft 2: same archetypeId, conflicting preferRank="elite" for 华法琳 -> should trigger conflictNote
    draft_2 = copy.deepcopy(draft_1)
    draft_2["meta"]["confidence"] = 0.85
    draft_2["stackingEngine"]["coreUnits"][2]["charId"] = "华法琳"
    draft_2["stackingEngine"]["coreUnits"][2]["preferRank"] = "elite"
    draft_2["sources"] = [
        {
            "platform": "nga",
            "author": "Author_B",
            "title": "四合院精锐华法琳路线讨论",
            "url": "https://bbs.nga.cn/read.php?tid=999999",
            "publishedAt": "2026-12-04T12:00:00+08:00",
        }
    ]

    # Draft 3: hallucinated non-transferable bond transfer (miraShip) -> must be routed to review_queue
    draft_bad = copy.deepcopy(seed_card)
    draft_bad["archetypeId"] = "e2e_bad_transfer"
    draft_bad["origin"] = "community_extracted"
    draft_bad["transferAndRetrieval"]["transfers"] = [
        {
            "carrierCharId": "char_4058_pepe",
            "equipId": "chess_item_2_04_e_a",
            "targetBondId": "miraShip",
        }
    ]
    draft_bad["sources"] = [
        {
            "platform": "bilibili",
            "author": "UP_Bad",
            "title": "错误转职示例",
            "url": "https://www.bilibili.com/video/BV1bad",
            "publishedAt": "2026-12-05T12:00:00+08:00",
        }
    ]

    drafts_file = tmp_path / "drafts.json"
    drafts_file.write_text(
        json.dumps([draft_1, draft_2, draft_bad], ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    tmp_archetypes = tmp_path / "archetypes"
    out_season_dir = tmp_archetypes / "act3autochess"
    review_dir = tmp_path / "review_queue"
    tmp_dist = tmp_path / "dist"

    # Also drop a theorycrafted draft into tmp_archetypes/drafts to test load_archetypes governance badge
    drafts_dir = tmp_archetypes / "drafts"
    drafts_dir.mkdir(parents=True)
    synth_draft = copy.deepcopy(seed_card)
    synth_draft["archetypeId"] = "e2e_draft_card"
    synth_draft["verificationStatus"] = "verified"  # load_archetypes must enforce theorycrafted!
    (drafts_dir / "e2e_draft_card.json").write_text(
        json.dumps(synth_draft, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    rc_val = cli_main(
        [
            "validate",
            "--input",
            str(drafts_file),
            "--out-dir",
            str(out_season_dir),
            "--review-dir",
            str(review_dir),
            "--merge",
        ]
    )
    assert rc_val == 0

    # Validated & merged card written; bad card routed to review_queue
    merged_file = out_season_dir / "e2e_merged_siheyuan.json"
    assert merged_file.exists()
    assert not (out_season_dir / "e2e_bad_transfer.json").exists()
    review_files = list(review_dir.glob("e2e_bad_transfer_*.json"))
    assert len(review_files) == 1

    merged_card = json.loads(merged_file.read_text(encoding="utf-8"))
    assert merged_card["stackingEngine"]["coreUnits"][2]["charId"] == "char_171_bldsk"
    assert any("conflictNote" in s for s in merged_card["sources"])

    # Roundtrip build with tmp_archetypes -> tmp_dist
    rc_build = cli_main(
        [
            "build",
            "--archetypes-dir",
            str(tmp_archetypes),
            "--dist-dir",
            str(tmp_dist),
        ]
    )
    assert rc_build == 0

    built_bundle = json.loads((tmp_dist / "bundle.json").read_text(encoding="utf-8"))
    built_manifest = json.loads((tmp_dist / "manifest.json").read_text(encoding="utf-8"))
    actual_sha = hashlib.sha256((tmp_dist / "bundle.json").read_bytes()).hexdigest()
    assert built_manifest["sha256"] == actual_sha

    by_id = {c["archetypeId"]: c for c in built_bundle["archetypes"]}
    assert "e2e_merged_siheyuan" in by_id
    assert "e2e_draft_card" in by_id
    assert by_id["e2e_draft_card"]["verificationStatus"] == "theorycrafted"

    # Also check include_drafts=False excludes drafts
    no_drafts = load_archetypes(
        "act3autochess",
        include_drafts=False,
        archetypes_dir=tmp_archetypes,
    )
    assert [c["archetypeId"] for c in no_drafts] == ["e2e_merged_siheyuan"]


def test_dist_bundle_loads_three_seed_archetypes_with_zero_l3_errors() -> None:
    bundle = json.loads((DIST_DIR / "bundle.json").read_text(encoding="utf-8"))
    manifest = json.loads((DIST_DIR / "manifest.json").read_text(encoding="utf-8"))
    watermark = load_watermark_config()

    actual_sha = hashlib.sha256((DIST_DIR / "bundle.json").read_bytes()).hexdigest()
    assert manifest["sha256"] == actual_sha

    archetypes = bundle["archetypes"]
    assert len(archetypes) >= 3
    by_id = {card["archetypeId"]: card for card in archetypes}

    expected_ids = {
        "siheyuan_sargon_skillful",
        "siracusa_lappland_swarm",
        "kjerag_swift_snhunt_tocka",
    }
    assert expected_ids.issubset(by_id.keys())

    # Validate every seed archetype against official bundle truth with 0 errors and 0 warnings
    for aid in sorted(expected_ids):
        card = by_id[aid]
        res = validate_archetype_draft(card, bundle, watermark)
        assert res.passed is True, f"{aid} failed L3 validation: {res.issues}"
        assert res.routed_to_review is False
        errors = [i for i in res.issues if i.severity == "error"]
        assert errors == [], f"{aid} had L3 errors: {errors}"

    # Verify specific seed invariants
    siheyuan = by_id["siheyuan_sargon_skillful"]
    assert siheyuan["origin"] == "manual"
    assert siheyuan["verificationStatus"] == "verified"
    warf_entry = next(
        u for u in siheyuan["stackingEngine"]["coreUnits"] if u["charId"] == "char_171_bldsk"
    )
    assert warf_entry["preferRank"] == "normal"

    siracusa = by_id["siracusa_lappland_swarm"]
    assert siracusa["origin"] == "manual"
    assert siracusa["verificationStatus"] == "verified"
    assert "char_1038_whitw2" in siracusa["banConstraints"]["mustAliveUnits"]

    tocka_card = by_id["kjerag_swift_snhunt_tocka"]
    assert tocka_card["origin"] == "manual"
    assert tocka_card["verificationStatus"] == "theorycrafted"
    assert set(tocka_card["banConstraints"]["mustAliveBonds"]) == {
        "kjeragShip",
        "ursusShip",
        "swiftShip",
    }
    assert tocka_card.get("pregameRequirements")
    assert any("2 技能" in req or "2技能" in req for req in tocka_card["pregameRequirements"])


def test_dist_bundle_full_strategy_library_coverage_matrix() -> None:
    """Verify full M3 strategy library (>=20 cards, 10 core bonds x2+, >=3 pure sub-bond-only, 0 L3 errors)."""
    bundle = json.loads((DIST_DIR / "bundle.json").read_text(encoding="utf-8"))
    manifest = json.loads((DIST_DIR / "manifest.json").read_text(encoding="utf-8"))
    watermark = load_watermark_config()

    actual_sha = hashlib.sha256((DIST_DIR / "bundle.json").read_bytes()).hexdigest()
    assert manifest["sha256"] == actual_sha

    archetypes = bundle["archetypes"]
    assert len(archetypes) >= 20, f"Expected >=20 archetypes in bundle, got {len(archetypes)}"

    by_id = {card["archetypeId"]: card for card in archetypes}
    assert len(by_id) == len(archetypes), "Duplicate archetypeId detected in bundle"

    bonds_by_id = {b["bondId"]: b for b in bundle["bonds"]}
    core_bond_ids = sorted(bid for bid, b in bonds_by_id.items() if b.get("category") == "core")
    assert len(core_bond_ids) == 10, f"Expected 10 core bonds, got {len(core_bond_ids)}"
    core_set = set(core_bond_ids)

    # 1. Every archetype must pass L3 anti-hallucination validation with 0 errors and valid cross-links
    for aid, card in sorted(by_id.items()):
        res = validate_archetype_draft(card, bundle, watermark)
        errors = [i for i in res.issues if i.severity == "error"]
        assert res.passed is True, f"{aid} failed L3 validation: {res.issues}"
        assert res.routed_to_review is False, f"{aid} routed to review: {res.issues}"
        assert errors == [], f"{aid} had L3 errors: {errors}"

        for pt in card.get("banConstraints", {}).get("pivotTargets", []):
            assert pt in by_id, f"{aid} has dangling pivotTarget: {pt}"
        for rel in card.get("relatedArchetypeIds", []):
            assert rel in by_id, f"{aid} has dangling relatedArchetypeId: {rel}"
        for br in card.get("banBranches", []):
            for pt in br.get("pivotTargets", []):
                assert pt in by_id, f"{aid} branch {br.get('branchName')!r} has dangling pivotTarget: {pt}"

    # 2. Coverage matrix: all 10 core bonds >= 2 cards (including single-core + dual/multi-sub)
    pure_sub_ids: list[str] = []
    for cb in core_bond_ids:
        matched: list[str] = []
        single_core: list[str] = []
        dual_or_multi: list[str] = []
        for aid, card in sorted(by_id.items()):
            must_bonds = card.get("banConstraints", {}).get("mustAliveBonds", [])
            se = card.get("stackingEngine", {})
            prim_bonds = se.get("primaryBonds", [])
            sec_bonds = se.get("secondaryBonds", [])
            core_refs = sorted(set(b for b in (must_bonds + prim_bonds) if b in core_set))
            sub_refs = sorted(set(b for b in (must_bonds + prim_bonds + sec_bonds) if b not in core_set))
            if cb in core_refs:
                matched.append(aid)
                if len(core_refs) == 1 and len(sub_refs) >= 1:
                    single_core.append(aid)
                if len(core_refs) >= 2 or len(sub_refs) >= 2:
                    dual_or_multi.append(aid)
        assert len(matched) >= 2, f"Core bond {cb} has <2 archetypes: {matched}"
        assert len(single_core) >= 1, f"Core bond {cb} lacks a single-core + sub-bond archetype"
        assert len(dual_or_multi) >= 1, f"Core bond {cb} lacks a dual-core or multi-sub archetype"

    # 3. At least 3 pure sub-bond-only archetypes (0 core bonds in mustAliveBonds)
    for aid, card in sorted(by_id.items()):
        must_bonds = card.get("banConstraints", {}).get("mustAliveBonds", [])
        if must_bonds and all(b not in core_set for b in must_bonds):
            pure_sub_ids.append(aid)
    assert len(pure_sub_ids) >= 3, f"Expected >=3 pure sub-bond-only archetypes, got {pure_sub_ids}"

