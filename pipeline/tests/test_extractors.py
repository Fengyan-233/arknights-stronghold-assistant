"""Offline unit tests for M3 multimodal & LLM funnel extractors."""

from __future__ import annotations

import json
import sys
import types
from pathlib import Path
from typing import Any

import httpx
import pytest

from weishu_pipeline.extractors.asr_funasr import (
    WEIGHT_CORE_ENTITY,
    WEIGHT_EQUIP_STRATEGY,
    export_funasr_hotwords,
    transcribe_audio_funasr,
)
from weishu_pipeline.extractors.llm_deepseek import (
    build_controlled_vocab_prompt,
    build_l1_messages,
    build_l2_messages,
    estimate_cost_cny,
    extract_json_from_text,
    extract_l2_archetype,
    screen_l1_item,
    truncate_transcript,
)
from weishu_pipeline.extractors.vlm_image import (
    extract_infographic_vlm,
    format_vlm_notes,
    is_infographic_candidate,
)
from weishu_pipeline.m3_models import (
    L1ScreenResult,
    L2ExtractionResult,
    RawGuideItem,
    load_watermark_config,
)
from weishu_pipeline.paths import DIST_DIR, OVERRIDES_DIR

REAL_BUNDLE_PATH = DIST_DIR / "bundle.json"
REAL_SLANG_PATH = OVERRIDES_DIR / "slang_dict.json"


def _sample_guide_item(**overrides: Any) -> RawGuideItem:
    base: dict[str, Any] = {
        "platform": "bilibili",
        "source_id": "BV1weishuTest01",
        "url": "https://www.bilibili.com/video/BV1weishuTest01",
        "title": "【卫戍协议规程V3_1_1】四合院灵巧萨尔贡叠层流全解析",
        "author": "罗德岛战术室",
        "published_at": "2026-12-05T18:30:00+08:00",
        "text_body": "本视频讲解2026-12-02热修后凛御银灰加强为自身及身前一格后的四合院最新站位与白华法琳防降次要点。",
        "ai_summary": "核心为佩佩+凛御银灰+白华法琳+阿米娅四合院叠层，搭配变形同构体转职。",
        "transcript": "00:45 佩佩站凛御银灰身前一格，01:20 华法琳千万不要合金，白华法琳配双金阿米娅105层。",
        "pinned_comments": ["勘误：V3_1_1热修后凛御银灰对自身也生效，不需要额外挪位。"],
        "image_urls": ["https://i0.hdslb.com/bfs/new_dyn/siheyuan_layout.jpg"],
    }
    base.update(overrides)
    return RawGuideItem(**base)


def _make_mock_client(handler) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(handler))


# ---------------------------------------------------------------------------
# 1. FunASR Hotwords & Lazy Transcription Tests
# ---------------------------------------------------------------------------


def test_export_funasr_hotwords_from_real_bundle(tmp_path: Path) -> None:
    out_file = tmp_path / "funasr" / "hotword.txt"
    terms = export_funasr_hotwords(REAL_BUNDLE_PATH, REAL_SLANG_PATH, out_file)

    assert out_file.exists()
    # Core required entities from real bundle.json
    for expected in ("凛御银灰", "佩佩", "华法琳", "变形同构体", "谢拉格"):
        assert expected in terms, f"Missing expected hotword: {expected}"

    # High-value slang & strategy names included; DIY placeholder slots excluded
    assert "四合院" in terms
    assert "众志合一" in terms
    assert not any("自选干员槽" in t for t in terms)
    assert len(terms) == len(set(terms))

    lines = out_file.read_text(encoding="utf-8").splitlines()
    assert len(lines) == len(terms)

    parsed_weights: dict[str, int] = {}
    for line in lines:
        parts = line.split(" ")
        assert len(parts) == 2, f"Invalid FunASR hotword line format: {line!r}"
        term, weight_str = parts
        parsed_weights[term] = int(weight_str)

    assert parsed_weights["凛御银灰"] == WEIGHT_CORE_ENTITY
    assert parsed_weights["佩佩"] == WEIGHT_CORE_ENTITY
    assert parsed_weights["华法琳"] == WEIGHT_CORE_ENTITY
    assert parsed_weights["谢拉格"] == WEIGHT_CORE_ENTITY
    assert parsed_weights["变形同构体"] == WEIGHT_EQUIP_STRATEGY
    assert parsed_weights["众志合一"] == WEIGHT_EQUIP_STRATEGY


