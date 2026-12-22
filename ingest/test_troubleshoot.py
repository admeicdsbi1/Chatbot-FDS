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
    return T.build(C.load(C.CHUNKS), C.load(C.PARTS), C.load(T.MAP), C.load(C.OUT)["cards"], C.load(T.SCENES)["scenes"])


def test_every_section_is_placed_and_every_procedure_page_has_its_heading(built):
    problems = built[1]
    if T.pdf_pages(built[0]["enroute"]["d"]) is None:   # the SMI is not on this machine: a few quotes need its text layer
        problems = [p for p in problems if not (p.startswith("scene ") and " does not have " in p)]
    assert problems == []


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


# ── driver-display scenes (ddu_scenes.json): every quote must be on its SMI page ──

NAMES = {
    "VB-5.7": {"name": "Compact brake caliper units", "layer": 5, "coach_types": ["DTC", "MC", "TC", "NDTC"]},
    "VB-3.11": {"name": "Driver's cab", "layer": 3, "coach_types": ["DTC"]},
    "VB-4.10": {"name": "Compressor", "layer": 4, "coach_types": ["DTC", "NDTC"]},
}
PAGES = {
    17: "Parking brake applied in rake, traction is prohibited. Traction will be prohibited by the TCMS.",
    18: "Atleast one parking brake applied in rake. Min1 PB Applied Loop. PB Override Settings. "
        "Check if all the parking brakes are released.",
}


def scene(**over):
    s = {"unit": "coach", "faults": ["Parking brake applied in rake, traction is prohibited."], "faults_p": 17,
         "effect": "Traction will be prohibited by the TCMS", "legend": "PB Applied",
         "title": "Atleast one parking brake applied in rake", "screen_p": 18,
         "softkeys": ["Min1 PB Applied Loop", "PB Override Settings"],
         "steps": [{"t": "Check if all the parking brakes are released.", "p": 18, "at": "fault", "part": "VB-5.7", "cam": "bogie"}]}
    s.update(over)
    return s


def attach(s, text=PAGES, pdf=None):
    items, problems = [{"id": "pb", "t": "Parking brake stuck", "p": 17}], []
    T.attach_scenes(items, {"pb": s}, text, NAMES, problems, pdf)
    return items[0], problems


def test_a_scene_quoted_from_its_pages_is_attached_with_its_parts_named():
    item, problems = attach(scene())
    assert problems == []
    st = item["ddu"]["steps"][0]
    assert (st["pn"], st["layer"]) == ("Compact brake caliper units", 5)


def test_a_step_not_on_its_page_or_the_pages_beside_it_is_a_problem():
    s = scene()
    s["steps"][0]["t"] = "Check if all the parking brakes are released and fault is recovering."
    assert any("recovering" in p for p in attach(s)[1])
    # a page either side is allowed (the knowledge base's page numbers drift by one)...
    s["steps"][0].update(t="Traction will be prohibited by the TCMS.", p=18)
    assert attach(s)[1] == []
    # ...two pages away is not
    s["steps"][0]["p"] = 19
    assert attach(s)[1] != []


def test_words_the_knowledge_base_dropped_are_found_in_the_pdf_text_layer():
    s = scene()
    s["steps"][0]["t"] = "Isolate PB applied loop through PB isolation switch"
    assert attach(s)[1] != []
    assert attach(s, pdf={18: "8. Isolate PB applied loop through PB isolation switch"})[1] == []


def test_steps_must_fit_the_screen_and_the_coach():
    s = scene(steps=[
        {"t": "Check if all the parking brakes are released.", "p": 18, "at": "fault", "part": "VB-5.7", "key": "Brake"},
        {"t": "Check if all the parking brakes are released.", "p": 18, "at": "fault", "part": "VB-4.10"},
        {"t": "Check if all the parking brakes are released.", "p": 18, "at": "cab"},
        {"t": "Check if all the parking brakes are released.", "p": 18, "at": "fault", "part": "VB-5.7", "cam": "attic"},
    ])
    problems = attach(s)[1]
    assert any("step 1: softkey 'Brake'" in p for p in problems)
    assert any("step 2: VB-4.10 is not on every coach type" in p for p in problems)   # a compressor is not on an MC
    assert any("step 3: no part and no note" in p for p in problems)
    assert any("step 4: no viewer camera" in p for p in problems)
    s["steps"][2]["where"] = "Where the switch sits is not stated in the SMI."
    assert any("step 3: an uncertain place needs a question" in p for p in attach(s)[1])
    s["steps"][2]["ask"] = "Where is the switch?"
    assert not any("step 3" in p for p in attach(s)[1])


def test_a_screen_filed_away_from_its_picture_is_checked_on_its_text_page_and_start_is_a_coach():
    # the knowledge base files some screens' title two pages before the picture: text_p names that page
    s = scene(screen_p=20)
    s["softkeys"] = []
    assert any("does not have 'Atleast one parking brake" in p for p in attach(s)[1])
    assert attach(dict(s, text_p=18))[1] == []
    # no effect stated: nothing to check; a start outside the rake is a problem
    assert attach(scene(effect=None, start=16))[1] == []
    assert any("start 17" in p for p in attach(scene(start=17))[1])


def test_help_screen_text_read_off_its_picture_counts_as_its_page_and_a_lamp_is_checked():
    s = scene()
    s["steps"][0]["t"] = "Go to the Air Spring Screen to check the air spring pressures."
    assert attach(s)[1] != []
    pdf = T.with_screens({17: "text layer"}, {18: "1. Go to the Air Spring Screen to check the air spring pressures."})
    assert pdf[17].split() == ["text", "layer"] and "pressures" in pdf[18]
    assert attach(s, pdf=pdf)[1] == []
    assert T.with_screens(None, {18: "x"})[18].strip() == "x"   # no PDF on this machine: the screens still count
    # the committed transcriptions are pages of lines
    pages = T.screen_pages()
    assert pages and all(isinstance(p, int) and t.strip() for p, t in pages.items())
    # the lamp the driver desk shows is quoted from the fault's page
    assert attach(scene(lamp="Traction prohibited"))[1] == []
    assert any("Min1 AS FAILED" in p for p in attach(scene(lamp="Min1 AS FAILED"))[1])


def test_the_committed_scenes_are_attached_to_the_explorer_data():
    scenes = C.load(T.SCENES)["scenes"]
    data = C.load(T.OUT)
    got = {i["id"]: i["ddu"] for i in data["enroute"]["items"] if "ddu" in i}
    assert set(got) == set(scenes)
    for sid, s in scenes.items():
        assert [st["t"] for st in got[sid]["steps"]] == [st["t"] for st in s["steps"]]
        assert all(st.get("pn") or st.get("where") for st in got[sid]["steps"])
