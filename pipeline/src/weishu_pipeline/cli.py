"""CLI entry point for weishu-pipeline (sync / build / all)."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .build_bundle import build_bundle
from .sync_gamedata import sync_gamedata


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="weishu_pipeline",
        description="Arknights Stronghold Protocol offline data sync & bundle builder",
    )
    sub = parser.add_subparsers(dest="command", required=True)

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

    p_all = sub.add_parser("all", help="Run sync followed by build")
    p_all.add_argument("--force", action="store_true", help="Force re-download raw tables")
    p_all.add_argument("--offline", action="store_true", help="Use cached raw tables")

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
        bundle_path, manifest_path = build_bundle(snapshot_dir=args.snapshot)
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        bundle = json.loads(bundle_path.read_text(encoding="utf-8"))
        print(
            f"[build] Built {manifest['seasonId']}_{manifest['patchVersion']} "
            f"({manifest['gameDataVersion']}) -> {bundle_path}"
        )
        print(
            f"[build] Stats: modes={len(bundle['modes'])}, bonds={len(bundle['bonds'])}, "
            f"units={len(bundle['units'])}, equips={len(bundle['equips'])}, "
            f"strategies={len(bundle['strategies'])}"
        )
        print(f"[build] Manifest SHA-256: {manifest['sha256']}")
        return 0

    if args.command == "all":
        snap_dir = sync_gamedata(force=args.force, offline=args.offline)
        bundle_path, manifest_path = build_bundle(snapshot_dir=snap_dir)
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        print(f"[all] Synced {snap_dir.name} & built {bundle_path} (sha256={manifest['sha256']})")
        return 0

    return 1


if __name__ == "__main__":
    sys.exit(main())
