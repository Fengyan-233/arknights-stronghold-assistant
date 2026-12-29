"""Offline unit tests for NGA collector, Heybox share/inbox collector, and userscript."""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

import httpx
import pytest

from weishu_pipeline.collectors.heybox_share import (
    HeyboxCollector,
    extract_initial_state_from_html,
    import_heybox_inbox,
    is_valid_heybox_share_url,
    parse_heybox_share_url,
)
from weishu_pipeline.collectors.nga import (
    NgaCollector,
    NgaRateLimitOrTruncatedError,
    clean_nga_bbcode,
    decode_nga_response,
    parse_nga_html_fallback,
    parse_nga_json_payload,
)
from weishu_pipeline.m3_models import (
    CN_TIMEZONE,
    HeyboxSourceConfig,
    NgaSourceConfig,
    WatermarkConfig,
)
from weishu_pipeline.paths import PACKAGE_DIR


def _make_watermark() -> WatermarkConfig:
    """Real V3_1_1 watermark: effective 2026-12-02T16:00+08:00, cutoff 2026-12-02T04:00+08:00."""
    return WatermarkConfig(
        season_id="act3autochess",
        patch_version="V3_1_1",
        patch_effective_date="2026-12-02T16:00:00+08:00",
        grace_window_hours=12,
    )


def _ts(iso_str: str) -> int:
    return int(datetime.fromisoformat(iso_str).timestamp())


# ---------------------------------------------------------------------------
# 1. NGA BBCode cleaning & [img] URL extraction
# ---------------------------------------------------------------------------


def test_clean_nga_bbcode_strips_tags_and_preserves_images() -> None:
    raw = (
        "[b][color=red]四合院灵巧萨尔贡叠层指南[/color][/b]<br/>"
        "[quote]引用：2026-12-02热修后凛御银灰改为自身及身前一格[/quote]"
        "[collapse=站位与转职表]"
        "佩佩前、凛御银灰后，[size=120%]白华法琳严禁合金[/size]。<br/>"
        "[url=https://prts.wiki/w/卫戍协议]PRTS帮助v2[/url]"
        "[img]./mon_202612/05/siheyuan_pos.png[/img]"
        "[/collapse]"
        "[img]https://img.nga.178.com/attachments/mon_202612/05/equip_chart.jpg[/img]"
        "[img]./mon_202612/05/siheyuan_pos.png[/img]"
        "[img]//img.nga.178.com/attachments/mon_202612/05/extra.webp[/img]"
        "[s:ac:goodjob]"
    )

    cleaned, images = clean_nga_bbcode(raw)

    assert "[b]" not in cleaned
    assert "[/color]" not in cleaned
    assert "[quote]" not in cleaned
    assert "[collapse=" not in cleaned
    assert "[img]" not in cleaned
    assert "[s:ac:goodjob]" not in cleaned
    assert "四合院灵巧萨尔贡叠层指南" in cleaned
    assert "【站位与转职表】" in cleaned
    assert "白华法琳严禁合金" in cleaned
    assert "PRTS帮助v2 (https://prts.wiki/w/卫戍协议)" in cleaned

    assert images == [
        "https://img.nga.178.com/attachments/mon_202612/05/siheyuan_pos.png",
        "https://img.nga.178.com/attachments/mon_202612/05/equip_chart.jpg",
        "https://img.nga.178.com/attachments/mon_202612/05/extra.webp",
    ]


# ---------------------------------------------------------------------------
# 2. NGA __output=11 JSON parsing, encoding quirks, headers & watermark filter
# ---------------------------------------------------------------------------


def test_nga_decode_and_json_control_char_quirks() -> None:
    # Simulate real NGA quirk: GBK bytes + JS var wrapper + raw unescaped control chars inside JSON
    wrapped = (
        'window.script_muti_get_var_store={"data": {"__T": {"0": '
        '{"tid": 1001, "subject": "卫戍协议\x07\x1f四合院攻略"}}}}'
    )
    gbk_bytes = wrapped.encode("gb18030")

    decoded = decode_nga_response(gbk_bytes, content_type="text/html; charset=GBK")
    parsed = parse_nga_json_payload(decoded)
    assert parsed["data"]["__T"]["0"]["tid"] == 1001
    assert parsed["data"]["__T"]["0"]["subject"] == "卫戍协议四合院攻略"


