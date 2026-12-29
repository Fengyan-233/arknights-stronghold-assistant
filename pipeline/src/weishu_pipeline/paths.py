"""Centralized filesystem paths for the Stronghold Protocol data pipeline."""

from __future__ import annotations

from pathlib import Path

# pipeline/src/weishu_pipeline/paths.py -> repo root is 3 parents up
PACKAGE_DIR = Path(__file__).resolve().parent
PIPELINE_DIR = PACKAGE_DIR.parent.parent
REPO_ROOT = PIPELINE_DIR.parent

DATA_DIR = REPO_ROOT / "data"
RAW_CACHE_DIR = DATA_DIR / "raw_cache"
SNAPSHOTS_DIR = DATA_DIR / "snapshots"
OVERRIDES_DIR = DATA_DIR / "overrides"
DIST_DIR = DATA_DIR / "dist"
