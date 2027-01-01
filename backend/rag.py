"""
rag.py — Retrieval brain. Loads the KB, embeds queries via the Gemini Embedding
API (no local model → fits Render's 512MB free tier), and runs the hybrid
semantic+keyword retrieval ported from the original app.py. Semantic search is a
plain NumPy cosine over 257 normalized vectors — FAISS/torch are not needed.
"""
import math, os, json, re, threading, time
from collections import Counter
import numpy as np

import embed
import rerank
from voice_text import (
    ABBREVIATIONS, PROCEDURAL_SIGNALS, HINGLISH_TO_ENGLISH,
)

# ---- Config ----
_DATA_DIR = os.path.join(os.path.dirname(__file__), "data")
JSONL = os.path.join(_DATA_DIR, "chunks_merged.jsonl")
EMB_CACHE = os.path.join(_DATA_DIR, "embeddings.npy")

# 40 was 4.8% of the 829-chunk corpus; at 2659 chunks it is 1.5%. Measured over
# the 60-case eval: 40 -> MRR 0.765, 60 -> MRR 0.805 at equal recall, 80 -> recall
# 0.92 (worse — the extra candidates are noise the keyword arm then amplifies).
TOP_K_SEMANTIC = int(os.environ.get("TOP_K_SEMANTIC", "60"))
TOP_K_FINAL = int(os.environ.get("TOP_K_FINAL", "8"))

# An exhaustive question ("list all activities under SS-2") needs a different
# evidence budget from a value lookup ("stabilizer torque?"). 8 chunks is right
# for the second and structurally too few for the first: the SS-2 activity set
# spans dozens of chunks of one report. Widening is deliberately the ONLY thing
# this classifier can do — a misfire then costs latency and tokens, never an
# answer, unlike the query->subsystem router removed below whose failure mode
# was demotion.
TOP_K_ENUMERATE = int(os.environ.get("TOP_K_ENUMERATE", "20"))
_ENUMERATE_Q = re.compile(
    r"\blist\s+(?:all|the|out|down)\b|\ball\s+(?:the\s+)?activit|\bwhat\s+activit"
    r"|\bwhich\s+activit|\bwhat\s+items\b|\bwhich\s+items\b|\bwhat\s+all\b"
    r"|\bcomplete\s+list\b|\bfull\s+list\b|\benumerate\b|\bactivities\s+covered\b"
    r"|\bactivities\s+(?:to\s+be\s+)?(?:covered|performed|carried)\b"
    r"|\bmust\s+change\s+items\b|\bkya\s+kya\b|\bsaari\b|\bsabhi\b",
    re.IGNORECASE,
)


def is_enumeration(q):
    """True when the question asks for a complete set rather than one value."""
    return bool(_ENUMERATE_Q.search(q or ""))
CTX_CHUNK_CHARS = int(os.environ.get("CTX_CHUNK_CHARS", "2500"))
RERANK_POOL = int(os.environ.get("RERANK_POOL", "30"))

# ---- Module state (populated by init_kb) ----
chunks = []
emb_matrix = None          # (N, D) normalized float32, or None if unavailable
keyword_index = {}
doc_chunk_counts = Counter()   # doc_id -> how many chunks it owns (drives _doc_cap)
# doc_id (or "doc_id@p<n>" for one page) -> the newest chunk of the document that supersedes it (see
# _supersession_factor). Built from the chunks' `supersedes` field at load time,
# so declaring a supersession in the registry is all a new correction slip needs.
superseded_by = {}

# A correction slip restates most of what it revises, so the two documents
# compete for the same query with near-identical text. This demotes the older
# one enough that the newer wins on shared content, while leaving the older
# document's content that the slip does not restate reachable. Tuned by eval.
SUPERSEDED_PENALTY = float(os.environ.get("SUPERSEDED_PENALTY", "0.85"))

# When a superseded chunk reaches the answer, its counterpart in the newer
# document must come with it — otherwise the context holds only the old value,
# labelled "SUPERSEDED", and nothing to replace it with. "Counterpart" is the
# newer document's chunk that restates the most of the old one's words, NOT its
# best chunk for the query: for "SS1 periodicity" that would be Correction
# Slip-1's cover letter, while the table restating the periodicity sat at pool
# rank 33.
#
# Measured by word overlap, not embeddings. Embedding similarity picked the
# right table (0.938) until the report table gained its intro paragraph, then
# picked "Wheels and Axles" (0.887): a vector moves with every sentence, and
# Gemini's similarities are compressed (unrelated documents reach 0.93). The
# slip restates the report nearly verbatim, so overlap is the sturdier signal:
# report p.9 -> slip p.3 0.60 (runner-up 0.48), Vol II Ch.3 p.52 -> slip p.3
# 0.64 (runner-up 0.39). Overlap alone does not separate unrelated text either
# (a wheel letter reaches 0.59), so a counterpart must ALSO be in the retrieval
# pool, i.e. relevant to the question, and clear AMENDMENT_MIN_OVERLAP.
AMENDMENT_MIN_OVERLAP = float(os.environ.get("AMENDMENT_MIN_OVERLAP", "0.5"))
_TOKEN = re.compile(r"[a-z]{2,}|\d+(?:\.\d+)?")


def _tokens(c):
    t = c.get("_tok")
    if t is None:
        t = c["_tok"] = frozenset(_TOKEN.findall(c.get("text", "").lower()))
    return t


