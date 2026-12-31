"""Persist two unrelated processes on one stock without retroactive edits."""

import json
import secrets
import sqlite3

import pytest
from openlaserpi.configuration.profiles import Profile
from openlaserpi.core import MIGRATIONS, Problem, digest
from openlaserpi.database.store import Store
from openlaserpi.materials import library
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
        summary = client.get("/api/jobs/" + job["id"] + "/processes").json()
        (item,) = summary["items"]
        assert item["settings"] == meta["source"]["design"]["layers"][0][process]
        assert item["settings"]["power"] == item["pwm"] == 0


@pytest.mark.usefixtures("example_profiles")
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


def another_account(client, role="operator"):
    credentials = {"name": "Lathe", "password": secrets.token_urlsafe(18)}
    response = client.post("/api/users", json={**credentials, "role": role})
    assert response.status_code == 200
    return credentials


def sign_in(client, identity):
    client.cookies.clear()
    response = client.post("/api/login", json={key: identity[key] for key in ("name", "password")})
    assert response.status_code == 200
    return response.json()


def test_personal_presets_hidden_even_if_other_operator_knows_id(client, setup_data):
    user = another_account(client)
    sign_in(client, user)
    private = {**preset("line"), "personal": True, "favorite": True, "notes": "My private notes"}
    saved = client.post("/api/materials", json=private).json()
    key = saved["id"]
    assert saved["data"]["personal"] and saved["data"]["favorite"]
    before = client.get("/api/status").json()["materialsRevision"]
    sign_in(client, setup_data)
    listing = client.get("/api/materials")
    assert key not in listing.text and private["notes"] not in listing.text
    for result in (
        client.put(f"/api/materials/{key}/favorite", json={"favorite": True}),
        client.put(f"/api/materials/{key}?revision=1", json=preset("line")),
        client.delete(f"/api/studio/materials/{key}?revision=1"),
    ):
        assert result.status_code == 404, result.text
        assert private["notes"] not in result.text
    assert client.get("/api/status").json()["materialsRevision"] == before
    sign_in(client, user)
    assert saved in client.get("/api/materials").json()
    # An old client that doesn't know the new fields must not accidentally share a preset.
    updated = client.put(f"/api/materials/{key}?revision=1", json=preset("line")).json()
    assert updated["data"]["personal"] and updated["data"]["favorite"]
    url = f"/api/materials/{key}?revision=2"
    assert client.put(url, json={**private, "personal": False}).json()["code"] == "materialScope"
    assert client.delete(f"/api/studio/materials/{key}?revision=2").status_code == 200


def test_workshop_favorites_never_modify_or_stale_a_recipe(client, setup_data):
    user = another_account(client)
    body = {**preset("cut"), "status": "tested", "notes": "Local fixture only", "favorite": True}
    saved = client.post("/api/materials", json=body).json()
    key = saved["id"]
    star = f"/api/materials/{key}/favorite"
    for flag in (True, False, False, True):
        response = client.put(star, json={"favorite": flag}).json()
        assert response == {**saved, "data": {**saved["data"], "favorite": flag}}
    sign_in(client, user)
    unmarked = {**saved, "data": {**saved["data"], "favorite": False}}
    assert unmarked in client.get("/api/materials").json()
    assert client.put(star, json={"favorite": True}).json() == saved
    updated = client.put(
        f"/api/materials/{key}?revision=1", json={**body, "notes": "Shared", "favorite": False}
    ).json()
    assert updated["revision"] == 2
    assert not updated["data"]["favorite"]
    assert (
        client.put(f"/api/materials/{key}?revision=2", json={**body, "personal": True}).status_code
        == 409
    )
    sign_in(client, setup_data)
    assert {**updated, "data": {**updated["data"], "favorite": True}} in client.get(
        "/api/materials"
    ).json()


def test_monitor_cannot_change_stars_and_import_requires_boolean_scope(client):
    user = another_account(client, "monitor")
    response = client.post(
        "/api/materials/import",
        json={
            "version": 1,
            "presets": [
                {**preset("line"), "favorite": True},
                {**preset("cut"), "personal": "false"},
            ],
        },
    )
    assert response.status_code == 422
    assert len(client.get("/api/materials").json()) == 2
    entry = client.post("/api/materials", json=preset("cut")).json()
    url = "/api/materials/" + entry["id"] + "/favorite"
    assert client.put(url, json={"favorite": 1}).status_code == 422
    sign_in(client, user)
    assert entry in client.get("/api/materials").json()
    assert client.put(url, json={"favorite": True}).status_code == 403


