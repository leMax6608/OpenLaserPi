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
