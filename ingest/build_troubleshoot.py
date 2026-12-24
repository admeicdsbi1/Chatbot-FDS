"""
build_troubleshoot.py — the data of the troubleshooting explorer (/troubleshoot).

Two sources, both Indian Railways documents in the knowledge base:
  - every fault table of the IRCAMTECH Troubleshooting Manual Vol-2 (2023): fault, then
    each possible cause with its checks and correction, under the table's own headings;
  - the driver-display fault procedures of the SMI En-route Troubleshooting (No. 18),
    linked at the page where each starts (their steps sit among screen images, so they
    are opened in the document rather than retyped).

Where each one sits on the 3D coach is written by hand in ingest/troubleshoot_map.json,
for a reviewer to check. The tables are parsed by build_cards.parse_troubles, the same
parser the component cards use.

Run after the knowledge base or the map changes, and commit the output:
    python ingest/build_troubleshoot.py
"""
import argparse
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_cards as C  # noqa: E402

MAP = os.path.join(C.ROOT, "ingest", "troubleshoot_map.json")
SCENES = os.path.join(C.ROOT, "ingest", "ddu_scenes.json")   # driver-display scenes, see attach_scenes
SCREEN_TEXT = os.path.join(C.ROOT, "ingest", "ddu_screen_text.json")   # see screen_pages
OUT = os.path.join(C.ROOT, "frontend", "data", "troubleshoot.json")
# the camera presets of the viewer bridge (frontend/public/viewer/viewer-bridge.js CAMERAS)
CAMERAS = {"exploded", "assembled", "elevation", "underframe", "bogie", "saloon", "cab-nose", "roof", "plan"}
INDEX = os.path.join(C.ROOT, "frontend", "public", "viewer", "troubleshoot-index.json")


def index_of(res):
    """part_id -> where the explorer opens for it: its first equipment table, else its first
    driver-display procedure. The 3D viewer's part panel links there."""
    out = {}
    for g in res["groups"]:
        if g.get("part"):
            out.setdefault(g["part"], g["id"])
    for e in res["enroute"]["items"]:
        if e.get("part"):
            out.setdefault(e["part"], "driver/" + e["id"])
    return out


def slug(name):
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def plain(text):
    """Page text with table rules and bold marks removed, for phrase checks."""
    return re.sub(r"\s+", " ", re.sub(r"\*\*|\||-{3,}", " ", text))


def words(s):
    return re.findall(r"[a-z0-9]+", s.lower())


def on_page(phrase, text, p, pdf=None):
    """The words of a quoted phrase that are not in the SMI text of page p or a page beside it (the
    knowledge base's page numbers drift by one where a screen image sits between pages). Words the
    knowledge base's text lost (it dropped some bold lines) are looked up in the PDF's own text layer, with
    the help-screen text read off the pictures (see with_screens)."""
    win = (p - 1, p, p + 1)
    near = set(words(" ".join(text.get(q, "") for q in win)))
    if pdf:
        near |= set(words(" ".join(pdf.get(q, "") for q in win)))
    return [w for w in words(phrase) if w not in near]


def pdf_pages(doc_id):
    """page -> text of a library PDF, when the PDF is on this machine (Documents/ is not in git)."""
    import doc_registry
    entry = next((d for d in doc_registry.REGISTRY if d["doc_id"] == doc_id), None)
    path = entry and os.path.join(doc_registry.DOCUMENTS_ROOT, entry["path"])
    if not path or not os.path.exists(path):
        return None
    import fitz
    with fitz.open(path) as d:
        return {i + 1: pg.get_text() for i, pg in enumerate(d)}


def screen_pages(path=SCREEN_TEXT):
    """page -> the help-screen text read off its picture, where the knowledge base and the text layer lost
    it (ingest/ddu_screen_text.json, checked by a second read with ingest/check_screen_text.py)."""
    return {int(p): " ".join(lines) for p, lines in C.load(path)["pages"].items()}


def with_screens(pdf, screens):
    """The PDF's page texts with each page's help-screen text added."""
    pdf = pdf or {}
    return {p: f"{pdf.get(p, '')} {screens.get(p, '')}" for p in set(pdf) | set(screens)}


def attach_scenes(items, scenes, text, names, problems, pdf=None):
    """Adds each driver-display scene (ingest/ddu_scenes.json) to its procedure as `ddu`."""
    by_id = {i["id"]: i for i in items}
    for sid, s in scenes.items():
        if sid not in by_id:
            problems.append(f"scene {sid}: no en-route procedure has this id")
            continue
        tp = s.get("text_p", s["screen_p"])   # where the knowledge base files the screen's text, if not by its picture
        quotes = [(f, s["faults_p"]) for f in s["faults"]] + [(s["title"], tp)]
        quotes += [(s["effect"], s["faults_p"])] if s.get("effect") else []
        quotes += [(s["lamp"], s["faults_p"])] if s.get("lamp") else []
        quotes += [(c, tp) for c in s.get("conditions", [])] + [(k, s["screen_p"]) for k in s["softkeys"]]
        quotes += [(st["t"], st["p"]) for st in s["steps"]] + [(st["case"], st["p"]) for st in s["steps"] if st.get("case")]
        for q, p in quotes:
            miss = on_page(q, text, p, pdf)
            if miss:
                problems.append(f"scene {sid}: p{p} does not have {q[:60]!r} (missing {miss[:5]})")
        if s["unit"] not in ("coach", "bu"):
            problems.append(f"scene {sid}: unit {s['unit']!r}")
        if s.get("start") is not None and s["start"] not in range(1, 17):
            problems.append(f"scene {sid}: start {s['start']!r} is not a coach of the 16-coach rake")
        for n, st in enumerate(s["steps"], 1):
            where = f"scene {sid} step {n}"
            if st["at"] not in ("fault", "cab", "bu"):
                problems.append(f"{where}: at {st['at']!r}")
            if st.get("key") and st["key"] not in s["softkeys"]:
                problems.append(f"{where}: softkey {st['key']!r} is not on the screen")
            if st.get("cam") and st["cam"] not in CAMERAS:
                problems.append(f"{where}: no viewer camera {st['cam']!r}")
            if (st.get("where") or st.get("near")) and not (st.get("ask") or st.get("site")):
                problems.append(f"{where}: an uncertain place needs a question for the site review ('ask')")
            pid = st.get("part")
            if not pid:
                if not st.get("where"):
                    problems.append(f"{where}: no part and no note saying where")
                continue
            if pid not in names:
                problems.append(f"{where}: {pid} is not in parts.json")
                continue
            need = {"cab": {"DTC"}, "bu": {"DTC", "NDTC"}, "fault": {"DTC", "MC", "TC", "NDTC"}}[st["at"]]
            if not need <= set(names[pid]["coach_types"]):
                problems.append(f"{where}: {pid} is not on every coach type the step can be shown on ({sorted(need)})")
            st["pn"] = names[pid]["name"]
            st["layer"] = names[pid]["layer"]
        by_id[sid]["ddu"] = s


