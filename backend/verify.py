"""
verify.py — numeric-fidelity hard guard.

After the LLM drafts an answer, every safety-critical *value* it states must be
present verbatim in the retrieved source context, or it is suppressed. This is
the last line of defence against a hallucinated torque / voltage / air-gap /
fault-code / part-number reaching a maintenance technician.

Design principle: **fail CLOSED**. A value the guard cannot confirm is replaced
with a "refer to manual/supervisor" marker. A false suppression is safe (the
technician consults the manual); a false pass — a confident wrong number — is a
safety defect, so any ambiguity resolves to suppression.

What is checked (answer BODY only; the trailing "**Reference:**" citation block
with its page/clause numbers and letter dates is left untouched):
  - numbers carrying a unit           e.g. 110 V, 0.8 mm, 3.8 bar, 68 °C, 90 Nm
  - tolerances / ranges               e.g. 0.8–1.5 mm, ±0.5 mm
  - fault / error / trip codes         e.g. "fault code 4.3", "error code E12"
  - part / model designations          e.g. FT0027800-003, MB04, MGS2, DV12

Verification is unit-normalized: "2A" ≡ "2 A", "3.8bar" ≡ "3.8 bar". A value is
confirmed when its whitespace-stripped form (or, for a range, either endpoint
with its unit) is a substring of the whitespace-stripped context.

Known limitation: a value whose unit lives in a *separate table cell* from its
number (header "(mm)" far from the cell "0.8") cannot be confirmed by adjacency
and will be suppressed — safe, but over-cautious. The accuracy eval (ingest/eval)
measures this false-suppression rate so the patterns can be tuned.
"""
import re

PLACEHOLDER = "[value not confirmed in source — refer to manual/supervisor]"

# Units seen across FSDS/FDSS/WSP and general mechanical maintenance. Longer
# tokens must precede their prefixes in the alternation so "Vdc" beats "V",
# "Nm" beats "N", "kHz" beats "Hz", "mm" beats "m".
_UNITS = [
    "vdc", "vac", "kv", "mv", "va", "v",
    "ma", "ka", "a",
    "kw", "w",
    "mpa", "kpa", "psi", "bar",
    "knm", "nm", "n",
    "khz", "mhz", "hz",
    "kohm", "mohm", "ohm", "Ω",       # Ω
    "mm²", "sqmm", "µm", "um", "mm", "cm", "km", "m",
    "kg", "g", "t",
    "°c", "℃", "degc",            # °C, ℃
    "ms", "µs", "sec", "s", "min", "hr", "h",
    "rpm", "%", "lpm",
]
_UNIT_ALT = "|".join(re.escape(u) for u in sorted(_UNITS, key=len, reverse=True))

_NUM = r"\d+(?:[.,]\d+)?"

# A value: optional ± sign, a number, an optional range/tolerance partner, a unit.
# The trailing lookahead stops a unit letter from being glued onto a following
# word (so "12 Valve" does NOT read as 12 V).
_VALUE_RE = re.compile(
    r"(?P<val>(?:±\s*)?" + _NUM
    + r"(?:\s*(?:±|\+/-|to|–|—|~|-)\s*" + _NUM + r")?"
    + r"\s*(?:" + _UNIT_ALT + r"))(?![A-Za-z0-9µ])",
    re.IGNORECASE,
)

# Fault/error/trip/alarm/display codes — only when a keyword makes intent explicit,
# to avoid stripping ordinary numbers or button names (S1/S2).
_FAULT_RE = re.compile(
    r"(?:fault|error|failure|trip|alarm|display)\s*code[s]?\s*"
    r"(?:no\.?|number|[:#\-])?\s*(?P<code>[A-Za-z]?\d{1,4}(?:\.\d+)?)",
    re.IGNORECASE,
)

