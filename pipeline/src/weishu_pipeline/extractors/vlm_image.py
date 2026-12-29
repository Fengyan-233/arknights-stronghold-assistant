"""Cost-guarded VLM infographic filter and OpenAI-compatible vision extractor (WORK_PLAN §6.3)."""

from __future__ import annotations

import base64
import json
import os
import re
from typing import Any
from urllib.parse import urlparse

import httpx

from ..m3_models import LlmSourceConfig, WatermarkConfig

DEFAULT_VLM_BASE_URL = "https://api.deepseek.com/v1"
DEFAULT_VLM_MODEL = "deepseek-flash"

_HOTLINK_REFERERS: tuple[tuple[str, str], ...] = (
    ("hdslb.com", "https://www.bilibili.com/"),
    ("bilibili.com", "https://www.bilibili.com/"),
    ("nga.178.com", "https://bbs.nga.cn/"),
    ("ngabbs.com", "https://bbs.nga.cn/"),
    ("xiaoheihe.cn", "https://www.xiaoheihe.cn/"),
)


def _inline_hotlink_image(url: str, timeout_seconds: float = 20.0) -> str:
    """Download hotlink-protected CDN images into Base64 data URIs for DeepSeek Flash Vision."""
    if url.startswith("data:"):
        return url
    host = (urlparse(url).hostname or "").lower()
    referer = next((ref for dom, ref in _HOTLINK_REFERERS if host.endswith(dom)), None)
    if not referer:
        return url
    for trust_env in (False, True):
        try:
            with httpx.Client(
                timeout=timeout_seconds,
                follow_redirects=True,
                trust_env=trust_env,
            ) as dl:
                resp = dl.get(
                    url,
                    headers={
                        "Referer": referer,
                        "User-Agent": (
                            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
                        ),
                    },
                )
                resp.raise_for_status()
                ctype = (resp.headers.get("content-type") or "image/jpeg").split(";")[0].strip()
                if not ctype.startswith("image/"):
                    ctype = "image/jpeg"
                b64 = base64.b64encode(resp.content).decode("ascii")
                return f"data:{ctype};base64,{b64}"
        except httpx.TransportError:
            continue
        except Exception:
            return url
    return url

_INFOGRAPHIC_KEYWORDS = (
    "一图流",
    "站位",
    "阵容",
    "配队",
    "叠层",
    "四合院",
    "流程图",
    "攻略图",
    "总结图",
    "汇总",
    "转职",
    "检索",
    "节奏表",
    "节奏榜",
    "思维导图",
    "拓扑",
    "全图",
    "构筑",
    "流派",
    "infographic",
    "positioning",
    "tierlist",
    "flowchart",
    "layout",
    "comp",
    "chart",
)

_IGNORED_URL_PATTERNS = (
    "/bfs/face/",
    "/bfs/garb/",
    "/emote/",
    "/emoji/",
    "/sticker/",
    "avatar",
    "badge",
    "favicon",
)

_IGNORED_EXTENSIONS = (".gif", ".svg", ".ico")


def _extract_json_object(raw_text: str) -> dict[str, Any]:
    """Parse a JSON object from raw model output, tolerating markdown code fences."""
    text = raw_text.strip()
    if not text:
        raise ValueError("Empty VLM response content")

    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    fence_match = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, flags=re.DOTALL | re.IGNORECASE)
    if fence_match:
        parsed = json.loads(fence_match.group(1))
        if isinstance(parsed, dict):
            return parsed

    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end > start:
        parsed = json.loads(text[start : end + 1])
        if isinstance(parsed, dict):
            return parsed

    raise ValueError(f"Failed to parse VLM JSON object from response: {text[:200]}")


def _resolve_vlm_api_key(
    api_key: str | None,
    api_key_env: str = "VLM_API_KEY",
) -> str:
    if api_key and api_key.strip():
        return api_key.strip()
    for env_name in (api_key_env, "DEEPSEEK_API_KEY", "OPENAI_API_KEY"):
        val = os.environ.get(env_name, "").strip()
        if val:
            return val
    raise RuntimeError(
        f"Missing VLM API key. Set environment variable '{api_key_env}' "
        "(or 'DEEPSEEK_API_KEY' / 'OPENAI_API_KEY') before calling extract_infographic_vlm()."
    )


