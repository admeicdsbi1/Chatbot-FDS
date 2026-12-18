"""Tests for the troubleshooting explorer data (build_troubleshoot.py). No API, no quota.

    cd ingest && python -m pytest test_troubleshoot.py -q
"""
import json

import pytest

import build_cards as C
import build_troubleshoot as T


def chunk(page, text, section=""):
    return {"page_num": page, "section": section, "text": text}


def test_four_column_tables_keep_their_checks_and_a_carried_row_joins_the_last_fault():
    p30 = "\n".join([
        "Table — TROUBLESHOOTING WIPER SYSTEM (HEPWORTH RAIL):",
        "|ERROR /<br>FAULT|POSSIBLE<br>CAUSE|TESTS AND CHECKS|CORRECTIVE<br>ACTION|", "|---|---|---|---|",
        "|Wiper motor<br>fails to start|On/off switch|Check position of switch|Turn switch on|",
        "|Slow<br>Motor<br>Operation|Linkage|Check linkage|• Free linkage<br>• Replace worn parts|",
    ])
    # the next page's table: its first row, whose fault cell is merged with the page before,
    # read as a header row and its unreadable cells named Col1, Col3
    p31 = "\n".join([
        "Table — TROUBLESHOOTING WIPER SYSTEM (HEPWORTH RAIL):",
        "|Col1|Defective Wiper<br>Motor|Col3|Replace Wiper Motor|", "|---|---|---|---|",
        "|Excessive<br>wear<br>on<br>blade.|Spring pressure.|Use spring balance|Replace spring/arm.|",
    ])
    t = C.parse_troubles([chunk(30, p30), chunk(31, p31)])["TROUBLESHOOTING WIPER SYSTEM (HEPWORTH RAIL)"]
    assert t["cols"] == ["Error / fault", "Possible cause", "Tests and checks", "Corrective action"]
    assert [r["f"] for r in t["rows"]] == ["Wiper motor fails to start", "Slow Motor Operation", "Excessive wear on blade."]
    assert t["rows"][1]["c"] == [
        {"a": ["Linkage"], "k": ["Check linkage"], "b": ["Free linkage", "Replace worn parts"], "p": 30},
        {"a": ["Defective Wiper Motor"], "k": [], "b": ["Replace Wiper Motor"], "p": 31},
    ]
    assert "w" not in t


def test_three_column_entries_have_no_checks_field():
    text = "\n".join(["Table — TROUBLESHOOTING GEAR DRIVE (TSA):", "|ERROR / FAULT|POSSIBLE CAUSE|CORRECTIVE ACTION|",
                      "|---|---|---|", "|Abnormal noise|Bearing damage|Replace bearings.|"])
    e = C.parse_troubles([chunk(24, text)])["TROUBLESHOOTING GEAR DRIVE (TSA)"]["rows"][0]["c"][0]
    assert e == {"a": ["Bearing damage"], "b": ["Replace bearings."], "p": 24}


# ---- the committed data ------------------------------------------------------------
@pytest.fixture(scope="module")
def built():
    return T.build(C.load(C.CHUNKS), C.load(C.PARTS), C.load(T.MAP), C.load(C.OUT)["cards"])


def test_every_section_is_placed_and_every_procedure_page_has_its_heading(built):
    assert built[1] == []


def test_committed_data_is_a_fresh_build(built):
    assert C.load(T.OUT) == json.loads(json.dumps(built[0], ensure_ascii=False))
    assert C.load(T.INDEX) == T.index_of(built[0])


def test_groups_carry_the_manuals_tables_and_valid_places(built):
    res = built[0]
    parts = {p["part_id"]: p for p in C.load(C.PARTS)}
    by = {g["id"]: g for g in res["groups"]}
    assert len(by) == 19 and sum(len(g["rows"]) for g in by.values()) > 130
    assert by["windscreen-wiper-hepworth-rail"]["cols"][2] == "Tests and checks"
    assert by["main-transformer"]["cols"][1] == "Immediate action"
    assert "part" not in by["pail-light-ensave"]           # not placed until a reviewer says where
    assert by["monoblock-water-pump-cec"]["near"] is True
    for x in res["groups"] + res["enroute"]["items"]:
        if x.get("part"):
            assert x["coach"] in parts[x["part"]]["coach_types"] and x["layer"] == parts[x["part"]]["layer"]
            assert x.get("card", False) == (x["part"] in C.load(C.OUT)["cards"])
    assert [e["p"] for e in res["enroute"]["items"]][:3] == [6, 12, 17]
    assert not res["docs"][res["enroute"]["d"]].get("draft")
