"""Storage boundaries for large inputs, interrupted uploads and immutable history."""

import asyncio
import io
import json
import secrets
import sqlite3
import threading
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from openlaserpi.authentication.service import Auth, Login
from openlaserpi.core import MIGRATIONS, Config, Problem, digest
from openlaserpi.database.store import Store
from openlaserpi.jobs.library import Library
from openlaserpi.main import create_app

SAMPLE = b"G90G21G01F300X1\nM5"


def test_existing_history_migration_preserves_bytes_and_counts_size_once(tmp_path):
    payload = json.dumps({"size": len(SAMPLE), "source": {"project": "Archived", "tags": ["test"]}})
    db = sqlite3.connect(tmp_path / "state.sqlite")
    for f in sorted(MIGRATIONS.glob("*.sql"))[:3]:
        db.executescript(f.read_text())
    db.execute("PRAGMA user_version=3")
    for key in ["one", "two"]:
        db.execute(
            """INSERT INTO jobs(id,name,file_id,hash,instructions,profile,metadata,state,created,owner)
            VALUES(?, 'example','f',?,?,'{}',?,'completed',7,'test')""",
            (key, digest(SAMPLE), digest(SAMPLE), payload),
        )
    db.commit()
    db.close()
    store = Store(tmp_path)
    try:
        assert store.get("PRAGMA user_version")["user_version"] >= 4
        assert (
            store.get(
                "SELECT count(*) n FROM jobs WHERE size=? AND metadata=? AND state='completed'",
                len(SAMPLE),
                payload,
            )["n"]
            == 2
        )
        assert Library(store, Config(tmp_path, tmp_path)).usage() == len(SAMPLE)
    finally:
        store.close()


@pytest.mark.parametrize(
    "bad,code",
    [
        (b"G90\n" + b"x" * 4097, "limit"),
        (b"; G21 G90 G1 X2\n( G1 X2 )\n", "syntax"),
        (b"G90 G21 G0 X4\n; \xff", "syntax"),
        (b"G21G90\nG01F30X2\n\x7f", "syntax"),
    ],
)
def test_bad_streams_discard_temp(client, tmp_path, bad, code):
    response = client.post("/api/files", files={"file": ("a.nc", bad)})
    assert response.json()["code"] == code
    assert not list((tmp_path / "blobs").iterdir())


def test_large_staged_upload_and_verified_preview(client, tmp_path, monkeypatch):
    data = (b";" + b" " * 3000 + b"\n") * 500 + SAMPLE
    req = client.post("/api/files", files={"file": ("compact.nc", data)})
    assert req.is_success and req.json()["hash"] == digest(data)
    url = "/api/files/" + req.json()["id"]

    def full_read(*args):
        raise AssertionError("Unexpected full read")

    monkeypatch.setattr(client.app.state.service.library, "read", full_read)
    assert client.get(url + "/download").content == data
    assert client.get(url + "/preview").json()["total"] == 2
    assert client.get(url + "/thumbnail").headers["content-type"] == "image/png"
    (tmp_path / "blobs" / digest(data)).write_bytes(b"changed")
    for resource in ("download", "preview", "thumbnail"):
        assert client.get(url + "/" + resource).json()["code"] == "integrity"


def test_concurrent_quota_check_and_deduplication(tmp_path, setup_data):
    cfg = Config(tmp_path, tmp_path, quota=len(SAMPLE))
    with TestClient(create_app(cfg), headers={"x-openlaserpi": "1"}) as c:
        assert c.post("/api/setup", json=setup_data).is_success

        def upload(data):
            return c.post("/api/files", files={"file": (digest(data) + ".nc", data)})

        with ThreadPoolExecutor(max_workers=2) as pool:
            result = list(pool.map(upload, [SAMPLE, SAMPLE.replace(b"X1", b"X2")]))
        assert sorted(r.status_code for r in result) == [200, 413]
        winner = next(r.json() for r in result if r.status_code == 200)
        blob = tmp_path / "blobs" / winner["hash"]
        assert c.post("/api/files", files={"file": ("again.gc", blob.read_bytes())}).is_success
        assert c.get("/api/files").json()["usage"] == len(SAMPLE)
        assert list((tmp_path / "blobs").iterdir()) == [blob]


