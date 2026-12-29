"""Offline deterministic tests for the Bilibili hybrid collector (WBI + L0/L1/L2)."""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import urlencode

import httpx
import pytest

from weishu_pipeline.collectors.bilibili import (
    BilibiliCollector,
    BilibiliRateLimitError,
    build_bilibili_headers,
    build_ytdlp_audio_command,
    download_audio_ytdlp,
    extract_wbi_key_from_url,
    fetch_ai_summary,
    fetch_opus_detail,
    fetch_pinned_comments,
    fetch_subtitles,
    fetch_wbi_keys,
    filter_l0_candidates,
    get_mixin_key,
    parse_duration_seconds,
    sign_wbi_params,
)
from weishu_pipeline.m3_models import (
    BilibiliSourceConfig,
    CN_TIMEZONE,
    RawGuideItem,
    WatermarkConfig,
)

# Official Bilibili WBI reference keys
TEST_IMG_KEY = "7cd084941338484aae1ad9425b84077c"
TEST_SUB_KEY = "4932caff0ff746eab6f01bf08b70ac45"
TEST_WBI_KEYS = (TEST_IMG_KEY, TEST_SUB_KEY)


def _make_watermark(
    *,
    allow_pinned_errata_rescan: bool = True,
    grace_window_hours: int = 12,
) -> WatermarkConfig:
    return WatermarkConfig(
        season_id="act3autochess",
        patch_version="V3_1_1",
        patch_effective_date="2026-12-02T16:00:00+08:00",
        grace_window_hours=grace_window_hours,
        allow_pinned_errata_rescan=allow_pinned_errata_rescan,
    )


def _make_config(**overrides: Any) -> BilibiliSourceConfig:
    defaults: dict[str, Any] = {
        "whitelist_ups": [{"mid": 10001, "name": "TestGuideUP", "enabled": True}],
        "search_keywords": ["卫戍协议 四合院"],
        "min_duration_seconds": 120,
        "min_fav_view_ratio": 0.015,
        "min_coin_view_ratio": 0.005,
        "min_views": 500,
        "min_delay_seconds": 0.0,
        "max_delay_seconds": 0.0,
        "max_daily_quota": 50,
        "cookie_env": "BILI_COOKIE",
    }
    defaults.update(overrides)
    return BilibiliSourceConfig(**defaults)


# ---------------------------------------------------------------------------
# 1. WBI Signature Determinism
# ---------------------------------------------------------------------------


def test_wbi_mixin_key_matches_standard_vector() -> None:
    mixin = get_mixin_key(TEST_IMG_KEY + TEST_SUB_KEY)
    assert len(mixin) == 32
    assert mixin == "ea1db124af3c7062474693fa704f4ff8"


def test_wbi_mixin_key_rejects_short_source() -> None:
    with pytest.raises(ValueError, match="at least 64"):
        get_mixin_key("too_short")


def test_sign_wbi_params_deterministic_and_filters_special_chars() -> None:
    params = {
        "foo": "114",
        "bar": "514",
        "baz": "1919810!'()*",
        "w_rid": "stale_old_sig",
    }
    signed = sign_wbi_params(params, TEST_IMG_KEY, TEST_SUB_KEY, wts=1702204169)

    assert signed["baz"] == "1919810"
    assert signed["wts"] == "1702204169"
    # Verify exact key sort order before w_rid
    keys_without_sig = [k for k in signed.keys() if k != "w_rid"]
    assert keys_without_sig == ["bar", "baz", "foo", "wts"]

    expected_query = urlencode(
        {"bar": "514", "baz": "1919810", "foo": "114", "wts": "1702204169"}
    )
    expected_rid = hashlib.md5(
        (expected_query + "ea1db124af3c7062474693fa704f4ff8").encode("utf-8")
    ).hexdigest()
    assert signed["w_rid"] == expected_rid

    # Determinism check
    signed_again = sign_wbi_params(params, TEST_IMG_KEY, TEST_SUB_KEY, wts=1702204169)
    assert signed == signed_again


