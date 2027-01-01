"""Tests for the CAI explainer's data (build_cai.py). No API, no quota.

    cd ingest && python -m pytest test_cai.py -q
"""
import copy
import os

import pytest

import build_cai as B
import build_cards as C


@pytest.fixture(scope="module")
def src():
    docs = {d: C.doc_meta(cs[0]) for d, cs in C.live_docs(C.load(C.CHUNKS)).items()}
    return B.entries(), docs, C.load(C.PARTS)


def test_the_entries_have_no_problems_and_every_cai_of_the_library_is_explained(src):
    items, docs, parts = src
    assert B.check(items, docs, parts) == []
    assert {d for d in docs if d.startswith("VB_CAI_")} == {e["doc"] for e in items}


def test_number_and_date_agree_with_the_library(src):
    items, docs, _ = src
    for e in items:
        assert e["no"] in docs[e["doc"]]["n"] or e["no"] in docs[e["doc"]]["t"], e["id"]
        assert e["date"] == docs[e["doc"]]["dt"] and e["date"][:4] == e["no"][2:6], e["id"]
        # ICF has used one number twice (A-2023/12); the second one's id goes on with a word of its own
        plain = e["no"].lower().replace("/", "-")
        assert e["id"] == plain or (e["id"].startswith(plain + "-") and plain in {x["id"] for x in items}), e["id"]


@pytest.mark.parametrize("change, says", [
    (lambda e: e.update(crux=""), "missing"),
    (lambda e: e.update(doc="VB_CAI_None"), "not in the library"),
    (lambda e: e.update(cat="C"), "category"),
    (lambda e: e.update(date="2023-01-01"), "but the library"),
    (lambda e: e["view"].update(part="VB-9.9"), "is not a part"),
    (lambda e: e["view"].update(coach="DTC"), "does not cover"),
    (lambda e: e["steps"][0].update(p=99), "page 99"),
    (lambda e: e["steps"][0].update(fig=50), "figure 50"),
    (lambda e: e["steps"][0].pop("p"), "page None"),
    (lambda e: e["figs"][0].update(at=[2, 50, 10, 40, 20]), "box"),
    (lambda e: e.update(related=["a-1999-01"]), "related"),
])
def test_a_wrong_entry_is_reported(src, change, says):
    items, docs, parts = src
    bad = copy.deepcopy(items)
    change(next(e for e in bad if e["id"] == "b-2023-03"))
    assert any(p.startswith("b-2023-03") and says in p for p in B.check(bad, docs, parts, lambda d: 10))


def test_the_committed_page_data_and_pictures_match_the_entries(src):
    items, docs, parts = src
    made = C.load(B.OUT)
    sizes = {f["src"].split("/")[-1]: [f["w"], f["h"]] for x in made["items"] for f in x["figs"]}
    assert B.build(items, docs, parts, sizes, C.load(C.OUT)["cards"]) == made, "run python ingest/build_cai.py"
    assert {f for f in os.listdir(B.PICS) if f.endswith(".webp")} == set(sizes)