def test_export_funasr_hotwords_without_slang_file(tmp_path: Path) -> None:
    out_file = tmp_path / "hotword_no_slang.txt"
    terms = export_funasr_hotwords(REAL_BUNDLE_PATH, None, out_file)
    assert "凛御银灰" in terms
    assert "变形同构体" in terms
    assert "四合院" not in terms


def test_transcribe_audio_funasr_missing_dependency_raises_clear_error(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    dummy_audio = tmp_path / "sample.m4a"
    dummy_audio.write_bytes(b"fake-audio")
    monkeypatch.setitem(sys.modules, "funasr", None)

    with pytest.raises(RuntimeError, match=r"pip install funasr modelscope"):
        transcribe_audio_funasr(dummy_audio)


def test_transcribe_audio_funasr_with_mocked_module(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    audio_file = tmp_path / "clip.m4a"
    audio_file.write_bytes(b"fake-m4a-bytes")
    hw_file = tmp_path / "hotword.txt"
    hw_file.write_text("凛御银灰 20\n佩佩 20\n", encoding="utf-8")

    captured: dict[str, Any] = {}

    class FakeAutoModel:
        def __init__(self, model: str, disable_update: bool = True) -> None:
            captured["model"] = model
            captured["disable_update"] = disable_update

        def generate(self, **kwargs: Any) -> list[dict[str, str]]:
            captured["generate_kwargs"] = kwargs
            return [{"text": "凛御银灰站佩佩身后，白华法琳别合金。"}]

    fake_mod = types.ModuleType("funasr")
    fake_mod.AutoModel = FakeAutoModel  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "funasr", fake_mod)

    transcript = transcribe_audio_funasr(audio_file, hotword_path=hw_file)
    assert "凛御银灰" in transcript
    assert captured["generate_kwargs"]["input"] == str(audio_file)
    assert captured["generate_kwargs"]["hotword"] == str(hw_file)


# ---------------------------------------------------------------------------
# 2. VLM Infographic Heuristic & Extraction Tests
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("url", "caption", "width", "height", "expected"),
    [
        # Tall long-scroll infographic ("一图流长图") without caption
        ("https://i0.hdslb.com/bfs/new_dyn/abc123.png", "", 800, 2600, True),
        # Keyword match in caption
        ("https://img.nga.178.com/attachments/1234.jpg", "V3_1_1 四合院站位一图流", 1080, 900, True),
        # Keyword match in URL
        ("https://cdn.example.com/guides/stronghold_positioning_chart.png", "", None, None, True),
        # Reject regular 16:9 video frame with no infographic caption
        ("https://i0.hdslb.com/bfs/archive/cover.jpg", "日常实战录屏", 1920, 1080, False),
        # Reject avatar/emoji/badge URLs even with keywords
        ("https://i0.hdslb.com/bfs/face/avatar_guide.jpg", "一图流", 500, 500, False),
        # Reject tiny thumbnails
        ("https://img.nga.178.com/attachments/thumb.jpg", "站位图", 120, 120, False),
        # Reject animated GIFs
        ("https://img.nga.178.com/attachments/meme.gif", "阵容", 600, 600, False),
    ],
)
def test_is_infographic_candidate(
    url: str,
    caption: str,
    width: int | None,
    height: int | None,
    expected: bool,
) -> None:
    assert is_infographic_candidate(url, caption=caption, width=width, height=height) is expected