def _normalize_rows(m):
    m = np.asarray(m, dtype=np.float32)
    norms = np.linalg.norm(m, axis=1, keepdims=True)
    norms[norms == 0] = 1.0
    return m / norms


def _build_embeddings_bg():
    """Build embeddings via the Gemini API in the background, then swap them in.
    Never raises into startup — on failure the app stays on keyword-only retrieval."""
    global emb_matrix
    try:
        texts = [c.get("text", "") for c in chunks]
        m = _normalize_rows(embed.embed_documents(texts))
        emb_matrix = m
        print(f"Semantic search ready: embeddings {m.shape}")
        try:
            np.save(EMB_CACHE, m)
            print(f"Cached embeddings to {EMB_CACHE}")
        except Exception as e:
            print(f"Could not cache embeddings: {e}")
    except Exception as e:
        print(f"Background embedding build failed — staying keyword-only: {e}")


def init_kb():
    """Load chunks + keyword index (fast, never crashes). Load embeddings.npy if it
    matches the current embedding dimension; otherwise build it via the Gemini API
    in a BACKGROUND thread so startup is instant and serving begins immediately
    (keyword-only until embeddings are ready)."""
    global chunks, emb_matrix, keyword_index, doc_chunk_counts, superseded_by

    print("Loading knowledge base...")
    try:
        with open(JSONL, encoding="utf-8") as f:
            chunks = [json.loads(l) for l in f if l.strip()]
    except FileNotFoundError:
        print(f"WARNING: {JSONL} not found")
        chunks = []
        return

    expected_dim = embed.probe_dim() if embed.available() else None
    cached = None
    if os.path.exists(EMB_CACHE):
        try:
            cached = np.load(EMB_CACHE)
        except Exception as e:
            print(f"Could not read {EMB_CACHE}: {e}")

    matches = (
        cached is not None
        and cached.shape[0] == len(chunks)
        and (expected_dim is None or cached.shape[1] == expected_dim)
    )

    if matches:
        emb_matrix = _normalize_rows(cached)
        print(f"Loaded embeddings: {emb_matrix.shape}")
    elif embed.available():
        why = "missing" if cached is None else f"stale (shape {cached.shape}, dim≠{expected_dim})"
        print(f"WARNING: embeddings {why} — this should not happen with committed "
              f"artifacts; check GEMINI_EMBED_DIM matches the .npy. "
              f"Building via Gemini API in background...")
        threading.Thread(target=_build_embeddings_bg, daemon=True).start()
    else:
        emb_matrix = None
        print("No GEMINI_API_KEY and no usable cache — keyword-only retrieval.")

    doc_chunk_counts = Counter(c.get("doc_id") for c in chunks)
    superseded_by = _build_superseded_by(chunks)
    for c in chunks:
        newer = _superseder(c)
        if newer:
            c["_superseded_by"] = _supersession_label(newer)
    if superseded_by:
        print(f"Superseded documents: {sorted(superseded_by)}")

    for i, c in enumerate(chunks):
        for tag in c.get("tags", []):
            keyword_index.setdefault(tag.lower(), set()).add(i)
        oem = c.get("oem")
        if oem:
            keyword_index.setdefault(oem.lower(), set()).add(i)
        for w in re.findall(r'\b[a-zA-Z]{3,}\b', c.get("section", "").lower()):
            keyword_index.setdefault(w, set()).add(i)
        for w in set(re.findall(r'\b[a-zA-Z]{3,}\b', c.get("text", "").lower())):
            keyword_index.setdefault(w, set()).add(i)
        for m in _FAULT_CODES.finditer(c.get("text", "")):
            for n in re.findall(r"\d+", m.group(1)):
                fault_code_index.setdefault(n, set()).add(i)
    print(f"KB loaded: {len(chunks)} chunks, {len(keyword_index)} terms")


# A TCMS fault code is a bare number, which the word index never sees and an
# embedding cannot tell from its neighbours (1061 / 1062). The manuals print it
# as "Fault Code: 1061 , 5157", so those numbers get an index of their own.
_FAULT_CODES = re.compile(r"\bfault\s*codes?\s*[:\-]?\s*(\d{1,5}(?:\s*,\s*\d{1,5})*)", re.I)
# In a question: a number right after "code", or a 3-5 digit number in a question
# that speaks of a fault. Shorter ones are counts and coach numbers.
_ASKED_CODE = re.compile(r"\bcodes?\s*(?:no\.?|number)?\s*[:\-]?\s*(\d{1,5})\b(?![.\d])", re.I)
_ASKED_FAULT = re.compile(r"\b(?:codes?|faults?|errors?|tcms)\b", re.I)
# not a decimal, and not a reading: "fault at 750 V" asks about a voltage
_BARE_NUMBER = re.compile(
    r"(?<![\d.,/\-])\b(\d{3,5})\b(?!\s*(?:v|vac|vdc|volts?|a|amps?|ma|mm|cm|m|km|kmph|kg|nm|bar|hz|kw|kva|rpm|ohms?|hrs?|hours?)\b)(?![.\d/%°])",
    re.I)
fault_code_index = {}   # "1061" -> {chunk index}


def asked_fault_codes(query):
    """The fault codes in a question that some manual in the library lists."""
    found = _ASKED_CODE.findall(query)
    if _ASKED_FAULT.search(query):
        # 2023 on its own is a year; "code 2023" was caught above
        found += [n for n in _BARE_NUMBER.findall(query) if not re.fullmatch(r"(?:19|20)\d\d", n)]
    return [n for n in dict.fromkeys(found) if n in fault_code_index]