def test_upgrade_retains_old_stars_per_account_and_cascades(tmp_path):
    db = sqlite3.connect(tmp_path / "state.sqlite")
    db.create_function("olp_digest", 1, digest)
    for f in sorted(MIGRATIONS.glob("*.sql"))[:5]:
        db.executescript(f.read_text())
    db.execute("PRAGMA user_version=5")
    for actor in ["a", "b"]:
        db.execute(
            """INSERT INTO users (id,name,password,role,language,theme)
            VALUES(?,?,'','operator','en','dark')""",
            (actor, actor),
        )
    for key in ["one", "two"]:
        payload = json.dumps({**preset("cut"), "favorite": key == "one"})
        db.execute(
            """INSERT INTO records (id,name,kind,data,owner,revision,updated)
            VALUES (?,?,'materials',?,'a',6,42)""",
            (key, key, payload),
        )
    db.commit()
    db.close()
    store = Store(tmp_path)
    try:
        for actor in ["a", "b"]:
            entry = library.get(store, actor, "one")
            assert entry["data"]["favorite"] and not entry["data"]["personal"]
            assert entry["revision"] == 6 and entry["updated"] == 42
            assert not library.get(store, actor, "two")["data"]["favorite"]
        library.bookmark(store, "a", "one", False)
        assert not library.get(store, "a", "one")["data"]["favorite"]
        assert library.get(store, "b", "one")["data"]["favorite"]
        library.delete(store, "a", "one", 6)
        assert not store.all("SELECT * FROM material_favorites")
    finally:
        store.close()


def test_import_review_is_non_mutating_and_limits_all_records(client):
    legacy = {
        **preset("line"),
        "status": "tested",
        "notes": "Reviewed on another installation",
        "personal": False,
    }
    batch = {"version": 1, "presets": [legacy, {**preset("cut"), "favorite": True}]}
    before = client.get("/api/status").json()["materialsRevision"]
    review = client.post("/api/materials/inspect", json=batch)
    assert review.status_code == 200
    line, cut = review.json()["presets"]
    assert line["status"] == "untested" and line["personal"] and line["notes"] == legacy["notes"]
    assert cut["personal"] and cut["favorite"]
    assert client.get("/api/status").json()["materialsRevision"] == before
    assert len(client.get("/api/materials").json()) == 2
    for url in ("/api/materials/inspect", "/api/materials/import"):
        bad = {**cut, "settings": {**cut["settings"], "speed": 1e5}}
        assert client.post(url, json={"version": 1, "presets": [line, bad]}).status_code == 400
        assert len(client.get("/api/materials").json()) == 2
    accepted = client.post("/api/materials/import", json=review.json()).json()
    assert len(accepted) == 2
    assert all(r["data"]["personal"] for r in accepted)


def test_custom_profile_change_requires_review_for_design_and_compiled_output(client):
    base = client.get("/api/status").json()["machine"]["profile"]
    row = client.post("/api/profiles", json={**base, "name": "Virtual bench"}).json()
    key = row["id"]
    url = "/api/profiles/" + key
    assert client.post(url + "/select").is_success
    material = preset("cut", key)
    material["settings"]["power"] = 7.5
    saved = client.post("/api/materials", json=material).json()
    bound = saved["data"]["settings"]
    assert bound["profileRevision"] == 1
    design = {
        "name": "Wood",
        "version": 1,
        "machineId": key,
        "objects": [
            {
                "id": "a",
                "kind": "rect",
                "layer": "l",
                "name": "Panel",
                "x": 1,
                "y": 1,
                "width": 20,
                "height": 10,
            }
        ],
        "layers": [
            {
                "name": "Outline",
                "id": "l",
                "process": "cut",
                "cut": bound,
                "engrave": preset("line", "")["settings"],
            }
        ],
    }
    artifact = client.post("/api/studio/generate", json={"project": design}).json()["file"]
    original = client.get("/api/files/" + artifact["id"] + "/download").content
    assert b"S75" in original
    assert client.post("/api/profiles/simulator/select").is_success
    changed = {**row["data"], "maxPower": 2000}
    assert client.put(url + "?revision=1", json=changed).is_success
    assert client.post(url + "/select").is_success
    for route, body in (
        ("/api/studio/preview", design),
        ("/api/studio/generate", {"project": design}),
        ("/api/materials", material),
        ("/api/materials/inspect", {"version": 1, "presets": [saved["data"]]}),
        ("/api/materials/import", {"version": 1, "presets": [saved["data"]]}),
    ):
        result = client.post(route, json=body)
        assert result.status_code == 409 and result.json()["code"] == "profileRecheck", result.text
    assert (
        client.post("/api/jobs", json={"file": artifact["id"]}).json()["code"] == "profileMismatch"
    )
    legacy = {**bound}
    del legacy["profileRevision"]
    design["layers"][0]["cut"] = legacy
    assert client.post("/api/studio/preview", json=design).status_code == 409
    updated = {**bound, "profileRevision": 2}
    recipe = "/api/materials/" + saved["id"] + "?revision=1"
    assert client.put(recipe, json=saved["data"]).status_code == 409
    assert client.put(recipe, json={**saved["data"], "settings": updated}).json()["revision"] == 2
    design["layers"][0]["cut"] = updated
    design["objects"][0]["override"] = bound
    assert client.post("/api/studio/preview", json=design).status_code == 409
    del design["objects"][0]["override"]
    result = client.post("/api/studio/generate", json={"project": design})
    assert result.status_code == 200
    assert result.json()["preview"]["maxPower"] == 150
    assert client.get("/api/files/" + artifact["id"] + "/download").content == original
    assert client.post("/api/profiles/simulator/select").is_success
    assert client.post(
        url + "/restore", json={"source": 1, "revision": 2, "confirm": True}
    ).is_success
    assert client.post(url + "/select").is_success
    # Even an exact restore does not revive an old approval or program binding.
    assert (
        client.post("/api/jobs", json={"file": artifact["id"]}).json()["code"]
        == "programProfileChanged"
    )


