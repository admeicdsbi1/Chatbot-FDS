"""Tests for the component cards (build_cards.py). No API, no quota.

    cd ingest && python -m pytest test_cards.py -q
"""
import json
import re

import pytest

import build_cards as C

H = "|S.No.|Equipment/<br>Sub-Assy.||Activities|Maintenance Periodicity T|M|Q|9 M|SS1|SS2|SS3|\n|---|---|---|---|---|---|---|---|---|---|---|"
T7 = "|✓|✓|✓|✓|✓|✓|✓|"


def chunk(page, text, section=""):
    return {"page_num": page, "section": section, "text": text}


# ---- schedule matrix -----------------------------------------------------------
def test_groups_items_ticks_and_continuations():
    text = "\n".join([
        "Table — General (Applicable to all Schedules):", H,
        "|▸ 12. Traction Motor (TSA/Medha) – MC1,2|||||||||||",
        "|||1.|Visual inspection of TM coupling." + T7,
        "|||2.|Re-grease the bearings.||||✓|✓|✓||",
        "||||ii. Clean off excess grease.||||||||",          # continuation of activity 2
        "|**11.10**|** Windings**|** Windings**|** Windings**||||||||",
        "|||1.|Check insulation resistance.||||||✓|✓|",
    ])
    g = C.parse_schedule([chunk(122, text)])
    assert [(x["n"], x["g"]) for x in g] == [("12", "Traction Motor (TSA/Medha) – MC1,2"), ("11.10", "Windings")]
    assert g[0]["items"][0]["s"] == C.COLS
    assert g[0]["items"][1] == {"x": "Re-grease the bearings. ii. Clean off excess grease.", "s": ["9M", "SS1", "SS2"], "p": 122}
    assert g[1]["items"][0]["s"] == ["SS2", "SS3"]


def test_a_stale_heading_at_the_top_of_a_chunk_does_not_reopen_an_old_group():
    a = "\n".join(["Table — General:", H, "|▸ 5. DC Link Earthing Switch (MEDHA) - MC1,2|||||||||||",
                   "|||1.|Check the unit." + T7,
                   "|**6.1**<br>**Pantograph (SCHUNK) – TC**<br>*marked activities …|**6.1**<br>**Pantograph (SCHUNK) – TC**<br>*marked activities …|"
                   "**6.1**<br>**Pantograph (SCHUNK) – TC**<br>*marked activities …|**6.1**<br>**Pantograph (SCHUNK) – TC**<br>*marked activities …||||||||",
                   "|||1.|Inspect the arms." + T7])
    b = "\n".join(["Table — General:", H, "|▸ 5. DC Link Earthing Switch (MEDHA) - MC1,2|||||||||||",   # the chunker's carry
                   "|||2.|Check the carbon strips." + T7])
    g = C.parse_schedule([chunk(101, a), chunk(102, b)])
    assert [x["g"] for x in g] == ["DC Link Earthing Switch (MEDHA) - MC1,2", "Pantograph (SCHUNK) – TC"]
    assert [i["x"] for i in g[1]["items"]] == ["Inspect the arms.", "Check the carbon strips."]


def test_daily_table_groups_by_equipment_and_ignores_tables_nested_in_activities():
    daily = "\n".join(["Table — DAILY SCHEDULE MAINTENANCE ACTIVITIES:", "|S.No.|Equipment|Maintenance Activity|", "|---|---|---|",
                       "|▸ Pantograph|||", "|9.|**Pantograph**|Inspect carbon strips.|",
                       "|17.|**VCB**|Check for any air leakage in VCB.|", "|||Check contact spring visually.|"])
    periodic = "\n".join(["Table — General:", H, "|▸ 4. Brake Chopper Resistor (MEDHA) - MC1,2|||||||||||",
                          "|||1.|Check the unit." + T7, "|1.|>25°C|Investigate.|", "|2.|<25°C|Acceptable.|"])
    g = C.parse_schedule([chunk(78, daily), chunk(99, periodic)])
    assert [(x["g"], len(x["items"])) for x in g] == [("Pantograph", 1), ("VCB", 2), ("Brake Chopper Resistor (MEDHA) - MC1,2", 1)]
    assert g[1]["items"][1]["s"] == ["D"]


def test_legend_rows_before_the_first_group_are_not_activities():
    legend = "\n".join(["Table — MAINTENANCE ACTIVITIES FOR MECHANICAL EQUIPMENT:", "|Schedule|Abbreviation|Periodicity|", "|---|---|---|",
                        "|Daily Safety Examination|-|Every Day|"])
    assert C.parse_schedule([chunk(3, legend)]) == []


