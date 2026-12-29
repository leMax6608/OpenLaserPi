"""Design provenance, byte accounting and migration of embedded snapshots."""

import json
import sqlite3
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from openlaserpi.core import MIGRATIONS, Config, digest
from openlaserpi.database.store import Store
from openlaserpi.main import create_app

SAMPLE = Path(__file__).parents[2] / "examples" / "compass.openlaserpi.json"


def design():
    return {**json.loads(SAMPLE.read_bytes()), "name": "Küstentest 🌊"}


def test_migration_shares_embedded_design_and_keeps_source(tmp_path):
    with sqlite3.connect(tmp_path / "state.sqlite") as db:
        for script in sorted(MIGRATIONS.glob("*.sql"))[:4]:
            db.executescript(script.read_text())
        db.execute("PRAGMA user_version=4")
        source = {"design": design(), "author": "Local", "project": "D"}
        body = json.dumps(design(), ensure_ascii=False)
        db.execute("INSERT INTO records VALUES('p','projects','K',?,1,1,'user')", (body,))
        db.execute(
            """INSERT INTO files(id,name,folder,kind,hash,size,created,owner,source)
            VALUES('f', 'K.gc','','gcode',?,3,7,'test',?)""",
            (digest("G21"), json.dumps(source)),
        )
        for n in range(3):
            db.execute(
                """INSERT INTO jobs(id,name,file_id,hash,instructions,profile,metadata,state,created,owner,size)
                VALUES(?, 'K','f',?,?,'{}',?,'completed',7,'test',3)""",
                (
                    str(n),
                    digest("G21"),
                    digest("G21"),
                    json.dumps({"source": source, "size": 3, "index": n}),
                ),
            )
    db.close()
    store = Store(tmp_path)
    try:
        (archived,) = store.all("SELECT * FROM designs")
        assert archived["hash"] == digest(archived["body"])
        assert archived["size"] == len(archived["body"].encode())
        assert json.loads(archived["body"]) == design()
        del source["design"]
        f = store.get("SELECT * FROM files")
        assert json.loads(f["source"]) == source
        assert f["design_hash"] == archived["hash"]
        for n, j in enumerate(store.all("SELECT * FROM jobs ORDER BY id")):
            assert json.loads(j["metadata"]) == {"index": n, "source": source, "size": 3}
            assert j["design_hash"] == archived["hash"]
        assert store.usage() == {
            "projects": len(body.encode()),
            "files": 3,
            "designs": archived["size"],
        }
    finally:
        store.close()


def generate(client, project):
    result = client.post("/api/studio/generate", json={"project": project})
    assert result.status_code == 200, result.text
    return result.json()["file"]


def storage(client):
    info = client.get("/api/system").json()["storage"]
    assert (
        info["usage"] == sum(info["content"].values()) == client.get("/api/files").json()["usage"]
    )
    return info["content"]


def test_design_survives_original_deletion_and_backup_roundtrip(client, setup_data):
    project = client.post("/api/projects", json=design()).json()
    item = generate(client, project["data"])
    same = generate(client, project["data"])
    copy = client.put(
        "/api/files/" + item["id"], json={"name": "copy.gcode", "duplicate": True}
    ).json()
    routes = []
    for f in [item, same, copy]:
        routes.append("/api/jobs/" + client.post("/api/jobs", json={"file": f["id"]}).json()["id"])
        assert client.delete("/api/files/" + f["id"]).status_code == 200
    assert client.delete("/api/studio/projects/" + project["id"] + "?revision=1").status_code == 200
    for route in routes:
        detail = client.get(route + "?includeDesign=false").json()
        assert "design" not in detail["metadata"]["source"]
        source = client.get(route + "/design")
        assert (
            source.json()
            == client.get(route).json()["metadata"]["source"]["design"]
            == project["data"]
        )
        assert digest(source.content) == detail["design_hash"]
        assert detail["design_hash"][:12] in source.headers["content-disposition"]
        assert storage(client) == {
            "files": item["size"],
            "projects": 0,
            "designs": len(source.content),
        }
    info = client.post("/api/system/backups").json()
    for route in routes:
        assert client.delete(route).status_code == 200
    assert storage(client) == {"files": 0, "projects": 0, "designs": 0}
    result = client.post(
        "/api/system/backups/" + info["id"] + "/restore",
        json={
            "confirmation": "RESTORE",
            "password": setup_data["password"],
            "sha256": info["sha256"],
        },
    )
    assert result.status_code == 200, result.text
    assert client.get(routes[0] + "/design").status_code == 401
    assert (
        client.post("/api/login", json={k: setup_data[k] for k in ("name", "password")}).status_code
        == 200
    )
    assert client.get(routes[0] + "/design").json() == project["data"]
    assert client.get(routes[0]).json()["state"] == "queued"


def test_compiled_upload_has_no_editable_design(client):
    f = client.post("/api/files", files={"file": ("plain.gc", b"G21G90\nM5")}).json()
    job = client.post("/api/jobs", json={"file": f["id"]}).json()
    route = "/api/jobs/" + job["id"]
    assert client.get(route).json()["design_hash"] is None
    assert client.get(route + "/design").status_code == 404


