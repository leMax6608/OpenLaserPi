"""Saved project previews and the per-installation metadata index."""

import io
import json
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


def test_labels_are_versioned_separately_and_never_part_of_a_design(client, saved):
    path = PROJECTS + "/" + saved["id"]
    data = {"version": 0, "revision": 1, "tags": ["Serie A", "Straße"], "pinned": True}
    token = client.post("/api/tokens", json={"name": "labels", "scope": "read"}).json()["token"]
    assert (
        client.put(
            path + "/labels", json=data, headers={"authorization": "Bearer " + token}
        ).status_code
        == 403
    )
    for tags in [["straße", "STRASSE"], ["a,b"], ["bad\nline"], ["aa"] * 13]:
        assert client.put(path + "/labels", json={**data, "tags": tags}).status_code >= 400
    assert client.get(PROJECTS).json()[0]["tags"] == []
    assert client.put(path + "/labels", json=data).json() == {"version": 1}
    item = client.get(PROJECTS).json()[0]
    assert (item["labelVersion"], item["pinned"], item["tags"]) == (1, True, data["tags"])
    assert client.get(path).json() == saved
    assert client.put(path + "/labels", json=data).status_code == 409
    assert client.put(path + "?revision=1", json={**saved["data"], "name": "New"}).is_success
    assert client.get(PROJECTS).json()[0]["tags"] == data["tags"]
    assert client.put(path + "/labels", json={**data, "version": 1}).status_code == 409
    assert client.delete("/api/studio/projects/" + saved["id"] + "?revision=2").is_success
    assert not client.portal.call(client.app.state.service.db.all, "SELECT 1 FROM project_labels")


def test_file_links_require_exact_content_and_survive_later_design_edits(client, saved):
    path = PROJECTS + "/" + saved["id"]
    source = {"id": saved["id"], "revision": 1}
    data = {"project": saved["data"], "saved": source}
    build = "/api/studio/generate"
    different = {**saved["data"], "name": "Other"}
    assert client.post(build, json={**data, "project": different}).status_code == 409
    result = client.post(build, json=data)
    assert result.is_success, result.text
    asset = result.json()["file"]
    file = "/api/files/" + asset["id"]
    assert client.get(path + "/programs").json()["items"][0]["projectRevision"] == 1
    assert client.get(file + "/uses").json()["saved"]["same"] is True
    job = client.post("/api/jobs", json={"file": asset["id"]}).json()
    assert client.put(path + "?revision=1", json=different).is_success
    assert client.post(build, json=data).status_code == 409
    assert client.put(file, json={"revision": 1, "name": "changed.gcode"}).is_success
    uses = client.get(file + "/uses").json()
    assert uses["saved"]["revision"] == 2 and not uses["saved"]["same"]
    assert uses["items"][0]["id"] == job["id"] and uses["items"][0]["revision"] == 1
    assert client.get(file + "/design").json() == saved["data"]
    assert client.get("/api/jobs/" + job["id"]).json()["currentFile"]["revision"] == 2
    assert client.delete("/api/studio/projects/" + saved["id"] + "?revision=2").is_success
    assert client.get(file + "/uses").json()["saved"] is None
    assert client.get(file + "/design").json() == saved["data"]


def test_missing_numeric_defaults_round_trip_as_saved_but_never_mask_edits(client):
    sample = json.loads((studio.ROOT / "examples/compass.openlaserpi.json").read_text())
    assert "rotation" not in sample["objects"][0]
    saved = client.post(PROJECTS, json=sample).json()
    path = PROJECTS + "/" + saved["id"]
    design = client.get(path).json()["data"]
    review = client.post("/api/studio/preview", json=design).json()["review"]
    data = {
        "project": design,
        "saved": {"id": saved["id"], "revision": 1},
        "review": review,
        "reuse": True,
    }
    generate = "/api/studio/generate"
    first = client.post(generate, json=data)
    assert first.is_success, first.text
    key = first.json()["file"]["id"]
    assert client.get("/api/files/" + key + "/uses").json()["saved"]["same"] is True
    assert client.post(generate, json=data).json()["file"]["id"] == key
    design["objects"][0]["rotation"] = 0.01
    assert client.post(generate, json=data).status_code == 409
    data["review"] = client.post("/api/studio/preview", json=design).json()["review"]
    assert client.post(generate, json=data).status_code == 409


def test_staged_file_cannot_claim_project_updated_while_verifying(client, saved, monkeypatch):
    stage = client.app.state.service.library.stage
    waiting = threading.Event()
    release = threading.Event()

    def hold(*args):
        intake = stage(*args)
        waiting.set()
        assert release.wait(5)
        return intake

    monkeypatch.setattr(client.app.state.service.library, "stage", hold)
    path = PROJECTS + "/" + saved["id"]
    data = {"project": saved["data"], "saved": {"id": saved["id"], "revision": 1}}
    with ThreadPoolExecutor(max_workers=1) as pool:
        future = pool.submit(client.post, "/api/studio/generate", json=data)
        try:
            assert waiting.wait(5)
            assert client.put(
                path + "?revision=1", json={**saved["data"], "notes": "edited"}
            ).is_success
        finally:
            release.set()
        assert future.result().status_code == 409
    assert client.get(path + "/programs").json()["items"] == []
