"""
Tests for the Nidaan case validator (case_validate.validate).
Run:  python backend/test_case_validate.py    (no pytest needed)

The base fixture is the FICTIONAL sample case from case-analysis-prompt.md with
R1's doc_id filled in. Each rule gets one valid and one invalid variant of it.
"""
import copy
import json
import os
import sys
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

from case_validate import coach_label, validate

_fails = []


def check(name, cond, detail=None):
    print(("  ok  " if cond else " FAIL ") + name)
    if not cond:
        if detail is not None:
            print("       got:", detail)
        _fails.append(name)


with open(os.path.join(os.path.dirname(__file__), "test_fixtures", "case_sample.json"), encoding="utf-8") as f:
    SAMPLE = json.load(f)


def case(edit=None):
    c = copy.deepcopy(SAMPLE)
    if edit:
        edit(c)
    return c


def paths(errors):
    return [e["path"] for e in errors]


def test_sample_is_valid():
    errs = validate(case())
    check("sample case passes every rule", errs == [], errs)


def test_schema():
    def bad(c):
        del c["title"]
        c["case_id"] = "CASE-1"
        c["incident"]["date"] = "2026-13-40"
        c["incident"]["coach_type"] = "AC3"
        c["colour"] = "red"
    errs = validate(case(bad))
    msgs = {e["path"]: e["message"] for e in errs}
    check("missing field named in plain words", msgs.get("$") and any(
        e["path"] == "$" and "'title' is missing" in e["message"] for e in errs), errs)
    check("unknown field reported", any("unknown field 'colour'" in e["message"] for e in errs), errs)
    check("pattern explained by example",
          "VB-CASE-2026-001" in msgs.get("$.case_id", ""), msgs.get("$.case_id"))
    check("bad date caught", "not a valid date" in msgs.get("$.incident.date", ""), msgs.get("$.incident.date"))
    check("enum lists the allowed values", "DTC, MC, TC, NDTC" in msgs.get("$.incident.coach_type", ""),
          msgs.get("$.incident.coach_type"))


def test_evidence_refs():
    def ok(c):
        c["media"] = [{"id": "M1", "type": "photo", "file": "box.jpg", "caption": "Axle box"}]
        c["steps"][1]["evidence"] = ["R1", "M1"]
    check("evidence may cite a media id", validate(case(ok)) == [], validate(case(ok)))

    def bad(c):
        c["steps"][2]["evidence"] = ["R1", "R9"]
        c["actions"]["corrective"][0]["ref_ids"] = ["R2"]
    errs = validate(case(bad))
    check("unknown evidence id rejected with its path",
          paths(errs) == ["$.steps[2].evidence[1]", "$.actions.corrective[0].ref_ids[0]"], errs)


def test_part_ids():
    def ok(c):
        c["steps"][0]["view"]["highlight"].append({"part_id": "VB-5.7", "tone": "ok"})
    check("registered part ids pass", validate(case(ok)) == [], validate(case(ok)))

    def bad(c):
        c["parts"][0]["part_id"] = "VB-5.99"
        c["steps"][1]["view"]["focus_part"] = "VB-6.40"
        c["steps"][2]["view"]["highlight"][0]["part_id"] = "axlebox"
    errs = validate(case(bad))
    check("part ids missing from parts.json rejected",
          sorted(paths(errs)) == ["$.parts[0].part_id", "$.steps[1].view.focus_part",
                                  "$.steps[2].view.highlight[0].part_id"], errs)


def test_doc_ids_and_pages():
    def ok(c):
        c["references"][0]["pages"] = [1, 2]
        c["references"].append({"ref_id": "R2", "doc_id": "VB_Manual_V2_Vol2_Ch2_Cleaning",
                                "title": "Vol II Ch.2", "pages": [34, 48], "relevance": "chapter edges"})
    check("pages inside the document / chapter pass", validate(case(ok)) == [], validate(case(ok)))

    def bad(c):
        c["references"][0]["pages"] = [3]
        c["references"].append({"ref_id": "R2", "doc_id": "VB_Manual_V2_Vol2_Ch2_Cleaning",
                                "title": "Vol II Ch.2", "pages": [33, 49], "relevance": "outside"})
        c["references"].append({"ref_id": "R3", "doc_id": "RDSO_No_Such_Letter",
                                "title": "?", "relevance": "unknown doc"})
    errs = validate(case(bad))
    check("page beyond a 2-page document rejected", "$.references[0].pages[0]" in paths(errs), errs)
    check("pages outside a chapter's range rejected",
          ["$.references[1].pages[0]", "$.references[1].pages[1]"] == paths(errs)[1:3], errs)
    check("unknown doc_id rejected", "$.references[2].doc_id" in paths(errs), errs)
    check("null doc_id is allowed", validate(case(lambda c: c["references"][0].update(doc_id=None))) == [])


