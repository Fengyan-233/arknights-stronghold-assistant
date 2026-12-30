"""CLI entry point for weishu-pipeline (M0–M3 offline data & strategy pipeline)."""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import json
import sys
import time
from pathlib import Path
from typing import Any

from .build_bundle import build_bundle
from .collectors.bilibili import BilibiliCollector
from .collectors.heybox_share import HeyboxCollector
from .collectors.nga import NgaCollector
from .extractors.asr_funasr import export_funasr_hotwords
from .extractors.llm_deepseek import (
    build_controlled_vocab_prompt,
    estimate_cost_cny,
    extract_l2_archetype,
    screen_l1_item,
)
from .extractors.vlm_image import (
    extract_infographic_vlm,
    format_vlm_notes,
    is_infographic_candidate,
)
from .m3_models import (
    DEFAULT_SOURCES_PATH,
    DEFAULT_WATERMARK_PATH,
    RawGuideItem,
    load_local_env,
    load_sources_config,
    load_watermark_config,
)
from .patch_diff import (
    apply_diff_to_watermark,
    diff_snapshots,
    mark_stale_archetypes,
)
from .paths import (
    ARCHETYPES_DIR,
    ARCHETYPES_DRAFTS_DIR,
    DIST_DIR,
    HOTWORD_PATH,
    INBOX_DIR,
    OVERRIDES_DIR,
    RAW_CACHE_DIR,
    REVIEW_QUEUE_DIR,
    SNAPSHOTS_DIR,
)
from .sync_gamedata import sync_gamedata
from .sync_icons import DEFAULT_BUNDLE_PATH, DEFAULT_ICONS_OUT_DIR, sync_icons
from .validators.anti_hallucination import (
    save_to_review_queue,
    validate_archetype_draft,
)
from .validators.merger import merge_archetype_cards, write_archetype_cards
from .validators.normalizer import EntityNormalizer


def _resolve_snapshot_path(raw: str) -> Path:
    p = Path(raw)
    if p.exists():
        return p
    candidate = SNAPSHOTS_DIR / raw
    if candidate.exists():
        return candidate
    return p


def _load_raw_guide_items(path: Path) -> list[RawGuideItem]:
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    if isinstance(data, dict):
        raw_items = data.get("items") or data.get("guides") or [data]
    elif isinstance(data, list):
        raw_items = data
    else:
        raise ValueError(f"Unsupported raw guides JSON structure in {path}")
    return [RawGuideItem.from_dict(entry) for entry in raw_items if isinstance(entry, dict)]


