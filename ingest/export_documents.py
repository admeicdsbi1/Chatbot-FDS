"""
export_documents.py — write backend/data/documents.json, the document registry
that Nidaan case studies cite by `doc_id`.

    python ingest/export_documents.py

doc_registry.REGISTRY stays the source of truth; this is a derived export. Each
row adds two things the registry does not hold:
  page_count   : pages in the PDF, read from the file (catalog.documents()'s
                 `pages` counts pages that produced chunks, not pages in the PDF)
  download_url : taken from the committed KB, i.e. the link the chatbot serves
A `page_range` row (one chapter of a shared PDF) cites absolute PDF pages, so a
case page is valid when it falls inside that range.

Exits non-zero and lists the rows when a doc_id is duplicated, a PDF is missing,
or a document has no URL in the KB.
"""
import json
import os
import sys
from collections import Counter

import fitz

from doc_registry import REGISTRY, full, pdf_path

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

DATA = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", "backend", "data"))
KB = os.path.join(DATA, "chunks_merged.jsonl")
OUT = os.path.join(DATA, "documents.json")


def main():
    urls = {}
    with open(KB, encoding="utf-8") as f:
        for line in f:
            c = json.loads(line)
            if c.get("download_url"):
                urls.setdefault(c["doc_id"], c["download_url"])

    dups = [i for i, n in Counter(e["doc_id"] for e in REGISTRY).items() if n > 1]
    missing_pdf, missing_url, rows = [], [], []
    for e in map(full, REGISTRY):
        path = pdf_path(e)
        if not os.path.exists(path):
            missing_pdf.append(e["doc_id"])
            continue
        with fitz.open(path) as pdf:
            page_count = pdf.page_count
        if e["doc_id"] not in urls:
            missing_url.append(e["doc_id"])
        rows.append({
            "doc_id": e["doc_id"],
            "title": e["title"],
            "doc_type": e["doc_type"],
            "letter_no": e["letter_no"],
            "issue_date": e["issue_date"],
            "revision": e["revision"],
            "source": e["source"],
            "coach_type": e["coach_type"],
            "subsystem": e["subsystem"],
            "oem": e.get("default_oem") or "",
            "status": e["status"],
            "page_count": page_count,
            "page_range": list(e["page_range"]) if e["page_range"] else None,
            "download_url": urls.get(e["doc_id"], ""),
        })

    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False, indent=1)
        f.write("\n")

    print(f"{len(rows)} documents -> {OUT}")
    print(f"  page_range rows: {sum(1 for r in rows if r['page_range'])}, "
          f"total pages: {sum(r['page_count'] for r in rows)}")
    for label, ids in (("duplicate doc_id", dups), ("missing PDF", missing_pdf),
                       ("no URL in KB", missing_url)):
        print(f"  {label}: {len(ids)}" + "".join(f"\n    - {i}" for i in ids))
    return 1 if (dups or missing_pdf or missing_url) else 0


if __name__ == "__main__":
    sys.exit(main())