def _fault_code_first(query, res, query_coach, query_oem, query_system):
    """Put the passage that lists an asked fault code ahead of everything else.

    Makers number their codes separately, so a WSP or fire-panel question keeps
    its normal order unless it names the coach the passage is for."""
    hit = []
    for n in asked_fault_codes(query):
        for idx in sorted(fault_code_index[n]):
            ch = chunks[idx]
            named = query_coach is not None and query_coach in (ch.get("coach_type") or [])
            unclaimed = query_coach is None and not query_oem and not query_system
            if (named or unclaimed) and not any(ch is c for _, c in hit):
                hit.append((res[0][0] if res else 1.0, ch))
    if not hit:
        return res
    return hit + [(s, c) for s, c in res if not any(c is h for _, h in hit)]


_QV_MEMO = {}   # text -> vector; successes only, so a failed call is retried next time


def embed_query(text):
    """Embed a query via the Gemini API → normalized (D,) vector, or None.

    Remembers the last few successful vectors so case_index.search can reuse
    the vector retrieve() just computed instead of spending a second call."""
    v = _QV_MEMO.get(text)
    if v is None:
        v = embed.embed_query(text)
        if v is not None:
            if len(_QV_MEMO) >= 64:
                _QV_MEMO.pop(next(iter(_QV_MEMO)))
            _QV_MEMO[text] = v
    return v


def retrieval_mode():
    """'semantic' when the embedding matrix is loaded, else 'keyword-only'."""
    return "semantic" if emb_matrix is not None else "keyword-only"


def embedding_shape():
    return list(emb_matrix.shape) if emb_matrix is not None else None


# ================================================================
# Query expansion / normalization (ported verbatim)
# ================================================================
def expand_query(q):
    words = q.lower().split()
    exp = list(words)
    for w in words:
        cl = re.sub(r'[^\w]', '', w)
        if cl in ABBREVIATIONS:
            exp.append(ABBREVIATIONS[cl])
    return " ".join(exp)


def normalize_hinglish(q):
    """Convert Hinglish query to English-enriched form for better retrieval."""
    words = q.lower().split()
    joined = " ".join(words)
    joined = re.sub(r'\baa\s+raha\s+hai\b', 'showing displaying', joined)
    joined = re.sub(r'\bkaam\s+nahi\s+kar\s+raha\b', 'not working failure', joined)
    joined = re.sub(r'\bpower\s+nahi\s+aa\s+raha\b', 'no power supply failure', joined)
    joined = re.sub(r'\bkya\s+karna\s+chahiye\b', 'what to do procedure', joined)
    joined = re.sub(r'\bkya\s+kare\b', 'what to do procedure', joined)
    joined = re.sub(r'\bkaise\s+kare\b', 'how to procedure steps', joined)
    joined = re.sub(r'\bkaise\s+check\s+kare\b', 'how to check test procedure', joined)
    joined = re.sub(r'\bkaise\s+test\s+kare\b', 'how to test procedure', joined)
    joined = re.sub(r'\bkaise\s+badle\b', 'how to replace procedure', joined)
    enriched = joined.split()
    extra = []
    for w in words:
        cl = re.sub(r'[^\w]', '', w)
        if cl in HINGLISH_TO_ENGLISH and HINGLISH_TO_ENGLISH[cl]:
            extra.append(HINGLISH_TO_ENGLISH[cl])
    enriched.extend(extra)
    return " ".join(enriched)


def is_procedural(q):
    return any(s in q.lower() for s in PROCEDURAL_SIGNALS)


def detect_query_oem(query):
    """Detect if query mentions a specific OEM."""
    ql = query.lower()
    oem_patterns = {
        "FAIVELEY": [r'\bfaiveley\b', r'\bwabtec\b', r'\baef\b', r'\bswkp\b', r'\bdv12\b', r'\bwbi\b'],
        "KNORR BREMSE": [r'\bknorr\b', r'\bbremse\b', r'\bmgs2\b', r'\besra\b', r'\bmb04\b', r'\bpb03\b', r'\beb01\b'],
        "ESCORTS KUBOTA": [r'\bescorts?\b', r'\bkubota\b', r'\bekl\b', r'\bjop\b', r'\bjfp\b', r'\bjio\b', r'\bgui\b'],
    }
    for oem, patterns in oem_patterns.items():
        for p in patterns:
            if re.search(p, ql):
                return oem
    return None


def detect_query_coach(query):
    """Detect if the query names a coach type. Sleeper and Metro are checked
    before plain Vande Bharat, whose pattern matches inside the Sleeper name.
    A bare "sleeper" is not enough: on IR that is the ICF/LHB SL class."""
    ql = query.lower()
    coach_patterns = {
        "LHB": [r'\blhb\b'],
        "ICF": [r'\bicf\b'],
        "Vande Bharat Sleeper": [r'\bvande\s*bharat\s*sleeper\b', r'\bvb\s*sleeper\b'],
        "Vande Metro": [r'\bvande\s*metro\b', r'\bnamo\s*bharat\b', r'\brapid\s*rail\b'],
        "Vande Bharat": [r'\bvande\s*bharat\b', r'\bt-?18\b'],
        "Amrit Bharat": [r'\bamrit\s*bharat\b'],
    }
    for coach, patterns in coach_patterns.items():
        for p in patterns:
            if re.search(p, ql):
                return coach
    return None


