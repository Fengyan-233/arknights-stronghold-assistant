"""Heybox low-friction collector: Share Link H5 Parser (Plan A) + Local Inbox Importer (Plan B).

Implements WORK_PLAN §6.1 & §6.2:
- STRICTLY NO native `hkey` signing or full-site app scraping.
- Plan A: Parses user-supplied Heybox share URLs
  (`api.xiaoheihe.cn/v3/bbs/app/api/web/share?link_id=...`,
   `www.xiaoheihe.cn/a/<id>`, `www.xiaoheihe.cn/app/bbs/link/<id>`),
  extracting embedded `initial_state` / `__INITIAL_STATE__` JSON or share JSON API payloads.
  Uses injectable `httpx.Client` with an optional Playwright hook only when installed/enabled.
- Plan B: Scans local JSON exports dropped into `data/inbox/` by the companion userscript
  (`weishu_heybox_exporter.user.js`), enforcing watermark filtering and deduplication by `source_id`.
"""

from __future__ import annotations

import html
import json
import re
from datetime import datetime
from pathlib import Path
from typing import Any, Callable
from urllib.parse import parse_qs, urlparse

import httpx

from ..m3_models import (
    CN_TIMEZONE,
    HeyboxSourceConfig,
    PlatformType,
    RawGuideItem,
    WatermarkConfig,
    is_within_watermark,
    parse_iso_datetime,
)

DEFAULT_SHARE_URL_PATTERNS: tuple[str, ...] = (
    r"^https?://api\.xiaoheihe\.cn/v3/bbs/app/api/web/share\?.*link_id=[\w-]+",
    r"^https?://(?:www\.)?xiaoheihe\.cn/a/[\w-]+",
    r"^https?://(?:www\.)?xiaoheihe\.cn/app/bbs/link/[\w-]+",
)

DEFAULT_BROWSER_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

_STATE_ASSIGN_RE = re.compile(
    r"(?:window\.)?(?:__INITIAL_STATE__|initial_state|__NEXT_DATA__)\s*=\s*",
    re.IGNORECASE,
)
_SCRIPT_JSON_TAG_RE = re.compile(
    r"<script[^>]*id=['\"](?:__INITIAL_STATE__|initial_state|__NEXT_DATA__)['\"][^>]*>(.*?)</script>",
    re.IGNORECASE | re.DOTALL,
)
_HTML_BR_RE = re.compile(r"<br\s*/?>", re.IGNORECASE)
_HTML_P_END_RE = re.compile(r"</(?:p|div|li|h[1-6])>", re.IGNORECASE)
_HTML_TAG_RE = re.compile(r"<[^>]+>")


def is_valid_heybox_share_url(
    url: str,
    patterns: list[str] | None = None,
) -> bool:
    """Return True if `url` matches an approved Heybox share link pattern."""
    candidate = (url or "").strip()
    if not candidate:
        return False
    active_patterns = patterns or list(DEFAULT_SHARE_URL_PATTERNS)
    return any(re.match(pat, candidate, re.IGNORECASE) for pat in active_patterns)


def _extract_balanced_json(text: str, start_idx: int) -> str | None:
    """Scan a balanced JSON object/array starting at `start_idx`, respecting quoted strings."""
    idx = start_idx
    length = len(text)
    while idx < length and text[idx].isspace():
        idx += 1
    if idx >= length or text[idx] not in "{[":
        return None

    open_char = text[idx]
    close_char = "}" if open_char == "{" else "]"
    depth = 0
    in_string = False
    escape = False

    for pos in range(idx, length):
        ch = text[pos]
        if in_string:
            if escape:
                escape = False
            elif ch == "\\":
                escape = True
            elif ch == '"':
                in_string = False
            continue

        if ch == '"':
            in_string = True
        elif ch == open_char:
            depth += 1
        elif ch == close_char:
            depth -= 1
            if depth == 0:
                return text[idx : pos + 1]

    return None


