"""
Tests for Nidaan's chat side: case_index and its wiring into /api/chat.
Run:  python backend/test_case_index.py    (no pytest, no network)

Retrieval, the LLM and the embedder are stubbed, so this checks what reaches the
model and what comes back, not answer quality (see the live check in the
session notes for that).
"""
import copy
import sys
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

import numpy as np
from fastapi.testclient import TestClient

import case_index
import case_store
import main
import nidaan
import rag
from test_case_store import SAMPLE

_fails = []


def check(name, cond, detail=None):
    print(("  ok  " if cond else " FAIL ") + name)
    if not cond:
        if detail is not None:
            print("       got:", detail)
        _fails.append(name)


D = 8
def unit(i):
    v = np.zeros(D, dtype=np.float32)
    v[i] = 1
    return v


def stored(c, hot=0):
    """Passage rows as publish stores them; passage `hot` points along axis 0."""
    return [{"section": s, "text": t, "v": unit(0 if k == hot else 1 + k % (D - 1)).tolist()}
            for k, (s, t) in enumerate(case_index.render(c))]


OTHER = copy.deepcopy(SAMPLE)
OTHER["case_id"] = "VB-CASE-2026-901"
OTHER["title"] = "SAMPLE: second depot, same axle box"
OTHER["incident"]["depot"] = "Other Depot"


def reset():
    case_index._cases.clear()
    case_index.put(SAMPLE, 1, stored(SAMPLE, hot=99))   # nothing points along axis 0
    case_index.put(OTHER, 3, stored(OTHER, hot=2))      # its step 2 does
    rag.embed_query = lambda text: unit(0)


def test_render():
    passages = case_index.render(SAMPLE)
    sections = [s for s, _ in passages]
    check("overview, every step, analysis, actions, lessons",
          sections == ["Overview"] + [f"Step: {s['title']}" for s in SAMPLE["steps"]] + ["Analysis", "Actions", "Lessons"], sections)
    check("no passage over HARD_MAX", all(len(t) <= case_index.HARD_MAX for _, t in passages))
    long = case_index._split("x" * 2000 + "\n" + "y" * 100)
    check("an over-long line is cut at HARD_MAX", [len(p) for p in long] == [1600, 400 + 1 + 100], [len(p) for p in long])
    nb = {**SAMPLE, "incident": {**SAMPLE["incident"], "formation": "NBRR"}}
    check("the overview names the train", "Vande Bharat coach C4" in passages[0][1]
          and "Namo Bharat coach C4" in case_index.render(nb)[0][1], passages[0][1])
    check("a Namo Bharat case's passages are tagged Namo Bharat",
          case_index._chunk(nb, 1, 0, {"section": "Overview", "text": "x"})["coach_type"] == ["Namo Bharat"])


def test_parts_in():
    t = "Check the axle-boxes and the Axle box cover. The RMPU and VCB tripped; LED lamps fine. Passenger seating ok."
    found = case_index.parts_in(t)
    check("head phrase, plural/hyphen forms and unique acronyms are found",
          found == ["VB-5.8", "VB-1.1", "VB-1.7", "VB-3.2"], found)
    check("an acronym shared by several names (LED) is not a part", "VB-2.12" not in found)
    check("nothing in unrelated text", case_index.parts_in("Apply SS-1 schedule as per manual.") == [])
    p = copy.deepcopy(case_index.PART["VB-5.8"])
    p["synonyms_en"], p["synonyms_hi"] = ["CTRB housing"], ["एक्सल बॉक्स"]
    al = case_index._aliases(p)
    check("hand-filled synonyms become aliases", any("CTRB" in a for a in al) and any("एक्सल" in a for a in al), al)


def test_search_and_brief():
    reset()
    hits = case_index.search("axle box temperature")
    check("best passage above the threshold, from the case it belongs to",
          [h[1]["chunk_id"] for h in hits] == ["VB-CASE-2026-901#v3.2"], hits)
    check("the case being studied is excluded", case_index.search("x", exclude=OTHER["case_id"]) == [])
    ch = hits[0][1]
    check("passage cites as a case study linking to its page",
          ch["doc_type"] == "case_study" and ch["download_url"] == "/cases/VB-CASE-2026-901" and "not an instruction" in ch["title"])
    b = case_index.brief(SAMPLE["case_id"], "s3")
    check("brief: case, step, root cause and cited references",
          SAMPLE["steps"][2]["title"] in b and "Root cause (hypothesis)" in b and "MC/CTRB/VB/Defects" in b and "not an instruction" in b, b)
    check("unknown case gives no brief", case_index.brief("VB-CASE-2099-001") == "")


def test_related():
    reset()
    check("related count excludes the case being studied", case_index.related_count("VB-5.8", exclude=SAMPLE["case_id"]) == 1)
    r = case_index.related_cases(["VB-5.8"], "anything", exclude=SAMPLE["case_id"])
    check("shared part finds the other depot's case", [x["case_id"] for x in r] == ["VB-CASE-2026-901"], r)
    r = case_index.related_cases([], "noisy wheel bearings on coach C7")
    check("system words ('Wheels & Bearings') match the question", len(r) == 2, r)
    check("an unrelated question matches nothing", case_index.related_cases([], "door not closing") == [])


