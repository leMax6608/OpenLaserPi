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


def test_batch_move_reserves_all_names_and_rechecks_before_writing(client):
    for folder in ["A", "B", "C"]:
        assert client.post("/api/folders", json={"name": folder}).is_success
    assets = [
        add(client, "Straße.nc", "A"),
        add(client, "strasse.nc", "B"),
        add(client, "strasse (2).nc", "B"),
        add(client, "fixed.nc", "C"),
    ]
    existing = add(client, "STRASSE.nc", "C")
    body = {
        "folder": "C",
        "items": [{key: row[key] for key in ("id", "name", "revision")} for row in assets],
    }
    path = "/api/files/move/"
    before = client.app.state.service.catalog_revision
    report = client.post(path + "check", json=body).json()
    assert [row["status"] for row in report] == ["collision", "collision", "ready", "unchanged"]
    assert [row["suggestion"] for row in report[:2]] == ["Straße (3).nc", "strasse (4).nc"]
    assert before == client.app.state.service.catalog_revision
    assert client.post(path + "apply", json=body).status_code == 409
    for item, row in zip(body["items"], report, strict=True):
        if row["suggestion"]:
            item["name"] = row["suggestion"]
    assert client.post(path + "check", json=body).json()[0]["status"] == "ready"
    conflict = add(client, "strasse (4).nc", "C")
    assert client.post(path + "apply", json=body).status_code == 409
    assert client.get("/api/files/" + assets[0]["id"]).json() == assets[0]
    assert client.delete("/api/files/" + conflict["id"]).is_success
    assert client.post(path + "apply", json=body).json() == {"moved": 3}
    assert client.get("/api/files/" + existing["id"]).json() == existing
    assert client.get("/api/files/" + assets[-1]["id"]).json() == assets[-1]
    for item in assets[:3]:
        moved = client.get("/api/files/" + item["id"]).json()
        assert moved["revision"] == 2 and moved["hash"] == item["hash"] and moved["folder"] == "C"
    assert client.post(path + "apply", json=body).status_code == 409


def test_batch_move_never_changes_file_types_or_stale_records(client):
    assert client.post("/api/folders", json={"name": "Target"}).is_success
    item = add(client, "Workshop.nc")
    selection = {"id": item["id"], "revision": 1, "name": item["name"]}
    token = client.post("/api/tokens", json={"name": "browse", "scope": "read"}).json()["token"]
    path = "/api/files/move/"
    for action in ["check", "apply"]:
        assert (
            client.post(
                path + action,
                json={"folder": "Target", "items": [selection]},
                headers={"authorization": "Bearer " + token},
            ).status_code
            == 403
        )
    for change, issue in [
        ({"name": "bad.svg"}, "name"),
        ({"name": "../foo.nc"}, "name"),
        ({"revision": 2}, "stale"),
        ({"id": "0" * 32}, "missing"),
    ]:
        body = {"folder": "Target", "items": [{**selection, **change}]}
        assert client.post(path + "check", json=body).json()[0]["status"] == issue
        assert client.post(path + "apply", json=body).status_code == 409
    for bad in [[], [selection] * 2, [selection] * 251]:
        assert (
            client.post(path + "apply", json={"folder": "Target", "items": bad}).status_code >= 400
        )
    assert client.get("/api/files/" + item["id"]).json() == item