def _load_draft_entries(path: Path) -> list[tuple[dict[str, Any], bool]]:
    """Load draft dicts + outdated_flag tuples from a JSON file (supports raw drafts or L2 outputs)."""
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    if isinstance(data, dict):
        if isinstance(data.get("drafts"), list):
            entries = data["drafts"]
        elif isinstance(data.get("items"), list):
            entries = data["items"]
        else:
            entries = [data]
    elif isinstance(data, list):
        entries = data
    else:
        raise ValueError(f"Unsupported drafts JSON structure in {path}")

    parsed: list[tuple[dict[str, Any], bool]] = []
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        if "archetype_draft" in entry and isinstance(entry["archetype_draft"], dict):
            outdated = bool(entry.get("outdated_content_detected", False))
            draft = dict(entry["archetype_draft"])
            if outdated and entry.get("outdated_reason") and not draft.get("outdated_reason"):
                draft["outdated_reason"] = entry["outdated_reason"]
            parsed.append((draft, outdated))
        else:
            outdated = bool(
                entry.get("outdated_content_detected") or entry.get("is_outdated_repost")
            )
            parsed.append((entry, outdated))
    return parsed


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="weishu_pipeline",
        description="Arknights Stronghold Protocol offline data sync, community guide pipeline & bundle builder",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    # M0 existing subcommands
    p_sync = sub.add_parser("sync", help="Sync official gamedata and archive latest snapshot")
    p_sync.add_argument("--force", action="store_true", help="Force re-download raw tables")
    p_sync.add_argument(
        "--offline",
        action="store_true",
        help="Archive snapshot from existing data/raw_cache without network requests",
    )

    p_build = sub.add_parser("build", help="Build data/dist/bundle.json and manifest.json")
    p_build.add_argument(
        "--snapshot",
        type=Path,
        default=None,
        help="Optional explicit snapshot directory path",
    )
    p_build.add_argument(
        "--archetypes-dir",
        type=Path,
        default=ARCHETYPES_DIR,
        help="Directory containing <season_id>/*.json validated archetypes",
    )
    p_build.add_argument(
        "--dist-dir",
        type=Path,
        default=DIST_DIR,
        help="Output directory for bundle.json and manifest.json",
    )
    p_build.add_argument(
        "--no-drafts",
        action="store_true",
        help="Exclude data/archetypes/drafts/*.json theorycrafted drafts from bundle",
    )

    p_all = sub.add_parser("all", help="Run sync followed by build")
    p_all.add_argument("--force", action="store_true", help="Force re-download raw tables")
    p_all.add_argument("--offline", action="store_true", help="Use cached raw tables")

    # M3 subcommand 1: diff
    p_diff = sub.add_parser(
        "diff",
        help="Diff two archived snapshots and optionally update watermark / mark stale archetypes",
    )
    p_diff.add_argument(
        "--from",
        dest="from_snap",
        required=True,
        help="Base snapshot directory path or name under data/snapshots",
    )
    p_diff.add_argument(
        "--to",
        dest="to_snap",
        required=True,
        help="Target snapshot directory path or name under data/snapshots",
    )
    p_diff.add_argument(
        "--update-watermark",
        action="store_true",
        help="Update patch_watermark.yaml with detected changed_entities",
    )
    p_diff.add_argument(
        "--mark-stale",
        action="store_true",
        help="Mark ArchetypeCard JSONs referencing changed entities as needs_review",
    )
    p_diff.add_argument(
        "--watermark",
        type=Path,
        default=DEFAULT_WATERMARK_PATH,
        help="Path to patch_watermark.yaml",
    )
    p_diff.add_argument(
        "--archetypes-dir",
        type=Path,
        default=ARCHETYPES_DIR,
        help="Directory of ArchetypeCard JSONs for --mark-stale",
    )
    p_diff.add_argument(
        "--patch-version",
        default=None,
        help="Optional new patch_version when using --update-watermark",
    )
    p_diff.add_argument(
        "--effective-date",
        default=None,
        help="Optional new ISO-8601 patch_effective_date when using --update-watermark",
    )

    # M3 subcommand 2: export-hotwords
    p_hotwords = sub.add_parser(
        "export-hotwords",
        help="Export official bundle entities + slang dictionary into FunASR hotword.txt",
    )
    p_hotwords.add_argument(
        "--bundle",
        type=Path,
        default=DIST_DIR / "bundle.json",
        help="Path to bundle.json (default: data/dist/bundle.json)",
    )
    p_hotwords.add_argument(
        "--slang",
        type=Path,
        default=OVERRIDES_DIR / "slang_dict.json",
        help="Optional path to slang_dict.json",
    )
    p_hotwords.add_argument(
        "--out",
        type=Path,
        default=HOTWORD_PATH,
        help="Output path for FunASR hotword.txt",
    )

    # M3 subcommand 3: crawl
    p_crawl = sub.add_parser(
        "crawl",
        help="Collect post-watermark guides from Bilibili, NGA, and/or Heybox share/inbox",
    )
    p_crawl.add_argument(
        "--source",
        choices=("bilibili", "nga", "heybox", "all"),
        required=True,
        help="Source collector to run",
    )
    p_crawl.add_argument(
        "--inbox",
        type=Path,
        default=None,
        help="Local inbox directory for Heybox/NGA userscript JSON exports",
    )
    p_crawl.add_argument(
        "--share-url",
        default=None,
        help="Single Heybox H5 share URL to parse",
    )
    p_crawl.add_argument(
        "--out",
        type=Path,
        default=RAW_CACHE_DIR / "crawled_guides.json",
        help="Output path for normalized RawGuideItem JSON list",
    )
    p_crawl.add_argument(
        "--mode",
        choices=("normal", "hotfix"),
        default="normal",
        help="Crawl mode: normal full scan or hotfix pinned-errata scan",
    )
    p_crawl.add_argument(
        "--watermark",
        type=Path,
        default=DEFAULT_WATERMARK_PATH,
        help="Path to patch_watermark.yaml",
    )
    p_crawl.add_argument(
        "--sources",
        type=Path,
        default=DEFAULT_SOURCES_PATH,
        help="Path to sources.yaml",
    )
    p_crawl.add_argument(
        "--max-items",
        type=int,
        default=None,
        help="Optional per-source item quota override",
    )

    # M3 subcommand 4: extract
    p_extract = sub.add_parser(
        "extract",
        help="Run L1 screening, optional VLM infographic parsing, and L2 DeepSeek extraction",
    )
    p_extract.add_argument(
        "--input",
        type=Path,
        required=True,
        help="Input RawGuideItem JSON file from `crawl`",
    )
    p_extract.add_argument(
        "--out",
        type=Path,
        default=RAW_CACHE_DIR / "extracted_drafts.json",
        help="Output path for L2 extracted drafts JSON",
    )
    p_extract.add_argument(
        "--vlm",
        action="store_true",
        help="Enable VLM infographic extraction on candidate images",
    )
    p_extract.add_argument(
        "--skip-l1",
        action="store_true",
        help="Skip L1 screening and run L2 extraction on all input items",
    )
    p_extract.add_argument(
        "--bundle",
        type=Path,
        default=DIST_DIR / "bundle.json",
        help="Path to official bundle.json for controlled vocab injection",
    )
    p_extract.add_argument(
        "--watermark",
        type=Path,
        default=DEFAULT_WATERMARK_PATH,
        help="Path to patch_watermark.yaml",
    )
    p_extract.add_argument(
        "--sources",
        type=Path,
        default=DEFAULT_SOURCES_PATH,
        help="Path to sources.yaml",
    )
    p_extract.add_argument(
        "--workers",
        type=int,
        default=4,
        help="Number of concurrent worker threads for extraction (default: 4)",
    )

    # M3 subcommand 5: validate
    p_validate = sub.add_parser(
        "validate",
        help="Run L3 deterministic anti-hallucination validation and optionally merge & write cards",
    )
    p_validate.add_argument(
        "--input",
        type=Path,
        required=True,
        help="Input drafts JSON file (ArchetypeCard list or L2 extraction outputs)",
    )
    p_validate.add_argument(
        "--out-dir",
        type=Path,
        default=None,
        help="Output directory for validated <archetypeId>.json files (default: data/archetypes/<season_id>)",
    )
    p_validate.add_argument(
        "--merge",
        action="store_true",
        help="Fuse multi-source validated cards sharing the same archetypeId with conflictNote tracking",
    )
    p_validate.add_argument(
        "--bundle",
        type=Path,
        default=DIST_DIR / "bundle.json",
        help="Path to official bundle.json for truth verification",
    )
    p_validate.add_argument(
        "--watermark",
        type=Path,
        default=DEFAULT_WATERMARK_PATH,
        help="Path to patch_watermark.yaml",
    )
    p_validate.add_argument(
        "--review-dir",
        type=Path,
        default=REVIEW_QUEUE_DIR,
        help="Directory for rejected/review-routed drafts",
    )

    # M3 subcommand 6: promote-draft
    p_promote = sub.add_parser(
        "promote-draft",
        help="Validate a theorycrafted draft under data/archetypes/drafts and promote it to verified",
    )
    p_promote.add_argument(
        "archetype_id",
        help="Target archetypeId (filename without .json under drafts dir)",
    )
    p_promote.add_argument(
        "--drafts-dir",
        type=Path,
        default=ARCHETYPES_DRAFTS_DIR,
        help="Drafts directory (default: data/archetypes/drafts)",
    )
    p_promote.add_argument(
        "--out-dir",
        type=Path,
        default=None,
        help="Target verified archetypes directory (default: data/archetypes/<season_id>)",
    )
    p_promote.add_argument(
        "--bundle",
        type=Path,
        default=DIST_DIR / "bundle.json",
        help="Path to official bundle.json for L3 truth verification",
    )
    p_promote.add_argument(
        "--watermark",
        type=Path,
        default=DEFAULT_WATERMARK_PATH,
        help="Path to patch_watermark.yaml",
    )
    p_promote.add_argument(
        "--keep-draft",
        action="store_true",
        help="Keep the original draft JSON file after successful promotion",
    )

    # Icon asset pipeline subcommand: sync-icons
    p_sync_icons = sub.add_parser(
        "sync-icons",
        help="Download PRTS operator & bond icons and compress to offline WebP assets",
    )
    p_sync_icons.add_argument(
        "--bundle",
        type=Path,
        default=DEFAULT_BUNDLE_PATH,
        help="Path to bundle.json (default: data/dist/bundle.json)",
    )
    p_sync_icons.add_argument(
        "--out-dir",
        type=Path,
        default=DEFAULT_ICONS_OUT_DIR,
        help="Output directory for WebP icons and icon-manifest.json",
    )
    p_sync_icons.add_argument(
        "--dry-run",
        action="store_true",
        help="Resolve PRTS filenames and print coverage without downloading or writing files",
    )
    p_sync_icons.add_argument(
        "--skip-existing",
        action="store_true",
        help="Skip downloading icons whose target WebP file already exists",
    )
    p_sync_icons.add_argument(
        "--workers",
        type=int,
        default=8,
        help="Number of concurrent download/compression worker threads (default: 8)",
    )

    return parser


