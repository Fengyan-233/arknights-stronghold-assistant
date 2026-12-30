"""Low-cost OpenAI-compatible LLM funnel extractors (L1 screening & L2 structured ArchetypeCard).

Strictly implements docs/WORK_PLAN.md §6.2–§6.3 using `httpx` with zero extra SDK dependencies.
"""

from __future__ import annotations

import json
import os
import re
import time
from typing import Any

import httpx

from ..mechanics_truth import build_compact_mechanics_prompt_snippet
from ..m3_models import (
    L1ScreenResult,
    L2ExtractionResult,
    LlmSourceConfig,
    RawGuideItem,
    WatermarkConfig,
)

DEFAULT_BASE_URL = "https://api.deepseek.com/v1"
DEFAULT_MODEL = "deepseek-flash"
DEFAULT_TRANSCRIPT_MAX_CHARS = 9000

_PRIMARY_TACTICAL_KEYWORDS: tuple[str, ...] = (
    "盟约",
    "叠层",
    "转职",
    "站位",
    "装备",
    "检索",
    "主c",
    "升本",
    "策略",
    "避坑",
)

_SECONDARY_TACTICAL_KEYWORDS: tuple[str, ...] = (
    "层数",
    "核心",
    "阵容",
    "过渡",
    "节奏",
    "对策",
    "boss",
    "四合院",
    "三连",
    "卡本",
    "副c",
    "启动",
    "上限",
    "下限",
    "ban",
    "身前",
    "身后",
    "周围",
    "同构体",
    "寻呼机",
    "通讯",
    "千万不要",
)

# CNY per 1M tokens (input, output)
MODEL_PRICING_CNY_PER_1M: dict[str, tuple[float, float]] = {
    "deepseek-flash": (1.0, 2.0),
    "deepseek-v4-pro": (4.0, 16.0),
    "deepseek-chat": (2.0, 3.0),
    "deepseek-reasoner": (4.0, 16.0),
    "gemini-2.0-flash": (0.75, 3.0),
    "gemini-2.5-flash": (1.0, 4.0),
    "gpt-4o-mini": (1.1, 4.4),
}