@pytest.mark.parametrize("revoke", [True, False])
async def test_staged_upload_rechecks_owner_and_waits_for_cancellation(tmp_path, revoke):
    cfg = Config(tmp_path, tmp_path)
    store = Store(tmp_path)
    auth = Auth(store, cfg)
    login = Login(name="test", password=secrets.token_urlsafe(16))
    key = auth.add(login, await auth.hash_new(login), "operator", "en")
    who = auth.authenticate(auth.issue(key, "session", "", 60))
    library = Library(store, cfg)
    started = threading.Event()
    release = threading.Event()

    class Reader(io.BytesIO):
        def read(self, size=-1):
            assert 0 < size <= 65536
            started.set()
            assert release.wait(5)
            return super().read(size)

    task = asyncio.create_task(library.add("a.nc", "", Reader(SAMPLE), who))
    try:
        assert await asyncio.to_thread(started.wait, 2)
        if revoke:
            store.execute("DELETE FROM credentials")
            release.set()
            with pytest.raises(Problem, match="unauthorized"):
                await task
        else:
            task.cancel()
            await asyncio.sleep(0.01)
            assert not task.done()
            release.set()
            with pytest.raises(asyncio.CancelledError):
                await task
        assert not list(library.root.iterdir())
        assert not store.one("SELECT 1 FROM files")
    finally:
        release.set()
        await asyncio.gather(task, return_exceptions=True)
        store.close()


def test_interactive_upload_reopens_exact_content_and_keeps_distinct_edits(client):
    def upload(data, folder=""):
        r = client.post(
            "/api/files?collision=keep",
            files={"file": ("Laserfile.NC", data)},
            data={"folder": folder},
        )
        assert r.is_success, r.text
        return r.json()

    first = upload(SAMPLE)
    assert upload(SAMPLE) == first
    revised = SAMPLE.replace(b"X1", b"X2")
    second = upload(revised)
    assert second["id"] != first["id"]
    assert second["name"] == "Laserfile (2).NC"
    assert upload(revised) == second
    assert client.post("/api/files", files={"file": ("Laserfile.NC", revised)}).status_code == 409
    assert client.post(
        "/api/files?collision=replace", files={"file": ("Laserfile.NC", revised)}
    ).is_error
    assert client.post("/api/folders", json={"name": "Batch"}).is_success
    other = upload(revised, "Batch")
    assert other["name"] == "Laserfile.NC"
    assert other["id"] != second["id"]
    assert client.get("/api/files").json()["total"] == 3
    for item, body in [(first, SAMPLE), (second, revised), (other, revised)]:
        assert client.get("/api/files/" + item["id"] + "/download").content == body
        assert item["hash"] == digest(body) and item["revision"] == 1
    assert client.get("/api/jobs").json()["stats"]["queued"] == 0


@pytest.mark.parametrize("base", ["x" * 147, "ä" * 118, "木" * 79, "🔹" * 59])
def test_interactive_suffix_respects_byte_and_character_limits(client, base):
    for i in range(1, 12):
        data = SAMPLE.replace(b"X1", b"X" + str(i).encode())
        response = client.post("/api/files?collision=keep", files={"file": (base + ".nc", data)})
        assert response.is_success, response.text
        name = response.json()["name"]
        assert len(name) <= 150 and len(name.encode()) <= 240
        if i > 1:
            assert name.endswith(f" ({i}).nc")
            assert "\ufffd" not in name
    assert client.get("/api/files").json()["total"] == 11


def test_concurrent_interactive_collision_has_one_owner(client, tmp_path):
    def upload(data):
        return client.post("/api/files?collision=keep", files={"file": ("a.nc", data)})

    with ThreadPoolExecutor(max_workers=2) as pool:
        same = list(pool.map(upload, [SAMPLE, SAMPLE]))
        changed = list(pool.map(upload, [SAMPLE + b"\n; A", SAMPLE + b"\n; B"]))
    assert all(r.is_success for r in same + changed)
    assert same[0].json() == same[1].json()
    assert {r.json()["name"] for r in changed} == {"a (2).nc", "a (3).nc"}
    (tmp_path / "blobs" / digest(SAMPLE)).write_bytes(b"corrupt")
    assert upload(SAMPLE).json()["code"] == "integrity"
    assert not list((tmp_path / "blobs").glob(".incoming-*"))
    assert client.get("/api/files").json()["total"] == 3