def test_coach_formation():
    def ok(c):
        c["steps"][0]["view"].update(coach_type="TC", coach_position="C14")
    check("C14 TC matches the formation", validate(case(ok)) == [], validate(case(ok)))

    def bad(c):
        c["incident"]["coach_position"] = "C3"          # C3 is a TC
        c["steps"][0]["view"].update(coach_type="NDTC", coach_position="C16")
    errs = validate(case(bad))
    check("position/type mismatch rejected in incident and view",
          paths(errs) == ["$.incident.coach_position", "$.steps[0].view.coach_position"], errs)
    check("message names the expected type", "C3 is TC" in errs[0]["message"], errs)

    # the ICF formation revised 12/2021: the two NDTCs meet in the middle, at C8 and C9
    check("C8 NDTC matches the 16-car formation",
          validate(case(lambda c: c["steps"][0]["view"].update(coach_type="NDTC", coach_position="C8"))) == [])

    def beyond(c):
        c["parts"][0]["location"]["coach_position"] = "C17"
        c["steps"][0]["view"].update(coach_type="NDTC", coach_position="C13")
    errs = validate(case(beyond))
    check("a 16-car case may not name C17, and C13 is no NDTC there",
          paths(errs) == ["$.parts[0].location.coach_position", "$.steps[0].view.coach_position"], errs)
    check("message names the rake length", "16-coach rake" in errs[0]["message"], errs)

    def twenty(c):
        c["incident"]["formation"] = "VB-20"
        c["parts"][0]["location"]["coach_position"] = "C17"
        c["steps"][0]["view"].update(coach_type="NDTC", coach_position="C13")
        c["steps"][1]["view"].update(coach_type="DTC", coach_position="C20")
    check("a 20-car case: C13 is its third NDTC, C20 its rear DTC", validate(case(twenty)) == [],
          validate(case(twenty)))
    check("an 8-car case: C8 is its rear DTC",
          validate(case(lambda c: (c["incident"].update(formation="VB-8"),
                                   c["steps"][0]["view"].update(coach_type="DTC", coach_position="C8")))) == [])
    errs = validate(case(lambda c: (c["incident"].update(formation="VB-8"),
                                    c["steps"][0]["view"].update(coach_type="NDTC", coach_position="C9"))))
    check("and it has no C9", paths(errs) == ["$.steps[0].view.coach_position"], errs)
    lab = lambda f, *ns: [coach_label({"formation": f}, f"C{n}") for n in ns]
    check("painted labels", lab("VB-8", *range(1, 9)) == ["C1", "C2", "E1", "C3", "C4", "C5", "C6", "C7"]
          and lab("VB-16", 7, 8, 9, 10, 14, 16) == ["C7", "E1", "E2", "C8", "C12", "C14"]
          and lab("VB-20", 13, 19, 20) == ["C11", "C17", "C18"] and lab("NBRR", 9) == ["C9"])
    check("a Namo Bharat case: no formation to check, any type at C1..C20",
          validate(case(lambda c: c["incident"].update(formation="NBRR", coach_position="C3", coach_type="MC"))) == [])
    check("C21 is no coach position",
          paths(validate(case(lambda c: c["incident"].update(coach_position="C21")))) == ["$.incident.coach_position"])


def test_no_redaction():
    def named(c):
        del c["provenance"]["redaction_done"]
        c["timeline"] = [{"time": "11:20", "event": "Parking brake overridden from the C18 cab",
                          "actor": "TMR M. Somasekhar/SC (8790993471)"}]
    check("a case keeps names and phone numbers, with no redaction flag", validate(case(named)) == [],
          validate(case(named)))
    check("an older case with redaction_done false is still valid",
          validate(case(lambda c: c["provenance"].update(redaction_done=False))) == [])


if __name__ == "__main__":
    for name, fn in sorted(globals().items()):
        if name.startswith("test_") and callable(fn):
            print(name)
            fn()
    print()
    if _fails:
        print(f"{len(_fails)} FAILED: {_fails}")
        raise SystemExit(1)
    print("all case validation tests passed")
