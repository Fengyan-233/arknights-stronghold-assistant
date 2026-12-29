"""M3 guide collection, extraction, and validation data models & config loaders."""

from __future__ import annotations

import os
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta, timezone, tzinfo
from pathlib import Path
from typing import Any, Literal

import yaml

from .paths import CONFIG_DIR, REPO_ROOT

CN_TIMEZONE = timezone(timedelta(hours=8))
DEFAULT_WATERMARK_PATH = CONFIG_DIR / "patch_watermark.yaml"
DEFAULT_SOURCES_PATH = CONFIG_DIR / "sources.yaml"


def normalize_cookie_text(raw: str) -> str:
    """Normalize raw single- or multi-line cookie text into a clean HTTP Cookie header."""
    parts: list[str] = []
    for line in raw.replace("\r", "").splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        for token in stripped.split(";"):
            t = token.strip()
            if t and "=" in t:
                parts.append(t)
    return "; ".join(parts)


def load_local_env(repo_root: Path = REPO_ROOT) -> list[str]:
    """Load local gitignored secrets from `.env.local` / `.env` and `cookies/*.cookie`.

    Existing non-empty process environment variables always take precedence.
    Returns the list of environment variable names populated (never values).
    """
    loaded: list[str] = []
    for env_name in (".env.local", ".env"):
        env_file = repo_root / env_name
        if not env_file.is_file():
            continue
        for raw_line in env_file.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip()
            if len(val) >= 2 and val[0] == val[-1] and val[0] in ("'", '"'):
                val = val[1:-1].strip()
            if key and val and not os.environ.get(key):
                os.environ[key] = val
                loaded.append(key)

    cookie_files = (
        ("BILI_COOKIE", repo_root / "cookies" / "bilibili.cookie"),
        ("NGA_COOKIE", repo_root / "cookies" / "nga.cookie"),
    )
    for env_key, cookie_path in cookie_files:
        if os.environ.get(env_key) or not cookie_path.is_file():
            continue
        normalized = normalize_cookie_text(cookie_path.read_text(encoding="utf-8"))
        if normalized:
            os.environ[env_key] = normalized
            loaded.append(env_key)

    return loaded

PlatformType = Literal["bilibili", "nga", "heybox"]
SeverityType = Literal["error", "warning"]


def _normalize_changed_entities(raw: dict[str, Any] | None) -> dict[str, list[str]]:
    data = raw or {}
    result: dict[str, list[str]] = {
        "bonds": [str(x) for x in (data.get("bonds") or [])],
        "units": [str(x) for x in (data.get("units") or [])],
        "equips": [str(x) for x in (data.get("equips") or [])],
    }
    for key, val in data.items():
        if key not in result and isinstance(val, list):
            result[str(key)] = [str(x) for x in val]
    return result


def parse_iso_datetime(
    value: str | datetime,
    default_tz: tzinfo = CN_TIMEZONE,
) -> datetime:
    """Parse an ISO-8601 string or datetime into a timezone-aware datetime.

    Naive datetimes or date-only ISO strings inherit `default_tz` (default +08:00).
    """
    if isinstance(value, datetime):
        dt = value
    elif isinstance(value, str):
        text = value.strip()
        if not text:
            raise ValueError("Empty datetime string")
        dt = datetime.fromisoformat(text)
    else:
        raise TypeError(f"Expected str or datetime, got {type(value).__name__}")

    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=default_tz)
    return dt


