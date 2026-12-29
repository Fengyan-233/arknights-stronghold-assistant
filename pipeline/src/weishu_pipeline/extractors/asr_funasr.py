"""FunASR hotword export and lazy-loaded local ASR transcription (WORK_PLAN §6.3)."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

DEFAULT_FUNASR_MODEL = (
    "iic/speech_seaco_paraformer_large_asr_nat-zh-cn-16k-common-vocab8404-pytorch"
)

WEIGHT_CORE_ENTITY = 20
WEIGHT_EQUIP_STRATEGY = 15
WEIGHT_SLANG_HIGH = 15
WEIGHT_SLANG_GENERAL = 12


def _clean_term(raw: str) -> str:
    """Normalize a hotword term so it stays a single whitespace-free token."""
    text = raw.strip()
    if not text:
        return ""
    return re.sub(r"\s+", "", text)


def _is_valid_slang_term(term: str, official_terms: set[str]) -> bool:
    """Filter out overly noisy single-character slang aliases while keeping official names."""
    if not term:
        return False
    if term in official_terms:
        return True
    # Keep multi-char Chinese/mixed slang (e.g. "四合院", "弦宝", "M3", "异格银灰")
    return len(term) >= 2


def collect_funasr_hotword_weights(
    bundle: dict[str, Any],
    slang: dict[str, Any] | None = None,
) -> dict[str, int]:
    """Collect deduplicated Stronghold Protocol terms mapped to FunASR boost weights."""
    weights: dict[str, int] = {}
    official_terms: set[str] = set()

    def _register(raw_term: str, weight: int, *, is_official: bool = False) -> None:
        term = _clean_term(raw_term)
        if not term:
            return
        if is_official:
            official_terms.add(term)
        prev = weights.get(term)
        if prev is None or weight > prev:
            weights[term] = weight

    # 1. Core operators (skip synthetic DIY slot placeholders like "自选干员槽 5阶-1")
    for unit in bundle.get("units") or []:
        if not isinstance(unit, dict) or unit.get("isDiySlot"):
            continue
        name = str(unit.get("name") or "")
        _register(name, WEIGHT_CORE_ENTITY, is_official=True)

    # 2. Official bond names
    for bond in bundle.get("bonds") or []:
        if not isinstance(bond, dict):
            continue
        name = str(bond.get("name") or "")
        _register(name, WEIGHT_CORE_ENTITY, is_official=True)

    # 3. Official equip names
    for equip in bundle.get("equips") or []:
        if not isinstance(equip, dict):
            continue
        name = str(equip.get("name") or "")
        _register(name, WEIGHT_EQUIP_STRATEGY, is_official=True)

    # 4. Official strategy names
    for strategy in bundle.get("strategies") or []:
        if not isinstance(strategy, dict):
            continue
        name = str(strategy.get("name") or "")
        _register(name, WEIGHT_EQUIP_STRATEGY, is_official=True)

    # 5. High-value community slang & ASR homophone aliases
    if isinstance(slang, dict):
        section_weights = {
            "operators": WEIGHT_SLANG_HIGH,
            "archetypes": WEIGHT_SLANG_HIGH,
            "bonds": WEIGHT_SLANG_GENERAL,
            "equips": WEIGHT_SLANG_GENERAL,
        }
        for section, sec_weight in section_weights.items():
            mapping = slang.get(section)
            if not isinstance(mapping, dict):
                continue
            for alias in mapping.keys():
                cleaned = _clean_term(str(alias))
                if _is_valid_slang_term(cleaned, official_terms):
                    _register(cleaned, sec_weight, is_official=False)

    return weights


def export_funasr_hotwords(
    bundle_path: Path,
    slang_path: Path | None,
    output_path: Path,
) -> list[str]:
    """Export official bundle entities + slang dictionary into UTF-8 FunASR `hotword.txt`.

    Each line in `output_path` follows FunASR's `<term> <weight>` format.
    Returns the ordered list of deduplicated hotword terms written.
    """
    bundle_file = Path(bundle_path)
    bundle = json.loads(bundle_file.read_text(encoding="utf-8"))
    if not isinstance(bundle, dict):
        raise ValueError(f"Expected JSON object in bundle at {bundle_file}")

    slang: dict[str, Any] | None = None
    if slang_path is not None:
        slang_file = Path(slang_path)
        if slang_file.exists():
            loaded = json.loads(slang_file.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                slang = loaded

    weights = collect_funasr_hotword_weights(bundle, slang)
    ordered_items = sorted(weights.items(), key=lambda kv: (-kv[1], kv[0]))

    target = Path(output_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    lines = [f"{term} {weight}" for term, weight in ordered_items]
    content = "\n".join(lines) + ("\n" if lines else "")
    target.write_text(content, encoding="utf-8")

    return [term for term, _ in ordered_items]


def transcribe_audio_funasr(
    audio_path: Path,
    hotword_path: Path | None = None,
    model_name: str = DEFAULT_FUNASR_MODEL,
) -> str:
    """Transcribe a local audio file with FunASR SeACo-Paraformer and optional hotwords.

    Imports `funasr` lazily so lightweight/offline pipeline runs never crash at import time.
    """
    try:
        from funasr import AutoModel  # type: ignore[import-not-found]
    except ImportError as exc:
        raise RuntimeError(
            "Optional dependency 'funasr' is not installed. "
            "Install local ASR support with: pip install funasr modelscope"
        ) from exc

    audio_file = Path(audio_path)
    if not audio_file.exists():
        raise FileNotFoundError(f"Audio file not found: {audio_file}")

    try:
        model = AutoModel(model=model_name, disable_update=True)
    except TypeError:
        model = AutoModel(model=model_name)

    generate_kwargs: dict[str, Any] = {"input": str(audio_file)}
    if hotword_path is not None:
        hw_file = Path(hotword_path)
        if not hw_file.exists():
            raise FileNotFoundError(f"Hotword file not found: {hw_file}")
        generate_kwargs["hotword"] = str(hw_file)

    raw_result = model.generate(**generate_kwargs)
    if isinstance(raw_result, str):
        return raw_result.strip()

    segments: list[str] = []
    if isinstance(raw_result, list):
        for entry in raw_result:
            if isinstance(entry, dict):
                text = str(entry.get("text") or "").strip()
                if text:
                    segments.append(text)
            elif isinstance(entry, str) and entry.strip():
                segments.append(entry.strip())
    elif isinstance(raw_result, dict):
        text = str(raw_result.get("text") or "").strip()
        if text:
            segments.append(text)

    return "\n".join(segments).strip()
