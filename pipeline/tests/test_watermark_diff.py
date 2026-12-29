"""Unit tests for M3 watermark config, sources config, models, and patch_diff."""

from __future__ import annotations

import copy
import json
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from weishu_pipeline import paths
from weishu_pipeline.m3_models import (
    L1ScreenResult,
    L2ExtractionResult,
    RawGuideItem,
    SourcesConfig,
    ValidatedArchetypeResult,
    ValidationIssue,
    WatermarkConfig,
    is_within_watermark,
    load_sources_config,
    load_watermark_config,
    save_watermark_config,
)
from weishu_pipeline.patch_diff import (
    apply_diff_to_watermark,
    diff_snapshots,
    mark_stale_archetypes,
)


def test_paths_preserves_existing_and_adds_m3_constants() -> None:
    # Existing constants preserved
    assert paths.PACKAGE_DIR.name == "weishu_pipeline"
    assert paths.PIPELINE_DIR.name == "pipeline"
    assert paths.DATA_DIR == paths.REPO_ROOT / "data"
    assert paths.RAW_CACHE_DIR == paths.DATA_DIR / "raw_cache"
    assert paths.SNAPSHOTS_DIR == paths.DATA_DIR / "snapshots"
    assert paths.OVERRIDES_DIR == paths.DATA_DIR / "overrides"
    assert paths.DIST_DIR == paths.DATA_DIR / "dist"

    # New M3 constants
    assert paths.CONFIG_DIR == paths.PIPELINE_DIR / "config"
    assert paths.ARCHETYPES_DIR == paths.DATA_DIR / "archetypes"
    assert paths.ARCHETYPES_DRAFTS_DIR == paths.ARCHETYPES_DIR / "drafts"
    assert paths.TRANSITION_MODULES_DIR == paths.ARCHETYPES_DIR / "transition_modules"
    assert paths.INBOX_DIR == paths.DATA_DIR / "inbox"
    assert paths.REVIEW_QUEUE_DIR == paths.DATA_DIR / "review_queue"
    assert paths.HOTWORD_PATH == paths.DATA_DIR / "dist" / "funasr_hotword.txt"


def test_load_repo_patch_watermark_yaml_and_roundtrip(tmp_path: Path) -> None:
    cfg = load_watermark_config()
    assert cfg.season_id == "act3autochess"
    assert cfg.patch_version == "V3_1_1"
    assert cfg.patch_effective_date == "2026-12-02T16:00:00+08:00"
    assert cfg.grace_window_hours == 12
    assert cfg.allow_pinned_errata_rescan is True
    assert len(cfg.major_changelog_summary) >= 4
    assert cfg.changed_entities == {
        "bonds": [],
        "units": ["char_1045_svash2"],
        "equips": [],
    }

    out_path = tmp_path / "patch_watermark.yaml"
    save_watermark_config(cfg, out_path)
    reloaded = load_watermark_config(out_path)
    assert reloaded == cfg


