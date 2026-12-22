"""
check_screen_text.py — a second, independent read of the DDU help-screen text in ingest/ddu_screen_text.json.

Each page's picture is cut from the SMI PDF (as crop_ddu_screens.py does), read by Gemini, and compared
word by word with the transcription. Every transcribed word must be read the same, in the same order;
the OCR may read more (the status bar, a half-scrolled line), which is only listed. Needs the PDF
(Documents/ is not in git) and GEMINI_API_KEY:
    python ingest/check_screen_text.py --env C:/dev/chatbot/.env [--page 13 ...]
Exit 1 on any disagreement.
"""
import argparse
import base64
import difflib
import io
import json
import os
import sys
import time

import fitz
import requests
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_troubleshoot as T  # noqa: E402
import doc_registry  # noqa: E402

TEXT = os.path.join(T.C.ROOT, "ingest", "ddu_screen_text.json")
MODEL = os.environ.get("GEMINI_OCR_MODEL", "gemini-3.1-flash-lite")
PROMPT = ("Transcribe all the text on this train driver-display screen exactly as shown, line by line: keep its "
          "spelling, capitals and punctuation, and do not correct anything. For rows of asterisks write only the "
          "words inside them. Include the button labels. No commentary.")


def load_env(path):
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def screen_png(doc, p):
    page = doc[p - 1]
    rects = [r for img in page.get_images(full=True) for r in page.get_image_rects(img[0])]
    r = max(rects, key=lambda x: x.width * x.height)
    im = Image.open(io.BytesIO(page.get_pixmap(clip=r, dpi=200).tobytes("png")))
    if r.width < r.height:   # the SMI prints the screen reading upwards
        im = im.rotate(-90, expand=True)
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()


def ocr(png, key):
    body = {"contents": [{"parts": [{"text": PROMPT},
                                    {"inline_data": {"mime_type": "image/png", "data": base64.b64encode(png).decode()}}]}],
            "generationConfig": {"temperature": 0, "thinkingConfig": {"thinkingBudget": 0}}}
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent"
    for wait in (0, 10, 30):
        time.sleep(wait)
        r = requests.post(url, params={"key": key}, json=body, timeout=120)
        if r.status_code == 200:
            return "".join(p.get("text", "") for p in r.json()["candidates"][0]["content"]["parts"])
    raise SystemExit(f"Gemini: HTTP {r.status_code}")


def compare(mine, theirs):
    """(transcribed words the OCR reads otherwise or not at all, words only the OCR reads)."""
    a, b = T.words(mine), T.words(theirs)
    bad, extra = [], []
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        if op in ("replace", "delete"):
            bad.append(f"{' '.join(a[max(0, i1 - 3):i1])} [{' '.join(a[i1:i2])} -> {' '.join(b[j1:j2]) or '(none)'}]")
        elif op == "insert":
            extra.append(" ".join(b[j1:j2]))
    return bad, extra


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--env", required=True)
    ap.add_argument("--page", type=int, action="append")
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    load_env(a.env)
    key = os.environ["GEMINI_API_KEY"]
    pages = T.C.load(TEXT)["pages"]
    smi = T.C.load(T.MAP)["enroute"]["doc"]
    entry = next(d for d in doc_registry.REGISTRY if d["doc_id"] == smi)
    failed = 0
    with fitz.open(os.path.join(doc_registry.DOCUMENTS_ROOT, entry["path"])) as d:
        for p, lines in pages.items():
            if a.page and int(p) not in a.page:
                continue
            read = ocr(screen_png(d, int(p)), key)
            bad, extra = compare(" ".join(lines), read)
            failed += bool(bad)
            print(f"p{p}: {'DISAGREES' if bad else 'agrees'} ({len(T.words(' '.join(lines)))} words)")
            for b in bad:
                print(f"   differs: {b}")
            if extra:
                print(f"   OCR only: {' | '.join(extra)}")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