def _cmd_diff(args: argparse.Namespace) -> int:
    from_dir = _resolve_snapshot_path(args.from_snap)
    to_dir = _resolve_snapshot_path(args.to_snap)
    diff_result = diff_snapshots(from_dir, to_dir)

    print(
        f"[diff] {diff_result['from_version']} -> {diff_result['to_version']} "
        f"(has_changes={diff_result['has_changes']})"
    )
    if diff_result["summary"]:
        for line in diff_result["summary"]:
            print(f"[diff]   - {line}")
    else:
        print("[diff]   No entity changes detected.")

    if args.update_watermark:
        cfg = apply_diff_to_watermark(
            diff_result,
            watermark_path=args.watermark,
            new_patch_version=args.patch_version,
            new_effective_date=args.effective_date,
        )
        print(
            f"[diff] Updated watermark {args.watermark} "
            f"(patch={cfg.patch_version}, changed_units={len(cfg.changed_entities.get('units') or [])})"
        )

    if args.mark_stale:
        stale = mark_stale_archetypes(
            diff_result["changed_entities"],
            archetypes_dir=args.archetypes_dir,
        )
        print(f"[diff] Marked {len(stale)} archetype card(s) as needs_review")
        for path in stale:
            print(f"[diff]   * {path}")

    return 0


