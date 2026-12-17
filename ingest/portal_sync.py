"""
portal_sync.py — inventory the WR Vande Bharat Portal (Railnet) against what the
KB already holds, and stage the new PDFs for scaffold_registry.py.

    python ingest/portal_sync.py              # fetch, hash, classify, write manifest
    python ingest/portal_sync.py --place      # also copy `new` rows into Documents/

The portal files every upload under a random hex name and cross-lists the same
letter under several sections, so neither its filenames nor its row count say
what is new. Identity is decided by content instead:
  * sha256 against every PDF under Documents/  -> `held`
  * sha256 against an earlier portal row         -> `duplicate`
  * page-1 word overlap with a registered PDF   -> `near:<doc_id>` (a re-scan of
    a letter we hold; a human decides)
Two portal rows with different titles but one hash is a mislinked upload, and is
reported rather than ingested twice.

Downloads are cached under Documents/_portal_cache/ (gitignored with the rest of
Documents/), so a re-run only fetches what changed. EXCLUDE records the rows
left out by decision, with the reason, so the manifest explains every row.
"""
import argparse
import hashlib
import html
import json
import os
import re
import shutil
import sys
import urllib.request

import fitz

from doc_registry import REGISTRY, DOCUMENTS_ROOT

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

PORTAL = "http://10.3.19.43/webpage/mechanical/vande_bharat/"
CACHE = os.path.join(DOCUMENTS_ROOT, "_portal_cache")
PLACE_DIR = os.path.join("Vande Bharat", "Portal")
MANIFEST = os.path.join(os.path.dirname(__file__), "portal_manifest.json")
NEAR_DUP = 0.6          # page-1 word Jaccard at which a "new" file is probably a re-scan

# Portal file -> reason it stays out (user decision 2026-11-19: maintenance
# content + specifications; admin and contract correspondence excluded).
EXCLUDE = {
    "6a0c0875ad271.pdf": "contract (RC/CAMC) correspondence",
    "6a05971e5d3e1.pdf": "admin: command and control centre setup",
    "6a0584b9cf385.pdf": "admin: STR uploaded on RDSO website for comments",
    "6a05847329a56.pdf": "admin: letters uploaded on RDSO Railnet portal",
    "6a05966b71687.pdf": "admin: index of important letters",
    "6a059637e746e.pdf": "Make-in-India negative list (excluded 2026-08-10)",
    "6a06ad282072f.pdf": "depot infrastructure report, no maintenance content",
    "6a05761560e48.pdf": "admin: WR SS-1 workshop planning (due dates)",
    "6a05766cd3430.pdf": "admin: WR SS-1 workshop planning (assistance from ICF)",
    "6a0575c43fa06.pdf": "admin: WR SS-1 workshop planning (OEM coordination)",
    "6a0574fd20ec0.pdf": "admin: WR SS-1 workshop planning",
    "6a0573f775d32.pdf": "admin: WR SS-1 workshop planning",
    "6a059604543f9.pdf": "admin: depot allocation for new rakes",
    "6a05969dd1b11.pdf": "admin: return of withdrawn trolleys to ICF",
    "6a0e99a39661c.pdf": "contained: enclosed verbatim as pp.6-11 of RDSO TS/BD 05.07.2024",
    "6a0587d6c6118.pdf": "contained: WR forwarding note for RDSO MC/TS/BD 11.01.2024 (held)",
}

# Portal file -> what it actually contains, where that is not what its row says.
# Found by hash: both rows serve the same bytes, and page 1 names the VBE RSC.
MISLINKED = {
    "6a06a957c0c81.pdf": "row says Amrit Bharat RSC (Aug 2024); file is the VBE RSC (Oct 2023)",
}

_SECTION_RE = re.compile(r'(?s)<section id="([^"]+)">(.*?)</section>')
_ROW_RE = re.compile(r"(?s)<tr>(.*?)</tr>")
_CELL_RE = re.compile(r"(?s)<td[^>]*>(.*?)</td>")
_HREF_RE = re.compile(r"""href=['"](uploads_[^'"]+\.pdf)['"]""")


def _text(cell):
    return html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", cell))).strip()


def portal_rows():
    """One dict per table row that links a PDF, in portal order."""
    with urllib.request.urlopen(PORTAL + "index.php", timeout=60) as r:
        page = r.read().decode("utf-8", errors="replace")
    rows = []
    for section, body in _SECTION_RE.findall(page):
        for row in _ROW_RE.findall(body):
            href = _HREF_RE.search(row)
            cells = [_text(c) for c in _CELL_RE.findall(row)]
            if not href or len(cells) < 6:
                continue
            rows.append({
                "section": section, "date": cells[1], "issuer": cells[2],
                "type": cells[3], "title": cells[4], "letter_no": cells[5],
                "url": PORTAL + href.group(1),
            })
    return rows


