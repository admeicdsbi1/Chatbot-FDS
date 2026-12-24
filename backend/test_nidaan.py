"""
Tests for the Nidaan API (nidaan.router).
Run:  python backend/test_nidaan.py    (no pytest, no network)

Only the router is mounted (not main.app, whose startup loads the KB). The case
store runs on in-memory SQLite as in test_case_store, and media uploads are
recorded instead of sent to R2.
"""
import copy
import io
import json
import sys
import time
import zipfile
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

from fastapi import FastAPI
from fastapi.testclient import TestClient

import case_index
import case_store
import nidaan
from test_case_store import SAMPLE, fresh_db

_fails = []


def check(name, cond, detail=None):
    print(("  ok  " if cond else " FAIL ") + name)
    if not cond:
        if detail is not None:
            print("       got:", detail)
        _fails.append(name)


nidaan.STAFF_PASSWORD, nidaan.ADMIN_PASSWORD, nidaan.SESSION_SECRET = "staff-pw", "admin-pw", "test-secret"
uploaded = []
case_store.put_media = lambda cid, v, f, data, ctype: uploaded.append((cid, v, f, len(data), ctype))
case_index.embed_case = lambda c: [{"section": s, "text": t, "v": [1.0, 0.0]} for s, t in case_index.render(c)]
app = FastAPI()
app.include_router(nidaan.router)
client = TestClient(app)


def token(password):
    return {"Authorization": "Bearer " + client.post("/api/auth/login", json={"password": password}).json()["token"]}


def upload(headers, name, data):
    return client.post("/api/admin/cases", headers=headers, files={"file": (name, data)})


def as_json(c):
    return json.dumps(c).encode()


def as_zip(c, extra=None, include_case=True):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        if include_case:
            z.writestr("bundle/case.json", json.dumps(c))
        for name, data in (extra or {}).items():
            z.writestr(name, data)
    return buf.getvalue()


def with_media(c):
    c = copy.deepcopy(c)
    c["media"] = [{"id": "M1", "type": "photo", "file": "box.jpg", "caption": "Axle box"}]
    c["steps"][1]["evidence"] = ["R1", "M1"]
    return c


def test_login():
    check("wrong password refused", client.post("/api/auth/login", json={"password": "x"}).status_code == 401)
    r = client.post("/api/auth/login", json={"password": "staff-pw"}).json()
    check("staff password gives a staff token", r["role"] == "staff" and r["token"].startswith("staff."))
    check("admin password gives an admin token",
          client.post("/api/auth/login", json={"password": "admin-pw"}).json()["role"] == "admin")
    role, exp, sig = r["token"].split(".")
    forged = {"Authorization": f"Bearer admin.{exp}.{sig}"}
    expired_exp = str(int(time.time()) - 1)
    expired = {"Authorization": f"Bearer staff.{expired_exp}.{nidaan._sign('staff.' + expired_exp)}"}
    fresh_db()
    check("no token -> 401", client.get("/api/cases").status_code == 401)
    check("forged role -> 401", client.get("/api/cases", headers=forged).status_code == 401)
    check("expired token -> 401", client.get("/api/cases", headers=expired).status_code == 401)
    check("staff cannot upload", upload(token("staff-pw"), "c.json", as_json(SAMPLE)).status_code == 403)


def test_upload_versions_and_publish():
    fresh_db()
    A, S = token("admin-pw"), token("staff-pw")
    r = upload(A, "case.json", as_json(SAMPLE))
    check("valid case.json stored as v1", r.status_code == 200 and r.json()["version"] == 1, r.text)
    check("re-upload is v2", upload(A, "case.json", as_json(SAMPLE)).json()["version"] == 2)
    check("staff see nothing until published", client.get("/api/cases", headers=S).json()["cases"] == [])
    cid = SAMPLE["case_id"]
    check("publish v1", client.post(f"/api/admin/cases/{cid}/1/publish", headers=A).status_code == 200)
    listed = client.get("/api/cases", headers=S).json()["cases"]
    check("staff list shows the published version", [c["version"] for c in listed] == [1], listed)
    one = client.get(f"/api/cases/{cid}", headers=S).json()
    check("case carries the library URL of each cited doc",
          one["docs"].get("VB_CTRB_Vibration_Temperature_Monitoring_2026", "").endswith(".pdf"), one["docs"])
    check("staff cannot open a specific version",
          client.get(f"/api/cases/{cid}?version=2", headers=S).status_code == 403)
    draft = client.get(f"/api/cases/{cid}?version=2", headers=A).json()
    check("admin previews the v2 draft", draft["status"] == "draft" and draft["version"] == 2)
    vs = client.get("/api/admin/cases", headers=A).json()["versions"]
    check("admin list has both versions", [(v["version"], v["status"]) for v in vs] == [(1, "published"), (2, "draft")])
    check("unknown case -> 404", client.get("/api/cases/VB-CASE-2099-999", headers=S).status_code == 404)
    check("publishing indexes v1 for the chatbot", case_index._cases[cid]["version"] == 1)
    client.post(f"/api/admin/cases/{cid}/2/publish", headers=A)
    check("a newer published version replaces it", case_index._cases[cid]["version"] == 2)
    check("unpublish v2", client.post(f"/api/admin/cases/{cid}/2/unpublish", headers=A).status_code == 200)
    check("the index falls back to v1", case_index._cases[cid]["version"] == 1)
    client.post(f"/api/admin/cases/{cid}/1/unpublish", headers=A)
    check("with nothing published the case leaves the index and the staff list",
          cid not in case_index._cases and client.get("/api/cases", headers=S).json()["cases"] == [])
    check("staff cannot unpublish", client.post(f"/api/admin/cases/{cid}/1/unpublish", headers=S).status_code == 403)


