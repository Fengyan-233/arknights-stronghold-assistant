"""Deterministic Stronghold Protocol unit mechanics truth table & conflict auditor.

Reads official `bundle.json` (and optionally `stronghold_raw.json`) to classify every
real operator's garrisons, generate `data/knowledge/unit_mechanics_truth.md`, and audit
ArchetypeCards & TacticalHeuristics for mechanics contradictions, invalid amplifier
targets, wrong directions/bench placements, and non-bond-only archetype titles.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

# Key operator charIds for deterministic compatibility rules
CHAR_SVASH2 = "char_1045_svash2"    # 凛御银灰: cap_mult self + front_1 [kjeragShip, skillfulShip]
CHAR_PEPE = "char_4058_pepe"        # 佩佩: bond_self (self) + bond_allinrange (back_1), dual 1/9 -> 2/18
CHAR_QIUBAI = "char_4082_qiubai"    # 仇白: ON_GAIN only (<获得时> 炎/灵巧 +6/+12), NO continuous cap
CHAR_WARFARIN = "char_171_bldsk"    # 华法琳: grant_garrison front_1 (1/7 -> 2/14 battle skill stack)
CHAR_AMIYA = "char_002_amiya"       # 阿米娅: extra_stack_pierce front_1 (+1/+2 battle continuous only)
CHAR_MON3TR = "char_4179_monstr"    # Mon3tr: cap_mult around_8 (+30%/+60% battle continuous only)
CHAR_VVANA = "char_4098_vvana"      # 薇薇安娜: cap_add global_same_bond (+7/+14 battle continuous only)
CHAR_SARIA = "char_202_demkni"      # 塞雷娅: copies front_1 PREP_END (<休整期结束时>) trait, on-board only
CHAR_LISA = "char_358_lisa"         # 铃兰: triggers front_1 (normal) / front_2 (elite) ON_GAIN (<获得时>), on-board only
CHAR_LAPPLAND2 = "char_1038_whitw2" # 荒芜拉普兰德: normal battle_cont, elite grant_garrison ally_all [siracusaShip]

CAP_MODIFIER_IDS = frozenset({CHAR_SVASH2, CHAR_MON3TR, CHAR_VVANA})
GRANT_BATTLE_STACKER_IDS = frozenset({CHAR_WARFARIN, CHAR_LAPPLAND2})

# Units whose directional garrison specifically acts on front_1 / back_1 / around_8
_FRONT1_GARRISON_UNITS = frozenset(
    {
        CHAR_SVASH2,
        CHAR_WARFARIN,
        CHAR_AMIYA,
        CHAR_SARIA,
        CHAR_LISA,
        "char_332_archet",  # 空弦: <进入休整期时> self + front_1
        "char_4147_mitm",   # 渡桥: <休整期结束时> self + front_1
        "char_4232_hbound", # 旅骨: <休整期结束时> self + front_1
        "char_485_pallas",  # 帕拉斯: <休整期结束时> self + front_1
        "char_4139_papyrs", # 莎草: front_1 SP +2/+4
    }
)
_BACK1_GARRISON_UNITS = frozenset(
    {
        CHAR_PEPE,          # 佩佩: bond_allinrange back_1
        "char_488_buildr",  # 青枳: <进入休整期时> self + back_1
    }
)

_CURATED_SUBJECT_NOTES: dict[str, str] = {
    CHAR_PEPE: (
        "双独立战斗上限主体：自身(self)与身后一格(back_1)各白1/9、金2/18。"
        "佩佩是back_1的叠层执行主体，凛御银灰/Mon3tr/阿米娅应直接对准佩佩，"
        "把需猛叠层的核心(如仇白)放佩佩身后一格即可放大双上限同步猛叠。"
    ),
    CHAR_QIUBAI: (
        "原生仅<获得时>单次叠层(炎/灵巧+6/+12)，无任何战斗持续叠层上限！"
        "凛御银灰/Mon3tr/阿米娅直接对原生仇白完全无效；必须先由华法琳(front_1)赋予战斗叠层特质，"
        "或让仇白站佩佩身后(由银灰放大佩佩上限)。可被铃兰每回合复读<获得时>。"
    ),
    CHAR_SVASH2: (
        "战斗上限乘区：自身及身前一格(self, front_1)的【谢拉格】【灵巧】干员每场战斗叠层上限+75%/精锐+150%。"
        "严禁直接对无持续上限的原生仇白/雪猎使用！有佩佩时对准佩佩(仇白站佩佩身后)；"
        "无佩佩时须先用华法琳赋特质给仇白，再由银灰对准带华法琳特质的仇白。"
    ),
    CHAR_WARFARIN: (
        "战斗开始时赋予身前一格(front_1)干员持续叠层特质：开技能使自身已激活盟约+1(上限7)/精锐+2(上限14)。"
        "是让无持续叠层特质的干员(如仇白/薇薇安娜/雪猎)吃满银灰/Mon3tr/阿米娅增幅的唯一核心前置；"
        "配阿米娅时白华法琳(1/7)触发次数翻倍常优于金华法琳(2/14)，严禁盲目合金。"
    ),
    CHAR_AMIYA: (
        "战斗穿上限加算：身前一格(front_1)干员在战斗中每次提升盟约层数额外+1/精锐+2且无视上限。"
        "仅对战斗持续叠层手(或带华法琳赋予特质的干员)生效，对休整期/获得时干员(如引星棘刺/旅骨/涤火杰西卡/原生仇白)无效。"
    ),
    CHAR_MON3TR: (
        "协防干员绝对免疫Ban；周围八格(around_8)干员每场战斗叠层上限+30%/精锐+60%。"
        "仅作用于带战斗上限(baseCap>0)的持续叠层手或带华法琳特质的干员，对休整期/获得时特质无效。"
    ),
    CHAR_VVANA: (
        "全图同盟约(莱塔尼亚/卡西米尔/奥术)其他干员战斗叠层上限+7/精锐+14(global_same_bond)。"
        "原生自身无叠层特质，需先由华法琳(front_1)赋予开技叠层特质才可吃阿米娅/Mon3tr；塞雷娅无法复制薇薇安娜。"
    ),
    CHAR_SARIA: (
        "协防干员绝对免疫Ban；须部署上场，复制身前一格(front_1)干员的<休整期结束时>特质"
        "(如风絮/夕/引星棘刺/棘刺/涤火杰西卡/W/可露希尔/迷迭香/隐德来希/帕拉斯/安洁莉娜/折光/魔王/老鲤等)。"
        "对<进入休整期时>(铃兰/空弦/青枳)、<获得时>(仇白/雪猎)及<战斗中>干员(幽灵鲨/风丸/初雪/薇薇安娜)均无效！"
    ),
    CHAR_LISA: (
        "须部署上场；<进入休整期时>白卡触发身前一格(front_1)、精锐触发身前两格(front_1+front_2)其他干员的<获得时>类效果"
        "(如仇白/黍/雪猎/忍冬/逻各斯/锡人/诗怀雅/奥斯塔/车尔尼/耶拉/缪尔赛思等)，不限阵营。"
        "因自身为<进入休整期时>而非<休整期结束时>，塞雷娅无法复制铃兰。"
    ),
    CHAR_LAPPLAND2: (
        "白卡战斗击倒仅叠自身【叙拉古】+2(上限20)；精锐升级为grant_garrison，赋予全体【叙拉古】干员(ally_all)击倒叠+4(上限40)。"
    ),
    "char_4027_heyak": "通用战斗开技叠层手：开技能自身已激活盟约+4(上限8)/精锐+8(上限16)，吃上限乘区与阿米娅。",
    "char_472_pasngr": "非叠层手！<进入休整期时>产1/2件盟约之币或萨尔贡浓茶，小概率出拟态物质。",
    "char_322_lmlee": "第一盟约是【投资人】而非【炎】！<休整期结束时>下回合+1/+2资金(整备区也生效)，也可被塞雷娅上场复制。",
    "char_332_archet": "<进入休整期时>使自身及身前一格(self, front_1)已激活盟约+3/+6；非战斗叠层、非休整期结束，塞雷娅不可复制。",
    "char_488_buildr": "<进入休整期时>使自身及身后一格(self, back_1)已激活盟约+3/+6；非休整期结束，塞雷娅不可复制。",
    "char_4232_hbound": "<休整期结束时>使自身及身前一格(self, front_1)已激活盟约叠加等同其售出价格(精锐2倍)的层数；自身售价不随层数增长，应对准高售价干员(温蒂/海沫/宴/高阶精锐)。可被塞雷娅复制。",
    "char_4165_ctrail": "必须在场战斗开技能叠自身已激活盟约+3(上限6)/精锐+6(上限12)，整备区不生效！可吃银灰/Mon3tr/阿米娅。",
    "char_1031_slent2": "须部署上场，<休整期结束时>使整备区每名干员已激活盟约+1/+2(自身不在整备区生效)，可被塞雷娅复制。",
    "char_346_aosta": "<获得时>获得1~3次免费刷新(触发2次升级)，不叠加叙拉古层数！可被铃兰复读白嫖免费刷新。",
    "char_4228_closur": "<休整期结束时>本回合每获得1名干员使【投资人】+2(上限16)/精锐+4(上限32)，叠的是投资人层数而非直接产钱，可被塞雷娅复制。",
    "char_4066_highmo": "<休整期结束时>自身售出价格+1(至多4)/精锐+2(至多8)，按回合自涨而非随盟约层数增长，可喂旅骨并被塞雷娅复制。",
    "char_400_weedy": "固定售出价格3/精锐6(不随盟约层数增长)，供旅骨(front_1)或棘刺吃高售价叠层。",
    "char_4222_taraxa": "<休整期结束时>本回合每获得1名干员使【炎】【聚合】+2(上限16)/精锐+4(上限32)，塞雷娅最佳复制目标之一。",
    "char_2015_dusk": "<休整期结束时>本回合每获得1名干员使【炎】【奥术】+2(上限24)/精锐+4(上限48)，塞雷娅最佳复制目标之一。",
    "char_1034_jesca2": "<休整期结束时>场上每有1名持装干员使【维多利亚】【坚守】+2/+4，无战斗上限(不吃Mon3tr/阿米娅除非华法琳赋特质)，塞雷娅最佳复制目标。",
    "char_1039_thorn2": "<休整期结束时>使【伊比利亚】【迅捷】+16/+32，无战斗上限(不吃Mon3tr/阿米娅除非华法琳赋特质)，塞雷娅最佳复制目标。",
    "char_4211_snhunt": "<获得时>【谢拉格】【精准】+4/+8(单次叠加，无战斗持续上限)；不吃银灰/Mon3tr/阿米娅除非华法琳赋特质，可被铃兰复读。",
    "char_4244_tocka": "战斗击倒双上限：攻击范围内击倒叠【乌萨斯】+1(上限16)/【迅捷】+1(上限8)，精锐翻倍；默认3技能，局外需手切2技能。吃Mon3tr/阿米娅。",
}


@dataclass(frozen=True)
class UnitMechanicsTruth:
    char_id: str
    name: str
    tier: int
    bond_ids: tuple[str, ...]
    first_bond_id: str
    trigger_timing: str
    all_trigger_timings: tuple[str, ...]
    can_receive_cap_mult: bool
    can_be_copied_by_saria: bool
    can_be_triggered_by_lisa: bool
    can_receive_amiya_pierce: bool
    works_on_bench: bool
    direction_masks: tuple[str, ...]
    normal_base_caps: tuple[float, ...]
    elite_base_caps: tuple[float, ...]
    filter_bond_ids: tuple[str, ...]
    stacking_subject_note: str
    normal_descs: tuple[str, ...] = field(default_factory=tuple)
    elite_descs: tuple[str, ...] = field(default_factory=tuple)

    def to_dict(self) -> dict[str, Any]:
        return {
            "charId": self.char_id,
            "name": self.name,
            "tier": self.tier,
            "bondIds": list(self.bond_ids),
            "firstBondId": self.first_bond_id,
            "triggerTiming": self.trigger_timing,
            "allTriggerTimings": list(self.all_trigger_timings),
            "canReceiveCapMult": self.can_receive_cap_mult,
            "canBeCopiedBySaria": self.can_be_copied_by_saria,
            "canBeTriggeredByLisa": self.can_be_triggered_by_lisa,
            "canReceiveAmiyaPierce": self.can_receive_amiya_pierce,
            "worksOnBench": self.works_on_bench,
            "directionMasks": list(self.direction_masks),
            "normalBaseCaps": list(self.normal_base_caps),
            "eliteBaseCaps": list(self.elite_base_caps),
            "filterBondIds": list(self.filter_bond_ids),
            "stackingSubjectNote": self.stacking_subject_note,
        }


def _classify_garrison_timing(g: dict[str, Any]) -> str:
    kind = str(g.get("kind") or "other")
    ev = str(g.get("eventTypeDesc") or "")
    desc = str(g.get("descRendered") or "")
    base_cap = float(g.get("baseCap") or 0.0)

    if kind == "grant_garrison":
        return "GRANT"
    if kind in ("cap_mult", "cap_add"):
        return "CAP_MOD"
    if kind == "extra_stack_pierce":
        return "EXTRA_PIERCE"
    if kind in ("bond_self", "bond_by_id", "bond_allinrange"):
        if base_cap > 0 or "<战斗中>" in desc:
            return "BATTLE_CONTINUOUS"
        if "<休整期结束时>" in desc:
            return "PREP_END"
        if "<获得时>" in desc:
            return "ON_GAIN"
        return "OTHER"

    # kind == "other"
    if "<获得时>" in desc and ev == "单次叠加":
        return "ON_GAIN"
    if "<休整期结束时>" in desc and ev == "持续叠加":
        return "PREP_END"
    if ev == "整备能力":
        return "ECON"
    if "<战斗中>" in desc and ev == "持续叠加" and base_cap > 0:
        return "BATTLE_CONTINUOUS"
    return "OTHER"


def _synthesize_subject_note(
    unit: dict[str, Any],
    *,
    trigger_timing: str,
    can_receive_cap_mult: bool,
    can_be_copied_by_saria: bool,
    can_be_triggered_by_lisa: bool,
    direction_masks: list[str],
    normal_descs: list[str],
) -> str:
    cid = str(unit.get("charId") or "")
    if cid in _CURATED_SUBJECT_NOTES:
        return _CURATED_SUBJECT_NOTES[cid]

    parts: list[str] = []
    if normal_descs:
        compact = "；".join(d.replace("\n", " ").strip() for d in normal_descs if d.strip())
        if len(compact) > 72:
            compact = compact[:71] + "…"
        parts.append(compact)

    flags: list[str] = []
    if can_receive_cap_mult:
        flags.append("吃战斗上限乘区与阿米娅")
    elif trigger_timing in ("ON_GAIN", "PREP_END", "ECON", "OTHER"):
        flags.append("无战斗持续上限(需华法琳赋特质方可吃上限乘区/阿米娅)")
    if can_be_copied_by_saria:
        flags.append("可被塞雷娅复制")
    if can_be_triggered_by_lisa:
        flags.append("可被铃兰复读获得时")
    if any(d in direction_masks for d in ("front_1", "back_1", "around_8", "global_same_bond", "ally_all")):
        non_self = [d for d in direction_masks if d != "self"]
        if non_self:
            flags.append(f"作用范围:{'/'.join(non_self)}")

    if flags:
        parts.append("【" + "；".join(flags) + "】")
    return " ".join(parts) if parts else "无特殊叠层交互"


def classify_unit_mechanics(unit: dict[str, Any]) -> UnitMechanicsTruth:
    """Deterministically classify a single real operator from `bundle.json`."""
    cid = str(unit.get("charId") or "")
    name = str(unit.get("name") or cid)
    tier = int(unit.get("tier") or 0)
    bond_ids = tuple(str(b) for b in (unit.get("bondIds") or []))
    first_bond_id = str(unit.get("firstBondId") or (bond_ids[0] if bond_ids else ""))

    garrisons = unit.get("garrisons") or {}
    normal_gs = [g for g in (garrisons.get("normal") or []) if isinstance(g, dict)]
    elite_gs = [g for g in (garrisons.get("elite") or []) if isinstance(g, dict)]
    all_gs = normal_gs + elite_gs

    normal_timings = [_classify_garrison_timing(g) for g in normal_gs]
    all_timings_ordered: list[str] = []
    for g in all_gs:
        t = _classify_garrison_timing(g)
        if t not in all_timings_ordered:
            all_timings_ordered.append(t)

    # Primary timing follows deterministic precedence on normal garrisons first
    precedence = (
        "CAP_MOD",
        "EXTRA_PIERCE",
        "GRANT",
        "BATTLE_CONTINUOUS",
        "PREP_END",
        "ON_GAIN",
        "ECON",
        "OTHER",
    )
    primary_timing = "OTHER"
    for candidate in precedence:
        if candidate in normal_timings:
            primary_timing = candidate
            break
    if primary_timing == "OTHER" and all_timings_ordered:
        for candidate in precedence:
            if candidate in all_timings_ordered:
                primary_timing = candidate
                break

    normal_caps = tuple(
        float(g["baseCap"])
        for g in normal_gs
        if g.get("kind") in ("bond_self", "bond_by_id", "bond_allinrange")
        and float(g.get("baseCap") or 0.0) > 0
    )
    elite_caps = tuple(
        float(g["baseCap"])
        for g in elite_gs
        if g.get("kind") in ("bond_self", "bond_by_id", "bond_allinrange")
        and float(g.get("baseCap") or 0.0) > 0
    )

    can_receive_cap_mult = bool(normal_caps or elite_caps)
    can_receive_amiya_pierce = can_receive_cap_mult

    can_be_copied_by_saria = cid != CHAR_SARIA and any(
        "<休整期结束时>" in str(g.get("descRendered") or "") for g in all_gs
    )
    can_be_triggered_by_lisa = cid != CHAR_LISA and any(
        "<获得时>" in str(g.get("descRendered") or "") for g in all_gs
    )
    works_on_bench = any(
        "整备区也生效" in str(g.get("descRendered") or "") for g in all_gs
    )

    dir_masks: list[str] = []
    filter_bonds: list[str] = []
    for g in all_gs:
        for d in g.get("directionMasks") or []:
            ds = str(d)
            if ds not in dir_masks:
                dir_masks.append(ds)
        for fb in g.get("filterBondIds") or []:
            fbs = str(fb)
            if fbs not in filter_bonds:
                filter_bonds.append(fbs)

    # Deduplicate normal descriptions preserving order
    normal_descs: list[str] = []
    for g in normal_gs:
        d = str(g.get("descRendered") or "").strip()
        if d and d not in normal_descs:
            normal_descs.append(d)
    elite_descs: list[str] = []
    for g in elite_gs:
        d = str(g.get("descRendered") or "").strip()
        if d and d not in elite_descs:
            elite_descs.append(d)

    note = _synthesize_subject_note(
        unit,
        trigger_timing=primary_timing,
        can_receive_cap_mult=can_receive_cap_mult,
        can_be_copied_by_saria=can_be_copied_by_saria,
        can_be_triggered_by_lisa=can_be_triggered_by_lisa,
        direction_masks=dir_masks,
        normal_descs=normal_descs,
    )

    return UnitMechanicsTruth(
        char_id=cid,
        name=name,
        tier=tier,
        bond_ids=bond_ids,
        first_bond_id=first_bond_id,
        trigger_timing=primary_timing,
        all_trigger_timings=tuple(all_timings_ordered or ["OTHER"]),
        can_receive_cap_mult=can_receive_cap_mult,
        can_be_copied_by_saria=can_be_copied_by_saria,
        can_be_triggered_by_lisa=can_be_triggered_by_lisa,
        can_receive_amiya_pierce=can_receive_amiya_pierce,
        works_on_bench=works_on_bench,
        direction_masks=tuple(dir_masks or ["self"]),
        normal_base_caps=normal_caps,
        elite_base_caps=elite_caps,
        filter_bond_ids=tuple(filter_bonds),
        stacking_subject_note=note,
        normal_descs=tuple(normal_descs),
        elite_descs=tuple(elite_descs),
    )


def build_unit_mechanics_index(bundle: dict[str, Any]) -> dict[str, UnitMechanicsTruth]:
    """Return `{charId: UnitMechanicsTruth}` for all real (non-DIY) operators in `bundle`."""
    index: dict[str, UnitMechanicsTruth] = {}
    for u in bundle.get("units") or []:
        if not isinstance(u, dict) or u.get("isDiySlot"):
            continue
        truth = classify_unit_mechanics(u)
        index[truth.char_id] = truth
    return index


def build_compact_mechanics_prompt_snippet(bundle: dict[str, Any]) -> str:
    """Compact high-signal operator truth block for LLM L2 prompt injection."""
    index = build_unit_mechanics_index(bundle)
    bond_name = {
        str(b["bondId"]): str(b["name"])
        for b in (bundle.get("bonds") or [])
        if isinstance(b, dict) and b.get("bondId")
    }
    key_ids = [
        CHAR_PEPE,
        CHAR_QIUBAI,
        CHAR_SVASH2,
        CHAR_WARFARIN,
        CHAR_AMIYA,
        CHAR_MON3TR,
        CHAR_VVANA,
        CHAR_SARIA,
        CHAR_LISA,
        CHAR_LAPPLAND2,
        "char_4027_heyak",
        "char_472_pasngr",
        "char_322_lmlee",
        "char_4222_taraxa",
        "char_2015_dusk",
        "char_1034_jesca2",
        "char_1039_thorn2",
        "char_4232_hbound",
        "char_4165_ctrail",
        "char_1031_slent2",
        "char_332_archet",
        "char_488_buildr",
        "char_346_aosta",
        "char_4228_closur",
        "char_4211_snhunt",
        "char_4244_tocka",
    ]
    lines: list[str] = [
        "=== 关键干员机制真值（严禁违反以下确定性规则）===",
        "- 铁律1（上限乘区/穿上限适用条件）：凛御银灰(self+front_1 谢/灵)、Mon3tr(around_8)、薇薇安娜(global_same_bond)、阿米娅(front_1)仅作用于【战斗持续叠层(canReceiveCapMult=True)】或【已由华法琳(front_1)赋予战斗叠层特质】的干员！对原生仇白/雪猎(仅ON_GAIN)或涤火杰西卡/引星棘刺/旅骨/风絮(仅PREP_END)直接对位完全无效！",
        "- 铁律2（凛御银灰↔佩佩↔仇白↔华法琳）：佩佩是back_1叠层执行主体，有佩佩时凛御银灰对准佩佩（仇白站佩佩身后）即可放大双上限；若要让凛御银灰直接对准仇白，必须同时有华法琳(front_1)先赋予仇白持续叠层特质！",
        "- 铁律3（塞雷娅复制范围）：塞雷娅须部署上场，仅复制身前一格(front_1)的<休整期结束时>(canBeCopiedBySaria=True)特质；对<进入休整期时>(铃兰/空弦/青枳)、<获得时>(仇白/雪猎)及<战斗中>(幽灵鲨/风丸/初雪/薇薇安娜)均无效！",
        "- 铁律4（铃兰复读范围）：铃兰须部署上场，<进入休整期时>白卡触发身前1格、精锐触发身前2格其他干员的<获得时>效果(canBeTriggeredByLisa=True)。",
        "- 铁律5（纯盟约标题）：archetype_draft.title 必须仅由参与盟约的标准官方名以 ` · ` 拼接（如 `炎 · 谢拉格 · 灵巧`），严禁任何修饰词、黑话或干员名！",
    ]
    for cid in key_ids:
        t = index.get(cid)
        if t is None:
            continue
        bonds_str = "/".join(bond_name.get(b, b) for b in t.bond_ids)
        lines.append(
            f"- {t.name}({t.char_id}, T{t.tier}, {bonds_str}, 首={bond_name.get(t.first_bond_id, t.first_bond_id)}): "
            f"timing={t.trigger_timing}, dir={list(t.direction_masks)}, "
            f"capMult={t.can_receive_cap_mult}, saria={t.can_be_copied_by_saria}, "
            f"lisa={t.can_be_triggered_by_lisa}, amiya={t.can_receive_amiya_pierce} | {t.stacking_subject_note}"
        )
    return "\n".join(lines)


def generate_unit_mechanics_truth_md(bundle: dict[str, Any]) -> str:
    """Render `data/knowledge/unit_mechanics_truth.md` from official `bundle.json`."""
    index = build_unit_mechanics_index(bundle)
    bond_name = {
        str(b["bondId"]): str(b["name"])
        for b in (bundle.get("bonds") or [])
        if isinstance(b, dict) and b.get("bondId")
    }
    manifest = bundle.get("manifest") or {}
    patch_ver = manifest.get("patchVersion") or "V3_1_1"
    season_id = manifest.get("seasonId") or "act3autochess"

    units_sorted = sorted(index.values(), key=lambda x: (x.tier, x.char_id))
    cap_cnt = sum(1 for u in units_sorted if u.can_receive_cap_mult)
    saria_cnt = sum(1 for u in units_sorted if u.can_be_copied_by_saria)
    lisa_cnt = sum(1 for u in units_sorted if u.can_be_triggered_by_lisa)

    lines: list[str] = [
        f"# 卫戍协议·规程 干员机制真值表（{season_id} / {patch_ver}）",
        "",
        "> 本文件由 `pipeline/src/weishu_pipeline/mechanics_truth.py` 从 `data/dist/bundle.json` 确定性生成，"
        f"覆盖全部 **{len(units_sorted)}** 名真实干员（战斗可吃上限乘区 **{cap_cnt}** 名 / 塞雷娅可复制 **{saria_cnt}** 名 / 铃兰可复读获得时 **{lisa_cnt}** 名）。",
        "> 任何 Agent、Skill、LLM 抽取或人工撰稿在涉及站位拓扑与叠层增幅前，**必须以本表为准，严禁凭记忆脑补**。",
        "",
        "## 1. 核心增幅与触发兼容性铁律",
        "",
        "1. **凛御银灰 ↔ 佩佩 ↔ 仇白 ↔ 华法琳铁律**：",
        "   - **仇白 (`char_4082_qiubai`)** 原生只有 `<获得时>【炎】【灵巧】层数+6/+12`（`ON_GAIN` 单次叠加），**没有任何战斗持续叠层上限 (`canReceiveCapMult=False`)**！",
        "   - 因此把 **凛御银灰 (`char_1045_svash2`)** 直接对准原生仇白**完全无效**！",
        "   - **正确解法 A（佩佩主体轴）**：让凛御银灰对准 **佩佩 (`char_4058_pepe`)**，**仇白站佩佩身后一格 (`back_1`)**。佩佩自身与 `back_1` 均由佩佩的战斗持续特质（白 1/9+1/9、金 2/18+2/18）执行，吃满银灰 +75%/+150% 上限乘区后同时为佩佩与仇白海量叠炎+灵巧！",
        "   - **正确解法 B（无佩佩纯炎谢）**：必须先由 **华法琳 (`char_171_bldsk`, `grant_garrison`, `front_1`)** 赋予仇白战斗持续叠层特质（白 1/7、金 2/14，配阿米娅严禁盲目合金），凛御银灰 / Mon3tr / 阿米娅再对准**带华法琳特质的仇白**方可生效！",
        "2. **战斗上限乘区 / 穿上限（凛御银灰 / Mon3tr / 薇薇安娜 / 阿米娅）适用红线**：",
        "   - 仅对 `canReceiveCapMult=True`（战斗期 `baseCap > 0`）或已获得 **华法琳** `grant_garrison` 的干员生效。",
        "   - 对纯 `<休整期结束时>` 干员（引星棘刺、涤火杰西卡、旅骨、风絮、夕、W、迷迭香、隐德来希、帕拉斯）或纯 `<获得时>` 干员（原生仇白、雪猎、忍冬、黍）直接对位**无效**！",
        "3. **塞雷娅 (`char_202_demkni`) 复制红线**：",
        "   - 协防干员绝对免疫 Ban，但**必须部署在场上**（整备区不生效），且仅复制身前一格 (`front_1`) 的 **`<休整期结束时>` (`canBeCopiedBySaria=True`)** 特质。",
        "   - 对 `<进入休整期时>`（铃兰、空弦、青枳）、`<获得时>`（仇白、雪猎）及 `<战斗中>` 干员（幽灵鲨、风丸、初雪、薇薇安娜）**完全无效**！",
        "4. **铃兰 (`char_358_lisa`) 复读红线**：",
        "   - **必须部署在场上**（整备区不生效），`<进入休整期时>` **白卡触发身前 1 格 (`front_1`)**、**精锐触发身前 2 格 (`front_1 + front_2`)** 其他干员的 `<获得时>` (`canBeTriggeredByLisa=True`) 效果，不限阵营。",
        "5. **常见误解勘误**：",
        "   - **云迹 (`char_4165_ctrail`)**：必须在场战斗开技能叠层（白 3/6、金 6/12），**整备区不生效**。",
        "   - **淬羽赫默 (`char_1031_slent2`)**：必须部署上场，`<休整期结束时>` 给整备区每名干员已激活盟约 +1/+2（可被塞雷娅复制）。",
        "   - **奥斯塔 (`char_346_aosta`)**：`<获得时>` 给 1~3 次**免费刷新**，不叠叙拉古层数。",
        "   - **旅骨 (`char_4232_hbound`) / 海沫 (`char_4066_highmo`) / 温蒂 (`char_400_weedy`)**：三者售价均**不随盟约层数增长**；温蒂固定售价 3/6、海沫休整结束自涨售价至 4/8、旅骨休整结束按自身及身前一格售价 1/2 倍叠层。",
        "   - **可露希尔 (`char_4228_closur`)**：`<休整期结束时>` 按本回合获得干员数叠加 **【投资人】层数**（+2/16、精锐 +4/32），并非直接产资金。",
        "   - **异客 (`char_472_pasngr`)**：非叠层手，`<进入休整期时>` 产盟约之币/萨尔贡浓茶（小概率拟态物质）。",
        "   - **老鲤 (`char_322_lmlee`)**：第一盟约是 **`investShip`（投资人）** 而非炎，严禁当炎系检索锚点；转职装备亦永不改变 `firstBondId`。",
        "",
        "## 2. 核心增幅器与高频纠错干员速查",
        "",
        "| 干员 | charId | 阶 | 盟约（首=检索锚点） | 触发时机 | 吃上限乘区 | 塞雷娅复制 | 铃兰复读 | 阿米娅穿上限 | 方向与主体规则 |",
        "| :--- | :--- | :-: | :--- | :--- | :-: | :-: | :-: | :-: | :--- |",
    ]

    key_ids = [
        CHAR_PEPE,
        CHAR_QIUBAI,
        CHAR_SVASH2,
        CHAR_WARFARIN,
        CHAR_AMIYA,
        CHAR_MON3TR,
        CHAR_VVANA,
        CHAR_SARIA,
        CHAR_LISA,
        CHAR_LAPPLAND2,
        "char_4027_heyak",
        "char_472_pasngr",
        "char_322_lmlee",
        "char_4222_taraxa",
        "char_2015_dusk",
        "char_1034_jesca2",
        "char_1039_thorn2",
        "char_4232_hbound",
        "char_4165_ctrail",
        "char_1031_slent2",
        "char_332_archet",
        "char_488_buildr",
        "char_346_aosta",
        "char_4228_closur",
        "char_4066_highmo",
        "char_400_weedy",
        "char_4211_snhunt",
        "char_4244_tocka",
    ]

    def _yn(flag: bool) -> str:
        return "✓" if flag else "✗"

    def _fmt_row(u: UnitMechanicsTruth) -> str:
        bonds_fmt = " / ".join(
            f"**{bond_name.get(b, b)}**" if i == 0 else bond_name.get(b, b)
            for i, b in enumerate(u.bond_ids)
        )
        note_clean = u.stacking_subject_note.replace("|", "\\|").replace("\n", " ")
        return (
            f"| {u.name} | `{u.char_id}` | T{u.tier} | {bonds_fmt} | `{u.trigger_timing}` "
            f"| {_yn(u.can_receive_cap_mult)} | {_yn(u.can_be_copied_by_saria)} "
            f"| {_yn(u.can_be_triggered_by_lisa)} | {_yn(u.can_receive_amiya_pierce)} "
            f"| {note_clean} |"
        )

    for cid in key_ids:
        u = index.get(cid)
        if u is not None:
            lines.append(_fmt_row(u))

    lines.extend(["", "## 3. 全量 144 名干员确定性机制真值表（按等阶）", ""])
    for tier in range(1, 7):
        tier_units = [u for u in units_sorted if u.tier == tier]
        if not tier_units:
            continue
        lines.extend(
            [
                f"### {tier} 阶干员（{len(tier_units)} 名）",
                "",
                "| 干员 | charId | 盟约（首=锚点） | timing | 方向 | 吃上限 | 塞雷娅 | 铃兰 | 阿米娅 | 整备生效 | 机制说明 |",
                "| :--- | :--- | :--- | :--- | :--- | :-: | :-: | :-: | :-: | :-: | :--- |",
            ]
        )
        for u in tier_units:
            bonds_fmt = "/".join(
                f"**{bond_name.get(b, b)}**" if i == 0 else bond_name.get(b, b)
                for i, b in enumerate(u.bond_ids)
            )
            dirs_fmt = ",".join(u.direction_masks)
            desc = (u.normal_descs[0] if u.normal_descs else u.stacking_subject_note).replace("|", "\\|").replace("\n", " ")
            lines.append(
                f"| {u.name} | `{u.char_id}` | {bonds_fmt} | `{u.trigger_timing}` | `{dirs_fmt}` "
                f"| {_yn(u.can_receive_cap_mult)} | {_yn(u.can_be_copied_by_saria)} "
                f"| {_yn(u.can_be_triggered_by_lisa)} | {_yn(u.can_receive_amiya_pierce)} "
                f"| {_yn(u.works_on_bench)} | {desc} |"
            )
        lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def write_unit_mechanics_truth_md(bundle: dict[str, Any], output_path: Path) -> Path:
    """Write `unit_mechanics_truth.md` to disk and return the path."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    content = generate_unit_mechanics_truth_md(bundle)
    output_path.write_text(content, encoding="utf-8")
    return output_path