def test_project_storage_and_archive_quota_are_atomic(tmp_path, setup_data):
    with TestClient(
        create_app(Config(tmp_path, tmp_path / "web", quota=16384)), headers={"x-openlaserpi": "1"}
    ) as client:
        assert client.post("/api/setup", json=setup_data).status_code == 200
        project = client.post("/api/projects", json=design()).json()
        assert "data" in project
        original = storage(client)
        size = original["projects"]
        assert 0 < size < 16384
        for _ in range(16384 // size - 1):
            assert client.post("/api/projects", json=design()).status_code == 200
        before = storage(client)
        assert client.post("/api/projects", json=design()).status_code == 413
        assert (
            client.post("/api/studio/generate", json={"project": project["data"]}).status_code
            == 413
        )
        assert storage(client) == before
        assert list((tmp_path / "blobs").iterdir()) == []
        replacement = {**project["data"], "name": "X"}
        route = "/api/projects/" + project["id"]
        assert client.put(route + "?revision=1", json=replacement).status_code == 200
        assert storage(client)["projects"] < before["projects"]
        assert client.get(route).json()["data"]["name"] == "X"


@pytest.mark.parametrize(
    "query",
    [
        "UPDATE designs SET body='{}'",
        "UPDATE records SET data_bytes=1 WHERE kind='projects'",
    ],
)
def test_corrupt_storage_is_excluded_from_backups(client, tmp_path, query):
    project = client.post("/api/projects", json=design()).json()
    item = generate(client, project["data"])
    job = client.post("/api/jobs", json={"file": item["id"]}).json()
    with sqlite3.connect(tmp_path / "state.sqlite") as db:
        db.execute(query)
    db.close()
    if "designs" in query:
        for suffix in ("/design", "/processes"):
            response = client.get("/api/jobs/" + job["id"] + suffix)
            assert response.status_code == 400 and response.json()["code"] == "integrity"
    assert client.post("/api/system/backups").status_code == 400
    assert client.get("/api/system/backups").json() == []


def test_process_pages_reflect_visible_layers_and_object_settings(client):
    project = design()
    dial, edge = project["layers"]
    edge["visible"] = False
    dial["engrave"].update({"unit": "mm/s", "speed": 32.5, "passes": 2, "power": 3.45})
    project["objects"][0]["override"] = {**dial["cut"], "speed": 1892, "power": 6.25, "air": True}
    source = generate(client, project)
    job = client.post("/api/jobs", json={"file": source["id"]}).json()
    route = "/api/jobs/" + job["id"]
    assert client.delete("/api/files/" + source["id"]).status_code == 200
    pages = route + "/processes"
    first = client.get(pages, params={"limit": 1}).json()
    assert first["ceiling"] == 1000 and first["total"] == 2 and first["offset"] == 0
    (main,) = first["items"]
    assert main["layer"] == dial["name"] and main["object"] is None and main["count"] == 6
    assert main["settings"]["passes"] == 2 and main["pwm"] == 35
    assert main["settings"]["speed"] == 32.5 and main["settings"]["unit"] == "mm/s"
    nxt = client.get(pages + "?offset=1&limit=1").json()
    assert nxt["offset"] == 1 and nxt["limit"] == 1 and nxt["total"] == 2
    (entry,) = nxt["items"]
    assert entry["object"] == "Hub" and entry["count"] == 1
    assert entry["settings"]["air"] and entry["settings"]["speed"] == 1892 and entry["pwm"] == 63
    assert client.get(pages + "?offset=2").json()["items"] == []
    for query in ("?offset=-1", "?limit=0", "?limit=21", "?offset=1001"):
        assert client.get(pages + query).status_code in (400, 422)
    result = client.get(pages)
    assert result.json()["items"] == [main, entry]
    assert "paths" not in result.text and "artwork" not in result.text and "Disc" not in result.text
    output = client.get(route + "/download").text
    assert "F1950 S35" in output and "F1892 S63" in output


def test_compiled_upload_has_no_editable_processes_even_with_material_label(client):
    f = client.post(
        "/api/files", files={"file": ("saved.nc", b"G21 G90\nM5\nG0 X3 Y3\nM5\n")}
    ).json()
    row = client.post("/api/jobs", json={"file": f["id"], "material": "Wood 4 mm"}).json()
    route = "/api/jobs/" + row["id"]
    assert client.get(route + "/processes").status_code == 404
    assert client.get(route + "/design").status_code == 404
    assert client.get(route + "/download").content == b"G21 G90\nM5\nG0 X3 Y3\nM5\n"


def test_uploaded_bytes_never_reuse_the_source_binding_of_generated_gcode(client):
    original = generate(client, design())
    payload = client.get("/api/files/" + original["id"] + "/download").content
    copy = client.post(
        "/api/files?collision=keep", files={"file": (original["name"], payload)}
    ).json()
    assert copy["hash"] == original["hash"] and copy["id"] != original["id"]
    assert copy["name"].endswith(" (2).gcode")
    jobs = [
        client.post("/api/jobs", json={"file": record["id"]}).json() for record in [original, copy]
    ]
    assert client.get("/api/jobs/" + jobs[0]["id"]).json()["design_hash"]
    assert client.get("/api/jobs/" + jobs[1]["id"]).json()["design_hash"] is None