_L2_SCHEMA_SKELETON = """{
  "outdated_content_detected": false,
  "outdated_reason": null,
  "evidence_quotes": [
    {"claim": "核心结论简述", "quote": "原文短证据句", "timestamp": "可选时间戳如01:25"}
  ],
  "reusable_heuristics": [
    {
      "id": "英文小写下划线唯一经验ID如h_cross_example",
      "category": "borrowed_stacker | cross_bond_aim | economy_plugin | transfer_terminal | anti_pitfall | pivot_rule",
      "title": "跨流派可复用实战经验短标题",
      "summary": "一句话省流结论",
      "detail": "详细触发条件、摆位与实战操作说明",
      "requiredAliveUnits": ["必须存活的干员标准名或charId"],
      "requiredAliveBonds": ["必须存活的盟约标准名或bondId"],
      "relatedUnitIds": ["关联干员标准名或charId"],
      "relatedBondIds": ["关联盟约标准名或bondId"],
      "applicableArchetypeIds": ["适用流派archetypeId，通用则留空数组"],
      "stage": "early | mid | late | boss | any",
      "origin": "community_extracted",
      "verified": true,
      "sourceNote": "出处简注"
    }
  ],
  "archetype_draft": {
    "archetypeId": "英文小写下划线唯一ID",
    "title": "纯盟约名标题（仅由参与盟约官方标准名用 ' · ' 拼接，如 '炎 · 谢拉格 · 灵巧'，严禁修饰词/黑话/干员名）",
    "origin": "community_extracted",
    "verificationStatus": "verified",
    "pregameRequirements": ["可选：局外Box或手动切技能门槛"],
    "meta": {
      "seasonId": "act3autochess",
      "patchVersion": "V3_1_1",
      "patchEffectiveDate": "ISO-8601水位线日期",
      "applicableModes": ["mode_multi_funny"],
      "status": "active",
      "confidence": 0.85,
      "freshnessWeight": 1.0
    },
    "banConstraints": {
      "mustAliveBonds": ["盟约标准名或bondId"],
      "mustAliveUnits": ["干员标准名或charId"],
      "favorableBans": ["反向利好被Ban盟约"],
      "pivotTargets": ["可选平转流派archetypeId"]
    },
    "startupAndEconomy": {
      "recommendedStrategies": ["策略标准名或bandId"],
      "recommendedDiyUnits": ["自选干员标准名或charId"],
      "earlyTransition": "1~4阶前期过渡说明",
      "levelingRhythm": "升本/卡本节奏"
    },
    "stackingEngine": {
      "primaryBonds": ["主叠盟约"],
      "secondaryBonds": ["副叠盟约"],
      "coreUnits": [
        {
          "charId": "干员标准名或charId",
          "preferRank": "normal | elite | either",
          "role": "stacker | cap_mult | cap_add | extra_pierce | grant_stacker",
          "note": "简短说明"
        }
      ],
      "positionTopology": [
        {
          "fromCharId": "来源干员",
          "toCharId": "目标干员",
          "relation": "front_of | back_of | around_8"
        }
      ]
    },
    "transferAndRetrieval": {
      "transfers": [
        {"carrierCharId": "携带干员", "equipId": "转职装备标准名或trapId", "targetBondId": "目标盟约"}
      ],
      "retrievalChains": [
        {
          "anchorCharId": "锚点干员(第一盟约)",
          "tool": "comm_device | pager_module | hr_record | beacon | mimic",
          "targetLevelL": 4,
          "targetCharIds": ["目标干员"],
          "note": "说明"
        }
      ],
      "keyFusions": ["关键合成装备"]
    },
    "terminalCarries": {
      "mainCarries": ["终局主C"],
      "subCarries": ["副C"],
      "substitutes": {},
      "requires9PopDoc": false
    },
    "pitfallsAndCounters": {
      "pitfalls": ["避坑点（如严禁误合金华法琳）"],
      "bossCounters": [{"bossId": null, "tip": "Boss应对技巧"}]
    },
    "practicalEval": {
      "economy": {
        "nativeEconUnits": ["本家自带经济/产钱/免费刷新干员charId"],
        "nativeEconBonds": ["本家自带经济盟约如visiShip/miraShip/investShip"],
        "econDescription": "体系原生经济能力与成型流畅度评价",
        "econSlotFlexibility": "high | medium | low",
        "recommendedEconPlugins": ["visiShip", "miraShip", "investShip"]
      },
      "ceiling": {
        "universalStackers": [
          {"charId": "通用叠层手如char_4058_pepe或char_4027_heyak", "utilization": "full | partial", "note": "适配与利用方式"}
        ],
        "supportAmplifiers": [
          {"charId": "辅助增幅手如char_4179_monstr/char_202_demkni/char_358_lisa/char_171_bldsk/char_002_amiya/char_1045_svash2", "targetCharId": "可选对准目标干员charId", "note": "增幅方式"}
        ],
        "nativeStackingPower": "high | medium | low",
        "nativeStackingNote": "体系原生叠层上限评价"
      }
    },
    "levelingGuide": [
      {
        "targetLevel": 4,
        "timing": "如第5~7回合",
        "upgradeCondition": "何时直接升本",
        "holdOrRollCondition": "何时卡本搜牌"
      }
    ],
    "stageDrafting": {
      "midGame": {
        "summary": "中期(3~4本)过渡抓位总结",
        "onBoard": [{"charId": "干员", "preferRank": "normal | elite | either", "note": "上场作用"}],
        "onBench": [{"charId": "干员", "preferRank": "normal | elite | either", "note": "整备区吃特质/留胚作用"}],
        "keyEquips": ["关键装备"]
      },
      "lateGame": {
        "summary": "后期(5~6本)成型抓位总结",
        "onBoard": [{"charId": "干员", "preferRank": "normal | elite | either", "note": "上场作用"}],
        "onBench": [{"charId": "干员", "preferRank": "normal | elite | either", "note": "整备区作用"}],
        "keyEquips": ["关键装备"]
      },
      "bossFight": {
        "summary": "终局Boss战最终摆位与换牌总结",
        "onBoard": [{"charId": "干员", "preferRank": "normal | elite | either", "note": "终局作用"}],
        "onBench": [{"charId": "干员", "preferRank": "normal | elite | either", "note": "备战区作用"}],
        "keyEquips": ["关键装备"]
      }
    },
    "stackingBreakdown": {
      "nativeStackers": [{"charId": "本家叠层手", "preferRank": "normal | elite | either", "role": "stacker", "mechanism": "叠层触发机制", "note": "实战要点"}],
      "supportAmplifiers": [{"charId": "辅助/增幅叠层手", "preferRank": "normal | elite | either", "role": "cap_mult | cap_add | extra_pierce | grant_stacker | copy_trigger", "mechanism": "增幅或复读机制", "note": "对准目标与站位"}],
      "borrowedStackers": [{"charId": "外借过渡叠层手", "preferRank": "normal | elite | either", "role": "borrowed_stacker", "mechanism": "跨阵营借用机制", "borrowWindow": "借用阶段窗口", "replaceNote": "后期替换时机"}]
    },
    "terminalBreakdown": {
      "nativeTerminals": [{"charId": "本家终局输出", "preferRank": "elite", "role": "main_carry | sub_carry", "keyEquips": ["关键输出装"], "note": "终局表现"}],
      "transferTerminals": [{"charId": "转职终端干员", "preferRank": "elite", "role": "transfer_carry", "equipId": "具体转职装备trapId", "targetBondId": "目标盟约bondId", "requiresIsomer": true, "keyEquips": ["搭配装备"], "note": "转职收益说明"}]
    },
    "sources": [
      {
        "platform": "bilibili | nga | heybox | prts",
        "author": "作者名",
        "title": "标题",
        "url": "出处链接",
        "publishedAt": "发布时间ISO-8601",
        "timestamps": ["01:25"]
      }
    ]
  }
}"""


