"""Tests for data/knowledge/heuristics.yaml validation and bundle embedding."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from weishu_pipeline.build_bundle import (
    VALID_HEURISTIC_CATEGORIES,
    load_and_validate_heuristics,
)
from weishu_pipeline.paths import DIST_DIR, HEURISTICS_PATH


def test_heuristics_yaml_compiled_and_embedded_with_valid_ids() -> None:
    assert HEURISTICS_PATH.exists(), f"Missing {HEURISTICS_PATH}"

    bundle_path = DIST_DIR / "bundle.json"
    assert bundle_path.exists(), f"Missing {bundle_path}"
    bundle = json.loads(bundle_path.read_text(encoding="utf-8"))

    heuristics = bundle.get("heuristics")
    assert isinstance(heuristics, list)
    assert len(heuristics) >= 15

    valid_char_ids = {u["charId"] for u in bundle["units"]} | {
        u["chessId"] for u in bundle["units"]
    }
    valid_bond_ids = {b["bondId"] for b in bundle["bonds"]}
    valid_archetype_ids = {a["archetypeId"] for a in bundle["archetypes"]}

    # Re-validate directly from YAML source to guarantee 0 invalid IDs
    reloaded = load_and_validate_heuristics(
        HEURISTICS_PATH,
        valid_char_ids=valid_char_ids,
        valid_bond_ids=valid_bond_ids,
        valid_archetype_ids=valid_archetype_ids,
    )
    assert len(reloaded) == len(heuristics)

    seen_categories = {h["category"] for h in heuristics}
    assert seen_categories == VALID_HEURISTIC_CATEGORIES

    ids = {h["id"] for h in heuristics}
    # Key user-cited heuristics must be present
    for expected_id in (
        "h_borrow_pepe_svash2_qiubai",
        "h_cross_lisa_aim_qiubai",
        "h_cross_saria_copy_taraxa_dusk",
        "h_borrow_heyak_universal_stacker",
        "h_cross_mon3tr_around8_cap",
        "h_anti_warfarin_keep_normal",
        "h_econ_visi_plugin",
        "h_econ_mira_plugin",
        "h_econ_invest_plugin",
        "h_anti_lee_first_bond_invest",
        "h_anti_transfer_keeps_first_bond",
        "h_anti_passenger_not_stacker",
    ):
        assert expected_id in ids, f"Missing expected heuristic: {expected_id}"


def test_load_and_validate_heuristics_rejects_unknown_ids(tmp_path: Path) -> None:
    valid_chars = {"char_4058_pepe"}
    valid_bonds = {"sargonShip"}
    valid_archs = {"siheyuan_sargon_skillful"}

    bad_unit_yaml = tmp_path / "bad_unit.yaml"
    bad_unit_yaml.write_text(
        """
heuristics:
  - id: bad_u
    category: borrowed_stacker
    title: Bad unit
    summary: Bad unit summary
    detail: Bad unit detail
    requiredAliveUnits: [char_9999_fake]
    requiredAliveBonds: []
    relatedUnitIds: []
    relatedBondIds: []
    applicableArchetypeIds: []
    stage: mid
    origin: manual
    verified: true
""",
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="unknown charId"):
        load_and_validate_heuristics(
            bad_unit_yaml,
            valid_char_ids=valid_chars,
            valid_bond_ids=valid_bonds,
            valid_archetype_ids=valid_archs,
        )

    bad_bond_yaml = tmp_path / "bad_bond.yaml"
    bad_bond_yaml.write_text(
        """
heuristics:
  - id: bad_b
    category: economy_plugin
    title: Bad bond
    summary: Bad bond summary
    detail: Bad bond detail
    requiredAliveUnits: []
    requiredAliveBonds: [fakeShip]
    relatedUnitIds: []
    relatedBondIds: []
    applicableArchetypeIds: []
    stage: early
    origin: manual
    verified: true
""",
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="unknown bondId"):
        load_and_validate_heuristics(
            bad_bond_yaml,
            valid_char_ids=valid_chars,
            valid_bond_ids=valid_bonds,
            valid_archetype_ids=valid_archs,
        )

    bad_arch_yaml = tmp_path / "bad_arch.yaml"
    bad_arch_yaml.write_text(
        """
heuristics:
  - id: bad_a
    category: pivot_rule
    title: Bad arch
    summary: Bad arch summary
    detail: Bad arch detail
    requiredAliveUnits: []
    requiredAliveBonds: []
    relatedUnitIds: []
    relatedBondIds: []
    applicableArchetypeIds: [nonexistent_archetype]
    stage: any
    origin: manual
    verified: true
""",
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="unknown archetypeId"):
        load_and_validate_heuristics(
            bad_arch_yaml,
            valid_char_ids=valid_chars,
            valid_bond_ids=valid_bonds,
            valid_archetype_ids=valid_archs,
        )