def test_extract_infographic_vlm_empty_and_missing_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    watermark = load_watermark_config()

    # Empty image list makes zero API calls and requires no API key
    for env_var in ("VLM_API_KEY", "DEEPSEEK_API_KEY", "OPENAI_API_KEY"):
        monkeypatch.delenv(env_var, raising=False)
    empty_res = extract_infographic_vlm([], watermark)
    assert empty_res["detected_operators"] == []
    assert empty_res["tokens_used"] == 0

    # Non-empty image list without any API key raises clear RuntimeError
    with pytest.raises(RuntimeError, match=r"VLM_API_KEY"):
        extract_infographic_vlm(["https://example.com/chart.png"], watermark)


def test_extract_infographic_vlm_mocked_request_and_notes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    watermark = load_watermark_config()
    monkeypatch.setenv("VLM_API_KEY", "test-vlm-key-offline")
    captured_payload: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path.endswith("/chat/completions")
        assert request.headers["Authorization"] == "Bearer test-vlm-key-offline"
        captured_payload.update(json.loads(request.content.decode("utf-8")))
        vlm_json = {
            "detected_operators": ["佩佩", "凛御银灰", "华法琳", "阿米娅"],
            "detected_bonds": ["萨尔贡", "灵巧", "谢拉格"],
            "positioning_hints": ["佩佩在凛御银灰身前一格", "白华法琳朝向佩佩"],
            "detected_equips": ["变形同构体", "灵巧涡轮手套"],
            "outdated_signals": [],
            "summary": "V3_1_1 四合院标准叠层站位图",
        }
        return httpx.Response(
            200,
            json={
                "choices": [
                    {"message": {"content": f"```json\n{json.dumps(vlm_json, ensure_ascii=False)}\n```"}}
                ],
                "usage": {"prompt_tokens": 600, "completion_tokens": 180, "total_tokens": 780},
            },
        )

    with _make_mock_client(handler) as mock_client:
        result = extract_infographic_vlm(
            ["https://cdn.example.com/siheyuan_chart.png"],
            watermark,
            client=mock_client,
        )

    sys_msg = captured_payload["messages"][0]["content"]
    assert watermark.patch_version in sys_msg
    assert watermark.patch_effective_date in sys_msg
    assert "凛御银灰" in sys_msg

    user_blocks = captured_payload["messages"][1]["content"]
    assert any(b.get("type") == "image_url" for b in user_blocks)

    assert "佩佩" in result["detected_operators"]
    assert "变形同构体" in result["detected_equips"]
    assert result["outdated_signals"] == []
    assert result["tokens_used"] == 780

    notes = format_vlm_notes(result)
    assert "识别干员: 佩佩" in notes
    assert "站位关系:" in notes


# ---------------------------------------------------------------------------
# 3. DeepSeek / OpenAI-Compatible L1 + L2 Funnel Tests
# ---------------------------------------------------------------------------


def test_build_controlled_vocab_prompt_real_bundle() -> None:
    bundle = json.loads(REAL_BUNDLE_PATH.read_text(encoding="utf-8"))
    vocab = build_controlled_vocab_prompt(bundle)

    assert "【盟约】" in vocab
    assert "【干员】" in vocab
    assert "【装备】" in vocab
    assert "【策略】" in vocab
    for entity in ("谢拉格", "灵巧", "凛御银灰", "佩佩", "华法琳", "变形同构体", "众志合一"):
        assert entity in vocab
    assert "自选干员槽" not in vocab


