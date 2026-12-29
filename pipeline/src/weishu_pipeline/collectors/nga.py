"""NGA community guide collector (`__output=11` JSON + HTML fallback + BBCode cleaner).

Implements WORK_PLAN §6.1 & §6.2:
- Uses `httpx` + Python stdlib only (no mandatory extra pip dependencies).
- Reads optional cookie from environment variable (default `NGA_COOKIE`, never hardcoded).
- Supports injectable `httpx.Client` for deterministic offline testing.
- Enforces `is_within_watermark` on both thread listing and thread detail fetches.
- Automatically falls back to HTML parsing when `__output=11` is rate-limited or truncated.
"""

from __future__ import annotations

import html
import json
import os
import random
import re
import time
from datetime import datetime
from html.parser import HTMLParser
from typing import Any, Callable
from urllib.parse import urljoin

import httpx

from ..m3_models import (
    CN_TIMEZONE,
    NgaSourceConfig,
    RawGuideItem,
    WatermarkConfig,
    is_within_watermark,
    parse_iso_datetime,
)

DEFAULT_NGA_BASE_URL = "https://bbs.nga.cn"
NGA_ATTACHMENT_BASE_URL = "https://img.nga.178.com/attachments/"

_RATE_LIMIT_KEYWORDS = (
    "访客不能直接访问",
    "访问太频繁",
    "请先登录",
    "操作过于频繁",
    "您没有权限",
    "系统繁忙",
    "rate limit",
    "forbidden",
)

# Regexes for NGA BBCode normalization
_IMG_TAG_RE = re.compile(r"\[img\](.*?)\[/img\]", re.IGNORECASE | re.DOTALL)
_COLLAPSE_OPEN_RE = re.compile(r"\[collapse=([^\]]+)\]", re.IGNORECASE)
_COLLAPSE_BARE_OPEN_RE = re.compile(r"\[collapse\]", re.IGNORECASE)
_COLLAPSE_CLOSE_RE = re.compile(r"\[/collapse\]", re.IGNORECASE)
_QUOTE_OPEN_RE = re.compile(r"\[quote\]", re.IGNORECASE)
_QUOTE_CLOSE_RE = re.compile(r"\[/quote\]", re.IGNORECASE)
_URL_WITH_LABEL_RE = re.compile(r"\[url=([^\]]+)\](.*?)\[/url\]", re.IGNORECASE | re.DOTALL)
_URL_BARE_RE = re.compile(r"\[url\](.*?)\[/url\]", re.IGNORECASE | re.DOTALL)
_PID_TID_UID_RE = re.compile(r"\[(?:pid|tid|uid)=[^\]]*\](.*?)\[/(?:pid|tid|uid)\]", re.IGNORECASE | re.DOTALL)
_EMOTE_RE = re.compile(r"\[s:[a-z0-9_:+=-]+\]", re.IGNORECASE)
_SIMPLE_BBCODE_RE = re.compile(
    r"\[/?(?:b|i|u|s|del|h|l|r|list|table|tr|td|code|flash|randomblock|dice|align|color|size|font)(?:=[^\]]*)?\]",
    re.IGNORECASE,
)
_LIST_ITEM_RE = re.compile(r"\[\*\]", re.IGNORECASE)
_BR_TAG_RE = re.compile(r"<br\s*/?>", re.IGNORECASE)
_HTML_TAG_RE = re.compile(r"<[^>]+>")
_CTRL_CHAR_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")
_NGA_VAR_PREFIX_RE = re.compile(r"^\s*window\.script_muti_get_var_store\s*=\s*")
_CHARSET_RE = re.compile(r"charset=([a-zA-Z0-9_-]+)", re.IGNORECASE)


class NgaRateLimitOrTruncatedError(RuntimeError):
    """Raised when NGA `__output=11` JSON endpoint is rate-limited, blocked, or truncated."""