def _resolve_api_key(
    api_key: str | None,
    api_key_env: str = "DEEPSEEK_API_KEY",
) -> str:
    if api_key and api_key.strip():
        return api_key.strip()
    for env_name in (api_key_env, "DEEPSEEK_API_KEY", "OPENAI_API_KEY"):
        val = os.environ.get(env_name, "").strip()
        if val:
            return val
    raise RuntimeError(
        f"Missing LLM API key. Set environment variable '{api_key_env}' "
        "(or 'DEEPSEEK_API_KEY' / 'OPENAI_API_KEY') before calling LLM extractors."
    )


def extract_json_from_text(raw_text: str) -> dict[str, Any]:
    """Robustly parse a JSON object from LLM output, handling markdown fences and stray text."""
    text = (raw_text or "").strip()
    if not text:
        raise ValueError("Empty LLM response text")

    # 1. Direct JSON object parse
    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    # 2. Markdown code fence extraction (```json ... ``` or ``` ... ```)
    for match in re.finditer(r"```(?:json)?\s*([\s\S]*?)\s*```", text, flags=re.IGNORECASE):
        candidate = match.group(1).strip()
        try:
            parsed = json.loads(candidate)
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            continue

    # 3. Balanced top-level brace extraction
    start = text.find("{")
    if start != -1:
        depth = 0
        in_string = False
        escaped = False
        for idx in range(start, len(text)):
            ch = text[idx]
            if escaped:
                escaped = False
                continue
            if ch == "\\" and in_string:
                escaped = True
                continue
            if ch == '"':
                in_string = not in_string
                continue
            if not in_string:
                if ch == "{":
                    depth += 1
                elif ch == "}":
                    depth -= 1
                    if depth == 0:
                        candidate = text[start : idx + 1]
                        parsed = json.loads(candidate)
                        if isinstance(parsed, dict):
                            return parsed
                        break

    raise ValueError(f"Unable to extract valid JSON object from LLM output: {text[:240]}")


def _is_deepseek_thinking_model(model: str) -> bool:
    """Return True for DeepSeek models supporting the native `thinking` switch."""
    lowered = (model or "").lower()
    return "deepseek" in lowered and (
        "flash" in lowered or "pro" in lowered or "reasoner" in lowered
    )


def _score_tactical_segment(segment: str) -> int:
    """Score a transcript line/segment by tactical keyword density."""
    lowered = segment.lower()
    score = 0
    for kw in _PRIMARY_TACTICAL_KEYWORDS:
        if kw in lowered:
            score += 3
    for kw in _SECONDARY_TACTICAL_KEYWORDS:
        if kw in lowered:
            score += 1
    return score


def _split_transcript_segments(text: str) -> list[str]:
    """Split transcript into line segments, or sentence/chunk segments if single-line."""
    lines = text.splitlines()
    if len(lines) > 1:
        return lines
    # Single-line unpunctuated/paragraph fallback: split on sentence punctuation or ~150-char slices
    parts = [p for p in re.split(r"(?<=[。！？；!?])", text) if p]
    if len(parts) > 3:
        return parts
    chunk_size = 150
    return [text[i : i + chunk_size] for i in range(0, len(text), chunk_size)]