@dataclass
class WatermarkConfig:
    """First-class patch watermark & changelog configuration (WORK_PLAN §6.2)."""

    season_id: str
    patch_version: str
    patch_effective_date: str
    grace_window_hours: int = 12
    allow_pinned_errata_rescan: bool = True
    major_changelog_summary: list[str] = field(default_factory=list)
    changed_entities: dict[str, list[str]] = field(
        default_factory=lambda: {"bonds": [], "units": [], "equips": []}
    )

    def __post_init__(self) -> None:
        self.changed_entities = _normalize_changed_entities(self.changed_entities)
        self.major_changelog_summary = [str(x) for x in self.major_changelog_summary]
        self.grace_window_hours = int(self.grace_window_hours)
        self.allow_pinned_errata_rescan = bool(self.allow_pinned_errata_rescan)
        # Validate patch_effective_date eagerly so invalid configs fail fast
        parse_iso_datetime(self.patch_effective_date)

    def effective_datetime(self) -> datetime:
        """Return timezone-aware patch effective datetime."""
        return parse_iso_datetime(self.patch_effective_date)

    def cutoff_datetime(self) -> datetime:
        """Return timezone-aware hard cutoff datetime (effective_date - grace_window)."""
        return self.effective_datetime() - timedelta(hours=self.grace_window_hours)

    def to_dict(self) -> dict[str, Any]:
        return {
            "season_id": self.season_id,
            "patch_version": self.patch_version,
            "patch_effective_date": self.patch_effective_date,
            "grace_window_hours": self.grace_window_hours,
            "allow_pinned_errata_rescan": self.allow_pinned_errata_rescan,
            "major_changelog_summary": list(self.major_changelog_summary),
            "changed_entities": {k: list(v) for k, v in self.changed_entities.items()},
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> WatermarkConfig:
        return cls(
            season_id=str(data["season_id"]),
            patch_version=str(data["patch_version"]),
            patch_effective_date=str(data["patch_effective_date"]),
            grace_window_hours=int(data.get("grace_window_hours", 12)),
            allow_pinned_errata_rescan=bool(data.get("allow_pinned_errata_rescan", True)),
            major_changelog_summary=[str(x) for x in (data.get("major_changelog_summary") or [])],
            changed_entities=_normalize_changed_entities(data.get("changed_entities")),
        )


def load_watermark_config(path: Path = DEFAULT_WATERMARK_PATH) -> WatermarkConfig:
    """Load WatermarkConfig from a YAML file."""
    raw = yaml.safe_load(Path(path).read_text(encoding="utf-8"))
    if not isinstance(raw, dict):
        raise ValueError(f"Invalid watermark YAML at {path}: expected mapping")
    return WatermarkConfig.from_dict(raw)


def save_watermark_config(
    cfg: WatermarkConfig,
    path: Path = DEFAULT_WATERMARK_PATH,
) -> Path:
    """Persist WatermarkConfig to a UTF-8 YAML file."""
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    rendered = yaml.safe_dump(
        cfg.to_dict(),
        allow_unicode=True,
        sort_keys=False,
        default_flow_style=False,
    )
    target.write_text(rendered, encoding="utf-8")
    return target


def is_within_watermark(
    published_at: str | datetime,
    watermark: WatermarkConfig,
) -> tuple[bool, str]:
    """Check whether a guide timestamp passes the patch watermark hard cutoff.

    Enforces `published_at >= patch_effective_date - grace_window_hours` using
    timezone-aware ISO-8601 comparison.
    """
    effective_dt = watermark.effective_datetime()
    cutoff_dt = watermark.cutoff_datetime()
    default_tz = effective_dt.tzinfo or CN_TIMEZONE

    try:
        pub_dt = parse_iso_datetime(published_at, default_tz=default_tz)
    except (TypeError, ValueError) as exc:
        return False, f"invalid_published_at: {exc}"

    if pub_dt >= effective_dt:
        return (
            True,
            f"after_patch_effective_date ({pub_dt.isoformat()} >= {effective_dt.isoformat()})",
        )
    if pub_dt >= cutoff_dt:
        return (
            True,
            f"within_grace_window ({pub_dt.isoformat()} >= {cutoff_dt.isoformat()}, grace={watermark.grace_window_hours}h)",
        )
    return (
        False,
        f"before_watermark_cutoff ({pub_dt.isoformat()} < {cutoff_dt.isoformat()})",
    )


@dataclass
class BilibiliSourceConfig:
    """Bilibili collector configuration (secrets referenced via env var name only)."""

    whitelist_ups: list[dict[str, Any]] = field(default_factory=list)
    search_keywords: list[str] = field(default_factory=list)
    min_duration_seconds: int = 120
    min_fav_view_ratio: float = 0.015
    min_coin_view_ratio: float = 0.005
    min_views: int = 500
    min_delay_seconds: float = 1.5
    max_delay_seconds: float = 3.5
    max_daily_quota: int = 80
    cookie_env: str = "BILI_COOKIE"
    user_agent: str = (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    )

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> BilibiliSourceConfig:
        d = data or {}
        return cls(
            whitelist_ups=list(d.get("whitelist_ups") or []),
            search_keywords=[str(x) for x in (d.get("search_keywords") or [])],
            min_duration_seconds=int(d.get("min_duration_seconds", 120)),
            min_fav_view_ratio=float(d.get("min_fav_view_ratio", 0.015)),
            min_coin_view_ratio=float(d.get("min_coin_view_ratio", 0.005)),
            min_views=int(d.get("min_views", 500)),
            min_delay_seconds=float(d.get("min_delay_seconds", 1.5)),
            max_delay_seconds=float(d.get("max_delay_seconds", 3.5)),
            max_daily_quota=int(d.get("max_daily_quota", 80)),
            cookie_env=str(d.get("cookie_env", "BILI_COOKIE")),
            user_agent=str(d.get("user_agent", cls.user_agent)),
        )


@dataclass
class NgaSourceConfig:
    """NGA collector configuration."""

    fid: int = -34587507
    subforum_fids: list[int] = field(default_factory=lambda: [-34587507])
    search_keywords: list[str] = field(default_factory=list)
    output_format: int = 11
    mobile_user_agent: str = "Nga_Official/90400 (Android 14; Mobile)"
    min_delay_seconds: float = 2.0
    max_delay_seconds: float = 4.5
    max_daily_quota: int = 60
    html_fallback_enabled: bool = True
    cookie_env: str = "NGA_COOKIE"

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> NgaSourceConfig:
        d = data or {}
        fid = int(d.get("fid", -34587507))
        raw_subfids = d.get("subforum_fids")
        subforum_fids = [int(x) for x in raw_subfids] if raw_subfids is not None else [fid]
        return cls(
            fid=fid,
            subforum_fids=subforum_fids,
            search_keywords=[str(x) for x in (d.get("search_keywords") or [])],
            output_format=int(d.get("output_format", 11)),
            mobile_user_agent=str(d.get("mobile_user_agent", cls.mobile_user_agent)),
            min_delay_seconds=float(d.get("min_delay_seconds", 2.0)),
            max_delay_seconds=float(d.get("max_delay_seconds", 4.5)),
            max_daily_quota=int(d.get("max_daily_quota", 60)),
            html_fallback_enabled=bool(d.get("html_fallback_enabled", True)),
            cookie_env=str(d.get("cookie_env", "NGA_COOKIE")),
        )


@dataclass
class HeyboxSourceConfig:
    """Heybox share link & local inbox collector configuration."""

    share_url_patterns: list[str] = field(default_factory=list)
    local_inbox_dir: str = "data/inbox"
    playwright_enabled: bool = True
    max_daily_quota: int = 30

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> HeyboxSourceConfig:
        d = data or {}
        return cls(
            share_url_patterns=[str(x) for x in (d.get("share_url_patterns") or [])],
            local_inbox_dir=str(d.get("local_inbox_dir", "data/inbox")),
            playwright_enabled=bool(d.get("playwright_enabled", True)),
            max_daily_quota=int(d.get("max_daily_quota", 30)),
        )


@dataclass
class LlmSourceConfig:
    """OpenAI-compatible LLM & VLM extraction defaults and budget guardrails."""

    base_url: str = "https://api.deepseek.com/v1"
    api_key_env: str = "DEEPSEEK_API_KEY"
    l1_model: str = "deepseek-chat"
    l2_model: str = "deepseek-chat"
    vlm_base_url: str = "https://api.deepseek.com/v1"
    vlm_api_key_env: str = "VLM_API_KEY"
    vlm_model: str = "deepseek-chat"
    timeout_seconds: int = 60
    max_retries: int = 3
    max_tokens_per_run: int = 1500000
    max_cny_budget_per_run: float = 15.0
    l1_max_tokens: int = 512
    l2_max_tokens: int = 4096
    temperature: float = 0.1
    input_price_per_1m_cny: float = 2.0
    output_price_per_1m_cny: float = 3.0

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> LlmSourceConfig:
        d = data or {}
        base_url = str(d.get("base_url", "https://api.deepseek.com/v1"))
        return cls(
            base_url=base_url,
            api_key_env=str(d.get("api_key_env", "DEEPSEEK_API_KEY")),
            l1_model=str(d.get("l1_model", "deepseek-chat")),
            l2_model=str(d.get("l2_model", "deepseek-chat")),
            vlm_base_url=str(d.get("vlm_base_url", base_url)),
            vlm_api_key_env=str(d.get("vlm_api_key_env", "VLM_API_KEY")),
            vlm_model=str(d.get("vlm_model", "deepseek-chat")),
            timeout_seconds=int(d.get("timeout_seconds", 60)),
            max_retries=int(d.get("max_retries", 3)),
            max_tokens_per_run=int(d.get("max_tokens_per_run", 1500000)),
            max_cny_budget_per_run=float(d.get("max_cny_budget_per_run", 15.0)),
            l1_max_tokens=int(d.get("l1_max_tokens", 512)),
            l2_max_tokens=int(d.get("l2_max_tokens", 4096)),
            temperature=float(d.get("temperature", 0.1)),
            input_price_per_1m_cny=float(d.get("input_price_per_1m_cny", 2.0)),
            output_price_per_1m_cny=float(d.get("output_price_per_1m_cny", 3.0)),
        )


@dataclass
class SourcesConfig:
    """Aggregated M3 sources & LLM/VLM configuration loaded from sources.yaml."""

    bilibili: BilibiliSourceConfig = field(default_factory=BilibiliSourceConfig)
    nga: NgaSourceConfig = field(default_factory=NgaSourceConfig)
    heybox: HeyboxSourceConfig = field(default_factory=HeyboxSourceConfig)
    llm: LlmSourceConfig = field(default_factory=LlmSourceConfig)
    raw: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "bilibili": asdict(self.bilibili),
            "nga": asdict(self.nga),
            "heybox": asdict(self.heybox),
            "llm": asdict(self.llm),
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> SourcesConfig:
        return cls(
            bilibili=BilibiliSourceConfig.from_dict(data.get("bilibili")),
            nga=NgaSourceConfig.from_dict(data.get("nga")),
            heybox=HeyboxSourceConfig.from_dict(data.get("heybox")),
            llm=LlmSourceConfig.from_dict(data.get("llm")),
            raw=dict(data),
        )


def load_sources_config(path: Path = DEFAULT_SOURCES_PATH) -> SourcesConfig:
    """Load SourcesConfig from a YAML file."""
    raw = yaml.safe_load(Path(path).read_text(encoding="utf-8"))
    if not isinstance(raw, dict):
        raise ValueError(f"Invalid sources YAML at {path}: expected mapping")
    return SourcesConfig.from_dict(raw)


@dataclass
class RawGuideItem:
    """Normalized guide payload produced by Bilibili, NGA, and Heybox collectors."""

    platform: PlatformType
    source_id: str
    url: str
    title: str
    author: str
    published_at: str
    text_body: str
    ai_summary: str | None = None
    transcript: str | None = None
    pinned_comments: list[str] = field(default_factory=list)
    image_urls: list[str] = field(default_factory=list)
    metrics: dict[str, float] = field(default_factory=dict)
    extra: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> RawGuideItem:
        return cls(
            platform=data["platform"],
            source_id=str(data["source_id"]),
            url=str(data["url"]),
            title=str(data["title"]),
            author=str(data["author"]),
            published_at=str(data["published_at"]),
            text_body=str(data.get("text_body") or ""),
            ai_summary=data.get("ai_summary"),
            transcript=data.get("transcript"),
            pinned_comments=[str(x) for x in (data.get("pinned_comments") or [])],
            image_urls=[str(x) for x in (data.get("image_urls") or [])],
            metrics={str(k): float(v) for k, v in (data.get("metrics") or {}).items()},
            extra=dict(data.get("extra") or {}),
        )


@dataclass
class L1ScreenResult:
    """Stage L1 cheap LLM screening result."""

    is_relevant: bool
    is_outdated_repost: bool
    novelty_score: float
    archetype_hint: str
    reason: str
    tokens_used: int = 0

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> L1ScreenResult:
        return cls(
            is_relevant=bool(data.get("is_relevant", False)),
            is_outdated_repost=bool(data.get("is_outdated_repost", False)),
            novelty_score=float(data.get("novelty_score", 0.0)),
            archetype_hint=str(data.get("archetype_hint") or ""),
            reason=str(data.get("reason") or ""),
            tokens_used=int(data.get("tokens_used", 0)),
        )


@dataclass
class L2ExtractionResult:
    """Stage L2 structured ArchetypeCard extraction result."""

    outdated_content_detected: bool
    outdated_reason: str | None = None
    archetype_draft: dict[str, Any] = field(default_factory=dict)
    evidence_quotes: list[dict[str, Any]] = field(default_factory=list)
    tokens_used: int = 0

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> L2ExtractionResult:
        return cls(
            outdated_content_detected=bool(data.get("outdated_content_detected", False)),
            outdated_reason=data.get("outdated_reason"),
            archetype_draft=dict(data.get("archetype_draft") or {}),
            evidence_quotes=list(data.get("evidence_quotes") or []),
            tokens_used=int(data.get("tokens_used", 0)),
        )


@dataclass
class ValidationIssue:
    """Single deterministic validation error or warning."""

    severity: SeverityType
    code: str
    field: str
    message: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> ValidationIssue:
        return cls(
            severity=data["severity"],
            code=str(data["code"]),
            field=str(data["field"]),
            message=str(data["message"]),
        )


@dataclass
class ValidatedArchetypeResult:
    """Stage L3 deterministic anti-hallucination validation output."""

    passed: bool
    routed_to_review: bool
    card: dict[str, Any] | None
    issues: list[ValidationIssue] = field(default_factory=list)
    normalized_entities: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "passed": self.passed,
            "routed_to_review": self.routed_to_review,
            "card": self.card,
            "issues": [issue.to_dict() for issue in self.issues],
            "normalized_entities": dict(self.normalized_entities),
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> ValidatedArchetypeResult:
        raw_issues = data.get("issues") or []
        issues = [
            i if isinstance(i, ValidationIssue) else ValidationIssue.from_dict(i)
            for i in raw_issues
        ]
        return cls(
            passed=bool(data.get("passed", False)),
            routed_to_review=bool(data.get("routed_to_review", False)),
            card=data.get("card"),
            issues=issues,
            normalized_entities=dict(data.get("normalized_entities") or {}),
        )