def test_is_within_watermark_timezone_and_grace_window() -> None:
    wm = load_watermark_config()
    # Effective: 2026-12-02T16:00:00+08:00 (2026-12-02T08:00:00Z)
    # Cutoff (-12h): 2026-12-02T04:00:00+08:00 (2026-12-01T20:00:00Z)

    ok_after, reason_after = is_within_watermark("2026-12-03T10:00:00+08:00", wm)
    assert ok_after is True
    assert "after_patch_effective_date" in reason_after

    ok_exact, reason_exact = is_within_watermark("2026-12-02T16:00:00+08:00", wm)
    assert ok_exact is True
    assert "after_patch_effective_date" in reason_exact

    ok_grace_mid, reason_grace_mid = is_within_watermark("2026-12-02T10:00:00+08:00", wm)
    assert ok_grace_mid is True
    assert "within_grace_window" in reason_grace_mid

    ok_grace_edge, _ = is_within_watermark("2026-12-02T04:00:00+08:00", wm)
    assert ok_grace_edge is True

    # Exact boundary in UTC (Z)
    ok_utc_edge, _ = is_within_watermark("2026-12-01T20:00:00Z", wm)
    assert ok_utc_edge is True

    # 1 second before cutoff in UTC
    ok_utc_before, reason_before = is_within_watermark("2026-12-01T19:59:59Z", wm)
    assert ok_utc_before is False
    assert "before_watermark_cutoff" in reason_before

    # 1 second before cutoff in +08:00
    ok_cn_before, _ = is_within_watermark("2026-12-02T03:59:59+08:00", wm)
    assert ok_cn_before is False

    # datetime object (timezone-aware UTC & naive)
    dt_utc_ok = datetime(2026, 12, 2, 8, 0, 0, tzinfo=timezone.utc)
    assert is_within_watermark(dt_utc_ok, wm)[0] is True

    dt_naive_old = datetime(2026, 11, 20, 12, 0, 0)
    assert is_within_watermark(dt_naive_old, wm)[0] is False

    # Different explicit offset (+09:00): 2026-12-02T05:00:00+09:00 == 04:00:00+08:00
    dt_jp_edge = datetime(2026, 12, 2, 5, 0, 0, tzinfo=timezone(timedelta(hours=9)))
    assert is_within_watermark(dt_jp_edge, wm)[0] is True

    # Invalid string does not raise
    ok_bad, reason_bad = is_within_watermark("not-a-timestamp", wm)
    assert ok_bad is False
    assert "invalid_published_at" in reason_bad


def test_load_repo_sources_yaml_and_no_embedded_secrets() -> None:
    sources_path = paths.CONFIG_DIR / "sources.yaml"
    raw_text = sources_path.read_text(encoding="utf-8")

    # Security guard: no live API keys or raw cookies in YAML
    assert not re.search(r"sk-[A-Za-z0-9]{16,}", raw_text)
    assert "SESSDATA=" not in raw_text
    assert "ngaPassportUid=" not in raw_text

    cfg = load_sources_config(sources_path)
    assert isinstance(cfg, SourcesConfig)

    # Bilibili
    assert len(cfg.bilibili.search_keywords) >= 3
    assert cfg.bilibili.min_duration_seconds > 0
    assert 0 < cfg.bilibili.min_fav_view_ratio < 1
    assert cfg.bilibili.max_daily_quota > 0
    assert cfg.bilibili.cookie_env == "BILI_COOKIE"

    # NGA
    assert cfg.nga.fid != 0
    assert cfg.nga.output_format == 11
    assert cfg.nga.mobile_user_agent
    assert cfg.nga.html_fallback_enabled is True
    assert cfg.nga.cookie_env == "NGA_COOKIE"

    # Heybox
    assert len(cfg.heybox.share_url_patterns) >= 2
    assert cfg.heybox.local_inbox_dir == "data/inbox"

    # LLM/VLM defaults
    assert cfg.llm.base_url == "https://api.deepseek.com/v1"
    assert cfg.llm.api_key_env == "DEEPSEEK_API_KEY"
    assert cfg.llm.l1_model == "deepseek-flash"
    assert cfg.llm.l2_model == "deepseek-flash"
    assert cfg.llm.vlm_model == "deepseek-flash"
    assert cfg.llm.max_tokens_per_run > 0
    assert cfg.llm.max_cny_budget_per_run > 0


