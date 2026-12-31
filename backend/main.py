"""
main.py — FastAPI backend for the Maintenance Assistant.

Endpoints:
  GET  /api/health           keep-alive / readiness
  GET  /api/systems          maintenance areas + live chunk/doc counts (nav)
  GET  /api/documents        the reference shelf — one row per source PDF
  POST /api/chat             {question, history[], coach?} -> {answer, sources, ...}
  POST /api/transcribe       multipart audio       -> {text, lang, confidence, alternatives[]}
  POST /api/tts              {text, lang}           -> audio/mpeg (only if browser TTS off)
  POST /api/feedback         {message_id, rating, reasons?, note?, ...} -> stdout + Sheet webhook

The RAG brain lives in rag.py / voice_text.py (ported from the original Gradio
app). I/O edges (LLM, STT, TTS) are reliable free providers — see llm.py / stt.py.
"""
import load_env  # noqa: F401  — must precede the imports below (env read at import time)

import os, json, re, time, uuid
from datetime import datetime
from contextlib import asynccontextmanager

import requests
from fastapi import BackgroundTasks, FastAPI, UploadFile, File, Form, Header
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel

import rag
import catalog
import cooldown
import llm
import stt
import tts
import verify
import nidaan
import review
import case_index
from voice_text import detect_language

# CORS: comma-separated origins via env, default allow-all for easy local dev.
_origins_env = os.environ.get("ALLOWED_ORIGINS", "*")
ALLOWED_ORIGINS = [o.strip() for o in _origins_env.split(",")] if _origins_env else ["*"]


@asynccontextmanager
async def lifespan(app: FastAPI):
    rag.init_kb()
    case_index.load()   # published Nidaan cases, for logged-in users' answers
    yield