def truncate_transcript(text: str, max_chars: int = DEFAULT_TRANSCRIPT_MAX_CHARS) -> str:
    """Cap long transcripts while preserving head thesis, tactical middle segments, and tail summary.

    - If `len(text) <= max_chars`, returns `text` unchanged.
    - Otherwise allocates ~3000 chars for head (intro/core thesis), ~4000 chars for
      highest-density tactical middle segments (prioritizing 盟约/叠层/转职/站位/装备/
      检索/主C/升本/策略/避坑), and ~2000 chars for tail (endgame/boss summary), scaling
      proportionally when `max_chars != 9000`.
    """
    if not text or len(text) <= max_chars:
        return text

    orig_len = len(text)
    marker = f"\n...（已按战术关键词截取，原文共 {orig_len} 字）...\n"
    if max_chars <= len(marker) + 30:
        return text[:max_chars]

    content_budget = max_chars - 2 * len(marker)
    if content_budget <= 0:
        return text[:max_chars]

    head_budget = int(content_budget * (3000 / 9000))
    mid_budget = int(content_budget * (4000 / 9000))
    tail_budget = max(0, content_budget - head_budget - mid_budget)

    segments = _split_transcript_segments(text)
    joiner = "\n" if "\n" in text else ""
    joiner_len = len(joiner)

    # 1. Head segments
    head_parts: list[str] = []
    head_len = 0
    head_end_idx = 0
    for idx, seg in enumerate(segments):
        add_len = len(seg) + (joiner_len if head_parts else 0)
        if head_parts and head_len + add_len > head_budget:
            break
        if not head_parts and len(seg) > head_budget:
            head_parts.append(seg[:head_budget])
            head_len = head_budget
            head_end_idx = idx + 1
            break
        head_parts.append(seg)
        head_len += add_len
        head_end_idx = idx + 1

    # 2. Tail segments (walk backwards without overlapping head)
    tail_parts_rev: list[str] = []
    tail_len = 0
    tail_start_idx = len(segments)
    for idx in range(len(segments) - 1, head_end_idx - 1, -1):
        seg = segments[idx]
        add_len = len(seg) + (joiner_len if tail_parts_rev else 0)
        if tail_parts_rev and tail_len + add_len > tail_budget:
            break
        if not tail_parts_rev and len(seg) > tail_budget:
            tail_parts_rev.append(seg[-tail_budget:] if tail_budget > 0 else "")
            tail_len = min(len(seg), tail_budget)
            tail_start_idx = idx
            break
        tail_parts_rev.append(seg)
        tail_len += add_len
        tail_start_idx = idx
    tail_parts = list(reversed(tail_parts_rev))

    # 3. Highest-density tactical middle segments (preserving chronological order)
    middle_indices = list(range(head_end_idx, tail_start_idx))
    selected_mid_indices: list[int] = []
    if middle_indices and mid_budget > 0:
        scored = [(_score_tactical_segment(segments[idx]), idx) for idx in middle_indices]
        has_tactical_hits = any(s > 0 for s, _ in scored)
        if has_tactical_hits:
            # Sort by score descending, then slightly favor denser/shorter lines and earlier order
            ranked = sorted(
                scored,
                key=lambda pair: (-pair[0], len(segments[pair[1]]), pair[1]),
            )
            used_mid = 0
            picked: set[int] = set()
            for score, idx in ranked:
                if score <= 0:
                    continue
                seg = segments[idx]
                add_len = len(seg) + (joiner_len if picked else 0)
                if used_mid + add_len <= mid_budget:
                    picked.add(idx)
                    used_mid += add_len
            # If budget still has substantial room, pull adjacent context lines for continuity
            if used_mid < int(mid_budget * 0.75) and picked:
                neighbors: list[int] = []
                for idx in sorted(picked):
                    for nb in (idx - 1, idx + 1):
                        if head_end_idx <= nb < tail_start_idx and nb not in picked:
                            neighbors.append(nb)
                for nb in neighbors:
                    if nb in picked:
                        continue
                    seg = segments[nb]
                    add_len = len(seg) + (joiner_len if picked else 0)
                    if used_mid + add_len <= mid_budget:
                        picked.add(nb)
                        used_mid += add_len
            selected_mid_indices = sorted(picked)
        else:
            # Fallback: evenly sample middle segments when no tactical keywords appear
            step = max(1, len(middle_indices) // 20)
            used_mid = 0
            for idx in middle_indices[::step]:
                seg = segments[idx]
                add_len = len(seg) + (joiner_len if selected_mid_indices else 0)
                if used_mid + add_len > mid_budget:
                    break
                selected_mid_indices.append(idx)
                used_mid += add_len

    head_text = joiner.join(head_parts).strip()
    mid_text = joiner.join(segments[idx] for idx in selected_mid_indices).strip()
    tail_text = joiner.join(tail_parts).strip()

    if mid_text:
        return f"{head_text}{marker}{mid_text}{marker}{tail_text}"
    return f"{head_text}{marker}{tail_text}"


def _post_chat_completion(
    *,
    messages: list[dict[str, str]],
    api_key: str,
    base_url: str,
    model: str,
    temperature: float,
    max_tokens: int,
    timeout_seconds: float,
    client: httpx.Client | None,
    thinking_type: str | None = None,
    reasoning_effort: str | None = None,
) -> tuple[str, int, int, int]:
    """Execute one OpenAI-compatible POST /chat/completions request over httpx."""
    endpoint = f"{base_url.rstrip('/')}/chat/completions"
    payload: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
        "response_format": {"type": "json_object"},
    }
    if thinking_type and _is_deepseek_thinking_model(model):
        payload["thinking"] = {"type": thinking_type}
    elif reasoning_effort and ("flash" in model.lower() or "pro" in model.lower()):
        payload["reasoning_effort"] = reasoning_effort
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }

    if client is not None:
        response = client.post(endpoint, json=payload, headers=headers)
        response.raise_for_status()
        data = response.json()
    else:
        last_exc: Exception | None = None
        data = {}
        # Try direct connection first on api.deepseek.com if local proxy drops SSL, else default env
        trust_modes = (False, True) if "deepseek.com" in endpoint else (True, False)
        for trust_env in trust_modes:
            for retry_idx in range(2):
                try:
                    with httpx.Client(timeout=timeout_seconds, trust_env=trust_env) as http_client:
                        response = http_client.post(endpoint, json=payload, headers=headers)
                        if response.status_code in (429, 500, 502, 503, 504) and retry_idx == 0:
                            time.sleep(2.0)
                            continue
                        response.raise_for_status()
                        data = response.json()
                        last_exc = None
                        break
                except (httpx.TransportError, httpx.HTTPStatusError) as exc:
                    last_exc = exc
                    if isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code not in (
                        429,
                        500,
                        502,
                        503,
                        504,
                    ):
                        raise
                    if retry_idx == 0:
                        time.sleep(2.0)
            if last_exc is None:
                break
        if last_exc is not None:
            raise last_exc

    choices = data.get("choices") or []
    if not choices:
        raise ValueError("LLM response contained no choices")
    content = str(choices[0].get("message", {}).get("content") or "")

    usage = data.get("usage") or {}
    prompt_tokens = int(usage.get("prompt_tokens") or 0)
    completion_tokens = int(usage.get("completion_tokens") or 0)
    total_tokens = int(usage.get("total_tokens") or (prompt_tokens + completion_tokens))
    return content, prompt_tokens, completion_tokens, total_tokens