def test_nga_fetch_thread_list_watermark_and_headers(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("NGA_COOKIE", "ngaPassportUid=12345; ngaPassportCid=fake_cid_for_test")
    wm = _make_watermark()
    captured_headers: dict[str, str] = {}

    # Cutoff is 2026-12-02T04:00:00+08:00
    threads_payload = {
        "data": {
            "__T": {
                "0": {
                    "tid": 40001,
                    "subject": "[V3_1_1] 12-05 四合院灵巧萨尔贡叠层攻略",
                    "author": "罗德岛战术家",
                    "authorid": 9001,
                    "postdate": _ts("2026-12-05T10:00:00+08:00"),
                    "replies": 88,
                    "recommend": 42,
                },
                "1": {
                    "tid": 40002,
                    "subject": "[抢先实测] 12-02 宽限窗内热修解读",
                    "author": "拆包先锋",
                    "authorid": 9002,
                    "postdate": _ts("2026-12-02T06:30:00+08:00"),
                    "replies": 25,
                    "recommend": 15,
                },
                "2": {
                    "tid": 39990,
                    "subject": "[旧版V3_1] 11-28 拉特兰阵容推荐",
                    "author": "旧版本作者",
                    "authorid": 9003,
                    "postdate": _ts("2026-11-28T20:00:00+08:00"),
                    "replies": 120,
                    "recommend": 60,
                },
                "3": {
                    "tid": 39991,
                    "subject": "[旧版边界] 12-02 03:59 刚好早于宽限窗",
                    "author": "边界样本",
                    "authorid": 9004,
                    "postdate": _ts("2026-12-02T03:59:59+08:00"),
                    "replies": 10,
                    "recommend": 2,
                },
            }
        }
    }

    def handler(request: httpx.Request) -> httpx.Response:
        captured_headers.update(dict(request.headers))
        assert request.url.path == "/thread.php"
        assert request.url.params["fid"] == "-34587507"
        assert request.url.params["__output"] == "11"
        return httpx.Response(
            200,
            content=json.dumps(threads_payload, ensure_ascii=False).encode("gb18030"),
            headers={"content-type": "application/json; charset=gbk"},
        )

    client = httpx.Client(transport=httpx.MockTransport(handler))
    collector = NgaCollector(
        config=NgaSourceConfig(min_delay_seconds=0, max_delay_seconds=0),
        watermark=wm,
        client=client,
        sleep_fn=lambda _: None,
    )

    threads = collector.fetch_thread_list(fid=-34587507, page=1)

    assert captured_headers["user-agent"] == collector.config.mobile_user_agent
    assert "ngaPassportUid=12345" in captured_headers["cookie"]
    # 100% old-post interception: only 40001 (post-patch) and 40002 (within grace window) pass
    assert [t["tid"] for t in threads] == [40001, 40002]
    assert threads[0]["title"] == "[V3_1_1] 12-05 四合院灵巧萨尔贡叠层攻略"
    assert threads[0]["replies"] == 88


def test_nga_fetch_thread_detail_json_and_op_followup() -> None:
    wm = _make_watermark()

    detail_payload = {
        "data": {
            "__T": {
                "tid": 40001,
                "fid": -34587507,
                "subject": "V3_1_1 四合院灵巧萨尔贡叠层全流程",
                "author": "罗德岛战术家",
                "authorid": 9001,
                "postdate": _ts("2026-12-05T10:00:00+08:00"),
                "replies": 88,
                "recommend": 42,
            },
            "__U": {
                "9001": {"username": "罗德岛战术家"},
                "9999": {"username": "路人回复"},
            },
            "__R": {
                "0": {
                    "lou": 0,
                    "authorid": 9001,
                    "postdatetimestamp": _ts("2026-12-05T10:00:00+08:00"),
                    "score": 42,
                    "content": (
                        "[b]核心阵容：[/b]佩佩 + 凛御银灰 + 白华法琳 + 阿米娅<br/>"
                        "[img]./mon_202612/05/main_board.png[/img]"
                    ),
                },
                "1": {
                    "lou": 1,
                    "authorid": 9001,
                    "postdatetimestamp": _ts("2026-12-05T10:05:00+08:00"),
                    "content": "2楼勘误补充：金薇薇安娜+双金阿米娅时白华法琳105层优于金华法琳84层。[img]./mon_202612/05/errata.png[/img]",
                },
                "2": {
                    "lou": 2,
                    "authorid": 9999,
                    "postdatetimestamp": _ts("2026-12-05T10:10:00+08:00"),
                    "content": "前排支持！",
                },
            },
        }
    }

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/read.php"
        assert request.url.params["tid"] == "40001"
        assert request.url.params["__output"] == "11"
        return httpx.Response(200, json=detail_payload)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    collector = NgaCollector(
        config=NgaSourceConfig(min_delay_seconds=0, max_delay_seconds=0),
        watermark=wm,
        client=client,
        sleep_fn=lambda _: None,
    )

    item = collector.fetch_thread_detail(40001)
    assert item is not None
    assert item.platform == "nga"
    assert item.source_id == "nga_40001"
    assert item.author == "罗德岛战术家"
    assert "佩佩 + 凛御银灰" in item.text_body
    assert len(item.pinned_comments) == 1
    assert "白华法琳105层优于金华法琳84层" in item.pinned_comments[0]
    assert item.image_urls == [
        "https://img.nga.178.com/attachments/mon_202612/05/main_board.png",
        "https://img.nga.178.com/attachments/mon_202612/05/errata.png",
    ]
    assert item.extra["fallback_used"] is False
    assert item.metrics["replies"] == 88.0


# ---------------------------------------------------------------------------
# 3. NGA automatic HTML fallback when __output=11 is rate-limited / truncated
# ---------------------------------------------------------------------------


_SAMPLE_NGA_HTML = """<!DOCTYPE html>
<html>
<head><title>叙拉古荒芜拉普兰德群叠流攻略 - NGA玩家社区</title></head>
<body>
  <h3 id="postsubject0">叙拉古荒芜拉普兰德群叠流攻略</h3>
  <a id="postauthor0" class="author">叙拉古狼王</a>
  <span id="postdate0" class="postdate">2026-12-06 18:45</span>
  <p id="postcontent0" class="postcontent">
    [b]开局策略[/b]：优先拿博学多通。<br/>
    [collapse=检索链]用寻呼模块卡4本锁叙拉古核心。[/collapse]
    [img]./mon_202612/06/siracusa_1.png[/img]
    <img data-srcorg="https://img.nga.178.com/attachments/mon_202612/06/siracusa_2.jpg" src="thumb.jpg"/>
  </p>
</body>
</html>"""


@pytest.mark.parametrize(
    "json_response",
    [
        httpx.Response(403, text="403 Forbidden rate limited"),
        httpx.Response(
            200,
            json={"data": {"__MESSAGE": {"0": "访客不能直接访问", "1": "访问太频繁"}}},
        ),
        httpx.Response(200, json={"data": {"__T": {"tid": 50001}, "__R": {}}}),
    ],
    ids=["http_403", "nga_rate_limit_message", "truncated_empty_replies"],
)
def test_nga_html_fallback_on_rate_limit_or_truncation(json_response: httpx.Response) -> None:
    wm = _make_watermark()
    call_log: list[dict[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        call_log.append(dict(request.url.params))
        if request.url.params.get("__output") == "11":
            return json_response
        return httpx.Response(200, text=_SAMPLE_NGA_HTML)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    collector = NgaCollector(
        config=NgaSourceConfig(html_fallback_enabled=True, min_delay_seconds=0, max_delay_seconds=0),
        watermark=wm,
        client=client,
        sleep_fn=lambda _: None,
    )

    item = collector.fetch_thread_detail(50001)
    assert item is not None
    assert len(call_log) == 2
    assert call_log[0].get("__output") == "11"
    assert "__output" not in call_log[1]
    assert item.platform == "nga"
    assert item.source_id == "nga_50001"
    assert item.title == "叙拉古荒芜拉普兰德群叠流攻略"
    assert item.author == "叙拉古狼王"
    assert item.published_at == "2026-12-06T18:45:00+08:00"
    assert "优先拿博学多通" in item.text_body
    assert "【检索链】" in item.text_body
    assert item.image_urls == [
        "https://img.nga.178.com/attachments/mon_202612/06/siracusa_1.png",
        "https://img.nga.178.com/attachments/mon_202612/06/siracusa_2.jpg",
    ]
    assert item.extra["fallback_used"] is True


def test_nga_html_fallback_disabled_raises_on_rate_limit() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(429, text="Too Many Requests")

    client = httpx.Client(transport=httpx.MockTransport(handler))
    collector = NgaCollector(
        config=NgaSourceConfig(html_fallback_enabled=False),
        watermark=_make_watermark(),
        client=client,
    )
    with pytest.raises(NgaRateLimitOrTruncatedError):
        collector.fetch_thread_detail(50002)


def test_nga_detail_watermark_blocks_old_post_even_on_html_fallback() -> None:
    wm = _make_watermark()
    old_html = _SAMPLE_NGA_HTML.replace("2026-12-06 18:45", "2026-11-20 12:00")
    item_raw = parse_nga_html_fallback(old_html, tid=12345)
    assert item_raw.published_at == "2026-11-20T12:00:00+08:00"

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.params.get("__output") == "11":
            return httpx.Response(403, text="rate limit")
        return httpx.Response(200, text=old_html)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    collector = NgaCollector(watermark=wm, client=client)
    assert collector.fetch_thread_detail(12345) is None


def test_nga_collect_high_level_loop() -> None:
    wm = _make_watermark()
    list_payload = {
        "data": {
            "__T": [
                {
                    "tid": 60001,
                    "subject": "卫戍协议 规程 谢拉格叠层攻略",
                    "author": "攻略君",
                    "postdate": _ts("2026-12-08T09:00:00+08:00"),
                },
                {
                    "tid": 60002,
                    "subject": "闲聊水帖无关内容",
                    "author": "水友",
                    "postdate": _ts("2026-12-08T09:30:00+08:00"),
                },
            ]
        }
    }
    detail_payload = {
        "data": {
            "__T": {
                "tid": 60001,
                "subject": "卫戍协议 规程 谢拉格叠层攻略",
                "author": "攻略君",
                "postdate": _ts("2026-12-08T09:00:00+08:00"),
            },
            "__R": [
                {
                    "lou": 0,
                    "authorid": 1,
                    "postdatetimestamp": _ts("2026-12-08T09:00:00+08:00"),
                    "content": "凛御银灰自身及身前一格上限+150%。",
                }
            ],
        }
    }

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/thread.php":
            return httpx.Response(200, json=list_payload)
        return httpx.Response(200, json=detail_payload)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    collector = NgaCollector(
        config=NgaSourceConfig(
            fid=-34587507,
            subforum_fids=[-34587507],
            search_keywords=["卫戍协议"],
            min_delay_seconds=0,
            max_delay_seconds=0,
        ),
        watermark=wm,
        client=client,
        sleep_fn=lambda _: None,
    )
    items = collector.collect(max_pages=1, max_items=10)
    assert len(items) == 1
    assert items[0].source_id == "nga_60001"


# ---------------------------------------------------------------------------
# 4. Heybox Plan A: initial_state HTML extraction & Share API JSON parsing
# ---------------------------------------------------------------------------


def test_extract_initial_state_from_html_variants() -> None:
    # Variant 1: window.__INITIAL_STATE__ with nested braces & braces inside string literals
    html_v1 = """
    <html><body><script>
      window.__INITIAL_STATE__ = {"linkDetail":{"linkid":"778899","title":"卫戍{四合院}攻略","meta":{"nested":true}}};
      console.log("trailing script");
    </script></body></html>
    """
    state_v1 = extract_initial_state_from_html(html_v1)
    assert state_v1 is not None
    assert state_v1["linkDetail"]["linkid"] == "778899"
    assert state_v1["linkDetail"]["title"] == "卫戍{四合院}攻略"

    # Variant 2: <script id="__INITIAL_STATE__" type="application/json">
    html_v2 = (
        '<html><script id="__INITIAL_STATE__" type="application/json">'
        '{"link":{"link_id":"abc","title":"小黑盒V3_1_1攻略"}}'
        "</script></html>"
    )
    state_v2 = extract_initial_state_from_html(html_v2)
    assert state_v2 is not None
    assert state_v2["link"]["link_id"] == "abc"


def test_parse_heybox_share_url_h5_html() -> None:
    wm = _make_watermark()
    state_obj = {
        "linkDetail": {
            "linkid": "hb_90123",
            "title": "【卫戍协议V3_1_1】四合院转职叠层一图流",
            "user": {"username": "黑盒方舟攻略组"},
            "create_at": _ts("2026-12-07T15:20:00+08:00"),
            "text": [
                {"type": "text", "text": "1. 变形同构体不改变第一盟约，检索锚点仍看原bondIds[0]。"},
                {"type": "img", "url": "https://cdn.xiaoheihe.cn/orig/chart_1.png"},
                {"type": "text", "text": "2. 魔王用简易通讯机空集100%必出同名卡。"},
            ],
            "imgs": [
                "https://cdn.xiaoheihe.cn/orig/chart_1.png",
                "https://cdn.xiaoheihe.cn/orig/chart_2.jpg",
            ],
            "favour_count": 320,
            "comment_num": 45,
        }
    }
    html_page = f"<html><body><script>window.__INITIAL_STATE__ = {json.dumps(state_obj, ensure_ascii=False)};</script></body></html>"

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, text=html_page, headers={"content-type": "text/html; charset=utf-8"})

    client = httpx.Client(transport=httpx.MockTransport(handler))
    url = "https://www.xiaoheihe.cn/a/hb_90123"
    item = parse_heybox_share_url(url, watermark=wm, client=client)

    assert item is not None
    assert item.platform == "heybox"
    assert item.source_id == "heybox_hb_90123"
    assert item.author == "黑盒方舟攻略组"
    assert item.published_at == "2026-12-07T15:20:00+08:00"
    assert "变形同构体不改变第一盟约" in item.text_body
    assert "魔王用简易通讯机" in item.text_body
    assert item.image_urls == [
        "https://cdn.xiaoheihe.cn/orig/chart_1.png",
        "https://cdn.xiaoheihe.cn/orig/chart_2.jpg",
    ]
    assert item.metrics["likes"] == 320.0
    assert item.metrics["comments"] == 45.0


def test_parse_heybox_share_url_json_api_and_watermark_cutoff() -> None:
    wm = _make_watermark()

    def make_api_resp(link_id: str, iso_time: str) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "status": "ok",
                "result": {
                    "link": {
                        "linkid": link_id,
                        "title": f"分享帖 {link_id}",
                        "author": {"username": "测试作者"},
                        "create_at": _ts(iso_time),
                        "description": "<p>正文第一段</p><p>正文第二段</p>",
                        "imgs": ["https://cdn.xiaoheihe.cn/orig/a.png"],
                    }
                },
            },
        )

    def handler(request: httpx.Request) -> httpx.Response:
        link_id = request.url.params.get("link_id", "")
        if link_id == "new_1":
            return make_api_resp("new_1", "2026-12-04T12:00:00+08:00")
        return make_api_resp("old_1", "2026-11-30T23:59:59+08:00")

    client = httpx.Client(transport=httpx.MockTransport(handler))
    new_item = parse_heybox_share_url(
        "https://api.xiaoheihe.cn/v3/bbs/app/api/web/share?link_id=new_1",
        watermark=wm,
        client=client,
    )
    old_item = parse_heybox_share_url(
        "https://api.xiaoheihe.cn/v3/bbs/app/api/web/share?link_id=old_1",
        watermark=wm,
        client=client,
    )

    assert new_item is not None
    assert new_item.source_id == "heybox_new_1"
    assert "正文第一段\n正文第二段" in new_item.text_body
    # Old post strictly intercepted by watermark
    assert old_item is None