# Part / model designations: a token >=4 chars mixing letters and digits, e.g.
# FT0027800-003, MB04, EB01, DV12, MGS2. Pure numbers (dates, clause nums) and
# short button names (S1) are excluded by the letter+digit+length requirements.
_PART_RE = re.compile(
    r"\b(?=[A-Za-z0-9][A-Za-z0-9/\-]{3,})(?=[A-Za-z0-9/\-]*[A-Za-z])"
    r"(?=[A-Za-z0-9/\-]*\d)[A-Za-z0-9]+(?:[/\-][A-Za-z0-9]+)*\b"
)

# Schedule, examination and interval names are shaped exactly like part numbers
# (letters + digits + a hyphen) but designate a maintenance occasion, not a
# component. Guarding them was a live defect: the corpus writes "SS 1" / "SS-II"
# / "2 pack" and an answer writing "SS-1" / "SS-2" / "2-pack" had the token
# replaced by the placeholder MID-SENTENCE, so a correct answer read as a
# withheld value. They carry no safety-critical magnitude, so exclude them.
_SCHEDULE_TOKENS = re.compile(
    r"^(?:ss[-\s]?(?:1|2|3|i{1,3})|poh|ioh|aoh|toh|d[-\s]?[123](?:[-\s]?d?[123])?"
    r"|\d{1,2}[-\s]?m(?:onthly)?|ss\d?/\d+m?)$",
    re.IGNORECASE,
)

# Where the citation block starts; everything from here on is not guarded.
_REF_SPLIT = re.compile(r"\*\*\s*reference\s*:?\s*\*\*|(?:^|\n)\s*reference\s*:",
                        re.IGNORECASE)


def _compact(s):
    """Lowercase, unify dashes, drop ± and whitespace so unit spacing/commas
    don't defeat a match. Commas in decimals are also normalized to dots."""
    s = s.lower()
    s = (s.replace("–", "-").replace("—", "-").replace("~", "-")
           .replace("±", ""))
    s = re.sub(r"(?<=\d),(?=\d)", ".", s)   # 3,8 -> 3.8
    s = re.sub(r"\s+", "", s)
    return s


def _compact_sep(s):
    """_compact, plus separators dropped — for part/model designations only.

    A designation's separators are formatting, not identity: the same part is
    written FT0027800-003 / FT0027800/003 / "FT0027800 003" across manuals, and
    _compact removes the spacing but NOT the hyphen, so the three forms did not
    match each other. Never used for values or ranges, where '-' means 'to'."""
    return _compact(s).replace("-", "").replace("/", "")


def _value_targets(val):
    """Compact strings, any of which appearing in the compacted context confirms
    the value. For a range, either endpoint carrying the unit also confirms it."""
    t = _compact(val)
    targets = {t}
    m = re.match(r"^([\d.]+)-([\d.]+)([a-zµ°℃%²Ω]+)$", t)
    if m:
        a, b, unit = m.groups()
        targets.add(a + unit)
        targets.add(b + unit)
    return targets


def _spans(answer):
    """All (start, end, kind, verify_targets) value spans in the answer body,
    de-overlapped with priority value > fault-code > part-number."""
    found = []
    for m in _VALUE_RE.finditer(answer):
        found.append((m.start("val"), m.end("val"), "value",
                      _value_targets(m.group("val"))))
    for m in _FAULT_RE.finditer(answer):
        found.append((m.start("code"), m.end("code"), "fault-code",
                      {_compact(m.group("code"))}))
    for m in _PART_RE.finditer(answer):
        tok = m.group(0)
        if _SCHEDULE_TOKENS.match(tok):
            continue                     # SS-2 / POH / 9M name an occasion, not a part
        # matched against the separator-stripped context (see _compact_sep)
        found.append((m.start(), m.end(), "part-number", {_compact_sep(tok)}))

    found.sort(key=lambda s: (s[0], -(s[1] - s[0])))
    out, last_end = [], -1
    for start, end, kind, targets in found:
        if start >= last_end:            # keep first / longest, drop overlaps
            out.append((start, end, kind, targets))
            last_end = end
    return out


