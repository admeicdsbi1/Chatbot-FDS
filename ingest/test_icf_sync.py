"""Tests for the check of ICF's Vande Bharat page (icf_sync.py). No network, no PDFs.

    cd ingest && python -m pytest test_icf_sync.py -q
"""
import json

import pytest

import icf_sync as I

ROW = ("<tr><td>{n}</td><td>Mechanical</td><td>{no}</td><td>Door &amp; latch</td>"
       "<td><a href='files/{f}' target='_blank'>View</a></td></tr>")


def row(no="A-2027 01", f="CAI A-2027-01_abc.pdf", **k):
    return {"dept": "Mechanical", "no": no, "title": "Door & latch", "file": f, **k}


def test_rows_are_read_as_icf_writes_them():
    page = "<table><tr><th>ID</th></tr>" + ROW.format(n=1, no="B-2023 03 Dated: 25/02/2023", f="CAI B-2023-03_x.pdf") \
        + "<tr><td>2</td><td>Mechanical</td><td>A-2026 05</td><td>Ring</td><td></td></tr></table>"
    assert I.rows_of(page) == [row("B-2023 03 Dated: 25/02/2023", "CAI B-2023-03_x.pdf"),
                               {"dept": "Mechanical", "no": "A-2026 05", "title": "Ring", "file": None}]


@pytest.mark.parametrize("name", ["../x.pdf", "..\\x.pdf", "a/b.pdf", "x.exe", "C:x.pdf"])
def test_a_link_that_is_not_a_plain_pdf_of_the_page_is_never_a_file_name(name):
    assert I.rows_of(ROW.format(n=1, no="A-2027 01", f=name))[0]["file"] is None


@pytest.mark.parametrize("typed, is_", [
    ("B-2023 03 Dated: 25/02/2023", "B-2023/03"), ("A-2023/12", "A-2023/12"), ("CAI-B-2025-08 Dt;30.07.2025", "B-2025/08"),
    ("CAI B-2024-15", "B-2024/15"), ("VB/SMI/E/01 Dated : 07.07.2023", "SMI/E/01"), ("ICF/MD/SPEC-437", None),
])
def test_numbers_are_read_in_every_way_icf_types_them(typed, is_):
    assert I.number(typed) == is_


def test_new_gone_and_kept_rows():
    old = [row(first_seen="2026-12-30", status="new", skip="LHB"), row("A-2027 02", "b.pdf", first_seen="2026-12-30", status="held")]
    recs, new, gone = I.merge(old, [row(), row("A-2027 03", "c.pdf")], "2027-01-05")
    assert [r["no"] for r in new] == ["A-2027 03"] and [r["no"] for r in gone] == ["A-2027 02"]
    assert recs[0]["skip"] == "LHB" and recs[0]["first_seen"] == "2026-12-30"
    assert recs[1]["first_seen"] == "2027-01-05" and recs[2]["gone"] == "2027-01-05"
    recs, new, gone = I.merge(recs, [row(), row("A-2027 03", "c.pdf")], "2027-01-06")
    assert not new and not gone and recs[2]["gone"] == "2027-01-05"     # said once, then only remembered


def test_every_status():
    seen, docs, nos = {}, {"h1": "DOC1"}, {"A-2027/01": ["DOC1"]}
    recs = [row(sha256="h1"), row("A-2027 09", "c.pdf", sha256="h1"), row(f="d.pdf", sha256="h2"),
            row("A-2027 05", "e.pdf", sha256="h3"), row("A-2027 06", "f.pdf"), row("A-2027 07", None)]
    for r in recs:
        I.classify(r, docs, nos, seen)
    assert [r["status"] for r in recs] == ["held", "same as", "other copy", "new", "no link", "no file"]
    assert recs[1]["of"] == "A-2027 01" and recs[2]["doc"] == "DOC1"


def test_the_committed_record_agrees_with_the_library():
    """A document marked held is in the registry; every CAI of ICF's page is in the library or has a reason not to be."""
    from doc_registry import REGISTRY
    recs = json.load(open(I.STATE, encoding="utf-8"))
    ids = {e["doc_id"] for e in REGISTRY}
    assert len(recs) >= I.FEWEST and all(r["doc"] in ids for r in recs if r.get("doc"))
    assert len({I.key(r) for r in recs}) == len(recs)