def test_parse_heybox_share_url_optional_playwright_hook() -> None:
    wm = _make_watermark()
    playwright_called = False

    def handler(request: httpx.Request) -> httpx.Response:
        # Static shell without initial_state
        return httpx.Response(200, text="<html><body><div id='app'>Loading...</div></body></html>")

    def fake_playwright(url: str) -> str:
        nonlocal playwright_called
        playwright_called = True
        state = {
            "link": {
                "linkid": "pw_777",
                "title": "Playwright渲染提取成功",
                "author": "动态渲染作者",
                "create_at": _ts("2026-12-10T10:00:00+08:00"),
                "text": "完整正文内容",
                "imgs": ["https://cdn.xiaoheihe.cn/orig/pw.png"],
            }
        }
        return f"<html><script>window.initial_state = {json.dumps(state, ensure_ascii=False)};</script></html>"

    client = httpx.Client(transport=httpx.MockTransport(handler))
    collector = HeyboxCollector(
        config=HeyboxSourceConfig(playwright_enabled=True),
        watermark=wm,
        client=client,
        playwright_fetcher=fake_playwright,
    )
    item = collector.collect_share_url("https://www.xiaoheihe.cn/app/bbs/link/pw_777")
    assert playwright_called is True
    assert item is not None
    assert item.source_id == "heybox_pw_777"