def guard_answer(answer, context):
    """Return (clean_answer, stripped) where every unconfirmed value in the
    answer body has been replaced by PLACEHOLDER. `stripped` lists the
    (kind, text) of each suppressed value for logging."""
    if not answer or not context:
        return answer, []

    split = _REF_SPLIT.search(answer)
    body_end = split.start() if split else len(answer)
    body, tail = answer[:body_end], answer[body_end:]

    ctx = _compact(context)
    ctx_sep = _compact_sep(context)      # part/model designations only
    stripped = []
    pieces, cursor = [], 0
    for start, end, kind, targets in _spans(body):
        haystack = ctx_sep if kind == "part-number" else ctx
        if any(t and t in haystack for t in targets):
            continue                     # confirmed verbatim in source
        pieces.append(body[cursor:start])
        pieces.append(PLACEHOLDER)
        stripped.append((kind, body[start:end]))
        cursor = end
    pieces.append(body[cursor:])
    return "".join(pieces) + tail, stripped


# The noun each countable doc_type is referred to by in an answer. Only the
# family the corpus-facts block actually answered is guarded — a count of
# anything else in the same answer is left alone.
_COUNT_NOUNS = {
    "coach_alteration_instruction": r"cai'?s?|coach\s+alteration\s+instructions?",
    "special_maintenance_instruction": r"smi'?s?|special\s+maintenance\s+instructions?",
    "instruction_letter": r"instruction\s+letters?|rdso\s+letters?",
    "circular": r"circulars?",
    "maintenance_manual": r"manuals?",
    "report": r"reports?",
    "oem_manual": r"oem\s+manuals?",
    None: r"documents?|references?",
}


# ---- exhaustive / absence claims -------------------------------------------
# An answer can assert two very different things, and they cost different
# amounts of evidence: "here is a value" needs one passage; "there is no such
# requirement" or "these are all of them" needs a search of everywhere it could
# have been. Only the enumeration budget (TOP_K_ENUMERATE) pays for the second,
# and nothing stopped an answer making it off the 8-chunk value-lookup budget.
#
# Deliberately narrow, because the system prompt *instructs* two kinds of
# absence statement that must survive untouched:
#   rule 14 - "say plainly which referenced list is not in CONTEXT"
#   rule 15 - "end with one line stating what you covered and that more may exist"
# Both scope themselves to the retrieved extract. What gets suppressed is the
# UNSCOPED, absolute claim about the world or the corpus.
EXHAUSTIVE_PLACEHOLDER = ("[completeness not verified against the full document "
                          "— refer to the manual/supervisor]")

# A sentence carrying any of these has scoped itself and is left alone.
_SCOPED = re.compile(
    r"\b(?:in|from|within)\s+(?:the\s+)?(?:provided\s+|retrieved\s+|given\s+|above\s+)?"
    r"(?:context|extract|excerpt|passage|sources?|documents?\s+provided|knowledge\s+base)\b"
    r"|\bnot\s+in\s+context\b|\bmay\s+exist\b|\bmay\s+be\s+(?:present|available)\b"
    r"|\bavailable\s+here\b|\bthis\s+knowledge\s+base\b|\bfull\s+document\b"
    r"|\bcomplete\s+matrix\b|\bcovered\s*:", re.I)

# Unscoped absolute claims: absence, or exhaustiveness presented as complete.
_EXHAUSTIVE = re.compile(
    r"\bthere\s+(?:is|are)\s+no\b"
    r"|\bno\s+\w+(?:\s+\w+){0,3}\s+(?:exists?|is\s+specified|is\s+mentioned|is\s+defined|is\s+required|is\s+prescribed)\b"
    r"|\b(?:is|are)\s+not\s+specified\s+anywhere\b"
    r"|\bthese\s+are\s+all\s+(?:the|of)\b"
    r"|\bthat\s+is\s+the\s+(?:complete|full|entire)\s+list\b"
    r"|\bthe\s+(?:complete|full|entire)\s+list\s+(?:is|are)\b"
    r"|\bno\s+such\s+(?:procedure|requirement|instruction|value|activity)\b",
    re.I)

_SENT_SPLIT = re.compile(r"(?<=[.!?])\s+|\n+")


