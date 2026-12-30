"""Offline unit tests for PRTS icon sync pipeline (sync_icons.py & CLI sync-icons)."""

from __future__ import annotations

import io
import json
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import httpx
from PIL import Image

from weishu_pipeline.cli import main as cli_main
from weishu_pipeline.sync_icons import (
    BOND_ICON_SIZE,
    UNIT_ICON_SIZE,
    _ProxyFallbackSession,
    bond_candidate_titles,
    convert_image_bytes_to_webp,
    sync_icons,
    unit_candidate_titles,
)


def _make_png_bytes(width: int, height: int, color: tuple[int, int, int, int] = (56, 189, 248, 255)) -> bytes:
    img = Image.new("RGBA", (width, height), color)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _write_sample_bundle(path: Path) -> None:
    bundle = {
        "units": [
            {
                "chessId": "chess_char_1_01_a",
                "charId": "char_4207_branch",
                "name": "折桠",
                "tier": 1,
                "isDiySlot": False,
                "isHidden": False,
            },
            {
                "chessId": "chess_char_6_sp_a",
                "charId": "char_618_acrbot",
                "name": "“暴躁铁皮”",
                "tier": 6,
                "isDiySlot": False,
                "isHidden": True,
            },
            {
                "chessId": "chess_char_5_miss_a",
                "charId": "char_9999_missing",
                "name": "不存在干员",
                "tier": 5,
                "isDiySlot": False,
                "isHidden": False,
            },
            {
                "chessId": "chess_char_5_diy1_a",
                "charId": "chess_char_5_diy1_a",
                "name": "自选干员槽 5阶-1",
                "tier": 5,
                "isDiySlot": True,
                "isHidden": False,
            },
        ],
        "bonds": [
            {"bondId": "yanShip", "name": "炎", "category": "core"},
            {"bondId": "emptyShip", "name": "协防干员", "category": "special"},
            {"bondId": "ghostShip", "name": "未知盟约", "category": "special"},
        ],
    }
    path.write_text(json.dumps(bundle, ensure_ascii=False, indent=2), encoding="utf-8")


def _build_mock_transport(
    file_urls: dict[str, str],
    image_bytes_by_url: dict[str, bytes],
    request_log: list[str] | None = None,
) -> httpx.MockTransport:
    """Create a deterministic offline httpx.MockTransport emulating PRTS MediaWiki API + CDN."""

    def handler(request: httpx.Request) -> httpx.Response:
        url_str = str(request.url)
        if request_log is not None:
            request_log.append(url_str)

        parsed = urlparse(url_str)
        if parsed.path.endswith("/api.php"):
            qs = parse_qs(parsed.query)
            titles_raw = qs.get("titles", [""])[0]
            requested_titles = [t for t in titles_raw.split("|") if t]
            normalized = []
            pages: dict[str, Any] = {}
            neg_id = -1
            pos_id = 100
            for raw_t in requested_titles:
                # Simulate MediaWiki normalizing File: -> 文件: and _ -> space
                norm_t = raw_t.replace("File:", "文件:").replace("_", " ")
                if norm_t != raw_t:
                    normalized.append({"from": raw_t, "to": norm_t})
                if raw_t in file_urls:
                    pages[str(pos_id)] = {
                        "pageid": pos_id,
                        "ns": 6,
                        "title": norm_t,
                        "imageinfo": [{"url": file_urls[raw_t]}],
                    }
                    pos_id += 1
                else:
                    pages[str(neg_id)] = {
                        "ns": 6,
                        "title": norm_t,
                        "missing": "",
                    }
                    neg_id -= 1
            return httpx.Response(
                200,
                json={"query": {"normalized": normalized, "pages": pages}},
            )

        if url_str in image_bytes_by_url:
            return httpx.Response(
                200,
                content=image_bytes_by_url[url_str],
                headers={"content-type": "image/png"},
            )

        return httpx.Response(404, text="Not Found")

    return httpx.MockTransport(handler)