def test_l1_prompt_excludes_full_transcript_and_screens_via_mock() -> None:
    watermark = load_watermark_config()
    secret_transcript = "FULL_TRANSCRIPT_SHOULD_NOT_ENTER_L1_SCREENING_PROMPT"
    item = _sample_guide_item(transcript=secret_transcript)

    messages = build_l1_messages(item, watermark)
    assert len(messages) == 2
    assert watermark.patch_version in messages[0]["content"]
    assert watermark.patch_effective_date in messages[0]["content"]
    assert watermark.major_changelog_summary[0] in messages[0]["content"]
    assert secret_transcript not in messages[1]["content"]
    assert item.title in messages[1]["content"]

    captured: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured.update(json.loads(request.content.decode("utf-8")))
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": json.dumps(
                                {
                                    "is_relevant": True,
                                    "is_outdated_repost": False,
                                    "novelty_score": 0.92,
                                    "archetype_hint": "四合院灵巧萨尔贡叠层",
                                    "reason": "明确适配V3_1_1凛御银灰热修且含防降次细节",
                                },
                                ensure_ascii=False,
                            )
                        }
                    }
                ],
                "usage": {"prompt_tokens": 420, "completion_tokens": 80, "total_tokens": 500},
            },
        )

    with _make_mock_client(handler) as mock_client:
        res = screen_l1_item(
            item,
            watermark,
            api_key="test-deepseek-key",
            client=mock_client,
        )

    assert isinstance(res, L1ScreenResult)
    assert captured["response_format"] == {"type": "json_object"}
    assert captured["model"] == "deepseek-flash"
    assert res.is_relevant is True
    assert res.is_outdated_repost is False
    assert res.novelty_score == pytest.approx(0.92)
    assert res.tokens_used == 500


def test_l2_prompt_watermark_changelog_injection_and_mock_extraction() -> None:
    bundle = json.loads(REAL_BUNDLE_PATH.read_text(encoding="utf-8"))
    watermark = load_watermark_config()
    vocab = build_controlled_vocab_prompt(bundle)
    item = _sample_guide_item()
    vlm_notes = "识别干员: 佩佩, 凛御银灰, 华法琳, 阿米娅\n站位关系: 佩佩在凛御银灰身前一格"

    messages = build_l2_messages(item, watermark, vocab, vlm_notes=vlm_notes)
    sys_prompt = messages[0]["content"]
    user_prompt = messages[1]["content"]

    assert watermark.patch_version in sys_prompt
    assert watermark.patch_effective_date in sys_prompt
    for change in watermark.major_changelog_summary:
        assert change in sys_prompt
    assert "outdated_content_detected" in sys_prompt
    assert "evidence_quotes" in sys_prompt
    assert "受控合法实体名白名单" in sys_prompt
    assert "UP主置顶评论" in user_prompt
    assert "一图流 / 站位表 VLM 描述" in user_prompt

    mock_l2_payload = {
        "outdated_content_detected": False,
        "outdated_reason": None,
        "evidence_quotes": [
            {
                "claim": "白华法琳不建议合金，配双金阿米娅105层",
                "quote": "华法琳千万不要合金，白华法琳配双金阿米娅105层",
                "timestamp": "01:20",
            }
        ],
        "archetype_draft": {
            "archetypeId": "siheyuan_sargon_skillful",
            "title": "四合院灵巧萨尔贡转职叠层流",
            "origin": "community_extracted",
            "verificationStatus": "verified",
            "meta": {
                "seasonId": "act3autochess",
                "patchVersion": "V3_1_1",
                "patchEffectiveDate": watermark.patch_effective_date,
                "applicableModes": ["mode_multi_funny"],
                "status": "active",
                "confidence": 0.9,
                "freshnessWeight": 1.0,
            },
            "banConstraints": {
                "mustAliveBonds": ["萨尔贡", "灵巧", "谢拉格"],
                "mustAliveUnits": ["佩佩", "凛御银灰", "华法琳"],
                "favorableBans": ["炎", "乌萨斯"],
                "pivotTargets": [],
            },
            "stackingEngine": {
                "primaryBonds": ["萨尔贡", "灵巧"],
                "secondaryBonds": ["谢拉格"],
                "coreUnits": [
                    {"charId": "佩佩", "preferRank": "elite", "role": "stacker"},
                    {"charId": "凛御银灰", "preferRank": "elite", "role": "cap_mult"},
                    {"charId": "华法琳", "preferRank": "normal", "role": "grant_stacker"},
                    {"charId": "阿米娅", "preferRank": "elite", "role": "extra_pierce"},
                ],
                "positionTopology": [
                    {"fromCharId": "佩佩", "toCharId": "凛御银灰", "relation": "front_of"}
                ],
            },
        },
    }

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": f"```json\n{json.dumps(mock_l2_payload, ensure_ascii=False)}\n```"
                        }
                    }
                ],
                "usage": {"prompt_tokens": 2200, "completion_tokens": 650, "total_tokens": 2850},
            },
        )

    with _make_mock_client(handler) as mock_client:
        result = extract_l2_archetype(
            item,
            watermark,
            vocab,
            vlm_notes=vlm_notes,
            api_key="test-deepseek-key",
            client=mock_client,
        )

    assert isinstance(result, L2ExtractionResult)
    assert result.outdated_content_detected is False
    assert result.archetype_draft["archetypeId"] == "siheyuan_sargon_skillful"
    # Auto-filled source provenance because mock omitted `sources`
    assert len(result.archetype_draft["sources"]) == 1
    assert result.archetype_draft["sources"][0]["url"] == item.url
    assert len(result.evidence_quotes) == 1
    assert result.tokens_used == 2850


