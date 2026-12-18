"""
case_index.py — published Nidaan cases as chatbot knowledge.

Each published case is rendered to a few passages (overview, one per step,
analysis, actions, lessons), embedded once at publish time, and kept here in
memory; the vectors are stored with the case row in D1, so a cold start reloads
them without re-embedding.

The passages are NOT merged into rag.chunks. The library's ranking is guarded by
the eval gate, and a case study is a depot's incident record, not an
instruction. So retrieval runs as before, and the best case passages (cosine >=
CASE_MIN_SCORE, at most CASE_TOP) are appended after the library sources, for
logged-in users only. The query vector is the one rag.retrieve already computed
(rag.embed_query keeps a small memo), so this adds no embedding call.

Passages follow the KB chunk schema, so build_context / build_sources_list cite
them like any document; their download_url is the case page, not a PDF. They
are cut at ingest/chunker.py's HARD_MAX rather than through the chunker, which
backend/ may not import (it deploys alone; see ingest/load_env.py).
"""
import json
import os
import re
import threading

import numpy as np

import case_store
import embed
import rag

# Cosine floor. Measured 2026-12-18 (gemini-embedding-001, 768-d) against the sample
# case's 7 passages: 7 related questions 0.681-0.759 (median 0.738), 9 unrelated depot
# questions 0.552-0.657 (median 0.583); the first guess, 0.62, let 4 of the 9 through.
# 0.67 sits in the 0.025 gap. One synthetic case is a thin basis: re-measure once real
# cases are published, since more passages raise the best unrelated score.
CASE_MIN_SCORE = 0.67
CASE_TOP = 2
HARD_MAX = 1600           # ingest/chunker.py HARD_MAX
DOC_TYPE = "case_study"

with open(os.path.join(os.path.dirname(__file__), "data", "parts.json"), encoding="utf-8") as f:
    PARTS = json.load(f)
PART = {p["part_id"]: p for p in PARTS}

_lock = threading.Lock()
_cases = {}   # case_id -> {"case", "version", "chunks": [chunk dicts], "matrix": (n, D) array}


# ---- rendering ----
def _plain(md):
    return re.sub(r"[*_`#>]+", "", md or "").strip()


def render(c):
    """The case as (section, text) passages, in reading order."""
    i = c["incident"]
    out = [("Overview", "\n".join(filter(None, [
        c["title"],
        f"{c['classification']['system']} · {c['classification']['severity']} · {c['classification']['failure_mode']}",
        f"{i['date']} · {i['depot']} · coach {i['coach_position']} ({i['coach_type']}) · detected by {i['detection_method']}",
        c["summary"],
        "Parts: " + "; ".join(f"{p['part_id']} {PART.get(p['part_id'], {}).get('name', '')} ({p['role']})" for p in c["parts"]),
    ])))]
    for s in c["steps"]:
        out.append((f"Step: {s['title']}", f"{s['phase']}: {s['title']}\n{_plain(s['narrative_md'])}"))
    a = c["analysis"]
    bones = "; ".join(f"{k}: {', '.join(v)}" for k, v in (a.get("fishbone") or {}).items() if v)
    out.append(("Analysis", "\n".join(filter(None, [
        "Why chain: " + " -> ".join(a["why_chain"]),
        f"Root cause ({a['confidence']}): {a['root_cause']}",
        a.get("contributing_factors") and "Contributing factors: " + "; ".join(a["contributing_factors"]),
        bones and "Fishbone: " + bones,
    ]))))
    out.append(("Actions", "\n".join(
        f"{k}: {x['action']}" + (f" ({x['owner_role']}, {x.get('status', '')})" if x.get("owner_role") else "")
        for k in ("immediate", "corrective", "preventive") for x in c["actions"][k])))
    if c.get("lessons"):
        out.append(("Lessons", "\n".join(c["lessons"])))
    return [(sec, piece) for sec, text in out for piece in _split(text)]


