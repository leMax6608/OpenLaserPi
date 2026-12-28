import json
from pathlib import Path

import pytest
from openlaserpi.core import Problem
from openlaserpi.database.store import Store
from openlaserpi.plugins.catalog import Catalog, Csv, Install, Manifest, Options, examples
from pydantic import ValidationError


def inspect(client, index=0):
    data = client.get("/api/plugins/examples").json()[index]
    r = client.post("/api/plugins/inspect", json=data)
    assert r.status_code == 200
    meta = r.json()
    del meta["provides"]
    return meta


def install(client, index=0):
    payload = {**inspect(client, index), "approved": True}
    row = client.post("/api/plugins", json=payload).json()
    assert not row["options"]["enabled"]
    return "/api/plugins/" + row["id"]


def test_version_and_consent(client):
    payload = inspect(client)
    assert client.post("/api/plugins", json=payload).status_code == 409
    payload["approved"] = True
    payload["manifest"]["name"]["en"] = "Something else"
    assert client.post("/api/plugins", json=payload).status_code == 409
    base = install(client)
    assert client.post(base + "/copy/project").status_code == 409
    signature = inspect(client)
    assert (
        client.post("/api/plugins", json={**signature, "approved": True}).json()["code"]
        == "pluginVersion"
    )
    assert client.put(base + "?revision=1", json={"enabled": True}).status_code == 200
    signature["manifest"]["version"] = "2.1.0"
    new = client.post("/api/plugins/inspect", json=signature["manifest"]).json()
    new.pop("provides")
    result = client.post("/api/plugins", json={**new, "approved": True}).json()
    assert not result["options"]["enabled"] and result["revision"] == 3
    assert client.delete(base + "?revision=2").status_code == 409
    assert client.delete(base + "?revision=3").status_code == 200


def test_templates_never_configure_hardware_or_start(client):
    base = install(client)
    client.put(base + "?revision=1", json={"enabled": True})
    before = client.get("/api/status").json()["machine"]
    revision = client.get("/api/status").json()["materialsRevision"]
    for kind in ("profile", "project", "camera", "materials"):
        result = client.post(base + "/copy/" + kind)
        assert result.status_code == 200
    assert client.get("/api/cameras").json()[0]["enabled"] is False
    assert client.get("/api/status").json()["materialsRevision"] == revision + 1
    assert client.get("/api/status").json()["machine"] == before
    assert client.get("/api/jobs").json()["items"] == []
    path = Path(__file__).parents[2] / "examples" / "polyline.csv"
    project = client.post(base + "/import", files={"file": (path.name, path.read_bytes())}).json()[
        "data"
    ]
    assert project["objects"][0]["x"] == 15
    assert project["layers"][0]["engrave"]["power"] == 0
    assert client.post("/api/studio/preview", json=project).json()["maxPower"] == 0
    assert (
        client.post(base + "/import", files={"file": ("a.csv", b"10,20\n=macro,12")}).status_code
        == 400
    )


def test_machine_access_never_delegated(client):
    base = install(client)
    client.put(base + "?revision=1", json={"enabled": True})
    for scope in ("read", "operate"):
        token = client.post("/api/tokens", json={"name": "Test", "days": 1, "scope": scope}).json()[
            "token"
        ]
        h = {"authorization": "Bearer " + token}
        response = client.get("/api/plugins", headers=h)
        assert response.status_code == 200 and "manifest" not in response.json()["items"][0]
        assert client.get("/api/plugins/examples", headers=h).status_code == 403
        assert client.delete(base + "?revision=2", headers=h).status_code == 403
        for kind in ("camera", "profile"):
            assert client.post(base + "/copy/" + kind, headers=h).status_code == 403
        assert client.post(base + "/copy/project", headers=h).status_code == (
            200 if scope == "operate" else 403
        )


@pytest.mark.parametrize(
    "data",
    [
        {"api": 2},
        {"id": "../../bad"},
        {"script": "print(1)"},
        {"contributes": {}},
        {"contributes": {"mqttEvent": "command"}},
        {"contributes": {"controller": "exec"}},
        {
            "contributes": {
                "camera": {"name": "A", "provider": "pi", "source": "0", "enabled": True}
            }
        },
        {
            "contributes": {
                "camera": {"name": "A", "provider": "network", "source": "http://10.0.0.1/snap"}
            }
        },
        {"name": {"en": "<img>", "de": "W"}},
        {"version": "beta"},
    ],
)
def test_manifest_rejects_unsafe_or_incompatible_content(data):
    with pytest.raises(ValidationError):
        Manifest.model_validate({**examples()[0].model_dump(), **data})


def test_observers_configuration_and_bad_record_isolation(tmp_path):
    db = Store(tmp_path)
    try:
        db.save("plugins", "plugin.example.bad", "Broken", {"bad": True}, "operator")
        catalog = Catalog(db)
        assert catalog.errors == 1
        spec = examples()[1]
        entry = catalog.install(
            Install(manifest=spec, sha256=spec.checksum, approved=True), "admin"
        )
        assert catalog.tools() == []
        assert catalog.event({"state": "completed"}) == []
        catalog.configure(
            entry["id"], 1, Options(enabled=True, dashboardLimit=71, analysisLimit=45), "admin"
        )
        reloaded = Catalog(db)
        assert [x["threshold"] for x in reloaded.tools()] == [45, 71]
        assert reloaded.event({"state": "completed"}) == []
        assert reloaded.notices()[0]["event"]["state"] == "completed"
        reloaded.configure(entry["id"], 2, Options(enabled=True, mqtt=True), "admin")
        assert reloaded.event({"state": "running"}) == ["lighting"]
        assert reloaded.event({}) == []
        assert reloaded.errors == 2
        assert "command" not in json.dumps(reloaded.tools())
    finally:
        db.close()


def test_csv_import_units_and_complexity():
    reader = Csv(unit="in", closed=True, separator=";")
    p = reader.project(b"0;1\n1;2\n3;1", "sim", "test").objects[0]
    assert p.width == pytest.approx(76.2) and p.y == 25.4
    assert p.paths[0][0] == p.paths[0][-1]
    with pytest.raises(Problem):
        reader.project(b"0;3\n" * 11000, "sim", "test")