def build_controlled_vocab_prompt(bundle: dict[str, Any]) -> str:
    """Build a compact official whitelist of bonds, operators, equips, and strategies."""
    bonds = [b for b in (bundle.get("bonds") or []) if isinstance(b, dict) and b.get("name")]
    core_bonds = [str(b["name"]) for b in bonds if b.get("category") == "core"]
    sub_bonds = [
        str(b["name"])
        for b in bonds
        if b.get("category") in ("sub_combat", "sub_bench")
    ]
    special_bonds = [str(b["name"]) for b in bonds if b.get("category") == "special"]
    other_bonds = [
        str(b["name"])
        for b in bonds
        if b.get("category") not in ("core", "sub_combat", "sub_bench", "special")
    ]

    tier_groups: dict[int, list[str]] = {t: [] for t in range(1, 7)}
    for unit in bundle.get("units") or []:
        if not isinstance(unit, dict) or unit.get("isDiySlot"):
            continue
        name = str(unit.get("name") or "").strip()
        if not name:
            continue
        tier = int(unit.get("tier") or 0)
        tier_groups.setdefault(tier, []).append(name)

    equip_names: list[str] = []
    for equip in bundle.get("equips") or []:
        if not isinstance(equip, dict):
            continue
        name = str(equip.get("name") or "").strip()
        if name and name not in equip_names:
            equip_names.append(name)

    strategy_names: list[str] = []
    for strat in bundle.get("strategies") or []:
        if not isinstance(strat, dict):
            continue
        name = str(strat.get("name") or "").strip()
        if name and name not in strategy_names:
            strategy_names.append(name)

    lines: list[str] = ["=== 受控合法实体名白名单（严禁编造词表外实体）==="]

    bond_parts: list[str] = []
    if core_bonds:
        bond_parts.append("核心盟约: " + "、".join(core_bonds))
    if sub_bonds:
        bond_parts.append("附加盟约: " + "、".join(sub_bonds))
    if special_bonds:
        bond_parts.append("特殊盟约: " + "、".join(special_bonds))
    if other_bonds:
        bond_parts.append("其他盟约: " + "、".join(other_bonds))
    lines.append("【盟约】" + " | ".join(bond_parts))

    unit_lines: list[str] = []
    for tier in sorted(tier_groups.keys()):
        names = tier_groups[tier]
        if names:
            deduped = list(dict.fromkeys(names))
            unit_lines.append(f"{tier}阶: " + "、".join(deduped))
    lines.append("【干员】" + " ; ".join(unit_lines))

    lines.append("【装备】" + "、".join(equip_names))
    lines.append("【策略】" + "、".join(strategy_names))
    mechanics_snippet = build_compact_mechanics_prompt_snippet(bundle)
    if mechanics_snippet:
        lines.append("")
        lines.append(mechanics_snippet)
    return "\n".join(lines)


