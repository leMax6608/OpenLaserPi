"""Ensure Studio previews remain tied to an exact design, program and machine pose."""

import json
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from openlaserpi.core import Config, digest
from openlaserpi.jobs.library import Library
from openlaserpi.main import create_app
from openlaserpi.projects.compiler import Compiler

PREVIEW = "/api/studio/preview"
SAVE = "/api/studio/generate"


@pytest.fixture
def project():
    return json.loads(
        (Path(__file__).parents[2] / "examples/compass.openlaserpi.json").read_bytes()
    )


def test_complete_review_matches_archives(client, project):
    review = client.post(PREVIEW, json=project).json()["review"]
    asset = client.post(SAVE, json={"project": project, "review": review}).json()
    assert asset["preview"]["review"] == review
    item = asset["file"]
    assert item["hash"] == review["program"]
    assert digest(client.get("/api/files/" + item["id"] + "/download").content) == review["program"]
    job = client.post(
        "/api/jobs",
        json={
            "file": item["id"],
            "preview": {
                "epoch": review["epoch"],
                "instance": review["instance"],
                "revision": item["revision"],
            },
        },
    ).json()
    assert job["state"] == "queued"
    assert digest(client.get("/api/jobs/" + job["id"] + "/design").content) == review["design"]
    assert (
        client.post(
            "/api/jobs/" + job["id"] + "/start",
            json={"present": True, "approval": review["program"]},
        ).status_code
        >= 400
    )


@pytest.mark.parametrize("change", ["notes", "power", "cutOrder", "program", "origin"])
def test_stale_review_cannot_write_program(client, project, observed, change):
    review = client.post(PREVIEW, json=project).json()["review"]
    if change == "notes":
        project["notes"] = "same drawing, different metadata"
    elif change == "cutOrder":
        project["layers"][0]["insideFirst"] = True
    elif change == "power":
        project["layers"][0]["engrave"]["power"] = 1
    elif change == "program":
        review["program"] = "0" * 64
    else:
        assert (
            client.post("/api/machine/control", json=observed(client, "origin")).status_code == 200
        )
    response = client.post(SAVE, json={"project": project, "review": review})
    assert response.status_code == 409, response.text
    assert response.json()["code"] == ("expired" if change == "origin" else "conflict")
    assert client.get("/api/files").json()["files"] == []


def test_new_service_rejects_review_with_same_machine_epoch(tmp_path, setup_data, project):
    cfg = Config(tmp_path, tmp_path / "web")
    headers = {"x-openlaserpi": "1"}
    with TestClient(create_app(cfg), headers=headers) as setup:
        assert setup.post("/api/setup", json=setup_data).status_code == 200
    credentials = {k: setup_data[k] for k in ("name", "password")}
    with TestClient(create_app(cfg), headers=headers) as a:
        assert a.post("/api/login", json=credentials).status_code == 200
        review = a.post(PREVIEW, json=project).json()["review"]
    with TestClient(create_app(cfg), headers=headers) as b:
        assert b.post("/api/login", json=credentials).status_code == 200
        next_review = b.post(PREVIEW, json=project).json()["review"]
        assert review["instance"] != next_review["instance"]
        assert review["epoch"] == next_review["epoch"]
        assert review["program"] == next_review["program"]
        response = b.post(SAVE, json={"project": project, "review": review})
        assert response.status_code == 409 and response.json()["code"] == "expired"


@pytest.mark.parametrize(
    "route,cls,operation",
    [(PREVIEW, Compiler, "generate"), (SAVE, Compiler, "generate"), (SAVE, Library, "stage")],
)
def test_pose_change_during_worker_discards_result(
    client, observed, monkeypatch, project, tmp_path, route, cls, operation
):
    review = client.post(PREVIEW, json=project).json()["review"]
    entered, leave = threading.Event(), threading.Event()
    real = getattr(cls, operation)

    def delayed(*args, **kwargs):
        result = real(*args, **kwargs)
        entered.set()
        assert leave.wait(timeout=10)
        return result

    monkeypatch.setattr(cls, operation, delayed)
    body = project if route == PREVIEW else {"project": project, "review": review}
    with ThreadPoolExecutor(1) as pool:
        future = pool.submit(client.post, route, json=body)
        try:
            assert entered.wait(timeout=10)
            assert (
                client.post("/api/machine/control", json=observed(client, "origin")).status_code
                == 200
            )
        finally:
            leave.set()
        response = future.result(timeout=10)
    assert response.status_code == 409 and response.json()["code"] == "expired"
    assert client.get("/api/files").json()["files"] == []
    assert list((tmp_path / "blobs").iterdir()) == []


def reviewed_program(client, project, material=""):
    preview = client.post(PREVIEW, json=project)
    assert preview.status_code == 200, preview.text
    review = preview.json()["review"]
    return dict(project=project, material=material, review=review, reuse=True)


