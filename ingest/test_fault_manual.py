"""The fault-list reader (fault_manual.py), on a two-page PDF drawn here.

    python -m pytest ingest/test_fault_manual.py -q
"""
import fitz
import pytest

import fault_manual

ENTRY = {"doc_id": "T"}


def _pdf(path, second="2.2", code="1062"):
    doc = fitz.open()
    for rows in ([
        (60, 100, "2.1 Cock Opened"), (60, 120, "Fault Code: 1061 , 5157"), (300, 120, "Schematic: ED 1348"),
        (60, 140, "Location:"), (60, 155, "DTC-CRW"), (60, 180, "Check:"),
        (90, 195, "1. Pressure shall be"), (90, 210, "6.3 bar at the switch."), (90, 225, "2. Check the wiring."),
        (290, 780, "141")], [
        (90, 100, "3. Replace the card."),          # the last check of 2.1 runs over the page
        (60, 140, f"{second} Next Fault"), (60, 160, f"Fault Code: {code}"), (300, 160, "Schematic: ED 1349"),
        (60, 180, "Location:"), (60, 195, "MC-ECC"), (60, 220, "Check:"), (90, 235, "1. Check the relay."),
        (290, 780, "142")]):
        page = doc.new_page(width=595, height=842)
        for x, y, t in rows:
            page.insert_text((x, y), t, fontsize=10)
    doc.save(path)
    return str(path)


def test_each_fault_is_complete_and_on_its_own_page(tmp_path):
    sections, stats = fault_manual.extract(_pdf(tmp_path / "a.pdf"), ENTRY)
    assert [(s["section"], s["page_start"]) for s in sections] == [("Cock Opened", 1), ("Next Fault", 2)]
    text = sections[0]["blocks"][0]["text"]
    assert text == ("2.1 Cock Opened\nFault Code: 1061 , 5157\nLocation: DTC-CRW\nCheck:\n"
                    "1. Pressure shall be 6.3 bar at the switch.\n2. Check the wiring.\n3. Replace the card.\n"
                    "Schematic: ED 1348")
    assert [s["printed"] for s in stats] == ["141", "142"]


@pytest.mark.parametrize("broken", [{"second": "2.3"}, {"code": ""}])
def test_a_gap_or_a_missing_code_stops_the_build(tmp_path, broken):
    with pytest.raises(SystemExit):
        fault_manual.extract(_pdf(tmp_path / "b.pdf", **broken), ENTRY)
