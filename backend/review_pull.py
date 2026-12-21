"""
review_pull.py — fetch the site review's answers and photos/videos, to apply them to the data.

    python backend/review_pull.py --env C:/dev/chatbot/.env --out <folder>

Writes <folder>/answers.json and <folder>/<item with : as _>/<file> for each photo or video. Reads D1 and
the private bucket with the same credentials as the API (from the .env file named, never printed).
Applying an answer is a code change (the part's place in the 3D model or the scene), checked against the
wide shot; once applied, the item drops out of /review by itself.
"""
import argparse
import json
import os
import sys


def load_env(path):
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--env", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    load_env(a.env)
    import requests
    import review   # imports case_store, which reads the environment
    answers = {r["item"]: {**r, "answer": json.loads(r["answer"])} for r in review._db("SELECT * FROM review")}
    media = review._db("SELECT * FROM review_media ORDER BY item, added_at")
    os.makedirs(a.out, exist_ok=True)
    for m in media:
        d = os.path.join(a.out, m["item"].replace(":", "_"))
        os.makedirs(d, exist_ok=True)
        r = requests.get(review.media_url(m["item"], m["name"]), timeout=120)
        r.raise_for_status()
        with open(os.path.join(d, m["name"]), "wb") as f:
            f.write(r.content)
        answers.setdefault(m["item"], {"item": m["item"], "answer": None}).setdefault("files", []).append(m["name"])
    with open(os.path.join(a.out, "answers.json"), "w", encoding="utf-8") as f:
        json.dump(answers, f, ensure_ascii=False, indent=1)
    print(f"{len(answers)} items, {len(media)} files -> {a.out}")


if __name__ == "__main__":
    main()