def extract_initial_state_from_html(html_text: str) -> dict[str, Any] | None:
    """Extract embedded `initial_state` / `__INITIAL_STATE__` JSON object from H5 HTML."""
    if not html_text:
        return None

    # 1. Explicit <script id="__INITIAL_STATE__" type="application/json">...</script>
    for match in _SCRIPT_JSON_TAG_RE.finditer(html_text):
        snippet = match.group(1).strip()
        if not snippet:
            continue
        try:
            parsed = json.loads(snippet)
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            continue

    # 2. JS assignment: window.__INITIAL_STATE__ = {...}; or initial_state = {...}
    for match in _STATE_ASSIGN_RE.finditer(html_text):
        json_blob = _extract_balanced_json(html_text, match.end())
        if not json_blob:
            continue
        try:
            parsed = json.loads(json_blob)
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            continue

    return None


def _strip_html_text(raw: str) -> str:
    text = html.unescape(str(raw or ""))
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = _HTML_BR_RE.sub("\n", text)
    text = _HTML_P_END_RE.sub("\n", text)
    text = _HTML_TAG_RE.sub("", text)
    lines = [line.strip() for line in text.split("\n")]
    out: list[str] = []
    blank = 0
    for line in lines:
        if not line:
            blank += 1
            if blank <= 1 and out:
                out.append("")
        else:
            blank = 0
            out.append(line)
    return "\n".join(out).strip()


def _normalize_timestamp(value: Any) -> str:
    """Normalize unix timestamps (sec/ms) or date strings to timezone-aware ISO-8601 (+08:00)."""
    if value is None or value == "":
        return ""
    if isinstance(value, (int, float)):
        ts = float(value)
        if ts <= 0:
            return ""
        if ts > 1e12:
            ts /= 1000.0
        return datetime.fromtimestamp(ts, tz=CN_TIMEZONE).isoformat()

    text = str(value).strip()
    if not text:
        return ""
    if text.isdigit():
        ts = float(text)
        if ts <= 0:
            return ""
        if ts > 1e12:
            ts /= 1000.0
        return datetime.fromtimestamp(ts, tz=CN_TIMEZONE).isoformat()

    # Try ISO-8601 directly first (preserves explicit timezone offsets like Z or +08:00)
    try:
        return parse_iso_datetime(text, default_tz=CN_TIMEZONE).isoformat()
    except ValueError:
        pass

    # Handle "YYYY-MM-DD HH:MM" or "YYYY/MM/DD HH:MM:SS"
    m = re.search(r"(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}:\d{2}(?::\d{2})?))?", text)
    if m:
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
        time_part = m.group(4) or "00:00:00"
        parts = [int(p) for p in time_part.split(":")]
        hh = parts[0]
        mm = parts[1] if len(parts) > 1 else 0
        ss = parts[2] if len(parts) > 2 else 0
        return datetime(y, mo, d, hh, mm, ss, tzinfo=CN_TIMEZONE).isoformat()

    return text


def _extract_link_id_from_url(url: str) -> str:
    parsed = urlparse(url)
    qs = parse_qs(parsed.query)
    if "link_id" in qs and qs["link_id"]:
        return qs["link_id"][0].strip()
    parts = [p for p in parsed.path.split("/") if p]
    if parts:
        return parts[-1].strip()
    return "unknown"


def _find_link_node(payload: dict[str, Any]) -> dict[str, Any]:
    """Locate the core post/link dict inside Heybox share API or H5 initial_state payloads."""
    candidates: list[Any] = [
        payload.get("result", {}).get("link") if isinstance(payload.get("result"), dict) else None,
        payload.get("result") if isinstance(payload.get("result"), dict) else None,
        payload.get("linkDetail"),
        payload.get("link_detail"),
        payload.get("link"),
        payload.get("post"),
        payload.get("article"),
        payload.get("bbs", {}).get("linkDetail") if isinstance(payload.get("bbs"), dict) else None,
        payload.get("props", {}).get("pageProps", {}).get("link")
        if isinstance(payload.get("props"), dict)
        and isinstance(payload.get("props", {}).get("pageProps"), dict)
        else None,
        payload.get("data", {}).get("link") if isinstance(payload.get("data"), dict) else None,
        payload.get("data") if isinstance(payload.get("data"), dict) else None,
        payload,
    ]
    for node in candidates:
        if isinstance(node, dict) and any(
            k in node for k in ("title", "text", "description", "content", "linkid", "link_id")
        ):
            return node
    return payload