def validate_pure_bond_title(title: str, valid_bond_names: set[str]) -> str | None:
    """Return an error message if `title` is not strictly valid bond names joined by ` · `, else None."""
    cleaned = (title or "").strip()
    if not cleaned:
        return "Empty archetype title."
    if "·" in cleaned and " · " not in cleaned:
        return f"Archetype title {cleaned!r} must join bond names strictly with ' · ' (spaces around dot)."
    parts = cleaned.split(" · ")
    if not parts:
        return f"Archetype title {cleaned!r} has no bond segments."
    seen: set[str] = set()
    for seg in parts:
        if seg != seg.strip() or not seg:
            return f"Archetype title {cleaned!r} has malformed spacing/empty bond segment."
        if seg not in valid_bond_names:
            return (
                f"Archetype title {cleaned!r} contains non-bond segment {seg!r}; "
                "titles must consist strictly of official bond names joined by ' · '."
            )
        if seg in seen:
            return f"Archetype title {cleaned!r} repeats bond name {seg!r}."
        seen.add(seg)
    return None


def audit_archetype_mechanics(
    card: dict[str, Any],
    bundle: dict[str, Any],
    truth_index: dict[str, UnitMechanicsTruth] | None = None,
) -> list[str]:
    """Audit a single ArchetypeCard dict and return a list of conflict error strings."""
    errors: list[str] = []
    index = truth_index if truth_index is not None else build_unit_mechanics_index(bundle)
    valid_unit_ids = set(index.keys())
    valid_bond_names = {
        str(b["name"])
        for b in (bundle.get("bonds") or [])
        if isinstance(b, dict) and b.get("name")
    }
    aid = str(card.get("archetypeId") or "<unknown>")

    # 1. Pure bond-only title check
    title_err = validate_pure_bond_title(str(card.get("title") or ""), valid_bond_names)
    if title_err:
        errors.append(f"[archetype:{aid}] TITLE_NOT_BOND_ONLY: {title_err}")

    # Collect units granted battle continuous garrisons in this archetype setup
    stk = card.get("stackingEngine") or {}
    topology = stk.get("positionTopology") or []
    pe_ceiling = (card.get("practicalEval") or {}).get("ceiling") or {}
    pe_amps = pe_ceiling.get("supportAmplifiers") or []
    transfers = (card.get("transferAndRetrieval") or {}).get("transfers") or []
    transfer_terms = (card.get("terminalBreakdown") or {}).get("transferTerminals") or []

    # Map charId -> set of transferred bondIds
    unit_extra_bonds: dict[str, set[str]] = {}
    for tr in transfers:
        if isinstance(tr, dict) and tr.get("carrierCharId") and tr.get("targetBondId"):
            unit_extra_bonds.setdefault(str(tr["carrierCharId"]), set()).add(str(tr["targetBondId"]))
    for tr in transfer_terms:
        if isinstance(tr, dict) and tr.get("charId") and tr.get("targetBondId"):
            unit_extra_bonds.setdefault(str(tr["charId"]), set()).add(str(tr["targetBondId"]))

    # Units explicitly receiving 华法琳 grant_garrison in core positionTopology
    warfarin_granted_targets: set[str] = set()
    for pos in topology:
        if isinstance(pos, dict) and pos.get("fromCharId") == CHAR_WARFARIN and pos.get("relation") == "front_of":
            if pos.get("toCharId"):
                warfarin_granted_targets.add(str(pos["toCharId"]))

    # Check if elite 荒芜拉普兰德 is a core/native stacker (grants siracusaShip battle continuous garrison)
    has_lappland2_grant = False
    for cu in stk.get("coreUnits") or []:
        if isinstance(cu, dict) and cu.get("charId") == CHAR_LAPPLAND2 and cu.get("preferRank") == "elite":
            has_lappland2_grant = True
    for ns in (card.get("stackingBreakdown") or {}).get("nativeStackers") or []:
        if isinstance(ns, dict) and ns.get("charId") == CHAR_LAPPLAND2 and ns.get("preferRank") == "elite":
            has_lappland2_grant = True

    def _has_battle_cap_in_setup(target_id: str) -> bool:
        t = index.get(target_id)
        if t is None:
            return False
        if t.can_receive_cap_mult:
            return True
        if target_id in warfarin_granted_targets:
            return True
        if has_lappland2_grant:
            eff_bonds = set(t.bond_ids) | unit_extra_bonds.get(target_id, set())
            if "siracusaShip" in eff_bonds:
                return True
        return False

    def _check_pair(source_id: str, target_id: str, relation: str | None, location: str) -> None:
        if source_id not in valid_unit_ids:
            errors.append(f"[archetype:{aid}] UNKNOWN_UNIT at {location}: from={source_id!r}")
            return
        if target_id not in valid_unit_ids:
            errors.append(f"[archetype:{aid}] UNKNOWN_UNIT at {location}: to={target_id!r}")
            return

        src = index[source_id]
        tgt = index[target_id]

        # Direction check when relation is specified
        if relation is not None:
            if source_id in _FRONT1_GARRISON_UNITS and relation != "front_of":
                errors.append(
                    f"[archetype:{aid}] INVALID_DIRECTION at {location}: "
                    f"{src.name}({source_id}) acts on front_1, expected relation='front_of', got {relation!r}."
                )
            elif source_id in _BACK1_GARRISON_UNITS and relation != "back_of":
                errors.append(
                    f"[archetype:{aid}] INVALID_DIRECTION at {location}: "
                    f"{src.name}({source_id}) acts on back_1, expected relation='back_of', got {relation!r}."
                )
            elif source_id == CHAR_MON3TR and relation != "around_8":
                errors.append(
                    f"[archetype:{aid}] INVALID_DIRECTION at {location}: "
                    f"Mon3tr acts on around_8, expected relation='around_8', got {relation!r}."
                )
            elif (
                source_id not in _FRONT1_GARRISON_UNITS
                and source_id not in _BACK1_GARRISON_UNITS
                and relation in ("front_of", "back_of")
                and src.direction_masks == ("self",)
            ):
                errors.append(
                    f"[archetype:{aid}] INVALID_DIRECTION at {location}: "
                    f"{src.name}({source_id}) has only directionMasks=['self'] and no {relation} garrison targeting {tgt.name}."
                )

        # cap_mult / cap_add compatibility
        if source_id in CAP_MODIFIER_IDS:
            if not _has_battle_cap_in_setup(target_id):
                errors.append(
                    f"[archetype:{aid}] CAP_MULT_ON_NON_CONTINUOUS at {location}: "
                    f"{src.name}({source_id}) targets {tgt.name}({target_id}) whose triggerTiming={tgt.trigger_timing} "
                    f"has canReceiveCapMult=False and no grant_garrison (e.g. 华法琳) in setup."
                )
            if source_id == CHAR_SVASH2:
                eff_bonds = set(tgt.bond_ids) | unit_extra_bonds.get(target_id, set())
                if not (eff_bonds & {"kjeragShip", "skillfulShip"}):
                    errors.append(
                        f"[archetype:{aid}] SVASH2_BOND_MISMATCH at {location}: "
                        f"凛御银灰 only boosts 谢拉格/灵巧 units, but {tgt.name}({target_id}) has bonds={sorted(eff_bonds)}."
                    )

        # 塞雷娅 compatibility
        if source_id == CHAR_SARIA and not tgt.can_be_copied_by_saria:
            errors.append(
                f"[archetype:{aid}] SARIA_INVALID_TARGET at {location}: "
                f"塞雷娅 only copies PREP_END (<休整期结束时>) garrisons, but {tgt.name}({target_id}) "
                f"has triggerTiming={tgt.trigger_timing} (canBeCopiedBySaria=False)."
            )

        # 铃兰 compatibility
        if source_id == CHAR_LISA and not tgt.can_be_triggered_by_lisa:
            errors.append(
                f"[archetype:{aid}] LISA_INVALID_TARGET at {location}: "
                f"铃兰 only triggers ON_GAIN (<获得时>) garrisons, but {tgt.name}({target_id}) "
                f"has canBeTriggeredByLisa=False."
            )

        # 阿米娅 compatibility
        if source_id == CHAR_AMIYA and not _has_battle_cap_in_setup(target_id):
            errors.append(
                f"[archetype:{aid}] AMIYA_INVALID_TARGET at {location}: "
                f"阿米娅 only boosts battle continuous stacking, but {tgt.name}({target_id}) "
                f"has canReceiveAmiyaPierce=False and no grant_garrison (e.g. 华法琳) in setup."
            )

    # 2. Audit positionTopology
    for idx, pos in enumerate(topology):
        if not isinstance(pos, dict):
            continue
        _check_pair(
            str(pos.get("fromCharId") or ""),
            str(pos.get("toCharId") or ""),
            str(pos.get("relation") or ""),
            f"stackingEngine.positionTopology[{idx}]",
        )

    # 3. Audit practicalEval.ceiling.supportAmplifiers
    for idx, amp in enumerate(pe_amps):
        if not isinstance(amp, dict):
            continue
        src_id = str(amp.get("charId") or "")
        tgt_id = str(amp.get("targetCharId") or "")
        if src_id and tgt_id:
            _check_pair(src_id, tgt_id, None, f"practicalEval.ceiling.supportAmplifiers[{idx}]")

    # 4. Audit retrievalChains firstBondId anchors
    unit_raw_by_id = {
        str(u["charId"]): u for u in (bundle.get("units") or []) if isinstance(u, dict) and u.get("charId")
    }
    for idx, rc in enumerate((card.get("transferAndRetrieval") or {}).get("retrievalChains") or []):
        if not isinstance(rc, dict):
            continue
        anchor_id = str(rc.get("anchorCharId") or "")
        tool = str(rc.get("tool") or "")
        if anchor_id not in index:
            errors.append(f"[archetype:{aid}] UNKNOWN_UNIT at retrievalChains[{idx}]: anchor={anchor_id!r}")
            continue
        if tool in ("comm_device", "pager_module", "hr_record"):
            first_b = index[anchor_id].first_bond_id
            for t_idx, tid in enumerate(rc.get("targetCharIds") or []):
                tid_s = str(tid)
                if tid_s not in index:
                    errors.append(
                        f"[archetype:{aid}] UNKNOWN_UNIT at retrievalChains[{idx}].targetCharIds[{t_idx}]: {tid_s!r}"
                    )
                    continue
                if tid_s == anchor_id and tool == "comm_device":
                    continue
                if first_b not in index[tid_s].bond_ids:
                    errors.append(
                        f"[archetype:{aid}] WRONG_FIRST_BOND_ANCHOR at retrievalChains[{idx}]: "
                        f"anchor {index[anchor_id].name}({anchor_id}) firstBondId={first_b!r} "
                        f"not in target {index[tid_s].name}({tid_s}) bondIds={list(index[tid_s].bond_ids)}."
                    )
                tier_limit = int(rc.get("targetLevelL") or 6)
                if int(unit_raw_by_id.get(tid_s, {}).get("tier") or 99) > tier_limit:
                    errors.append(
                        f"[archetype:{aid}] INVALID_RETRIEVAL_TIER at retrievalChains[{idx}]: "
                        f"target {index[tid_s].name} tier > targetLevelL={tier_limit}."
                    )

    # 5. Audit onBench misplacements for board-only triggers (铃兰 / 塞雷娅)
    stage_drafting = card.get("stageDrafting") or {}
    for phase in ("midGame", "lateGame", "bossFight"):
        phase_obj = stage_drafting.get(phase) or {}
        for idx, slot in enumerate(phase_obj.get("onBench") or []):
            if not isinstance(slot, dict):
                continue
            cid = str(slot.get("charId") or "")
            note = str(slot.get("note") or "")
            if cid == CHAR_LISA and any(k in note for k in ("复读", "触发", "白嫖")):
                if not any(k in note for k in ("留胚", "待上场", "备选")):
                    errors.append(
                        f"[archetype:{aid}] BOARD_ONLY_UNIT_ON_BENCH at stageDrafting.{phase}.onBench[{idx}]: "
                        "铃兰必须部署上场才可触发身前干员<获得时>效果，不可写为在整备区复读。"
                    )
            if cid == CHAR_SARIA and any(k in note for k in ("复制", "对风絮", "对夕", "补炎")):
                if not any(k in note for k in ("留胚", "待上场", "备选")):
                    errors.append(
                        f"[archetype:{aid}] BOARD_ONLY_UNIT_ON_BENCH at stageDrafting.{phase}.onBench[{idx}]: "
                        "塞雷娅必须部署上场才可复制身前干员<休整期结束时>特质，不可写为在整备区生效。"
                    )

    # 6. Audit text-level critical contradictions inside the card
    all_notes: list[tuple[str, str, str]] = []
    for k in ("nativeStackers", "supportAmplifiers", "borrowedStackers"):
        for idx, entry in enumerate((card.get("stackingBreakdown") or {}).get(k) or []):
            if isinstance(entry, dict):
                txt = f"{entry.get('mechanism') or ''} {entry.get('note') or ''}"
                all_notes.append((f"stackingBreakdown.{k}[{idx}]", str(entry.get("charId") or ""), txt))
    for idx, amp in enumerate(pe_amps):
        if isinstance(amp, dict):
            all_notes.append(
                (f"practicalEval.ceiling.supportAmplifiers[{idx}]", str(amp.get("charId") or ""), str(amp.get("note") or ""))
            )

    for loc, entry_cid, txt in all_notes:
        if "无条件抬高仇白" in txt:
            errors.append(
                f"[archetype:{aid}] TEXT_MECHANICS_CONFLICT at {loc}: "
                "仇白无原生持续叠层上限，Mon3tr/银灰不能'无条件抬高仇白'，须先由华法琳赋特质或作用于佩佩。"
            )
        if re.search(r"复制.*(?:初雪|铃兰|幽灵鲨|风丸|薇薇安娜)", txt) and (
            entry_cid == CHAR_SARIA or "塞雷娅" in txt
        ):
            if not any(kw in txt for kw in ("无法", "不能", "无效", "不可")):
                errors.append(
                    f"[archetype:{aid}] TEXT_MECHANICS_CONFLICT at {loc}: "
                    "塞雷娅仅能复制<休整期结束时>特质，不可复制初雪/铃兰/幽灵鲨/风丸/薇薇安娜。"
                )
        if re.search(r"站[^，。；\n]{0,10}身前", txt) and entry_cid in (CHAR_SVASH2, CHAR_SARIA, CHAR_LISA, CHAR_WARFARIN, CHAR_AMIYA):
            if not any(kw in txt for kw in ("目标站", "核心站", "主C站")):
                errors.append(
                    f"[archetype:{aid}] TEXT_DIRECTION_CONFLICT at {loc}: "
                    f"{index[entry_cid].name}({entry_cid})作用于身前一格(front_1)，应站在目标身后（面朝目标），而非站在目标身前。"
                )
        if re.search(r"(?:休整期|塞雷娅复制)", txt) and (
            entry_cid in (CHAR_MON3TR, CHAR_AMIYA, CHAR_SVASH2)
            or any(k in txt for k in ("Mon3tr", "周围八格叠层上限", "阿米娅", "凛御银灰"))
        ):
            if re.search(r"(?:放大|提升|抬高|双重放大)[^。；\n]{0,16}(?:休整期|塞雷娅复制)", txt) or re.search(
                r"配合塞雷娅复制[^。；\n]{0,10}放大", txt
            ):
                if not any(kw in txt for kw in ("无效", "不生效", "无法", "不可", "需先", "须先")):
                    errors.append(
                        f"[archetype:{aid}] TEXT_MECHANICS_CONFLICT at {loc}: "
                        "Mon3tr/阿米娅/凛御银灰仅作用于<战斗中>持续叠层或华法琳赋予的战斗特质，不能放大休整期叠层或塞雷娅复制！"
                    )

    return errors


