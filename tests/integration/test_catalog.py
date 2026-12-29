from concurrent.futures import ThreadPoolExecutor
from threading import Event

import pytest
from openlaserpi.api import jobs

BODY = b"G21 G90\nG0 X20 Y30\nM5"


def add(client, name, folder="", data=BODY):
    response = client.post("/api/files", files={"file": (name, data)}, data={"folder": folder})
    assert response.status_code == 200, response.text
    return response.json()


def test_search_accepts_equivalent_unicode_without_rewriting_original_name(client):
    original = add(client, "Anha\u0308nger.nc")
    found = client.get("/api/files", params={"search": "ANHÄNGER"}).json()
    assert [row["name"] for row in found["files"]] == [original["name"]]


def test_bounded_filters_casefold_literals_and_pagination(client):
    assert client.post("/api/folders", json={"name": "Test"}).is_success
    saved = [
        add(client, "Straße%_.nc"),
        add(client, "Straße__1.nc", "Test"),
        add(client, "Abc.gc", "Test", BODY + b"\n; Longer"),
    ]
    vector = add(client, "a.svg", data=b'<svg><path d="M1 1L2 2"/></svg>')

    def listing(**params):
        response = client.get("/api/files", params=params)
        assert response.is_success
        return response.json()

    assert listing(search="STRASSE")["total"] == 2
    assert listing(search="%_")["files"] == saved[:1]
    assert listing(folder="", kind="gcode")["files"] == saved[:1]
    assert listing(kind="design")["files"] == [vector]
    assert listing(folder="Test", sort="name")["files"] == saved[:0:-1]
    assert listing(kind="gcode", sort="size")["files"][0] == saved[2]
    first = listing(limit=2)
    last = listing(limit=2, offset=2)
    assert first["limit"] == 2 and last["offset"] == 2 and last["total"] == 4
    assert first["files"] + last["files"] == [vector, *reversed(saved)]
    assert not listing(offset=4)["files"]
    assert client.get("/api/files/" + saved[0]["id"]).json() == saved[0]
    assert client.get("/api/files/absent").status_code == 404
    assert client.post("/api/jobs", json={"file": saved[0]["id"]}).is_success
    assert listing(sort="used")["files"][0]["id"] == saved[0]["id"]


@pytest.mark.parametrize(
    "param",
    ["limit=201", "offset=-1", "offset=5001", "sort=random", "kind=other", "search=" + "x" * 151],
)
def test_bad_filter_rejected(client, param):
    assert client.get("/api/files?" + param).status_code == 422


def test_folder_transaction_revises_preflight_and_fails_stale_edits(client):
    for name in ("Testing", "Archive"):
        assert client.post("/api/folders", json={"name": name}).is_success
    item = add(client, "file.gc", "Testing")
    also = add(client, "other.gc", "Testing")
    route = "/api/files/" + item["id"]
    job = client.post("/api/jobs", json={"file": item["id"]}).json()
    proof = client.post("/api/jobs/" + job["id"] + "/preflight").json()
    report = client.get(route + "/preview").json()
    preview = {key: report[key] for key in ("epoch", "revision", "instance")}

    def move(to):
        return client.put("/api/folders", json={"name": to, "previous": "Testing"})

    assert move("Archive").status_code == 409
    assert move("../elsewhere").status_code == 400
    assert client.get(route).json()["folder"] == "Testing"
    assert move("New").json() == {"ok": True, "moved": 2}
    assert move("Another").status_code == 404
    assert client.get("/api/files").json()["folders"] == ["Archive", "New"]
    for row in (item, also):
        current = client.get("/api/files/" + row["id"]).json()
        assert current["folder"] == "New" and current["revision"] == row["revision"] + 1
        assert current["hash"] == row["hash"]
    assert (
        client.post(
            "/api/jobs/" + job["id"] + "/start",
            json={"approval": proof["approval"], "present": True},
        ).status_code
        == 409
    )
    assert (
        client.post("/api/jobs", json={"file": item["id"], "preview": preview}).status_code == 409
    )
    assert client.put(route, json={"revision": 1, "name": "old.gc"}).status_code == 409
    assert client.delete(route + "?revision=1").status_code == 409
    assert client.get(route + "/download").content == BODY
    assert client.delete(route + "?revision=2").is_success
    assert client.get("/api/jobs/" + job["id"] + "/download").content == BODY


def test_preview_does_not_survive_concurrent_motion(client, monkeypatch, observed):
    item = add(client, "test.gc")
    route = "/api/files/" + item["id"] + "/preview"
    previous = client.get(route).json()
    started = Event()
    release = Event()
    evaluate = jobs.evaluate

    def delayed(*args):
        started.set()
        assert release.wait(5)
        return evaluate(*args)

    monkeypatch.setattr(jobs, "evaluate", delayed)
    with ThreadPoolExecutor(max_workers=1) as pool:
        future = pool.submit(client.get, route)
        try:
            assert started.wait(5)
            assert client.post("/api/machine/control", json=observed(client, "origin")).is_success
        finally:
            release.set()
        assert future.result().json() == {"code": "expired"}

    def queue(report):
        stamp = {k: report[k] for k in ("instance", "epoch", "revision")}
        return client.post("/api/jobs", json={"file": item["id"], "preview": stamp})

    assert queue(previous).status_code == 409
    current = client.get(route).json()
    assert queue({**current, "instance": "prior"}).status_code == 409
    assert queue(current).is_success