# Query-side signals that a question is clearly about one safety system. FSDS
# (fire detection/suppression) and WSP (wheel-slide protection) are unrelated
# systems; a cross-system match is almost always generic keyword noise
# ("test", "LHB", "coach", "procedure"), so we route the query to its system.
_FSDS_QUERY_SIGNALS = [
    r'\bfsds\b', r'\bfdss\b', r'\bfdas\b', r'\bfire\b', r'\bsmoke\b',
    r'\baerosol\b', r'\bsuppression\b', r'\bextinguish', r'\bdetector',
    r'\bdetection\b', r'\bflame\b', r'\blhd\b', r'\blinear\s+heat\b',
    r'\bhooter\b',
]
_WSP_QUERY_SIGNALS = [
    r'\bwsp\b', r'\bwheel\s+slide\b', r'\bwheel\s+slip\b', r'\banti[- ]?skid\b',
    r'\bslide\s+protection\b', r'\bdump\s+valve\b', r'\bskid\b',
    r'\bspeed\s+sensor\b', r'\bphonic\b', r'\bfaiveley\b', r'\bwabtec\b',
    r'\bknorr\b', r'\bbremse\b', r'\bescorts?\b', r'\bkubota\b',
]


def detect_query_system(query):
    """'FSDS' or 'WSP' when the query unambiguously targets one system, else None
    (no signal, or signals for both — stay neutral rather than mis-route)."""
    ql = query.lower()
    fs = any(re.search(p, ql) for p in _FSDS_QUERY_SIGNALS)
    ws = any(re.search(p, ql) for p in _WSP_QUERY_SIGNALS)
    if fs and not ws:
        return "FSDS"
    if ws and not fs:
        return "WSP"
    return None


# NOTE: a query->subsystem router lived here and was REMOVED after measurement.
# The premise was that once one coach type dominates, `subsystem` replaces `system`
# as the separator that matters, and that demote-only made it safe. The real
# failure mode turned out to be MISdetection rather than over-boosting: "weight of
# the lever locking arrangement for the isolating cock" matched an
# `interior fittings` signal, so the fire-detection document that actually answers
# it was demoted 0.5x and fell out of the top 8. Measured over 60 cases with rerank
# disabled: recall 0.950 with routing vs 0.967 without, MRR 0.701 vs 0.719. It cost
# more than it bought. Revisit only with per-signal precision measured against real
# queries, not plausible-looking keyword lists.


def _chunk_system(ch):
    """The safety system a chunk belongs to (FSDS / WSP / None), from its
    registry-stamped subsystem, falling back to tags."""
    sub = (ch.get("subsystem") or "").lower()
    if "wheel slide" in sub or "wsp" in sub:
        return "WSP"
    if "fire" in sub:
        return "FSDS"
    tags = {t.upper() for t in ch.get("tags", [])}
    if "WSP" in tags:
        return "WSP"
    if "FSDS" in tags or "FDSS" in tags:
        return "FSDS"
    return None


def _system_factor(ch, query_system):
    """Demote a chunk from the other safety system when the query clearly targets
    one. Only demotes (never boosts), so ranking within the correct system — and
    of system-neutral chunks — is untouched."""
    if not query_system:
        return 1.0
    ch_sys = _chunk_system(ch)
    if ch_sys and ch_sys != query_system:
        return 0.3
    return 1.0


CLARIFY_ENABLED = os.environ.get("CLARIFY_ENABLED", "1") == "1"
CLARIFY_TOPN = int(os.environ.get("CLARIFY_TOPN", "3"))


def clarification_needed(query, excerpts):
    """Return a short clarifying question when the query gives NO coach/OEM signal
    yet the top excerpts genuinely span conflicting coach types or OEMs — otherwise
    None. Users usually describe only a symptom; blending specs across coaches/OEMs
    would be a safety issue, so asking is safer than guessing.

    Kept deliberately conservative to avoid over-asking:
      - only the top CLARIFY_TOPN results are considered;
      - if any of them is an IR-wide ('common') source, that answers all coaches,
        so we do NOT ask (e.g. a standardised-value circular resolves the query);
      - the conflict must come from >=2 DISTINCT documents, so a single manual that
        merely lists several coach types does not by itself trigger a question.

    Inert until chunks carry coach_type/oem (i.e. after a KB rebuild), so it never
    changes behaviour on the legacy committed KB."""
    if not CLARIFY_ENABLED or not excerpts:
        return None
    if detect_query_oem(query) or detect_query_coach(query):
        return None
    top = [c for _, c in excerpts[:CLARIFY_TOPN]]

    parts = []

    # System spanning (FSDS fire-detection vs WSP wheel-slide) when the query
    # names no system — these are unrelated systems, so blending their specs is
    # unsafe. Checked before the 'common' short-circuit below, since an all-coach
    # source resolves coach ambiguity but NOT which system the user means.
    if not detect_query_system(query):
        sys_docs = {}
        for c in top:
            s = _chunk_system(c)
            if s:
                sys_docs.setdefault(s, set()).add(c.get("doc_id"))
        if len(sys_docs) >= 2 and len({d for ds in sys_docs.values() for d in ds}) >= 2:
            parts.append("system (FSDS fire-detection / WSP wheel-slide)")

    # Coach / OEM spanning, only when contributed by >=2 distinct documents (a
    # lone multi-coach manual is not a cross-source conflict). An IR-wide
    # ('common') source answers all coaches, so skip these when one is present.
    if not any("common" in (c.get("coach_type") or []) for c in top):
        coach_docs = {}
        for c in top:
            for ct in (c.get("coach_type") or []):
                if ct and ct != "common":
                    coach_docs.setdefault(ct, set()).add(c.get("doc_id"))
        coaches = set(coach_docs)
        oems = {c.get("oem") for c in top if c.get("oem")}
        n_coach_docs = len({d for docs in coach_docs.values() for d in docs})
        if len(coaches) >= 2 and n_coach_docs >= 2:
            parts.append("coach type (" + " / ".join(sorted(coaches)) + ")")
        if len(oems) >= 2:
            parts.append("OEM (" + " / ".join(sorted(oems)) + ")")

    if not parts:
        return None
    return ("To give you the correct values, please tell me the "
            + " and ".join(parts) + " for your equipment.")