def _split(text):
    """Pieces of at most HARD_MAX chars, broken at line ends."""
    pieces, cur = [], ""
    for line in text.split("\n"):
        while len(line) > HARD_MAX:
            pieces.append(line[:HARD_MAX])
            line = line[HARD_MAX:]
        if cur and len(cur) + 1 + len(line) > HARD_MAX:
            pieces.append(cur)
            cur = line
        else:
            cur = f"{cur}\n{line}" if cur else line
    return pieces + ([cur] if cur else [])


def embed_case(c):
    """[{section, text, v}] for storage with the published row. Raises when the
    embedding API fails, so a publish that cannot be indexed is not published."""
    passages = render(c)
    m = embed.embed_documents([f"Case study {c['case_id']}: {c['title']}\n{t}" for _, t in passages])
    return [{"section": s, "text": t, "v": [round(float(x), 6) for x in v]} for (s, t), v in zip(passages, m)]


def _chunk(c, version, k, row):
    return {
        "chunk_id": f"{c['case_id']}#v{version}.{k}", "doc_id": c["case_id"], "doc_type": DOC_TYPE,
        "title": f"Case study {c['case_id']}: {c['title']} (a depot incident record, not an instruction)",
        "section": row["section"], "section_num": "", "page_num": "", "printed_page": "",
        "coach_type": ["Vande Bharat"], "oem": "", "letter_no": "", "issue_date": c["incident"]["date"],
        "status": "", "download_url": f"/cases/{c['case_id']}", "text": row["text"],
    }


# ---- the in-memory index ----
def put(c, version, rows):
    with _lock:
        _cases[c["case_id"]] = {
            "case": c, "version": version,
            "chunks": [_chunk(c, version, k, r) for k, r in enumerate(rows)],
            "matrix": np.asarray([r["v"] for r in rows], dtype=np.float32).reshape(len(rows), -1),
        }


def remove(case_id):
    with _lock:
        _cases.pop(case_id, None)


def refresh(case_id):
    """Index the case's latest published version, or drop it if none is left."""
    row = case_store.get(case_id)
    if row and row.get("chunks"):
        put(row["json"], row["version"], json.loads(row["chunks"]))
    else:
        remove(case_id)


def load():
    """Startup: every published case. Without D1 configured the index stays empty."""
    if not case_store.D1_DATABASE_ID or not case_store.CF_API_TOKEN:
        print("case_index: D1 not configured; no case studies in chat")
        return
    try:
        for r in case_store.published():
            if r.get("chunks"):
                put(r["json"], r["version"], json.loads(r["chunks"]))
        print(f"case_index: {len(_cases)} published case(s)")
    except Exception as e:   # the chatbot must still start if D1 is unreachable
        print(f"case_index: load failed ({e}); no case studies in chat")


def search(rquery, exclude=None):
    """[(score, chunk)] — the best case passages for the query rag.retrieve just ran."""
    with _lock:
        entries = [e for cid, e in _cases.items() if cid != exclude and len(e["chunks"])]
    if not entries:
        return []
    qv = rag.embed_query(rag.expand_query(rquery) + " " + rag.normalize_hinglish(rquery))
    if qv is None:
        return []
    hits = [(float(s), ch) for e in entries for s, ch in zip(e["matrix"] @ qv, e["chunks"])]
    hits.sort(key=lambda h: -h[0])
    return [h for h in hits if h[0] >= CASE_MIN_SCORE][:CASE_TOP]