def test_heybox_rejects_non_share_urls_and_has_no_hkey_scraping() -> None:
    assert is_valid_heybox_share_url("https://www.xiaoheihe.cn/a/abc123") is True
    assert is_valid_heybox_share_url("https://api.xiaoheihe.cn/v3/bbs/app/api/web/share?link_id=123") is True
    assert is_valid_heybox_share_url("https://api.xiaoheihe.cn/bbs/app/feeds/news?offset=0") is False

    with pytest.raises(ValueError, match="Unsupported Heybox URL"):
        parse_heybox_share_url("https://api.xiaoheihe.cn/bbs/app/feeds/news?offset=0")

    # Compliance check: ensure heybox_share.py never constructs native hkey query params
    source_code = (PACKAGE_DIR / "collectors" / "heybox_share.py").read_text(encoding="utf-8")
    assert "hkey=" not in source_code.lower()
    assert '"hkey"' not in source_code.lower()


# ---------------------------------------------------------------------------
# 5. Heybox Plan B: Local Inbox Importer + Deduplication + 100% Watermark Interception
# ---------------------------------------------------------------------------


def test_import_heybox_inbox_watermark_and_deduplication(tmp_path: Path) -> None:
    wm = _make_watermark()

    # Valid post-patch Heybox export (userscript schema)
    (tmp_path / "01_new_siheyuan.json").write_text(
        json.dumps(
            {
                "schema_version": "1.0",
                "platform": "heybox",
                "source_id": "heybox_1001",
                "url": "https://www.xiaoheihe.cn/a/1001",
                "title": "四合院V3_1_1最终版",
                "author": "作者A",
                "published_at": "2026-12-05T14:30:00+08:00",
                "text_body": "佩佩+凛御银灰+白华法琳+阿米娅",
                "image_urls": ["https://cdn.xiaoheihe.cn/orig/1.png"],
                "pinned_comments": [],
                "metrics": {"likes": 99},
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    # Duplicate source_id (must be deduplicated)
    (tmp_path / "02_duplicate_siheyuan.json").write_text(
        json.dumps(
            {
                "platform": "heybox",
                "source_id": "heybox_1001",
                "url": "https://www.xiaoheihe.cn/a/1001",
                "title": "重复导出副本",
                "author": "作者A",
                "published_at": "2026-12-05T14:30:00+08:00",
                "text_body": "duplicate",
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    # Grace-window export from NGA via the same companion userscript
    (tmp_path / "03_grace_nga.json").write_text(
        json.dumps(
            {
                "platform": "nga",
                "source_id": "nga_8888",
                "url": "https://bbs.nga.cn/read.php?tid=8888",
                "title": "宽限窗内NGA热修攻略",
                "author": "作者B",
                "published_at": "2026-12-02T05:00:00+08:00",
                "text_body": "2026-12-02 凌晨抢先测试",
                "image_urls": [],
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    # Batch list containing multiple OLD posts (all must be 100% intercepted) + 1 valid post
    (tmp_path / "04_mixed_batch.json").write_text(
        json.dumps(
            [
                {
                    "platform": "heybox",
                    "source_id": "heybox_old_1",
                    "url": "https://www.xiaoheihe.cn/a/old1",
                    "title": "旧赛季拉特兰无敌流",
                    "author": "旧作者1",
                    "published_at": "2026-11-15T10:00:00+08:00",
                    "text_body": "旧版本内容",
                },
                {
                    "platform": "heybox",
                    "source_id": "heybox_old_2",
                    "url": "https://www.xiaoheihe.cn/a/old2",
                    "title": "刚好早1秒被水位线拦截",
                    "author": "旧作者2",
                    "published_at": "2026-12-02T03:59:59+08:00",
                    "text_body": "差1秒过期",
                },
                {
                    "platform": "heybox",
                    "source_id": "heybox_old_missing_date",
                    "url": "https://www.xiaoheihe.cn/a/old3",
                    "title": "缺失时间戳不可信样本",
                    "author": "旧作者3",
                    "published_at": "",
                    "text_body": "无时间",
                },
                {
                    "platform": "heybox",
                    "source_id": "heybox_1002",
                    "url": "https://www.xiaoheihe.cn/a/1002",
                    "title": "迅捷雪猎冻河构筑思路",
                    "author": "作者C",
                    "published_at": "2026-12-09 21:00",
                    "text_body": "冻河需局外手动切2技能",
                    "image_urls": ["https://cdn.xiaoheihe.cn/orig/2.png"],
                },
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    # Malformed JSON file (must be skipped gracefully)
    (tmp_path / "05_corrupted.json").write_text("{not valid json", encoding="utf-8")

    items = import_heybox_inbox(tmp_path, watermark=wm)

    assert [i.source_id for i in items] == ["heybox_1001", "nga_8888", "heybox_1002"]
    assert items[0].title == "四合院V3_1_1最终版"
    assert items[1].platform == "nga"
    assert items[2].published_at == "2026-12-09T21:00:00+08:00"
    # Verify 0 old posts leaked
    assert all("old" not in i.source_id for i in items)


def test_import_heybox_inbox_nonexistent_dir_returns_empty(tmp_path: Path) -> None:
    missing = tmp_path / "does_not_exist"
    assert import_heybox_inbox(missing, watermark=_make_watermark()) == []


# ---------------------------------------------------------------------------
# 6. Companion Userscript Structural Verification
# ---------------------------------------------------------------------------


def test_userscript_matches_heybox_nga_and_inbox_schema() -> None:
    script_path = PACKAGE_DIR / "collectors" / "userscript" / "weishu_heybox_exporter.user.js"
    assert script_path.exists()
    content = script_path.read_text(encoding="utf-8")

    assert "==UserScript==" in content
    assert "@match        https://www.xiaoheihe.cn/app/bbs/link/*" in content
    assert "@match        https://www.xiaoheihe.cn/a/*" in content
    assert "@match        https://bbs.nga.cn/read.php*" in content
    assert "@match        https://nga.178.com/read.php*" in content
    assert "@grant        none" in content
    assert "导出至卫戍CLI收件箱" in content
    for key in ("source_id", "published_at", "text_body", "image_urls"):
        assert key in content
