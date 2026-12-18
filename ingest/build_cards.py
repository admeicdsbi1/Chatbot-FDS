"""
build_cards.py — component cards for the major Vande Bharat parts.

A card has two kinds of content, kept apart on purpose:

  Basics ("what it is", "how it works") are written by hand in ingest/cards_basics.json,
  in our own words, from the IRCAMTECH Train-18 handbook (Nov 2018) and Wikipedia.
  They explain principles only: no values, limits or steps.

  Everything a maintainer acts on comes from the Indian Railways documents in the
  knowledge base (backend/data/chunks_merged.jsonl), each line with its page:
    - schedule: the activities of the maintenance matrix in Correction Slip-1 to the
      VBE Trainset (V2.0) manual, with the schedules each one is ticked for;
    - common failures: the defect / cause / correction rows of the IRCAMTECH
      Troubleshooting Manual Vol-2 (2023);
    - safety and isolation: the instructions listed for the card, at their pages.

Which matrix groups, troubleshooting sections and instructions belong to a card is
written in cards_basics.json, so a reviewer can see and correct the mapping.

Run after the knowledge base or cards_basics.json changes, and commit the output:
    python ingest/build_cards.py               # write the cards
    python ingest/build_cards.py --inventory   # print every matrix group and troubleshooting section
"""
import argparse
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_part_refs import superseded_keys  # noqa: E402

CHUNKS = os.path.join(ROOT, "backend", "data", "chunks_merged.jsonl")
PARTS = os.path.join(ROOT, "backend", "data", "parts.json")
BASICS = os.path.join(ROOT, "ingest", "cards_basics.json")
REFS = os.path.join(ROOT, "frontend", "public", "viewer", "part-refs.json")
OUT = os.path.join(ROOT, "frontend", "data", "cards.json")
INDEX = os.path.join(ROOT, "frontend", "public", "viewer", "cards-index.json")

SCHEDULE_DOC = "VB_Trainset_Manual_V2_CS1_2026"
TROUBLE_DOC = "VB_Troubleshooting_Manual_Vol2_2023"
# columns of the periodic matrix, then the daily table's own label
COLS = ["T", "M", "Q", "9M", "SS1", "SS2", "SS3"]
TICK = "✓"
MAX_TEXT = 420        # longer activities are cut; the page link has the rest


BROKEN_WORD = re.compile(r"(?<=[a-z])<br\s*/?>(?=[b-z]\b(?![.)]))")   # "Overtemperatur<br>e tripping"