def brief(case_id, step_id=None):
    """The case being studied, for the top of the answer context ('' if not published)."""
    with _lock:
        e = _cases.get(case_id)
    if not e:
        return ""
    c = e["case"]
    step = next((s for s in c["steps"] if s["id"] == step_id), None)
    refs = "\n".join(
        f"- {r['ref_id']}: {r['title']}" + "".join(f", {x}" for x in (r.get("letter_no"), r.get("date")) if x)
        + (f", p.{', '.join(map(str, r['pages']))}" if r.get("pages") else "") + f" — {r['relevance']}"
        for r in c["references"])
    return "\n".join(filter(None, [
        "CASE BEING STUDIED (a Nidaan case study: a depot's incident record prepared for training. "
        "It is not an instruction; the numbered Sources below remain the authority for values and procedures.)",
        f"{c['case_id']}: {c['title']} — {c['classification']['system']}, {c['classification']['failure_mode']}, "
        f"coach {c['incident']['coach_position']} ({c['incident']['coach_type']}), {c['incident']['depot']}",
        f"Summary: {c['summary']}",
        step and f"Step the user is on ({step['phase']}): {step['title']} — {_plain(step['narrative_md'])}",
        f"Root cause ({c['analysis']['confidence']}): {c['analysis']['root_cause']}",
        refs and "References the case cites:\n" + refs,
    ]))


# ---- parts and related cases ----
def _aliases(p):
    """Phrases that name a part: its head phrase (singular or plural), any acronym
    only this part's name carries, and the hand-filled synonyms."""
    name = p["name"]
    head = re.split(r"\s*\(|\s+with\s+|\s+and\s+|,|:|\s+/\s+", name)[0].strip()
    out = []
    if len(head) >= 8 and (" " in head or "-" in head):
        words = head.lower().split()
        last = words[-1]
        last = last[:-2] if re.search(r"(x|sh|ch)es$", last) else last[:-1] if last.endswith("s") and not last.endswith("ss") else last
        out.append(r"[\s-]+".join(map(re.escape, words[:-1] + [last])) + r"(?:e?s)?")
    out += [re.escape(a) for a in re.findall(r"\b[A-Z]{3,}\b", name) if _ACRONYM_COUNT.get(a) == 1]
    out += [re.escape(s.strip()) for s in p.get("synonyms_en", []) + p.get("synonyms_hi", []) if s.strip()]
    return out


_ACRONYM_COUNT = {}
for _p in PARTS:
    for _a in set(re.findall(r"\b[A-Z]{3,}\b", _p["name"])):
        _ACRONYM_COUNT[_a] = _ACRONYM_COUNT.get(_a, 0) + 1
_PART_RE = [(p["part_id"], re.compile(r"(?<![\w-])(?:" + "|".join(al) + r")(?![\w-])", re.I))
            for p in PARTS if (al := _aliases(p))]


def parts_in(text):
    """Part ids named in `text`, in order of first mention."""
    found = [(m.start(), pid) for pid, rx in _PART_RE if (m := rx.search(text or ""))]
    return [pid for _, pid in sorted(found)]


def _published(exclude):
    with _lock:
        return [e["case"] for cid, e in _cases.items() if cid != exclude]


def related_count(part_id, exclude=None):
    return sum(1 for c in _published(exclude) if any(p["part_id"] == part_id for p in c["parts"]))


def _system_words(system):
    return [w[:-1] if w.endswith("s") and len(w) > 4 else w for w in re.findall(r"[a-z]{3,}", system.lower())]


def related_cases(part_ids, question, exclude=None, limit=3):
    """Published cases that share a part with the answer, or whose system the
    question names (by the system's own words, e.g. 'brake' for 'Brakes & WSP')."""
    q = (question or "").lower()
    out = []
    for c in _published(exclude):
        shared = [p["part_id"] for p in c["parts"] if p["part_id"] in part_ids]
        system = any(re.search(rf"\b{w}(?:e?s)?\b", q) for w in _system_words(c["classification"]["system"]))
        if shared or system:
            out.append({"case_id": c["case_id"], "title": c["title"], "depot": c["incident"]["depot"],
                        "date": c["incident"]["date"], "parts": shared})
    out.sort(key=lambda r: (len(r["parts"]), r["date"]), reverse=True)   # most shared parts, then newest
    return out[:limit]
