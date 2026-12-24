"""
nidaan.py — API for Nidaan, the case-study studio (included by main.py).

  POST /api/auth/login                     {password} -> {token, role}
  GET  /api/parts                          the viewer's part registry (public)
  GET  /api/cases                          staff: latest published version of every case
  GET  /api/cases/{id}?version=n           staff: a published case; admin: any version
  GET  /api/admin/cases                    admin: every stored version
  POST /api/admin/cases                    admin: upload case.json or a .zip of case.json + media
  POST /api/admin/cases/{id}/{v}/publish   admin (also indexes the case for the chatbot)
  POST /api/admin/cases/{id}/{v}/unpublish admin
  DELETE /api/admin/cases/{id}/{v}         admin: a draft and its media, for good

Login is two shared passwords (staff, admin), like Swatch Coach, with no
accounts and no auth service. The token is HMAC-signed "role.expiry", sent as a
Bearer header: the frontend (Vercel) and this API (Render) are different sites,
so a cookie would be third-party and blocked.

Env: NIDAAN_STAFF_PASSWORD, NIDAAN_ADMIN_PASSWORD, NIDAAN_SESSION_SECRET.
"""
import hashlib
import hmac
import io
import json
import mimetypes
import os
import time
import zipfile

from fastapi import APIRouter, Depends, File, Header, HTTPException, UploadFile
from fastapi.responses import JSONResponse
from pydantic import BaseModel

import case_index
import case_store
from case_validate import DOCS, validate

STAFF_PASSWORD = os.environ.get("NIDAAN_STAFF_PASSWORD", "")
ADMIN_PASSWORD = os.environ.get("NIDAAN_ADMIN_PASSWORD", "")
SESSION_SECRET = os.environ.get("NIDAAN_SESSION_SECRET", "")
SESSION_DAYS = 30
MAX_UPLOAD = 50 * 1024 * 1024        # the upload itself
MAX_UNZIPPED = 200 * 1024 * 1024     # what a zip may expand to

router = APIRouter()

with open(os.path.join(os.path.dirname(__file__), "data", "parts.json"), encoding="utf-8") as f:
    PARTS = json.load(f)


# ---- auth ----
def _sign(payload):
    return hmac.new(SESSION_SECRET.encode(), payload.encode(), hashlib.sha256).hexdigest()


def _role(authorization):
    """The role a Bearer token carries, or None when absent, expired or forged."""
    if not SESSION_SECRET or not authorization or not authorization.startswith("Bearer "):
        return None
    try:
        role, exp, sig = authorization[7:].split(".")
    except ValueError:
        return None
    if role not in ("staff", "admin") or not exp.isdigit() or int(exp) < time.time():
        return None
    return role if hmac.compare_digest(sig, _sign(f"{role}.{exp}")) else None


def staff(authorization: str | None = Header(None)):
    role = _role(authorization)
    if not role:
        raise HTTPException(401, "Please log in")
    return role


def admin(role: str = Depends(staff)):
    if role != "admin":
        raise HTTPException(403, "Admin login needed")
    return role


class Login(BaseModel):
    password: str


@router.post("/api/auth/login")
def login(req: Login):
    role = None
    for name, expected in (("admin", ADMIN_PASSWORD), ("staff", STAFF_PASSWORD)):
        if expected and SESSION_SECRET and hmac.compare_digest(req.password.encode(), expected.encode()):
            role = name
            break
    if not role:
        raise HTTPException(401, "Wrong password")
    exp = int(time.time()) + SESSION_DAYS * 86400
    return {"token": f"{role}.{exp}.{_sign(f'{role}.{exp}')}", "role": role, "expires": exp}


# ---- reading ----
@router.get("/api/parts")
def parts():
    return {"parts": PARTS}


@router.get("/api/cases")
def cases(role: str = Depends(staff)):
    return {"cases": [{"version": r["version"], "published_at": r["published_at"], "case": r["json"]}
                      for r in case_store.published()]}


@router.get("/api/cases/{case_id}")
def case(case_id: str, version: int | None = None, role: str = Depends(staff)):
    if version is not None and role != "admin":
        raise HTTPException(403, "Only an admin can open a specific version")
    row = case_store.get(case_id, version)
    if not row:
        raise HTTPException(404, "No such case")
    c = row["json"]
    return {
        "version": row["version"], "status": row["status"], "published_at": row["published_at"], "case": c,
        # short-lived links to this version's media, and the library PDF of every cited doc_id
        "media": {m["id"]: case_store.media_url(c["case_id"], row["version"], m["file"]) for m in c.get("media", [])},
        "docs": {r["doc_id"]: DOCS[r["doc_id"]]["download_url"] for r in c["references"] if r.get("doc_id") in DOCS},
    }


