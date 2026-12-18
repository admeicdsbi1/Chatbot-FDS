"""
build_part_refs.py — where the library talks about each part of the 3D coach.

Reads the Vande Bharat passages of the knowledge base (backend/data/chunks_merged.jsonl),
the part catalogue (backend/data/parts.json) and the document list, and writes
frontend/public/viewer/part-refs.json. The viewer loads it when a part is opened
and lists, per part, the troubleshooting tables, instructions, schedules and
manual sections that name it, each linking to its page of the PDF.

A passage names a part through part_alias.Matcher (backend/part_alias.py): the
same names the chat uses for its part chips. Pages that a newer document
declares superseded are left out; draft documents are marked.

Run after the knowledge base or parts.json changes, and commit the output:
    python ingest/build_part_refs.py            # write part-refs.json
    python ingest/build_part_refs.py --report   # also print counts per part
"""
import argparse
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "backend"))
import part_alias  # noqa: E402

CHUNKS = os.path.join(ROOT, "backend", "data", "chunks_merged.jsonl")
PARTS = os.path.join(ROOT, "backend", "data", "parts.json")
OUT = os.path.join(ROOT, "frontend", "public", "viewer", "part-refs.json")

COACH = "Vande Bharat"
# order the viewer lists them in: what to do when it fails first, background last
KINDS = ["troubleshooting", "instruction", "schedule", "manual", "report"]
PER_KIND = 5          # documents listed per kind
STRONG_ENOUGH = 8     # with this many documents naming the part twice or more, single mentions are dropped
MIN_TEXT = 60         # shorter passages are bare headings, nothing to read
MORE_PAGES = 4        # further pages of the same document, shown as "also p. …"
SNIP_BEFORE, SNIP_AFTER = 70, 170
INSTRUCTION_TYPES = {"special_maintenance_instruction", "coach_alteration_instruction",
                     "instruction_letter", "correction_slip", "circular"}


def kind_of(ch):
    """What sort of reference a passage is, for grouping in the viewer."""
    where = " ".join(str(ch.get(k) or "") for k in ("doc_id", "title", "section", "section_path"))
    if re.search(r"trouble\s*-?shoot", where, re.I):
        return "troubleshooting"
    if ch.get("doc_type") in INSTRUCTION_TYPES:
        return "instruction"
    if re.search(r"schedule|\bSS-?[12]\b|\bIOH\b|\bPOH\b", ch.get("doc_id", "") + " " + (ch.get("title") or ""), re.I):
        return "schedule"
    if ch.get("doc_type") == "report":
        return "report"
    return "manual"


def superseded_keys(chunks):
    """doc_id, or doc_id@p<n> for a page, that a newer document supersedes
    (the `supersedes` convention of backend/rag.py)."""
    keys = set()
    for c in chunks:
        for old in c.get("supersedes") or []:
            doc, _, pages = old.partition("@p")
            if pages:
                first, _, last = pages.partition("-")
                keys.update(f"{doc}@p{n}" for n in range(int(first), int(last or first) + 1))
            else:
                keys.add(old)
    return keys


def clean(text):
    """Passage text as plain words: no breadcrumb, table rules or markup."""
    t = re.sub(r"^[^\n:]{0,240}›[^\n:]*:\s*", "", text)                 # "Manual › Ch.5 › 5.7.7 Pantograph: "
    t = re.sub(r"<br\s*/?>|\*\*|#{2,}\s*|▸|➤|</?(?:ul|li)>", " ", t)
    t = re.sub(r"\|\s*:?-{2,}:?\s*(?=\|)", "", t)                         # |---| rules
    t = re.sub(r"(?:\s*\|\s*)+", " | ", t)
    return re.sub(r"\s+", " ", t).strip(" |")


def snippet(text, rx):
    """A short window of `text` around the first mention, cut at word boundaries."""
    t = clean(text)
    m = rx.search(t) or re.match("", t)
    a, b = max(0, m.start() - SNIP_BEFORE), min(len(t), m.end() + SNIP_AFTER)
    if a > 0:
        a = t.find(" ", a) + 1 or a
    if b < len(t):
        b = t.rfind(" ", m.end(), b) if t.rfind(" ", m.end(), b) > 0 else b
    s = re.sub(r"\s+", " ", t[a:b]).strip()
    return ("… " if a > 0 else "") + s + (" …" if b < len(t) else "")


def score(rx, ch):
    """How much a passage is about the part: mentions in the text (capped), and
    more when its section or document is named after the part."""
    n = min(len(rx.findall(ch.get("text") or "")), 5)
    if rx.search(ch.get("section") or "") or rx.search(ch.get("section_path") or ""):
        n += 3
    if rx.search(ch.get("title") or ""):
        n += 2
    return n


