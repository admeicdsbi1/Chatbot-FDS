"""
Tests for the Nidaan case store (case_store).
Run:  python backend/test_case_store.py    (no pytest, no network)

D1 is SQLite, so the store's SQL runs here against an in-memory SQLite database
built from nidaan_schema.sql, by replacing case_store._query — the only function
that talks to D1. Presigning is checked against AWS's published SigV4 example.
"""
import copy
import json
import os
import sqlite3
import sys
from datetime import datetime, timezone
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

import case_store

_fails = []
HERE = os.path.dirname(__file__)


def check(name, cond, detail=None):
    print(("  ok  " if cond else " FAIL ") + name)
    if not cond:
        if detail is not None:
            print("       got:", detail)
        _fails.append(name)


def fresh_db():
    db = sqlite3.connect(":memory:", check_same_thread=False)   # API tests call it from worker threads
    db.row_factory = sqlite3.Row
    with open(os.path.join(HERE, "nidaan_schema.sql"), encoding="utf-8") as f:
        db.executescript(f.read())

    def query(sql, params=()):
        rows = [dict(r) for r in db.execute(sql, tuple(params)).fetchall()]
        db.commit()
        return rows
    case_store._query = query
    case_store.forget()


with open(os.path.join(HERE, "test_fixtures", "case_sample.json"), encoding="utf-8") as f:
    SAMPLE = json.load(f)


def test_reupload_adds_a_version():
    fresh_db()
    v1 = case_store.add_version(SAMPLE, "admin")
    edited = copy.deepcopy(SAMPLE)
    edited["title"] = "SAMPLE v2"
    v2 = case_store.add_version(edited, "admin")
    check("first upload is v1, re-upload is v2", (v1, v2) == (1, 2), (v1, v2))
    check("v1 is unchanged after the re-upload",
          case_store.get(SAMPLE["case_id"], 1)["json"]["title"] == SAMPLE["title"])
    check("both versions listed as drafts",
          [(r["version"], r["status"]) for r in case_store.list_versions()] == [(1, "draft"), (2, "draft")])
    other = copy.deepcopy(SAMPLE)
    other["case_id"] = "VB-CASE-2026-001"
    check("another case_id starts at v1", case_store.add_version(other, "admin") == 1)


def test_published_is_latest_published_version():
    fresh_db()
    cid = SAMPLE["case_id"]
    case_store.add_version(SAMPLE, "admin")
    case_store.add_version(SAMPLE, "admin")
    check("nothing published yet", case_store.get(cid) is None and case_store.published() == [])
    check("publish v1", case_store.publish(cid, 1))
    check("readers get v1 while v2 is a draft", case_store.get(cid)["version"] == 1)
    case_store.publish(cid, 2)
    row = case_store.get(cid)
    check("readers get v2 once it is published", row["version"] == 2 and row["published_at"], row)
    check("published() lists each case once", [r["version"] for r in case_store.published()] == [2])
    check("publishing a missing version reports False", case_store.publish(cid, 9) is False)


def test_published_is_kept_in_memory():
    fresh_db()
    cid = SAMPLE["case_id"]
    case_store.add_version(SAMPLE, "admin")
    case_store.publish(cid, 1, '["passages"]')
    asked, query = [], case_store._query
    case_store._query = lambda sql, params=(): asked.append(sql) or query(sql, params)
    case_store.published(), case_store.published(), case_store.get(cid)
    check("the list and a published case need one D1 read", len(asked) == 1, asked)
    check("which leaves the chat vectors behind", "chunks" not in case_store.published()[0])
    check("chunks() has them, for one case or all", case_store.chunks() == case_store.chunks(cid) == {cid: '["passages"]'}
          and case_store.chunks("VB-CASE-2099-001") == {})
    case_store.unpublish(cid, 1)
    check("unpublishing shows at once", case_store.published() == [] and case_store.get(cid) is None)
    case_store.publish(cid, 1)
    check("publishing shows at once", [r["id"] for r in case_store.published()] == [cid])
    case_store._published["at"] -= case_store.PUBLISHED_SECONDS + 1
    n = len(asked)
    case_store.published()
    check("and it is read again after a while", len(asked) == n + 1)

    def publish_meanwhile(sql, params=()):
        rows = query(sql, params)
        case_store.forget()
        return rows
    case_store.forget()
    case_store._query = publish_meanwhile
    case_store.published()
    check("an answer overtaken by a publish is not kept", case_store._published["rows"] is None)


def test_media_url_keeps_within_the_hour():
    real = case_store.time.time
    try:
        at = []
        for t in (7200, 7200 + 3599, 7200 + 3600):
            case_store.time.time = lambda: t
            at.append(case_store.media_url("VB-CASE-2026-001", 1, "a.jpg"))
    finally:
        case_store.time.time = real
    check("one URL through the hour, a new one after it", at[0] == at[1] != at[2], at)
    check("valid for 15 minutes past the hour", "X-Amz-Expires=4500" in at[0], at[0])


def test_presign_matches_aws_example():
    # docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html
    saved = (case_store.S3_ACCESS_KEY_ID, case_store.S3_SECRET_ACCESS_KEY, case_store.S3_REGION)
    case_store.S3_ACCESS_KEY_ID = "AKIAIOSFODNN7EXAMPLE"
    case_store.S3_SECRET_ACCESS_KEY = "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"
    case_store.S3_REGION = "us-east-1"
    url = case_store._presign("GET", "https://examplebucket.s3.amazonaws.com/test.txt", 86400,
                              now=datetime(2013, 5, 24, tzinfo=timezone.utc))
    case_store.S3_ACCESS_KEY_ID, case_store.S3_SECRET_ACCESS_KEY, case_store.S3_REGION = saved
    check("SigV4 signature matches AWS's worked example",
          url.endswith("X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404"), url)


def test_media_keys_are_per_version():
    a = case_store._object_url("VB-CASE-2026-001", 1, "thermal 1.jpg")
    b = case_store._object_url("VB-CASE-2026-001", 2, "thermal 1.jpg")
    check("same file name in two versions gets two keys",
          a != b and a.endswith("/VB-CASE-2026-001/v1/thermal%201.jpg"), (a, b))


if __name__ == "__main__":
    for name, fn in sorted(globals().items()):
        if name.startswith("test_") and callable(fn):
            print(name)
            fn()
    print()
    if _fails:
        print(f"{len(_fails)} FAILED: {_fails}")
        raise SystemExit(1)
    print("all case store tests passed")