def flat(cell):
    """A table cell as plain text."""
    t = re.sub(r"<br\s*/?>", " ", BROKEN_WORD.sub("", cell))
    t = re.sub(r"\*\*|(?<!\w)_|_(?!\w)|▸|➢|➤|●|•", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def cells_of(line):
    if not line.startswith("|"):
        return None
    cs = line.strip()[1:]
    if cs.endswith("|"):
        cs = cs[:-1]
    cells = cs.split("|")
    if all(re.fullmatch(r"\s*:?-{2,}:?\s*", c) for c in cells if c.strip()) and any(c.strip() for c in cells):
        return None   # a |---| rule
    return cells


def cut(text, n=MAX_TEXT):
    if len(text) <= n:
        return text
    return text[: text.rfind(" ", 0, n)].rstrip(" ,;:") + " …"


def group_title(cells):
    """The title of a bold group row: '**6.1**<br>**Pantograph (SCHUNK) – TC**<br>*marked …' -> ('6.1', 'Pantograph (SCHUNK) – TC')."""
    texts = [c for c in cells if c.strip()]
    if len(texts) < 2 or any(TICK in c for c in cells):
        return None
    words = [flat(c) for c in texts]
    head = words[0] if re.fullmatch(r"\d+(\.\d+)*\.?", words[0]) else ""
    rest = words[1:] if head else words
    if len(rest) < 2 or len(set(rest)) != 1:
        return None
    segs = [flat(s) for s in re.split(r"<br\s*/?>", texts[-1].replace("**", ""))]
    segs = [s for s in segs if s]
    num = head or (segs[0] if segs and re.fullmatch(r"\d+(\.\d+)*\.?", segs[0]) else "")
    title = next((s for s in segs if re.search(r"[A-Za-z]", s) and not s.startswith("*")), "")
    if len(title) > 100:   # an activity repeated across merged cells, not a heading
        return None
    return num.rstrip("."), title.rstrip(" *")


def split_num(title):
    """'12. Traction Motor (TSA/Medha) – MC1,2' -> ('12', 'Traction Motor (TSA/Medha) – MC1,2')."""
    m = re.match(r"(\d+(?:\.\d+)*[A-Z]?)\.?\s+(\S.*)", title)
    return (m.group(1), m.group(2)) if m else ("", title)


def parse_schedule(chunks):
    """The maintenance matrix as groups: [{g, n, p, items: [{x, s, p}]}] in document order.
    Daily safety examination rows are marked s=['D']."""
    groups, cur, seen = [], None, set()

    def open_group(title, num, page):
        nonlocal cur
        n2, title = split_num(title)
        num = num or n2
        if cur and cur["g"] == title and (not num or cur["n"] in ("", num)):
            if num:
                cur["n"] = num
            return
        cur = {"g": title, "n": num, "p": page, "items": []}
        groups.append(cur)
        seen.add(title)

    for c in chunks:
        page = int(c.get("page_num") or 0)
        rows, daily_table = 0, False
        for line in (c.get("text") or "").splitlines():
            cap = CAPTION_RX.match(line.strip())
            if cap:
                daily_table = bool(re.search(r"\bDAILY\b", cap.group(1), re.I))
                continue
            cells = cells_of(line)
            if cells is None:
                continue
            rows += 1
            first = cells[0].strip()
            if first.startswith("▸"):
                title = split_num(flat(first))[1]
                # The chunker repeats the last heading it saw at the top of each chunk. When
                # that heading is an older group (a bold group row came after it), it is stale.
                if rows <= 2 and title in seen and cur and title != cur["g"]:
                    continue
                open_group(flat(first), "", page)
                continue
            joined = " ".join(flat(x) for x in cells)
            if re.search(r"\b(Activities|Maintenance Activity|S\.\s?No|Abbreviation)\b", joined) and TICK not in joined:
                continue   # a header row
            if len(cells) == 3:   # daily table: S.No | Equipment | Activity
                if cur is None or not daily_table:   # the legend, or a small table inside an activity
                    continue
                equip = split_num(flat(cells[1]))[1]
                if equip and equip != cur["g"]:
                    open_group(equip, "", page)
                text = flat(cells[2])
                if text:
                    cur["items"].append({"x": text, "s": ["D"], "p": page})
                continue
            gt = group_title(cells)
            if gt:
                num, title = gt
                if title:
                    open_group(title, num, page)
                continue
            if len(cells) < 4 + len(COLS) - 1 or cur is None:
                continue
            ticks = [TICK in x for x in cells[-len(COLS):]]
            body = cells[: -len(COLS)]
            num_i = next((i for i, x in enumerate(body) if re.fullmatch(r"\s*\d{1,2}\.?\s*", x)), None)
            text = flat(body[num_i + 1]) if num_i is not None and num_i + 1 < len(body) else \
                next((flat(x) for x in reversed(body) if flat(x)), "")
            if num_i is None and cur["items"] and cur["items"][-1]["s"] != ["D"]:
                last = cur["items"][-1]        # a continuation row: more text, sometimes the ticks
                if text:
                    last["x"] = (last["x"] + " " + text).strip()
                if any(ticks):
                    last["s"] = [k for k, t in zip(COLS, ticks) if t or k in last["s"]]
                continue
            if text or any(ticks):
                cur["items"].append({"x": text, "s": [k for k, t in zip(COLS, ticks) if t], "p": page})
    for g in groups:
        for it in g["items"]:
            it["x"] = cut(it["x"])
        g["items"] = [it for it in g["items"] if it["x"]]
    return [g for g in groups if g["items"]]


HEADER_RX = re.compile(r"ERROR\s*/\s*FAULT|POSSIBLE CAUSE|CORRECTIVE ACTION|IMMEDIATE ACTION|^DEFECT$|REASON\(S\)"
                       r"|^SYMPTOMS?$|^TROUBLE ?SHOOTING$|^CODE$|^CAUSE$", re.I)
DEFAULT_COLS = ["Fault", "Cause", "Action"]
CAPTION_RX = re.compile(r"^Table — (.+?):\s*$")
PLACEHOLDER = re.compile(r"\s*Col\d+\s*")   # the chunker's name for a header cell it could not read


def steps(cell):
    """An action cell as separate steps: split at bullets and at 'CHECKUP:'-style keywords."""
    t = re.sub(r"<br\s*/?>", " ", BROKEN_WORD.sub("", cell)).replace("**", " ")
    parts = re.split(r"\s*[•●➢➤]\s*|\s+(?=\b[A-Z]{4,}:)", t)
    return [s for s in (re.sub(r"\s+", " ", p).strip(" ,;") for p in parts) if s]


def parse_troubles(chunks):
    """Troubleshooting tables as {section: {p, cols, rows: [{f, c: [{a: [step], b: [step], p}]}]}}
    in document order. A section is named by its table caption ('TROUBLESHOOTING PANTOGRAPH
    (SCHUNK)'); cols are the table's own headings, since the middle column is a cause in one
    table and an immediate action in another. Two-column tables have no `a`; four-column
    tables (fault | cause | tests and checks | correction) put the checks in `k`."""
    out = {}
    for c in chunks:
        sec = flat(c.get("section") or "")
        page = int(c.get("page_num") or 0)
        for line in (c.get("text") or "").splitlines():
            cap = CAPTION_RX.match(line.strip())
            if cap:
                sec = flat(cap.group(1))
                continue
            cells = cells_of(line)
            if cells is None:
                continue
            cells = ["" if PLACEHOLDER.fullmatch(x) else x for x in cells]
            wide = out.get(sec, {}).get("w") == 4
            if len(cells) == 4 and not wide and not cells[0].strip():
                cells = cells[1:]   # an empty leading column
            if cells[0].strip().startswith("▸") or len(cells) not in (2, 3, 4):
                continue
            words = [flat(x) for x in cells]
            if any(HEADER_RX.search(x) for x in words):
                s = out.setdefault(sec, {"p": page, "cols": None, "rows": []})
                s["cols"] = s["cols"] or [w[:1].upper() + w[1:].lower() for w in words]
                if len(cells) == 4:
                    s["w"] = 4
                continue
            if len(cells) == 4 and not wide:
                continue
            f = words[0]
            a = steps(cells[1]) if len(cells) >= 3 else []
            k = steps(cells[2]) if len(cells) == 4 else None
            b = steps(cells[-1])
            if not (a or b or k):
                continue
            s = out.setdefault(sec, {"p": page, "cols": None, "rows": []})
            rows = s["rows"]
            if not f and rows:
                # the rest of the last fault: a split cell, or the first row of a table carried
                # onto the next page (its merged fault cell read as a header the chunker named Col1)
                f = rows[-1]["f"]
            e = {"a": a, **({"k": k} if k is not None else {}), "b": b, "p": page}
            if rows and rows[-1]["f"] == f:
                rows[-1]["c"].append(e)
            else:
                rows.append({"f": f, "c": [e]})
    for s in out.values():
        s.pop("w", None)
        three = any(x["a"] for r in s["rows"] for x in r["c"])
        s["cols"] = s["cols"] or (DEFAULT_COLS if three else [DEFAULT_COLS[0], DEFAULT_COLS[2]])
    return out


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f) if path.endswith(".json") else [json.loads(line) for line in f]