def test_chat_wiring():
    reset()
    seen = {}
    lib_chunk = {"chunk_id": "lib1", "doc_id": "VB_CTRB_Vibration_Temperature_Monitoring_2026", "title": "RDSO CTRB letter",
                 "section": "Para 2", "page_num": 1, "text": "Monitor CTRB temperature.", "coach_type": ["Vande Bharat"],
                 "download_url": "https://pub.example/ctrb.pdf", "letter_no": "MC/CTRB/VB/Defects", "issue_date": "2026-03-06"}
    rag.retrieve = lambda q, k=8, trace=None: (seen.__setitem__("rquery", q), [(0.9, lib_chunk)])[1]
    rag.clarification_needed = lambda q, ex: None
    main.llm.generate_answer = lambda q, ctx, lang, hist, max_tokens=None, attempts=None: (
        seen.__setitem__("ctx", ctx), ("Check the axle box per Source 1.", "stub"))[1]
    nidaan.SESSION_SECRET, nidaan.STAFF_PASSWORD = "s", "pw"
    client = TestClient(main.app)   # no `with`: lifespan (KB load) is not run
    auth = {"Authorization": "Bearer " + client.post("/api/auth/login", json={"password": "pw"}).json()["token"]}
    body = {"question": "CTRB temperature high on C4",
            "case": {"case_id": SAMPLE["case_id"], "step_id": "s3", "part_ids": ["VB-5.8"], "coach_type": "MC"}}

    r = client.post("/api/chat", json=body, headers=auth).json()
    check("inside a case the scope defaults to Vande Bharat", seen["rquery"].startswith("Vande Bharat "), seen["rquery"])
    check("the case brief heads the context", seen["ctx"].startswith("CASE BEING STUDIED"), seen["ctx"][:80])
    check("the other depot's case passage follows the library source",
          [s["doc_id"] for s in r["sources_list"]] == [lib_chunk["doc_id"], "VB-CASE-2026-901"], r["sources_list"])
    check("library citation keeps its page link", r["sources_list"][0]["url"] == "https://pub.example/ctrb.pdf#page=1")
    check("part chip with related count",
          r["parts"] and r["parts"][0]["part_id"] == "VB-5.8" and r["parts"][0]["related"] == 1, r["parts"])
    check("similar incidents listed for a logged-in user",
          [x["case_id"] for x in r["related_cases"]] == ["VB-CASE-2026-901"], r["related_cases"])

    seen.clear()
    r = client.post("/api/chat", json=body).json()
    check("logged out: no brief, no case passages, no case titles",
          "CASE BEING STUDIED" not in seen["ctx"] and len(r["sources_list"]) == 1 and r["related_cases"] == [], r)
    check("logged out, no VB in the question: no part chips", r["parts"] == [])
    r = client.post("/api/chat", json={"question": "Vande Bharat axle box temperature"}).json()
    check("plain chat about VB still gets part chips", [p["part_id"] for p in r["parts"]] == ["VB-5.8"], r["parts"])


def test_guard_scope():
    """A value is confirmed by the library, or inside a case by that case's own
    brief, never by another depot's case passage that merely sits in the context."""
    case_index._cases.clear()
    mine, other = copy.deepcopy(SAMPLE), copy.deepcopy(OTHER)
    mine["steps"][2]["narrative_md"] += " The axle box read 96 °C on the hand-held gun."
    other["steps"][1]["narrative_md"] += " The cover bolts were re-torqued to 247 Nm."
    case_index.put(mine, 1, stored(mine, hot=99))
    case_index.put(other, 3, stored(other, hot=2))
    rag.embed_query = lambda text: unit(0)
    lib_chunk = {"chunk_id": "lib1", "doc_id": "VB_Manual", "title": "VB manual", "section": "Axle box",
                 "page_num": 5, "text": "Axle box cover bolts: 85 Nm.", "coach_type": ["Vande Bharat"],
                 "download_url": "https://pub.example/m.pdf"}
    rag.retrieve = lambda q, k=8, trace=None: [(0.9, lib_chunk)]
    rag.clarification_needed = lambda q, ex: None
    reply = {}
    main.llm.generate_answer = lambda q, ctx, lang, hist, max_tokens=None, attempts=None: (reply["text"], "stub")
    nidaan.SESSION_SECRET, nidaan.STAFF_PASSWORD = "s", "pw"
    client = TestClient(main.app)
    auth = {"Authorization": "Bearer " + client.post("/api/auth/login", json={"password": "pw"}).json()["token"]}

    reply["text"] = "Torque the cover bolts to 247 Nm, or 85 Nm per the manual."
    r = client.post("/api/chat", json={"question": "axle box cover bolt torque"}, headers=auth).json()
    check("another depot's case is cited but cannot confirm its value",
          "247 Nm" not in r["answer"] and "85 Nm" in r["answer"]
          and any(s["doc_id"] == other["case_id"] for s in r["sources_list"]), r["answer"])

    reply["text"] = "In this case the axle box read 96 °C."
    body = {"question": "what temperature was found?", "case": {"case_id": mine["case_id"], "step_id": "s3"}}
    r = client.post("/api/chat", json=body, headers=auth).json()
    check("inside a case, its own recorded value stands", "96 °C" in r["answer"], r["answer"])
    reset()


if __name__ == "__main__":
    for name, fn in sorted(globals().items()):
        if name.startswith("test_") and callable(fn):
            print(name)
            fn()
    print()
    if _fails:
        print(f"{len(_fails)} FAILED: {_fails}")
        raise SystemExit(1)
    print("all case index tests passed")