def _extract_text_and_images(link_node: dict[str, Any]) -> tuple[str, list[str]]:
    """Extract readable body text and deduplicated original image URLs from Heybox node."""
    text_chunks: list[str] = []
    image_urls: list[str] = []
    seen_imgs: set[str] = set()

    def _add_img(raw: Any) -> None:
        if isinstance(raw, dict):
            url = str(raw.get("url") or raw.get("origin_url") or raw.get("src") or "").strip()
        else:
            url = str(raw or "").strip()
        if not url:
            return
        if url.startswith("//"):
            url = f"https:{url}"
        if url.startswith(("http://", "https://")) and url not in seen_imgs:
            seen_imgs.add(url)
            image_urls.append(url)

    # Heybox `text` field may be a JSON string of blocks, a list of blocks, or plain/HTML text
    raw_text_field = link_node.get("text")
    if isinstance(raw_text_field, str) and raw_text_field.strip().startswith("["):
        try:
            decoded_blocks = json.loads(raw_text_field)
            if isinstance(decoded_blocks, list):
                raw_text_field = decoded_blocks
        except json.JSONDecodeError:
            pass

    if isinstance(raw_text_field, list):
        for block in raw_text_field:
            if isinstance(block, str):
                cleaned = _strip_html_text(block)
                if cleaned:
                    text_chunks.append(cleaned)
            elif isinstance(block, dict):
                btype = str(block.get("type") or "").lower()
                if btype in ("img", "image"):
                    _add_img(block.get("url") or block.get("src") or block.get("img"))
                else:
                    piece = _strip_html_text(str(block.get("text") or block.get("content") or ""))
                    if piece:
                        text_chunks.append(piece)
                    if block.get("url") and btype == "img":
                        _add_img(block.get("url"))
    elif isinstance(raw_text_field, str) and raw_text_field.strip():
        text_chunks.append(_strip_html_text(raw_text_field))

    for fallback_key in ("content", "description", "text_body"):
        if not text_chunks and link_node.get(fallback_key):
            text_chunks.append(_strip_html_text(str(link_node[fallback_key])))

    for img_key in ("imgs", "images", "image_urls", "thumb_list"):
        raw_imgs = link_node.get(img_key)
        if isinstance(raw_imgs, list):
            for entry in raw_imgs:
                _add_img(entry)

    body = "\n\n".join(chunk for chunk in text_chunks if chunk).strip()
    return body, image_urls


def parse_heybox_share_payload(
    payload: dict[str, Any],
    url: str,
) -> RawGuideItem:
    """Convert a Heybox Share API JSON or H5 `initial_state` dict into `RawGuideItem`."""
    link_node = _find_link_node(payload)

    raw_id = (
        link_node.get("linkid")
        or link_node.get("link_id")
        or link_node.get("id")
        or _extract_link_id_from_url(url)
    )
    source_id = str(raw_id)
    if not source_id.startswith("heybox_"):
        source_id = f"heybox_{source_id}"

    title = html.unescape(str(link_node.get("title") or "")).strip() or f"Heybox Post {raw_id}"

    author = ""
    for user_key in ("user", "author", "creator"):
        user_obj = link_node.get(user_key)
        if isinstance(user_obj, dict):
            author = str(user_obj.get("username") or user_obj.get("name") or user_obj.get("nickname") or "").strip()
            if author:
                break
        elif isinstance(user_obj, str) and user_obj.strip():
            author = user_obj.strip()
            break
    if not author:
        author = str(link_node.get("username") or link_node.get("author_name") or "unknown").strip()

    raw_ts = (
        link_node.get("published_at")
        or link_node.get("create_at")
        or link_node.get("create_time")
        or link_node.get("modify_at")
        or link_node.get("timestamp")
    )
    published_at = _normalize_timestamp(raw_ts)

    text_body, image_urls = _extract_text_and_images(link_node)

    metrics: dict[str, float] = {}
    for metric_name, keys in (
        ("likes", ("link_award_num", "favour_count", "likes", "up_num")),
        ("comments", ("comment_num", "comments")),
        ("views", ("click", "views", "view_num")),
    ):
        for k in keys:
            if link_node.get(k) is not None:
                try:
                    metrics[metric_name] = float(link_node[k])
                    break
                except (TypeError, ValueError):
                    continue

    return RawGuideItem(
        platform="heybox",
        source_id=source_id,
        url=url,
        title=title,
        author=author,
        published_at=published_at,
        text_body=text_body,
        image_urls=image_urls,
        metrics=metrics,
        extra={"link_id": str(raw_id), "collector_mode": "share_h5"},
    )


