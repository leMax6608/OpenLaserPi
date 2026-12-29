"""Saved project previews and the per-installation metadata index."""

import io
import threading
from concurrent.futures import ThreadPoolExecutor

import pytest
from openlaserpi.api import studio
from openlaserpi.projects import index
from PIL import Image

PROJECTS = "/api/projects"


@pytest.fixture
def saved(client):
    sample = client.get("/api/studio/example").json()
    result = client.post(PROJECTS, json=sample)
    assert result.status_code == 200
    return result.json()


def test_project_thumbnail_permissions_revision_and_no_machine_effects(client, saved):
    path = PROJECTS + "/" + saved["id"]
    image = path + "/thumbnail?revision=1"
    before = client.get("/api/status").json()["machine"]
    assert client.get(path + "/thumbnail").status_code == 422
    assert client.get(path + "/thumbnail?revision=2").status_code == 409
    token = client.post("/api/tokens", json={"name": "gallery", "scope": "read"}).json()["token"]
    headers = {"authorization": "Bearer " + token}
    assert client.post(PROJECTS, json=saved["data"], headers=headers).status_code == 403
    reply = client.get(image, headers=headers)
    assert reply.status_code == 200
    assert reply.headers["content-type"] == "image/png"
    assert reply.headers["cache-control"] == "no-store"
    with Image.open(io.BytesIO(reply.content)) as png:
        assert png.size == (216, 144)
        assert png.format == "PNG"
        assert png.getextrema()[0][0] < 100
    assert client.get(path).json() == saved
    assert client.get("/api/status").json()["machine"]["epoch"] == before["epoch"]
    assert client.get("/api/jobs").json()["items"] == []
    updated = {**saved["data"], "objects": []}
    assert client.put(path + "?revision=1", json=updated).status_code == 200
    assert client.get(image).status_code == 409
    assert client.get(path + "/thumbnail?revision=2").status_code == 204
    assert client.delete("/api/studio/projects/" + saved["id"] + "?revision=2").status_code == 200
    assert client.get(image).status_code == 404
    assert client.post("/api/logout").status_code == 200
    assert client.get(image).status_code == 401
    assert client.get(PROJECTS).status_code == 401


def test_project_metadata_snapshot_updates_and_stays_private(client, monkeypatch):
    loads = 0
    original = index._snapshot

    def snapshot(path):
        nonlocal loads
        loads += 1
        return original(path)

    monkeypatch.setattr(index, "_snapshot", snapshot)
    sample = client.get("/api/studio/example").json()
    assert client.get(PROJECTS).json() == []
    item = client.post(PROJECTS, json=sample).json()
    listed = client.get(PROJECTS).json()
    assert len(listed) == 1
    assert listed[0]["id"] == item["id"]
    assert listed[0]["objects"] == len(sample["objects"])
    assert "data" not in listed[0]
    assert client.get(PROJECTS).json() == listed
    assert loads == 2
    path = PROJECTS + "/" + item["id"]
    changed = {**sample, "name": "New name", "objects": []}
    assert client.put(path + "?revision=1", json=changed).status_code == 200
    assert client.put(path + "?revision=1", json=sample).status_code == 409
    updated = client.get(PROJECTS).json()[0]
    assert (updated["revision"], updated["name"], updated["objects"]) == (2, "New name", 0)
    assert client.delete("/api/studio/projects/" + item["id"] + "?revision=2").status_code == 200
    assert client.get(PROJECTS).json() == []
    assert loads == 4
    client.post("/api/logout")
    assert client.get(PROJECTS).status_code == 401


@pytest.mark.parametrize("concurrent", ["thumbnail", "index", "revoke"])
def test_worker_result_cannot_replace_a_newer_revision_or_outlive_auth(
    client, saved, monkeypatch, concurrent
):
    path = PROJECTS + "/" + saved["id"]
    entered, release = threading.Event(), threading.Event()
    target, attribute = (
        (index, "_snapshot") if concurrent == "index" else (studio, "render_project")
    )
    original = getattr(target, attribute)

    def slow(*args):
        value = original(*args)
        entered.set()
        assert release.wait(5)
        return value

    monkeypatch.setattr(target, attribute, slow)
    request = PROJECTS if concurrent == "index" else path + "/thumbnail?revision=1"
    with ThreadPoolExecutor(max_workers=1) as pool:
        running = pool.submit(client.get, request)
        try:
            assert entered.wait(5)
            if concurrent == "revoke":
                assert client.post("/api/logout").status_code == 200
            else:
                changed = {**saved["data"], "name": "Edited in another window"}
                assert client.put(path + "?revision=1", json=changed).status_code == 200
        finally:
            release.set()
        response = running.result(timeout=5)
    if concurrent == "index":
        assert response.status_code == 200
        assert client.get(PROJECTS).json()[0]["revision"] == 2
    elif concurrent == "revoke":
        assert response.status_code == 401
    else:
        assert response.status_code == 409
        assert "image/png" not in response.headers["content-type"]
