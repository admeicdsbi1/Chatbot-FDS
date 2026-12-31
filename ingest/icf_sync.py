"""
icf_sync.py — what is new on ICF's own Vande Bharat page (CAIs and SMIs, Railnet).

    python ingest/icf_sync.py             # read the page, download what is new, say what changed
    python ingest/icf_sync.py --notify    # the same, with a Windows notification when something is new
    python ingest/icf_sync.py --dry-run   # only say it: nothing downloaded or written
    pythonw ingest/icf_sync.py --notify --log <file>    # as the daily task "Nidaan ICF check" runs it

The page is on the railway's internal network, so this runs on a PC on Railnet; the servers of the
app cannot reach it. What the last run saw is kept in ingest/icf_portal.json (in git), one record a
row: its number and title as ICF typed them, the file and its sha256, when we first saw it, and
  status   held      the library has this very file (doc = its doc_id)
           other copy  the library has the same number as another file (doc); compare the two by eye
           new       not in the library
           no file   ICF put up the row without its PDF
           no link   ICF's link to the PDF does not work; it is tried again on every run
           same as   the same file as an earlier row of the page (of = that row's number)
  gone     the date we noticed that ICF had taken the row away
  skip     why it stays out of the app; written by hand, and kept from run to run

ICF types the numbers in several ways and has used one twice, so a row is known by its file (its name
ends in a random code), and by its number and title when it has none.

To add a CAI to the app: copy the PDF from Documents/_portal_cache/icf/ to Documents/Vande Bharat/,
register it (doc_registry.py), and write its entry in ingest/cai/ (build_cai.py says how). Then, in
this order: backend/generate_embeddings.py --seed-from-current, build_kb.py, generate_embeddings.py,
export_documents.py, build_part_refs.py, build_cards.py, build_cai.py. Upload the PDF (upload_pdfs.py)
before the deploy, or its links lead nowhere. The next run then finds it held.
"""
import argparse
import concurrent.futures
import datetime
import html
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request

BASE = "http://10.0.240.69/icf/vbportal/vbe/output/"
PAGE = BASE + "home.php"
STATE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "icf_portal.json")
FEWEST = 30          # the page had 62 rows on 2026-12-30; far fewer means it did not load properly


def text(cell):
    return html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", cell))).strip()


def rows_of(page):
    """The rows of ICF's table, in its order."""
    out = []
    for row in re.findall(r"(?is)<tr[^>]*>(.*?)</tr>", page):
        cells = [text(c) for c in re.findall(r"(?is)<td[^>]*>(.*?)</td>", row)]
        if len(cells) < 5:
            continue
        href = re.search(r"""(?i)href\s*=\s*(?:'([^']*)'|"([^"]*)")""", row)
        name = html.unescape((href.group(1) or href.group(2) or "") if href else "")
        # only a plain PDF of its own files/ folder: the name becomes a file on this PC
        ok = re.fullmatch(r"files/([^/\\:*?\"<>|]+\.pdf)", name, re.I)
        out.append({"dept": cells[1], "no": cells[2], "title": cells[3], "file": ok and ok.group(1)})
    return out


def number(s):
    """'CAI-B-2025-08 Dt;30.07.2025' -> 'B-2025/08'; 'VB/SMI/E/01 Dated …' -> 'SMI/E/01'; else None."""
    m = re.search(r"\b([AB])\s*[- ]\s*(20\d\d)\s*[-/ ]\s*(\d{1,2})\b", s)
    if m:
        return f"{m[1]}-{m[2]}/{int(m[3]):02d}"
    m = re.search(r"SMI/E/(\d+)", s)
    return f"SMI/E/{int(m[1]):02d}" if m else None


def key(r):
    return r["file"] or f"{r['no']}|{r['title']}"


def merge(old, rows, today):
    """(all records, those not seen before, those now gone), from the last run's records and today's rows."""
    seen = {key(r): r for r in old}
    now, new = [], []
    for r in rows:
        was = seen.get(key(r))
        if was is None:
            new.append(r)
        kept = {k: v for k, v in (was or {}).items() if k not in ("dept", "no", "title", "gone")}
        now.append({**r, "first_seen": today, **kept})
    here = {key(r) for r in rows}
    gone = [r for r in old if key(r) not in here]
    just = [r for r in gone if not r.get("gone")]
    return now + [{**r, "gone": r.get("gone") or today} for r in gone], new, just


def classify(rec, sha_to_doc, no_to_docs, seen):
    """Sets status and doc on a record. seen: sha256 -> number of the rows before it, filled here."""
    rec.pop("doc", None)
    rec.pop("of", None)
    same = no_to_docs.get(number(rec["no"]), [])
    first = seen.setdefault(rec["sha256"], rec["no"]) if rec.get("sha256") else rec["no"]
    if not rec["file"]:
        rec["status"] = "no file"
    elif not rec.get("sha256"):
        rec["status"] = "no link"
    elif first != rec["no"]:
        rec["status"], rec["of"] = "same as", first
    elif rec.get("sha256") in sha_to_doc:
        rec["status"], rec["doc"] = "held", sha_to_doc[rec["sha256"]]
    elif same:
        rec["status"], rec["doc"] = "other copy", same[0]
    else:
        rec["status"] = "new"