def test_m3_models_roundtrip_serialization() -> None:
    item = RawGuideItem(
        platform="bilibili",
        source_id="BV1xx411c7mD",
        url="https://www.bilibili.com/video/BV1xx411c7mD",
        title="卫戍协议规程四合院叠层攻略",
        author="tester",
        published_at="2026-12-05T12:00:00+08:00",
        text_body="佩佩前凛御银灰后",
        ai_summary="讲解四合院站位",
        transcript="大家好",
        pinned_comments=["热修后银灰自身也吃上限"],
        image_urls=["https://example.com/1.png"],
        metrics={"views": 10000.0, "favorites": 400.0},
        extra={"bvid": "BV1xx411c7mD"},
    )
    assert RawGuideItem.from_dict(item.to_dict()) == item

    l1 = L1ScreenResult(
        is_relevant=True,
        is_outdated_repost=False,
        novelty_score=0.85,
        archetype_hint="四合院灵巧萨尔贡",
        reason="包含V3_1_1新银灰站位",
        tokens_used=320,
    )
    assert L1ScreenResult.from_dict(l1.to_dict()) == l1

    l2 = L2ExtractionResult(
        outdated_content_detected=False,
        outdated_reason=None,
        archetype_draft={"archetypeId": "siheyuan_v3"},
        evidence_quotes=[{"claim": "银灰自身+身前", "quote": "自身及身前一格", "ts": "01:23"}],
        tokens_used=2400,
    )
    assert L2ExtractionResult.from_dict(l2.to_dict()) == l2

    issue = ValidationIssue(
        severity="warning",
        code="STAT_OVERRIDE",
        field="stackingEngine.coreUnits[0]",
        message="Overrode narrated cap with official blackboard value",
    )
    validated = ValidatedArchetypeResult(
        passed=True,
        routed_to_review=False,
        card={"archetypeId": "siheyuan_v3"},
        issues=[issue],
        normalized_entities={"units": ["char_1045_svash2"]},
    )
    assert ValidatedArchetypeResult.from_dict(validated.to_dict()) == validated


def _clone_snapshot(src_dir: Path, dst_dir: Path) -> dict:
    dst_dir.mkdir(parents=True, exist_ok=True)
    raw = json.loads((src_dir / "stronghold_raw.json").read_text(encoding="utf-8"))
    meta = json.loads((src_dir / "meta.json").read_text(encoding="utf-8"))
    (dst_dir / "stronghold_raw.json").write_text(
        json.dumps(raw, ensure_ascii=False), encoding="utf-8"
    )
    (dst_dir / "meta.json").write_text(
        json.dumps(meta, ensure_ascii=False), encoding="utf-8"
    )
    return raw


def test_diff_snapshots_identical_and_mutated_real_snapshot(tmp_path: Path) -> None:
    real_snap = paths.SNAPSHOTS_DIR / "act3autochess_V3_1_1"
    assert (real_snap / "stronghold_raw.json").exists()

    snap_a = tmp_path / "snap_v3_1"
    snap_b = tmp_path / "snap_v3_1_1"
    _clone_snapshot(real_snap, snap_a)
    raw_b = _clone_snapshot(real_snap, snap_b)

    # Identical snapshots -> zero changes
    no_diff = diff_snapshots(snap_a, snap_b)
    assert no_diff["has_changes"] is False
    assert no_diff["changed_entities"] == {
        "bonds": [],
        "units": [],
        "equips": [],
        "strategies": [],
    }

    # Mutate:
    # 1. 凛御银灰 direct garrison (garrison_227_a) -> char_1045_svash2
    mutated = copy.deepcopy(raw_b)
    mutated["subtable"]["garrisonDataDict"]["garrison_227_a"]["blackboard"][1]["value"] = 0.99
    # 2. 华法琳 granted garrison (garrison_143_a via give_garrison_id) -> char_171_bldsk
    mutated["subtable"]["garrisonDataDict"]["garrison_143_a"]["garrisonDesc"] += " (patched)"
    # 3. Bond (kjeragShip)
    mutated["subtable"]["bondInfoDict"]["kjeragShip"]["activeCount"] = 2
    # 4. Equip (chess_item_3_03_e_a -> trap_1040_acarm040)
    mutated["subtable"]["trapChessDataDict"]["chess_item_3_03_e_a"]["purchasePrice"] = 3
    # 5. Strategy (band_amiya)
    mutated["autoChessData"]["bandDataDict"]["band_amiya"]["bandName"] = "阿米娅·改"

    (snap_b / "stronghold_raw.json").write_text(
        json.dumps(mutated, ensure_ascii=False), encoding="utf-8"
    )

    diff = diff_snapshots(snap_a, snap_b)
    assert diff["has_changes"] is True
    assert diff["changed_entities"]["bonds"] == ["kjeragShip"]
    assert set(diff["changed_entities"]["units"]) == {"char_1045_svash2", "char_171_bldsk"}
    assert diff["changed_entities"]["equips"] == ["trap_1040_acarm040"]
    assert diff["changed_entities"]["strategies"] == ["band_amiya"]

    gar_section = diff["sections"]["garrisonDataDict"]
    assert set(gar_section["changed"]) == {"garrison_227_a", "garrison_143_a"}
    assert gar_section["garrison_to_char_ids"]["garrison_227_a"] == ["char_1045_svash2"]
    assert gar_section["garrison_to_char_ids"]["garrison_143_a"] == ["char_171_bldsk"]
    assert "blackboard" in gar_section["field_diffs"]["garrison_227_a"]