def test_candidate_title_resolution() -> None:
    normal = unit_candidate_titles({"name": "折桠"})
    assert normal == ["File:头像_折桠.png"]

    quoted = unit_candidate_titles({"name": "“暴躁铁皮”"})
    assert quoted[0] == "File:头像_“暴躁铁皮”.png"
    assert "File:头像_暴躁铁皮.png" in quoted

    parens = unit_candidate_titles({"name": "阿米娅(近卫)"})
    assert parens[0] == "File:头像_阿米娅(近卫).png"
    assert "File:头像_阿米娅（近卫）.png" in parens

    bonds = bond_candidate_titles({"name": "炎"})
    assert bonds == [
        "File:卫戍协议_盟约_炎.png",
        "File:卫戍协议_Logo_炎.png",
        "File:卫戍协议_logo_炎.png",
    ]


def test_convert_image_bytes_to_webp_square_and_nonsquare() -> None:
    square_png = _make_png_bytes(180, 180, (245, 158, 11, 255))
    unit_webp = convert_image_bytes_to_webp(square_png, UNIT_ICON_SIZE, 82)
    assert unit_webp[:4] == b"RIFF"
    assert unit_webp[8:12] == b"WEBP"
    with Image.open(io.BytesIO(unit_webp)) as img:
        assert img.size == (96, 96)

    # Non-square emblem should be centered on transparent 64x64 canvas without squishing
    rect_png = _make_png_bytes(120, 60, (56, 189, 248, 255))
    bond_webp = convert_image_bytes_to_webp(rect_png, BOND_ICON_SIZE, 85)
    with Image.open(io.BytesIO(bond_webp)) as img:
        assert img.size == (64, 64)
        rgba = img.convert("RGBA")
        # Top-left corner should remain transparent due to letterboxing
        assert rgba.getpixel((0, 0))[3] == 0
        # Center pixel should be opaque
        assert rgba.getpixel((32, 32))[3] > 200


def test_sync_icons_full_manifest_and_skip_existing(tmp_path: Path) -> None:
    bundle_path = tmp_path / "bundle.json"
    out_dir = tmp_path / "icons"
    _write_sample_bundle(bundle_path)

    file_urls = {
        "File:头像_折桠.png": "https://media.prts.wiki/a/a0/branch.png",
        # Fallback candidate test: primary quoted misses, stripped quotes succeeds
        "File:头像_暴躁铁皮.png": "https://media.prts.wiki/c/cf/acrbot.png",
        "File:卫戍协议_盟约_炎.png": "https://media.prts.wiki/1/11/yan.png",
        # Fallback candidate test for bond: 盟约 misses, Logo succeeds
        "File:卫戍协议_Logo_协防干员.png": "https://media.prts.wiki/2/22/empty.png",
    }
    img_bytes = {
        "https://media.prts.wiki/a/a0/branch.png": _make_png_bytes(180, 180),
        "https://media.prts.wiki/c/cf/acrbot.png": _make_png_bytes(180, 180),
        "https://media.prts.wiki/1/11/yan.png": _make_png_bytes(128, 128),
        "https://media.prts.wiki/2/22/empty.png": _make_png_bytes(100, 80),
    }

    req_log: list[str] = []
    transport = _build_mock_transport(file_urls, img_bytes, req_log)
    with httpx.Client(transport=transport) as client:
        res = sync_icons(bundle_path=bundle_path, out_dir=out_dir, workers=4, client=client)

    assert res["dryRun"] is False
    assert res["skippedDiyCount"] == 1
    assert set(res["units"].keys()) == {"char_4207_branch", "char_618_acrbot"}
    assert res["units"]["char_4207_branch"] == "assets/icons/units/char_4207_branch.webp"
    assert res["missingUnits"] == ["char_9999_missing"]
    assert "chess_char_5_diy1_a" not in res["missingUnits"]
    assert set(res["bonds"].keys()) == {"yanShip", "emptyShip"}
    assert res["missingBonds"] == ["ghostShip"]
    assert res["totalBytes"] > 0

    manifest_path = out_dir / "icon-manifest.json"
    assert manifest_path.exists()
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    for key in ("generatedAt", "units", "bonds", "missingUnits", "missingBonds", "totalBytes"):
        assert key in manifest

    # Verify actual WebP output sizes on disk
    with Image.open(out_dir / "units" / "char_4207_branch.webp") as img:
        assert img.size == (96, 96)
    with Image.open(out_dir / "bonds" / "emptyShip.webp") as img:
        assert img.size == (64, 64)

    # Re-run with --skip-existing: already-downloaded icons must not be re-downloaded
    req_log_skip: list[str] = []
    transport2 = _build_mock_transport(file_urls, img_bytes, req_log_skip)
    with httpx.Client(transport=transport2) as client2:
        res2 = sync_icons(
            bundle_path=bundle_path,
            out_dir=out_dir,
            skip_existing=True,
            workers=2,
            client=client2,
        )
    assert res2["skippedExistingUnits"] == 2
    assert res2["skippedExistingBonds"] == 2
    assert set(res2["units"].keys()) == {"char_4207_branch", "char_618_acrbot"}
    assert set(res2["bonds"].keys()) == {"yanShip", "emptyShip"}
    assert not any("media.prts.wiki" in u for u in req_log_skip)