def test_extract_and_fetch_wbi_keys_via_mock_transport() -> None:
    assert (
        extract_wbi_key_from_url(
            f"https://i0.hdslb.com/bfs/wbi/{TEST_IMG_KEY}.png"
        )
        == TEST_IMG_KEY
    )

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/x/web-interface/nav"
        return httpx.Response(
            200,
            json={
                "code": 0,
                "data": {
                    "wbi_img": {
                        "img_url": f"https://i0.hdslb.com/bfs/wbi/{TEST_IMG_KEY}.png",
                        "sub_url": f"https://i0.hdslb.com/bfs/wbi/{TEST_SUB_KEY}.png",
                    }
                },
            },
        )

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        img_key, sub_key = fetch_wbi_keys(client)
    assert (img_key, sub_key) == TEST_WBI_KEYS


# ---------------------------------------------------------------------------
# 2. Anti-risk Headers & Rate-Limit Error Handling (-352 / -412 / HTTP 412)
# ---------------------------------------------------------------------------


def test_build_headers_reads_cookie_from_env_and_merges_bili_ticket() -> None:
    cfg = _make_config(cookie_env="CUSTOM_BILI_COOKIE")
    fake_env = {
        "CUSTOM_BILI_COOKIE": "buvid3=abc; SESSDATA=xyz",
        "BILI_TICKET": "ticket_999",
    }
    headers = build_bilibili_headers(cfg, env=fake_env)
    assert headers["User-Agent"] == cfg.user_agent
    assert headers["Referer"] == "https://www.bilibili.com/"
    assert "buvid3=abc" in headers["Cookie"]
    assert "SESSDATA=xyz" in headers["Cookie"]
    assert "bili_ticket=ticket_999" in headers["Cookie"]

    # Should not duplicate bili_ticket when already inside cookie
    headers_dup = build_bilibili_headers(
        cfg,
        cookie="buvid3=abc; bili_ticket=existing",
        bili_ticket="ticket_999",
        env={},
    )
    assert headers_dup["Cookie"].count("bili_ticket=") == 1
    assert "bili_ticket=existing" in headers_dup["Cookie"]