def build(chunks, parts, m, cards, scenes=None):
    ordered = C.live_docs(chunks)
    names = {p["part_id"]: p for p in parts}
    problems, docs = [], {}
    for d in (C.TROUBLE_DOC, m["enroute"]["doc"]):
        if d not in ordered:
            raise SystemExit(f"{d} is not live in the knowledge base")
        docs[d] = C.doc_meta(ordered[d][0])
    troubles = C.parse_troubles(ordered[C.TROUBLE_DOC])

    def place(item, where):
        pid = item.get("part")
        if pid is None:
            return {}
        if pid not in names:
            problems.append(f"{where}: {pid} is not in parts.json")
            return {}
        out = {"part": pid, "pn": names[pid]["name"], "coach": names[pid]["coach_types"][0],
               "layer": names[pid]["layer"]}
        if item.get("near"):
            out["near"] = True
        if item.get("cam"):
            if item["cam"] not in CAMERAS:
                problems.append(f"{where}: no viewer camera {item['cam']!r}")
            out["cam"] = item["cam"]
        if pid in cards:
            out["card"] = True
        return out

    groups, used = [], set()
    for g in m["groups"]:
        rx = re.compile(g["sec"], re.I)
        hit = [s for s in troubles if rx.search(s)]
        if len(hit) != 1:
            problems.append(f"{g['name']}: {len(hit)} sections match {g['sec']!r} {hit}")
            continue
        s = hit[0]
        used.add(s)
        t = troubles[s]
        if not t["rows"]:
            problems.append(f"{g['name']}: section {s!r} has no rows")
        groups.append({"id": slug(g["name"]), "name": g["name"], "sec": s, "p": t["p"],
                       "cols": t["cols"], "rows": t["rows"], **place(g, g["name"])})
    ignore = [re.compile(x, re.I) for x in m.get("ignore", [])]
    for s in troubles:
        if s not in used and not any(x.search(s) for x in ignore):
            problems.append(f"section {s!r} is in the manual but not in the map")

    smi = m["enroute"]["doc"]
    text = {}
    for c in ordered[smi]:
        p = int(c.get("page_num") or 0)
        text[p] = text.get(p, "") + " " + plain(c.get("text") or "")
    items = []
    for it in m["enroute"]["items"]:
        p = it["p"]
        if p not in text:
            problems.append(f"{it['t']}: {smi} has no page {p}")
        elif not re.search(re.escape(it["find"]), text[p], re.I):
            problems.append(f"{it['t']}: {smi} p{p} does not have {it['find']!r}")
        items.append({"id": slug(it["t"]), "t": it["t"], "p": p, **place(it, it["t"])})
    pages = [i["p"] for i in items]
    if pages != sorted(pages):
        problems.append("en-route procedures are not in page order")
    if scenes is not None:
        attach_scenes(items, scenes, text, names, problems, with_screens(pdf_pages(smi), screen_pages()))

    ids = [g["id"] for g in groups] + [i["id"] for i in items]
    for x in {x for x in ids if ids.count(x) > 1}:
        problems.append(f"id {x!r} is used twice")
    return {
        "about": "Troubleshooting explorer; tables from the IRCAMTECH Troubleshooting Manual Vol-2 (2023), "
                 "procedures from the SMI En-route Troubleshooting, places from ingest/troubleshoot_map.json; "
                 "built by ingest/build_troubleshoot.py",
        "trouble_doc": C.TROUBLE_DOC,
        "docs": docs,
        "groups": groups,
        "enroute": {"d": smi, "items": items},
    }, problems


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=OUT)
    ap.add_argument("--index", default=INDEX)
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    cards = C.load(C.OUT)["cards"]
    res, problems = build(C.load(C.CHUNKS), C.load(C.PARTS), C.load(MAP), cards, C.load(SCENES)["scenes"])
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    with open(a.out, "w", encoding="utf-8", newline="\n") as f:
        json.dump(res, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    with open(a.index, "w", encoding="utf-8", newline="\n") as f:
        json.dump(index_of(res), f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    for g in res["groups"]:
        print(f"p{g['p']:>3} {len(g['rows']):>3} faults  {g.get('part') or '-':8s} {g['name']}")
    print(f"{len(res['enroute']['items'])} en-route procedures")
    print(f"{os.path.getsize(a.out) / 1024:.0f} KB -> {os.path.relpath(a.out, C.ROOT)}")
    for p in problems:
        print("PROBLEM:", p)
    if problems:
        sys.exit(1)


if __name__ == "__main__":
    main()