def audit_heuristic_mechanics(
    heuristic: dict[str, Any],
    bundle: dict[str, Any],
    truth_index: dict[str, UnitMechanicsTruth] | None = None,
) -> list[str]:
    """Audit a single TacticalHeuristic entry for entity validity and mechanics conflicts."""
    errors: list[str] = []
    index = truth_index if truth_index is not None else build_unit_mechanics_index(bundle)
    valid_unit_ids = set(index.keys())
    valid_bond_ids = {
        str(b["bondId"])
        for b in (bundle.get("bonds") or [])
        if isinstance(b, dict) and b.get("bondId")
    }
    hid = str(heuristic.get("id") or "<unknown>")

    for field_name in ("requiredAliveUnits", "relatedUnitIds"):
        for uid in heuristic.get(field_name) or []:
            if str(uid) not in valid_unit_ids:
                errors.append(f"[heuristic:{hid}] UNKNOWN_UNIT in {field_name}: {uid!r}")

    for field_name in ("requiredAliveBonds", "relatedBondIds"):
        for bid in heuristic.get(field_name) or []:
            if str(bid) not in valid_bond_ids:
                errors.append(f"[heuristic:{hid}] UNKNOWN_BOND in {field_name}: {bid!r}")

    text = " ".join(
        str(heuristic.get(k) or "") for k in ("title", "summary", "detail")
    )
    mentioned_units = set(str(u) for u in (heuristic.get("requiredAliveUnits") or [])) | set(
        str(u) for u in (heuristic.get("relatedUnitIds") or [])
    )

    # 1. 凛御银灰 aiming directly at native 仇白 without 华法琳
    svash_aims_qiubai_patterns = (
        r"银灰[^。；\n]{0,18}站[^。；\n]{0,10}仇白身后",
        r"银灰[^。；\n]{0,12}(?:对准|朝向|面向)[^。；\n]{0,10}仇白",
        r"凛御银灰\s*(?:->|→)\s*仇白",
    )
    if any(re.search(pat, text) for pat in svash_aims_qiubai_patterns):
        has_warfarin = (CHAR_WARFARIN in mentioned_units) or ("华法琳" in text)
        is_warning_about_invalidity = any(
            kw in text for kw in ("无效", "严禁", "不要", "不吃", "必须先", "需先")
        )
        if not has_warfarin and not is_warning_about_invalidity:
            errors.append(
                f"[heuristic:{hid}] SVASH2_DIRECT_QIUBAI_WITHOUT_WARFARIN: "
                "仇白原生仅<获得时>单次叠层、无持续上限；凛御银灰直接对准仇白无效，"
                "必须改为对准佩佩(仇白站佩佩身后)，或明确要求先由华法琳(char_171_bldsk)赋予持续特质！"
            )

    # 2. 云迹 falsely claimed to work on bench
    if ("云迹" in text or "char_4165_ctrail" in mentioned_units) and re.search(
        r"整备区[^。；\n]{0,12}(?:自动叠层|叠层|触发|生效)", text
    ):
        if not any(kw in text for kw in ("不生效", "无法", "并非", "必须在场")):
            errors.append(
                f"[heuristic:{hid}] CTRAIL_BENCH_HALLUCINATION: "
                "云迹特质为<战斗中>开技能叠自身已激活盟约，整备区不生效！"
            )

    # 3. 淬羽赫默 falsely claimed to sit on bench
    if ("淬羽赫默" in text or "char_1031_slent2" in mentioned_units) and re.search(
        r"淬羽赫默[^。；\n]{0,10}在整备区|无需部署到战场", text
    ):
        errors.append(
            f"[heuristic:{hid}] SLENT2_BENCH_HALLUCINATION: "
            "淬羽赫默必须部署上场，休整期结束时使整备区每名干员已激活盟约+1/+2，自身不在整备区生效！"
        )

    # 4. 奥斯塔 falsely claimed to stack 叙拉古
    if ("奥斯塔" in text or "char_346_aosta" in mentioned_units) and re.search(
        r"奥斯塔[^。；\n]{0,24}(?:叠加叙拉古|叙拉古层数)", text
    ):
        if "不叠" not in text and "并不" not in text:
            errors.append(
                f"[heuristic:{hid}] AOSTA_STACKING_HALLUCINATION: "
                "奥斯塔<获得时>提供1~3次免费刷新，并不叠加叙拉古层数！"
            )

    # 5. 旅骨/海沫/温蒂 falsely claimed to scale sell price with bond stacks
    if re.search(r"售出价[^。；\n]{0,8}随层数增长", text):
        errors.append(
            f"[heuristic:{hid}] SELL_PRICE_STACK_HALLUCINATION: "
            "温蒂售价固定3/6、海沫按休整期自涨至4/8、旅骨按售价叠层，均不随盟约层数增长售价！"
        )

    # 6. 可露希尔 falsely claimed to yield gold directly instead of stacking 投资人
    if ("可露希尔" in text or "char_4228_closur" in mentioned_units) and re.search(
        r"可露希尔[^。；\n]{0,24}(?:提供经济收益|产钱|产资金)", text
    ):
        if not any(kw in text for kw in ("并非", "不是", "不直接")):
            errors.append(
                f"[heuristic:{hid}] CLOSUR_GOLD_HALLUCINATION: "
                "可露希尔<休整期结束时>按本回合获得干员数叠【投资人】层数(+2/16, 精锐+4/32)，并非直接产资金！"
            )

    # 7. 空弦 falsely claimed to stack in battle
    if ("空弦" in text or "char_332_archet" in mentioned_units) and re.search(
        r"在战斗中叠加", text
    ):
        errors.append(
            f"[heuristic:{hid}] ARCHET_BATTLE_HALLUCINATION: "
            "空弦特质为<进入休整期时>自身及身前一格已激活盟约+3/+6，并非战斗中叠加！"
        )

    # 8. 塞雷娅 falsely claimed to copy non-PREP_END units
    if ("塞雷娅" in text or CHAR_SARIA in mentioned_units) and re.search(
        r"塞雷娅[^。；\n]{0,18}复制[^。；\n]{0,12}(?:铃兰|空弦|青枳|初雪|幽灵鲨|风丸|薇薇安娜|仇白|雪猎)",
        text,
    ):
        if not any(kw in text for kw in ("无法", "不能", "无效", "不可")):
            errors.append(
                f"[heuristic:{hid}] SARIA_INVALID_COPY_CLAIM: "
                "塞雷娅仅能复制<休整期结束时>特质，不能复制铃兰/空弦/青枳/初雪/幽灵鲨/风丸/薇薇安娜/仇白/雪猎！"
            )

    return errors


