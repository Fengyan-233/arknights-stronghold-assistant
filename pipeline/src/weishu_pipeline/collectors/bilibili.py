"""Bilibili hybrid collector implementing WBI signing and the L0/L1/L2 funnel.

Strictly offline-testable via injectable `httpx.Client` and uses only `httpx`
plus Python stdlib. Optional `curl_cffi` and `yt-dlp` integrations degrade
gracefully when not installed.
"""

from __future__ import annotations

import hashlib
import importlib.util
import os
import random
import re
import shutil
import subprocess
import time
from collections.abc import Callable, Mapping, Sequence
from datetime import datetime
from pathlib import Path
from typing import Any, TypeVar
from urllib.parse import urlencode, urlparse

import httpx

from ..m3_models import (
    BilibiliSourceConfig,
    CN_TIMEZONE,
    RawGuideItem,
    WatermarkConfig,
    is_within_watermark,
    load_sources_config,
    load_watermark_config,
    parse_iso_datetime,
)

BILI_API_BASE = "https://api.bilibili.com"
BILI_NAV_URL = f"{BILI_API_BASE}/x/web-interface/nav"
BILI_SPACE_ARC_SEARCH_URL = f"{BILI_API_BASE}/x/space/wbi/arc/search"
BILI_SEARCH_TYPE_URL = f"{BILI_API_BASE}/x/web-interface/wbi/search/type"
BILI_VIEW_URL = f"{BILI_API_BASE}/x/web-interface/view"
BILI_CONCLUSION_URL = f"{BILI_API_BASE}/x/web-interface/view/conclusion/get"
BILI_PLAYER_V2_URL = f"{BILI_API_BASE}/x/player/wbi/v2"
BILI_REPLY_MAIN_URL = f"{BILI_API_BASE}/x/v2/reply/wbi/main"
BILI_OPUS_DETAIL_URL = f"{BILI_API_BASE}/x/polymer/web-dynamic/v1/opus/detail"

# Standard Bilibili WBI 64-byte mixin permutation table
MIXIN_KEY_ENC_TAB: tuple[int, ...] = (
    46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
    27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
    37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4,
    22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
)

WBI_FILTER_CHARS = "!'()*"
RATE_LIMIT_API_CODES = frozenset({-352, -412})
RATE_LIMIT_HTTP_CODES = frozenset({412, 429})

_HTML_TAG_RE = re.compile(r"<[^>]+>")

TItem = TypeVar("TItem", dict[str, Any], RawGuideItem)


class BilibiliCollectorError(RuntimeError):
    """Base error raised by the Bilibili collector."""