def normalize_nga_image_url(raw_url: str) -> str:
    """Normalize NGA attachment relative paths and protocol-relative URLs."""
    cleaned = html.unescape(raw_url).strip()
    if not cleaned:
        return ""
    if cleaned.startswith("./"):
        return urljoin(NGA_ATTACHMENT_BASE_URL, cleaned[2:])
    if cleaned.startswith("//"):
        return f"https:{cleaned}"
    if cleaned.startswith("/"):
        return urljoin(DEFAULT_NGA_BASE_URL, cleaned)
    return cleaned


def clean_nga_bbcode(raw_text: str) -> tuple[str, list[str]]:
    """Strip/normalize NGA BBCode while preserving `[img]` URLs in order.

    Handles `[quote]`, `[collapse=title]`, `[b]`, `[color]`, `[size]`, `[url]`,
    emoticons (`[s:...]`), `<br/>`, and HTML entities.
    """
    if not raw_text:
        return "", []

    text = html.unescape(str(raw_text))
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = _BR_TAG_RE.sub("\n", text)

    image_urls: list[str] = []
    seen_images: set[str] = set()

    def _capture_img(match: re.Match[str]) -> str:
        url = normalize_nga_image_url(match.group(1))
        if url and url not in seen_images:
            seen_images.add(url)
            image_urls.append(url)
        return ""

    text = _IMG_TAG_RE.sub(_capture_img, text)

    # Preserve collapse titles & inner guide tables cleanly
    text = _COLLAPSE_OPEN_RE.sub(lambda m: f"\n【{m.group(1).strip()}】\n", text)
    text = _COLLAPSE_BARE_OPEN_RE.sub("\n", text)
    text = _COLLAPSE_CLOSE_RE.sub("\n", text)

    # Normalize quotes into readable block markers without raw tags
    text = _QUOTE_OPEN_RE.sub("\n[引用] ", text)
    text = _QUOTE_CLOSE_RE.sub("\n", text)

    # Normalize links
    def _replace_url_label(match: re.Match[str]) -> str:
        href = match.group(1).strip()
        label = match.group(2).strip()
        if not label or label == href:
            return href
        return f"{label} ({href})"

    text = _URL_WITH_LABEL_RE.sub(_replace_url_label, text)
    text = _URL_BARE_RE.sub(lambda m: m.group(1).strip(), text)

    # Unwrap pid/tid/uid links and list items
    text = _PID_TID_UID_RE.sub(lambda m: m.group(1), text)
    text = _LIST_ITEM_RE.sub("\n- ", text)

    # Strip emoticons and formatting BBCode tags
    text = _EMOTE_RE.sub("", text)
    text = _SIMPLE_BBCODE_RE.sub("", text)

    # Strip any residual simple HTML tags from mixed posts
    text = _HTML_TAG_RE.sub("", text)

    # Clean whitespace and collapse excessive blank lines
    lines = [line.strip() for line in text.split("\n")]
    compact_lines: list[str] = []
    blank_run = 0
    for line in lines:
        if not line:
            blank_run += 1
            if blank_run <= 1 and compact_lines:
                compact_lines.append("")
        else:
            blank_run = 0
            compact_lines.append(line)

    cleaned_text = "\n".join(compact_lines).strip()
    return cleaned_text, image_urls


def decode_nga_response(content: bytes, content_type: str | None = None) -> str:
    """Safely decode NGA response bytes handling GBK/GB18030 and UTF-8 quirks."""
    if not content:
        return ""

    candidates: list[str] = []
    if content_type:
        match = _CHARSET_RE.search(content_type)
        if match:
            declared = match.group(1).lower()
            candidates.append("gb18030" if declared in ("gbk", "gb2312") else declared)

    for enc in ("utf-8-sig", "utf-8", "gb18030"):
        if enc not in candidates:
            candidates.append(enc)

    for enc in candidates:
        try:
            return content.decode(enc)
        except UnicodeDecodeError:
            continue

    return content.decode("gb18030", errors="replace")