def _format_changelog(watermark: WatermarkConfig) -> str:
    if not watermark.major_changelog_summary:
        return "- 无额外重大热修说明"
    return "\n".join(f"- {item}" for item in watermark.major_changelog_summary)


def build_l1_messages(
    item: RawGuideItem,
    watermark: WatermarkConfig,
    *,
    intro_char_limit: int = 500,
) -> list[dict[str, str]]:
    """Build lightweight L1 screening messages using ONLY title + AI summary + short intro.

    Intentionally excludes full transcripts and image payloads to keep L1 token cost minimal.
    """
    changelog_text = _format_changelog(watermark)
    system_prompt = (
        "你是《明日方舟：卫戍协议·规程》攻略初筛路由助手（L1 轻量过滤层）。\n"
        f"当前生效版本：{watermark.patch_version}，水位线日期：{watermark.patch_effective_date}。\n"
        "本版本重大机制变动如下：\n"
        f"{changelog_text}\n\n"
        "任务：仅依据稿件标题、摘要与简介片段，快速判定是否值得进入 L2 精抽。\n"
        "严格输出以下 JSON 对象，不要输出任何额外文字：\n"
        '{\n'
        '  "is_relevant": true,\n'
        '  "is_outdated_repost": false,\n'
        '  "novelty_score": 0.0,\n'
        '  "archetype_hint": "简短流派线索（如：四合院灵巧萨尔贡叠层）",\n'
        '  "reason": "一句话判定理由"\n'
        '}\n'
        "说明：\n"
        "- 若与《卫戍协议·规程》玩法无关、纯整活/水视频，将 is_relevant 置为 false。\n"
        "- 若明显搬运旧版本内容（如推荐已轮换出池的拉特兰或与上方热修冲突），将 is_outdated_repost 置为 true。\n"
        "- novelty_score 范围 0.0~1.0，评估体系完整度与实战参考价值。"
    )

    intro_snippet = (item.text_body or "").strip()[:intro_char_limit]
    summary_text = (item.ai_summary or "").strip() or "（无官方AI总结）"
    user_prompt = (
        f"平台: {item.platform}\n"
        f"作者: {item.author}\n"
        f"发布时间: {item.published_at}\n"
        f"标题: {item.title}\n"
        f"AI总结/摘要: {summary_text}\n"
        f"简介片段: {intro_snippet or '（无简介）'}"
    )
    return [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_prompt},
    ]


def screen_l1_item(
    item: RawGuideItem,
    watermark: WatermarkConfig,
    *,
    api_key: str | None = None,
    base_url: str = DEFAULT_BASE_URL,
    model: str = DEFAULT_MODEL,
    api_key_env: str = "DEEPSEEK_API_KEY",
    llm_config: LlmSourceConfig | None = None,
    client: httpx.Client | None = None,
) -> L1ScreenResult:
    """Run L1 lightweight relevance/dedup/outdated-repost screening over httpx."""
    eff_base_url = base_url
    eff_model = model
    eff_key_env = api_key_env
    eff_temp = 0.1
    eff_max_tokens = 512
    eff_timeout = 60.0

    if llm_config is not None:
        if base_url == DEFAULT_BASE_URL:
            eff_base_url = llm_config.base_url
        if model == DEFAULT_MODEL:
            eff_model = llm_config.l1_model
        if api_key_env == "DEEPSEEK_API_KEY":
            eff_key_env = llm_config.api_key_env
        eff_temp = float(llm_config.temperature)
        eff_max_tokens = int(llm_config.l1_max_tokens)
        eff_timeout = float(llm_config.timeout_seconds)

    resolved_key = _resolve_api_key(api_key, eff_key_env)
    messages = build_l1_messages(item, watermark)
    content, _pt, _ct, total_tokens = _post_chat_completion(
        messages=messages,
        api_key=resolved_key,
        base_url=eff_base_url,
        model=eff_model,
        temperature=eff_temp,
        max_tokens=eff_max_tokens,
        timeout_seconds=eff_timeout,
        client=client,
        thinking_type="disabled",
    )
    parsed = extract_json_from_text(content)
    novelty_raw = float(parsed.get("novelty_score", 0.0))
    novelty_clamped = max(0.0, min(1.0, novelty_raw))
    return L1ScreenResult(
        is_relevant=bool(parsed.get("is_relevant", False)),
        is_outdated_repost=bool(parsed.get("is_outdated_repost", False)),
        novelty_score=novelty_clamped,
        archetype_hint=str(parsed.get("archetype_hint") or "").strip(),
        reason=str(parsed.get("reason") or "").strip(),
        tokens_used=total_tokens,
    )


