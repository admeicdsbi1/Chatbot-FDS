"""
build_cai.py — the data and pictures of the CAI explainer (/cai).

A Coach Alteration Instruction (CAI) is ICF's order to modify coaches already in service. Each one is
explained by hand in ingest/cai/<year>.json: what it asks for in one sentence, why, before and after,
the material, the steps and the final check, every line with its page of the CAI. This script checks
those files against the library, cuts their pictures out of the CAI's own PDF, and writes
frontend/data/cai.json and frontend/public/cai/*.webp.

To add a CAI: put its PDF in the library first (doc_registry.py, parse_pdf.py, build_kb.py), add an
entry to ingest/cai/<year>.json, and run

    python ingest/build_cai.py            # needs the PDFs in Documents/, and Pillow
    python ingest/build_cai.py --check    # only the checks; works without the PDFs

An entry:
  id, doc (doc_id in the library), no, date, cat ("A" at once, "B" when convenient, null: not ticked)
  area, title, crux (one sentence), why, before, after, coaches, applies, when
  view      {part, coach, cam, near?: the model has no part of its own for it, also?: other parts}
  material  [{t, q?: quantity, p}]    tools? [text]    safety? [{t, p}]
  steps     [{t, p, fig?: index in figs}]
  variants? [{t, how, p, fig?}]       the same repair for each kind of damage
  check?    [{t, p}] or [{t, k: "reading"}]
  notes?    [{k: "differs" (the CAI disagrees with itself or leaves a gap) | "reading" (ours), t, p}]
  drawings?, related? [id]
  figs      [{at: [page, x0, y0, x1, y1] in % of the page, rot?: degrees clockwise, cap}]
"""
import argparse
import datetime
import glob
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_cards as C  # noqa: E402
import build_troubleshoot as T  # noqa: E402

SRC = os.path.join(C.ROOT, "ingest", "cai")
OUT = os.path.join(C.ROOT, "frontend", "data", "cai.json")
PICS = os.path.join(C.ROOT, "frontend", "public", "cai")
AREAS = ["Air conditioning", "Cab and nose", "Doors", "Dust sealing", "Seats and interior", "Safety",
         "Water and toilets", "Pantry", "Brakes and air", "Underframe"]
NEEDED = ["id", "doc", "no", "date", "cat", "area", "title", "crux", "why", "before", "after", "coaches",
          "applies", "when", "view", "steps", "figs"]
OPTIONAL = ["material", "tools", "safety", "variants", "check", "notes", "drawings", "related"]
WIDE, TALL = 900, 760      # pictures are cut to fit this, in pixels


def entries(src=SRC):
    out = []
    for f in sorted(glob.glob(os.path.join(src, "*.json"))):
        out += C.load(f)
    return out


def pdf_path(doc_id):
    import doc_registry
    e = next((d for d in doc_registry.REGISTRY if d["doc_id"] == doc_id), None)
    return e and os.path.normpath(os.path.join(doc_registry.DOCUMENTS_ROOT, e["path"]))


def page_count(doc_id):
    """Pages of the PDF, or None when it is not on this machine (Documents/ is not in git)."""
    path = pdf_path(doc_id)
    if not path or not os.path.exists(path):
        return None
    import fitz
    with fitz.open(path) as d:
        return len(d)


def lines_of(e):
    """Every line of an entry that states something, as (where, line)."""
    for key in ("material", "safety", "steps", "variants", "check", "notes"):
        for n, x in enumerate(e.get(key, []), 1):
            yield f"{key} {n}", x


def check(items, docs, parts, pages=page_count):
    """What is wrong with the entries, as a list of sentences."""
    problems = []
    ids = [e.get("id") for e in items]
    fitted = {p["part_id"]: p["coach_types"] for p in parts}
    for e in items:
        def bad(what, e=e):
            problems.append(f"{e.get('id')}: {what}")
        missing = [k for k in NEEDED if k not in e or (e[k] in ("", [], None) and k not in ("figs", "cat"))]
        if missing:
            bad(f"missing {missing}")
            continue
        extra = [k for k in e if k not in NEEDED + OPTIONAL]
        if extra:
            bad(f"unknown fields {extra}")
        if ids.count(e["id"]) > 1:
            bad("id used twice")
        if e["doc"] not in docs:
            bad(f"{e['doc']} is not in the library")
        if e["cat"] not in ("A", "B", None):
            bad(f"category {e['cat']!r}")
        if e["area"] not in AREAS:
            bad(f"area {e['area']!r}")
        try:
            datetime.date.fromisoformat(e["date"])
        except ValueError:
            bad(f"date {e['date']!r}")
        listed = docs.get(e["doc"], {}).get("dt")
        if listed is not None and listed != e["date"]:
            bad(f"dated {e['date']}, but the library (doc_registry.py) says {listed!r}: read page 1 and correct the wrong one")
        v = e["view"]
        if set(e["coaches"]) - {"DTC", "MC", "TC", "NDTC"}:
            bad(f"coaches {e['coaches']}")
        if v["coach"] not in e["coaches"]:
            bad(f"shown on a {v['coach']}, which the CAI does not cover")
        if v["cam"] not in T.CAMERAS:
            bad(f"camera {v['cam']!r}")
        for p in [v["part"], *v.get("also", [])]:
            if v["coach"] not in fitted.get(p, []):
                bad(f"{p} is not a part of the {v['coach']}")
        for r in e.get("related", []):
            if r not in ids or r == e["id"]:
                bad(f"related {r!r}")
        last = pages(e["doc"]) or 999
        for where, x in lines_of(e):
            ours = where.startswith("check") and x.get("k") == "reading"
            if not x.get("t"):
                bad(f"{where}: no text")
            if not ours and x.get("p") not in range(1, last + 1):
                bad(f"{where}: page {x.get('p')!r} of {last}")
            if "fig" in x and x["fig"] not in range(len(e["figs"])):
                bad(f"{where}: figure {x['fig']!r}")
            if where.startswith("notes") and x.get("k") not in ("differs", "reading"):
                bad(f"{where}: kind {x.get('k')!r}")
        for n, f in enumerate(e["figs"]):
            p, x0, y0, x1, y1 = f["at"]
            if p not in range(1, last + 1) or not (0 <= x0 < x1 <= 100 and 0 <= y0 < y1 <= 100):
                bad(f"figure {n}: box {f['at']}")
            if f.get("rot", 0) not in (0, 90, -90, 180) or not f.get("cap"):
                bad(f"figure {n}: rotation or caption")
    return problems


