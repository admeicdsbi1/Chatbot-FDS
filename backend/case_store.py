"""
case_store.py — Nidaan case versions in Cloudflare D1, media in a private R2 bucket.

Cases (table in nidaan_schema.sql) go through D1's HTTP query API; media go to the
private bucket by presigned URL, so the browser never sees a bucket credential and
no public URL exists. Media keys are "<case_id>/v<version>/<file>", so a new
version never overwrites an older one's files.

Env (all set on Render; unset => the case store is unavailable):
  CF_ACCOUNT_ID, D1_DATABASE_ID, CF_API_TOKEN   D1 (token needs D1 Edit only)
  S3_ENDPOINT, S3_REGION                        the account's R2 S3 endpoint
  NIDAAN_S3_ACCESS_KEY_ID, NIDAAN_S3_SECRET_ACCESS_KEY
                                                an R2 key scoped to the Nidaan bucket only
                                                (S3_ACCESS_KEY_ID is ingest's key for the
                                                public library bucket, deliberately separate)
  NIDAAN_BUCKET                                 default "nidaan-cases"

SigV4 presigning is written out here rather than taken from boto3, which would
cost tens of MB of Render's 512 MB for two URL shapes.
"""
import hashlib
import hmac
import json
import os
import time
from datetime import datetime, timezone
from urllib.parse import quote, urlsplit

import requests

CF_ACCOUNT_ID = os.environ.get("CF_ACCOUNT_ID", "")
D1_DATABASE_ID = os.environ.get("D1_DATABASE_ID", "")
CF_API_TOKEN = os.environ.get("CF_API_TOKEN", "")
S3_ENDPOINT = os.environ.get("S3_ENDPOINT", "").rstrip("/")
S3_ACCESS_KEY_ID = os.environ.get("NIDAAN_S3_ACCESS_KEY_ID", "")
S3_SECRET_ACCESS_KEY = os.environ.get("NIDAAN_S3_SECRET_ACCESS_KEY", "")
S3_REGION = os.environ.get("S3_REGION", "auto")
NIDAAN_BUCKET = os.environ.get("NIDAAN_BUCKET", "nidaan-cases")

MEDIA_URL_SECONDS = 900       # a link works for at least this long after it is handed out
MEDIA_URL_STEP = 3600         # links are signed on the hour, so within it the same file keeps one URL and the browser its copy
PUBLISHED_SECONDS = 600       # how long the published cases are kept in memory (D1 takes 1-2 s to send them)
COLUMNS = "id, version, status, created_by, published_at, json"   # not `chunks`: the chat vectors are 6 times the size of the cases


# ---- D1 ----
def _query(sql, params=()):
    """Run one statement on D1; returns its rows as dicts."""
    r = requests.post(
        f"https://api.cloudflare.com/client/v4/accounts/{CF_ACCOUNT_ID}"
        f"/d1/database/{D1_DATABASE_ID}/query",
        headers={"Authorization": f"Bearer {CF_API_TOKEN}"},
        json={"sql": sql, "params": list(params)}, timeout=20)
    body = r.json()
    if not body.get("success"):
        raise RuntimeError(f"D1 query failed: {body.get('errors')}")
    return body["result"][0]["results"]


_published = {"rows": None, "at": 0.0, "changes": 0}   # published()'s last answer


def forget():
    """Drop the published cases kept in memory: a version was published, unpublished or deleted."""
    _published.update(rows=None, changes=_published["changes"] + 1)


def add_version(case, created_by):
    """Store `case` as a new draft version of its case_id; returns the version."""
    rows = _query(
        "INSERT INTO cases (id, version, json, created_by) "
        "SELECT ?1, COALESCE(MAX(version), 0) + 1, ?2, ?3 FROM cases WHERE id = ?1 "
        "RETURNING version",
        (case["case_id"], json.dumps(case, ensure_ascii=False), created_by))
    return rows[0]["version"]


def publish(case_id, version, chunks=None):
    """Mark one version published, with its chat passages (JSON) if given;
    returns False if no such version exists."""
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    rows = _query(
        "UPDATE cases SET status = 'published', published_at = ?3, chunks = ?4 "
        "WHERE id = ?1 AND version = ?2 RETURNING version",
        (case_id, version, now, chunks))
    forget()
    return bool(rows)


def unpublish(case_id, version):
    """Back to draft; returns False if no such version exists."""
    rows = _query(
        "UPDATE cases SET status = 'draft', published_at = NULL, chunks = NULL "
        "WHERE id = ?1 AND version = ?2 RETURNING version",
        (case_id, version))
    forget()
    return bool(rows)


def delete_draft(case_id, version):
    """Delete one draft version and its media for good. Returns the version's status as
    found: "draft" when it was deleted, "published" when it was left alone, None when
    absent. The media go first, so a failure leaves the draft listed to try again."""
    row = get(case_id, version)
    if not row:
        return None
    if row["status"] != "draft":
        return row["status"]
    for m in row["json"].get("media", []):
        delete_media(case_id, version, m["file"])
    _query("DELETE FROM cases WHERE id = ?1 AND version = ?2 AND status = 'draft'", (case_id, version))
    return "draft"


