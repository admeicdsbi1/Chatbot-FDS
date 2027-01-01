"""The date of every paper is the one printed on it, and every data file says the same. No API, no quota.

    cd ingest && python -m pytest test_document_dates.py -q
"""
import datetime
import json
import os

import pytest

import build_cards as C
import doc_registry

LETTERS = {"coach_alteration_instruction", "special_maintenance_instruction", "instruction_letter",
           "circular", "correction_slip", "maintenance_instruction"}
REG = {e["doc_id"]: doc_registry.full(e) for e in doc_registry.REGISTRY}


def is_full(date):
    try:
        return bool(datetime.date.fromisoformat(date))
    except ValueError:
        return False


def test_every_letter_has_its_full_date():
    """A year taken from the file name is not the date of a letter: read page 1."""
    assert {d: e["issue_date"] for d, e in REG.items() if e["doc_type"] in LETTERS and not is_full(e["issue_date"])} == {}


@pytest.mark.parametrize("field", ["issue_date", "letter_no"])
def test_the_library_list_and_the_passages_agree_with_the_registry(field):
    with open(os.path.join(C.ROOT, "backend", "data", "documents.json"), encoding="utf-8") as f:
        rows = json.load(f)
    for where, got in (("documents.json", rows), ("chunks_merged.jsonl", C.load(C.CHUNKS))):
        assert {(r["doc_id"], r[field]) for r in got if r[field] != REG[r["doc_id"]][field]} == set(), where
