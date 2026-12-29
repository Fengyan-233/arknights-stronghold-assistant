"""Deterministic entity normalizer for Stronghold Protocol L3 validation.

Maps official names, IDs, chessIds, and community slang / ASR homophones from
`data/overrides/slang_dict.json` to canonical official IDs (`charId`, `bondId`,
`trapId`, `bandId`) strictly whitelisted against `bundle.json`.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from ..paths import OVERRIDES_DIR

DEFAULT_SLANG_DICT_PATH = OVERRIDES_DIR / "slang_dict.json"

_DECORATIVE_CHARS = "【】[]“”\"'‘’《》<>（）()　"
_WS_RE = re.compile(r"\s+")


def _clean_key(raw: str) -> str:
    """Normalize whitespace and case for deterministic lookup."""
    return _WS_RE.sub(" ", raw.strip()).casefold()


def _strip_decorative(raw: str) -> str:
    """Strip common Chinese/ASCII brackets and quotes around entity names."""
    cleaned = _WS_RE.sub(" ", raw.strip())
    cleaned = cleaned.strip(_DECORATIVE_CHARS).strip()
    return cleaned.casefold()


def load_slang_dict(path: Path | None = None) -> dict[str, Any]:
    """Load community slang / ASR homophone dictionary from JSON."""
    target = Path(path) if path is not None else DEFAULT_SLANG_DICT_PATH
    if not target.exists():
        return {}
    data = json.loads(target.read_text(encoding="utf-8"))
    return data if isinstance(data, dict) else {}


class EntityNormalizer:
    """Case-insensitive deterministic mapper to canonical official Stronghold IDs."""

    def __init__(
        self,
        *,
        units_by_id: dict[str, dict[str, Any]],
        bonds_by_id: dict[str, dict[str, Any]],
        equips_by_id: dict[str, dict[str, Any]],
        strategies_by_id: dict[str, dict[str, Any]],
        unit_lookup: dict[str, str],
        bond_lookup: dict[str, str],
        equip_lookup: dict[str, str],
        strategy_lookup: dict[str, str],
        chess_to_char: dict[str, str],
    ) -> None:
        self._units_by_id = units_by_id
        self._bonds_by_id = bonds_by_id
        self._equips_by_id = equips_by_id
        self._strategies_by_id = strategies_by_id
        self._unit_lookup = unit_lookup
        self._bond_lookup = bond_lookup
        self._equip_lookup = equip_lookup
        self._strategy_lookup = strategy_lookup
        self._chess_to_char = chess_to_char

    @classmethod
    def from_bundle(
        cls,
        bundle: dict[str, Any],
        slang_dict: dict[str, Any] | None = None,
    ) -> EntityNormalizer:
        """Build deterministic lookup tables from `bundle.json` and optional `slang_dict`.

        When `slang_dict` is `None`, automatically loads `data/overrides/slang_dict.json`
        if present. Pass `slang_dict={}` to disable slang aliases explicitly.
        Official bundle entries always take precedence over slang aliases, and
        any slang alias pointing to an unknown entity outside `bundle` is ignored.
        """
        slang = load_slang_dict() if slang_dict is None else slang_dict

        units_by_id: dict[str, dict[str, Any]] = {}
        bonds_by_id: dict[str, dict[str, Any]] = {}
        equips_by_id: dict[str, dict[str, Any]] = {}
        strategies_by_id: dict[str, dict[str, Any]] = {}

        unit_lookup: dict[str, str] = {}
        bond_lookup: dict[str, str] = {}
        equip_lookup: dict[str, str] = {}
        strategy_lookup: dict[str, str] = {}
        chess_to_char: dict[str, str] = {}

        def _register_official(table: dict[str, str], raw_key: str | None, canonical_id: str) -> None:
            if not raw_key:
                return
            k1 = _clean_key(raw_key)
            if k1:
                table[k1] = canonical_id
            k2 = _strip_decorative(raw_key)
            if k2:
                table[k2] = canonical_id

        def _register_slang(table: dict[str, str], alias: str, target_raw: str) -> None:
            if not alias or not target_raw:
                return
            resolved = table.get(_clean_key(target_raw)) or table.get(_strip_decorative(target_raw))
            if not resolved:
                return
            for key in (_clean_key(alias), _strip_decorative(alias)):
                if key and key not in table:
                    table[key] = resolved

        # 1. Official units (charId, chessId, name -> charId)
        for unit in bundle.get("units") or []:
            char_id = str(unit.get("charId") or "").strip()
            chess_id = str(unit.get("chessId") or "").strip()
            name = str(unit.get("name") or "").strip()
            if not char_id:
                continue
            # Prefer non-DIY unit if charId ever collides
            if char_id not in units_by_id or not unit.get("isDiySlot"):
                units_by_id[char_id] = unit
            if chess_id:
                chess_to_char[chess_id.casefold()] = char_id
            _register_official(unit_lookup, char_id, char_id)
            _register_official(unit_lookup, chess_id, char_id)
            _register_official(unit_lookup, name, char_id)

        # 2. Official bonds (bondId, name -> bondId)
        for bond in bundle.get("bonds") or []:
            bond_id = str(bond.get("bondId") or "").strip()
            name = str(bond.get("name") or "").strip()
            if not bond_id:
                continue
            bonds_by_id[bond_id] = bond
            _register_official(bond_lookup, bond_id, bond_id)
            _register_official(bond_lookup, name, bond_id)

        # 3. Official equips (trapId, name -> trapId)
        for equip in bundle.get("equips") or []:
            trap_id = str(equip.get("trapId") or "").strip()
            name = str(equip.get("name") or "").strip()
            if not trap_id:
                continue
            equips_by_id[trap_id] = equip
            _register_official(equip_lookup, trap_id, trap_id)
            _register_official(equip_lookup, name, trap_id)

        # 4. Official strategies (bandId, name -> bandId)
        for strat in bundle.get("strategies") or []:
            band_id = str(strat.get("bandId") or "").strip()
            name = str(strat.get("name") or "").strip()
            if not band_id:
                continue
            strategies_by_id[band_id] = strat
            _register_official(strategy_lookup, band_id, band_id)
            _register_official(strategy_lookup, name, band_id)

        # 5. Overlay slang aliases (strictly validated against official bundle entities)
        if isinstance(slang, dict):
            for alias, target in (slang.get("operators") or {}).items():
                if isinstance(alias, str) and isinstance(target, str):
                    _register_slang(unit_lookup, alias, target)
            for alias, target in (slang.get("bonds") or {}).items():
                if isinstance(alias, str) and isinstance(target, str):
                    _register_slang(bond_lookup, alias, target)
            for alias, target in (slang.get("equips") or {}).items():
                if isinstance(alias, str) and isinstance(target, str):
                    _register_slang(equip_lookup, alias, target)
            for alias, target in (slang.get("strategies") or {}).items():
                if isinstance(alias, str) and isinstance(target, str):
                    _register_slang(strategy_lookup, alias, target)

        return cls(
            units_by_id=units_by_id,
            bonds_by_id=bonds_by_id,
            equips_by_id=equips_by_id,
            strategies_by_id=strategies_by_id,
            unit_lookup=unit_lookup,
            bond_lookup=bond_lookup,
            equip_lookup=equip_lookup,
            strategy_lookup=strategy_lookup,
            chess_to_char=chess_to_char,
        )

    @staticmethod
    def _lookup(table: dict[str, str], raw: str | None) -> str | None:
        if raw is None or not isinstance(raw, str):
            return None
        k1 = _clean_key(raw)
        if not k1:
            return None
        if k1 in table:
            return table[k1]
        k2 = _strip_decorative(raw)
        if k2 and k2 in table:
            return table[k2]
        return None

    def normalize_unit(self, raw: str | None) -> str | None:
        """Resolve an operator name, charId, chessId, or slang alias to canonical `charId`."""
        return self._lookup(self._unit_lookup, raw)

    def normalize_bond(self, raw: str | None) -> str | None:
        """Resolve a bond name, bondId, or slang alias to canonical `bondId`."""
        return self._lookup(self._bond_lookup, raw)

    def normalize_equip(self, raw: str | None) -> str | None:
        """Resolve an equip name, trapId, or slang alias to canonical `trapId`."""
        return self._lookup(self._equip_lookup, raw)

    def normalize_strategy(self, raw: str | None) -> str | None:
        """Resolve a strategy name, bandId, or slang alias to canonical `bandId`."""
        return self._lookup(self._strategy_lookup, raw)

    def get_unit(self, char_id: str) -> dict[str, Any] | None:
        """Reverse-lookup a unit definition by canonical `charId` (or `chessId`)."""
        if not char_id:
            return None
        unit = self._units_by_id.get(char_id)
        if unit is not None:
            return unit
        mapped = self._chess_to_char.get(char_id.casefold())
        if mapped:
            return self._units_by_id.get(mapped)
        return None

    def get_bond(self, bond_id: str) -> dict[str, Any] | None:
        """Reverse-lookup a bond definition by canonical `bondId`."""
        return self._bonds_by_id.get(bond_id) if bond_id else None

    def get_equip(self, trap_id: str) -> dict[str, Any] | None:
        """Reverse-lookup an equip definition by canonical `trapId`."""
        return self._equips_by_id.get(trap_id) if trap_id else None

    def get_strategy(self, band_id: str) -> dict[str, Any] | None:
        """Reverse-lookup a strategy definition by canonical `bandId`."""
        return self._strategies_by_id.get(band_id) if band_id else None

    @property
    def units(self) -> dict[str, dict[str, Any]]:
        return self._units_by_id

    @property
    def bonds(self) -> dict[str, dict[str, Any]]:
        return self._bonds_by_id

    @property
    def equips(self) -> dict[str, dict[str, Any]]:
        return self._equips_by_id

    @property
    def strategies(self) -> dict[str, dict[str, Any]]:
        return self._strategies_by_id