def test_sync_icons_dry_run_writes_nothing(tmp_path: Path) -> None:
    bundle_path = tmp_path / "bundle.json"
    out_dir = tmp_path / "dry_icons"
    _write_sample_bundle(bundle_path)

    file_urls = {
        "File:头像_折桠.png": "https://media.prts.wiki/a/a0/branch.png",
        "File:卫戍协议_盟约_炎.png": "https://media.prts.wiki/1/11/yan.png",
    }
    req_log: list[str] = []
    transport = _build_mock_transport(file_urls, {}, req_log)
    with httpx.Client(transport=transport) as client:
        res = sync_icons(bundle_path=bundle_path, out_dir=out_dir, dry_run=True, client=client)

    assert res["dryRun"] is True
    assert res["wouldDownloadUnits"] == 1
    assert res["wouldDownloadBonds"] == 1
    assert not out_dir.exists()
    assert not any("media.prts.wiki" in u for u in req_log)


def test_proxy_fallback_switches_to_trust_env_false(monkeypatch: Any) -> None:
    calls: list[bool] = []

    def fake_create_http_client(
        timeout: float = 20.0,
        trust_env: bool = True,
        transport: httpx.BaseTransport | None = None,
    ) -> httpx.Client:
        calls.append(trust_env)

        def handler(request: httpx.Request) -> httpx.Response:
            if trust_env:
                raise httpx.ProxyError("proxy dropped SSL handshake")
            return httpx.Response(200, json={"ok": True})

        return httpx.Client(transport=httpx.MockTransport(handler))

    monkeypatch.setattr("weishu_pipeline.sync_icons.create_http_client", fake_create_http_client)
    session = _ProxyFallbackSession(client=None, allow_proxy_fallback=True, max_retries=0)
    try:
        resp = session.get("https://prts.wiki/api.php")
        assert resp.status_code == 200
        assert resp.json() == {"ok": True}
        assert calls == [True, False]
    finally:
        session.close()


def test_cli_sync_icons_subcommand(monkeypatch: Any, tmp_path: Path) -> None:
    captured: dict[str, Any] = {}

    def fake_sync_icons(**kwargs: Any) -> dict[str, Any]:
        captured.update(kwargs)
        return {
            "dryRun": kwargs.get("dry_run", False),
            "generatedAt": "2026-01-01T00:00:00Z",
            "units": {"char_4207_branch": "assets/icons/units/char_4207_branch.webp"},
            "bonds": {"yanShip": "assets/icons/bonds/yanShip.webp"},
            "missingUnits": [],
            "missingBonds": [],
            "skippedDiyCount": 12,
            "totalBytes": 12345,
        }

    monkeypatch.setattr("weishu_pipeline.cli.sync_icons", fake_sync_icons)
    rc = cli_main(
        [
            "sync-icons",
            "--bundle",
            str(tmp_path / "b.json"),
            "--out-dir",
            str(tmp_path / "out"),
            "--dry-run",
            "--skip-existing",
            "--workers",
            "4",
        ]
    )
    assert rc == 0
    assert captured["dry_run"] is True
    assert captured["skip_existing"] is True
    assert captured["workers"] == 4
