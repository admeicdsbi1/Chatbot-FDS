"""
Tests for the site review API (review.router).
Run:  python backend/test_review.py    (no pytest, no network)

D1 runs on in-memory SQLite (as in test_case_store); R2 puts and deletes are recorded, not sent.
"""
import sys
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

from fastapi import FastAPI
from fastapi.testclient import TestClient

import case_store
import nidaan
import review
from test_case_store import fresh_db

_fails = []


def check(name, cond, detail=None):
    print(("  ok  " if cond else " FAIL ") + name)
    if not cond:
        if detail is not None:
            print("       got:", detail)
        _fails.append(name)


nidaan.STAFF_PASSWORD, nidaan.ADMIN_PASSWORD, nidaan.SESSION_SECRET = "staff-pw", "admin-pw", "test-secret"
put, deleted = [], []
review.put_object = lambda item, name, data, ctype: put.append((item, name, len(data), ctype))
review.delete_object = lambda item, name: deleted.append((item, name))
case_store.S3_ENDPOINT, case_store.S3_ACCESS_KEY_ID, case_store.S3_SECRET_ACCESS_KEY = "https://r2.example", "k", "s"
app = FastAPI()
app.include_router(nidaan.router)
app.include_router(review.router)
client = TestClient(app)


def token(password):
    return {"Authorization": "Bearer " + client.post("/api/auth/login", json={"password": password}).json()["token"]}


ADMIN, STAFF = token("admin-pw"), token("staff-pw")
ITEM = "ddu:parking-brake-stuck:8"
ANSWER = {"coaches": ["DTC"], "place": "Cab: back wall panel", "plate": "PB ISOL SW", "note": "Behind the ALP seat.",
          "correct": None}


def media(item, kind, cid, data=b"x" * 1000, ctype="image/jpeg", headers=ADMIN):
    return client.post(f"/api/review/{item}/media", headers=headers,
                       files={"file": ("p", data, ctype)}, data={"kind": kind, "id": cid})


def test_only_the_admin_reads_or_writes():
    fresh_db()
    check("no login: 401", client.get("/api/review").status_code == 401)
    check("staff: 403", client.get("/api/review", headers=STAFF).status_code == 403)
    check("staff cannot answer", client.put(f"/api/review/{ITEM}", headers=STAFF, json={"answer": ANSWER}).status_code == 403)
    check("staff cannot upload", media(ITEM, "wide", "abcdefgh-1", headers=STAFF).status_code == 403)
    check("admin: 200 and nothing yet", client.get("/api/review", headers=ADMIN).json() == {"answers": {}})


def test_an_answer_is_saved_and_replaced():
    fresh_db()
    r = client.put(f"/api/review/{ITEM}", headers=ADMIN, json={"answer": ANSWER})
    check("saved", r.status_code == 200, r.text)
    got = client.get("/api/review", headers=ADMIN).json()["answers"][ITEM]
    check("read back as sent", got["answer"] == ANSWER and got["media"] == [], got)
    client.put(f"/api/review/{ITEM}", headers=ADMIN, json={"answer": {**ANSWER, "place": "Cab: driver desk"}})
    got = client.get("/api/review", headers=ADMIN).json()["answers"]
    check("a second save replaces the first", list(got) == [ITEM] and got[ITEM]["answer"]["place"] == "Cab: driver desk", got)


def test_answers_are_checked():
    fresh_db()
    bad = [
        ("an unknown coach type", "ts:pantograph-schunk", {**ANSWER, "coaches": ["EMU"]}),
        ("a field the form does not have", "ts:pantograph-schunk", {**ANSWER, "extra": 1}),
        ("an overlong place", "ts:pantograph-schunk", {**ANSWER, "place": "x" * 81}),
        ("an item id outside the pattern", "../../etc", ANSWER),
        ("an item id with capitals", "TS:Pantograph", ANSWER),
    ]
    for name, item, answer in bad:
        r = client.put(f"/api/review/{item}", headers=ADMIN, json={"answer": answer})
        check(f"refused: {name}", r.status_code in (404, 422), (r.status_code, r.text[:120]))
    check("nothing stored", client.get("/api/review", headers=ADMIN).json() == {"answers": {}})


