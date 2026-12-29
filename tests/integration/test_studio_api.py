from pathlib import Path


def test_personal_presets_copy_on_apply_and_project_persistence(client):
    data = client.get("/api/materials").json()
    assert len(data) == 2
    base = data[0]["data"]
    base["name"] = "Workshop A"
    recipe = client.post("/api/materials", json=base).json()
    assert (
        client.put(
            "/api/materials/" + recipe["id"] + "?revision=1", json={**base, "favorite": True}
        ).json()["revision"]
        == 2
    )
    assert (
        client.put("/api/materials/" + recipe["id"] + "?revision=1", json=base).status_code == 409
    )
    assert (
        client.post("/api/materials/import", json={"version": 1, "presets": [base]}).status_code
        == 200
    )
    invalid = {**base, "settings": {**base["settings"], "speed": 50000}}
    assert (
        client.post(
            "/api/materials/import", json={"version": 1, "presets": [base, invalid]}
        ).status_code
        == 400
    )
    assert len(client.get("/api/materials").json()) == 4
    settings = {row["data"]["settings"]["operation"]: row["data"]["settings"] for row in data}
    design = dict(
        version=1,
        machineId="simulator",
        name="Local",
        layers=[
            dict(
                id="one", name="One", cut=settings["cut"], engrave={**settings["line"], "power": 14}
            )
        ],
        objects=[
            dict(
                id="square",
                name="square",
                layer="one",
                kind="rect",
                x=15,
                y=15,
                width=10,
                height=10,
            )
        ],
    )
    entry = client.post("/api/projects", json=design).json()
    project = client.get("/api/projects/" + entry["id"]).json()["data"]
    assert project["layers"][0]["engrave"]["power"] == 14
    assert client.get("/api/projects").json()[0]["objects"] == 1
    assert all(r["data"]["settings"]["power"] != 14 for r in client.get("/api/materials").json())
    preview = client.post("/api/studio/preview", json=project).json()
    assert preview["maxPower"] == 140
    generated = client.post(
        "/api/studio/generate", json={"project": project, "material": "Sample"}
    ).json()
    assert generated["preview"] == preview
    asset = generated["file"]
    assert b"S140" in client.get("/api/files/" + asset["id"] + "/download").content
    assert (
        client.get("/api/files/" + asset["id"] + "/thumbnail").headers["content-type"]
        == "image/png"
    )
    job = client.post("/api/jobs", json={"file": asset["id"]}).json()
    meta = client.get("/api/jobs/" + job["id"]).json()["metadata"]
    assert meta["material"] == "Sample" and meta["source"]["design"] == project
    assert client.delete("/api/studio/projects/" + entry["id"] + "?revision=1").status_code == 200
    assert client.get("/api/projects").json() == []


def test_studio_rejects_an_unrelated_draft_base_even_with_the_same_revision(client):
    design = client.get("/api/studio/example").json()
    saved = client.post("/api/projects", json=design).json()
    url = "/api/projects/" + saved["id"]
    changed = {**design, "name": "New edition"}
    base = client.get(url).json()["contentHash"]
    assert saved["contentHash"] == base
    other = client.post("/api/projects", json=changed).json()
    assert other["revision"] == saved["revision"] and other["contentHash"] != base
    route = url + "?revision=1&base="
    assert client.put(route + other["contentHash"], json=changed).status_code == 409
    assert client.get(url).json() == saved
    updated = client.put(route + base, json=changed).json()
    assert updated["revision"] == 2 and updated["contentHash"] == other["contentHash"]
    assert client.get(url).json() == updated


def test_import_and_asset_boundary(client):
    contents = (Path(__file__).parents[1] / "fixtures" / "outline.svg").read_bytes()
    data = client.post("/api/studio/import", files={"file": ("a.svg", contents)}).json()
    assert data["kind"] == "path"
    f = client.post("/api/files", files={"file": ("b.svg", contents)}).json()
    assert client.get("/api/studio/assets/" + f["id"]).json() == data
    assert client.get("/api/files/" + f["id"] + "/thumbnail").content.startswith(b"\x89PNG")
    assert client.post("/api/jobs", json={"file": f["id"]}).status_code == 400
    assert (
        client.post(
            "/api/studio/import", files={"file": ("a.svg", b"<svg><foreignObject/></svg>")}
        ).status_code
        == 400
    )


def test_pdf_is_not_a_server_format(client):
    for path in ("/api/studio/import", "/api/files"):
        result = client.post(path, files={"file": ("sample.pdf", b"%PDF-1.4\n%%EOF")})
        assert result.status_code == 400
    assert client.get("/api/files").json()["files"] == []