def test_a_word_broken_across_lines_is_rejoined_but_words_and_numerals_are_not():
    assert C.flat("Overtemperatur<br>e tripping") == "Overtemperature tripping"
    assert C.flat("torque for<br>i. Lower arm") == "torque for i. Lower arm"
    assert C.flat("is<br>a spring, lowered<br>to rest") == "is a spring, lowered to rest"


# ---- troubleshooting tables ------------------------------------------------------
def test_troubleshooting_keeps_the_tables_own_columns_and_groups_causes_by_fault():
    text = "\n".join([
        "Table — TROUBLESHOOTING MAIN TRANSFORMER:",
        "|ERROR / FAULT|IMMEDIATE ACTION|DIAGNOSTIC /<br>CORRECTIVE ACTION|", "|---|---|---|",
        "|Oil leakage|• Check Oil level.<br>• Stop if very low.|Look for any leakage.|",
        "||• Check the gasket.|Replace gasket.|",
        "Table — TROUBLESHOOTING RMPU (AMIT ENGINEERS):", "|SYMPTOMS|TROUBLE SHOOTING|", "|---|---|",
        "|▸ Controller ‘ON’, But AC not working.||",
        "|No cooling|• Check AIR.CO. switch<br>• Check 415V AC at MCB|",
        "Table — TROUBLESHOOTING PANTOGRAPH (SCHUNK):",
        "|Col1|Cable torn|Cable ungreased|REPLACEMENT: Cable GREASING: Cable|",
    ])
    t = C.parse_troubles([chunk(19, text)])
    tr = t["TROUBLESHOOTING MAIN TRANSFORMER"]
    assert tr["cols"] == ["Error / fault", "Immediate action", "Diagnostic / corrective action"]
    assert len(tr["rows"]) == 1 and len(tr["rows"][0]["c"]) == 2
    assert tr["rows"][0]["c"][0]["a"] == ["Check Oil level.", "Stop if very low."]
    rm = t["TROUBLESHOOTING RMPU (AMIT ENGINEERS)"]
    assert rm["cols"] == ["Symptoms", "Trouble shooting"]
    assert rm["rows"] == [{"f": "No cooling", "c": [{"a": [], "b": ["Check AIR.CO. switch", "Check 415V AC at MCB"], "p": 19}]}]
    pa = t["TROUBLESHOOTING PANTOGRAPH (SCHUNK)"]
    assert pa["cols"] == C.DEFAULT_COLS        # a continuation table without its header row
    assert pa["rows"][0]["c"][0] == {"a": ["Cable ungreased"], "b": ["REPLACEMENT: Cable", "GREASING: Cable"], "p": 19}


# ---- the committed cards ------------------------------------------------------------
@pytest.fixture(scope="module")
def built():
    res, problems, _, _ = C.build(C.load(C.CHUNKS), C.load(C.PARTS), C.load(C.BASICS), C.load(C.REFS))
    return res, problems


def test_every_mapping_in_the_basics_finds_its_source(built):
    assert built[1] == []


def test_committed_cards_are_a_fresh_build(built):
    assert C.load(C.OUT) == json.loads(json.dumps(built[0], ensure_ascii=False))
    assert C.load(C.INDEX) == {pid: c["short"] for pid, c in built[0]["cards"].items()}


def test_cards_carry_the_documents_own_groups_makes_and_pages(built):
    cards = built[0]["cards"]
    assert [g["g"] for g in cards["VB-1.6"]["schedule"]][1:3] == [
        "Pantograph (SCHUNK) – TC", "Pantograph (FAIVELEY-LX 3600.2HRP VB) – TC"]
    bcr = cards["VB-4.4"]["schedule"][0]
    assert len(bcr["items"]) == 10                      # activities 1–10 of the matrix, no nested-table rows
    disc = cards["VB-5.6"]["schedule"][0]["items"]
    assert any("Condition based replacement of brake disc" in i["x"] for i in disc)   # not lost to a stale heading
    assert cards["VB-4.13"]["faults"][0]["cols"][1] == "Immediate action"
    for c in cards.values():
        for g in c["schedule"]:
            assert g["items"] and all(i["x"] and i["p"] >= g["p"] for i in g["items"]), (c["id"], g["g"])


def test_basics_are_principles_without_values(built):
    allowed = re.compile(r"25 kV|AC-[12]")
    for c in built[0]["cards"].values():
        text = allowed.sub("", c["what"] + " " + c["how"])
        assert not re.search(r"\d", text), (c["id"], re.findall(r".{20}\d.{20}", text))
        for x in c["cite"]:
            assert x["s"] == "hb" and x["p"] or x["s"] == "wp" and x["u"].startswith("https://en.wikipedia.org/wiki/"), (c["id"], x)


def test_no_host_institution_is_named(built):
    blob = json.dumps({k: v for k, v in built[0].items() if k != "docs"}, ensure_ascii=False)
    assert not re.search(r"IRIMEE|Gati Shakti", blob, re.I)