def test_mark_stale_archetypes_dry_run_and_apply(tmp_path: Path) -> None:
    arch_dir = tmp_path / "archetypes"
    drafts_dir = arch_dir / "drafts"
    tm_dir = arch_dir / "transition_modules"
    drafts_dir.mkdir(parents=True)
    tm_dir.mkdir(parents=True)

    card_svash = {
        "archetypeId": "siheyuan_sargon",
        "title": "四合院灵巧萨尔贡",
        "origin": "community_extracted",
        "verificationStatus": "verified",
        "meta": {"seasonId": "act3autochess", "patchVersion": "V3_1", "status": "active"},
        "banConstraints": {"mustAliveBonds": ["sargonShip", "skillfulShip"], "mustAliveUnits": []},
        "stackingEngine": {
            "primaryBonds": ["sargonShip"],
            "secondaryBonds": ["kjeragShip"],
            "coreUnits": [{"charId": "char_1045_svash2", "preferRank": "elite", "role": "cap_mult"}],
            "positionTopology": [],
        },
        "transferAndRetrieval": {"transfers": [], "retrievalChains": [], "keyFusions": []},
        "terminalCarries": {"mainCarries": ["char_4058_pepe"], "subCarries": [], "substitutes": {}},
    }
    card_equip_draft = {
        "archetypeId": "yan_transfer_draft",
        "title": "炎转职草稿",
        "origin": "agent_synthesized",
        "verificationStatus": "theorycrafted",
        "meta": {"seasonId": "act3autochess", "patchVersion": "V3_1", "status": "active"},
        "banConstraints": {"mustAliveBonds": ["yanShip"], "mustAliveUnits": []},
        "stackingEngine": {"primaryBonds": ["yanShip"], "secondaryBonds": [], "coreUnits": []},
        "transferAndRetrieval": {
            "transfers": [
                {
                    "carrierCharId": "char_4058_pepe",
                    "equipId": "trap_1040_acarm040",
                    "targetBondId": "yanShip",
                }
            ],
            "retrievalChains": [],
            "keyFusions": [],
        },
        "terminalCarries": {"mainCarries": [], "subCarries": [], "substitutes": {}},
    }
    card_unrelated = {
        "archetypeId": "ursus_pure",
        "title": "纯乌萨斯",
        "origin": "manual",
        "verificationStatus": "verified",
        "meta": {"seasonId": "act3autochess", "patchVersion": "V3_1", "status": "active"},
        "banConstraints": {"mustAliveBonds": ["ursusShip"], "mustAliveUnits": ["char_4244_tocka"]},
        "stackingEngine": {"primaryBonds": ["ursusShip"], "secondaryBonds": [], "coreUnits": []},
        "transferAndRetrieval": {"transfers": [], "retrievalChains": [], "keyFusions": []},
        "terminalCarries": {"mainCarries": ["char_4244_tocka"], "subCarries": [], "substitutes": {}},
    }
    transition_module = {
        "moduleId": "tm_kjerag_1_4",
        "coveredBonds": ["kjeragShip"],
        "coreUnits": [{"charId": "char_1045_svash2"}],
    }

    p_svash = arch_dir / "siheyuan_sargon.json"
    p_draft = drafts_dir / "yan_transfer_draft.json"
    p_unrelated = arch_dir / "ursus_pure.json"
    p_tm = tm_dir / "tm_kjerag_1_4.json"

    for p, obj in (
        (p_svash, card_svash),
        (p_draft, card_equip_draft),
        (p_unrelated, card_unrelated),
        (p_tm, transition_module),
    ):
        p.write_text(json.dumps(obj, ensure_ascii=False, indent=2), encoding="utf-8")

    changed = {"bonds": [], "units": ["char_1045_svash2"], "equips": ["trap_1040_acarm040"]}

    # Dry run reports matches without mutating disk
    dry_hits = mark_stale_archetypes(changed, arch_dir, dry_run=True)
    assert set(dry_hits) == {p_svash, p_draft}
    assert json.loads(p_svash.read_text(encoding="utf-8"))["meta"]["status"] == "active"
    assert json.loads(p_draft.read_text(encoding="utf-8"))["verificationStatus"] == "theorycrafted"

    # Real run marks matched ArchetypeCards, leaves unrelated & TransitionModule untouched
    real_hits = mark_stale_archetypes(changed, arch_dir, dry_run=False)
    assert set(real_hits) == {p_svash, p_draft}

    updated_svash = json.loads(p_svash.read_text(encoding="utf-8"))
    assert updated_svash["meta"]["status"] == "needs_review"
    assert updated_svash["verificationStatus"] == "needs_review"

    updated_draft = json.loads(p_draft.read_text(encoding="utf-8"))
    assert updated_draft["meta"]["status"] == "needs_review"
    assert updated_draft["verificationStatus"] == "needs_review"

    untouched_unrelated = json.loads(p_unrelated.read_text(encoding="utf-8"))
    assert untouched_unrelated["meta"]["status"] == "active"
    assert untouched_unrelated["verificationStatus"] == "verified"

    untouched_tm = json.loads(p_tm.read_text(encoding="utf-8"))
    assert "verificationStatus" not in untouched_tm