def parse_nga_json_payload(raw_text: str) -> dict[str, Any]:
    """Parse NGA `__output=11` JSON payload safely, handling control characters and quirks."""
    cleaned = raw_text.lstrip("\ufeff").strip()
    cleaned = _NGA_VAR_PREFIX_RE.sub("", cleaned)
    cleaned = _CTRL_CHAR_RE.sub("", cleaned)

    if not cleaned or cleaned.startswith("<"):
        raise NgaRateLimitOrTruncatedError("NGA returned HTML or empty body instead of JSON")

    try:
        payload = json.loads(cleaned, strict=False)
    except json.JSONDecodeError as exc:
        # Attempt escaping raw tabs/newlines inside strings if strict=False still fails
        sanitized = cleaned.replace("\t", "\\t")
        try:
            payload = json.loads(sanitized, strict=False)
        except json.JSONDecodeError:
            raise NgaRateLimitOrTruncatedError(f"Invalid NGA JSON payload: {exc}") from exc

    if not isinstance(payload, dict):
        raise NgaRateLimitOrTruncatedError("Unexpected non-object NGA JSON payload")

    # Detect NGA JSON error/rate-limit envelopes
    error_messages: list[str] = []
    if "error" in payload and payload["error"]:
        error_messages.append(str(payload["error"]))

    data_node = payload.get("data")
    if isinstance(data_node, dict) and "__MESSAGE" in data_node:
        error_messages.append(json.dumps(data_node["__MESSAGE"], ensure_ascii=False))

    if error_messages:
        combined = " | ".join(error_messages)
        lowered = combined.lower()
        if any(kw in lowered or kw in combined for kw in _RATE_LIMIT_KEYWORDS):
            raise NgaRateLimitOrTruncatedError(f"NGA rate-limited or restricted: {combined}")
        # If payload has __MESSAGE and no thread/post payload, treat as truncated/error
        if not (isinstance(data_node, dict) and ("__T" in data_node or "__R" in data_node)):
            raise NgaRateLimitOrTruncatedError(f"NGA returned message envelope: {combined}")

    return payload


def _format_nga_timestamp(value: Any) -> str:
    """Convert NGA unix timestamp or date string into timezone-aware ISO-8601 (+08:00)."""
    if isinstance(value, (int, float)):
        ts = float(value)
        if ts > 1e12:
            ts /= 1000.0
        return datetime.fromtimestamp(ts, tz=CN_TIMEZONE).isoformat()

    text = str(value or "").strip()
    if not text:
        return ""
    if text.isdigit():
        ts = float(text)
        if ts > 1e12:
            ts /= 1000.0
        return datetime.fromtimestamp(ts, tz=CN_TIMEZONE).isoformat()

    # Handle NGA display format like "2026-12-05 14:30" or "2026-12-05 14:30:00"
    m = re.search(r"(\d{4}-\d{1,2}-\d{1,2})(?:[ T](\d{1,2}:\d{2}(?::\d{2})?))?", text)
    if m:
        date_part = m.group(1)
        time_part = m.group(2) or "00:00:00"
        if len(time_part.split(":")) == 2:
            time_part = f"{time_part}:00"
        # Zero-pad date/time components for strict ISO-8601
        y, mo, d = (int(p) for p in date_part.split("-"))
        hh, mm, ss = (int(p) for p in time_part.split(":"))
        dt = datetime(y, mo, d, hh, mm, ss, tzinfo=CN_TIMEZONE)
        return dt.isoformat()

    # Fallback to ISO parser
    return parse_iso_datetime(text, default_tz=CN_TIMEZONE).isoformat()