def library():
    """sha256 -> doc_id and number -> [doc_id] of the PDFs registered in the library."""
    import portal_sync as P
    from doc_registry import DOCUMENTS_ROOT, REGISTRY
    sha, no = {}, {}
    for e in REGISTRY:
        path = os.path.join(DOCUMENTS_ROOT, os.path.normpath(e["path"]))
        if os.path.exists(path):
            sha.setdefault(P._sha256(path), e["doc_id"])
        if e.get("cut_from_sha256"):       # we hold ICF's file split into parts
            sha.setdefault(e["cut_from_sha256"], e["doc_id"])
        n = number(e.get("letter_no") or "")
        if n:
            no.setdefault(n, []).append(e["doc_id"])
    return sha, no


def get(url, timeout=60):
    with urllib.request.urlopen(url, timeout=timeout) as r:
        return r.read()


def cache_dir():
    import portal_sync as P
    return os.path.join(P.CACHE, "icf")


def download(rec):
    """Fetches the PDF of a record unless we have it, and sets its sha256. Returns a problem or None."""
    import portal_sync as P
    path = os.path.join(cache_dir(), rec["file"])
    try:
        if not os.path.exists(path):
            data = get(BASE + "files/" + urllib.parse.quote(rec["file"]), 300)
            if not data.startswith(b"%PDF"):
                return f"{rec['file']}: not a PDF"
            with open(path + ".part", "wb") as f:
                f.write(data)
            os.replace(path + ".part", path)
        rec["sha256"] = P._sha256(path)
    except urllib.error.HTTPError as err:
        rec.pop("sha256", None)
        if err.code != 404:        # 404: ICF's own link is broken, which the status says
            return f"{rec['file']}: {err}"
    except OSError as err:
        return f"{rec['file']}: {err}"


def notify(title, body):
    """A Windows notification. The text goes in by the environment, never into the command."""
    script = (
        "$null=[Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime];"
        "$x=[Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent('ToastText02');"
        "$t=$x.GetElementsByTagName('text');"
        "$null=$t.Item(0).AppendChild($x.CreateTextNode($env:ICF_TITLE));"
        "$null=$t.Item(1).AppendChild($x.CreateTextNode($env:ICF_BODY));"
        "$id='{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe';"
        "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($id)"
        ".Show([Windows.UI.Notifications.ToastNotification]::new($x))")
    subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", script], check=False,
                   creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                   env={**os.environ, "ICF_TITLE": title, "ICF_BODY": body}, timeout=30)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--notify", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--log", help="add what is said to this file instead of the screen")
    args = ap.parse_args()
    if args.log:
        os.makedirs(os.path.dirname(os.path.abspath(args.log)), exist_ok=True)
        sys.stdout = sys.stderr = open(args.log, "a", encoding="utf-8", buffering=1)
        print(f"\n--- {datetime.datetime.now():%Y-%m-%d %H:%M}")
    today = datetime.date.today().isoformat()

    try:
        rows = rows_of(get(PAGE).decode("utf-8", errors="replace"))
    except OSError as err:
        sys.exit(f"ICF's page cannot be reached (is this PC on Railnet?): {err}")
    if len(rows) < FEWEST:
        if args.notify:
            notify("ICF Vande Bharat page: check failed", "The page looks different. Ask Claude to look at icf_sync.py")
        sys.exit(f"only {len(rows)} rows on ICF's page; its layout may have changed. Nothing written.")

    old = json.load(open(STATE, encoding="utf-8")) if os.path.exists(STATE) else []
    recs, new, gone = merge(old, rows, today)
    print(f"{today}: {len(rows)} rows on ICF's page, {len(new)} not seen before, {len(gone)} taken away")
    if args.dry_run:
        for r in new:
            print(f"  NEW   {r['no']}: {r['title']}")
        for r in gone:
            print(f"  GONE  {r['no']}: {r['title']}")
        return

    os.makedirs(cache_dir(), exist_ok=True)
    live = [r for r in recs if r["file"] and not r.get("gone")]
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        problems = [p for p in pool.map(download, live) if p]
    failed = {p.split(": ")[0] for p in problems}
    recs = [r for r in recs if r["file"] not in failed or key(r) in {key(o) for o in old}]  # new: tried again
    before = {key(r): r["status"] for r in old}
    (sha, no), seen = library(), {}
    for r in recs:
        if not r.get("gone"):
            classify(r, sha, no, seen)
    new += [r for r in recs if before.get(key(r)) in ("no file", "no link") and r["status"] == "new"]
    with open(STATE, "w", encoding="utf-8", newline="\n") as f:
        json.dump(recs, f, ensure_ascii=False, indent=1)
        f.write("\n")

    fresh = {key(r) for r in new}
    for r in recs:
        if key(r) in fresh or (r["status"] not in ("held", "same as") and not r.get("skip") and not r.get("gone")):
            print(f"  {'NEW ' if key(r) in fresh else 'open'}  [{r['status']}] {r['no']}: {r['title'][:90]}"
                  + (f"  ({r['doc']})" if r.get("doc") else ""))
    for r in gone:
        print(f"  GONE  {r['no']}: {r['title']}")
    for p in problems:
        print("  PROBLEM", p)
    if args.notify and (new or gone or problems):
        names = ", ".join(number(r["no"]) or r["no"][:30] for r in new[:4]) + (" …" if len(new) > 4 else "")
        notify(f"ICF Vande Bharat page: {len(new)} new",
               names or (f"{len(gone)} taken away" if gone else "A file could not be downloaded"))
    if problems:
        sys.exit(1)


if __name__ == "__main__":
    if sys.stdout:                      # there is none under pythonw
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    main()