def doc_meta(c):
    return {"t": c.get("title") or c["doc_id"], "u": c.get("download_url") or "",
            "n": c.get("letter_no") or "", "dt": c.get("issue_date") or "",
            **({"draft": True} if c.get("status") == "draft" else {})}


def live_docs(chunks):
    """The Vande Bharat documents still in force, each as its chunks in page order."""
    vb = [c for c in chunks if "Vande Bharat" in (c.get("coach_type") or [])]
    gone = superseded_keys(vb)
    live = [c for c in vb if c["doc_id"] not in gone and f"{c['doc_id']}@p{c.get('page_num')}" not in gone]
    by_doc = {}
    for i, c in enumerate(live):
        by_doc.setdefault(c["doc_id"], []).append((int(c.get("page_num") or 0), i, c))
    for v in by_doc.values():
        v.sort(key=lambda t: (t[0], t[1]))
    return {d: [t[2] for t in v] for d, v in by_doc.items()}


def build(chunks, parts, basics, refs):
    ordered = live_docs(chunks)
    for d in (SCHEDULE_DOC, TROUBLE_DOC):
        if d not in ordered:
            raise SystemExit(f"{d} is not live in the knowledge base")
    schedule = parse_schedule(ordered[SCHEDULE_DOC])
    troubles = parse_troubles(ordered[TROUBLE_DOC])
    pages = {d: {int(c.get("page_num") or 0) for c in cs} for d, cs in ordered.items()}

    names = {p["part_id"]: p for p in parts}
    docs, cards, problems = {}, {}, []

    def use_doc(d):
        docs.setdefault(d, doc_meta(ordered[d][0]))

    for pid, b in basics["cards"].items():
        if pid not in names:
            problems.append(f"{pid}: not in parts.json")
            continue
        card = {"id": pid, "name": names[pid]["name"], "short": b["short"],
                "coaches": names[pid]["coach_types"], "layer": names[pid]["layer"],
                "what": b["what"], "how": b["how"],
                "cite": b["cite"], "schedule": [], "faults": [], "safety": []}
        for rule in b.get("schedule", []):
            rx = re.compile(rule.get("g", ""), re.I)
            nx = re.compile(rule.get("n", ""))
            lo, hi = rule.get("pages", [0, 10 ** 6])
            hit = [g for g in schedule if rx.search(g["g"]) and nx.search(g["n"]) and lo <= g["p"] <= hi]
            if not hit:
                problems.append(f"{pid}: no schedule group matches {rule}")
            for g in hit:
                daily = all(it["s"] == ["D"] for it in g["items"])
                card["schedule"].append({"g": rule.get("label") or g["g"], "n": g["n"], "daily": daily,
                                         "p": g["p"], "items": g["items"]})
        if card["schedule"]:
            use_doc(SCHEDULE_DOC)
        for rx_s in b.get("troubleshooting", []):
            rx = re.compile(rx_s, re.I)
            hit = [(s, v) for s, v in troubles.items() if rx.search(s)]
            if not hit:
                problems.append(f"{pid}: no troubleshooting section matches {rx_s!r}")
            for s, v in hit:
                card["faults"].append({"sec": s, "p": v["p"], "cols": v["cols"], "rows": v["rows"]})
        if card["faults"]:
            use_doc(TROUBLE_DOC)
        for s in b.get("safety", []):
            d = s["d"]
            if d not in ordered:
                problems.append(f"{pid}: safety document {d} is not live")
                continue
            p = s.get("p")
            if not p and s.get("find"):   # the first page past the index that has the phrase
                fx = re.compile(s["find"], re.I)
                p = next((int(c.get("page_num") or 0) for c in ordered[d]
                          if not re.fullmatch(r"\s*(INDEX|CONTENTS?)\s*", c.get("section") or "", re.I)
                          and fx.search(c.get("text") or "")), None)
                if p is None:
                    problems.append(f"{pid}: {d} has no page with {s['find']!r}")
            p = p or min(pages[d])
            if p not in pages[d]:
                problems.append(f"{pid}: {d} has no page {p}")
            use_doc(d)
            card["safety"].append({"d": d, "p": p, "x": s["x"]})
        r = refs.get("counts", {}).get(pid, {})
        card["library"] = {"documents": r.get("documents", 0), "passages": r.get("passages", 0)}
        cards[pid] = card
    return {
        "about": "Component cards; basics written by hand (ingest/cards_basics.json), "
                 "everything else from the Indian Railways documents; built by ingest/build_cards.py",
        "schedules": {k: v for k, v in basics["schedules"].items() if not k.startswith("_")},
        "schedules_p": basics["schedules"]["_p"],   # the page of the schedule document that defines them
        "schedule_doc": SCHEDULE_DOC, "trouble_doc": TROUBLE_DOC,
        "sources": basics["sources"],
        "docs": {d: docs[d] for d in sorted(docs)},
        "cards": cards,
    }, problems, schedule, troubles


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--inventory", action="store_true", help="print every matrix group and troubleshooting section")
    ap.add_argument("--out", default=OUT)
    ap.add_argument("--index", default=INDEX)
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    res, problems, schedule, troubles = build(load(CHUNKS), load(PARTS), load(BASICS), load(REFS))
    if a.inventory:
        for g in schedule:
            print(f"S p{g['p']:>3} {g['n']:>6} {len(g['items']):>3}  {g['g'][:90]}")
        for s, v in troubles.items():
            print(f"F p{v['p']:>3} {len(v['rows']):>3} rows  {s[:90]}")
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    with open(a.out, "w", encoding="utf-8", newline="\n") as f:
        json.dump(res, f, ensure_ascii=False, indent=1)
        f.write("\n")
    index = {pid: c["short"] for pid, c in res["cards"].items()}
    with open(a.index, "w", encoding="utf-8", newline="\n") as f:
        json.dump(index, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    for pid, c in res["cards"].items():
        print(f"{pid:7s} schedule {len(c['schedule']):2d} groups {sum(len(g['items']) for g in c['schedule']):3d} items"
              f" | faults {sum(len(f['rows']) for f in c['faults']):3d} | safety {len(c['safety'])}  {c['short']}")
    print(f"{len(res['cards'])} cards, {os.path.getsize(a.out) / 1024:.0f} KB -> {os.path.relpath(a.out, ROOT)}")
    for p in problems:
        print("PROBLEM:", p)
    if problems:
        sys.exit(1)


if __name__ == "__main__":
    main()
