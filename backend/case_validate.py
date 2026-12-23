"""
case_validate.py — check a Nidaan case file before it is stored or published.

    errors = validate(case)   # [] when the case may be saved and published

Each error is {"path": "$.steps[2].evidence[0]", "message": "..."} in plain
language, for the admin upload page.

Two layers:
  1. data/case.schema.json (JSON Schema 2020-12, dates checked as dates).
  2. Cross-checks the schema cannot express, run only once the schema passes
     (they rely on the shapes it guarantees):
     - every steps[].evidence id is a references[].ref_id or a media[].id, and
       every actions ref_id is a references[].ref_id;
     - every part id (parts, view.focus_part, view.highlight) is in parts.json;
     - every non-null doc_id is in documents.json, and each cited page exists in
       it (within page_range for a chapter of a shared PDF);
     - every coach_position is on the rake of incident.formation (8, 16 or 20
       coaches) and matches its coach_type there; a Namo Bharat (NBRR) case
       has no formation to check against.

Cases are not redacted: they are for railway staff only and keep names, phone
numbers and photos as the source reports give them (decided 2026-12-23).
"""
import json
import os

from jsonschema import Draft202012Validator, FormatChecker

_DATA = os.path.join(os.path.dirname(__file__), "data")


def _load(name):
    with open(os.path.join(_DATA, name), encoding="utf-8") as f:
        return json.load(f)


_VALIDATOR = Draft202012Validator(_load("case.schema.json"), format_checker=FormatChecker())
PART_IDS = {p["part_id"] for p in _load("parts.json")}
DOCS = {d["doc_id"]: d for d in _load("documents.json")}

# C1..Cn of each incident.formation, as in the viewer's data2.js FORMATIONS: the ICF
# formation revised 12/2021 (layout drawings TS/DTC-9-0-001 ff.); the 20-car rake has
# one more NDTC-MC-TC-MC unit, the 8-car rake only the two end units (VB/SMI/E/02).
FORMATIONS = {
    "VB-8": ["DTC", "MC", "TC", "MC", "MC", "TC", "MC", "DTC"],
    "VB-16": ["DTC", "MC", "TC", "MC", "MC", "TC", "MC", "NDTC",
              "NDTC", "MC", "TC", "MC", "MC", "TC", "MC", "DTC"],
    "VB-20": ["DTC", "MC", "TC", "MC", "MC", "TC", "MC", "NDTC",
              "NDTC", "MC", "TC", "MC", "NDTC", "MC", "TC", "MC", "MC", "TC", "MC", "DTC"],
}

def coach_label(incident, position):
    """What is painted on the coach at a position: E1/E2 for the executive coaches, and C
    numbers that leave them out. As LABELS in frontend/lib/nidaan/rake.ts."""
    rake = FORMATIONS.get(incident.get("formation", "VB-16"))
    if rake is None:   # NBRR: as the case gives it
        return position
    n, executive = int(position[1:]), [3] if len(rake) == 8 else [8, 9]
    if n in executive:
        return f"E{executive.index(n) + 1}"
    return f"C{n - sum(e < n for e in executive)}"


# Patterns read as their example, not as a regex.
_PATTERN_HINT = {
    "^VB-CASE-[0-9]{4}-[0-9]{3}$": "a case id like VB-CASE-2026-001",
    "^C([1-9]|1[0-9]|20)$": "a coach position from C1 to C20",
    "^VB-[1-6]\\.[0-9]{1,2}$": "a part id like VB-5.8",
}
_TYPE_NAMES = {"string": "text", "number": "a number", "integer": "a whole number",
               "boolean": "true or false", "array": "a list", "object": "an object",
               "null": "null"}