def test_l2_outdated_repost_detection() -> None:
    watermark = load_watermark_config()
    repost_item = _sample_guide_item(
        source_id="BV1repostOld01",
        title="卫戍协议超强拉特兰狙击流（12月搬运版）",
        published_at="2026-12-06T12:00:00+08:00",  # After watermark date, but old patch body!
        text_body="开局直接凑6拉特兰，凛御银灰只加身前一格不给自己加。",
        transcript="这套拉特兰弹药流非常无脑，凛御银灰注意只管身前一格。",
    )

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": json.dumps(
                                {
                                    "outdated_content_detected": True,
                                    "outdated_reason": "正文推荐已轮换出池的拉特兰盟约，且沿用2026-12-02热修前凛御银灰仅身前一格的旧机制。",
                                    "evidence_quotes": [
                                        {"claim": "提及已出池盟约", "quote": "开局直接凑6拉特兰"}
                                    ],
                                    "archetype_draft": {},
                                },
                                ensure_ascii=False,
                            )
                        }
                    }
                ],
                "usage": {"prompt_tokens": 1500, "completion_tokens": 140, "total_tokens": 1640},
            },
        )

    with _make_mock_client(handler) as mock_client:
        result = extract_l2_archetype(
            repost_item,
            watermark,
            "【盟约】核心盟约: 炎、谢拉格",
            api_key="test-deepseek-key",
            client=mock_client,
        )

    assert result.outdated_content_detected is True
    assert result.outdated_reason is not None and "拉特兰" in result.outdated_reason
    assert result.archetype_draft == {}


def test_l2_structured_retry_on_malformed_json() -> None:
    watermark = load_watermark_config()
    item = _sample_guide_item()
    call_count = 0
    captured_second_messages: list[dict[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        body = json.loads(request.content.decode("utf-8"))
        if call_count == 1:
            return httpx.Response(
                200,
                json={
                    "choices": [{"message": {"content": "{broken_json_not_closed"}}],
                    "usage": {"prompt_tokens": 1000, "completion_tokens": 50, "total_tokens": 1050},
                },
            )
        captured_second_messages.extend(body["messages"])
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": json.dumps(
                                {
                                    "outdated_content_detected": False,
                                    "outdated_reason": None,
                                    "evidence_quotes": [],
                                    "archetype_draft": {"archetypeId": "retry_recovered", "title": "重试恢复流"},
                                },
                                ensure_ascii=False,
                            )
                        }
                    }
                ],
                "usage": {"prompt_tokens": 1100, "completion_tokens": 120, "total_tokens": 1220},
            },
        )

    with _make_mock_client(handler) as mock_client:
        res = extract_l2_archetype(
            item,
            watermark,
            "【盟约】核心盟约: 谢拉格",
            api_key="test-deepseek-key",
            client=mock_client,
        )

    assert call_count == 2
    assert len(captured_second_messages) == 4  # system + user + broken assistant + repair user
    assert "不是合法 JSON" in captured_second_messages[-1]["content"]
    assert res.archetype_draft["archetypeId"] == "retry_recovered"
    assert res.tokens_used == 1050 + 1220