def _cmd_export_hotwords(args: argparse.Namespace) -> int:
    slang_path = args.slang if (args.slang and args.slang.exists()) else None
    terms = export_funasr_hotwords(
        bundle_path=args.bundle,
        slang_path=slang_path,
        output_path=args.out,
    )
    print(f"[export-hotwords] Exported {len(terms)} terms -> {args.out}")
    return 0


def _cmd_crawl(args: argparse.Namespace) -> int:
    watermark = load_watermark_config(args.watermark)
    sources = load_sources_config(args.sources)
    collected: list[RawGuideItem] = []

    run_bili = args.source in ("bilibili", "all")
    run_nga = args.source in ("nga", "all")
    run_heybox = args.source in ("heybox", "all")

    if run_bili:
        with BilibiliCollector(config=sources.bilibili, watermark=watermark) as bili:
            wl_items = bili.collect_from_whitelist(top_n=args.max_items)
            collected.extend(wl_items)
            if args.mode == "normal":
                search_items = bili.collect_from_search(top_n=args.max_items)
                collected.extend(search_items)
            elif args.mode == "hotfix" and wl_items:
                errata_items = bili.rescan_pinned_errata(wl_items)
                collected.extend(errata_items)

    if run_nga:
        with NgaCollector(config=sources.nga, watermark=watermark) as nga:
            nga_items = nga.collect(max_items=args.max_items)
            collected.extend(nga_items)

    if run_heybox:
        heybox = HeyboxCollector(config=sources.heybox, watermark=watermark)
        if args.share_url:
            item = heybox.collect_share_url(args.share_url)
            if item is not None:
                collected.append(item)
        inbox_dir = args.inbox if args.inbox is not None else INBOX_DIR
        if inbox_dir.exists():
            collected.extend(heybox.collect_inbox(inbox_dir=inbox_dir))

    # Deduplicate by (platform, source_id) preserving order
    deduped: list[RawGuideItem] = []
    seen_keys: set[tuple[str, str]] = set()
    for item in collected:
        key = (item.platform, item.source_id)
        if key not in seen_keys:
            seen_keys.add(key)
            deduped.append(item)

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(
        json.dumps([item.to_dict() for item in deduped], ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(
        f"[crawl] Collected {len(deduped)} post-watermark item(s) "
        f"(source={args.source}, mode={args.mode}) -> {args.out}"
    )
    return 0


def _cmd_extract(args: argparse.Namespace) -> int:
    t_start = time.perf_counter()
    watermark = load_watermark_config(args.watermark)
    sources = load_sources_config(args.sources)
    bundle = json.loads(args.bundle.read_text(encoding="utf-8"))
    vocab_text = build_controlled_vocab_prompt(bundle)
    items = _load_raw_guide_items(args.input)

    max_workers = max(1, int(getattr(args, "workers", 4)))

    def _process_item(item: RawGuideItem) -> dict[str, Any]:
        item_tokens = 0
        try:
            if not args.skip_l1:
                l1 = screen_l1_item(item, watermark, llm_config=sources.llm)
                item_tokens += l1.tokens_used
                if not l1.is_relevant or l1.is_outdated_repost:
                    return {
                        "status": "skipped_l1",
                        "result": None,
                        "tokens": item_tokens,
                        "error": None,
                    }

            vlm_notes = ""
            if args.vlm and item.image_urls:
                candidate_urls = [u for u in item.image_urls if is_infographic_candidate(u)]
                if candidate_urls:
                    vlm_res = extract_infographic_vlm(
                        candidate_urls,
                        watermark,
                        llm_config=sources.llm,
                    )
                    item_tokens += int(vlm_res.get("tokens_used") or 0)
                    vlm_notes = format_vlm_notes(vlm_res)

            l2 = extract_l2_archetype(
                item,
                watermark,
                vocab_text,
                vlm_notes=vlm_notes,
                llm_config=sources.llm,
            )
            item_tokens += l2.tokens_used
            return {
                "status": "ok",
                "result": l2.to_dict(),
                "tokens": item_tokens,
                "error": None,
            }
        except Exception as exc:  # noqa: BLE001
            return {
                "status": "error",
                "result": None,
                "tokens": item_tokens,
                "error": f"{type(exc).__name__}: {exc}",
            }

    outcomes: list[dict[str, Any] | None] = [None] * len(items)
    if items:
        with ThreadPoolExecutor(max_workers=min(max_workers, len(items))) as executor:
            future_to_idx = {
                executor.submit(_process_item, item): idx
                for idx, item in enumerate(items)
            }
            for future in as_completed(future_to_idx):
                idx = future_to_idx[future]
                outcomes[idx] = future.result()

    results: list[dict[str, Any]] = []
    total_tokens = 0
    skipped_l1 = 0
    failed_items = 0

    for idx, outcome in enumerate(outcomes):
        if outcome is None:
            continue
        total_tokens += int(outcome.get("tokens") or 0)
        status = outcome.get("status")
        if status == "ok" and outcome.get("result") is not None:
            results.append(outcome["result"])
        elif status == "skipped_l1":
            skipped_l1 += 1
        elif status == "error":
            failed_items += 1
            src_id = items[idx].source_id
            print(
                f"[extract] WARN item {src_id} failed: {outcome.get('error')}",
                file=sys.stderr,
            )

    est_cny = estimate_cost_cny(
        prompt_tokens=int(total_tokens * 0.75),
        completion_tokens=int(total_tokens * 0.25),
        model=sources.llm.l2_model,
        input_price_per_1m_cny=sources.llm.input_price_per_1m_cny,
        output_price_per_1m_cny=sources.llm.output_price_per_1m_cny,
    )

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(
        json.dumps(results, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    elapsed = time.perf_counter() - t_start
    print(
        f"[extract] Extracted {len(results)} draft(s) "
        f"(skipped_l1={skipped_l1}, failed={failed_items}, workers={max_workers}, "
        f"tokens={total_tokens}, est_cost=¥{est_cny:.4f}, elapsed={elapsed:.2f}s) -> {args.out}"
    )
    return 0


def _cmd_validate(args: argparse.Namespace) -> int:
    watermark = load_watermark_config(args.watermark)
    bundle = json.loads(args.bundle.read_text(encoding="utf-8"))
    normalizer = EntityNormalizer.from_bundle(bundle)
    entries = _load_draft_entries(args.input)

    valid_cards: list[dict[str, Any]] = []
    routed_paths: list[Path] = []

    for raw_draft, outdated_flag in entries:
        res = validate_archetype_draft(
            raw_draft,
            bundle,
            watermark,
            normalizer=normalizer,
            outdated_flag=outdated_flag,
        )
        if res.passed and res.card is not None:
            valid_cards.append(res.card)
        else:
            review_path = save_to_review_queue(res, raw_draft, args.review_dir)
            routed_paths.append(review_path)

    final_cards = (
        merge_archetype_cards(
            valid_cards,
            patch_effective_date=watermark.patch_effective_date,
        )
        if args.merge
        else valid_cards
    )

    out_dir = args.out_dir if args.out_dir is not None else (ARCHETYPES_DIR / watermark.season_id)
    written_paths = write_archetype_cards(final_cards, out_dir) if final_cards else []

    print(
        f"[validate] Input={len(entries)}, passed={len(valid_cards)}, "
        f"routed_to_review={len(routed_paths)}, written={len(written_paths)} -> {out_dir}"
    )
    return 0


def _cmd_promote_draft(args: argparse.Namespace) -> int:
    draft_path = Path(args.drafts_dir) / f"{args.archetype_id}.json"
    if not draft_path.exists():
        print(f"[promote-draft] ERROR draft not found: {draft_path}", file=sys.stderr)
        return 1

    watermark = load_watermark_config(args.watermark)
    bundle = json.loads(args.bundle.read_text(encoding="utf-8"))
    normalizer = EntityNormalizer.from_bundle(bundle)
    raw_draft = json.loads(draft_path.read_text(encoding="utf-8"))

    res = validate_archetype_draft(
        raw_draft,
        bundle,
        watermark,
        normalizer=normalizer,
    )
    if not res.passed or res.card is None:
        print(
            f"[promote-draft] FAILED L3 validation for {args.archetype_id} "
            f"({len(res.issues)} issue(s)):",
            file=sys.stderr,
        )
        for iss in res.issues:
            print(
                f"  - [{iss.severity}] {iss.code} @ {iss.field}: {iss.message}",
                file=sys.stderr,
            )
        return 1

    promoted = dict(res.card)
    promoted["verificationStatus"] = "verified"
    if promoted.get("origin") == "agent_synthesized":
        promoted["origin"] = "manual"
    if isinstance(promoted.get("meta"), dict):
        promoted["meta"] = {**promoted["meta"], "status": "active"}

    out_dir = args.out_dir if args.out_dir is not None else (ARCHETYPES_DIR / watermark.season_id)
    out_dir.mkdir(parents=True, exist_ok=True)
    target_path = out_dir / f"{promoted['archetypeId']}.json"
    target_path.write_text(
        json.dumps(promoted, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    if not args.keep_draft:
        draft_path.unlink(missing_ok=True)

    print(
        f"[promote-draft] Promoted {promoted['archetypeId']} -> {target_path} "
        f"(verificationStatus=verified, warnings={sum(1 for i in res.issues if i.severity == 'warning')})"
    )
    return 0


def _cmd_sync_icons(args: argparse.Namespace) -> int:
    t_start = time.perf_counter()
    res = sync_icons(
        bundle_path=args.bundle,
        out_dir=args.out_dir,
        dry_run=args.dry_run,
        skip_existing=args.skip_existing,
        workers=args.workers,
    )
    elapsed = time.perf_counter() - t_start
    unit_ok = len(res["units"])
    unit_total = unit_ok + len(res["missingUnits"])
    bond_ok = len(res["bonds"])
    bond_total = bond_ok + len(res["missingBonds"])
    mb = res["totalBytes"] / (1024 * 1024)
    mode_tag = "DRY-RUN" if res.get("dryRun") else "SYNCED"
    print(
        f"[sync-icons] {mode_tag}: units={unit_ok}/{unit_total} "
        f"(skipped_diy={res.get('skippedDiyCount', 0)}), "
        f"bonds={bond_ok}/{bond_total}, total={mb:.2f} MB ({res['totalBytes']} bytes), "
        f"elapsed={elapsed:.2f}s"
    )
    if res["missingUnits"]:
        print(f"[sync-icons] Missing units: {res['missingUnits']}")
    if res["missingBonds"]:
        print(f"[sync-icons] Missing bonds: {res['missingBonds']}")
    return 0


def main(argv: list[str] | None = None) -> int:
    load_local_env()
    parser = _build_parser()
    args = parser.parse_args(argv)

    if args.command == "sync":
        snap_dir = sync_gamedata(force=args.force, offline=args.offline)
        meta = json.loads((snap_dir / "meta.json").read_text(encoding="utf-8"))
        print(
            f"[sync] Archived {meta['activityId']}_{meta['versionId']} "
            f"({meta['gameDataVersion']}) -> {snap_dir}"
        )
        print(f"[sync] Counts: {json.dumps(meta['counts'], ensure_ascii=False)}")
        return 0

    if args.command == "build":
        bundle_path, manifest_path = build_bundle(
            snapshot_dir=args.snapshot,
            dist_dir=args.dist_dir,
            archetypes_dir=args.archetypes_dir,
            include_drafts=not args.no_drafts,
        )
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        bundle = json.loads(bundle_path.read_text(encoding="utf-8"))
        print(
            f"[build] Built {manifest['seasonId']}_{manifest['patchVersion']} "
            f"({manifest['gameDataVersion']}) -> {bundle_path}"
        )
        print(
            f"[build] Stats: modes={len(bundle['modes'])}, bonds={len(bundle['bonds'])}, "
            f"units={len(bundle['units'])}, equips={len(bundle['equips'])}, "
            f"strategies={len(bundle['strategies'])}, archetypes={len(bundle['archetypes'])}"
        )
        print(f"[build] Manifest SHA-256: {manifest['sha256']}")
        return 0

    if args.command == "all":
        snap_dir = sync_gamedata(force=args.force, offline=args.offline)
        bundle_path, manifest_path = build_bundle(snapshot_dir=snap_dir)
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        print(f"[all] Synced {snap_dir.name} & built {bundle_path} (sha256={manifest['sha256']})")
        return 0

    if args.command == "diff":
        return _cmd_diff(args)

    if args.command == "export-hotwords":
        return _cmd_export_hotwords(args)

    if args.command == "crawl":
        return _cmd_crawl(args)

    if args.command == "extract":
        return _cmd_extract(args)

    if args.command == "validate":
        return _cmd_validate(args)

    if args.command == "promote-draft":
        return _cmd_promote_draft(args)

    if args.command == "sync-icons":
        return _cmd_sync_icons(args)

    return 1


if __name__ == "__main__":
    sys.exit(main())