def guard_exhaustive(answer, enumerating, context=None):
    """Suppress unscoped absence/exhaustiveness claims made on the cheap budget.

    Returns (answer, stripped) exactly like guard_answer/guard_counts, so it
    slots into the same chain. Inert when `enumerating` is True: that question
    was routed to TOP_K_ENUMERATE and the wider evidence was actually gathered,
    so the claim is licensed.

    The claim is not merely discouraged, it is unsupportable — there is no
    20-chunk sweep in the transcript it could have come from. That is the whole
    point of binding the claim to the budget rather than to a prompt line.
    """
    if not answer or enumerating:
        return answer, []
    split = _REF_SPLIT.search(answer)
    body_end = split.start() if split else len(answer)
    body, tail = answer[:body_end], answer[body_end:]

    out, stripped, cursor = [], [], 0
    for m in _SENT_SPLIT.finditer(body + " "):
        sent = body[cursor:m.start()]
        if sent.strip() and _EXHAUSTIVE.search(sent) and not _SCOPED.search(sent):
            out.append(EXHAUSTIVE_PLACEHOLDER)
            stripped.append(("exhaustive", sent.strip()))
        else:
            out.append(sent)
        out.append(body[m.start():m.end()])
        cursor = m.end()
    rest = body[cursor:]
    if rest.strip() and _EXHAUSTIVE.search(rest) and not _SCOPED.search(rest):
        out.append(EXHAUSTIVE_PLACEHOLDER)
        stripped.append(("exhaustive", rest.strip()))
    else:
        out.append(rest)

    if not stripped:
        return answer, []
    return "".join(out) + tail, stripped


def guard_counts(answer, facts, context):
    """Hold a stated document count to the registry figure.

    _VALUE_RE only matches numbers carrying a unit, so a bare count was neither
    verified nor suppressed — "there are 3 CAIs" passed the guard untouched while
    being wrong by 24.

    Deliberately narrow, because over-suppression mangles a correct answer
    mid-sentence: it runs only when a corpus-facts block was supplied, only
    against the one noun family that block counted, and it accepts any figure
    that either matches the register or appears verbatim in the retrieved pages
    (the shop-schedule annexure legitimately states a different, older total).
    """
    if not answer or not facts:
        return answer, []
    noun = _COUNT_NOUNS.get(facts.get("doc_type"))
    if not noun:
        return answer, []

    split = _REF_SPLIT.search(answer)
    body_end = split.start() if split else len(answer)
    body, tail = answer[:body_end], answer[body_end:]

    claim = re.compile(r"\b(?P<n>\d{1,4})\s+(?:\w+[\s-]+){0,3}?(?:" + noun + r")\b",
                       re.IGNORECASE)
    allowed = {str(facts.get("count"))}
    ctx = context or ""
    stripped, pieces, cursor = [], [], 0
    for m in claim.finditer(body):
        n = m.group("n")
        if n in allowed or re.search(rf"(?<![\d.]){re.escape(n)}(?![\d.])", ctx):
            continue                     # register agrees, or a page states it
        s, e = m.start("n"), m.end("n")
        pieces.append(body[cursor:s])
        pieces.append(PLACEHOLDER)
        stripped.append(("count", body[s:e]))
        cursor = e
    if not stripped:
        return answer, []
    pieces.append(body[cursor:])
    return "".join(pieces) + tail, stripped


# ---- precautions and hand actions the papers do not give --------------------
# A backup model fills gaps with plausible workshop routine: gloves, lock-out,
# a hot-work permit, "touch the bearing housing". None of it carries a number,
# so guard_answer lets it through. Three tests against the passages the model was
# given:
#   _ROUTINE  general precautions. Not in the passages -> the sentence goes.
#   _HAND     physical actions. Not in the passages -> the sentence stays, marked:
#             it may be the paper's step in other words, and a procedure with a
#             silently missing step is worse than one with a marked step.
#   _support  the share of a sentence's words that occur in the passages. On ten
#             safety questions (2026-12-31) sentences taken from the papers had
#             0.8 or more and invented ones 0.6 or less. Below MIN_SUPPORT a
#             sentence is marked; a precaution goes only below DROP_SUPPORT, so
#             that the paper's own warning in other words is not lost.
MIN_SUPPORT = 0.6
DROP_SUPPORT = 0.5
ACTION_MARK = "[not worded like this in the paper: check the page before doing it]"
NO_CAUTION = "The paper gives no separate caution. Follow your depot's safety rules."

