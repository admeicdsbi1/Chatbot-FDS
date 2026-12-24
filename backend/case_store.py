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

MEDIA_URL_SECONDS = 900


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
    return bool(rows)


def unpublish(case_id, version):
    """Back to draft; returns False if no such version exists."""
    rows = _query(
        "UPDATE cases SET status = 'draft', published_at = NULL, chunks = NULL "
        "WHERE id = ?1 AND version = ?2 RETURNING version",
        (case_id, version))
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
        rows = _query("SELECT * FROM cases WHERE id = ?1 AND status = 'published' "
                      "ORDER BY version DESC LIMIT 1", (case_id,))
    else:
        rows = _query("SELECT * FROM cases WHERE id = ?1 AND version = ?2", (case_id, version))
    if not rows:
        return None
    row = dict(rows[0])
    row["json"] = json.loads(row["json"])
    return row


def published():
    """The latest published version of every case, parsed."""
    rows = _query(
        "SELECT c.* FROM cases c JOIN (SELECT id, MAX(version) AS v FROM cases "
        "WHERE status = 'published' GROUP BY id) p ON c.id = p.id AND c.version = p.v "
        "ORDER BY c.id")
    return [{**r, "json": json.loads(r["json"])} for r in rows]


# ---- R2 media ----
def _sign(key, msg):
    return hmac.new(key, msg.encode(), hashlib.sha256).digest()


def _presign(method, url, expires, now=None):
    """AWS SigV4 query-string presign of `url` (only the host header signed)."""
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


def media_url(case_id, version, file):
    """A short-lived link to one media file of one version."""
    return _presign("GET", _object_url(case_id, version, file), MEDIA_URL_SECONDS)