def build_l2_messages(
    item: RawGuideItem,
    watermark: WatermarkConfig,
    vocab_text: str,
    vlm_notes: str = "",
) -> list[dict[str, str]]:
    """Build WORK_PLAN §6.3 L2 System + User messages with watermark, changelog, and vocab."""
    changelog_text = _format_changelog(watermark)

    system_prompt = (
        f"你是《明日方舟：卫戍协议·规程》数据工程抽取器。当前生效版本：{watermark.patch_version}，"
        f"水位线日期：{watermark.patch_effective_date}。\n"
        "本版本重大机制变动如下（任何与此冲突的攻略描述均视为过时内容）：\n"
        f"{changelog_text}\n\n"
        "严格规则：\n"
        "1. 仅允许输出符合下方 JSON Schema 的合法 JSON，严禁输出多余解释。\n"
        "2. 所有干员/盟约/装备名称必须严格匹配受控词表（若原文使用黑话，先原样填入 raw_name 并尝试匹配标准名）。\n"
        "3. 严禁凭模型记忆脑补未在文本中出现的数值、装备配方或干员归属；未提及的字段留空数组或 null。\n"
        "4. 若稿件发布于水位线之后但正文实为旧版本搬运（如提及已轮换盟约或旧机制），必须将 outdated_content_detected 置为 true 并说明理由。\n"
        "5. 每条核心结论（叠层核心、转职、避坑点）必须附带原文短证据句或视频时间戳。\n"
        "6. archetype_draft.title 必须严格采用纯盟约名格式（仅由参与盟约官方名以 ` · ` 连接，如 `炎 · 奥术`、`炎 · 谢拉格 · 灵巧`），严禁出现“搏命”“灼燃”“稳血”“轮椅”“叠层流”“机关枪”等任何修饰词或干员名。\n"
        "7. 必须严格遵守下方【关键干员机制真值】：严禁把凛御银灰/Mon3tr/薇薇安娜/阿米娅对准无持续上限的原生获得时/休整期干员（如原生仇白/雪猎/引星棘刺/涤火杰西卡），除非明确同时有华法琳赋予战斗叠层特质；有佩佩时银灰应对准佩佩、仇白站佩佩身后；塞雷娅与铃兰必须上场且塞雷娅仅复制<休整期结束时>特质。\n"
        "8. 请尽量完整填写 archetype_draft 中的实战扩展字段：practicalEval（本家经济与远/奇/投外挂位弹性 + 通用/辅助叠层手上限评估）、"
        "levelingGuide（分节点升本与卡本条件）、stageDrafting（道中/后期/Boss 的场上 onBoard 与场下 onBench 抓位）、"
        "stackingBreakdown（本家叠层手 / 辅助增幅手 / 外借过渡叠层手三栏拆解）、terminalBreakdown（本家终端 vs 转职后终端），"
        "并把跨流派可复用的实战黑科技（如借核叠层、铃兰/塞雷娅跨阵营对位、经济插件、避坑规则）抽取到顶层 reusable_heuristics[]。\n\n"
        f"{vocab_text}\n\n"
        "输出 JSON Schema（严格保持 camelCase 键名）：\n"
        f"{_L2_SCHEMA_SKELETON}"
    )

    sections: list[str] = [
        "=== 稿件元信息 ===",
        f"平台: {item.platform}",
        f"来源ID: {item.source_id}",
        f"标题: {item.title}",
        f"作者: {item.author}",
        f"发布时间: {item.published_at}",
        f"链接: {item.url}",
        f"赛季/补丁目标: {watermark.season_id} / {watermark.patch_version}",
    ]

    if item.ai_summary:
        sections.extend(["", "=== 官方AI总结 ===", item.ai_summary.strip()])

    if item.text_body:
        sections.extend(["", "=== 简介 / 正文 ===", item.text_body.strip()])

    if item.pinned_comments:
        pinned_block = "\n".join(f"- {c.strip()}" for c in item.pinned_comments if c.strip())
        if pinned_block:
            sections.extend(["", "=== UP主置顶评论 / 热修勘误 ===", pinned_block])

    if item.transcript:
        capped_transcript = truncate_transcript(item.transcript.strip())
        sections.extend(["", "=== 字幕 / FunASR转写 ===", capped_transcript])

    if vlm_notes and vlm_notes.strip():
        sections.extend(["", "=== 一图流 / 站位表 VLM 描述 ===", vlm_notes.strip()])

    return [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": "\n".join(sections)},
    ]


def _ensure_source_entry(draft: dict[str, Any], item: RawGuideItem) -> dict[str, Any]:
    """Ensure a non-empty archetype_draft carries provenance metadata for the source item."""
    if not draft:
        return draft
    result = dict(draft)
    sources = result.get("sources")
    if not isinstance(sources, list) or len(sources) == 0:
        result["sources"] = [
            {
                "platform": item.platform,
                "author": item.author,
                "title": item.title,
                "url": item.url,
                "publishedAt": item.published_at,
            }
        ]
    return result