def _extract_entries(node: Any) -> list[dict[str, Any]]:
    """Normalize NGA `__T` or `__R` container (dict keyed by numeric strings or list)."""
    if isinstance(node, list):
        return [item for item in node if isinstance(item, dict)]
    if isinstance(node, dict):
        items: list[tuple[int, dict[str, Any]]] = []
        for idx, (key, val) in enumerate(node.items()):
            if not isinstance(val, dict):
                continue
            try:
                order = int(key)
            except (TypeError, ValueError):
                order = 10_000 + idx
            items.append((order, val))
        items.sort(key=lambda pair: pair[0])
        return [val for _, val in items]
    return []


class _NgaHtmlThreadParser(HTMLParser):
    """Minimal stdlib HTML parser for NGA `read.php` fallback pages."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.page_title: str = ""
        self.subject: str = ""
        self.author: str = ""
        self.post_date: str = ""
        self.content_parts: list[str] = []
        self.img_srcs: list[str] = []

        self._in_title = False
        self._capture_stack: list[tuple[str, str]] = []  # (tag, target_field)

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attr_map = {k.lower(): (v or "") for k, v in attrs}
        elem_id = attr_map.get("id", "")
        elem_class = attr_map.get("class", "")

        if tag == "title":
            self._in_title = True
            return

        if elem_id == "postsubject0" or ("postsubject" in elem_class and not self.subject):
            self._capture_stack.append((tag, "subject"))
            return
        if elem_id == "postauthor0" or ("author" in elem_class.split() and not self.author):
            self._capture_stack.append((tag, "author"))
            return
        if elem_id == "postdate0" or ("postdate" in elem_class and not self.post_date):
            self._capture_stack.append((tag, "post_date"))
            return
        if elem_id == "postcontent0" or ("postcontent" in elem_class and not self.content_parts):
            self._capture_stack.append((tag, "content"))
            return

        # Track nested tags inside an active capture region
        if self._capture_stack:
            current_target = self._capture_stack[-1][1]
            if tag == "br" and current_target == "content":
                self.content_parts.append("\n")
                return
            if tag == "img" and current_target == "content":
                src = attr_map.get("data-srcorg") or attr_map.get("data-original") or attr_map.get("src") or ""
                if src:
                    self.img_srcs.append(src)
                return
            if tag not in ("br", "img", "hr", "input", "meta", "link"):
                self._capture_stack.append((tag, current_target))

    def handle_endtag(self, tag: str) -> None:
        if tag == "title":
            self._in_title = False
            return
        if self._capture_stack and self._capture_stack[-1][0] == tag:
            self._capture_stack.pop()

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self.page_title += data
            return
        if not self._capture_stack:
            return
        target = self._capture_stack[-1][1]
        if target == "subject":
            self.subject += data
        elif target == "author":
            self.author += data
        elif target == "post_date":
            self.post_date += data
        elif target == "content":
            self.content_parts.append(data)


def parse_nga_html_fallback(
    html_text: str,
    tid: int | str,
    base_url: str = DEFAULT_NGA_BASE_URL,
) -> RawGuideItem:
    """Parse an NGA `read.php` HTML page when `__output=11` JSON is unavailable/truncated."""
    parser = _NgaHtmlThreadParser()
    parser.feed(html_text)
    parser.close()

    title = parser.subject.strip()
    if not title:
        raw_page_title = parser.page_title.strip()
        # Strip standard NGA title suffix (" - NGA玩家社区")
        title = re.sub(r"\s*[-–|]\s*NGA.*$", "", raw_page_title, flags=re.IGNORECASE).strip()
    if not title:
        title = f"NGA Thread {tid}"

    author = parser.author.strip()
    if not author:
        # Fallback to NGA embedded JS user info: commonui.userInfo.setAll({...})
        author_match = re.search(r'"username"\s*:\s*"([^"]+)"', html_text)
        author = author_match.group(1) if author_match else "unknown"

    raw_date = parser.post_date.strip()
    if not raw_date:
        date_match = re.search(r"postdate0[^>]*>([^<]+)<", html_text, re.IGNORECASE)
        if date_match:
            raw_date = date_match.group(1).strip()
    published_at = _format_nga_timestamp(raw_date)

    raw_content = "".join(parser.content_parts)
    if not raw_content:
        content_match = re.search(
            r"id=['\"]postcontent0['\"][^>]*>(.*?)</(?:p|span|div)>",
            html_text,
            re.IGNORECASE | re.DOTALL,
        )
        if content_match:
            raw_content = content_match.group(1)

    cleaned_text, bbcode_images = clean_nga_bbcode(raw_content)

    # Merge `[img]` URLs with `<img>` DOM URLs without duplicates
    image_urls: list[str] = []
    seen: set[str] = set()
    for url in [*bbcode_images, *(normalize_nga_image_url(u) for u in parser.img_srcs)]:
        if url and url not in seen:
            seen.add(url)
            image_urls.append(url)

    thread_url = f"{base_url.rstrip('/')}/read.php?tid={tid}"
    return RawGuideItem(
        platform="nga",
        source_id=f"nga_{tid}",
        url=thread_url,
        title=title,
        author=author,
        published_at=published_at,
        text_body=cleaned_text,
        image_urls=image_urls,
        metrics={},
        extra={"tid": str(tid), "fallback_used": True},
    )


class NgaCollector:
    """NGA forum guide collector supporting `__output=11` JSON and HTML fallback."""

    def __init__(
        self,
        config: NgaSourceConfig | None = None,
        watermark: WatermarkConfig | None = None,
        client: httpx.Client | None = None,
        base_url: str = DEFAULT_NGA_BASE_URL,
        sleep_fn: Callable[[float], None] = time.sleep,
    ) -> None:
        self.config = config or NgaSourceConfig()
        self.watermark = watermark
        self.base_url = base_url.rstrip("/")
        self._sleep_fn = sleep_fn
        self._owns_client = client is None
        self.client = client or httpx.Client(
            headers=self.build_headers(),
            timeout=20.0,
            follow_redirects=True,
        )

    def close(self) -> None:
        if self._owns_client:
            self.client.close()

    def __enter__(self) -> NgaCollector:
        return self

    def __exit__(self, *_: Any) -> None:
        self.close()

    def build_headers(self) -> dict[str, str]:
        """Build mobile UA headers and attach optional cookie from configured env var."""
        headers: dict[str, str] = {
            "User-Agent": self.config.mobile_user_agent,
            "Accept": "application/json, text/html, */*",
            "Referer": f"{self.base_url}/",
        }
        cookie_val = os.environ.get(self.config.cookie_env, "").strip()
        if cookie_val:
            headers["Cookie"] = cookie_val
        return headers

    def _apply_delay(self) -> None:
        low = max(0.0, self.config.min_delay_seconds)
        high = max(low, self.config.max_delay_seconds)
        if high > 0:
            self._sleep_fn(random.uniform(low, high))

    def fetch_thread_list(
        self,
        fid: int | None = None,
        page: int = 1,
        watermark: WatermarkConfig | None = None,
        keywords: list[str] | None = None,
    ) -> list[dict[str, Any]]:
        """Fetch NGA forum thread list via `thread.php?fid=...&__output=11`.

        Strictly filters out threads published before the patch watermark cutoff.
        """
        target_fid = self.config.fid if fid is None else fid
        active_watermark = watermark or self.watermark

        url = f"{self.base_url}/thread.php"
        params = {
            "fid": str(target_fid),
            "page": str(page),
            "__output": str(self.config.output_format),
        }
        resp = self.client.get(url, params=params, headers=self.build_headers())
        resp.raise_for_status()

        raw_text = decode_nga_response(resp.content, resp.headers.get("content-type"))
        payload = parse_nga_json_payload(raw_text)

        data_node = payload.get("data") if isinstance(payload.get("data"), dict) else payload
        threads_raw = _extract_entries(data_node.get("__T"))

        active_keywords = keywords if keywords is not None else []
        results: list[dict[str, Any]] = []
        for item in threads_raw:
            tid = item.get("tid")
            if tid is None:
                continue

            title = html.unescape(str(item.get("subject") or "")).strip()
            if active_keywords and not any(kw.lower() in title.lower() for kw in active_keywords):
                continue

            published_at = _format_nga_timestamp(item.get("postdate"))
            if active_watermark is not None:
                allowed, _ = is_within_watermark(published_at, active_watermark)
                if not allowed:
                    continue

            results.append(
                {
                    "tid": int(tid) if str(tid).isdigit() else str(tid),
                    "fid": target_fid,
                    "title": title,
                    "author": str(item.get("author") or "unknown"),
                    "author_id": str(item.get("authorid") or ""),
                    "published_at": published_at,
                    "replies": int(item.get("replies") or 0),
                    "recommend": int(item.get("recommend") or 0),
                    "url": f"{self.base_url}/read.php?tid={tid}",
                }
            )

        return results

    def _parse_detail_json(
        self,
        payload: dict[str, Any],
        tid: int | str,
    ) -> RawGuideItem:
        """Convert NGA `read.php?__output=11` JSON payload into a clean `RawGuideItem`."""
        data_node = payload.get("data") if isinstance(payload.get("data"), dict) else payload
        thread_meta = data_node.get("__T") if isinstance(data_node.get("__T"), dict) else {}
        users_map = data_node.get("__U") if isinstance(data_node.get("__U"), dict) else {}
        replies_list = _extract_entries(data_node.get("__R"))

        if not replies_list:
            raise NgaRateLimitOrTruncatedError(f"NGA thread {tid} JSON response has empty __R")

        # Locate OP post (lou == 0 or first entry)
        op_post = next((r for r in replies_list if int(r.get("lou", -1)) == 0), replies_list[0])
        op_content_raw = str(op_post.get("content") or "")
        if not op_content_raw.strip():
            raise NgaRateLimitOrTruncatedError(f"NGA thread {tid} OP content is empty/truncated")

        op_author_id = str(op_post.get("authorid") or thread_meta.get("authorid") or "")
        author_name = str(thread_meta.get("author") or "")
        if not author_name and op_author_id and op_author_id in users_map:
            user_entry = users_map[op_author_id]
            if isinstance(user_entry, dict):
                author_name = str(user_entry.get("username") or "")
        if not author_name:
            author_name = str(op_post.get("author") or "unknown")

        title = html.unescape(
            str(thread_meta.get("subject") or op_post.get("subject") or f"NGA Thread {tid}")
        ).strip()

        raw_ts = op_post.get("postdatetimestamp") or op_post.get("postdate") or thread_meta.get("postdate")
        published_at = _format_nga_timestamp(raw_ts)

        op_text, op_images = clean_nga_bbcode(op_content_raw)
        image_urls: list[str] = list(op_images)
        seen_images = set(image_urls)

        # Capture OP follow-up floors (common in NGA guides for 2F/3F reservation edits)
        pinned_comments: list[str] = []
        for reply in replies_list:
            if reply is op_post:
                continue
            reply_author_id = str(reply.get("authorid") or "")
            if op_author_id and reply_author_id == op_author_id:
                follow_text, follow_imgs = clean_nga_bbcode(str(reply.get("content") or ""))
                if follow_text:
                    lou = reply.get("lou", "")
                    pinned_comments.append(f"[{lou}L 楼主补充] {follow_text}" if lou != "" else follow_text)
                for img in follow_imgs:
                    if img not in seen_images:
                        seen_images.add(img)
                        image_urls.append(img)

        metrics: dict[str, float] = {}
        if thread_meta.get("replies") is not None:
            metrics["replies"] = float(thread_meta["replies"])
        if op_post.get("score") is not None:
            metrics["likes"] = float(op_post["score"])
        elif thread_meta.get("recommend") is not None:
            metrics["likes"] = float(thread_meta["recommend"])

        return RawGuideItem(
            platform="nga",
            source_id=f"nga_{tid}",
            url=f"{self.base_url}/read.php?tid={tid}",
            title=title,
            author=author_name,
            published_at=published_at,
            text_body=op_text,
            pinned_comments=pinned_comments,
            image_urls=image_urls,
            metrics=metrics,
            extra={
                "tid": str(tid),
                "fid": str(thread_meta.get("fid") or self.config.fid),
                "fallback_used": False,
            },
        )

    def fetch_thread_detail(
        self,
        tid: int | str,
        page: int = 1,
        watermark: WatermarkConfig | None = None,
    ) -> RawGuideItem | None:
        """Fetch NGA thread detail via `read.php?tid=...&__output=11` with HTML fallback.

        Returns `None` if the post fails the watermark cutoff check.
        """
        active_watermark = watermark or self.watermark
        url = f"{self.base_url}/read.php"
        params = {
            "tid": str(tid),
            "page": str(page),
            "__output": str(self.config.output_format),
        }

        item: RawGuideItem | None = None
        fallback_trigger_error: Exception | None = None
        raw_text_from_json_call = ""

        try:
            resp = self.client.get(url, params=params, headers=self.build_headers())
            if resp.status_code in (403, 429, 500, 502, 503):
                raise NgaRateLimitOrTruncatedError(
                    f"NGA JSON endpoint returned HTTP {resp.status_code}"
                )
            resp.raise_for_status()
            raw_text_from_json_call = decode_nga_response(
                resp.content,
                resp.headers.get("content-type"),
            )
            payload = parse_nga_json_payload(raw_text_from_json_call)
            item = self._parse_detail_json(payload, tid=tid)
        except (NgaRateLimitOrTruncatedError, httpx.HTTPStatusError) as exc:
            fallback_trigger_error = exc

        if item is None:
            if not self.config.html_fallback_enabled:
                if fallback_trigger_error is not None:
                    raise fallback_trigger_error
                return None

            # If the JSON endpoint itself already returned HTML with postcontent0, parse directly
            if "postcontent0" in raw_text_from_json_call.lower():
                html_text = raw_text_from_json_call
            else:
                html_resp = self.client.get(
                    url,
                    params={"tid": str(tid), "page": str(page)},
                    headers=self.build_headers(),
                )
                html_resp.raise_for_status()
                html_text = decode_nga_response(
                    html_resp.content,
                    html_resp.headers.get("content-type"),
                )
            item = parse_nga_html_fallback(html_text, tid=tid, base_url=self.base_url)

        if active_watermark is not None:
            allowed, _ = is_within_watermark(item.published_at, active_watermark)
            if not allowed:
                return None

        return item

    def collect(
        self,
        fids: list[int] | None = None,
        max_pages: int = 1,
        max_items: int | None = None,
        keywords: list[str] | None = None,
    ) -> list[RawGuideItem]:
        """High-level collection loop across configured NGA subforums."""
        target_fids = fids if fids is not None else list(self.config.subforum_fids or [self.config.fid])
        quota = max_items if max_items is not None else self.config.max_daily_quota
        active_keywords = keywords if keywords is not None else self.config.search_keywords

        collected: list[RawGuideItem] = []
        seen_tids: set[str] = set()

        for fid in target_fids:
            for page in range(1, max_pages + 1):
                if len(collected) >= quota:
                    return collected
                threads = self.fetch_thread_list(
                    fid=fid,
                    page=page,
                    watermark=self.watermark,
                    keywords=active_keywords,
                )
                for thread in threads:
                    if len(collected) >= quota:
                        return collected
                    tid_str = str(thread["tid"])
                    if tid_str in seen_tids:
                        continue
                    seen_tids.add(tid_str)
                    self._apply_delay()
                    detail = self.fetch_thread_detail(tid=tid_str, watermark=self.watermark)
                    if detail is not None:
                        collected.append(detail)

        return collected