def list_versions():
    """Every stored version, without the case JSON (admin list)."""
    return _query("SELECT id, version, status, created_by, published_at FROM cases "
                  "ORDER BY id, version")


def get(case_id, version=None):
    """One version's row with its case parsed; the latest published one when
    `version` is None. None when absent."""
    if version is None:
        return next((r for r in published() if r["id"] == case_id), None)
    rows = _query(f"SELECT {COLUMNS} FROM cases WHERE id = ?1 AND version = ?2", (case_id, version))
    return {**rows[0], "json": json.loads(rows[0]["json"])} if rows else None


_LATEST = ("FROM cases c JOIN (SELECT id AS pid, MAX(version) AS v FROM cases "
           "WHERE status = 'published' GROUP BY id) p ON c.id = p.pid AND c.version = p.v")


def published():
    """The latest published version of every case, parsed. Kept in memory for PUBLISHED_SECONDS;
    callers share the rows and must not change them."""
    if _published["rows"] is not None and time.monotonic() - _published["at"] < PUBLISHED_SECONDS:
        return _published["rows"]
    changes = _published["changes"]
    rows = [{**r, "json": json.loads(r["json"])} for r in _query(f"SELECT {COLUMNS} {_LATEST} ORDER BY id")]
    if _published["changes"] == changes:   # nothing was published while D1 answered
        _published.update(rows=rows, at=time.monotonic())
    return rows


def chunks(case_id=None):
    """{case_id: chat passages (JSON text)} of the latest published versions, of one case or of all."""
    rows = _query(f"SELECT id, chunks {_LATEST} WHERE ?1 IS NULL OR id = ?1", (case_id,))
    return {r["id"]: r["chunks"] for r in rows if r["chunks"]}


# ---- R2 media ----
def _sign(key, msg):
    return hmac.new(key, msg.encode(), hashlib.sha256).digest()


def _presign(method, url, expires, now=None, extra=None):
    """AWS SigV4 query-string presign of `url` (only the host header signed), with any `extra` query parameters."""
    now = now or datetime.now(timezone.utc)
    amz_date, day = now.strftime("%Y%m%dT%H%M%SZ"), now.strftime("%Y%m%d")
    parts = urlsplit(url)
    scope = f"{day}/{S3_REGION}/s3/aws4_request"
    query = {
        "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
        "X-Amz-Credential": f"{S3_ACCESS_KEY_ID}/{scope}",
        "X-Amz-Date": amz_date,
        "X-Amz-Expires": str(expires),
        "X-Amz-SignedHeaders": "host",
        **(extra or {}),
    }
    qs = "&".join(f"{quote(k, safe='')}={quote(v, safe='')}" for k, v in sorted(query.items()))
    canonical = f"{method}\n{parts.path}\n{qs}\nhost:{parts.netloc}\n\nhost\nUNSIGNED-PAYLOAD"
    to_sign = ("AWS4-HMAC-SHA256\n" + amz_date + "\n" + scope + "\n"
               + hashlib.sha256(canonical.encode()).hexdigest())
    k = _sign(("AWS4" + S3_SECRET_ACCESS_KEY).encode(), day)
    for part in (S3_REGION, "s3", "aws4_request"):
        k = _sign(k, part)
    sig = hmac.new(k, to_sign.encode(), hashlib.sha256).hexdigest()
    return f"{parts.scheme}://{parts.netloc}{parts.path}?{qs}&X-Amz-Signature={sig}"


def _object_url(case_id, version, file):
    return f"{S3_ENDPOINT}/{NIDAAN_BUCKET}/" + quote(f"{case_id}/v{version}/{file}")


def put_media(case_id, version, file, data, content_type):
    url = _presign("PUT", _object_url(case_id, version, file), 300)
    r = requests.put(url, data=data, headers={"Content-Type": content_type}, timeout=60)
    r.raise_for_status()


def delete_media(case_id, version, file):
    """Remove one media file; one that is already gone is not an error."""
    r = requests.delete(_presign("DELETE", _object_url(case_id, version, file), 300), timeout=30)
    if r.status_code != 404:
        r.raise_for_status()


def view_url(url):
    """A short-lived link to read `url`, the same for the whole hour so that browsers can keep the file."""
    t = time.time()
    hour = datetime.fromtimestamp(t - t % MEDIA_URL_STEP, timezone.utc)
    return _presign("GET", url, MEDIA_URL_STEP + MEDIA_URL_SECONDS, now=hour,
                    extra={"response-cache-control": f"private, max-age={MEDIA_URL_STEP}"})


def media_url(case_id, version, file):
    """A short-lived link to one media file of one version."""
    return view_url(_object_url(case_id, version, file))
