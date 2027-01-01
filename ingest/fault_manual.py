"""
fault_manual.py — reads a manual that is one long list of faults (Medha IM-430, in
IRCAMTECH's Troubleshooting Manual Vol-1): each fault has a numbered title, then
Fault Code, Schematic, Location and Check.

The general reader (parse_pdf.extract) sees each fault as a ruled table and copies its
checks twice. Here every page becomes one section with its faults written out in order,
so a passage is complete and cites its own page. Chosen by "layout": "fault_list" in
doc_registry. Returns what extract() returns.
"""
import re

import fitz

from chunker import TARGET_HI
from parse_pdf import normalize_symbols, page_span

_TITLE = re.compile(r"^(\d\.\d{1,3})\s+(\S.*)$")
_LEFT = re.compile(r"^(.*?)\s*Fault\s*Code\s*:(.*?)Location\s*:?\s*\n(.*)$", re.S)     # left column, under the title
_RIGHT = re.compile(r"Schematic\s*:(.*)$", re.S)
MARGIN = 80            # titles start at the margin; a step that wraps to "6.3 bar" does not
COLUMN = 250           # the schematic stands to the right of this, code and location to the left
HEAD, FOOT = 72, 745   # the running title and the page number lie outside


def _lines(page):
    rows = []
    for b in page.get_text("dict")["blocks"]:
        for ln in b.get("lines", []):
            x, y = ln["bbox"][0], ln["bbox"][1]
            text = normalize_symbols("".join(s["text"] for s in ln["spans"])).strip()
            if text and HEAD < y < FOOT:
                rows.append((round(y), round(x), text))
    return [(x, t) for _, x, t in sorted(rows)]


def _one(s):
    return re.sub(r"\s+", " ", s).strip(" ,")


def _checks(s):
    """A step to a line; a wrapped line joins the step above it."""
    out = []
    for ln in s.strip().splitlines():
        if out and not re.match(r"\s*\d{1,2}[.)]\s", ln) and not out[-1].endswith("."):
            out[-1] += " " + ln.strip()
        else:
            out.append(ln.strip())
    return "\n".join(out)


def extract(path, entry):
    doc = fitz.open(path)
    first, last = page_span(entry, len(doc))
    faults, intro, stats = [], [], []      # fault: {page, num, left, right, check}
    for p in range(first, last + 1):
        page = doc[p - 1]
        m = re.search(r"(?m)^\s*(\d{1,3})\s*$", page.get_text("text", clip=fitz.Rect(0, FOOT, page.rect.width, page.rect.height)))
        stats.append({"page": p, "chars": len(page.get_text()), "big_images": 0, "ocr_merged": False, "printed": m.group(1) if m else ""})
        for x, t in _lines(page):
            m = _TITLE.match(t)
            if m and x < MARGIN and int(m.group(1)[0]) >= 2:
                faults.append({"page": p, "num": m.group(1), "left": m.group(2), "right": "", "check": None})
            elif not faults:
                intro.append((p, t))
            elif re.match(r"(Chapter \d+|THIS PAGE IS INTENTIONALLY)", t):
                continue
            elif re.match(r"Check\s*:", t):
                faults[-1]["check"] = t.split(":", 1)[1]
            else:                          # a check can run on to the next page
                part = "check" if faults[-1]["check"] is not None else "right" if x > COLUMN else "left"
                faults[-1][part] += "\n" + t
    sections = []
    for p in sorted({p for p, _ in intro}):
        sections.append({"section": "Introduction", "section_num": "1", "page_start": p,
                         "blocks": [{"type": "text", "text": "\n".join(t for q, t in intro if q == p), "page": p}]})
    bad = []
    for f in faults:
        left, right = _LEFT.match(f["left"]), _RIGHT.search(f["right"])
        if not (left and right and f["check"] and re.search(r"\d", left.group(2))):
            bad.append((f["page"], f["num"]))
            continue
        (title, code, place), schematic, check = left.groups(), right.group(1), f["check"]
        f["title"] = _one(title)
        f["text"] = (f"{f['num']} {f['title']}\nFault Code: {_one(code)}\nLocation: {_one(place)}\n"
                     f"Check:\n{_checks(check)}\nSchematic: {_one(schematic)}")
    nums = {}
    for f in faults:
        nums.setdefault(int(f["num"].split(".")[0]), []).append(int(f["num"].split(".")[1]))
    bad += [f"chapter {c}: numbers missing or repeated" for c, n in nums.items() if sorted(n) != list(range(1, len(n) + 1))]
    if bad:
        raise SystemExit(f"{entry['doc_id']}: {len(bad)} faults not read as number, code, schematic, location, check: {bad[:12]}")
    for p in sorted({f["page"] for f in faults}):
        fs = [f for f in faults if f["page"] == p]
        # a page is one passage; a page too long for one is cut between its faults, not inside one
        for group in ([fs] if sum(len(f["text"]) for f in fs) <= TARGET_HI else [[f] for f in fs]):
            sections.append({"section": "; ".join(f["title"] for f in group), "section_num": "", "page_start": p,
                             "blocks": [{"type": "text", "text": "\n\n".join(f["text"] for f in group), "page": p}]})
    print(f"{entry['doc_id']}: {len(faults)} faults on {len({f['page'] for f in faults})} pages")
    return sections, stats
