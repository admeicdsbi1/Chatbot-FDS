"""Tests for the part names (backend/part_alias.py) and the viewer's manual map
(build_part_refs.py). No API, no quota.

    cd ingest && python -m pytest test_part_refs.py -q
"""
import json
import os

import pytest

import build_part_refs as B
import part_alias   # build_part_refs puts backend/ on the path

PARTS = json.load(open(B.PARTS, encoding="utf-8"))
M = part_alias.Matcher(PARTS)


# ---- names -------------------------------------------------------------------
def test_acronyms_and_manual_words_in_any_case():
    assert M.find("vcb tripped, panto lowered") == ["VB-1.7", "VB-1.6"]
    assert M.find("Check the RMPU and the brake chopper") == ["VB-1.1", "VB-4.4"]


def test_one_and_two_letter_acronyms_only_in_capitals():
    assert "VB-5.3" in M.find("TM bearing noise")
    assert "VB-5.3" not in M.find("at 10 am tm the train left")


def test_plural_and_hyphen_forms():
    assert M.find("both air-springs deflated") == ["VB-5.10"]
    assert M.find("bio-vacuum toilets choked") == ["VB-3.10"]


def test_look_alike_phrases_are_not_parts():
    assert "VB-5.5" not in M.find("wheel chair locking handle")           # not a wheelset
    assert M.find("air spring seating") == ["VB-5.10"]                    # not passenger seating
    assert "VB-4.13" not in M.find("feedback current transformer")        # not the main transformer
    assert "VB-4.10" not in M.find("RMPU refrigerant compressor")         # not the main air compressor


def test_every_synonym_is_a_name_of_its_part_only():
    seen = {}
    for p in PARTS:
        for s in p["synonyms_en"] + p["synonyms_hi"]:
            assert s.strip() == s and s, (p["part_id"], s)
            assert s.lower() not in seen, (s, seen.get(s.lower()), p["part_id"])
            seen[s.lower()] = p["part_id"]


# ---- the map -----------------------------------------------------------------
def ch(doc_id, page, text, **kw):
    base = {"doc_id": doc_id, "page_num": page, "text": text, "title": kw.pop("title", doc_id),
            "doc_type": "maintenance_manual", "coach_type": ["Vande Bharat"], "section": "", "section_path": "",
            "download_url": f"https://pub.example/{doc_id}.pdf", "issue_date": "2025-01", "letter_no": "", "status": ""}
    base.update(kw)
    return base


FILLER = " Inspect visually and record the condition in the schedule register for the depot."
CORPUS = [
    ch("TS_Manual", 9, "|DEFECT|REASON|CORRECTION|\n|---|---|---|\n|**Pantograph** does not raise|Low air|Check the valve|" + FILLER,
       section="TROUBLESHOOTING PANTOGRAPH", title="Troubleshooting manual"),
    ch("Main_Manual", 30, "The pantograph collects current from the contact wire. Pantograph carbon strips wear." + FILLER,
       section="5.7.7 Pantograph"),
    ch("Main_Manual", 31, "Pantograph strip thickness is checked." + FILLER),
    ch("Main_Manual", 32, "Pantograph air hose." + FILLER),
    ch("SMI_7", 2, "Special drive: lower the panto and check the VCB." + FILLER, doc_type="special_maintenance_instruction",
       title="SMI 7: VCB check", status="draft"),
    ch("Old_Report", 4, "Pantograph damage was recorded." + FILLER, doc_type="report", title="Old report"),
    ch("New_Letter", 1, "Supersedes the old report. Pantograph checks revised." + FILLER, doc_type="instruction_letter",
       supersedes=["Old_Report", "Main_Manual@p32"]),
    ch("Wiper_OEM", 5, "Panto linkage arm, panto linkage pivot." + FILLER, doc_type="oem_manual", title="Wiper system instructions"),
    ch("Main_Manual", 40, "PANTOGRAPH", section="Pantograph"),                       # a bare heading
    ch("LHB_Manual", 3, "Pantograph of the LHB power car." + FILLER, coach_type=["LHB"]),
]


@pytest.fixture(scope="module")
def built():
    return B.build(CORPUS, PARTS)


def refs(res, part):
    return {(r["d"], r["p"]): r for r in res["parts"].get(part, [])}


def test_kinds_and_order(built):
    got = [(r["d"], r["k"]) for r in built["parts"]["VB-1.6"]]
    assert got == [("TS_Manual", "troubleshooting"), ("New_Letter", "instruction"), ("SMI_7", "instruction"),
                   ("Main_Manual", "manual")]


def test_best_page_per_document_with_the_others_listed(built):
    r = refs(built, "VB-1.6")[("Main_Manual", 30)]          # two mentions and a section named after it
    assert r["more"] == [31] and r["s"] == "5.7.7 Pantograph"


def test_superseded_documents_and_pages_and_other_fleets_are_left_out(built):
    docs = {d for d, _ in refs(built, "VB-1.6")}
    assert "Old_Report" not in docs and "LHB_Manual" not in docs
    assert 32 not in refs(built, "VB-1.6")[("Main_Manual", 30)]["more"]


def test_another_parts_oem_manual_and_bare_headings_are_left_out(built):
    assert "Wiper_OEM" not in {d for d, _ in refs(built, "VB-1.6")}
    assert 40 not in refs(built, "VB-1.6")[("Main_Manual", 30)]["more"]


def test_snippet_is_plain_text_around_the_mention(built):
    x = refs(built, "VB-1.6")[("TS_Manual", 9)]["x"]
    assert "Pantograph does not raise" in x and "**" not in x and "---" not in x


def test_documents_carry_title_link_and_draft_mark(built):
    assert built["docs"]["SMI_7"] == {"t": "SMI 7: VCB check", "u": "https://pub.example/SMI_7.pdf",
                                      "n": "", "dt": "2025-01", "draft": True}
    assert "VB-1.7" in built["parts"]                         # the same SMI names the VCB


# ---- the committed file ------------------------------------------------------
def test_committed_part_refs_match_a_fresh_build():
    """part-refs.json is generated: rebuild it whenever the KB or parts.json changes."""
    with open(B.CHUNKS, encoding="utf-8") as f:
        chunks = [json.loads(line) for line in f]
    with open(B.OUT, encoding="utf-8") as f:
        committed = json.load(f)
    assert committed == B.build(chunks, PARTS), "stale: run python ingest/build_part_refs.py"
    tr = [r for r in committed["parts"]["VB-1.6"] if r["k"] == "troubleshooting"]
    assert tr and committed["parts"]["VB-1.6"][0] is tr[0]   # what to do when it fails comes first
    assert all(committed["docs"][r["d"]]["u"].startswith("https://") for rs in committed["parts"].values() for r in rs)
