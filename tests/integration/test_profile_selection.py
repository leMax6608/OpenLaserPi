"""A profile switch is an explicit choice, independent of USB identification."""

from concurrent.futures import ThreadPoolExecutor

import pytest
from openlaserpi.core import Problem

ENDPOINT = "/api/profiles/select-new"
PROFILE = {
    "version": 1,
    "name": "Workshop",
    "manufacturer": "Example",
    "model": "XY",
    "protocol": "grbl",
}


def at(client):
    status = client.get("/api/status").json()
    return dict(instance=status["instance"], epoch=status["machine"]["epoch"], profile=PROFILE)


def profiles(client):
    return client.get("/api/profiles").json()


def test_create_and_select_is_one_transition_without_probes(client, monkeypatch):
    stamp = at(client)

    def never(*args, **kwargs):
        pytest.fail("Activation must not open or inspect any USB device")

    monkeypatch.setattr("openlaserpi.api.machine.ports", never)
    monkeypatch.setattr("openlaserpi.machine.diagnostics.Diagnostics.begin", never)
    monkeypatch.setattr("openlaserpi.transport.local.attach", never)
    result = client.post(ENDPOINT, json=stamp)
    assert result.status_code == 200
    machine = result.json()["machine"]
    assert machine["state"] == "disconnected" and not machine["connected"]
    assert machine["profile"]["name"] == PROFILE["name"]
    assert machine["profile"]["maxFeed"] is None
    assert {row["id"] for row in profiles(client)} == {"simulator", machine["profileId"]}
    assert (
        client.portal.call(client.app.state.service.db.setting, "profile") == machine["profileId"]
    )
    assert client.post(ENDPOINT, json=stamp).json()["code"] == "changedState"
    assert len(profiles(client)) == 2


def test_repeated_or_competing_submissions_never_make_a_spare_copy(client):
    stamp = at(client)

    def submit(name):
        return client.post(ENDPOINT, json={**stamp, "profile": {**PROFILE, "name": name}})

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(submit, ("Left", "Right")))
    assert sorted(result.status_code for result in results) == [200, 409]
    assert len(profiles(client)) == 2


def test_selection_rolls_back_storage_failure_before_changing_machine(client, monkeypatch):
    stamp = at(client)
    db = client.app.state.service.db
    audit = db.audit

    def fail(actor, event, *args):
        if event == "profile.select":
            raise Problem("storage", 413)
        audit(actor, event, *args)

    monkeypatch.setattr(db, "audit", fail)
    assert client.post(ENDPOINT, json=stamp).status_code == 413
    assert at(client) == stamp and len(profiles(client)) == 1
    assert client.portal.call(db.setting, "profile") == "simulator"


def test_reject_fault_and_wrong_instance_before_creating_profile(client):
    assert client.post(ENDPOINT, json={**at(client), "instance": "f" * 32}).status_code == 409
    assert client.post("/api/machine/inject", json={"kind": "alarm"}).is_success
    assert client.post(ENDPOINT, json=at(client)).status_code == 409
    assert len(profiles(client)) == 1


@pytest.mark.parametrize("role", ["monitor", "operator"])
def test_profile_creation_and_activation_require_an_admin_session(client, role):
    credentials = {"name": role, "password": "test"}
    assert client.post("/api/users", json={**credentials, "role": role}).is_success
    assert client.post("/api/logout").is_success
    assert client.post("/api/login", json=credentials).is_success
    assert client.post(ENDPOINT, json=at(client)).status_code == 403
    assert len(profiles(client)) == 1


def new_laser(client):
    machine = client.post(ENDPOINT, json=at(client)).json()["machine"]
    return "/api/profiles/" + machine["profileId"] + "/selected?revision=1"


def test_revise_selected_laser_in_place_preserves_history_and_never_opens_usb(client, monkeypatch):
    url = new_laser(client)
    stamp = at(client)

    def never(*args, **kwargs):
        pytest.fail("A disconnected profile update must not use a transport")

    monkeypatch.setattr("openlaserpi.api.machine.ports", never)
    monkeypatch.setattr("openlaserpi.transport.local.attach", never)
    monkeypatch.setattr("openlaserpi.machine.diagnostics.Diagnostics.begin", never)
    profile = {**PROFILE, "port": "/dev/serial/by-id/test", "width": 201.5}
    response = client.put(url, json={**stamp, "profile": profile})
    assert response.status_code == 200
    updated = response.json()["machine"]
    assert updated["revision"] == 2
    assert not updated["profileBuiltin"]
    assert updated["profile"]["width"] == 201.5
    assert updated["epoch"] > stamp["epoch"]
    assert updated["state"] == "disconnected" and not updated["connected"]
    assert client.put(url, json=stamp).status_code == 409
    assert client.put(url, json=at(client)).status_code == 409
    assert len(profiles(client)) == 2
    history = client.get("/api/profiles/" + updated["profileId"] + "/history").json()
    assert history["current"]["revision"] == 2
    assert history["previous"][0]["revision"] == 1


def test_revising_selected_profile_is_strictly_scoped(client):
    sim = client.get("/api/status").json()["machine"]
    assert sim["profileBuiltin"]
    assert (
        client.put("/api/profiles/simulator/selected?revision=1", json=at(client)).status_code
        == 409
    )
    url = new_laser(client)
    stamp = at(client)
    assert client.put(url, json={**stamp, "profile": sim["profile"]}).status_code == 409
    assert client.put(url, json={**stamp, "instance": "a" * 32}).status_code == 409
    assert client.post("/api/profiles/simulator/select").is_success
    assert client.put(url, json=at(client)).status_code == 409
    assert client.put(url, json=stamp).status_code == 409
    assert all(row["revision"] == 1 for row in profiles(client))


def test_edit_while_inspecting_is_rejected(client, monkeypatch):
    url = new_laser(client)
    stamp = at(client)
    owner = client.app.state.service.machine
    monkeypatch.setattr(type(owner.diagnostics), "busy", property(lambda self: True))
    assert client.put(url, json=stamp).status_code == 409
    assert owner.epoch == stamp["epoch"] and owner.revision == 1


def test_selected_edit_failed_audit_keeps_previous_version_and_epoch(client, monkeypatch):
    url = new_laser(client)
    stamp = at(client)
    db = client.app.state.service.db
    audit = db.audit

    def fail(actor, event, *args):
        if event == "profile.edit":
            raise Problem("storage", 413)
        audit(actor, event, *args)

    monkeypatch.setattr(db, "audit", fail)
    assert (
        client.put(url, json={**stamp, "profile": {**PROFILE, "name": "After"}}).status_code == 413
    )
    assert at(client) == stamp
    assert all(row["revision"] == 1 for row in profiles(client))