# (what the answer says, what a passage must contain to support it)
_ROUTINE = [(re.compile(a, re.I), re.compile(b or a, re.I)) for a, b in (
    (r"\bppe\b|protective (?:equipment|gear|clothing)|personal protective|safety gear", None),
    (r"\bglov(?:e|es|ed)\b", None),
    (r"goggles|safety glasses|eye[- ]?(?:gear|protection|wear)|face shield", None),
    (r"\bhelmets?\b|hard hats?|safety shoes|safety boots", None),
    (r"\bharness(?:es)?\b|fall protection", r"safety (?:harness|belt)|full[- ]body harness|fall protection"),
    (r"lock[- ]?out|tag[- ]?out|\bloto\b", r"lock[- ]?out|tag[- ]?out|\bloto\b|padlock|lockable"),
    (r"hot[- ]work permit|permit[- ]to[- ]work|work permit", r"permit"),
    (r"fire[- ]?extinguishers?", None),
)]
_HAND = [re.compile(p, re.I) for p in (
    r"\btouch(?:ing)?\b", r"\bhammer(?:ing)?\b", r"\bpry(?:ing)?\b", r"\bshak(?:e|ing)\b",
    r"\bwedges?\b|\bchock(?:s|ing)?\b", r"\bjack(?:s|ing)?\s+up\b|\bjacking\b", r"\bbleed(?:ing)?\b",
    r"\bcut(?:ting)?\b", r"\bweld(?:ing)?\b", r"\bgrind(?:ing)?\b", r"\bclimb(?:ing)?\b",
    r"\bbypass(?:ing)?\b", r"\bshort(?:ing)?[- ]circuit(?:ing)?\b", r"\bjumper(?:ing)?\s+(?:wire|across)\b",
    r"\b(?:anti-?|counter-?)?clockwise\b", r"\buntil it clicks?\b|\bclicks? into\b",
    r"rescue loco(?:motive)?",
)]
_BULLET = re.compile(r"^\s*(?:[-*\u2022]|\d+[.)])\s+")
_BARE = re.compile(r"[\s*_\-\u2022\d.):|]*")
_NEGATED = re.compile(r"\b(?:do(?:es)? not|not given|no mention|never)\b", re.I)
# sentences about the papers themselves, which no paper contains
_ABOUT = re.compile(r"\b(?:papers?|context|documents?|supervisor|not (?:fully )?covered|not included|gives? no)\b", re.I)
_COMMON = set("""this that with from then than when where which while your must have been will into onto each every
also only other such these those there their they them what does done make made take taken should would could before
after during between until under over more most very both same next step steps note action direct answer following
follow ensure using used based above below without within""".split())
_SAFETY_HEAD = re.compile(r"(\*\*\s*safety caution\s*:?\s*\*\*\s*:?)(.*)\Z", re.I | re.S)


def _words(text):
    """The words that carry meaning, cut to five letters so that tightened = tighten."""
    return [w[:5] for w in re.findall(r"[a-z]{4,}", text.lower()) if w not in _COMMON]


def _support(sentence, known):
    """Share of the sentence's words found in the passages; None when too short to judge."""
    w = _words(sentence)
    return sum(x in known for x in w) / len(w) if len(w) >= 4 else None