def test_l2_fails_cleanly_after_exhausting_retry_and_missing_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    watermark = load_watermark_config()
    item = _sample_guide_item()

    for env_var in ("DEEPSEEK_API_KEY", "OPENAI_API_KEY"):
        monkeypatch.delenv(env_var, raising=False)
    with pytest.raises(RuntimeError, match=r"DEEPSEEK_API_KEY"):
        screen_l1_item(item, watermark)

    def always_bad(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": "still not json at all"}}],
                "usage": {"prompt_tokens": 500, "completion_tokens": 20, "total_tokens": 520},
            },
        )

    with _make_mock_client(always_bad) as mock_client:
        with pytest.raises(ValueError, match=r"structured retry"):
            extract_l2_archetype(
                item,
                watermark,
                "【盟约】核心盟约: 谢拉格",
                api_key="test-deepseek-key",
                client=mock_client,
            )


def test_extract_json_from_text_variants() -> None:
    assert extract_json_from_text('{"ok": true}') == {"ok": True}
    assert extract_json_from_text('前缀说明\n```json\n{"a": 1, "b": "x"}\n```\n后缀') == {
        "a": 1,
        "b": "x",
    }
    assert extract_json_from_text('Here is JSON: {"nested": {"k": "v"}} done.') == {
        "nested": {"k": "v"}
    }


def test_estimate_cost_cny_and_season_budget() -> None:
    # 1M prompt + 1M completion on deepseek-chat => 2.0 + 3.0 = 5.0 CNY
    assert estimate_cost_cny(1_000_000, 1_000_000, model="deepseek-chat") == pytest.approx(5.0)

    # Full season funnel budget check:
    # L1: 200 items (~0.5M input, 0.05M output) + L2: 80 items (~2.0M input, 0.30M output)
    l1_cost = estimate_cost_cny(500_000, 50_000, model="deepseek-chat")
    l2_cost = estimate_cost_cny(2_000_000, 300_000, model="deepseek-chat")
    total_season_cny = l1_cost + l2_cost
    assert total_season_cny < 15.0

    # Custom pricing override
    assert estimate_cost_cny(
        500_000,
        200_000,
        input_price_per_1m_cny=1.0,
        output_price_per_1m_cny=2.0,
    ) == pytest.approx(0.9)

    with pytest.raises(ValueError):
        estimate_cost_cny(-1, 100)


# ---------------------------------------------------------------------------
# 4. Transcript Truncation, Thinking-Control Payload & Concurrent CLI Tests
# ---------------------------------------------------------------------------


def test_truncate_transcript_short_unchanged() -> None:
    short_text = "[00:00] 炎谢开局讲解\n[00:15] 叠层与站位要点"
    assert truncate_transcript(short_text, max_chars=9000) == short_text
    assert truncate_transcript("", max_chars=9000) == ""


def test_truncate_transcript_keeps_head_tactical_middle_tail_and_marker() -> None:
    head_lines = [f"[00:{i:02d}] 开局核心思路引入第{i}句，这把打炎谢高上限运营。" for i in range(120)]
    filler_lines = [f"[05:{i:02d}] 嗯这里刷一下商店看看发牌员给什么普通随从牌哈哈。" for i in range(260)]
    tactical_lines = [
        "[12:01] 关键避坑：主C佩佩必须站凛御银灰身前，转职装备变形同构体给华法琳。",
        "[14:22] 盟约与叠层策略：先凑萨尔贡与灵巧，四本升本后用检索工具找阿米娅。",
        "[16:45] 站位避坑提示：千万不要合金华法琳，装备留给主C。",
    ]
    tail_lines = [f"[35:{i:02d}] 终局Boss收尾总结第{i}句，打Boss注意站位防漏怪。" for i in range(90)]

    full_lines = head_lines + filler_lines[:130] + tactical_lines + filler_lines[130:] + tail_lines
    full_text = "\n".join(full_lines)
    assert len(full_text) > 12000

    truncated = truncate_transcript(full_text, max_chars=9000)
    assert len(truncated) <= 9000
    assert f"...（已按战术关键词截取，原文共 {len(full_text)} 字）..." in truncated

    # Head thesis preserved
    assert head_lines[0] in truncated
    # High-density tactical middle lines preserved in chronological order
    for tac in tactical_lines:
        assert tac in truncated
    assert truncated.index(tactical_lines[0]) < truncated.index(tactical_lines[1]) < truncated.index(tactical_lines[2])
    # Endgame tail preserved
    assert tail_lines[-1] in truncated