class BilibiliRateLimitError(BilibiliCollectorError):
    """Raised when Bilibili returns anti-risk/rate-limit signals (-352/-412 or HTTP 412)."""

    def __init__(
        self,
        message: str,
        *,
        code: int | None = None,
        status_code: int | None = None,
        url: str | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.status_code = status_code
        self.url = url


# ---------------------------------------------------------------------------
# WBI Signature
# ---------------------------------------------------------------------------


def get_mixin_key(orig: str) -> str:
    """Derive the 32-character WBI mixin key from concatenated `img_key + sub_key`."""
    if len(orig) < 64:
        raise ValueError(
            f"WBI key source must be at least 64 characters (got {len(orig)})"
        )
    return "".join(orig[idx] for idx in MIXIN_KEY_ENC_TAB)[:32]


def sign_wbi_params(
    params: Mapping[str, Any],
    img_key: str,
    sub_key: str,
    wts: int | None = None,
) -> dict[str, str]:
    """Sign Bilibili query parameters using WBI (`wts` + MD5 `w_rid`).

    Steps per Bilibili WBI spec:
    1. Derive 32-char mixin key from `img_key + sub_key`.
    2. Inject integer unix timestamp `wts`.
    3. Sort parameters lexicographically by key.
    4. Strip characters in `!'()*` from each stringified value.
    5. Compute `w_rid = md5(urlencode(cleaned) + mixin_key)`.
    """
    mixin_key = get_mixin_key(img_key + sub_key)
    timestamp = int(round(time.time()) if wts is None else wts)

    merged: dict[str, Any] = {
        str(k): v for k, v in params.items() if v is not None and k != "w_rid"
    }
    merged["wts"] = timestamp

    cleaned: dict[str, str] = {}
    for key in sorted(merged.keys()):
        raw_val = str(merged[key])
        cleaned[key] = "".join(ch for ch in raw_val if ch not in WBI_FILTER_CHARS)

    query = urlencode(cleaned)
    w_rid = hashlib.md5((query + mixin_key).encode("utf-8")).hexdigest()
    cleaned["w_rid"] = w_rid
    return cleaned


def extract_wbi_key_from_url(url: str) -> str:
    """Extract the WBI key stem from a `/bfs/wbi/<key>.png` URL."""
    path = urlparse(url).path
    filename = path.rsplit("/", 1)[-1]
    stem = filename.split(".", 1)[0]
    if not stem:
        raise ValueError(f"Unable to extract WBI key from URL: {url!r}")
    return stem


# ---------------------------------------------------------------------------
# Anti-Risk Auth, Headers, Optional curl_cffi & Response Checking
# ---------------------------------------------------------------------------


def has_curl_cffi() -> bool:
    """Return True if optional `curl_cffi` TLS-fingerprint client is installed."""
    return importlib.util.find_spec("curl_cffi") is not None


def load_cookie_from_env(
    config: BilibiliSourceConfig | None = None,
    *,
    env: Mapping[str, str] | None = None,
) -> str:
    """Read Bilibili Cookie string from configured env var (never hardcoded)."""
    env_map = os.environ if env is None else env
    env_var = config.cookie_env if config is not None else "BILI_COOKIE"
    return env_map.get(env_var, "").strip()


def _merge_cookie_with_ticket(cookie: str, bili_ticket: str | None) -> str:
    parts = [segment.strip() for segment in cookie.split(";") if segment.strip()]
    if bili_ticket:
        ticket_clean = bili_ticket.strip()
        if ticket_clean and not any(p.startswith("bili_ticket=") for p in parts):
            parts.append(f"bili_ticket={ticket_clean}")
    return "; ".join(parts)


def build_bilibili_headers(
    config: BilibiliSourceConfig | None = None,
    *,
    cookie: str | None = None,
    bili_ticket: str | None = None,
    referer: str = "https://www.bilibili.com/",
    env: Mapping[str, str] | None = None,
) -> dict[str, str]:
    """Construct browser-like Bilibili request headers with env-sourced Cookie."""
    cfg = config or BilibiliSourceConfig()
    env_map = os.environ if env is None else env

    resolved_cookie = (
        cookie.strip()
        if cookie is not None
        else load_cookie_from_env(cfg, env=env_map)
    )
    resolved_ticket = (
        bili_ticket
        if bili_ticket is not None
        else env_map.get("BILI_TICKET", "").strip() or None
    )
    merged_cookie = _merge_cookie_with_ticket(resolved_cookie, resolved_ticket)

    headers: dict[str, str] = {
        "User-Agent": cfg.user_agent,
        "Referer": referer,
        "Origin": "https://www.bilibili.com",
        "Accept": "application/json, text/plain, */*",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    }
    if merged_cookie:
        headers["Cookie"] = merged_cookie
    return headers


def check_bilibili_response(
    response: httpx.Response,
    payload: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Validate HTTP status & Bilibili API JSON code, raising on anti-risk blocks."""
    url = str(response.url)
    if response.status_code in RATE_LIMIT_HTTP_CODES:
        raise BilibiliRateLimitError(
            f"Bilibili anti-risk HTTP {response.status_code} for {url}",
            status_code=response.status_code,
            url=url,
        )

    response.raise_for_status()
    data = payload if payload is not None else response.json()
    if not isinstance(data, dict):
        raise BilibiliCollectorError(f"Expected JSON object from {url}, got {type(data).__name__}")

    code = data.get("code")
    if isinstance(code, int) and code in RATE_LIMIT_API_CODES:
        msg = str(data.get("message") or data.get("msg") or "anti-risk triggered")
        raise BilibiliRateLimitError(
            f"Bilibili anti-risk API code {code}: {msg}",
            code=code,
            status_code=response.status_code,
            url=url,
        )

    return data


def fetch_wbi_keys(
    client: httpx.Client,
    *,
    headers: Mapping[str, str] | None = None,
) -> tuple[str, str]:
    """Fetch current WBI `(img_key, sub_key)` from `/x/web-interface/nav`."""
    resp = client.get(BILI_NAV_URL, headers=dict(headers or {}))
    payload = check_bilibili_response(resp)
    wbi_img = (payload.get("data") or {}).get("wbi_img") or {}
    img_url = str(wbi_img.get("img_url") or "")
    sub_url = str(wbi_img.get("sub_url") or "")
    if not img_url or not sub_url:
        raise BilibiliCollectorError("Missing wbi_img.img_url/sub_url in nav response")
    return extract_wbi_key_from_url(img_url), extract_wbi_key_from_url(sub_url)


# ---------------------------------------------------------------------------
# Timestamp, Duration & Text Helpers
# ---------------------------------------------------------------------------


def parse_duration_seconds(value: int | float | str | None) -> int:
    """Parse Bilibili video duration from integer seconds or `MM:SS` / `HH:MM:SS` string."""
    if value is None:
        return 0
    if isinstance(value, (int, float)):
        return max(0, int(value))
    text = str(value).strip()
    if not text:
        return 0
    if text.isdigit():
        return int(text)
    parts = text.split(":")
    try:
        nums = [int(p) for p in parts]
    except ValueError:
        return 0
    if len(nums) == 2:
        return max(0, nums[0] * 60 + nums[1])
    if len(nums) == 3:
        return max(0, nums[0] * 3600 + nums[1] * 60 + nums[2])
    return 0


def format_timestamp_mmss(seconds: int | float) -> str:
    """Format seconds into `[MM:SS]` or `[H:MM:SS]` for readable transcripts/outlines."""
    total = max(0, int(seconds))
    hours, rem = divmod(total, 3600)
    minutes, secs = divmod(rem, 60)
    if hours > 0:
        return f"{hours}:{minutes:02d}:{secs:02d}"
    return f"{minutes:02d}:{secs:02d}"


def normalize_bili_published_at(value: int | float | str | datetime | None) -> str:
    """Convert Unix epoch seconds or ISO string to timezone-aware +08:00 ISO-8601."""
    if value is None:
        return ""
    if isinstance(value, datetime):
        return parse_iso_datetime(value, default_tz=CN_TIMEZONE).isoformat()
    if isinstance(value, (int, float)):
        return datetime.fromtimestamp(float(value), tz=CN_TIMEZONE).isoformat()
    text = str(value).strip()
    if not text:
        return ""
    if text.isdigit():
        return datetime.fromtimestamp(int(text), tz=CN_TIMEZONE).isoformat()
    return parse_iso_datetime(text, default_tz=CN_TIMEZONE).isoformat()


def _strip_html(text: str) -> str:
    return _HTML_TAG_RE.sub("", text).strip()


# ---------------------------------------------------------------------------
# L0 Zero-Cost Rule Filter
# ---------------------------------------------------------------------------


def _extract_candidate_fields(item: dict[str, Any] | RawGuideItem) -> dict[str, Any]:
    if isinstance(item, RawGuideItem):
        metrics = item.metrics
        extra = item.extra
        raw_pub = item.published_at
        duration = parse_duration_seconds(metrics.get("duration", extra.get("duration")))
        views = float(metrics.get("views", metrics.get("play", metrics.get("view", 0.0))))
        favorites = float(metrics.get("favorites", metrics.get("favorite", 0.0)))
        has_coins = "coins" in metrics or "coin" in metrics
        coins = float(metrics.get("coins", metrics.get("coin", 0.0))) if has_coins else None
        mid = int(extra.get("mid", extra.get("up_mid", 0)) or 0)
        is_whitelist = bool(extra.get("is_whitelist", False))
    else:
        metrics = item.get("metrics") if isinstance(item.get("metrics"), dict) else {}
        stat = item.get("stat") if isinstance(item.get("stat"), dict) else {}
        raw_pub = (
            item.get("published_at")
            if item.get("published_at") is not None
            else item.get("pubdate", item.get("created"))
        )
        duration = parse_duration_seconds(
            item.get("duration", item.get("length", metrics.get("duration")))
        )
        views = float(
            item.get(
                "views",
                item.get(
                    "view",
                    item.get(
                        "play",
                        stat.get("view", metrics.get("views", 0)),
                    ),
                ),
            )
            or 0
        )
        favorites = float(
            item.get(
                "favorites",
                item.get(
                    "favorite",
                    stat.get("favorite", metrics.get("favorites", 0)),
                ),
            )
            or 0
        )
        raw_coins = item.get(
            "coins",
            item.get("coin", stat.get("coin", metrics.get("coins"))),
        )
        coins = float(raw_coins) if raw_coins is not None else None
        owner = item.get("owner") if isinstance(item.get("owner"), dict) else {}
        mid = int(item.get("mid", item.get("up_mid", owner.get("mid", 0))) or 0)
        is_whitelist = bool(item.get("is_whitelist", False))

    return {
        "published_at": normalize_bili_published_at(raw_pub),
        "duration": duration,
        "views": views,
        "favorites": favorites,
        "coins": coins,
        "mid": mid,
        "is_whitelist": is_whitelist,
    }


def filter_l0_candidates(
    items: Sequence[TItem],
    watermark: WatermarkConfig,
    config: BilibiliSourceConfig | None = None,
    *,
    top_n: int | None = None,
    whitelist_mids: set[int] | None = None,
    errata_rescan_out: list[TItem] | None = None,
) -> list[TItem]:
    """Apply zero-cost L0 filtering (watermark cutoff + duration + engagement ratios).

    Hard rules:
    1. Watermark cutoff via `is_within_watermark(published_at, watermark)` blocks
       100% of pre-watermark items from normal ingestion.
    2. When `watermark.allow_pinned_errata_rescan` is True and `errata_rescan_out`
       is provided, pre-watermark whitelisted items are collected into
       `errata_rescan_out` for pinned-comment-only hotfix errata rescanning without
       entering the normal candidate stream.
    3. Enforces `min_duration_seconds`, `min_views`, `min_fav_view_ratio`, and
       `min_coin_view_ratio` (when coin count is present).
    4. Returns candidates sorted descending by engagement quality score, capped at `top_n`.
    """
    cfg = config or BilibiliSourceConfig()
    limit = cfg.max_daily_quota if top_n is None else max(0, int(top_n))

    configured_mids: set[int] = set(whitelist_mids or set())
    for entry in cfg.whitelist_ups:
        if isinstance(entry, dict) and entry.get("enabled", True):
            mid_val = int(entry.get("mid") or 0)
            if mid_val > 0:
                configured_mids.add(mid_val)

    scored: list[tuple[tuple[float, float, float], TItem]] = []

    for item in items:
        fields = _extract_candidate_fields(item)
        is_wl = fields["is_whitelist"] or (
            fields["mid"] > 0 and fields["mid"] in configured_mids
        )

        passed_watermark, _reason = is_within_watermark(fields["published_at"], watermark)
        if not passed_watermark:
            if (
                watermark.allow_pinned_errata_rescan
                and errata_rescan_out is not None
                and is_wl
            ):
                errata_rescan_out.append(item)
            continue

        if fields["duration"] < cfg.min_duration_seconds:
            continue

        views = fields["views"]
        if views <= 0 or views < cfg.min_views:
            continue

        fav_ratio = fields["favorites"] / views
        if fav_ratio < cfg.min_fav_view_ratio:
            continue

        coins = fields["coins"]
        coin_ratio = (coins / views) if coins is not None else 0.0
        if coins is not None and coin_ratio < cfg.min_coin_view_ratio:
            continue

        # Composite score: emphasize fav/coin quality while respecting view scale & whitelist
        wl_bonus = 0.01 if is_wl else 0.0
        score = (fav_ratio * 2.0) + (coin_ratio * 3.0) + wl_bonus
        scored.append(((score, fav_ratio, views), item))

    scored.sort(key=lambda pair: pair[0], reverse=True)
    return [item for _, item in scored[:limit]]


# ---------------------------------------------------------------------------
# L1 AI Conclusion Parser
# ---------------------------------------------------------------------------


def fetch_ai_summary(
    client: httpx.Client,
    bvid: str,
    cid: int,
    up_mid: int,
    wbi_keys: tuple[str, str],
    *,
    headers: Mapping[str, str] | None = None,
    wts: int | None = None,
) -> str | None:
    """Fetch official Bilibili AI video conclusion via `/x/web-interface/view/conclusion/get`."""
    params = sign_wbi_params(
        {"bvid": bvid, "cid": int(cid), "up_mid": int(up_mid)},
        wbi_keys[0],
        wbi_keys[1],
        wts=wts,
    )
    resp = client.get(BILI_CONCLUSION_URL, params=params, headers=dict(headers or {}))
    payload = check_bilibili_response(resp)
    if payload.get("code") != 0:
        return None

    data = payload.get("data") or {}
    if data.get("code", 0) != 0:
        return None

    model_result = data.get("model_result") or {}
    summary = str(model_result.get("summary") or "").strip()
    outlines = model_result.get("outline") or []

    lines: list[str] = []
    if summary:
        lines.append(summary)

    for section in outlines:
        if not isinstance(section, dict):
            continue
        sec_title = str(section.get("title") or "").strip()
        sec_ts = section.get("timestamp")
        if sec_title:
            prefix = f"[{format_timestamp_mmss(sec_ts)}] " if sec_ts is not None else ""
            lines.append(f"- {prefix}{sec_title}")
        for part in section.get("part_outline") or []:
            if not isinstance(part, dict):
                continue
            content = str(part.get("content") or "").strip()
            if not content:
                continue
            part_ts = part.get("timestamp")
            prefix = f"[{format_timestamp_mmss(part_ts)}] " if part_ts is not None else ""
            lines.append(f"  * {prefix}{content}")

    return "\n".join(lines).strip() or None


# ---------------------------------------------------------------------------
# L2 Video Detail, Subtitles, Pinned Comments, Opus & yt-dlp Audio
# ---------------------------------------------------------------------------


def fetch_video_detail(
    client: httpx.Client,
    bvid: str,
    *,
    headers: Mapping[str, str] | None = None,
) -> dict[str, Any]:
    """Fetch video metadata (`aid`, `cid`, `stat`, `desc`, `pubdate`) from `/x/web-interface/view`."""
    resp = client.get(BILI_VIEW_URL, params={"bvid": bvid}, headers=dict(headers or {}))
    payload = check_bilibili_response(resp)
    if payload.get("code") != 0 or not isinstance(payload.get("data"), dict):
        raise BilibiliCollectorError(
            f"Failed to fetch video detail for {bvid}: code={payload.get('code')} msg={payload.get('message')}"
        )
    return payload["data"]


def _select_best_subtitle(subtitles: Sequence[dict[str, Any]]) -> dict[str, Any] | None:
    preferred_langs = ("zh-CN", "zh-Hans", "ai-zh", "zh-HK", "zh-TW")
    valid = [
        sub for sub in subtitles
        if isinstance(sub, dict) and str(sub.get("subtitle_url") or "").strip()
    ]
    if not valid:
        return None
    for lang in preferred_langs:
        for sub in valid:
            if str(sub.get("lan") or "") == lang:
                return sub
    return valid[0]


def fetch_subtitles(
    client: httpx.Client,
    bvid: str,
    cid: int,
    wbi_keys: tuple[str, str],
    *,
    headers: Mapping[str, str] | None = None,
    wts: int | None = None,
) -> str | None:
    """Fetch official CC/AI subtitle track via `/x/player/wbi/v2` into timestamped text."""
    params = sign_wbi_params(
        {"bvid": bvid, "cid": int(cid)},
        wbi_keys[0],
        wbi_keys[1],
        wts=wts,
    )
    req_headers = dict(headers or {})
    resp = client.get(BILI_PLAYER_V2_URL, params=params, headers=req_headers)
    payload = check_bilibili_response(resp)
    if payload.get("code") != 0:
        return None

    subtitle_block = (payload.get("data") or {}).get("subtitle") or {}
    subtitles = subtitle_block.get("subtitles") or []
    selected = _select_best_subtitle(subtitles)
    if selected is None:
        return None

    sub_url = str(selected["subtitle_url"]).strip()
    if sub_url.startswith("//"):
        sub_url = "https:" + sub_url

    sub_resp = client.get(sub_url, headers=req_headers)
    if sub_resp.status_code in RATE_LIMIT_HTTP_CODES:
        raise BilibiliRateLimitError(
            f"Bilibili anti-risk HTTP {sub_resp.status_code} fetching subtitle {sub_url}",
            status_code=sub_resp.status_code,
            url=sub_url,
        )
    sub_resp.raise_for_status()
    sub_json = sub_resp.json()
    body = sub_json.get("body") if isinstance(sub_json, dict) else None
    if not isinstance(body, list):
        return None

    lines: list[str] = []
    for entry in body:
        if not isinstance(entry, dict):
            continue
        text = str(entry.get("content") or "").strip()
        if not text:
            continue
        start_sec = entry.get("from", 0)
        lines.append(f"[{format_timestamp_mmss(start_sec)}] {text}")

    return "\n".join(lines).strip() or None


def fetch_pinned_comments(
    client: httpx.Client,
    aid: int,
    wbi_keys: tuple[str, str],
    *,
    headers: Mapping[str, str] | None = None,
    wts: int | None = None,
) -> list[str]:
    """Fetch UP pinned/top comments from `/x/v2/reply/wbi/main` (hotfix errata source)."""
    params = sign_wbi_params(
        {
            "oid": int(aid),
            "type": 1,
            "mode": 3,
            "pagination_str": '{"offset":""}',
            "plat": 1,
            "web_location": 1315875,
        },
        wbi_keys[0],
        wbi_keys[1],
        wts=wts,
    )
    resp = client.get(BILI_REPLY_MAIN_URL, params=params, headers=dict(headers or {}))
    payload = check_bilibili_response(resp)
    if payload.get("code") != 0:
        return []

    data = payload.get("data") or {}
    candidates: list[dict[str, Any]] = []

    upper_block = data.get("upper")
    if isinstance(upper_block, dict) and isinstance(upper_block.get("top"), dict):
        candidates.append(upper_block["top"])

    top_block = data.get("top")
    if isinstance(top_block, dict) and isinstance(top_block.get("upper"), dict):
        candidates.append(top_block["upper"])

    top_replies = data.get("top_replies")
    if isinstance(top_replies, list):
        candidates.extend(r for r in top_replies if isinstance(r, dict))

    seen: set[str] = set()
    pinned_texts: list[str] = []
    for reply in candidates:
        content = reply.get("content") or {}
        message = str(content.get("message") or "").strip()
        if message and message not in seen:
            seen.add(message)
            pinned_texts.append(message)

    return pinned_texts


def fetch_opus_detail(
    client: httpx.Client,
    opus_id: str | int,
    *,
    headers: Mapping[str, str] | None = None,
    bili_ticket: str | None = None,
) -> dict[str, Any]:
    """Extract text body and infographic image URLs from `/x/polymer/web-dynamic/v1/opus/detail`."""
    req_headers = dict(headers or {})
    if bili_ticket:
        existing_cookie = req_headers.get("Cookie", "")
        req_headers["Cookie"] = _merge_cookie_with_ticket(existing_cookie, bili_ticket)

    opus_str = str(opus_id).strip()
    resp = client.get(
        BILI_OPUS_DETAIL_URL,
        params={"id": opus_str},
        headers=req_headers,
    )
    payload = check_bilibili_response(resp)
    if payload.get("code") != 0:
        raise BilibiliCollectorError(
            f"Failed to fetch opus {opus_str}: code={payload.get('code')} msg={payload.get('message')}"
        )

    item = (payload.get("data") or {}).get("item") or {}
    basic = item.get("basic") or {}
    modules = item.get("modules") or []

    title = str(basic.get("title") or "").strip()
    author = ""
    mid = 0
    published_at = ""
    text_parts: list[str] = []
    image_urls: list[str] = []
    seen_imgs: set[str] = set()

    def _add_image(raw_url: Any) -> None:
        url_str = str(raw_url or "").strip()
        if not url_str:
            return
        if url_str.startswith("//"):
            url_str = "https:" + url_str
        if url_str not in seen_imgs:
            seen_imgs.add(url_str)
            image_urls.append(url_str)

    for module in modules:
        if not isinstance(module, dict):
            continue
        mtype = str(module.get("module_type") or "")

        if mtype == "MODULE_TYPE_TITLE":
            mod_title = (module.get("module_title") or {}).get("text")
            if mod_title:
                title = str(mod_title).strip()

        elif mtype == "MODULE_TYPE_AUTHOR":
            mod_author = module.get("module_author") or {}
            author = str(mod_author.get("name") or author).strip()
            mid = int(mod_author.get("mid") or mid or 0)
            pub_ts = mod_author.get("pub_ts")
            if pub_ts:
                published_at = normalize_bili_published_at(pub_ts)

        elif mtype == "MODULE_TYPE_TOP":
            display = (module.get("module_top") or {}).get("display") or {}
            album = display.get("album") or {}
            for pic in album.get("pics") or []:
                if isinstance(pic, dict):
                    _add_image(pic.get("url"))

        elif mtype == "MODULE_TYPE_CONTENT":
            paragraphs = (module.get("module_content") or {}).get("paragraphs") or []
            for para in paragraphs:
                if not isinstance(para, dict):
                    continue
                para_type = para.get("para_type")
                if para_type in (1, 4):
                    nodes = (para.get("text") or {}).get("nodes") or []
                    buf: list[str] = []
                    for node in nodes:
                        if not isinstance(node, dict):
                            continue
                        word = (node.get("word") or {}).get("words")
                        if word:
                            buf.append(str(word))
                        rich = (node.get("rich") or {}).get("text")
                        if rich:
                            buf.append(str(rich))
                    line = "".join(buf).strip()
                    if line:
                        text_parts.append(line)
                elif para_type == 2:
                    pics = (para.get("pic") or {}).get("pics") or []
                    for pic in pics:
                        if isinstance(pic, dict):
                            _add_image(pic.get("url"))

    return {
        "opus_id": opus_str,
        "url": f"https://www.bilibili.com/opus/{opus_str}",
        "title": title,
        "author": author,
        "mid": mid,
        "published_at": published_at,
        "text": "\n".join(text_parts).strip(),
        "image_urls": image_urls,
    }


def build_ytdlp_audio_command(
    url: str,
    output_dir: str | Path,
    browser: str | None = None,
    *,
    audio_format: str = "30216",
    ytdlp_bin: str = "yt-dlp",
) -> list[str]:
    """Build `yt-dlp -f 30216` command for lightweight 64kbps m4a audio download."""
    out_template = str(Path(output_dir) / "%(id)s.%(ext)s")
    cmd: list[str] = [ytdlp_bin]
    if browser:
        cmd.extend(["--cookies-from-browser", browser])
    cmd.extend(["-f", str(audio_format), "--no-playlist", "-o", out_template, url])
    return cmd


def download_audio_ytdlp(
    url: str,
    output_dir: str | Path,
    browser: str | None = None,
    *,
    audio_format: str = "30216",
    which_fn: Callable[[str], str | None] = shutil.which,
    runner: Callable[..., Any] = subprocess.run,
) -> Path | None:
    """Download 64kbps m4a audio via `yt-dlp`, returning None gracefully if `yt-dlp` is absent."""
    ytdlp_path = which_fn("yt-dlp")
    if not ytdlp_path:
        return None

    target_dir = Path(output_dir)
    target_dir.mkdir(parents=True, exist_ok=True)
    before_files = set(target_dir.iterdir())

    cmd = build_ytdlp_audio_command(
        url,
        target_dir,
        browser=browser,
        audio_format=audio_format,
        ytdlp_bin=ytdlp_path,
    )
    runner(cmd, check=True, capture_output=True, text=True)

    after_files = set(target_dir.iterdir())
    created = sorted(after_files - before_files)
    if created:
        return created[0]
    m4a_files = sorted(target_dir.glob("*.m4a"))
    return m4a_files[-1] if m4a_files else None


# ---------------------------------------------------------------------------
# Top-Level BilibiliCollector
# ---------------------------------------------------------------------------


class BilibiliCollector:
    """Hybrid Bilibili collector orchestrating WBI auth, L0 filtering, and L1/L2 extraction."""

    def __init__(
        self,
        config: BilibiliSourceConfig | None = None,
        watermark: WatermarkConfig | None = None,
        *,
        client: httpx.Client | None = None,
        cookie: str | None = None,
        bili_ticket: str | None = None,
        wbi_keys: tuple[str, str] | None = None,
        sleep_fn: Callable[[float], None] | None = None,
        rng: random.Random | None = None,
        env: Mapping[str, str] | None = None,
    ) -> None:
        self.config = config if config is not None else load_sources_config().bilibili
        self.watermark = watermark if watermark is not None else load_watermark_config()
        self.headers = build_bilibili_headers(
            self.config,
            cookie=cookie,
            bili_ticket=bili_ticket,
            env=env,
        )
        self._bili_ticket = bili_ticket
        self._wbi_keys = wbi_keys
        self._sleep_fn = sleep_fn if sleep_fn is not None else time.sleep
        self._rng = rng if rng is not None else random.Random()
        self._owns_client = client is None
        self.client = (
            client
            if client is not None
            else httpx.Client(timeout=30.0, follow_redirects=True, headers=self.headers)
        )

    def close(self) -> None:
        if self._owns_client:
            self.client.close()

    def __enter__(self) -> BilibiliCollector:
        return self

    def __exit__(self, *args: object) -> None:
        self.close()

    def _rate_limit_delay(self) -> None:
        lo = max(0.0, float(self.config.min_delay_seconds))
        hi = max(lo, float(self.config.max_delay_seconds))
        if hi > 0:
            self._sleep_fn(self._rng.uniform(lo, hi))

    def ensure_wbi_keys(self) -> tuple[str, str]:
        if self._wbi_keys is None:
            self._wbi_keys = fetch_wbi_keys(self.client, headers=self.headers)
        return self._wbi_keys

    def _enrich_candidate_detail(self, candidate: dict[str, Any]) -> dict[str, Any]:
        bvid = str(candidate.get("bvid") or "").strip()
        if not bvid:
            return candidate
        detail = fetch_video_detail(self.client, bvid, headers=self.headers)
        stat = detail.get("stat") or {}
        owner = detail.get("owner") or {}
        enriched = dict(candidate)
        enriched.update(
            {
                "bvid": detail.get("bvid") or bvid,
                "aid": int(detail.get("aid") or candidate.get("aid") or 0),
                "cid": int(detail.get("cid") or candidate.get("cid") or 0),
                "title": str(detail.get("title") or candidate.get("title") or ""),
                "author": str(owner.get("name") or candidate.get("author") or ""),
                "mid": int(owner.get("mid") or candidate.get("mid") or 0),
                "published_at": normalize_bili_published_at(
                    detail.get("pubdate") or candidate.get("published_at")
                ),
                "duration": parse_duration_seconds(
                    detail.get("duration") or candidate.get("duration")
                ),
                "description": str(detail.get("desc") or candidate.get("description") or ""),
                "pic": str(detail.get("pic") or candidate.get("pic") or ""),
                "views": float(stat.get("view", candidate.get("views", 0)) or 0),
                "favorites": float(stat.get("favorite", candidate.get("favorites", 0)) or 0),
                "coins": float(stat.get("coin", candidate.get("coins", 0)) or 0),
                "likes": float(stat.get("like", candidate.get("likes", 0)) or 0),
            }
        )
        return enriched

    def _build_guide_item(
        self,
        candidate: dict[str, Any],
        wbi_keys: tuple[str, str],
        *,
        fetch_l1_l2: bool = True,
    ) -> RawGuideItem:
        bvid = str(candidate["bvid"])
        aid = int(candidate.get("aid") or 0)
        cid = int(candidate.get("cid") or 0)
        mid = int(candidate.get("mid") or 0)

        ai_summary: str | None = None
        transcript: str | None = None
        pinned_comments: list[str] = []

        if fetch_l1_l2:
            if cid > 0 and mid > 0:
                ai_summary = fetch_ai_summary(
                    self.client, bvid, cid, mid, wbi_keys, headers=self.headers
                )
            if cid > 0:
                transcript = fetch_subtitles(
                    self.client, bvid, cid, wbi_keys, headers=self.headers
                )
            if aid > 0:
                pinned_comments = fetch_pinned_comments(
                    self.client, aid, wbi_keys, headers=self.headers
                )

        views = float(candidate.get("views", 0) or 0)
        favorites = float(candidate.get("favorites", 0) or 0)
        coins = float(candidate.get("coins", 0) or 0)
        duration = float(parse_duration_seconds(candidate.get("duration")))

        pic = str(candidate.get("pic") or "").strip()
        if pic.startswith("//"):
            pic = "https:" + pic
        image_urls = [pic] if pic else []

        return RawGuideItem(
            platform="bilibili",
            source_id=bvid,
            url=f"https://www.bilibili.com/video/{bvid}",
            title=str(candidate.get("title") or "").strip(),
            author=str(candidate.get("author") or "").strip(),
            published_at=normalize_bili_published_at(candidate.get("published_at")),
            text_body=str(candidate.get("description") or "").strip(),
            ai_summary=ai_summary,
            transcript=transcript,
            pinned_comments=pinned_comments,
            image_urls=image_urls,
            metrics={
                "views": views,
                "favorites": favorites,
                "coins": coins,
                "duration": duration,
                "fav_view_ratio": (favorites / views) if views > 0 else 0.0,
                "coin_view_ratio": (coins / views) if views > 0 else 0.0,
            },
            extra={
                "bvid": bvid,
                "aid": aid,
                "cid": cid,
                "mid": mid,
                "is_whitelist": bool(candidate.get("is_whitelist", False)),
            },
        )

    def collect_from_whitelist(
        self,
        mids: Sequence[int] | None = None,
        *,
        page: int = 1,
        page_size: int = 30,
        fetch_details: bool = True,
        top_n: int | None = None,
    ) -> list[RawGuideItem]:
        """Collect recent guides from whitelisted UPs via `/x/space/wbi/arc/search`."""
        target_mids: list[int] = []
        if mids is not None:
            target_mids = [int(m) for m in mids if int(m) > 0]
        else:
            for entry in self.config.whitelist_ups:
                if isinstance(entry, dict) and entry.get("enabled", False):
                    mid_val = int(entry.get("mid") or 0)
                    if mid_val > 0:
                        target_mids.append(mid_val)

        if not target_mids:
            return []

        wbi_keys = self.ensure_wbi_keys()
        raw_candidates: list[dict[str, Any]] = []
        seen_bvids: set[str] = set()

        for mid in target_mids:
            params = sign_wbi_params(
                {"mid": mid, "pn": page, "ps": page_size, "order": "pubdate"},
                wbi_keys[0],
                wbi_keys[1],
            )
            resp = self.client.get(
                BILI_SPACE_ARC_SEARCH_URL, params=params, headers=self.headers
            )
            payload = check_bilibili_response(resp)
            vlist = (((payload.get("data") or {}).get("list") or {}).get("vlist")) or []
            for entry in vlist:
                if not isinstance(entry, dict):
                    continue
                bvid = str(entry.get("bvid") or "").strip()
                if not bvid or bvid in seen_bvids:
                    continue
                pub_iso = normalize_bili_published_at(entry.get("created"))
                # Early zero-cost watermark & duration gate before any detail call
                ok_wm, _ = is_within_watermark(pub_iso, self.watermark)
                if not ok_wm:
                    continue
                dur = parse_duration_seconds(entry.get("length"))
                if dur < self.config.min_duration_seconds:
                    continue
                seen_bvids.add(bvid)
                cand: dict[str, Any] = {
                    "bvid": bvid,
                    "aid": int(entry.get("aid") or 0),
                    "title": str(entry.get("title") or "").strip(),
                    "author": str(entry.get("author") or "").strip(),
                    "mid": int(entry.get("mid") or mid),
                    "published_at": pub_iso,
                    "duration": dur,
                    "views": float(entry.get("play") or 0),
                    "description": str(entry.get("description") or "").strip(),
                    "pic": str(entry.get("pic") or "").strip(),
                    "is_whitelist": True,
                }
                if fetch_details:
                    self._rate_limit_delay()
                    cand = self._enrich_candidate_detail(cand)
                raw_candidates.append(cand)
            self._rate_limit_delay()

        filtered = filter_l0_candidates(
            raw_candidates,
            self.watermark,
            self.config,
            top_n=top_n,
            whitelist_mids=set(target_mids),
        )
        return [
            self._build_guide_item(cand, wbi_keys, fetch_l1_l2=fetch_details)
            for cand in filtered
        ]

    def collect_from_search(
        self,
        keywords: Sequence[str] | None = None,
        *,
        order: str = "pubdate",
        page: int = 1,
        fetch_details: bool = True,
        top_n: int | None = None,
    ) -> list[RawGuideItem]:
        """Collect guides via `/x/web-interface/wbi/search/type` across configured keywords."""
        kw_list = list(keywords) if keywords is not None else list(self.config.search_keywords)
        if not kw_list:
            return []

        wbi_keys = self.ensure_wbi_keys()
        raw_candidates: list[dict[str, Any]] = []
        seen_bvids: set[str] = set()

        for kw in kw_list:
            params = sign_wbi_params(
                {
                    "search_type": "video",
                    "keyword": kw,
                    "order": order,
                    "page": page,
                },
                wbi_keys[0],
                wbi_keys[1],
            )
            resp = self.client.get(
                BILI_SEARCH_TYPE_URL, params=params, headers=self.headers
            )
            payload = check_bilibili_response(resp)
            results = (payload.get("data") or {}).get("result") or []
            for entry in results:
                if not isinstance(entry, dict):
                    continue
                bvid = str(entry.get("bvid") or "").strip()
                if not bvid or bvid in seen_bvids:
                    continue
                pub_iso = normalize_bili_published_at(entry.get("pubdate"))
                ok_wm, _ = is_within_watermark(pub_iso, self.watermark)
                if not ok_wm:
                    continue
                dur = parse_duration_seconds(entry.get("duration"))
                if dur < self.config.min_duration_seconds:
                    continue
                views_val = float(entry.get("play") or 0)
                if views_val < self.config.min_views:
                    continue
                clean_title = _strip_html(str(entry.get("title") or ""))
                clean_desc = str(entry.get("description") or "").strip()
                kw_tokens = [tok.lower() for tok in kw.split() if tok.strip()]
                haystack = f"{clean_title} {clean_desc}".lower()
                kw_hits = sum(1 for tok in kw_tokens if tok in haystack)
                if kw_tokens and kw_hits == 0:
                    continue
                seen_bvids.add(bvid)
                cand: dict[str, Any] = {
                    "bvid": bvid,
                    "aid": int(entry.get("aid") or 0),
                    "title": clean_title,
                    "author": str(entry.get("author") or "").strip(),
                    "mid": int(entry.get("mid") or 0),
                    "published_at": pub_iso,
                    "duration": dur,
                    "views": views_val,
                    "favorites": float(entry.get("favorites") or 0),
                    "description": clean_desc,
                    "pic": str(entry.get("pic") or "").strip(),
                    "is_whitelist": False,
                    "_kw_hits": kw_hits,
                }
                raw_candidates.append(cand)
            self._rate_limit_delay()

        # Pre-rank & cap candidates BEFORE expensive per-video detail calls (relevance first, then engagement)
        raw_candidates.sort(
            key=lambda c: (
                int(c.get("_kw_hits") or 0),
                (float(c.get("favorites") or 0) / max(float(c.get("views") or 0), 1.0)),
                float(c.get("views") or 0),
            ),
            reverse=True,
        )
        enrich_limit = max(top_n * 3, 6) if top_n is not None else self.config.max_daily_quota
        enriched_candidates: list[dict[str, Any]] = []
        for cand in raw_candidates[:enrich_limit]:
            if fetch_details:
                self._rate_limit_delay()
                cand = self._enrich_candidate_detail(cand)
            enriched_candidates.append(cand)

        filtered = filter_l0_candidates(
            enriched_candidates,
            self.watermark,
            self.config,
            top_n=top_n,
        )
        return [
            self._build_guide_item(cand, wbi_keys, fetch_l1_l2=fetch_details)
            for cand in filtered
        ]

    def rescan_pinned_errata(
        self,
        targets: Sequence[dict[str, Any] | RawGuideItem],
    ) -> list[RawGuideItem]:
        """Rescan pinned UP comments on existing/pre-watermark whitelist videos for hotfix errata."""
        if not self.watermark.allow_pinned_errata_rescan:
            return []

        wbi_keys = self.ensure_wbi_keys()
        rescanned: list[RawGuideItem] = []

        for target in targets:
            if isinstance(target, RawGuideItem):
                bvid = str(target.extra.get("bvid") or target.source_id)
                aid = int(target.extra.get("aid") or 0)
                title = target.title
                author = target.author
                published_at = target.published_at
                url = target.url
                metrics = dict(target.metrics)
                extra = dict(target.extra)
            else:
                bvid = str(target.get("bvid") or target.get("source_id") or "").strip()
                aid = int(target.get("aid") or 0)
                title = str(target.get("title") or "").strip()
                author = str(target.get("author") or "").strip()
                published_at = normalize_bili_published_at(
                    target.get("published_at") or target.get("pubdate") or target.get("created")
                )
                url = str(target.get("url") or f"https://www.bilibili.com/video/{bvid}")
                metrics = dict(target.get("metrics") or {})
                extra = {"bvid": bvid, "aid": aid}

            if aid <= 0 and bvid:
                detail = fetch_video_detail(self.client, bvid, headers=self.headers)
                aid = int(detail.get("aid") or 0)
                title = title or str(detail.get("title") or "")
                author = author or str((detail.get("owner") or {}).get("name") or "")
                published_at = published_at or normalize_bili_published_at(detail.get("pubdate"))

            if aid <= 0:
                continue

            pinned = fetch_pinned_comments(
                self.client, aid, wbi_keys, headers=self.headers
            )
            if not pinned:
                continue

            extra["aid"] = aid
            extra["bvid"] = bvid
            extra["errata_rescan_only"] = True
            rescanned.append(
                RawGuideItem(
                    platform="bilibili",
                    source_id=bvid or f"av{aid}",
                    url=url,
                    title=title,
                    author=author,
                    published_at=published_at,
                    text_body="",
                    pinned_comments=pinned,
                    metrics=metrics,
                    extra=extra,
                )
            )
            self._rate_limit_delay()

        return rescanned

    def collect_opus(
        self,
        opus_id: str | int,
        *,
        enforce_watermark: bool = True,
    ) -> RawGuideItem | None:
        """Fetch a Bilibili Opus post/infographic as a `RawGuideItem`."""
        opus = fetch_opus_detail(
            self.client,
            opus_id,
            headers=self.headers,
            bili_ticket=self._bili_ticket,
        )
        if enforce_watermark and opus["published_at"]:
            ok_wm, _ = is_within_watermark(opus["published_at"], self.watermark)
            if not ok_wm:
                return None

        return RawGuideItem(
            platform="bilibili",
            source_id=f"opus_{opus['opus_id']}",
            url=opus["url"],
            title=opus["title"],
            author=opus["author"],
            published_at=opus["published_at"],
            text_body=opus["text"],
            image_urls=opus["image_urls"],
            extra={"opus_id": opus["opus_id"], "mid": opus["mid"]},
        )


__all__ = [
    "BILI_API_BASE",
    "BILI_CONCLUSION_URL",
    "BILI_NAV_URL",
    "BILI_OPUS_DETAIL_URL",
    "BILI_PLAYER_V2_URL",
    "BILI_REPLY_MAIN_URL",
    "BILI_SEARCH_TYPE_URL",
    "BILI_SPACE_ARC_SEARCH_URL",
    "BILI_VIEW_URL",
    "MIXIN_KEY_ENC_TAB",
    "BilibiliCollector",
    "BilibiliCollectorError",
    "BilibiliRateLimitError",
    "build_bilibili_headers",
    "build_ytdlp_audio_command",
    "check_bilibili_response",
    "download_audio_ytdlp",
    "extract_wbi_key_from_url",
    "fetch_ai_summary",
    "fetch_opus_detail",
    "fetch_pinned_comments",
    "fetch_subtitles",
    "fetch_video_detail",
    "fetch_wbi_keys",
    "filter_l0_candidates",
    "format_timestamp_mmss",
    "get_mixin_key",
    "has_curl_cffi",
    "load_cookie_from_env",
    "normalize_bili_published_at",
    "parse_duration_seconds",
    "sign_wbi_params",
]
