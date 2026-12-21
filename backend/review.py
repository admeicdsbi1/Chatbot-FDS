"""
review.py — the site review: where the uncertain parts really are, answered at the depot (admin only).

  GET    /api/review                          every answer, with short-lived links to its photos/videos
  PUT    /api/review/{item}                   {answer: {coaches, place, plate, note, correct}}
  POST   /api/review/{item}/media             multipart: file, kind (wide|close|video), id (client's)
  DELETE /api/review/{item}/media/{name}

The items themselves are not stored here: the frontend lists them from its data (lib/nidaan/review.ts:
every placement marked "nearest" or "not stated in the SMI", plus a few model positions drawn without a
drawing), so the list follows the data. An answered item whose placement has since been fixed drops out
of that list, and its answer stays here as the record.

Media go to the private Nidaan bucket under review/<item, : as />/ (no character to escape in a signed URL), through case_store's presigning; the phone
shrinks photos before sending, a video is taken as it comes within MAX_VIDEO.
"""
import json
import re
from datetime import datetime, timezone
from urllib.parse import quote

import requests
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, ConfigDict, Field

import case_store
from nidaan import admin

router = APIRouter()

ITEM = re.compile(r"^[a-z]+:[a-z0-9-]{1,80}(:[0-9]{1,3})?$")
CLIENT_ID = re.compile(r"^[A-Za-z0-9-]{8,64}$")
COACHES = {"DTC", "MC", "TC", "NDTC"}
MAX_PHOTO = 6 * 1024 * 1024      # a shrunk photo is ~0.3 MB; this allows an unshrunk one from an old phone
MAX_VIDEO = 40 * 1024 * 1024     # ~20 s at 720p; the bucket is a shared free 10 GB
TYPES = {
    "image/jpeg": "jpg", "image/webp": "webp", "image/png": "png",
    "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm",
}

SCHEMA = [
    "CREATE TABLE IF NOT EXISTS review (item TEXT PRIMARY KEY, answer TEXT NOT NULL, updated_at TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS review_media (item TEXT NOT NULL, name TEXT NOT NULL, "
    "kind TEXT NOT NULL CHECK (kind IN ('wide', 'close', 'video')), type TEXT NOT NULL, size INTEGER NOT NULL, "
    "added_at TEXT NOT NULL, PRIMARY KEY (item, name))",
]
_ready = False


def _db(sql, params=()):
    global _ready
    if not _ready:
        for s in SCHEMA:
            case_store._query(s)
        _ready = True
    return case_store._query(sql, params)


def _now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _item(item):
    if not ITEM.match(item):
        raise HTTPException(422, "Unknown item id")
    return item


def _url(item, name):
    return f"{case_store.S3_ENDPOINT}/{case_store.NIDAAN_BUCKET}/" + quote(f"review/{item.replace(':', '/')}/{name}")


def put_object(item, name, data, content_type):
    url = case_store._presign("PUT", _url(item, name), 300)
    requests.put(url, data=data, headers={"Content-Type": content_type}, timeout=120).raise_for_status()


def delete_object(item, name):
    requests.delete(case_store._presign("DELETE", _url(item, name), 300), timeout=30).raise_for_status()


def media_url(item, name):
    return case_store._presign("GET", _url(item, name), case_store.MEDIA_URL_SECONDS)


class Answer(BaseModel):
    model_config = ConfigDict(extra="forbid")
    coaches: list[str] = Field(default_factory=list, max_length=4)
    place: str = Field("", max_length=80)
    plate: str = Field("", max_length=300)
    note: str = Field("", max_length=3000)
    correct: bool | None = None      # the current guess is right (only asked where there is one)


class Put(BaseModel):
    answer: Answer


def _media(item=None):
    rows = _db("SELECT * FROM review_media" + (" WHERE item = ?1" if item else "") + " ORDER BY added_at, rowid",
               (item,) if item else ())
    out = {}
    for r in rows:
        out.setdefault(r["item"], []).append({**{k: r[k] for k in ("name", "kind", "type", "size", "added_at")},
                                              "url": media_url(r["item"], r["name"])})
    return out


@router.get("/api/review")
def answers(role: str = Depends(admin)):
    media = _media()
    rows = {r["item"]: r for r in _db("SELECT * FROM review")}
    return {"answers": {
        i: {"answer": json.loads(rows[i]["answer"]) if i in rows else None,
            "updated_at": rows[i]["updated_at"] if i in rows else None,
            "media": media.get(i, [])}
        for i in sorted(set(rows) | set(media))}}


@router.put("/api/review/{item}")
def save(item: str, req: Put, role: str = Depends(admin)):
    _item(item)
    bad = set(req.answer.coaches) - COACHES
    if bad:
        raise HTTPException(422, f"Unknown coach type {sorted(bad)}")
    now = _now()
    _db("INSERT INTO review (item, answer, updated_at) VALUES (?1, ?2, ?3) "
        "ON CONFLICT (item) DO UPDATE SET answer = excluded.answer, updated_at = excluded.updated_at",
        (item, json.dumps(req.answer.model_dump(), ensure_ascii=False), now))
    return {"item": item, "updated_at": now}


@router.post("/api/review/{item}/media")
async def add_media(item: str, file: UploadFile = File(...), kind: str = Form(...), id: str = Form(...),
                    role: str = Depends(admin)):
    _item(item)
    if kind not in ("wide", "close", "video"):
        raise HTTPException(422, "kind is wide, close or video")
    if not CLIENT_ID.match(id):
        raise HTTPException(422, "Bad upload id")
    ctype = (file.content_type or "").split(";")[0].strip().lower()
    if ctype not in TYPES or (kind == "video") != ctype.startswith("video/"):
        raise HTTPException(415, f"A {kind} cannot be {ctype or 'this type'}")
    limit = MAX_VIDEO if kind == "video" else MAX_PHOTO
    data = await file.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(413, f"Larger than {limit // (1024 * 1024)} MB" +
                            (": record a shorter clip, at 720p" if kind == "video" else ""))
    name = f"{kind}-{id}.{TYPES[ctype]}"
    if not _db("SELECT 1 FROM review_media WHERE item = ?1 AND name = ?2", (item, name)):   # a retry: already stored
        put_object(item, name, data, ctype)
        _db("INSERT OR IGNORE INTO review_media (item, name, kind, type, size, added_at) "
            "VALUES (?1, ?2, ?3, ?4, ?5, ?6)", (item, name, kind, ctype, len(data), _now()))
    return {"item": item, "media": _media(item).get(item, [])}


@router.delete("/api/review/{item}/media/{name}")
def remove_media(item: str, name: str, role: str = Depends(admin)):
    _item(item)
    if not _db("SELECT 1 FROM review_media WHERE item = ?1 AND name = ?2", (item, name)):
        raise HTTPException(404, "No such file")
    delete_object(item, name)
    _db("DELETE FROM review_media WHERE item = ?1 AND name = ?2", (item, name))
    return {"item": item, "media": _media(item).get(item, [])}