def _build_superseded_by(chs):
    """{old doc_id: a chunk of the newest document that supersedes it}.

    A `supersedes` entry is a doc_id, or "doc_id@p<first>[-<last>]" (PDF pages)
    when a letter corrects only part of a document — the caliper clarification
    corrects one table on p.205 of a 23-page bogie chapter, and marking the
    whole chapter superseded would demote every other bogie value with it.
    Page-scoped entries are expanded to one "doc_id@p<n>" key per page."""
    out = {}
    for c in chs:
        for old in c.get("supersedes") or []:
            doc, _, pages = old.partition("@p")
            if pages:
                first, _, last = pages.partition("-")
                keys = [f"{doc}@p{n}" for n in range(int(first), int(last or first) + 1)]
            else:
                keys = [old]
            for key in keys:
                cur = out.get(key)
                if cur is None or (c.get("issue_date") or "") > (cur.get("issue_date") or ""):
                    out[key] = c
    return out


def _superseder(ch):
    """The newer document's chunk that supersedes `ch` (whole document or its
    page), or None."""
    return (superseded_by.get(ch.get("doc_id"))
            or superseded_by.get(f"{ch.get('doc_id')}@p{ch.get('page_num')}"))


def _supersession_label(newer):
    """'IRCAMTECH/…/2.0, dt. 09.04.2026' — how the context names the newer doc."""
    return _cite_ref(newer) or newer.get("title", newer.get("doc_id", ""))


def _supersession_factor(ch):
    """Demote a document that a newer one declares it supersedes."""
    return SUPERSEDED_PENALTY if _superseder(ch) else 1.0


def _with_amendments(final, pool, k, trace=None):
    """Seat each superseded chunk's counterpart (see AMENDMENT_MIN_OVERLAP),
    drawn from the scored retrieval `pool`, directly after it; then trim back to
    k. Inert when nothing superseded was retrieved."""
    present = {c.get("chunk_id") for _, c in final}
    out, pulled, triggers = [], [], set()
    for sc, c in final:
        out.append((sc, c))
        newer = _superseder(c)
        if newer is None:
            continue
        old = _tokens(c)
        if not old:
            continue
        cands = [x for _, x in pool if x.get("doc_id") == newer.get("doc_id")
                 and x.get("chunk_id") not in present]
        if not cands:
            continue
        best = max(cands, key=lambda x: len(old & _tokens(x)))
        if len(old & _tokens(best)) / len(old) >= AMENDMENT_MIN_OVERLAP:
            present.add(best.get("chunk_id"))
            out.append((sc, best))
            pulled.append(best.get("chunk_id"))
            triggers.add(c.get("chunk_id"))
    if trace is not None and pulled:
        trace["amendments_pulled"] = pulled
    # Make room by dropping the lowest-ranked chunks that are neither a pulled
    # counterpart nor the old chunk that pulled it — the pair is what lets the
    # answer say "was X, now Y". Trimming the tail blindly would cut either.
    keep = set(pulled) | triggers
    while len(out) > k:
        drop = next((n for n in range(len(out) - 1, -1, -1)
                     if out[n][1].get("chunk_id") not in keep), None)
        if drop is None:          # every slot is a pair: keep the new values
            drop = next(n for n in range(len(out) - 1, -1, -1)
                        if out[n][1].get("chunk_id") not in pulled)
        out.pop(drop)
    return out


def _recency_factor(ch):
    """Gentle boost so a newer instruction letter edges ahead of an older manual
    on otherwise-similar matches (supersession: latest governs). Circulars/SMIs
    get a touch more since they override manual values. Bounded (~1.0–1.11) so it
    never overrides genuine semantic relevance."""
    d = ch.get("issue_date", "") or ""
    if not d[:4].isdigit():
        return 1.0
    year = int(d[:4])
    factor = 1.0 + max(0, min(year - 2010, 20)) * 0.004
    dt = ch.get("doc_type", "") or ""
    if "circular" in dt or "instruction" in dt or dt == "correction_slip":
        factor += 0.03
    return factor


PER_DOC_CAP = 3