@pytest.mark.parametrize(
    ("status_code", "body", "expected_code", "expected_status"),
    [
        (200, {"code": -352, "message": "风控校验失败"}, -352, 200),
        (200, {"code": -412, "message": "请求被拦截"}, -412, 200),
        (412, {"code": -412, "message": "Precondition Failed"}, None, 412),
        (429, {"message": "Too Many Requests"}, None, 429),
    ],
)
def test_rate_limit_error_raised_on_anti_risk_responses(
    status_code: int,
    body: dict[str, Any],
    expected_code: int | None,
    expected_status: int,
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(status_code, json=body)

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(BilibiliRateLimitError) as exc_info:
            fetch_ai_summary(client, "BV1test123", 101, 202, TEST_WBI_KEYS, wts=1700000000)

    assert exc_info.value.code == expected_code
    assert exc_info.value.status_code == expected_status


# ---------------------------------------------------------------------------
# 3. L0 Zero-Cost Rule Filter & Watermark Cutoff
# ---------------------------------------------------------------------------


def test_l0_filter_blocks_100pct_old_samples_and_allows_grace_window() -> None:
    wm = _make_watermark(allow_pinned_errata_rescan=True, grace_window_hours=12)
    cfg = _make_config(max_daily_quota=10)

    # Effective date: 2026-12-02T16:00:00+08:00; cutoff with 12h grace: 2026-12-02T04:00:00+08:00
    items = [
        # Old pre-watermark whitelist item (MUST be blocked from normal output, captured for errata rescan)
        {
            "bvid": "BV_OLD_WL",
            "published_at": "2026-11-28T12:00:00+08:00",
            "duration": "12:30",
            "views": 20000,
            "favorites": 1500,
            "coins": 600,
            "mid": 10001,
            "is_whitelist": True,
        },
        # Old pre-watermark non-whitelist item (MUST be 100% blocked everywhere)
        {
            "bvid": "BV_OLD_NONWL",
            "published_at": "2026-12-02T03:59:59+08:00",
            "duration": 600,
            "views": 50000,
            "favorites": 5000,
            "coins": 2000,
            "mid": 99999,
        },
        # Inside 12h grace window (MUST pass)
        {
            "bvid": "BV_GRACE",
            "published_at": "2026-12-02T08:00:00+08:00",
            "duration": "06:10",
            "views": 4000,
            "favorites": 120,  # 3.0% fav
            "coins": 40,  # 1.0% coin
            "mid": 20002,
        },
        # After effective date, highest quality (MUST rank #1)
        {
            "bvid": "BV_NEW_TOP",
            "published_at": "2026-12-05T20:00:00+08:00",
            "duration": 720,
            "views": 10000,
            "favorites": 800,  # 8.0% fav
            "coins": 400,  # 4.0% coin
            "mid": 10001,
        },
        # Fails duration (< 120s)
        {
            "bvid": "BV_SHORT",
            "published_at": "2026-12-05T20:00:00+08:00",
            "duration": "01:30",
            "views": 10000,
            "favorites": 800,
            "coins": 400,
        },
        # Fails fav/view ratio (< 1.5%)
        {
            "bvid": "BV_LOW_FAV",
            "published_at": "2026-12-05T20:00:00+08:00",
            "duration": 300,
            "views": 10000,
            "favorites": 50,
            "coins": 100,
        },
        # Fails coin/view ratio (< 0.5%)
        {
            "bvid": "BV_LOW_COIN",
            "published_at": "2026-12-05T20:00:00+08:00",
            "duration": 300,
            "views": 10000,
            "favorites": 300,
            "coins": 10,
        },
    ]

    errata_out: list[dict[str, Any]] = []
    accepted = filter_l0_candidates(items, wm, cfg, top_n=5, errata_rescan_out=errata_out)

    assert [x["bvid"] for x in accepted] == ["BV_NEW_TOP", "BV_GRACE"]
    # Only whitelisted pre-watermark item goes to errata rescan list
    assert [x["bvid"] for x in errata_out] == ["BV_OLD_WL"]

    # When allow_pinned_errata_rescan=False, errata_out stays empty
    wm_strict = _make_watermark(allow_pinned_errata_rescan=False)
    errata_disabled: list[dict[str, Any]] = []
    accepted_strict = filter_l0_candidates(
        items, wm_strict, cfg, top_n=1, errata_rescan_out=errata_disabled
    )
    assert [x["bvid"] for x in accepted_strict] == ["BV_NEW_TOP"]
    assert errata_disabled == []


def test_l0_filter_supports_raw_guide_items_and_duration_parsing() -> None:
    assert parse_duration_seconds("02:05") == 125
    assert parse_duration_seconds("1:02:03") == 3723
    assert parse_duration_seconds(360) == 360

    wm = _make_watermark()
    cfg = _make_config()
    raw_items = [
        RawGuideItem(
            platform="bilibili",
            source_id="BV_GOOD",
            url="https://www.bilibili.com/video/BV_GOOD",
            title="新版本四合院详解",
            author="UP",
            published_at="2026-12-04T12:00:00+08:00",
            text_body="desc",
            metrics={"duration": 420, "views": 2000, "favorites": 80, "coins": 30},
        ),
        RawGuideItem(
            platform="bilibili",
            source_id="BV_OLD",
            url="https://www.bilibili.com/video/BV_OLD",
            title="旧版本拉特兰攻略",
            author="UP",
            published_at="2026-11-01T12:00:00+08:00",
            text_body="desc",
            metrics={"duration": 420, "views": 20000, "favorites": 1000, "coins": 500},
        ),
    ]
    res = filter_l0_candidates(raw_items, wm, cfg)
    assert [r.source_id for r in res] == ["BV_GOOD"]


# ---------------------------------------------------------------------------
# 4. L1 AI Summary, L2 Subtitles, Pinned Comments & Opus Detail
# ---------------------------------------------------------------------------


def test_fetch_ai_summary_parses_summary_and_outline() -> None:
    seen_queries: list[dict[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/x/web-interface/view/conclusion/get"
        qs = dict(request.url.params)
        seen_queries.append(qs)
        assert "w_rid" in qs and "wts" in qs
        return httpx.Response(
            200,
            json={
                "code": 0,
                "data": {
                    "code": 0,
                    "model_result": {
                        "summary": "本视频详解V3_1_1四合院灵巧萨尔贡叠层机制，提醒白华法琳勿合金。",
                        "outline": [
                            {
                                "title": "站位拓扑与上限乘算",
                                "timestamp": 65,
                                "part_outline": [
                                    {"timestamp": 72, "content": "凛御银灰加强为自身及身前一格"},
                                    {"timestamp": 130, "content": "白华法琳配双金阿米娅105层优于金卡84层"},
                                ],
                            }
                        ],
                    },
                },
            },
        )

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        text = fetch_ai_summary(client, "BV1abc", 555, 10001, TEST_WBI_KEYS, wts=1700000100)

    assert text is not None
    assert "四合院灵巧萨尔贡" in text
    assert "[01:05] 站位拓扑与上限乘算" in text
    assert "[01:12] 凛御银灰加强为自身及身前一格" in text
    assert "[02:10] 白华法琳配双金阿米娅105层优于金卡84层" in text
    assert seen_queries[0]["bvid"] == "BV1abc"


def test_fetch_ai_summary_returns_none_when_unavailable() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"code": 0, "data": {"code": 1, "model_result": {}}})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        assert fetch_ai_summary(client, "BV1nosum", 1, 2, TEST_WBI_KEYS, wts=1700000101) is None


def test_fetch_subtitles_downloads_and_formats_timestamped_text() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/x/player/wbi/v2":
            qs = request.url.params
            assert "w_rid" in qs and qs["bvid"] == "BV1sub"
            return httpx.Response(
                200,
                json={
                    "code": 0,
                    "data": {
                        "subtitle": {
                            "subtitles": [
                                {
                                    "lan": "en-US",
                                    "subtitle_url": "//aisubtitle.hdslb.com/bfs/subtitle/en.json",
                                },
                                {
                                    "lan": "ai-zh",
                                    "subtitle_url": "//aisubtitle.hdslb.com/bfs/subtitle/zh.json",
                                },
                            ]
                        }
                    },
                },
            )
        if request.url.path == "/bfs/subtitle/zh.json":
            return httpx.Response(
                200,
                json={
                    "body": [
                        {"from": 3.2, "to": 6.0, "content": "开局先看Ban位再决定是否玩四合院"},
                        {"from": 64.8, "to": 70.1, "content": "魔王第一盟约调和用通讯机空集必出"},
                    ]
                },
            )
        raise AssertionError(f"Unexpected URL: {request.url}")

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        transcript = fetch_subtitles(client, "BV1sub", 999, TEST_WBI_KEYS, wts=1700000200)

    assert transcript is not None
    assert "[00:03] 开局先看Ban位再决定是否玩四合院" in transcript
    assert "[01:04] 魔王第一盟约调和用通讯机空集必出" in transcript


def test_fetch_pinned_comments_extracts_upper_top_errata() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/x/v2/reply/wbi/main"
        qs = request.url.params
        assert qs["oid"] == "123456"
        assert "w_rid" in qs
        return httpx.Response(
            200,
            json={
                "code": 0,
                "data": {
                    "upper": {
                        "top": {
                            "content": {
                                "message": "【12.02热修勘误】凛御银灰现已加强为自身及身前一格，不再需要放最前面！"
                            }
                        }
                    },
                    "top": {
                        "upper": {
                            "content": {
                                "message": "【12.02热修勘误】凛御银灰现已加强为自身及身前一格，不再需要放最前面！"
                            }
                        }
                    },
                },
            },
        )

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        pinned = fetch_pinned_comments(client, 123456, TEST_WBI_KEYS, wts=1700000300)

    assert pinned == [
        "【12.02热修勘误】凛御银灰现已加强为自身及身前一格，不再需要放最前面！"
    ]


def test_fetch_opus_detail_extracts_text_and_infographic_images() -> None:
    seen_cookies: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/x/polymer/web-dynamic/v1/opus/detail"
        assert request.url.params["id"] == "987654321"
        seen_cookies.append(request.headers.get("Cookie", ""))
        return httpx.Response(
            200,
            json={
                "code": 0,
                "data": {
                    "item": {
                        "basic": {"title": "卫戍协议V3_1_1全流派一图流"},
                        "modules": [
                            {
                                "module_type": "MODULE_TYPE_AUTHOR",
                                "module_author": {
                                    "name": "罗德岛攻略组",
                                    "mid": 8888,
                                    "pub_ts": int(
                                        datetime(2026, 12, 4, 18, 0, tzinfo=CN_TIMEZONE).timestamp()
                                    ),
                                },
                            },
                            {
                                "module_type": "MODULE_TYPE_TOP",
                                "module_top": {
                                    "display": {
                                        "album": {
                                            "pics": [
                                                {"url": "//i0.hdslb.com/bfs/opus/header_chart.png"}
                                            ]
                                        }
                                    }
                                },
                            },
                            {
                                "module_type": "MODULE_TYPE_CONTENT",
                                "module_content": {
                                    "paragraphs": [
                                        {
                                            "para_type": 1,
                                            "text": {
                                                "nodes": [
                                                    {"word": {"words": "四合院站位一图流，建议保存原图查看。"}}
                                                ]
                                            },
                                        },
                                        {
                                            "para_type": 2,
                                            "pic": {
                                                "pics": [
                                                    {"url": "https://i0.hdslb.com/bfs/opus/siheyuan_map.png"},
                                                    {"url": "https://i0.hdslb.com/bfs/opus/header_chart.png"},
                                                ]
                                            },
                                        },
                                    ]
                                },
                            },
                        ],
                    }
                },
            },
        )

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        opus = fetch_opus_detail(
            client,
            "987654321",
            headers={"Cookie": "buvid3=test"},
            bili_ticket="opus_ticket_123",
        )

    assert opus["title"] == "卫戍协议V3_1_1全流派一图流"
    assert opus["author"] == "罗德岛攻略组"
    assert "四合院站位一图流" in opus["text"]
    assert opus["image_urls"] == [
        "https://i0.hdslb.com/bfs/opus/header_chart.png",
        "https://i0.hdslb.com/bfs/opus/siheyuan_map.png",
    ]
    assert "bili_ticket=opus_ticket_123" in seen_cookies[0]


# ---------------------------------------------------------------------------
# 5. yt-dlp Audio Command Formatting & Graceful Absence Handling
# ---------------------------------------------------------------------------


def test_ytdlp_command_formatting_and_graceful_missing_binary(tmp_path: Path) -> None:
    cmd_no_browser = build_ytdlp_audio_command(
        "https://www.bilibili.com/video/BV1test", tmp_path
    )
    assert cmd_no_browser[0] == "yt-dlp"
    assert "-f" in cmd_no_browser
    assert cmd_no_browser[cmd_no_browser.index("-f") + 1] == "30216"
    assert "--cookies-from-browser" not in cmd_no_browser
    assert cmd_no_browser[-1] == "https://www.bilibili.com/video/BV1test"

    cmd_browser = build_ytdlp_audio_command(
        "https://www.bilibili.com/video/BV1test", tmp_path, browser="edge"
    )
    idx = cmd_browser.index("--cookies-from-browser")
    assert cmd_browser[idx + 1] == "edge"

    # When yt-dlp is absent, returns None gracefully without raising
    missing_res = download_audio_ytdlp(
        "https://www.bilibili.com/video/BV1test",
        tmp_path,
        which_fn=lambda _: None,
    )
    assert missing_res is None

    # When yt-dlp is present, executes runner and returns newly created m4a
    ran_cmds: list[list[str]] = []

    def fake_runner(cmd: list[str], **kwargs: Any) -> None:
        ran_cmds.append(cmd)
        (tmp_path / "BV1test.m4a").write_bytes(b"fake-m4a")

    out_path = download_audio_ytdlp(
        "https://www.bilibili.com/video/BV1test",
        tmp_path,
        browser="chrome",
        which_fn=lambda _: "C:/tools/yt-dlp.exe",
        runner=fake_runner,
    )
    assert out_path == tmp_path / "BV1test.m4a"
    assert ran_cmds[0][0] == "C:/tools/yt-dlp.exe"
    assert "--cookies-from-browser" in ran_cmds[0]


# ---------------------------------------------------------------------------
# 6. Top-level BilibiliCollector End-to-End Offline Tests
# ---------------------------------------------------------------------------


def test_collector_whitelist_search_errata_and_opus_e2e() -> None:
    wm = _make_watermark(allow_pinned_errata_rescan=True)
    cfg = _make_config()

    new_ts = int(datetime(2026, 12, 4, 20, 0, tzinfo=CN_TIMEZONE).timestamp())
    old_ts = int(datetime(2026, 11, 20, 20, 0, tzinfo=CN_TIMEZONE).timestamp())
    called_paths: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        called_paths.append(path)
        qs = request.url.params

        if path == "/x/web-interface/nav":
            return httpx.Response(
                200,
                json={
                    "code": 0,
                    "data": {
                        "wbi_img": {
                            "img_url": f"https://i0.hdslb.com/bfs/wbi/{TEST_IMG_KEY}.png",
                            "sub_url": f"https://i0.hdslb.com/bfs/wbi/{TEST_SUB_KEY}.png",
                        }
                    },
                },
            )

        if path == "/x/space/wbi/arc/search":
            return httpx.Response(
                200,
                json={
                    "code": 0,
                    "data": {
                        "list": {
                            "vlist": [
                                {
                                    "bvid": "BV_NEW_1",
                                    "aid": 111,
                                    "title": "V3_1_1四合院终极攻略",
                                    "author": "TestGuideUP",
                                    "mid": 10001,
                                    "created": new_ts,
                                    "length": "10:20",
                                    "play": 12000,
                                    "description": "完整站位与转职攻略",
                                    "pic": "//i0.hdslb.com/cover1.jpg",
                                },
                                {
                                    "bvid": "BV_OLD_SKIP",
                                    "aid": 222,
                                    "title": "旧版拉特兰攻略",
                                    "author": "TestGuideUP",
                                    "mid": 10001,
                                    "created": old_ts,
                                    "length": "15:00",
                                    "play": 90000,
                                    "description": "旧版本",
                                    "pic": "//i0.hdslb.com/old.jpg",
                                },
                            ]
                        }
                    },
                },
            )

        if path == "/x/web-interface/wbi/search/type":
            return httpx.Response(
                200,
                json={
                    "code": 0,
                    "data": {
                        "result": [
                            {
                                "bvid": "BV_SEARCH_1",
                                "aid": 333,
                                "title": "<em class=\"keyword\">卫戍协议</em> 叙拉古群叠流",
                                "author": "SearchUP",
                                "mid": 20002,
                                "pubdate": new_ts,
                                "duration": "08:45",
                                "play": 8000,
                                "favorites": 400,
                                "description": "荒芜拉普兰德核心",
                                "pic": "//i0.hdslb.com/s1.jpg",
                            },
                            {
                                "bvid": "BV_SEARCH_OLD",
                                "aid": 444,
                                "title": "旧版攻略",
                                "author": "OldUP",
                                "mid": 30003,
                                "pubdate": old_ts,
                                "duration": "12:00",
                                "play": 50000,
                                "favorites": 5000,
                            },
                        ]
                    },
                },
            )

        if path == "/x/web-interface/view":
            bvid = qs["bvid"]
            assert bvid not in ("BV_OLD_SKIP", "BV_SEARCH_OLD"), (
                "Pre-watermark video should be skipped before /view detail call!"
            )
            detail_map = {
                "BV_NEW_1": {
                    "bvid": "BV_NEW_1",
                    "aid": 111,
                    "cid": 1110,
                    "title": "V3_1_1四合院终极攻略",
                    "desc": "完整站位与转职攻略",
                    "pubdate": new_ts,
                    "duration": 620,
                    "owner": {"mid": 10001, "name": "TestGuideUP"},
                    "stat": {"view": 12000, "favorite": 600, "coin": 250, "like": 900},
                    "pic": "https://i0.hdslb.com/cover1.jpg",
                },
                "BV_SEARCH_1": {
                    "bvid": "BV_SEARCH_1",
                    "aid": 333,
                    "cid": 3330,
                    "title": "卫戍协议 叙拉古群叠流",
                    "desc": "荒芜拉普兰德核心",
                    "pubdate": new_ts,
                    "duration": 525,
                    "owner": {"mid": 20002, "name": "SearchUP"},
                    "stat": {"view": 8000, "favorite": 400, "coin": 120, "like": 500},
                    "pic": "https://i0.hdslb.com/s1.jpg",
                },
            }
            return httpx.Response(200, json={"code": 0, "data": detail_map[bvid]})

        if path == "/x/web-interface/view/conclusion/get":
            return httpx.Response(
                200,
                json={
                    "code": 0,
                    "data": {
                        "code": 0,
                        "model_result": {
                            "summary": "AI总结：四合院配转职叠层实战",
                            "outline": [],
                        },
                    },
                },
            )

        if path == "/x/player/wbi/v2":
            return httpx.Response(
                200,
                json={
                    "code": 0,
                    "data": {
                        "subtitle": {
                            "subtitles": [
                                {
                                    "lan": "zh-CN",
                                    "subtitle_url": "https://aisubtitle.hdslb.com/sub.json",
                                }
                            ]
                        }
                    },
                },
            )

        if path == "/sub.json":
            return httpx.Response(
                200,
                json={"body": [{"from": 10, "to": 15, "content": "字幕核心内容"}]},
            )

        if path == "/x/v2/reply/wbi/main":
            oid = qs["oid"]
            msg = (
                "【热修置顶】凛御银灰已改为自身+身前一格"
                if oid == "222"
                else "置顶补充：变形同构体不改变第一盟约"
            )
            return httpx.Response(
                200,
                json={"code": 0, "data": {"upper": {"top": {"content": {"message": msg}}}}},
            )

        if path == "/x/polymer/web-dynamic/v1/opus/detail":
            opus_id = qs["id"]
            ts = new_ts if opus_id == "8001" else old_ts
            return httpx.Response(
                200,
                json={
                    "code": 0,
                    "data": {
                        "item": {
                            "basic": {"title": f"Opus-{opus_id}"},
                            "modules": [
                                {
                                    "module_type": "MODULE_TYPE_AUTHOR",
                                    "module_author": {"name": "图文UP", "mid": 555, "pub_ts": ts},
                                },
                                {
                                    "module_type": "MODULE_TYPE_CONTENT",
                                    "module_content": {
                                        "paragraphs": [
                                            {
                                                "para_type": 2,
                                                "pic": {
                                                    "pics": [{"url": "https://i0.hdslb.com/bfs/opus/chart.png"}]
                                                },
                                            }
                                        ]
                                    },
                                },
                            ],
                        }
                    },
                },
            )

        raise AssertionError(f"Unhandled mock path: {path}")

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        collector = BilibiliCollector(
            config=cfg,
            watermark=wm,
            client=client,
            cookie="buvid3=mock_cookie",
            sleep_fn=lambda _: None,
        )

        # 1. Whitelist collection
        wl_items = collector.collect_from_whitelist()
        assert len(wl_items) == 1
        item = wl_items[0]
        assert item.platform == "bilibili"
        assert item.source_id == "BV_NEW_1"
        assert item.ai_summary == "AI总结：四合院配转职叠层实战"
        assert item.transcript == "[00:10] 字幕核心内容"
        assert item.pinned_comments == ["置顶补充：变形同构体不改变第一盟约"]
        assert item.extra["is_whitelist"] is True

        # 2. Search collection
        search_items = collector.collect_from_search()
        assert len(search_items) == 1
        assert search_items[0].source_id == "BV_SEARCH_1"
        assert "<em>" not in search_items[0].title

        # 3. Hotfix errata rescan on pre-watermark video
        errata_items = collector.rescan_pinned_errata(
            [
                {
                    "bvid": "BV_OLD_SKIP",
                    "aid": 222,
                    "title": "旧版但已置顶勘误的视频",
                    "author": "TestGuideUP",
                    "published_at": "2026-11-20T20:00:00+08:00",
                }
            ]
        )
        assert len(errata_items) == 1
        assert errata_items[0].extra["errata_rescan_only"] is True
        assert errata_items[0].pinned_comments == ["【热修置顶】凛御银灰已改为自身+身前一格"]

        # 4. Errata rescan disabled via watermark flag
        collector_no_errata = BilibiliCollector(
            config=cfg,
            watermark=_make_watermark(allow_pinned_errata_rescan=False),
            client=client,
            wbi_keys=TEST_WBI_KEYS,
            sleep_fn=lambda _: None,
        )
        assert collector_no_errata.rescan_pinned_errata([{"bvid": "BV_OLD_SKIP", "aid": 222}]) == []

        # 5. Opus collection with watermark enforcement
        opus_new = collector.collect_opus("8001")
        assert opus_new is not None
        assert opus_new.source_id == "opus_8001"
        assert opus_new.image_urls == ["https://i0.hdslb.com/bfs/opus/chart.png"]
        assert collector.collect_opus("8002") is None

    # WBI nav endpoint should be fetched once and cached on the collector
    assert called_paths.count("/x/web-interface/nav") == 1