def _fetch_html_with_optional_playwright(url: str) -> str | None:
    """Optional Playwright H5 renderer; gracefully returns None if Playwright is not installed."""
    try:
        from playwright.sync_api import sync_playwright  # type: ignore[import-not-found]
    except ImportError:
        return None

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        try:
            page = browser.new_page(user_agent=DEFAULT_BROWSER_UA)
            page.goto(url, wait_until="networkidle", timeout=25_000)
            return page.content()
        finally:
            browser.close()


def parse_heybox_share_url(
    url: str,
    watermark: WatermarkConfig | None = None,
    client: httpx.Client | None = None,
    config: HeyboxSourceConfig | None = None,
    playwright_fetcher: Callable[[str], str] | None = None,
) -> RawGuideItem | None:
    """Plan A: Fetch and parse a single Heybox H5 share link or share JSON API URL.

    Enforces `is_within_watermark` when `watermark` is provided; returns `None` if blocked.
    Raises `ValueError` for URLs outside allowed Heybox share patterns.
    """
    cfg = config or HeyboxSourceConfig()
    patterns = cfg.share_url_patterns or list(DEFAULT_SHARE_URL_PATTERNS)
    if not is_valid_heybox_share_url(url, patterns=patterns):
        raise ValueError(
            f"Unsupported Heybox URL (only share links are permitted, no full-site scraping): {url}"
        )

    owns_client = client is None
    active_client = client or httpx.Client(
        headers={"User-Agent": DEFAULT_BROWSER_UA, "Accept": "application/json, text/html, */*"},
        timeout=20.0,
        follow_redirects=True,
    )

    try:
        resp = active_client.get(url)
        resp.raise_for_status()
        content_type = (resp.headers.get("content-type") or "").lower()
        body_text = resp.text

        payload: dict[str, Any] | None = None
        if "application/json" in content_type or body_text.lstrip().startswith("{"):
            try:
                parsed = json.loads(body_text)
                if isinstance(parsed, dict):
                    payload = parsed
            except json.JSONDecodeError:
                payload = None

        if payload is None:
            payload = extract_initial_state_from_html(body_text)

        # Optional Playwright hook only when static HTML did not carry initial_state
        if payload is None and (playwright_fetcher is not None or cfg.playwright_enabled):
            rendered_html = (
                playwright_fetcher(url)
                if playwright_fetcher is not None
                else _fetch_html_with_optional_playwright(url)
            )
            if rendered_html:
                payload = extract_initial_state_from_html(rendered_html)

        if payload is None:
            raise ValueError(f"Could not extract Heybox share JSON or initial_state from {url}")

        item = parse_heybox_share_payload(payload, url=url)
    finally:
        if owns_client:
            active_client.close()

    if watermark is not None:
        allowed, _ = is_within_watermark(item.published_at, watermark)
        if not allowed:
            return None

    return item