def test_truncate_transcript_single_line_and_build_l2_integration() -> None:
    watermark = load_watermark_config()
    filler = "平时刷牌随便看看。" * 600
    tactical = "核心盟约叠层站位转职装备检索主C升本策略避坑一定要记住！"
    single_line = "开局导语讲解。" + filler + tactical + filler + "终局Boss总结收尾。"
    assert len(single_line) > 9000

    capped = truncate_transcript(single_line, max_chars=3000)
    assert len(capped) <= 3000
    assert tactical in capped
    assert "开局导语讲解。" in capped
    assert "终局Boss总结收尾。" in capped
    assert f"原文共 {len(single_line)} 字" in capped

    item = _sample_guide_item(transcript=single_line)
    messages = build_l2_messages(item, watermark, "【盟约】炎、谢拉格")
    user_content = messages[1]["content"]
    assert f"...（已按战术关键词截取，原文共 {len(single_line)} 字）..." in user_content
    assert len(user_content) < len(single_line)


def test_thinking_control_payload_in_l1_l2_and_vlm(monkeypatch: pytest.MonkeyPatch) -> None:
    watermark = load_watermark_config()
    item = _sample_guide_item()
    monkeypatch.setenv("VLM_API_KEY", "test-vlm-key")

    l1_payload: dict[str, Any] = {}
    l2_payload: dict[str, Any] = {}
    vlm_payload: dict[str, Any] = {}
    non_ds_payload: dict[str, Any] = {}

    def l1_handler(request: httpx.Request) -> httpx.Response:
        l1_payload.update(json.loads(request.content.decode("utf-8")))
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": '{"is_relevant":true,"is_outdated_repost":false,"novelty_score":0.8,"archetype_hint":"炎谢","reason":"ok"}'}}],
                "usage": {"prompt_tokens": 100, "completion_tokens": 40, "total_tokens": 140},
            },
        )

    def l2_handler(request: httpx.Request) -> httpx.Response:
        l2_payload.update(json.loads(request.content.decode("utf-8")))
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": '{"outdated_content_detected":false,"outdated_reason":null,"evidence_quotes":[],"archetype_draft":{"archetypeId":"test_id","title":"测试"}}'}}],
                "usage": {"prompt_tokens": 500, "completion_tokens": 100, "total_tokens": 600},
            },
        )

    def vlm_handler(request: httpx.Request) -> httpx.Response:
        vlm_payload.update(json.loads(request.content.decode("utf-8")))
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": '{"detected_operators":["佩佩"],"detected_bonds":[],"positioning_hints":[],"detected_equips":[],"outdated_signals":[],"summary":"ok"}'}}],
                "usage": {"prompt_tokens": 300, "completion_tokens": 50, "total_tokens": 350},
            },
        )

    def non_ds_handler(request: httpx.Request) -> httpx.Response:
        non_ds_payload.update(json.loads(request.content.decode("utf-8")))
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": '{"is_relevant":true,"is_outdated_repost":false,"novelty_score":0.5,"archetype_hint":"","reason":"ok"}'}}],
                "usage": {"prompt_tokens": 100, "completion_tokens": 20, "total_tokens": 120},
            },
        )

    with _make_mock_client(l1_handler) as c1:
        screen_l1_item(item, watermark, api_key="k", model="deepseek-flash", client=c1)
    with _make_mock_client(l2_handler) as c2:
        extract_l2_archetype(item, watermark, "【盟约】炎", api_key="k", model="deepseek-flash", client=c2)
    with _make_mock_client(vlm_handler) as c3:
        extract_infographic_vlm(["https://example.com/a.jpg"], watermark, model="deepseek-flash", client=c3)
    with _make_mock_client(non_ds_handler) as c4:
        screen_l1_item(item, watermark, api_key="k", model="gpt-4o-mini", client=c4)

    assert l1_payload.get("thinking") == {"type": "disabled"}
    assert "reasoning_effort" not in l1_payload
    assert l2_payload.get("thinking") == {"type": "disabled"}
    assert "reasoning_effort" not in l2_payload
    assert vlm_payload.get("thinking") == {"type": "disabled"}
    assert "reasoning_effort" not in vlm_payload
    assert "thinking" not in non_ds_payload