def test_apply_diff_to_watermark_persists_and_is_idempotent(tmp_path: Path) -> None:
    wm_path = tmp_path / "patch_watermark.yaml"
    initial = load_watermark_config()
    save_watermark_config(initial, wm_path)

    diff_result = {
        "changed_entities": {
            "bonds": ["kjeragShip"],
            "units": ["char_1045_svash2", "char_171_bldsk"],
            "equips": ["trap_1040_acarm040"],
        },
        "summary": [
            "bonds changed (1): kjeragShip",
            "units changed (2): char_1045_svash2, char_171_bldsk",
        ],
    }

    updated = apply_diff_to_watermark(
        diff_result,
        watermark_path=wm_path,
        new_patch_version="V3_1_2",
        new_effective_date="2026-12-23T16:00:00+08:00",
    )
    assert updated.patch_version == "V3_1_2"
    assert updated.patch_effective_date == "2026-12-23T16:00:00+08:00"
    assert updated.changed_entities == {
        "bonds": ["kjeragShip"],
        "units": ["char_1045_svash2", "char_171_bldsk"],
        "equips": ["trap_1040_acarm040"],
    }

    reloaded = load_watermark_config(wm_path)
    assert reloaded == updated
    summary_len = len(reloaded.major_changelog_summary)

    # Re-applying identical diff does not duplicate summary lines
    reapplied = apply_diff_to_watermark(diff_result, watermark_path=wm_path)
    assert len(reapplied.major_changelog_summary) == summary_len