def test_pdf_frame_always_has_restricted_policy(tmp_path):
    import base64
    import hashlib

    from fastapi.testclient import TestClient
    from openlaserpi.core import Config
    from openlaserpi.main import create_app

    site = tmp_path / "web"
    site.mkdir()
    (site / "index.html").write_text("<html></html>")
    source = "const name = 'OpenLaserPi';\n"
    (site / "pdf-frame.js").write_text(source)
    with TestClient(create_app(Config(tmp_path / "data", site))) as session:
        frame = session.get("/pdf-frame.html?source=other")
        assert frame.is_success
        assert frame.headers["X-Frame-Options"] == "SAMEORIGIN"
        policy = frame.headers["Content-Security-Policy"].split("; ")
        expected = base64.b64encode(hashlib.sha256(source.encode()).digest()).decode()
        assert f"script-src 'sha256-{expected}' blob:" in policy
        assert f"<script>{source}</script>" in frame.text
        assert "unsafe-inline" not in frame.headers["Content-Security-Policy"]
        assert frame.headers["Cache-Control"] == "no-store"
        for rule in (
            "default-src 'none'",
            "frame-ancestors 'self'",
            "sandbox allow-scripts",
            "form-action 'none'",
            "connect-src 'none'",
        ):
            assert rule in policy
        assert "allow-same-origin" not in frame.headers["Content-Security-Policy"]
        for path in ("/", "/api/health"):
            assert session.get(path).headers["X-Frame-Options"] == "DENY"


def test_practice_project_requires_auth_and_never_queues(api, setup_data):
    assert api.get("/api/studio/example").status_code == 401
    assert api.post("/api/setup", json=setup_data).status_code == 200
    sample = api.get("/api/studio/example").json()
    assert sample["machineId"] == "simulator"
    assert len(sample["objects"]) == 8
    assert len(sample["layers"]) == 2
    assert all(not obj["override"] for obj in sample["objects"])
    assert all(
        layer[process]["power"] == 0 for layer in sample["layers"] for process in ("cut", "engrave")
    )
    assert api.get("/api/projects").json() == []
    preview = api.post("/api/studio/preview", json=sample).json()
    assert preview["maxPower"] == 0
    assert api.get("/api/jobs").json()["items"] == []
    assert api.get("/api/files").json()["files"] == []
    assert api.get("/api/status").json()["machine"]["state"] == "idle"
    sample["name"] = "Practice copy"
    assert api.post("/api/projects", json=sample).json()["name"] == "Practice copy"
    assert api.get("/api/studio/example").json()["name"] == "Compass rose"


def test_sign_labels_are_independent_bounded_outlines_without_side_effects(api, setup_data):
    target = "/api/studio/labels"
    names = ["Éva", "Müller", "Éva"]
    assert api.post(target, json={"lines": names}).status_code == 401
    assert api.post("/api/setup", json=setup_data).status_code == 200
    reply = api.post(target, json={"lines": names})
    assert reply.status_code == 200
    outlines = reply.json()
    assert len(outlines) == 3 and outlines[0] == outlines[2]
    for name, outline in zip(names, outlines, strict=True):
        assert outline == api.post("/api/studio/text", json={"text": name}).json()
        assert outline["ratio"] > 0 and outline["paths"]
    invalid = api.post(target, json={"lines": ["Ada", "🎨", "Eve"]})
    assert invalid.status_code == 400 and invalid.json()["code"] == "font"
    assert invalid.json()["line"] == 2
    for lines in ([], ["x"] * 13, ["a" * 121], [" "], ["A\nB"], ["a" * 120] * 5, [3]):
        assert api.post(target, json={"lines": lines}).status_code in {400, 422}
    assert api.get("/api/projects").json() == []
    assert api.get("/api/jobs").json()["items"] == []
    assert api.get("/api/status").json()["machine"]["state"] == "idle"


def test_optional_drawing_groups_match_for_an_upload_and_saved_asset(client):
    content = b'<svg><path d="M0 0 H12"/><path stroke="red" d="M0 0 V5"/></svg>'
    files = {"file": ("sign.svg", content)}
    result = client.post("/api/studio/import?layers=true", files=files)
    assert result.status_code == 200 and result.headers["content-type"] == "application/json"
    item = client.post("/api/files", files=files).json()
    path = "/api/studio/assets/" + item["id"]
    grouped = result.json()
    assert client.get(path + "?layers=true").json() == grouped
    assert grouped.pop("groups") == {
        "source": "svg",
        "labels": ["#000000", "#FF0000"],
        "indexes": [0, 1],
    }
    assert (
        client.get(path).json() == grouped == client.post("/api/studio/import", files=files).json()
    )


def test_gallery_asset_rejects_an_old_revision_before_and_during_conversion(client, monkeypatch):
    from openlaserpi.api import studio

    data = b'<svg><path d="M0 0 L12 8"/></svg>'
    item = client.post("/api/files", files={"file": ("sample.svg", data)}).json()
    path = "/api/studio/assets/" + item["id"] + "?revision=1"
    assert client.get(path).status_code == 200
    assert client.get(path.replace("=1", "=2")).status_code == 409
    calls = []
    original = studio.design_response

    async def rename(*args):
        result = await original(*args)
        calls.append(True)
        service = client.app.state.service
        service.db.execute("UPDATE files SET name='moved.svg', revision=2 WHERE id=?", item["id"])
        return result

    monkeypatch.setattr(studio, "design_response", rename)
    assert client.get(path).status_code == 409
    assert client.get(path).status_code == 409
    assert calls == [True]