def audit_mechanics_conflicts(
    bundle: dict[str, Any],
    archetypes: list[dict[str, Any]],
    heuristics: list[dict[str, Any]],
) -> list[str]:
    """Audit all ArchetypeCards and TacticalHeuristics against deterministic unit mechanics truth."""
    index = build_unit_mechanics_index(bundle)
    errors: list[str] = []

    seen_titles: dict[str, str] = {}
    for card in archetypes:
        if not isinstance(card, dict):
            continue
        aid = str(card.get("archetypeId") or "<unknown>")
        title = str(card.get("title") or "").strip()
        if title:
            if title in seen_titles:
                errors.append(
                    f"[archetype:{aid}] DUPLICATE_TITLE: title {title!r} duplicates {seen_titles[title]!r}."
                )
            else:
                seen_titles[title] = aid
        errors.extend(audit_archetype_mechanics(card, bundle, truth_index=index))

    for h in heuristics:
        if not isinstance(h, dict):
            continue
        errors.extend(audit_heuristic_mechanics(h, bundle, truth_index=index))

    return errors


if __name__ == "__main__":
    import yaml
    from .paths import ARCHETYPES_DIR, DIST_DIR, HEURISTICS_PATH, KNOWLEDGE_DIR

    bundle_data = json.loads((DIST_DIR / "bundle.json").read_text(encoding="utf-8"))
    out_md = write_unit_mechanics_truth_md(bundle_data, KNOWLEDGE_DIR / "unit_mechanics_truth.md")
    print(f"Wrote {out_md}")

    arch_cards = [
        json.loads(p.read_text(encoding="utf-8"))
        for p in sorted((ARCHETYPES_DIR / "act3autochess").glob("*.json"))
    ]
    heur_raw = yaml.safe_load(HEURISTICS_PATH.read_text(encoding="utf-8")) or {}
    heur_list = heur_raw.get("heuristics") or []

    conflicts = audit_mechanics_conflicts(bundle_data, arch_cards, heur_list)
    print(f"Found {len(conflicts)} conflicts:")
    for err in conflicts:
        print(" -", err)