def _sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def fetch(url):
    """Cached download; returns the local path."""
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, url.rsplit("/", 1)[1])
    if not os.path.exists(path):
        tmp = path + ".part"
        with urllib.request.urlopen(url, timeout=300) as r, open(tmp, "wb") as f:
            shutil.copyfileobj(r, f)
        os.replace(tmp, path)
    return path


def _words(path):
    """(page-1 word set, page count) — a re-scan keeps the page count, while a
    sibling manual of the same series shares only the cover boilerplate."""
    try:
        with fitz.open(path) as doc:
            t = doc[0].get_text() if len(doc) else ""
            n = len(doc)
    except Exception:
        return set(), 0
    return set(re.findall(r"[a-z]{3,}", t.lower())), n


def held_index():
    """sha256 -> relative path for every PDF already under Documents/, and
    page-1 words + page counts for the registered ones (near-duplicate check)."""
    by_hash, words = {}, {}
    registered = {os.path.normpath(e["path"]): e["doc_id"] for e in REGISTRY}
    skip = {os.path.normpath(CACHE), os.path.normpath(os.path.join(DOCUMENTS_ROOT, PLACE_DIR))}
    for root, dirs, files in os.walk(DOCUMENTS_ROOT):
        # our own staging areas: a placed file stays `new` until it is ingested
        dirs[:] = [d for d in dirs if os.path.normpath(os.path.join(root, d)) not in skip]
        for fn in files:
            if not fn.lower().endswith(".pdf"):
                continue
            full = os.path.join(root, fn)
            rel = os.path.normpath(os.path.relpath(full, DOCUMENTS_ROOT))
            by_hash.setdefault(_sha256(full), rel)
            if rel in registered:
                words[registered[rel]] = _words(full)
    return by_hash, words


def _nearest(probe, words):
    (w, n), best, best_id = probe, 0.0, None
    if n > 20:              # the check is for re-scanned letters; a manual's cover
        return best, best_id    # shares its series boilerplate with every sibling
    for doc_id, (other, m) in words.items():
        if w and other and abs(n - m) <= max(1, m // 10):
            j = len(w & other) / len(w | other)
            if j > best:
                best, best_id = j, doc_id
    return best, best_id


def place_name(row):
    d, m, y = (row["date"].split(".") + ["", "", ""])[:3]
    slug = re.sub(r"[^A-Za-z0-9]+", "_", row["title"]).strip("_")[:70].rstrip("_")
    return f"{y}-{m}-{d}_{slug}.pdf"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--place", action="store_true",
                    help=f"copy `new` rows into Documents/{PLACE_DIR}/<section>/")
    args = ap.parse_args()

    rows = portal_rows()
    print(f"{len(rows)} PDF rows on the portal; downloading to {CACHE}")
    held, words = held_index()
    first_by_hash = {}
    for i, row in enumerate(rows, 1):
        path = fetch(row["url"])
        row["size_kb"] = os.path.getsize(path) // 1024
        row["sha256"] = h = _sha256(path)
        name = row["url"].rsplit("/", 1)[1]
        if name in MISLINKED:
            print(f"{i:3d} MISLINKED: {MISLINKED[name]}")
            row["status"] = "mislinked: " + MISLINKED[name]
            continue                             # not the first of its hash
        if h in held:
            row["status"], row["held_as"] = "held", held[h]
        elif h in first_by_hash:
            first = first_by_hash[h]
            row["status"], row["duplicate_of"] = "duplicate", first["url"]
            if _norm(first["title"]) != _norm(row["title"]):
                row["title_differs"] = True      # usually rewording; MISLINKED if not
        elif name in EXCLUDE:
            row["status"] = "excluded: " + EXCLUDE[name]
        else:
            probe = _words(path)
            row["pages"] = probe[1]
            j, doc_id = _nearest(probe, words)
            row["status"] = f"near:{doc_id}" if j >= NEAR_DUP else "new"
            row["page1_overlap"] = round(j, 2)
        first_by_hash.setdefault(h, row)
        print(f"{i:3d} {row['status'][:28]:28s} {row['section']:14s} {row['date']}  {row['title'][:70]}")

    for row in rows:
        if row["status"] != "new":
            continue
        rel = os.path.join(PLACE_DIR, row["section"], place_name(row))
        dst = os.path.join(DOCUMENTS_ROOT, rel)
        if args.place and not os.path.exists(dst):
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copyfile(fetch(row["url"]), dst)
        if os.path.exists(dst):
            row["placed_as"] = rel

    with open(MANIFEST, "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False, indent=1)
    tally = {}
    for row in rows:
        k = row["status"].split(":")[0]
        tally[k] = tally.get(k, 0) + 1
    print("summary:", tally, "| same bytes, different title:",
          sum(1 for r in rows if r.get("title_differs")))
    print("manifest:", MANIFEST)


def _norm(title):
    return re.sub(r"[^a-z0-9]", "", title.lower())


if __name__ == "__main__":
    main()