def extract_l2_archetype(
    item: RawGuideItem,
    watermark: WatermarkConfig,
    vocab_text: str,
    *,
    vlm_notes: str = "",
    api_key: str | None = None,
    base_url: str = DEFAULT_BASE_URL,
    model: str = DEFAULT_MODEL,
    api_key_env: str = "DEEPSEEK_API_KEY",
    llm_config: LlmSourceConfig | None = None,
    client: httpx.Client | None = None,
) -> L2ExtractionResult:
    """Extract a structured ArchetypeCard draft with 1 structured retry on malformed JSON."""
    eff_base_url = base_url
    eff_model = model
    eff_key_env = api_key_env
    eff_temp = 0.1
    eff_max_tokens = 4096
    eff_timeout = 60.0

    if llm_config is not None:
        if base_url == DEFAULT_BASE_URL:
            eff_base_url = llm_config.base_url
        if model == DEFAULT_MODEL:
            eff_model = llm_config.l2_model
        if api_key_env == "DEEPSEEK_API_KEY":
            eff_key_env = llm_config.api_key_env
        eff_temp = float(llm_config.temperature)
        eff_max_tokens = int(llm_config.l2_max_tokens)
        eff_timeout = float(llm_config.timeout_seconds)

    resolved_key = _resolve_api_key(api_key, eff_key_env)
    messages = build_l2_messages(item, watermark, vocab_text, vlm_notes=vlm_notes)

    total_tokens = 0
    parsed: dict[str, Any] | None = None
    last_error: Exception | None = None

    for attempt in range(2):
        content, _pt, _ct, call_tokens = _post_chat_completion(
            messages=messages,
            api_key=resolved_key,
            base_url=eff_base_url,
            model=eff_model,
            temperature=eff_temp,
            max_tokens=eff_max_tokens,
            timeout_seconds=eff_timeout,
            client=client,
            thinking_type="disabled",
        )
        total_tokens += call_tokens
        try:
            parsed = extract_json_from_text(content)
            break
        except (ValueError, json.JSONDecodeError) as exc:
            last_error = exc
            if attempt == 0:
                messages = list(messages) + [
                    {"role": "assistant", "content": content},
                    {
                        "role": "user",
                        "content": (
                            f"上一次输出不是合法 JSON（错误：{exc}）。"
                            "请立即重新输出一个严格合法、完整闭合的 JSON 对象，"
                            "包含 outdated_content_detected、outdated_reason、evidence_quotes 和 archetype_draft 字段，"
                            "不要输出任何多余解释。"
                        ),
                    },
                ]

    if parsed is None:
        raise ValueError(
            f"L2 extraction failed to return valid JSON after structured retry: {last_error}"
        )

    outdated_detected = bool(parsed.get("outdated_content_detected", False))
    outdated_reason = parsed.get("outdated_reason")
    if outdated_reason is not None:
        outdated_reason = str(outdated_reason).strip() or None

    raw_draft = parsed.get("archetype_draft")
    draft = dict(raw_draft) if isinstance(raw_draft, dict) else {}
    if not outdated_detected and draft:
        draft = _ensure_source_entry(draft, item)

    raw_quotes = parsed.get("evidence_quotes")
    evidence_quotes: list[dict[str, Any]] = []
    if isinstance(raw_quotes, list):
        for entry in raw_quotes:
            if isinstance(entry, dict):
                evidence_quotes.append(entry)
            elif isinstance(entry, str) and entry.strip():
                evidence_quotes.append({"quote": entry.strip()})

    return L2ExtractionResult(
        outdated_content_detected=outdated_detected,
        outdated_reason=outdated_reason,
        archetype_draft=draft,
        evidence_quotes=evidence_quotes,
        tokens_used=total_tokens,
    )


def estimate_cost_cny(
    prompt_tokens: int,
    completion_tokens: int,
    model: str = DEFAULT_MODEL,
    *,
    input_price_per_1m_cny: float | None = None,
    output_price_per_1m_cny: float | None = None,
) -> float:
    """Estimate CNY API cost for a given token usage and model."""
    if prompt_tokens < 0 or completion_tokens < 0:
        raise ValueError("Token counts must be non-negative")

    default_in, default_out = MODEL_PRICING_CNY_PER_1M.get(model, (2.0, 3.0))
    in_price = default_in if input_price_per_1m_cny is None else float(input_price_per_1m_cny)
    out_price = default_out if output_price_per_1m_cny is None else float(output_price_per_1m_cny)

    cost = (prompt_tokens / 1_000_000.0) * in_price + (
        completion_tokens / 1_000_000.0
    ) * out_price
    return round(cost, 6)