def _plain(e):
    """A jsonschema error as one sentence a case author can act on."""
    v, x = e.validator, e.validator_value
    if v == "required":
        return e.message.replace(" is a required property", "") + " is missing"
    if v == "additionalProperties":
        extra = sorted(set(e.instance) - set(e.schema.get("properties", {})))
        return "unknown field " + ", ".join(repr(k) for k in extra) + " (not in the case schema)"
    if v == "enum":
        return f"{e.instance!r} is not allowed; use one of: " + ", ".join(map(str, x))
    if v == "const":
        return f"must be {x!r}"
    if v == "pattern":
        return f"{e.instance!r} should be {_PATTERN_HINT.get(x, 'in the form ' + x)}"
    if v == "type":
        types = x if isinstance(x, list) else [x]
        return "must be " + " or ".join(_TYPE_NAMES.get(t, t) for t in types)
    if v == "format":
        return f"{e.instance!r} is not a valid {x} (use YYYY-MM-DD)" if x == "date" else e.message
    if v == "maxLength":
        return f"is {len(e.instance)} characters; the limit is {x}"
    if v == "minItems":
        return f"needs at least {x} item(s), has {len(e.instance)}"
    if v == "maxItems":
        return f"allows at most {x} item(s), has {len(e.instance)}"
    if v in ("minimum", "maximum"):
        return f"{e.instance} is {'below the minimum' if v == 'minimum' else 'above the maximum'} {x}"
    return e.message


def _coach_mismatch(position, coach_type, formation):
    rake = FORMATIONS.get(formation)
    if rake is None:   # NBRR
        return None
    n = int(position[1:])
    if n > len(rake):
        return f"{position} is beyond the last coach of a {len(rake)}-coach rake ({formation})"
    if coach_type and rake[n - 1] != coach_type:
        return f"{position} is {rake[n - 1]} in the {formation} formation, not {coach_type}"
    return None


def validate(case):
    errors = [{"path": e.json_path, "message": _plain(e)}
              for e in sorted(_VALIDATOR.iter_errors(case), key=lambda e: list(e.path))]
    if errors:
        return errors

    def err(path, message):
        errors.append({"path": path, "message": message})

    ref_ids = {r["ref_id"] for r in case["references"]}
    evidence_ids = ref_ids | {m["id"] for m in case.get("media", [])}

    inc = case["incident"]
    formation = inc.get("formation", "VB-16")
    msg = _coach_mismatch(inc["coach_position"], inc["coach_type"], formation)
    if msg:
        err("$.incident.coach_position", msg)

    for i, p in enumerate(case["parts"]):
        if p["part_id"] not in PART_IDS:
            err(f"$.parts[{i}].part_id", f"{p['part_id']} is not in the viewer's parts list")
        at = p.get("location", {}).get("coach_position")
        msg = at and _coach_mismatch(at, None, formation)
        if msg:
            err(f"$.parts[{i}].location.coach_position", msg)

    for i, s in enumerate(case["steps"]):
        for j, ev in enumerate(s.get("evidence", [])):
            if ev not in evidence_ids:
                err(f"$.steps[{i}].evidence[{j}]",
                    f"{ev!r} is not a ref_id in references or an id in media")
        view = s["view"]
        if view.get("focus_part") and view["focus_part"] not in PART_IDS:
            err(f"$.steps[{i}].view.focus_part",
                f"{view['focus_part']} is not in the viewer's parts list")
        for k, h in enumerate(view.get("highlight", [])):
            if h["part_id"] not in PART_IDS:
                err(f"$.steps[{i}].view.highlight[{k}].part_id",
                    f"{h['part_id']} is not in the viewer's parts list")
        if view.get("coach_position"):
            msg = _coach_mismatch(view["coach_position"], view.get("coach_type"), formation)
            if msg:
                err(f"$.steps[{i}].view.coach_position", msg)

    for kind in ("immediate", "corrective", "preventive"):
        for i, a in enumerate(case["actions"][kind]):
            for j, rid in enumerate(a.get("ref_ids", [])):
                if rid not in ref_ids:
                    err(f"$.actions.{kind}[{i}].ref_ids[{j}]", f"{rid!r} is not a ref_id in references")

    for i, r in enumerate(case["references"]):
        if r.get("doc_id") is None:
            continue
        doc = DOCS.get(r["doc_id"])
        if doc is None:
            err(f"$.references[{i}].doc_id",
                f"{r['doc_id']!r} is not in the document library (use null if it is not added yet)")
            continue
        first, last = doc["page_range"] or (1, doc["page_count"])
        for j, page in enumerate(r.get("pages", [])):
            if not first <= page <= last:
                where = (f"pages {first}-{last} of the shared PDF" if doc["page_range"]
                         else f"{last} page(s)")
                err(f"$.references[{i}].pages[{j}]", f"page {page} is outside this document ({where})")
    return errors
