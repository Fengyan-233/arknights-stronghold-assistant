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

CONFIG_DIR = PIPELINE_DIR / "config"
ARCHETYPES_DIR = DATA_DIR / "archetypes"
ARCHETYPES_DRAFTS_DIR = ARCHETYPES_DIR / "drafts"
TRANSITION_MODULES_DIR = ARCHETYPES_DIR / "transition_modules"
INBOX_DIR = DATA_DIR / "inbox"
REVIEW_QUEUE_DIR = DATA_DIR / "review_queue"
KNOWLEDGE_DIR = DATA_DIR / "knowledge"
HEURISTICS_PATH = KNOWLEDGE_DIR / "heuristics.yaml"
HOTWORD_PATH = DATA_DIR / "dist" / "funasr_hotword.txt"