def _coerce_inbox_record(raw: dict[str, Any], source_file: Path) -> RawGuideItem | None:
    """Coerce a userscript-exported JSON record into a normalized `RawGuideItem`."""
    raw_platform = str(raw.get("platform") or "heybox").strip().lower()
    platform: PlatformType = raw_platform if raw_platform in ("bilibili", "nga", "heybox") else "heybox"  # type: ignore[assignment]

    url = str(raw.get("url") or "").strip()
    raw_source_id = str(
        raw.get("source_id")
        or raw.get("sourceId")
        or raw.get("link_id")
        or raw.get("tid")
        or raw.get("id")
        or ""
    ).strip()
    if not raw_source_id:
        if url:
            raw_source_id = f"{platform}_{_extract_link_id_from_url(url)}"
        else:
            raw_source_id = f"{platform}_{source_file.stem}"

    title = str(raw.get("title") or "").strip()
    if not title:
        return None

    author = str(raw.get("author") or "unknown").strip() or "unknown"
    raw_pub = (
        raw.get("published_at")
        or raw.get("publishedAt")
        or raw.get("created_at")
        or raw.get("create_at")
        or ""
    )
    published_at = _normalize_timestamp(raw_pub)

    text_body = str(raw.get("text_body") or raw.get("textBody") or raw.get("content") or raw.get("text") or "").strip()

    raw_images = raw.get("image_urls") or raw.get("imageUrls") or raw.get("images") or []
    image_urls: list[str] = []
    seen_imgs: set[str] = set()
    if isinstance(raw_images, list):
        for img in raw_images:
            img_str = str(img or "").strip()
            if img_str and img_str not in seen_imgs:
                seen_imgs.add(img_str)
                image_urls.append(img_str)

    raw_pinned = raw.get("pinned_comments") or raw.get("pinnedComments") or []
    pinned_comments = [str(c).strip() for c in raw_pinned if str(c).strip()] if isinstance(raw_pinned, list) else []

    raw_metrics = raw.get("metrics") or {}
    metrics: dict[str, float] = {}
    if isinstance(raw_metrics, dict):
        for k, v in raw_metrics.items():
            try:
                metrics[str(k)] = float(v)
            except (TypeError, ValueError):
                continue

    extra = dict(raw.get("extra") or {}) if isinstance(raw.get("extra"), dict) else {}
    extra.setdefault("inbox_file", source_file.name)
    extra.setdefault("collector_mode", "local_inbox")

    return RawGuideItem(
        platform=platform,
        source_id=raw_source_id,
        url=url,
        title=title,
        author=author,
        published_at=published_at,
        text_body=text_body,
        ai_summary=raw.get("ai_summary"),
        transcript=raw.get("transcript"),
        pinned_comments=pinned_comments,
        image_urls=image_urls,
        metrics=metrics,
        extra=extra,
    )


def import_heybox_inbox(
    inbox_dir: Path,
    watermark: WatermarkConfig,
) -> list[RawGuideItem]:
    """Plan B: Import userscript-exported JSON files from `data/inbox/`.

    - Enforces `is_within_watermark` on every imported guide (100% old-post interception).
    - Deduplicates items by `source_id` (deterministic filename sort order).
    - Skips malformed JSON files gracefully.
    """
    target_dir = Path(inbox_dir)
    if not target_dir.exists() or not target_dir.is_dir():
        return []

    items: list[RawGuideItem] = []
    seen_ids: set[str] = set()

    for json_path in sorted(target_dir.glob("*.json")):
        try:
            parsed = json.loads(json_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue

        records: list[dict[str, Any]]
        if isinstance(parsed, dict):
            records = [parsed]
        elif isinstance(parsed, list):
            records = [r for r in parsed if isinstance(r, dict)]
        else:
            continue

        for rec in records:
            item = _coerce_inbox_record(rec, source_file=json_path)
            if item is None:
                continue
            allowed, _ = is_within_watermark(item.published_at, watermark)
            if not allowed:
                continue
            if item.source_id in seen_ids:
                continue
            seen_ids.add(item.source_id)
            items.append(item)

    return items


class HeyboxCollector:
    """Unified facade for Heybox Plan A (share links) and Plan B (local inbox)."""

    def __init__(
        self,
        config: HeyboxSourceConfig | None = None,
        watermark: WatermarkConfig | None = None,
        client: httpx.Client | None = None,
        playwright_fetcher: Callable[[str], str] | None = None,
    ) -> None:
        self.config = config or HeyboxSourceConfig()
        self.watermark = watermark
        self.client = client
        self.playwright_fetcher = playwright_fetcher

    def collect_share_url(self, url: str) -> RawGuideItem | None:
        return parse_heybox_share_url(
            url=url,
            watermark=self.watermark,
            client=self.client,
            config=self.config,
            playwright_fetcher=self.playwright_fetcher,
        )

    def collect_inbox(self, inbox_dir: Path | None = None) -> list[RawGuideItem]:
        if self.watermark is None:
            raise ValueError("WatermarkConfig is required for import_heybox_inbox")
        target = inbox_dir if inbox_dir is not None else Path(self.config.local_inbox_dir)
        return import_heybox_inbox(inbox_dir=target, watermark=self.watermark)