def test_upload_errors():
    fresh_db()
    A = token("admin-pw")
    bad = copy.deepcopy(SAMPLE)
    bad["incident"]["coach_position"] = "C3"
    r = upload(A, "case.json", as_json(bad))
    check("validation errors returned with their path",
          r.status_code == 422 and r.json()["errors"][0]["path"] == "$.incident.coach_position", r.text)
    r = upload(A, "case.json", b"{not json")
    check("broken JSON explained", r.status_code == 422 and "not valid JSON" in r.json()["errors"][0]["message"])
    r = upload(A, "bundle.zip", as_zip(SAMPLE, include_case=False))
    check("zip without case.json refused", r.status_code == 422 and "no case.json" in r.json()["errors"][0]["message"])
    r = upload(A, "case.json", as_json(with_media(SAMPLE)))
    check("case.json without its media: one message that asks for the zip",
          r.status_code == 422 and len(r.json()["errors"]) == 1 and ".zip" in r.json()["errors"][0]["message"], r.text)
    r = upload(A, "bundle.zip", as_zip(with_media(SAMPLE), {"other.jpg": b"x"}))
    check("a media file missing from the zip is refused at its path",
          r.status_code == 422 and r.json()["errors"][0]["path"] == "$.media[0].file", r.text)
    check("nothing was stored", client.get("/api/admin/cases", headers=A).json()["versions"] == [])


def test_zip_with_media():
    fresh_db()
    uploaded.clear()
    A = token("admin-pw")
    r = upload(A, "bundle.zip", as_zip(with_media(SAMPLE), {"bundle/box.jpg": b"\xff\xd8jpeg", "notes.txt": b"x"}))
    check("zip with case.json + media stored", r.status_code == 200, r.text)
    check("only the listed media file is sent, under its version",
          uploaded == [(SAMPLE["case_id"], 1, "box.jpg", 6, "image/jpeg")], uploaded)
    one = client.get(f"/api/cases/{SAMPLE['case_id']}?version=1", headers=A).json()
    check("case response links each media id", "/v1/box.jpg" in one["media"]["M1"], one["media"])


def test_delete_draft():
    fresh_db()
    A, S, cid = token("admin-pw"), token("staff-pw"), SAMPLE["case_id"]
    for _ in range(2):
        upload(A, "bundle.zip", as_zip(with_media(SAMPLE), {"box.jpg": b"x"}))
    client.post(f"/api/admin/cases/{cid}/2/publish", headers=A)
    gone, url = [], f"/api/admin/cases/{cid}"
    left = lambda: [v["version"] for v in client.get("/api/admin/cases", headers=A).json()["versions"]]

    check("staff cannot delete", client.delete(f"{url}/1", headers=S).status_code == 403)
    case_store.delete_media = lambda *a: gone.append(a)
    check("a published version is refused", client.delete(f"{url}/2", headers=A).status_code == 409)
    check("and keeps its row and media", left() == [1, 2] and gone == [], (left(), gone))

    def fail(*a):
        raise RuntimeError("storage down")
    case_store.delete_media = fail
    try:
        client.delete(f"{url}/1", headers=A)
    except RuntimeError:
        pass
    check("when the media cannot be removed the draft stays listed", left() == [1, 2], left())

    case_store.delete_media = lambda *a: gone.append(a)
    check("the draft is deleted", client.delete(f"{url}/1", headers=A).status_code == 200)
    check("with only its own media", left() == [2] and gone == [(cid, 1, "box.jpg")], (left(), gone))
    check("readers still get the published version", client.get(f"/api/cases/{cid}", headers=S).json()["version"] == 2)
    check("a missing version is 404", client.delete(f"{url}/1", headers=A).status_code == 404)


def test_unredacted_case_publishes():
    fresh_db()
    A = token("admin-pw")
    c = copy.deepcopy(SAMPLE)
    del c["provenance"]["redaction_done"]
    check("a case without a redaction flag is stored", upload(A, "case.json", as_json(c)).status_code == 200)
    r = client.post(f"/api/admin/cases/{c['case_id']}/1/publish", headers=A)
    check("and published", r.status_code == 200, r.text)


if __name__ == "__main__":
    for name, fn in sorted(globals().items()):
        if name.startswith("test_") and callable(fn):
            print(name)
            fn()
    print()
    if _fails:
        print(f"{len(_fails)} FAILED: {_fails}")
        raise SystemExit(1)
    print("all nidaan API tests passed")