app = FastAPI(title="Maintenance Assistant API", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(nidaan.router)   # Nidaan case studies: /api/auth, /api/cases, /api/admin/cases
app.include_router(review.router)   # Nidaan site review: /api/review (admin)


# ---- usage logging (stdout — Render disk is ephemeral) ----
def log_usage(**entry):
    entry["timestamp"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    try:
        print("USAGE " + json.dumps(entry, ensure_ascii=False))
    except Exception:
        pass


# ================================================================
# Schemas
# ================================================================
class Turn(BaseModel):
    role: str
    content: str


class CaseContext(BaseModel):
    case_id: str
    step_id: str | None = None
    part_ids: list[str] = []
    coach_type: str | None = None


class ChatRequest(BaseModel):
    question: str
    history: list[Turn] = []
    # Optional coach scope set in the UI ("LHB" / "ICF" / "Vande Bharat" /
    # "Vande Bharat Sleeper" / "Amrit Bharat" / "Vande Metro"). Absent or empty
    # means today's exact behaviour.
    coach: str | None = None
    # Set by Nidaan's "Ask about this": the case and step the user is studying.
    case: CaseContext | None = None


class TTSRequest(BaseModel):
    text: str
    lang: str = "en"


class FeedbackRequest(BaseModel):
    message_id: str
    rating: str            # "up" | "down"
    question: str = ""
    answer_preview: str = ""
    note: str = ""
    # All optional so an older cached client's payload still validates.
    request_id: str = ""   # joins the rating to the answer's USAGE/trace line
    reasons: list[str] = []
    correction: str = ""   # "the right value / reference is …"
    answer: str = ""       # full text — a 300-char preview cannot show the error
    provider: str = ""
    sources: list[str] = []  # "doc_id p.N", as cited under the answer
    values_suppressed: int = 0


# Google Apps Script web app that appends one row per rating to a Sheet (script
# in ingest/eval/feedback_sheet.gs). Unset => stdout only, as before.
FEEDBACK_WEBHOOK_URL = os.environ.get("FEEDBACK_WEBHOOK_URL", "").strip()


# ================================================================
# Routes
# ================================================================
@app.get("/api/health")
def health():
    import embed
    return {
        "status": "ok",
        "commit": os.environ.get("RENDER_GIT_COMMIT", "")[:7],   # which deploy is answering
        "chunks": len(rag.chunks),
        "retrieval_mode": rag.retrieval_mode(),
        "embedding_shape": rag.embedding_shape(),
        "embedding_model": embed.current_model() if embed.available() else None,
        "gemini_model": llm.GEMINI_MODEL,
        "documents": len({c.get("doc_id") for c in rag.chunks}),
        # Provider pools currently skipped after a 429 / auth error — the first
        # thing to check when answers read "AI summary unavailable".
        "llm_cooldown": cooldown.status(),
    }


@app.get("/api/systems")
def systems():
    """Maintenance areas with live counts — drives the nav and the empty state.
    Derived from the loaded KB, so an ingest updates it with no code change."""
    return {"systems": catalog.systems()}


@app.get("/api/documents")
def documents():
    """The reference shelf: every source document with its R2 PDF link."""
    docs = catalog.documents()
    return {"count": len(docs), "documents": docs}


# Marker that the previous assistant turn was our clarification prompt (see
# rag.clarification_needed) — used to detect a coach/OEM follow-up answer.
_CLARIFY_MARKER = "please tell me the"

# The answer LLM sometimes formats a unit as LaTeX ("DFT of $125\,\mu m$"). The
# frontend renders markdown with remark-gfm and no math plugin, so the delimiters
# and control sequences reach the technician verbatim. Unwrap inline math and drop
# the backslash commands rather than leave "$125\" on screen.
_LATEX_INLINE = re.compile(r"\$\$?(?P<inner>[^$\n]{1,120}?)\$\$?")
# \text{Nm} / \mathrm{V} — unwrap to the braced content
_LATEX_WRAP = re.compile(r"\\(?:text|mathrm|mathit|mathbf|mathsf)\s*\{([^}]*)\}")
# whatever is left: spacing commands, sub/superscript markers, stray braces
_LATEX_RESIDUE = re.compile(r"\\[,;:!> ]|\\[a-zA-Z]+|[\^_{}]")
_GREEK = {"mu": "µ", "Omega": "Ω", "omega": "ω", "deg": "°", "circ": "°",
          "times": "×", "cdot": "·", "pm": "±", "approx": "≈",
          "leq": "≤", "geq": "≥", "le": "≤", "ge": "≥"}


def _strip_latex(text):
    """Turn inline LaTeX math into the plain text a maintenance answer should use.

    The model occasionally formats a unit as math ("DFT of $125\\,\\mu m$"); the
    frontend renders markdown with remark-gfm and no math plugin, so a technician
    saw the literal "$125\\". Three ordered passes — order matters, because each
    one would otherwise consume what the next needs."""
    if not text or "$" not in text:
        return text

    def _unwrap(m):
        inner = m.group("inner")
        # Only treat this as math if it carries a control sequence or is a bare
        # token — otherwise two currency amounts ("$5 and $10") read as one span.
        if "\\" not in inner and " " in inner:
            return m.group(0)
        inner = _LATEX_WRAP.sub(lambda g: g.group(1), inner)     # 1. \text{Nm} -> Nm
        inner = re.sub(r"\\([a-zA-Z]+)",                         # 2. \mu -> µ
                       lambda g: _GREEK.get(g.group(1), "\\" + g.group(1)), inner)
        inner = _LATEX_RESIDUE.sub("", inner)                    # 3. \, ^ _ { }
        inner = re.sub(r"\s+", " ", inner).strip()
        # a removed control sequence leaves "125µ m" — close the gap it made
        return re.sub(r"(?<=[µΩ°×·±])\s+(?=[A-Za-z])", "", inner)

    return _LATEX_INLINE.sub(_unwrap, text)


def _apply_coach_scope(query, coach):
    """Fold the UI's coach-scope selection into the retrieval query.

    The scope chip exists so a technician working on a Vande Bharat rake does
    not have to answer 'which coach type?' on every vague symptom query — each
    of those clarifications costs a full round trip on Render's free tier.

    Naming the coach in the query is all that is needed: rag.detect_query_coach
    picks it up and _coach_factor boosts that coach's chunks while leaving
    IR-wide ('common') documents at 1.0. An explicit coach in the question
    always wins, so the chip can never override what the user actually typed.
    """
    if not coach:
        return query
    coach = coach.strip()
    if not coach or coach.lower() in ("all", "any"):
        return query
    if rag.detect_query_coach(query):
        return query
    if not rag.detect_query_coach(coach):
        return query          # unrecognised value — ignore rather than pollute
    return f"{coach} {query}"


_LOG_RESERVED = frozenset({
    "type", "question", "retrieval_count", "lang", "coach", "clarify",
    "response_length", "values_suppressed", "suppressed", "timestamp",
    "request_id",
})


def _retrieval_trace(rquery, question, excerpts, trace, provider=None):
    """The retrieval decisions behind one answer, for the usage log.

    Without this an answer cannot be explained after the fact: the log recorded
    how many chunks came back but never which ones, so diagnosing a wrong answer
    meant re-running retrieval locally and hoping the KB and flags matched prod.
    Kept compact — 8 short rows per query at ~30 users."""
    entry = {
        "retrieved": [
            {"c": c.get("chunk_id"), "d": c.get("doc_id"),
             "p": c.get("page_num"), "s": round(float(s), 4)}
            for s, c in excerpts
        ],
        "llm_provider": provider,
    }
    if rquery != question:          # coach scope or clarify-refold rewrote it
        entry["rquery"] = rquery
    # Drop unset routing signals (coach/oem/system are None when not detected),
    # but keep rerank_fired even when False — "the rerank did not run" is the
    # answer to half the ranking questions this log exists to settle.
    entry.update({k: v for k, v in trace.items()
                  if v or k == "rerank_fired"})
    # Never let a trace key collide with a log_usage argument: that raised
    # TypeError and 500'd the request for the sake of a log field.
    return {k: v for k, v in entry.items() if k not in _LOG_RESERVED}


def _retrieval_query(question, history):
    """Refold the original question into a terse clarify answer.

    After the bot asks 'which coach type?', the user replies just 'LHB'. Run
    verbatim, retrieval collapses onto the bare word 'LHB' and coach-boosts every
    LHB doc (including all WSP manuals) — the cross-system contamination users
    saw. When the previous turn was our clarify prompt, or the message is a short
    bare coach/OEM answer, prepend the last real user question so retrieval keeps
    the actual subject."""
    if not history:
        return question
    prev = history[-1]
    prev_clarify = (getattr(prev, "role", "") == "assistant"
                    and _CLARIFY_MARKER in (prev.content or "").lower())
    bare_answer = (len(question.split()) <= 4
                   and bool(rag.detect_query_coach(question)
                            or rag.detect_query_oem(question)))
    if not (prev_clarify or bare_answer):
        return question
    prior_user = [t.content for t in history
                  if getattr(t, "role", "") == "user" and (t.content or "").strip()]
    if not prior_user:
        return question
    return f"{prior_user[-1]} {question}"


@app.post("/api/chat")
def chat(req: ChatRequest, authorization: str | None = Header(None)):
    question = (req.question or "").strip()
    if not question:
        return JSONResponse({"error": "empty question"}, status_code=400)
    # Nidaan: a logged-in user's answers may also draw on published case studies;
    # inside a case ("Ask about this") the case is briefed and the coach scope
    # defaults to Vande Bharat.
    authed = nidaan._role(authorization) is not None
    in_case = req.case.case_id if (req.case and authed) else None
    coach = req.coach or ("Vande Bharat" if in_case else None)

    t_start = time.monotonic()
    # Joins this answer's USAGE line to any feedback given on it later.
    request_id = uuid.uuid4().hex
    lang = detect_language(question)
    rquery = _apply_coach_scope(_retrieval_query(question, req.history), coach)
    # An exhaustive question needs more evidence and more room to write it out
    # than a value lookup does; see rag.is_enumeration.
    enumerating = rag.is_enumeration(question)
    k = rag.TOP_K_ENUMERATE if enumerating else rag.TOP_K_FINAL
    trace = {"enumerate": enumerating}
    excerpts = rag.retrieve(rquery, k=k, trace=trace)
    if not excerpts:
        log_usage(type="chat", request_id=request_id, question=question,
                  retrieval_count=0, lang=lang, coach=req.coach or None)
        return {
            "answer": "No relevant content found. Rephrase or consult supervisor.",
            "sources": "", "sources_list": [], "retrieval_count": 0, "lang": lang,
            "retrieval_mode": rag.retrieval_mode(), "request_id": request_id,
        }

    # Symptoms-only query that would blend specs across coaches/OEMs → ask first.
    # Use the refolded query so a just-answered clarify isn't asked again.
    clarify = rag.clarification_needed(rquery, excerpts)
    if clarify:
        log_usage(type="chat", request_id=request_id, question=question,
                  retrieval_count=len(excerpts), lang=lang, clarify=True,
                  **_retrieval_trace(rquery, question, excerpts, trace))
        return {
            "answer": clarify,
            "sources": rag.build_sources(excerpts),
            "sources_list": rag.build_sources_list(excerpts),
            "retrieval_count": len(excerpts),
            "lang": lang,
            "retrieval_mode": rag.retrieval_mode(),
            "clarify": True,
            "request_id": request_id,
        }

    # library ranking is untouched; matching case-study passages follow it
    library = excerpts
    excerpts = library + (case_index.search(rquery, exclude=in_case) if authed else [])
    ctx = rag.build_context(excerpts)
    # The guards confirm a value against this text, which holds the library
    # passages only: a figure in another depot's case record is depot
    # experience, not an authority, so it must not "confirm" a value. Inside a
    # case, that case's own brief is added, so its recorded figures stay.
    guard_ctx = rag.build_context(library)
    # "How many CAIs?" is a cardinality of the registry, present in no passage —
    # top-k retrieval cannot put 27 documents in front of the model. Count it
    # here and prepend it as a labelled facts block, alongside the passages.
    facts = catalog.corpus_facts(rquery, coach)
    counts = None
    if facts:
        ctx = facts[0] + "\n\n" + ctx
        guard_ctx = facts[0] + "\n\n" + guard_ctx
        counts = facts[1]
    brief = case_index.brief(in_case, req.case.step_id) if in_case else ""
    if brief:
        ctx = brief + "\n\n" + ctx
        guard_ctx = brief + "\n\n" + guard_ctx
    history = [t.model_dump() for t in req.history]
    attempts = []
    t_llm = time.monotonic()
    answer, provider = llm.generate_answer(
        question, ctx, lang, history,
        max_tokens=llm.MAX_TOKENS_ENUMERATE if enumerating else llm.MAX_TOKENS,
        attempts=attempts)
    trace["t_llm"] = int((time.monotonic() - t_llm) * 1000)
    # Every provider tried, with status and time — says which pool failed and
    # where the seconds went when an answer was slow or fell through.
    trace["llm_attempts"] = attempts
    answer = _strip_latex(answer)
    # Numeric-fidelity hard guard: suppress any technical value the answer states
    # that is not present verbatim in the retrieved source (fail closed).
    answer, suppressed = verify.guard_answer(answer, guard_ctx)
    if counts:
        answer, bad_counts = verify.guard_counts(answer, counts, guard_ctx)
        suppressed += bad_counts
    # Bind the claim to the budget that was actually spent: "there is no such
    # procedure" / "these are all of them" needs the TOP_K_ENUMERATE sweep, not
    # the 8-chunk value-lookup budget. Inert when `enumerating` is True.
    answer, bad_claims = verify.guard_exhaustive(answer, enumerating, guard_ctx)
    suppressed += bad_claims
    # Precautions and hand actions that none of the passages contain. Checked against
    # everything the model was given, and kept out of values_suppressed, which counts
    # withheld values; the log says what was found.
    answer, invented = verify.guard_actions(answer, ctx) if provider != "none" else (answer, [])
    if provider != "none":
        answer = verify.hv_note(question, answer)
    sources = rag.build_sources(excerpts)
    # Part chips (Vande Bharat only: the parts are the VB viewer's) and, for a
    # logged-in user, published cases on the same parts or system.
    vb = bool(in_case) or rag.detect_query_coach(rquery) == "Vande Bharat"
    part_ids = [p for p in dict.fromkeys((req.case.part_ids if in_case else [])
                                         + case_index.parts_in(question + "\n" + answer))
                if p in case_index.PART][:6] if vb else []
    parts = [{"part_id": p, "name": case_index.PART[p]["name"], "layer": case_index.PART[p]["layer"],
              "coach_types": case_index.PART[p]["coach_types"],
              "related": case_index.related_count(p, in_case)} for p in part_ids]
    related = case_index.related_cases(part_ids, question, in_case) if authed else []

    trace["t_total"] = int((time.monotonic() - t_start) * 1000)
    log_usage(type="chat", request_id=request_id, question=question,
              retrieval_count=len(excerpts), lang=lang,
              coach=coach, case=in_case,
              response_length=len(answer),
              values_suppressed=len(suppressed),
              suppressed=[t for _, t in suppressed] or None,
              invented=[t[:120] for _, t in invented] or None,
              **_retrieval_trace(rquery, question, excerpts, trace, provider))
    return {
        "answer": answer,
        "sources": sources,
        "sources_list": rag.build_sources_list(excerpts),
        "retrieval_count": len(excerpts),
        "lang": lang,
        "retrieval_mode": rag.retrieval_mode(),
        # The guard withheld these values because they were not present verbatim
        # in the retrieved source. Surfaced so the user knows something was held
        # back rather than silently absent — a maintenance user needs to know to
        # go and check the manual.
        "values_suppressed": len(suppressed),
        "request_id": request_id,
        # Echoed back with feedback, so a rating says which model wrote it.
        "provider": provider,
        "parts": parts,
        "related_cases": related,
    }


@app.post("/api/transcribe")
async def transcribe(audio: UploadFile = File(...)):
    audio_bytes = await audio.read()
    filename = audio.filename or "audio.webm"
    result = stt.transcribe(audio_bytes, filename)
    log_usage(type="transcribe", text=result.get("text", ""),
              confidence=result.get("confidence"), lang=result.get("lang"))
    return result


def _post_feedback_row(row):
    """Append a rating to the feedback Sheet. Runs after the response is sent;
    a failure is logged and never reaches the user."""
    try:
        # Apps Script answers a POST with a 302 to the script's output; the row
        # is already written by then, so the redirect is not followed.
        r = requests.post(FEEDBACK_WEBHOOK_URL, json=row, timeout=10,
                          allow_redirects=False)
        if r.status_code >= 400:
            print(f"feedback webhook {r.status_code}: {r.text[:200]}")
    except Exception as e:
        print(f"feedback webhook error: {e}")


@app.post("/api/feedback")
def feedback(req: FeedbackRequest, background: BackgroundTasks):
    """Thumbs up/down on an answer — the only channel that surfaces a wrong
    answer the numeric guard could not catch.

    Render's disk is ephemeral and its log stream is short-lived, so the stdout
    line alone was a rating nobody would ever read. It is kept (it joins the
    chat trace by request_id), and each rating is also appended to a Google
    Sheet the depot can review — see ingest/eval/README.md "Feedback triage"."""
    rating = req.rating if req.rating in ("up", "down") else "unknown"
    reasons = [r[:40] for r in req.reasons[:8]]
    log_usage(type="feedback", rating=rating, message_id=req.message_id,
              request_id=req.request_id or None,
              question=req.question[:300], answer_preview=req.answer_preview[:300],
              reasons=reasons or None, note=req.note[:500] or None,
              correction=req.correction[:500] or None,
              provider=req.provider or None)
    if FEEDBACK_WEBHOOK_URL:
        background.add_task(_post_feedback_row, {
            "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "request_id": req.request_id,
            "message_id": req.message_id,
            "rating": rating,
            "reasons": ", ".join(reasons),
            "note": req.note[:1000],
            "correction": req.correction[:1000],
            "question": req.question[:1000],
            "answer": (req.answer or req.answer_preview)[:4000],
            "provider": req.provider[:60],
            "sources": "; ".join(s[:120] for s in req.sources[:20]),
            "values_suppressed": req.values_suppressed,
        })
    return {"ok": True}


@app.post("/api/tts")
def text_to_speech(req: TTSRequest):
    path = tts.synthesize(req.text, req.lang)
    if not path:
        return JSONResponse({"error": "tts unavailable"}, status_code=204)
    media = "audio/wav" if path.endswith(".wav") else "audio/mpeg"
    return FileResponse(path, media_type=media, filename=os.path.basename(path))


if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("PORT", 8000))
    uvicorn.run("main:app", host="0.0.0.0", port=port)