def test_photos_and_videos_go_to_the_item_folder_once():
    fresh_db()
    put.clear()
    r = media(ITEM, "wide", "abcdefgh-1")
    check("photo stored", r.status_code == 200 and [m["name"] for m in r.json()["media"]] == ["wide-abcdefgh-1.jpg"], r.text)
    check("under review/<item>/ in R2", put == [(ITEM, "wide-abcdefgh-1.jpg", 1000, "image/jpeg")], put)
    r = media(ITEM, "wide", "abcdefgh-1")   # the phone retries after a dropped connection
    check("a retried upload is not stored twice", len(r.json()["media"]) == 1 and len(put) == 1, (r.json(), put))
    media(ITEM, "video", "abcdefgh-2", data=b"v" * 5000, ctype="video/mp4")
    got = client.get("/api/review", headers=ADMIN).json()["answers"][ITEM]
    check("media listed without an answer yet", got["answer"] is None and [m["kind"] for m in got["media"]] == ["wide", "video"], got)
    check("each with a signed, short-lived link", all("X-Amz-Signature=" in m["url"] for m in got["media"]))
    check("keyed review/ddu/parking-brake-stuck/8/<name>, nothing escaped",
          got["media"][0]["url"].startswith("https://r2.example/nidaan-cases/review/ddu/parking-brake-stuck/8/wide-abcdefgh-1.jpg?"), got["media"][0]["url"][:90])


def test_uploads_are_checked():
    fresh_db()
    put.clear()
    cases = [
        ("a video sent as a photo", media(ITEM, "wide", "abcdefgh-3", ctype="video/mp4"), 415),
        ("a photo sent as a video", media(ITEM, "video", "abcdefgh-4"), 415),
        ("a PDF", media(ITEM, "close", "abcdefgh-5", ctype="application/pdf"), 415),
        ("an unknown kind", media(ITEM, "selfie", "abcdefgh-6"), 422),
        ("a bad client id", media(ITEM, "wide", "../x"), 422),
        ("a photo over the limit", media(ITEM, "wide", "abcdefgh-7", data=b"x" * (review.MAX_PHOTO + 1)), 413),
        ("a video over the limit", media(ITEM, "video", "abcdefgh-8", data=b"x" * (review.MAX_VIDEO + 1), ctype="video/mp4"), 413),
    ]
    for name, r, code in cases:
        check(f"refused: {name} ({code})", r.status_code == code, (r.status_code, r.text[:120]))
    check("nothing reached R2", put == [], put)


def test_a_wrong_photo_can_be_removed():
    fresh_db()
    deleted.clear()
    media(ITEM, "close", "abcdefgh-9")
    r = client.delete(f"/api/review/{ITEM}/media/close-abcdefgh-9.jpg", headers=ADMIN)
    check("removed", r.status_code == 200 and r.json()["media"] == [], r.text)
    check("and deleted from R2", deleted == [(ITEM, "close-abcdefgh-9.jpg")], deleted)
    check("removing it again: 404", client.delete(f"/api/review/{ITEM}/media/close-abcdefgh-9.jpg", headers=ADMIN).status_code == 404)
    check("another item's file cannot be named", client.delete("/api/review/ts:x/media/close-abcdefgh-9.jpg", headers=ADMIN).status_code == 404)


def test_tables_are_created_on_first_use():
    import sqlite3
    db = sqlite3.connect(":memory:", check_same_thread=False)
    db.row_factory = sqlite3.Row

    def query(sql, params=()):
        rows = [dict(r) for r in db.execute(sql, tuple(params)).fetchall()]
        db.commit()
        return rows
    case_store._query = query   # an empty database, as D1 was before this module
    review._ready = False
    r = client.put(f"/api/review/{ITEM}", headers=ADMIN, json={"answer": ANSWER})
    check("first save on an empty database works", r.status_code == 200, r.text)


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            print(name)
            fn()
    print(f"\n{'FAILED: ' + ', '.join(_fails) if _fails else 'all passed'}")
    sys.exit(1 if _fails else 0)