def is_infographic_candidate(
    url: str,
    caption: str = "",
    width: int | None = None,
    height: int | None = None,
) -> bool:
    """Cost-guard heuristic to decide whether an image is worth sending to a VLM.

    Flags tall '一图流' scroll charts, positioning diagrams, or keyword-matched guide images,
    while rejecting avatars, emojis, small thumbnails, and generic 16:9 screenshots.
    """
    url_clean = (url or "").strip()
    if not url_clean:
        return False

    parsed = urlparse(url_clean)
    url_lower = url_clean.lower()
    path_lower = parsed.path.lower()

    if any(path_lower.endswith(ext) for ext in _IGNORED_EXTENSIONS):
        return False
    if any(pattern in url_lower for pattern in _IGNORED_URL_PATTERNS):
        return False

    # Reject tiny thumbnails/icons even if captioned
    if width is not None and width > 0 and width < 240:
        return False
    if height is not None and height > 0 and height < 240:
        return False

    combined = f"{caption} {url_clean}".lower()
    if any(kw in combined for kw in _INFOGRAPHIC_KEYWORDS):
        return True

    # Tall long-scroll infographic heuristic ("一图流长图")
    if width is not None and height is not None and width > 0 and height > 0:
        aspect_h_over_w = height / width
        if height >= 1200 and aspect_h_over_w >= 1.6:
            return True
        if height >= 1800 and aspect_h_over_w >= 1.35:
            return True

    return False


def build_vlm_messages(
    image_urls: list[str],
    watermark: WatermarkConfig,
) -> list[dict[str, Any]]:
    """Build OpenAI-compatible multimodal chat messages with watermark changelog injection."""
    changelog_lines = "\n".join(
        f"- {line}" for line in (watermark.major_changelog_summary or [])
    ) or "- 无额外热修说明"

    system_prompt = (
        "你是《明日方舟：卫戍协议·规程》一图流/站位表视觉信息抽取器。\n"
        f"当前生效版本：{watermark.patch_version}，水位线日期：{watermark.patch_effective_date}。\n"
        "本版本重大机制变动如下（若图片出现与之冲突的旧盟约或旧站位，请记录到 outdated_signals）：\n"
        f"{changelog_lines}\n\n"
        "严格要求：\n"
        "1. 仅输出严格合法的 JSON 对象，不要输出任何额外说明。\n"
        "2. 仅提取图片中真实可见的干员、盟约、站位相对关系（如身前/身后/周围8格）、装备与过时信号，严禁脑补。\n"
        "3. 输出 JSON Schema：\n"
        '{\n'
        '  "detected_operators": ["干员中文名"],\n'
        '  "detected_bonds": ["盟约中文名"],\n'
        '  "positioning_hints": ["例如：佩佩位于凛御银灰身前一格，华法琳朝向佩佩"],\n'
        '  "detected_equips": ["装备中文名"],\n'
        '  "outdated_signals": ["如发现已轮换拉特兰盟约或旧版凛御银灰仅身前描述，在此说明；否则为空数组"],\n'
        '  "summary": "简明概括该图核心构筑与节奏要点"\n'
        '}'
    )

    user_content: list[dict[str, Any]] = [
        {
            "type": "text",
            "text": (
                "请解析以下卫戍协议攻略图片中的干员头像/名称、盟约、站位拓扑、装备与潜在过时信号，"
                "按指定 JSON 格式返回。"
            ),
        }
    ]
    for img_url in image_urls:
        user_content.append(
            {
                "type": "image_url",
                "image_url": {"url": img_url},
            }
        )

    return [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_content},
    ]


def _normalize_str_list(value: Any) -> list[str]:
    if not isinstance(value, list):
        return []
    result: list[str] = []
    seen: set[str] = set()
    for item in value:
        text = str(item).strip()
        if text and text not in seen:
            seen.add(text)
            result.append(text)
    return result