def test_cli_extract_concurrent_workers_preserves_order_and_isolates_errors(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    import time
    from weishu_pipeline import cli as cli_mod

    raw_items = [
        _sample_guide_item(source_id="BV_ORDER_0", title="第0个视频").to_dict(),
        _sample_guide_item(source_id="BV_SKIP_1", title="第1个无关水视频").to_dict(),
        _sample_guide_item(source_id="BV_ERR_2", title="第2个瞬态报错视频").to_dict(),
        _sample_guide_item(source_id="BV_ORDER_3", title="第3个视频").to_dict(),
    ]
    in_path = tmp_path / "raw_items.json"
    out_path = tmp_path / "drafts.json"
    in_path.write_text(json.dumps(raw_items, ensure_ascii=False), encoding="utf-8")

    def fake_screen_l1(item: RawGuideItem, *_args: Any, **_kwargs: Any) -> L1ScreenResult:
        if item.source_id == "BV_SKIP_1":
            return L1ScreenResult(
                is_relevant=False,
                is_outdated_repost=False,
                novelty_score=0.1,
                archetype_hint="",
                reason="irrelevant",
                tokens_used=100,
            )
        return L1ScreenResult(
            is_relevant=True,
            is_outdated_repost=False,
            novelty_score=0.9,
            archetype_hint="炎谢",
            reason="ok",
            tokens_used=110,
        )

    def fake_extract_l2(item: RawGuideItem, *_args: Any, **_kwargs: Any) -> L2ExtractionResult:
        # Deliberately finish item 0 slower than item 3 to verify order preservation!
        if item.source_id == "BV_ORDER_0":
            time.sleep(0.05)
        if item.source_id == "BV_ERR_2":
            raise httpx.ReadTimeout("simulated transient timeout")
        return L2ExtractionResult(
            outdated_content_detected=False,
            outdated_reason=None,
            archetype_draft={"archetypeId": f"id_{item.source_id}", "title": item.title},
            evidence_quotes=[],
            tokens_used=500,
        )

    monkeypatch.setattr(cli_mod, "screen_l1_item", fake_screen_l1)
    monkeypatch.setattr(cli_mod, "extract_l2_archetype", fake_extract_l2)

    rc = cli_mod.main(
        [
            "extract",
            "--input",
            str(in_path),
            "--out",
            str(out_path),
            "--workers",
            "4",
        ]
    )
    assert rc == 0
    drafts = json.loads(out_path.read_text(encoding="utf-8"))
    assert [d["archetype_draft"]["archetypeId"] for d in drafts] == [
        "id_BV_ORDER_0",
        "id_BV_ORDER_3",
    ]
    captured = capsys.readouterr()
    assert "skipped_l1=1" in captured.out
    assert "failed=1" in captured.out
    assert "workers=4" in captured.out
    # Tokens: 110+500 (item0) + 100 (skip1) + 110 (err2 before L2 failed) + 110+500 (item3) = 1430
    assert "tokens=1430" in captured.out
    assert "BV_ERR_2" in captured.err