@pytest.mark.parametrize("value", [True, 0, -1, "1", 2.5])
def test_revision_is_a_positive_integer(client, value):
    entry = preset("line")
    entry["settings"]["profileRevision"] = value
    assert not client.post("/api/materials", json=entry).is_success


def test_no_revision_on_generic_preset_and_no_untested_import_claim(client):
    entry = preset("line", "")
    entry["settings"]["profileRevision"] = 1
    assert not client.post("/api/materials", json=entry).is_success
    del entry["settings"]["profileRevision"]
    entry.update(status="tested", notes="Imported from another setup")
    (item,) = client.post("/api/materials/import", json={"version": 1, "presets": [entry]}).json()
    assert item["data"]["status"] == "untested"


def test_observations_are_private_revision_bound_and_do_not_approve_recipes(client, setup_data):
    user = another_account(client)
    sign_in(client, user)
    saved = client.post("/api/materials", json={**preset("line"), "personal": True}).json()
    path = "/api/materials/" + saved["id"]
    url = path + "/tests"
    obs = {
        "profile": "simulator",
        "profileRevision": 1,
        "revision": 1,
        "cell": "A3",
        "note": "Inspect line",
    }
    assert client.post(url, json={**obs, "cell": "A11"}).status_code == 422
    assert client.post(url, json={**obs, "cell": "", "note": ""}).json()["code"] == "testResult"
    assert client.post(url, json={**obs, "profileRevision": 2}).status_code == 409
    assert client.post(url, json={**obs, "revision": 2}).status_code == 409
    assert client.post(url, json={**obs, "job": "a" * 32}).status_code == 404
    response = client.post(url, json=obs)
    assert response.is_success, response.text
    result = client.get(url).json()["items"][0]
    assert result["simulation"] and result["cell"] == "A3" and result["profileRevision"] == 1
    assert client.get(path + "/history").json()["current"] == saved
    assert client.put(path + "?revision=1", json={**saved["data"], "name": "Updated"}).is_success
    assert client.post(url, json=obs).status_code == 409
    assert client.get(url).json()["items"][0]["revision"] == 1
    sign_in(client, setup_data)
    assert client.get(url).status_code == 404
    assert client.post(url, json=obs).status_code == 404
    assert client.delete(url + "/" + result["id"]).status_code == 404
    sign_in(client, user)
    assert client.delete(url + "/" + result["id"]).is_success
    assert client.get(url).json()["items"] == []


def test_material_capture_reference_follows_image_retention(client):
    camera = client.post(
        "/api/cameras",
        json={
            "name": "Test",
            "provider": "chart",
            "enabled": True,
            "fps": 4,
            "width": 320,
            "height": 240,
        },
    ).json()
    photo = client.post("/api/cameras/" + camera["id"] + "/snapshot").json()
    row = client.post("/api/materials", json=preset("line")).json()
    url = "/api/materials/" + row["id"] + "/tests"
    body = {"profile": "simulator", "profileRevision": 1, "revision": 1, "capture": photo["id"]}
    reply = client.post(url, json=body)
    assert reply.is_success, reply.text
    assert client.get(url).json()["items"][0]["capture"] == photo["id"]
    assert client.delete("/api/captures/" + photo["id"]).is_success
    observation = client.get(url).json()["items"][0]
    assert observation["hasPhoto"] and observation["capture"] is None
    assert client.post(url, json=body).status_code == 404