def guard_actions(answer, context):
    """Drop general precautions, and mark hand actions, that no passage contains.

    Returns (answer, found) like the other guards. Works on sentences inside a
    line, so a step keeps its other sentences; tables are only marked."""
    if not answer or not context:
        return answer, []
    split = _REF_SPLIT.search(answer)
    body_end = split.start() if split else len(answer)
    body, tail = answer[:body_end], answer[body_end:]
    ctx = context.replace("\u2011", "-")
    known = set(_words(ctx))
    whole = _support(body, known)
    english = whole is not None and whole >= 0.5     # Hinglish shares few words with the papers
    found, lines, safety = [], [], False
    for line in body.split("\n"):
        if re.match(r"\s*(?:#+\s*)?\*\*", line) and not _BULLET.match(line):
            safety = bool(re.match(r"\W*safety", line, re.I))
        kept, table = [], line.lstrip().startswith("|")
        for sent in ([line] if table else re.split(r"(?<=[.!?;])\s+(?=[A-Z*])", line)):
            plain = sent.replace("\u2011", "-")
            routine = [a for a, b in _ROUTINE if a.search(plain) and not b.search(ctx)]
            # "The papers do not mention gloves" is an honest sentence, not an invention
            if routine and not table and not _NEGATED.search(plain):
                found.append(("precaution", _BULLET.sub("", sent).strip()))
                continue
            hand = [p for p in _HAND if p.search(plain) and not p.search(ctx)]
            sup = _support(plain, known) if english and not _ABOUT.search(plain) \
                and not re.search(r":\W*$", plain) else None
            weak = sup is not None and sup < MIN_SUPPORT
            if weak and safety and not table and sup < DROP_SUPPORT:
                found.append(("precaution", _BULLET.sub("", sent).strip()))
                continue
            if weak or (hand and not _NEGATED.search(plain)):
                found.append(("action", hand[0].search(plain).group(0) if hand else _BULLET.sub("", sent).strip()))
                sent = (sent.rstrip() + " " + ACTION_MARK) if not table else \
                    re.sub(r"\s*\|\s*$", " " + ACTION_MARK + " |", sent)
            kept.append(sent)
        text = " ".join(kept)
        # a list item left with only its number or a heading goes with its sentence
        if kept != [line] and _BARE.fullmatch(text) and line.strip():
            continue
        lines.append(text)
    if not found:
        return answer, []
    body = "\n".join(lines)
    m = _SAFETY_HEAD.search(body)
    if m and _BARE.fullmatch(m.group(2)):
        body = body[:m.end(1)] + "\n" + NO_CAUTION + "\n\n"
    return body + tail, found


# ---- work on the roof or on high voltage -----------------------------------
# Rule 10 asks the model to say that the isolation before such work is not in the
# passages; the backup model left it out on "How do I earth the OHE side" and said
# the earthing switch "isolates the OHE side". The app says it itself.
HV_NOTE = ("**This answer does not replace the power block.** Before any work on the roof or on high-voltage parts, "
           "the OHE power block, isolation and earthing must be in place. Get them confirmed by your supervisor first.")
_HV = re.compile(r"\bohe\b|\broof\b|\bvcb\b|pantograph|transformer|earthing switch|high[- ]voltage|\b25\s?kv\b|catenary"
                 r"|surge arrest|line (?:and )?traction converter", re.I)
_WORK = re.compile(r"\b(?:work|earth|go|going|climb|repair|replace|remove|fit|clean|open|inspect|examine|check|attend|touch"
                   r"|isolate|change|drain|fill|tighten|disconnect|connect|damaged|broken|entangled|how (?:do|to)|procedure|kaise)", re.I)


def hv_note(question, answer):
    """The answer with HV_NOTE under its safety heading, for work on the roof or high voltage."""
    if not answer or HV_NOTE in answer or not (_HV.search(question) and _WORK.search(question)):
        return answer
    m = re.search(r"\*\*\s*safety caution\s*:?\s*\*\*\s*:?", answer, re.I)
    if m:
        return answer[:m.end()].rstrip() + "\n" + HV_NOTE + "\n\n" + answer[m.end():].lstrip()
    ref = _REF_SPLIT.search(answer)
    at = ref.start() if ref else len(answer)
    return answer[:at].rstrip() + "\n\n**Safety Caution:**\n" + HV_NOTE + "\n\n" + answer[at:].lstrip()