def reviewed_queue(client, request):
    saved = client.post(SAVE, json=request)
    assert saved.status_code == 200, saved.text
    data = saved.json()
    review = data["preview"]["review"]
    file = data["file"]
    return dict(
        file=file["id"],
        reuse=True,
        preview=dict(epoch=review["epoch"], instance=review["instance"], revision=file["revision"]),
    )


def test_studio_prepare_rechecks_without_writing_a_duplicate_program(client, project, monkeypatch):
    make = reviewed_program(client, project)
    request = reviewed_queue(client, make)
    original = client.post("/api/jobs", json=request).json()
    with monkeypatch.context() as patch:
        patch.setattr(Library, "stage", lambda *a: pytest.fail("unnecessary file write"))
        again = reviewed_queue(client, make)
    assert again["file"] == request["file"]
    reused = client.post("/api/jobs", json=again).json()
    assert reused["id"] == original["id"] and reused["reused"]
    assert client.get("/api/jobs").json()["stats"]["queued"] == 1
    assert "approval" not in reused
    assert client.get("/api/status").json()["machine"]["job"] is None
    separate = client.post("/api/jobs", json={**request, "reuse": False}).json()
    assert separate["id"] != original["id"]
    assert client.get("/api/jobs").json()["stats"]["queued"] == 2
    assert client.post(SAVE, json={**make, "reuse": False}).json()["file"]["id"] != request["file"]


@pytest.mark.parametrize("change", ["notes", "material", "power", "name", "owner"])
def test_reuse_never_displaces_different_work(client, project, change, setup_data):
    before = reviewed_program(client, project)
    request = reviewed_queue(client, before)
    original = client.post("/api/jobs", json=request).json()
    if change == "notes":
        project["notes"] = "Prototype, keep the same path"
    elif change == "power":
        project["layers"][0]["engrave"]["power"] = 7
    elif change == "name":
        assert (
            client.put("/api/files/" + request["file"], json={"name": "Keep.gcode"}).status_code
            == 200
        )
    elif change == "owner":
        other = {"name": "Designer", "password": setup_data["password"]}
        assert client.post("/api/users", json={**other, "role": "operator"}).status_code == 200
        assert client.post("/api/login", json=other).status_code == 200
        assert client.post("/api/jobs", json=request).json()["id"] != original["id"]
    after = reviewed_program(client, project, "Birch" if change == "material" else "")
    if change == "notes":
        assert before["review"]["program"] == after["review"]["program"]
        assert before["review"]["design"] != after["review"]["design"]
    other_file = reviewed_queue(client, after)
    assert other_file["file"] != request["file"]
    other_job = client.post("/api/jobs", json=other_file).json()
    assert other_job["id"] != original["id"]
    assert client.get("/api/jobs/" + original["id"]).json()["state"] == "queued"


def test_reuse_requires_a_fresh_preview_and_retains_all_constraints(client, project):
    data = reviewed_program(client, project)
    assert client.post(SAVE, json={"project": project, "reuse": True}).status_code == 409
    request = reviewed_queue(client, data)
    assert (
        client.post("/api/jobs", json={"file": request["file"], "reuse": True}).status_code == 409
    )
    for extra in ({}, {"material": "Wood"}, {"review": {"pinStart": True}}, {"project": "A"}):
        row = client.post("/api/jobs", json={**request, **extra})
        assert row.status_code == 200 and "reused" not in row.json(), row.text
        other = client.post("/api/jobs", json={**request, **extra}).json()
        assert other["reused"] and other["id"] == row.json()["id"]
    assert client.get("/api/jobs").json()["stats"]["queued"] == 4


def test_reuse_fails_on_corrupted_program_or_archived_design(client, project, tmp_path):
    data = reviewed_program(client, project)
    request = reviewed_queue(client, data)
    file = tmp_path / "blobs" / data["review"]["program"]
    raw = file.read_bytes()
    file.write_bytes(b"M5\n")
    assert client.post(SAVE, json=data).json()["code"] == "integrity"
    file.write_bytes(raw)
    db = client.app.state.service.db
    client.portal.call(
        db.execute, "UPDATE designs SET body='{}' WHERE hash=?", data["review"]["design"]
    )
    assert client.post(SAVE, json=data).json()["code"] == "integrity"
    assert client.get("/api/files/" + request["file"] + "/download").content == raw


def test_two_tabs_do_not_accumulate_duplicate_studio_checks(client, project):
    data = reviewed_program(client, project)
    with ThreadPoolExecutor(max_workers=2) as pool:
        prepared = list(pool.map(lambda _: reviewed_queue(client, data), range(2)))
        assert prepared[0] == prepared[1]
        results = list(
            pool.map(lambda request: client.post("/api/jobs", json=request).json(), prepared)
        )
    assert results[0]["id"] == results[1]["id"]
    assert sum(bool(row.get("reused")) for row in results) == 1