def _doc_cap(doc_id, k=TOP_K_FINAL, base=PER_DOC_CAP):
    """How many of the final slots one document may occupy — sublinear in its size.

    A flat cap of 3 was right when the biggest document was the 116-chunk Faiveley
    manual. It is wrong against the 826-chunk shop-schedule report, which is 31% of
    the corpus: for "what activities are covered in SS2?" that report supplied 134
    of the 160 candidates and the cap admitted 3, handing slots 4-8 to unrelated
    wheel-diameter letters. The chunk it discarded at rank 4 was p83 'SS-2
    SCHEDULE.' — the literal answer.

    sqrt//4 keeps the original behaviour everywhere the original reasoning applies
    (116 -> 3, 55 -> 3, a 2-chunk RDSO letter -> 3) and only opens up for documents
    an order of magnitude larger (826 -> 7, 358 -> 4). A document 7x bigger earns
    ~2.4x more slots, not 7x, so chunk count still cannot buy representation.

    The cap scales with `k` because it is a share of the budget, not an absolute:
    widening an enumeration query to 20 slots while holding the cap at 7 would
    spend the extra 13 on unrelated documents, which is the opposite of what an
    exhaustive question needs.
    """
    share = max(1, k // TOP_K_FINAL)
    return max(base, math.isqrt(doc_chunk_counts.get(doc_id, 0)) // 4) * share


def _diversify(res, k, cap=None):
    """Take the top-k in score order, but let no single document occupy more than
    its `_doc_cap` slots; the rest of that document's chunks are held back and used
    only to backfill if there aren't enough other candidates. Pass `cap` to force a
    flat cap (used by A/B measurement).

    Without this, chunk-count decides representation: the bulky OEM manuals
    (Faiveley 116 chunks, Knorr presentation 53, WSP handbook 55) repeat a topic's
    vocabulary far more often than a 1-3 chunk RDSO instruction letter can, so
    they took 5 of 8 slots and pushed the *authoritative* letter out of context
    entirely — even though it is the document that governs the value. Capping is
    deliberately preferred over a bigger authority boost: it changes only how many
    near-duplicate chunks one document may contribute, never the relative order of
    genuine relevance.
    """
    kept, overflow, seen = [], [], Counter()
    for item in res:
        doc = item[1].get("doc_id")
        limit = cap if cap is not None else _doc_cap(doc, k)
        if seen[doc] < limit:
            seen[doc] += 1
            kept.append(item)
            if len(kept) == k:
                return kept
        else:
            overflow.append(item)
    # too few distinct documents to fill k — backfill in score order
    kept.extend(overflow[:k - len(kept)])
    return kept[:k]


def _pool_is_ambiguous(cands):
    """True when the top candidates span >1 coach type or OEM, or >=3 subsystems —
    the case where a rerank most helps separate the right manual from lookalikes.

    The subsystem threshold is 3, not 2: with a dozen subsystems in the corpus,
    two of them appearing in a 15-chunk pool is the normal state of affairs, and
    gating on that would run the flash-lite rerank on essentially every query —
    latency on Render's free tier plus a per-query draw on a shared free quota.
    Coach/OEM spread stays at 2, where it is genuinely a signal."""
    top = [c for _, c in cands[:15]]
    coaches = {ct for c in top for ct in (c.get("coach_type") or [])
               if ct and ct != "common"}
    oems = {c.get("oem") for c in top if c.get("oem")}
    subs = {c.get("subsystem") for c in top if c.get("subsystem")}
    return len(coaches) >= 2 or len(oems) >= 2 or len(subs) >= 3


# A Sleeper rake is a Vande Bharat trainset, so an RDSO letter addressed to
# "Vande Bharat coaches" stays neutral for a Sleeper query instead of demoted.
# Not symmetric: a Sleeper document never answers a chair-car question.
_COACH_PARENT = {"Vande Bharat Sleeper": "Vande Bharat"}


def _coach_factor(ch, query_coach):
    """Route to the queried coach type: boost matches, demote a different coach
    (but never demote 'common' documents that apply to all coaches)."""
    if not query_coach:
        return 1.0
    cts = ch.get("coach_type") or []
    if query_coach in cts:
        return 1.5
    if _COACH_PARENT.get(query_coach) in cts:
        return 1.0
    if cts and "common" not in cts:
        return 0.4
    return 1.0


def retrieve(query, k=TOP_K_FINAL, trace=None):
    """Retrieve the top-k (score, chunk) excerpts for `query`.

    Pass a dict as `trace` to have the routing decisions recorded into it —
    /api/chat logs this so a wrong answer can be explained afterwards from the
    log stream alone. Retrieval was previously a black box in production: the
    only recorded field was how MANY chunks came back, never which ones.
    """
    if not chunks:
        return []
    exp = expand_query(query)
    hinglish_exp = normalize_hinglish(query)
    full_exp = exp + " " + hinglish_exp
    proc = is_procedural(query)
    query_oem = detect_query_oem(query)
    query_coach = detect_query_coach(query)
    query_system = detect_query_system(query)
    # electrical subsystem and demote the very fire-detection chunks it wants.
    t0 = time.monotonic()
    qv = embed_query(full_exp) if emb_matrix is not None else None
    if trace is not None:
        trace["t_embed"] = int((time.monotonic() - t0) * 1000)
        # q_ prefix: these are signals DETECTED IN THE QUERY, distinct from the
        # UI's coach-scope chip that log_usage records as `coach`.
        trace.update(q_coach=query_coach, q_oem=query_oem, q_system=query_system,
                     procedural=proc, rerank_fired=False,
                     # a starved query embedding silently degrades retrieval to
                     # keyword-only; without this, that reads as a bad answer.
                     mode="keyword-only" if qv is None else retrieval_mode())
    if qv is None:
        qterms = set(re.findall(r'\b[a-zA-Z]{2,}\b', full_exp.lower()))
        hits = Counter()
        for t in qterms:
            for idx in keyword_index.get(t, set()):
                hits[idx] += 1
        results = []
        for idx, h in sorted(hits.items(), key=lambda x: (-x[1], x[0]))[:k * 2]:
            score = h / max(len(qterms), 1)
            ch = chunks[idx]
            tags = set(ch.get("tags", []))
            if proc and ("procedure" in tags or "testing" in tags):
                score *= 1.3
            if proc and ("overview" in tags or "general information" in tags):
                score *= 0.5
            ch_oem = ch.get("oem", "")
            if query_oem:
                if ch_oem == query_oem:
                    score *= 1.8
                elif ch_oem and ch_oem != query_oem:
                    score *= 0.3
            score *= _coach_factor(ch, query_coach)
            score *= _system_factor(ch, query_system)
            score *= _recency_factor(ch)
            score *= _supersession_factor(ch)
            results.append((score, ch))
        results.sort(key=lambda x: -x[0])
        results = _fault_code_first(query, results, query_coach, query_oem, query_system)
        return _with_amendments(_diversify(results, k), results, k, trace)

    # Semantic search: cosine == dot product (both sides normalized).
    sims = emb_matrix @ qv.astype(np.float32)
    top_n = min(TOP_K_SEMANTIC, sims.shape[0])
    top_ids = np.argpartition(-sims, top_n - 1)[:top_n]
    top_ids = top_ids[np.argsort(-sims[top_ids])]
    cands = {}
    mx = max(float(sims[top_ids[0]]), 0.01)
    for idx in top_ids:
        idx = int(idx)
        cands[idx] = {"s": float(sims[idx]) / mx, "k": 0.0}
    qterms = set(re.findall(r'\b[a-zA-Z]{2,}\b', full_exp.lower()))
    hits = Counter()
    for t in qterms:
        for idx in keyword_index.get(t, set()):
            hits[idx] += 1
    # Many passages tie at the cut-off. most_common breaks ties by insertion order,
    # which comes from sets of strings and so changed at every restart: the same
    # question could find a page one day and miss it the next. Closest meaning wins.
    ranked = sorted(hits.items(), key=lambda x: (-x[1], -float(sims[x[0]]), x[0]))
    for idx, h in ranked[:TOP_K_SEMANTIC * 2]:
        kw = h / max(len(qterms), 1)
        if idx not in cands:
            cands[idx] = {"s": 0.0, "k": kw}
        else:
            cands[idx]["k"] = kw
    res = []
    for idx, sc in cands.items():
        score = 0.55 * sc["s"] + 0.45 * sc["k"]
        ch = chunks[idx]
        tags = set(ch.get("tags", []))
        if proc and ("procedure" in tags or "testing" in tags):
            score *= 1.3
        if proc and ("overview" in tags or "general information" in tags):
            score *= 0.5
        sec = ch.get("section", "").lower()
        if "abbreviation" in sec:
            score *= 0.4
        sw = set(re.findall(r'\b[a-zA-Z]{3,}\b', sec))
        qw = set(re.findall(r'\b[a-zA-Z]{3,}\b', query.lower()))
        ov = sw & qw
        if ov:
            score *= (1.0 + 0.15 * len(ov))
        ch_oem = ch.get("oem", "")
        if query_oem:
            if ch_oem == query_oem:
                score *= 1.8
            elif ch_oem and ch_oem != query_oem:
                score *= 0.3
        score *= _coach_factor(ch, query_coach)
        score *= _system_factor(ch, query_system)
        score *= _recency_factor(ch)
        score *= _supersession_factor(ch)
        res.append((score, ch))
    res.sort(key=lambda x: -x[0])
    if trace is not None:
        trace["pool"] = len(res)
    # Optional flash-lite rerank, only when the pool spans several manuals (gated
    # by RERANK_ENABLED; fail-safe to hybrid order otherwise).
    if rerank.enabled() and _pool_is_ambiguous(res):
        t0 = time.monotonic()
        res = rerank.rerank(query, res, pool=RERANK_POOL, snippet_query=full_exp)
        if trace is not None:
            trace["rerank_fired"] = True
            trace["t_rerank"] = int((time.monotonic() - t0) * 1000)
    res = _fault_code_first(query, res, query_coach, query_oem, query_system)
    return _with_amendments(_diversify(res, k), res, k, trace)


def _fmt_date(iso):
    """ISO issue_date -> railway-style citation date. 2024-10-01 -> 01.10.2024;
    2024-10 -> 10.2024; 2024 -> 2024. Anything unexpected passes through."""
    if not iso:
        return ""
    parts = iso.split("-")
    if len(parts) == 3:
        return f"{parts[2]}.{parts[1]}.{parts[0]}"
    if len(parts) == 2:
        return f"{parts[1]}.{parts[0]}"
    return iso


def _cite_ref(c):
    """Circular/manual reference string for a chunk: 'LETTER, dt. DD.MM.YYYY'."""
    letter = c.get("letter_no", "")
    dt = _fmt_date(c.get("issue_date", ""))
    if letter and dt:
        return f"{letter}, dt. {dt}"
    return letter or (f"dt. {dt}" if dt else "")


#: Characters this module's own source header treats as structure. `|` is the
#: field separator in "[Source i: doc | sec | p.N …]" AND the markdown table
#: delimiter in the chunk body below it, on a corpus that is 64% tables — so a
#: section title carrying a `|` silently adds a field to the header. `]` closes
#: the header; newlines end it. Strip exactly these, per the rule that you
#: escape your own delimiters rather than "dangerous characters" in the
#: abstract. _doc_label() below already does this for its markdown link; this is
#: the same defence for the field that feeds it.
_HEADER_STRUCTURE = str.maketrans({"|": "/", "]": ")", "[": "(", "\n": " ", "\r": " ", "\t": " "})


def _safe(v, limit=None):
    """One header field, stripped of this template's structural characters.

    Escaping only — `limit` stays None for every registry-authored field so this
    changes no legitimate header. An earlier version capped titles at 120 chars
    and silently shortened "… (Pantry Cars & Generator-cum-Brake Vans, ICF &
    LHB)" to "… ICF & ", dropping the coach type from 13 chunks of a corpus
    where coach type decides the answer. Only `section` is truncated, at the
    same 70 chars it always was.
    """
    if not v:
        return ""
    out = str(v).translate(_HEADER_STRUCTURE).strip()
    return out[:limit] if limit else out


def _page_label(c):
    """'p.4 (PDF p.52)' when the sheet's printed number differs from the PDF
    index (Vol II restarts at 1 every chapter), else 'p.52'."""
    pg, printed = c.get("page_num", ""), c.get("printed_page", "")
    if printed and str(printed) != str(pg):
        return f"p.{printed} (PDF p.{pg})"
    return f"p.{pg}" if pg else ""


def build_context(excerpts):
    lines = []
    for i, (sc, c) in enumerate(excerpts, 1):
        sec = c.get("section", "")
        clause = c.get("section_num", "")
        doc = c.get("title", c.get("doc_id", ""))
        pg = c.get("page_num", "")
        oem = c.get("oem", "")
        coach = c.get("coach_type", []) or []
        raw = c.get("text", "").strip()
        if "|" in raw and "\n" in raw:
            # markdown table chunk — collapsing newlines would destroy the rows
            txt = re.sub(r"[ \t]+", " ", raw)
        else:
            txt = re.sub(r"\s+", " ", raw)
        if len(txt) > CTX_CHUNK_CHARS:
            txt = txt[:CTX_CHUNK_CHARS] + " …"
        h = f"[Source {i}: {_safe(doc)}"
        sec_label = (f"Clause {_safe(clause)} " if clause else "") + _safe(sec)
        if sec_label.strip(): h += f" | {sec_label.strip()[:70]}"
        if pg: h += f" | {_safe(_page_label(c))}"
        if coach: h += f" | Coach: {_safe(', '.join(str(x) for x in coach))}"
        if oem: h += f" | OEM: {_safe(oem)}"
        ref = _cite_ref(c)
        if ref: h += f" | Ref: {_safe(ref)}"
        # Prompt rule 12 (newest governs) needs to know which of two agreeing-
        # looking sources is the older one; the dates alone leave it inferring.
        if c.get("_superseded_by"):
            h += f" | SUPERSEDED by {_safe(c['_superseded_by'])}"
        if c.get("status") == "draft":
            h += " | DRAFT (lower authority)"
        h += "]"
        lines.append(f"{h}\n{txt}")
    return "\n\n".join(lines)


def _doc_label(c):
    """Document title as a markdown link to its source PDF (deep-linked to the
    cited page via #page=N) when the chunk carries a download_url; otherwise the
    bare bold title. Titles have no brackets, but sanitize defensively so a stray
    ']' can't break the markdown link."""
    doc = c.get("title", c.get("doc_id", ""))
    url = c.get("download_url", "")
    if not url:
        return f"**{doc}**"
    text = doc.replace("[", "(").replace("]", ")")
    pg = c.get("page_num", "")
    href = f"{url}#page={pg}" if pg else url
    return f"[**{text}**]({href})"


def build_sources_list(excerpts):
    """The same citations as build_sources(), as structured rows.

    Returned alongside — never instead of — the markdown string, so an older
    client keeps rendering exactly what it does today. Purely a projection of
    chunk metadata; it does not touch retrieval or scoring.
    """
    rows, seen = [], set()
    for _, c in excerpts:
        doc = c.get("title", c.get("doc_id", ""))
        sec = c.get("section", "")[:50]
        clause = c.get("section_num", "")
        pg = c.get("page_num", "")
        key = f"{doc}|{clause}|{sec}"
        if key in seen:
            continue
        seen.add(key)
        url = c.get("download_url", "")
        rows.append({
            "doc_id": c.get("doc_id", ""),
            "title": doc,
            "section": sec,
            "clause": clause,
            "page": pg,
            "printed_page": c.get("printed_page", ""),
            # authority badges on the source card: "draft" content, and the
            # newer document that supersedes this one (its letter + date)
            "status": c.get("status", ""),
            "superseded_by": c.get("_superseded_by", ""),
            "letter_no": c.get("letter_no", ""),
            "issue_date": c.get("issue_date", ""),
            "date_label": _fmt_date(c.get("issue_date", "")),
            "ref": _cite_ref(c),
            "coach_type": c.get("coach_type") or [],
            "oem": c.get("oem", ""),
            "url": (f"{url}#page={pg}" if url and pg else url),
        })
    return rows


def build_sources(excerpts):
    parts, seen = [], set()
    for _, c in excerpts:
        doc = c.get("title", c.get("doc_id", ""))
        sec = c.get("section", "")[:50]
        clause = c.get("section_num", "")
        pg = c.get("page_num", "")
        key = f"{doc}|{clause}|{sec}"
        if key not in seen:
            seen.add(key)
            s = _doc_label(c)
            loc = []
            if clause: loc.append(f"Clause {clause}")
            if sec: loc.append(sec)
            if loc: s += " → " + " ".join(loc)
            if pg: s += f" ({_page_label(c)})"
            ref = _cite_ref(c)
            if ref: s += f" — {ref}"
            parts.append(s)
    return "\n".join(f"- {p}" for p in parts)