def extract_infographic_vlm(
    image_urls: list[str],
    watermark: WatermarkConfig,
    *,
    api_key: str | None = None,
    base_url: str = DEFAULT_VLM_BASE_URL,
    model: str = DEFAULT_VLM_MODEL,
    api_key_env: str = "VLM_API_KEY",
    llm_config: LlmSourceConfig | None = None,
    timeout_seconds: float = 60.0,
    client: httpx.Client | None = None,
) -> dict[str, Any]:
    """Extract operators, bonds, positioning hints, equips, and outdated signals via VLM."""
    cleaned_urls = [str(u).strip() for u in image_urls if str(u).strip()]
    if not cleaned_urls:
        return {
            "detected_operators": [],
            "detected_bonds": [],
            "positioning_hints": [],
            "detected_equips": [],
            "outdated_signals": [],
            "summary": "",
            "tokens_used": 0,
        }

    effective_base_url = base_url
    effective_model = model
    effective_key_env = api_key_env
    effective_timeout = timeout_seconds
    if llm_config is not None:
        if base_url == DEFAULT_VLM_BASE_URL:
            effective_base_url = llm_config.vlm_base_url
        if model == DEFAULT_VLM_MODEL:
            effective_model = llm_config.vlm_model
        if api_key_env == "VLM_API_KEY":
            effective_key_env = llm_config.vlm_api_key_env
        effective_timeout = float(llm_config.timeout_seconds)

    resolved_key = _resolve_vlm_api_key(api_key, effective_key_env)
    endpoint = f"{effective_base_url.rstrip('/')}/chat/completions"
    prepared_urls = (
        cleaned_urls
        if client is not None
        else [_inline_hotlink_image(u, timeout_seconds=min(effective_timeout, 20.0)) for u in cleaned_urls]
    )
    payload: dict[str, Any] = {
        "model": effective_model,
        "messages": build_vlm_messages(prepared_urls, watermark),
        "temperature": 0.1,
        "max_tokens": 4096,
        "response_format": {"type": "json_object"},
    }
    lowered_model = effective_model.lower()
    if "deepseek" in lowered_model and (
        "flash" in lowered_model or "pro" in lowered_model or "reasoner" in lowered_model
    ):
        payload["thinking"] = {"type": "disabled"}
    headers = {
        "Authorization": f"Bearer {resolved_key}",
        "Content-Type": "application/json",
    }

    if client is not None:
        response = client.post(endpoint, json=payload, headers=headers)
        response.raise_for_status()
        data = response.json()
    else:
        last_exc: Exception | None = None
        data = {}
        trust_modes = (False, True) if "deepseek.com" in endpoint else (True, False)
        for trust_env in trust_modes:
            try:
                with httpx.Client(timeout=effective_timeout, trust_env=trust_env) as http_client:
                    response = http_client.post(endpoint, json=payload, headers=headers)
                    response.raise_for_status()
                    data = response.json()
                    last_exc = None
                    break
            except httpx.TransportError as exc:
                last_exc = exc
        if last_exc is not None:
            raise last_exc

    choices = data.get("choices") or []
    if not choices:
        raise ValueError("VLM response contained no choices")

    content = choices[0].get("message", {}).get("content", "")
    if isinstance(content, list):
        content = "\n".join(
            str(part.get("text") or "") for part in content if isinstance(part, dict)
        )
    parsed = _extract_json_object(str(content))

    usage = data.get("usage") or {}
    tokens_used = int(
        usage.get("total_tokens")
        or (int(usage.get("prompt_tokens", 0)) + int(usage.get("completion_tokens", 0)))
    )

    return {
        "detected_operators": _normalize_str_list(parsed.get("detected_operators")),
        "detected_bonds": _normalize_str_list(parsed.get("detected_bonds")),
        "positioning_hints": _normalize_str_list(parsed.get("positioning_hints")),
        "detected_equips": _normalize_str_list(parsed.get("detected_equips")),
        "outdated_signals": _normalize_str_list(parsed.get("outdated_signals")),
        "summary": str(parsed.get("summary") or "").strip(),
        "tokens_used": tokens_used,
    }


def format_vlm_notes(vlm_result: dict[str, Any]) -> str:
    """Format a VLM extraction result dict into a compact text block for L2 extraction."""
    if not vlm_result:
        return ""
    lines: list[str] = []
    if vlm_result.get("detected_operators"):
        lines.append("识别干员: " + ", ".join(vlm_result["detected_operators"]))
    if vlm_result.get("detected_bonds"):
        lines.append("识别盟约: " + ", ".join(vlm_result["detected_bonds"]))
    if vlm_result.get("positioning_hints"):
        lines.append("站位关系: " + "; ".join(vlm_result["positioning_hints"]))
    if vlm_result.get("detected_equips"):
        lines.append("识别装备: " + ", ".join(vlm_result["detected_equips"]))
    if vlm_result.get("outdated_signals"):
        lines.append("疑似过时视觉信号: " + "; ".join(vlm_result["outdated_signals"]))
    if vlm_result.get("summary"):
        lines.append("图解摘要: " + str(vlm_result["summary"]))
    return "\n".join(lines)