def trimmed(img, pad=8):
    """The picture without the white around it (scanned paper is not pure white)."""
    from PIL import Image, ImageChops
    diff = ImageChops.difference(img, Image.new("RGB", img.size, (255, 255, 255))).convert("L")
    box = diff.point(lambda v: 255 if v > 60 else 0).getbbox()
    if not box:
        return img
    return img.crop((max(0, box[0] - pad), max(0, box[1] - pad), min(img.width, box[2] + pad), min(img.height, box[3] + pad)))


def cut(pdf, fig):
    """One picture of a CAI: the box of its page, upright, trimmed and scaled to fit WIDE x TALL."""
    import io
    import fitz
    from PIL import Image
    p, x0, y0, x1, y1 = fig["at"]
    page = pdf[p - 1]
    r = page.rect
    clip = fitz.Rect(r.x0 + r.width * x0 / 100, r.y0 + r.height * y0 / 100, r.x0 + r.width * x1 / 100, r.y0 + r.height * y1 / 100)
    z = 1800 / max(clip.width, clip.height)
    img = Image.open(io.BytesIO(page.get_pixmap(matrix=fitz.Matrix(z, z), clip=clip).tobytes("png"))).convert("RGB")
    if fig.get("rot"):
        img = img.rotate(-fig["rot"], expand=True)
    img = trimmed(img)
    img.thumbnail((WIDE, TALL), Image.LANCZOS)
    return img


def pictures(items, out=PICS):
    """Cuts every picture, writes it as <id>-<n>.webp and returns its size by name. Files of pictures
    that are no longer in an entry are taken away: the folder holds only what this script writes."""
    import fitz
    os.makedirs(out, exist_ok=True)
    sizes = {}
    for e in items:
        with fitz.open(pdf_path(e["doc"])) as pdf:
            for n, f in enumerate(e["figs"]):
                img = cut(pdf, f)
                name = f"{e['id']}-{n + 1}.webp"
                img.save(os.path.join(out, name), "WEBP", quality=72, method=6)
                sizes[name] = [img.width, img.height]
    for old in glob.glob(os.path.join(out, "*.webp")):
        if os.path.basename(old) not in sizes:
            os.remove(old)
    return sizes


def build(items, docs, parts, sizes, cards=()):
    """The page's data, newest CAI first."""
    names = {p["part_id"]: p["name"] for p in parts}
    out = []
    for e in sorted(items, key=lambda e: (e["date"], e["no"]), reverse=True):
        x = {k: v for k, v in e.items() if k != "figs"}
        x["view"] = {**e["view"], "name": names[e["view"]["part"]], "card": e["view"]["part"] in cards}
        x["figs"] = []
        for n, f in enumerate(e["figs"]):
            name = f"{e['id']}-{n + 1}.webp"
            x["figs"].append({"src": "/cai/" + name, "w": sizes[name][0], "h": sizes[name][1], "p": f["at"][0], "cap": f["cap"]})
        out.append(x)
    return {
        "about": "CAI explainer: written by hand from ICF's Coach Alteration Instructions (ingest/cai), "
                 "pictures cut from their PDFs; built by ingest/build_cai.py",
        "areas": [a for a in AREAS if any(e["area"] == a for e in items)],
        "docs": {e["doc"]: docs[e["doc"]] for e in items},
        "items": out,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="check the entries, write nothing")
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    items, parts = entries(), C.load(C.PARTS)
    docs = {d: C.doc_meta(cs[0]) for d, cs in C.live_docs(C.load(C.CHUNKS)).items()}
    problems = check(items, docs, parts)
    for d in sorted(d for d in docs if d.startswith("VB_CAI_") and d not in {e["doc"] for e in items}):
        problems.append(f"{d} is in the library but not explained")
    for p in problems:
        print("PROBLEM:", p)
    if problems:
        sys.exit(1)
    if a.check:
        print(f"{len(items)} CAIs, no problems")
        return
    lost = [e["doc"] for e in items if not os.path.exists(pdf_path(e["doc"]) or "")]
    if lost:
        sys.exit(f"The PDFs are needed to cut the pictures; not found: {lost}")
    sizes = pictures(items)
    res = build(items, docs, parts, sizes, C.load(C.OUT)["cards"])
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        json.dump(res, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    kb = sum(os.path.getsize(os.path.join(PICS, n)) for n in sizes) / 1024
    print(f"{len(items)} CAIs, {len(sizes)} pictures ({kb:.0f} KB), {os.path.getsize(OUT) / 1024:.0f} KB of data")


if __name__ == "__main__":
    main()
