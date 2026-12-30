"""PRTS MediaWiki icon downloader and WebP compression pipeline for Stronghold Protocol."""

from __future__ import annotations

import io
import json
import re
import ssl
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
from PIL import Image

from .paths import DIST_DIR, REPO_ROOT

PRTS_API_URL = "https://prts.wiki/api.php"
DEFAULT_BUNDLE_PATH = DIST_DIR / "bundle.json"
DEFAULT_ICONS_OUT_DIR = REPO_ROOT / "apps" / "web" / "public" / "assets" / "icons"

UNIT_ICON_SIZE = (96, 96)
UNIT_WEBP_QUALITY = 82
BOND_ICON_SIZE = (64, 64)
BOND_WEBP_QUALITY = 85

API_BATCH_SIZE = 40
DEFAULT_USER_AGENT = "weishu-pipeline/0.1.0 (+https://github.com/local/weishuxieyi)"


def _dedupe_preserve_order(items: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for item in items:
        if item and item not in seen:
            seen.add(item)
            out.append(item)
    return out


def unit_candidate_titles(unit: dict[str, Any]) -> list[str]:
    """Build ordered PRTS MediaWiki File: titles for an operator avatar."""
    name = str(unit.get("name") or "").strip()
    if not name:
        return []

    candidates = [f"File:头像_{name}.png"]

    # Normalized fallback variants for special punctuation or alter naming
    stripped_quotes = re.sub(r'[“”"「」『』]', "", name).strip()
    if stripped_quotes and stripped_quotes != name:
        candidates.append(f"File:头像_{stripped_quotes}.png")

    ascii_parens = name.replace("（", "(").replace("）", ")")
    if ascii_parens != name:
        candidates.append(f"File:头像_{ascii_parens}.png")

    fullwidth_parens = name.replace("(", "（").replace(")", "）")
    if fullwidth_parens != name:
        candidates.append(f"File:头像_{fullwidth_parens}.png")

    if " " in name:
        candidates.append(f"File:头像_{name.replace(' ', '_')}.png")

    return _dedupe_preserve_order(candidates)


def bond_candidate_titles(bond: dict[str, Any]) -> list[str]:
    """Build ordered PRTS MediaWiki File: titles for a Stronghold Protocol bond icon."""
    name = str(bond.get("name") or "").strip()
    if not name:
        return []

    return _dedupe_preserve_order(
        [
            f"File:卫戍协议_盟约_{name}.png",
            f"File:卫戍协议_Logo_{name}.png",
            f"File:卫戍协议_logo_{name}.png",
        ]
    )


def create_http_client(
    timeout: float = 20.0,
    trust_env: bool = True,
    transport: httpx.BaseTransport | None = None,
) -> httpx.Client:
    """Create a configured httpx.Client for PRTS API and static asset downloads."""
    headers = {
        "User-Agent": DEFAULT_USER_AGENT,
        "Accept": "*/*",
    }
    kwargs: dict[str, Any] = {
        "timeout": timeout,
        "follow_redirects": True,
        "headers": headers,
        "trust_env": trust_env,
    }
    if transport is not None:
        kwargs["transport"] = transport
    return httpx.Client(**kwargs)


class _ProxyFallbackSession:
    """Thread-safe HTTP helper that falls back to trust_env=False if a proxy drops SSL."""

    def __init__(
        self,
        client: httpx.Client | None = None,
        timeout: float = 20.0,
        allow_proxy_fallback: bool = True,
        max_retries: int = 2,
    ) -> None:
        self._owns_primary = client is None
        self._primary = client if client is not None else create_http_client(timeout=timeout, trust_env=True)
        self._fallback: httpx.Client | None = None
        self._use_fallback = False
        self._timeout = timeout
        self._allow_proxy_fallback = allow_proxy_fallback
        self._max_retries = max(0, max_retries)
        self._lock = threading.Lock()

    def _get_or_create_fallback(self) -> httpx.Client:
        with self._lock:
            if self._fallback is None:
                self._fallback = create_http_client(timeout=self._timeout, trust_env=False)
            self._use_fallback = True
            return self._fallback

    def _active_client(self) -> httpx.Client:
        with self._lock:
            if self._use_fallback and self._fallback is not None:
                return self._fallback
            return self._primary

    def get(self, url: str, *, params: dict[str, Any] | None = None) -> httpx.Response:
        last_exc: Exception | None = None
        for attempt in range(self._max_retries + 1):
            active = self._active_client()
            try:
                resp = active.get(url, params=params)
                if resp.status_code in (429, 500, 502, 503, 504) and attempt < self._max_retries:
                    time.sleep(0.4 * (attempt + 1))
                    continue
                resp.raise_for_status()
                return resp
            except (httpx.ProxyError, httpx.ConnectError, ssl.SSLError, httpx.RemoteProtocolError) as exc:
                last_exc = exc
                if self._allow_proxy_fallback and not self._use_fallback:
                    fallback_client = self._get_or_create_fallback()
                    try:
                        resp = fallback_client.get(url, params=params)
                        resp.raise_for_status()
                        return resp
                    except Exception as fb_exc:  # noqa: BLE001
                        last_exc = fb_exc
                if attempt < self._max_retries:
                    time.sleep(0.4 * (attempt + 1))
            except httpx.HTTPError as exc:
                last_exc = exc
                if attempt < self._max_retries:
                    time.sleep(0.4 * (attempt + 1))
        assert last_exc is not None
        raise last_exc

    def close(self) -> None:
        if self._owns_primary:
            self._primary.close()
        if self._fallback is not None:
            self._fallback.close()


def resolve_mediawiki_image_urls(
    titles: list[str],
    session: _ProxyFallbackSession,
    api_url: str = PRTS_API_URL,
    batch_size: int = API_BATCH_SIZE,
) -> dict[str, str]:
    """Resolve MediaWiki File: titles to direct static image URLs in batched API calls."""
    unique_titles = _dedupe_preserve_order(titles)
    resolved: dict[str, str] = {}
    if not unique_titles:
        return resolved

    for idx in range(0, len(unique_titles), max(1, batch_size)):
        chunk = unique_titles[idx : idx + max(1, batch_size)]
        resp = session.get(
            api_url,
            params={
                "action": "query",
                "prop": "imageinfo",
                "iiprop": "url",
                "redirects": "1",
                "titles": "|".join(chunk),
                "format": "json",
            },
        )
        payload = resp.json()
        query = payload.get("query") or {}

        norm_map: dict[str, str] = {}
        for item in query.get("normalized") or []:
            if isinstance(item, dict) and item.get("from") and item.get("to"):
                norm_map[str(item["from"])] = str(item["to"])

        redirect_map: dict[str, str] = {}
        for item in query.get("redirects") or []:
            if isinstance(item, dict) and item.get("from") and item.get("to"):
                redirect_map[str(item["from"])] = str(item["to"])

        pages = query.get("pages") or {}
        url_by_final_title: dict[str, str] = {}
        for page in pages.values():
            if not isinstance(page, dict) or "missing" in page:
                continue
            title = str(page.get("title") or "")
            imageinfo = page.get("imageinfo") or []
            if title and isinstance(imageinfo, list) and imageinfo:
                img_url = imageinfo[0].get("url")
                if isinstance(img_url, str) and img_url:
                    url_by_final_title[title] = img_url

        for raw_title in chunk:
            canonical = norm_map.get(raw_title, raw_title)
            # Follow redirect chain if present (bounded to avoid loops)
            for _ in range(5):
                nxt = redirect_map.get(canonical)
                if not nxt or nxt == canonical:
                    break
                canonical = nxt
            hit = url_by_final_title.get(canonical) or url_by_final_title.get(raw_title)
            if hit:
                resolved[raw_title] = hit

    return resolved


def convert_image_bytes_to_webp(
    raw_bytes: bytes,
    size: tuple[int, int],
    quality: int,
) -> bytes:
    """Decode raw PNG/JPG/WebP bytes, resize preserving aspect ratio, and encode to WebP."""
    target_w, target_h = size
    with Image.open(io.BytesIO(raw_bytes)) as img:
        rgba = img.convert("RGBA")
        if rgba.width == rgba.height and target_w == target_h:
            resized = rgba.resize((target_w, target_h), Image.Resampling.LANCZOS)
        else:
            fitted = rgba.copy()
            fitted.thumbnail((target_w, target_h), Image.Resampling.LANCZOS)
            canvas = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
            offset_x = (target_w - fitted.width) // 2
            offset_y = (target_h - fitted.height) // 2
            canvas.paste(fitted, (offset_x, offset_y), fitted)
            resized = canvas

        out_buf = io.BytesIO()
        resized.save(out_buf, format="WEBP", quality=quality, method=6)
        return out_buf.getvalue()


def _resolve_candidates_in_rounds(
    items: list[tuple[str, list[str]]],
    session: _ProxyFallbackSession,
    api_url: str,
) -> dict[str, tuple[str, str]]:
    """Resolve entity_id -> (matched_title, image_url) trying candidate lists round by round."""
    matched: dict[str, tuple[str, str]] = {}
    if not items:
        return matched

    max_rounds = max((len(cands) for _, cands in items), default=0)
    for round_idx in range(max_rounds):
        pending_titles: list[str] = []
        pending_items: list[tuple[str, str]] = []
        for entity_id, cands in items:
            if entity_id in matched:
                continue
            if round_idx < len(cands):
                t = cands[round_idx]
                pending_titles.append(t)
                pending_items.append((entity_id, t))
        if not pending_titles:
            break
        resolved_urls = resolve_mediawiki_image_urls(
            pending_titles,
            session=session,
            api_url=api_url,
        )
        for entity_id, title in pending_items:
            url = resolved_urls.get(title)
            if url:
                matched[entity_id] = (title, url)

    return matched


def sync_icons(
    bundle_path: Path = DEFAULT_BUNDLE_PATH,
    out_dir: Path = DEFAULT_ICONS_OUT_DIR,
    *,
    dry_run: bool = False,
    skip_existing: bool = False,
    workers: int = 8,
    timeout: float = 20.0,
    api_url: str = PRTS_API_URL,
    client: httpx.Client | None = None,
) -> dict[str, Any]:
    """Download official unit & bond icons from PRTS and compress to bundled WebP assets."""
    bundle = json.loads(Path(bundle_path).read_text(encoding="utf-8"))
    raw_units: list[dict[str, Any]] = list(bundle.get("units") or [])
    raw_bonds: list[dict[str, Any]] = list(bundle.get("bonds") or [])

    active_units = [u for u in raw_units if not u.get("isDiySlot")]
    skipped_diy_count = len(raw_units) - len(active_units)

    units_dir = out_dir / "units"
    bonds_dir = out_dir / "bonds"

    existing_unit_ids: set[str] = set()
    existing_bond_ids: set[str] = set()

    if skip_existing:
        for u in active_units:
            cid = str(u["charId"])
            p = units_dir / f"{cid}.webp"
            if p.exists() and p.stat().st_size > 0:
                existing_unit_ids.add(cid)
        for b in raw_bonds:
            bid = str(b["bondId"])
            p = bonds_dir / f"{bid}.webp"
            if p.exists() and p.stat().st_size > 0:
                existing_bond_ids.add(bid)

    units_to_fetch = [u for u in active_units if str(u["charId"]) not in existing_unit_ids]
    bonds_to_fetch = [b for b in raw_bonds if str(b["bondId"]) not in existing_bond_ids]

    session = _ProxyFallbackSession(
        client=client,
        timeout=timeout,
        allow_proxy_fallback=(client is None),
    )

    try:
        unit_candidates = [(str(u["charId"]), unit_candidate_titles(u)) for u in units_to_fetch]
        bond_candidates = [(str(b["bondId"]), bond_candidate_titles(b)) for b in bonds_to_fetch]

        resolved_units = _resolve_candidates_in_rounds(unit_candidates, session, api_url)
        resolved_bonds = _resolve_candidates_in_rounds(bond_candidates, session, api_url)

        if dry_run:
            dry_units_map: dict[str, str] = {}
            missing_units: list[str] = []
            for u in active_units:
                cid = str(u["charId"])
                if cid in existing_unit_ids or cid in resolved_units:
                    dry_units_map[cid] = f"assets/icons/units/{cid}.webp"
                else:
                    missing_units.append(cid)

            dry_bonds_map: dict[str, str] = {}
            missing_bonds: list[str] = []
            for b in raw_bonds:
                bid = str(b["bondId"])
                if bid in existing_bond_ids or bid in resolved_bonds:
                    dry_bonds_map[bid] = f"assets/icons/bonds/{bid}.webp"
                else:
                    missing_bonds.append(bid)

            return {
                "dryRun": True,
                "generatedAt": datetime.now(timezone.utc).isoformat(),
                "units": dict(sorted(dry_units_map.items())),
                "bonds": dict(sorted(dry_bonds_map.items())),
                "missingUnits": sorted(missing_units),
                "missingBonds": sorted(missing_bonds),
                "skippedDiyCount": skipped_diy_count,
                "skippedExistingUnits": len(existing_unit_ids),
                "skippedExistingBonds": len(existing_bond_ids),
                "wouldDownloadUnits": len(resolved_units),
                "wouldDownloadBonds": len(resolved_bonds),
                "totalBytes": 0,
            }

        units_dir.mkdir(parents=True, exist_ok=True)
        bonds_dir.mkdir(parents=True, exist_ok=True)

        jobs: list[tuple[str, str, str, Path, tuple[int, int], int]] = []
        for cid, (_, img_url) in resolved_units.items():
            jobs.append(
                (
                    "unit",
                    cid,
                    img_url,
                    units_dir / f"{cid}.webp",
                    UNIT_ICON_SIZE,
                    UNIT_WEBP_QUALITY,
                )
            )
        for bid, (_, img_url) in resolved_bonds.items():
            jobs.append(
                (
                    "bond",
                    bid,
                    img_url,
                    bonds_dir / f"{bid}.webp",
                    BOND_ICON_SIZE,
                    BOND_WEBP_QUALITY,
                )
            )

        downloaded_units: set[str] = set()
        downloaded_bonds: set[str] = set()
        download_errors: list[str] = []

        def _fetch_and_encode(
            job: tuple[str, str, str, Path, tuple[int, int], int],
        ) -> tuple[str, str, int | None, str | None]:
            kind, entity_id, img_url, dest_path, size, quality = job
            try:
                resp = session.get(img_url)
                webp_bytes = convert_image_bytes_to_webp(resp.content, size=size, quality=quality)
                dest_path.write_bytes(webp_bytes)
                return kind, entity_id, len(webp_bytes), None
            except Exception as exc:  # noqa: BLE001
                return kind, entity_id, None, f"{kind}:{entity_id} ({img_url}): {exc}"

        max_workers = max(1, int(workers))
        if jobs:
            with ThreadPoolExecutor(max_workers=min(max_workers, len(jobs))) as executor:
                futures = [executor.submit(_fetch_and_encode, job) for job in jobs]
                for future in as_completed(futures):
                    kind, entity_id, size_bytes, err = future.result()
                    if err is not None or size_bytes is None:
                        download_errors.append(err or f"{kind}:{entity_id} failed")
                        print(f"[sync-icons] WARN {err}", file=sys.stderr)
                    elif kind == "unit":
                        downloaded_units.add(entity_id)
                    else:
                        downloaded_bonds.add(entity_id)

        units_map: dict[str, str] = {}
        missing_units_final: list[str] = []
        total_bytes = 0

        for u in active_units:
            cid = str(u["charId"])
            target = units_dir / f"{cid}.webp"
            if (cid in existing_unit_ids or cid in downloaded_units) and target.exists():
                units_map[cid] = f"assets/icons/units/{cid}.webp"
                total_bytes += target.stat().st_size
            else:
                missing_units_final.append(cid)

        bonds_map: dict[str, str] = {}
        missing_bonds_final: list[str] = []

        for b in raw_bonds:
            bid = str(b["bondId"])
            target = bonds_dir / f"{bid}.webp"
            if (bid in existing_bond_ids or bid in downloaded_bonds) and target.exists():
                bonds_map[bid] = f"assets/icons/bonds/{bid}.webp"
                total_bytes += target.stat().st_size
            else:
                missing_bonds_final.append(bid)

        manifest = {
            "generatedAt": datetime.now(timezone.utc).isoformat(),
            "units": dict(sorted(units_map.items())),
            "bonds": dict(sorted(bonds_map.items())),
            "missingUnits": sorted(missing_units_final),
            "missingBonds": sorted(missing_bonds_final),
            "totalBytes": total_bytes,
        }

        manifest_path = out_dir / "icon-manifest.json"
        manifest_path.write_text(
            json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        return {
            **manifest,
            "dryRun": False,
            "manifestPath": str(manifest_path),
            "skippedDiyCount": skipped_diy_count,
            "skippedExistingUnits": len(existing_unit_ids),
            "skippedExistingBonds": len(existing_bond_ids),
            "downloadedUnits": len(downloaded_units),
            "downloadedBonds": len(downloaded_bonds),
            "errors": download_errors,
        }
    finally:
        session.close()