def _day(date):
    """'2025-03' or '2024-07-05' as a sortable number (newest largest); 0 when unknown."""
    d = re.sub(r"\D", "", date or "")[:8]
    return int(d.ljust(8, "0")) if d else 0


def build(chunks, parts):
    vb = [c for c in chunks if COACH in (c.get("coach_type") or [])]
    gone = superseded_keys(vb)
    live = [c for c in vb if c["doc_id"] not in gone and f"{c['doc_id']}@p{c.get('page_num')}" not in gone]
    match = part_alias.Matcher(parts)
    docs, out, counts = {}, {}, {}
    for p in parts:
        rx = match.regex.get(p["part_id"])
        if not rx:
            continue
        # an OEM manual is about the equipment in its title: the wiper maker's "panto linkage"
        # is not the pantograph. It counts for another part only if its title names that part too.
        other_oem = lambda c: (c.get("doc_type") == "oem_manual" and not rx.search(c.get("title") or "")
                               and bool(match.find(c.get("title") or "")))
        best = {}   # doc_id -> [(score, chunk)]
        n_pass = 0
        for c in live:
            m = rx.search(c.get("text") or "")
            if not m or len(clean(c["text"])) < MIN_TEXT or other_oem(c):
                continue
            n_pass += 1
            best.setdefault(c["doc_id"], []).append((score(rx, c), c))
        refs = []
        for doc_id, hits in best.items():
            hits.sort(key=lambda h: (-h[0], int(h[1].get("page_num") or 0)))
            s, c = hits[0]
            pages = sorted({int(h[1].get("page_num") or 0) for h in hits[1:]} - {int(c.get("page_num") or 0)})
            refs.append({"d": doc_id, "k": kind_of(c), "p": int(c.get("page_num") or 0),
                         "s": c.get("section_path") or c.get("section") or "",
                         "x": snippet(c["text"], rx), "more": pages[:MORE_PAGES], "_score": s, "_n": len(hits),
                         "_date": c.get("issue_date") or ""})
            docs.setdefault(doc_id, {"t": c.get("title") or doc_id, "u": c.get("download_url") or "",
                                     "n": c.get("letter_no") or "", "dt": c.get("issue_date") or "",
                                     **({"draft": True} if c.get("status") == "draft" else {})})
        if sum(1 for r in refs if r["_score"] >= 2) >= STRONG_ENOUGH:   # enough documents dwell on it:
            refs = [r for r in refs if r["_score"] >= 2]                # drop passing mentions
        picked = []
        for k in KINDS:
            ks = sorted((r for r in refs if r["k"] == k), key=lambda r: (-r["_score"], -r["_n"], -_day(r["_date"]), r["d"]))
            picked += ks[:PER_KIND]
        if picked:
            out[p["part_id"]] = [{k: v for k, v in r.items() if not k.startswith("_")} for r in picked]
        counts[p["part_id"]] = {"passages": n_pass, "documents": len(best)}
    used = {r["d"] for refs in out.values() for r in refs}
    return {"about": "Library passages that name each part; built by ingest/build_part_refs.py",
            "kinds": KINDS, "passages": len(live),
            "docs": {d: docs[d] for d in sorted(used)},
            "counts": {k: v for k, v in sorted(counts.items()) if v["passages"]},
            "parts": dict(sorted(out.items()))}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--report", action="store_true", help="print passages and documents per part")
    ap.add_argument("--out", default=OUT)
    a = ap.parse_args()
    with open(CHUNKS, encoding="utf-8") as f:
        chunks = [json.loads(line) for line in f]
    with open(PARTS, encoding="utf-8") as f:
        parts = json.load(f)
    res = build(chunks, parts)
    with open(a.out, "w", encoding="utf-8", newline="\n") as f:
        json.dump(res, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    size = os.path.getsize(a.out)
    print(f"{len(res['parts'])} of {len(parts)} parts have references; {len(res['docs'])} documents; "
          f"{res['passages']} passages searched; {size / 1024:.0f} KB -> {os.path.relpath(a.out, ROOT)}")
    if a.report:
        sys.stdout.reconfigure(encoding="utf-8")
        names = {p["part_id"]: p["name"] for p in parts}
        for p in parts:
            c = res["counts"].get(p["part_id"], {"passages": 0, "documents": 0})
            kinds = {}
            for r in res["parts"].get(p["part_id"], []):
                kinds[r["k"]] = kinds.get(r["k"], 0) + 1
            print(f"{p['part_id']:8s} {c['passages']:4d} passages {c['documents']:3d} docs  "
                  f"{' '.join(f'{k[:5]}:{n}' for k, n in kinds.items()):45s} {names[p['part_id']][:60]}")


if __name__ == "__main__":
    main()