# ---- admin ----
@router.get("/api/admin/cases")
def versions(role: str = Depends(admin)):
    return {"versions": case_store.list_versions()}


def _read_upload(data, filename):
    """(case dict or None, {basename: ZipInfo} of the other files in a zip, errors)."""
    if not zipfile.is_zipfile(io.BytesIO(data)):
        try:
            return json.loads(data.decode("utf-8-sig")), {}, []
        except (UnicodeDecodeError, json.JSONDecodeError) as e:
            return None, {}, [{"path": "$", "message": f"{filename} is not valid JSON ({e})"}]
    z = zipfile.ZipFile(io.BytesIO(data))
    infos = [i for i in z.infolist() if not i.is_dir()]
    if sum(i.file_size for i in infos) > MAX_UNZIPPED:
        return None, {}, [{"path": "$", "message": "the zip expands to more than 200 MB"}]
    by_name = {os.path.basename(i.filename): i for i in infos}
    if "case.json" not in by_name:
        return None, {}, [{"path": "$", "message": "the zip has no case.json"}]
    try:
        c = json.loads(z.read(by_name["case.json"]).decode("utf-8-sig"))
    except (UnicodeDecodeError, json.JSONDecodeError) as e:
        return None, {}, [{"path": "$", "message": f"case.json is not valid JSON ({e})"}]
    return c, {n: i for n, i in by_name.items() if n != "case.json"}, []


@router.post("/api/admin/cases")
async def upload(file: UploadFile = File(...), role: str = Depends(admin)):
    data = await file.read()
    if len(data) > MAX_UPLOAD:
        return JSONResponse({"errors": [{"path": "$", "message": "the upload is larger than 50 MB"}]}, 413)
    c, files, errors = _read_upload(data, file.filename or "the file")
    if not errors:
        errors = validate(c)
    if not errors and not files and c.get("media"):   # case.json picked instead of the zip
        errors = [{"path": "case.json", "message": f"{c['case_id']} needs its {len(c['media'])} photos/PDFs too. "
                   f"Upload the whole .zip file (for example {c['case_id']}.zip), not case.json on its own"}]
    if not errors:
        for i, m in enumerate(c.get("media", [])):
            if m["file"] not in files:
                errors.append({"path": f"$.media[{i}].file",
                               "message": f"{m['file']!r} is not in the upload (zip it with case.json)"})
    if errors:
        return JSONResponse({"errors": errors}, 422)

    version = case_store.add_version(c, role)
    if files:
        z = zipfile.ZipFile(io.BytesIO(data))
        for m in c.get("media", []):
            info = files[m["file"]]
            case_store.put_media(c["case_id"], version, m["file"], z.read(info),
                                 mimetypes.guess_type(m["file"])[0] or "application/octet-stream")
    return {"case_id": c["case_id"], "version": version}


@router.post("/api/admin/cases/{case_id}/{version}/publish")
def publish(case_id: str, version: int, role: str = Depends(admin)):
    row = case_store.get(case_id, version)
    if not row:
        raise HTTPException(404, "No such version")
    errors = validate(row["json"])   # re-checked: parts/documents may have changed
    if errors:
        return JSONResponse({"errors": errors}, 422)
    try:   # the chat passages; a case the chatbot cannot search is not published
        passages = case_index.embed_case(row["json"])
    except Exception as e:
        return JSONResponse({"errors": [{"path": "$", "message":
            f"could not index the case for the chatbot ({e}); nothing was published, try again later"}]}, 503)
    case_store.publish(case_id, version, json.dumps(passages))
    case_index.refresh(case_id)
    return {"case_id": case_id, "version": version, "status": "published"}


@router.post("/api/admin/cases/{case_id}/{version}/unpublish")
def unpublish(case_id: str, version: int, role: str = Depends(admin)):
    if not case_store.unpublish(case_id, version):
        raise HTTPException(404, "No such version")
    case_index.refresh(case_id)   # falls back to an older published version, or drops the case
    return {"case_id": case_id, "version": version, "status": "draft"}


@router.delete("/api/admin/cases/{case_id}/{version}")
def delete(case_id: str, version: int, role: str = Depends(admin)):
    status = case_store.delete_draft(case_id, version)
    if status is None:
        raise HTTPException(404, "No such version")
    if status != "draft":
        raise HTTPException(409, "This version is published. Unpublish it first")
    return {"case_id": case_id, "version": version, "status": "deleted"}
