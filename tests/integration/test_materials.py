"""Persist two unrelated processes on one stock without retroactive edits."""

import pytest
from openlaserpi.configuration.profiles import Profile
from openlaserpi.core import Problem
from openlaserpi.materials.schema import Process


def preset(operation, profile="simulator"):
    return {
        "name": "Wood · 4 mm · " + operation,
        "version": 1,
        "category": "Wood",
        "thickness": 4,
        "variant": "Workshop fixture",
        "settings": {
            "profileId": profile,
            "operation": operation,
            "power": 0,
            "speed": 1234 if operation == "line" else 678,
        },
    }


def test_save_pair_delete_and_replay_saved_snapshot(client):
    revision = client.get("/api/status").json()["materialsRevision"]
    line, cut = client.post(
        "/api/materials/import", json={"version": 1, "presets": [preset("line"), preset("cut")]}
    ).json()
    assert client.get("/api/status").json()["materialsRevision"] == revision + 1
    assert line["id"] != cut["id"]

    def attached(entry):
        material = entry["data"]
        return {
            **material["settings"],
            "preset": entry["name"],
            "stock": {
                "id": entry["id"],
                "revision": entry["revision"],
                **{k: material[k] for k in ["category", "thickness", "variant", "supplier"]},
            },
        }

    layer = {
        "name": "Test",
        "id": "a",
        "cut": attached(cut),
        "engrave": attached(line),
        "process": "cut",
    }
    project = {
        "name": "Panel",
        "version": 1,
        "machineId": "simulator",
        "layers": [layer],
        "objects": [
            {
                "id": "b",
                "kind": "rect",
                "layer": "a",
                "name": "Panel",
                "x": 2,
                "y": 3,
                "width": 20,
                "height": 10,
            }
        ],
    }
    row = client.post("/api/projects", json=project).json()
    assert client.delete("/api/studio/materials/" + line["id"] + "?revision=1").status_code == 200
    updated = preset("cut")
    updated["settings"]["power"] = 1
    assert (
        client.put("/api/materials/" + cut["id"] + "?revision=1", json=updated).status_code == 200
    )
    assert client.get("/api/status").json()["materialsRevision"] == revision + 3
    stored = client.get("/api/projects/" + row["id"]).json()["data"]
    assert stored["layers"][0]["cut"]["stock"]["thickness"] == 4
    for process, expected in [("cut", 678), ("engrave", 1234)]:
        stored["layers"][0]["process"] = process
        result = client.post(
            "/api/studio/generate", json={"project": stored, "material": "Wood · 4 mm"}
        )
        assert result.status_code == 200, result.text
        info = result.json()
        assert info["preview"]["maxPower"] == 0
        code = client.get("/api/files/" + info["file"]["id"] + "/download").text
        assert f"F{expected} S0" in code
        job = client.post("/api/jobs", json={"file": info["file"]["id"]}).json()
        meta = client.get("/api/jobs/" + job["id"]).json()["metadata"]
        assert meta["material"] == "Wood · 4 mm"
        assert meta["source"]["design"]["layers"][0][process]["stock"]["revision"] == 1


def test_incomplete_profile_accepts_untested_notes_only_and_never_activates(client):
    name = "sculpfun-s30"
    material = preset("cut", name)
    saved = client.post("/api/materials", json=material)
    assert saved.status_code == 200
    profile = next(x for x in client.get("/api/profiles").json() if x["id"] == name)
    process = Process.model_validate(saved.json()["data"]["settings"])
    with pytest.raises(Problem):
        process.verify(Profile.model_validate(profile["data"]), name)
    for proposal in [
        {**material, "status": "tested", "notes": "No evidence"},
        {**material, "settings": {**material["settings"], "air": True}},
        {**material, "settings": {**material["settings"], "protocol": "simulator"}},
        {**material, "settings": {**material["settings"], "unit": "mm/s", "speed": 5000}},
    ]:
        assert client.post("/api/materials", json=proposal).status_code == 400
    assert client.get("/api/status").json()["machine"]["simulation"]


@pytest.mark.parametrize(
    "invalid",
    [
        {"unit": "mm/s", "speed": 20000},
        {"operation": "engrave"},
        {"passes": 21},
        {"power": 100.1},
        {"stock": {"id": "a", "category": "Test", "thickness": 1, "revision": 3}},
    ],
)
def test_bad_partner_rolls_back_both_and_does_not_notify(client, invalid):
    bad = preset("line")
    bad["settings"].update(invalid)
    before = client.get("/api/status").json()["materialsRevision"]
    response = client.post(
        "/api/materials/import", json={"version": 1, "presets": [preset("cut"), bad]}
    )
    assert response.status_code in {400, 422}
    assert len(client.get("/api/materials").json()) == 2
    assert client.get("/api/status").json()["materialsRevision"] == before


def test_pattern_server_values_use_row_speeds_and_column_passes(client):
    entry = client.post("/api/materials", json=preset("cut")).json()
    origin = dict(id=entry["id"], revision=entry["revision"], category="Wood", thickness=4)
    spec = dict(
        name="Wood",
        type="passes",
        rows=3,
        columns=4,
        x=5,
        y=6,
        cell=7,
        gap=1,
        process=dict(operation="cut", power=0, passes=2, speed=14, unit="mm/s", stock=origin),
        speedEnd=24,
        powerEnd=80,
    )
    response = client.post("/api/studio/pattern", json=spec)
    assert response.status_code == 200
    result = response.json()
    project = result["project"]
    assert project["objects"][5]["name"].startswith("B2 · 19.0 mm·s⁻¹")
    assert result["preview"]["maxFeed"] >= 1440
    assert result["preview"]["maxPower"] == 0
    assert len(project["objects"]) == 12
    for i, cell in enumerate(project["objects"]):
        r, c = divmod(i, 4)
        assert (cell["x"], cell["y"]) == (5 + c * 8, 6 + r * 8)
        settings = cell["override"]
        assert settings["power"] == 0
        assert settings["speed"] == 14 + 5 * r
        assert settings["unit"] == "mm/s" and settings["passes"] == 2 + c
        assert settings["stock"]["id"] == entry["id"]
    assert client.get("/api/projects").json() == []
    assert client.get("/api/jobs").json()["items"] == []
    assert client.get("/api/files").json()["files"] == []
    assert client.get("/api/materials").json()[0]["revision"] == 1
    for patch in ({"x": 385}, {"speedEnd": 100000}, {"process": {**spec["process"], "passes": 18}}):
        assert client.post("/api/studio/pattern", json={**spec, **patch}).status_code == 400
    assert client.get("/api/jobs").json()["items"] == []
