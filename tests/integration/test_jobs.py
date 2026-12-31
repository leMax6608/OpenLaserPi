import json
import secrets
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from openlaserpi.database.store import Store
from openlaserpi.jobs.catalog import Search, board, comparison

SIMPLE = b"G21 G90\nM5\nG0 X2 Y2\nM4 S200\nG1 X12 F1200\nM5\n"
SLOW = b"G21 G90\nG0 X5 Y5\nM4 S100\nG1 X250 F120\nM5\n"


def upload(client, data=SIMPLE, name="test.gcode", folder=""):
    response = client.post("/api/files", files={"file": (name, data)}, data={"folder": folder})
    assert response.status_code == 200, response.text
    return response.json()


def queue(client, file):
    res = client.post("/api/jobs", json={"file": file["id"], "material": "Test only"})
    assert res.status_code == 200, res.text
    return "/api/jobs/" + res.json()["id"]


def check_job(client, route):
    response = client.post(route + "/preflight")
    assert response.status_code == 200, response.text
    return {"approval": response.json()["approval"], "present": True}


def wait_for(client, route, state):
    deadline = time.monotonic() + 3
    while time.monotonic() < deadline:
        row = client.get(route).json()
        if row.get("state") == state:
            return row
        time.sleep(0.025)
    raise AssertionError(row)


def test_preparing_from_a_preview_requires_the_same_machine_state(client):
    file = upload(client)
    job = queue(client, file)
    snap = client.get("/api/status").json()
    origin = {"instance": snap["instance"], "epoch": snap["machine"]["epoch"]}
    endpoint = job + "/preflight"
    for change in ({"instance": "f" * 32}, {"epoch": origin["epoch"] + 1}):
        stale = client.post(endpoint, json={**origin, **change})
        assert stale.status_code == 409 and stale.json()["code"] == "changedState"
    assert client.post(endpoint, json={"instance": origin["instance"]}).is_error
    response = client.post(endpoint, json=origin)
    assert response.status_code == 200 and response.json()["approval"]
    assert client.get(job).json()["state"] == "queued"
    assert client.get("/api/status").json()["machine"]["state"] == "idle"
    assert client.post("/api/profiles/simulator/select").status_code == 200
    assert client.post(endpoint, json=origin).status_code == 409
    assert (
        client.post(
            job + "/start", json={"approval": response.json()["approval"], "present": True}
        ).status_code
        == 409
    )
    # Fresh explicit review of the same queue entry is still possible.
    check_job(client, job)
    assert client.get("/api/jobs").json()["stats"]["queued"] == 1


def test_lifecycle_and_immutable_history(client):
    f = upload(client)
    first = queue(client, f)
    second = queue(client, f)
    proof = check_job(client, first)
    assert client.post(first + "/start", json={**proof, "present": False}).status_code == 400
    assert client.post(first + "/start", json=proof).status_code == 200
    assert client.post(first + "/start", json=proof).status_code == 409
    final = wait_for(client, first, "completed")
    assert final["executed"] == final["accepted"] == final["sent"] == final["total"] == 6
    assert final["duration"] > 0
    assert client.get(second).json()["state"] == "queued"
    assert client.get("/api/jobs").json()["stats"]["completed"] == 1
    assert client.delete("/api/files/" + f["id"]).status_code == 200
    assert client.get(first + "/download").content == SIMPLE
    assert client.get(first + "/preview").json()["markBounds"] == [2, 2, 12, 2]
    clone = client.post(first + "/repeat").json()
    assert clone["state"] == "queued" and clone["id"] != final["id"]
    assert client.get("/api/status").json()["machine"]["job"] is None
    assert client.delete(second).status_code == 200


def test_pausing_blocks_other_clients_and_requires_resume(client, observed):
    job = queue(client, upload(client, SLOW))
    first = check_job(client, job)
    second = check_job(client, job)

    def start(body):
        return client.post(job + "/start", json=body).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(start, [first, second])) == [200, 409]
    route = "/api/machine/control"
    assert client.post(route, json={"action": "pause"}).status_code == 200
    assert client.get(job).json()["state"] == "paused"
    assert client.post(route, json={"action": "jog", "delta": 3}).status_code == 409
    assert client.post(route, json=observed(client, "resume")).status_code == 200
    assert client.get(job).json()["state"] == "running"
    assert client.post(route, json={"action": "abort"}).status_code == 200
    assert client.get(job).json()["state"] == "aborted"
    assert client.post(route, json={"action": "resume"}).status_code == 409


@pytest.mark.usefixtures("example_profiles")
def test_invalidate_after_origin_profile_rename_and_tamper(client, tmp_path, observed):
    file = upload(client)
    job = queue(client, file)
    route = "/api/files/" + file["id"]
    proof = check_job(client, job)
    assert client.post("/api/machine/control", json=observed(client, "origin")).status_code == 200
    assert client.post(job + "/start", json=proof).json()["code"] == "expired"
    proof = check_job(client, job)
    assert client.put(route, json={"name": "new.gcode"}).status_code == 200
    assert client.post(job + "/start", json=proof).json()["code"] == "expired"
    proof = check_job(client, job)
    assert client.post("/api/profiles/grbl/select").status_code == 200
    assert client.post(job + "/start", json=proof).status_code == 409
    assert client.post("/api/profiles/simulator/select").status_code == 200
    proof = check_job(client, job)
    (tmp_path / "blobs" / file["hash"]).write_bytes(b"invalid")
    assert client.post(job + "/start", json=proof).json()["code"] == "integrity"
    assert client.get(job).json()["state"] == "queued"


def test_expiry_and_other_operator(client):
    job = queue(client, upload(client))
    proof = check_job(client, job)
    access = client.app.state.service.jobs.approvals
    from dataclasses import replace

    key = proof["approval"]
    access[key] = replace(access[key], stamp=time.monotonic() - 125)
    assert client.post(job + "/start", json=proof).json()["code"] == "expired"
    proof = check_job(client, job)
    account = {"name": "op2", "password": secrets.token_urlsafe(16)}
    client.post("/api/users", json={**account, "role": "operator"})
    assert client.post("/api/login", json=account).status_code == 200
    assert client.post(job + "/start", json=proof).json()["code"] == "expired"


def test_frame_uses_zero_and_forces_fresh_approval(client):
    key = queue(client, upload(client))
    approval = check_job(client, key)
    assert client.post(key + "/frame", json=approval).status_code == 200
    deadline = time.monotonic() + 1
    while time.monotonic() < deadline:
        m = client.get("/api/status").json()["machine"]
        assert m["pwm"] == 0
        if not m["job"]:
            break
        time.sleep(0.01)
    assert m["position"] == [2, 2, 0]
    assert client.post(key + "/start", json=approval).status_code == 409
    assert client.get(key).json()["state"] == "queued"


@pytest.mark.parametrize(
    "event", ["alarm", "linkLost", "reset", "controllerError", "badFrame", "stall"]
)
def test_failed_job_never_resumes(client, event):
    job = queue(client, upload(client, SLOW))
    assert client.post(job + "/start", json=check_job(client, job)).status_code == 200
    client.post("/api/machine/inject", json={"kind": event})
    record = wait_for(client, job, "failed")
    assert record["error"] == ("timeout" if event == "stall" else event)
    assert client.post("/api/machine/control", json={"action": "resume"}).status_code == 409


@pytest.mark.parametrize(
    "data,code",
    [
        (b"G21G90\nG0 X900\n", "bounds"),
        (b"G90\nG0 X1", "missingMode"),
        (b"G21 G90\n$X\nG0 X1", "syntax"),
        (b"G0 X1 G21 G90\nM4\n", "unsafeEnd"),
    ],
)
def test_bad_program_not_approved(client, data, code):
    job = queue(client, upload(client, data))
    result = client.post(job + "/preflight")
    assert result.status_code == 400
    assert result.json()["code"] == code
    assert result.json()["line"] >= 1
    assert client.get(job).json()["error"] == code


def test_file_management(client):
    assert client.post("/api/folders", json={"name": "Demo"}).status_code == 200
    f = upload(client, folder="Demo")
    route = "/api/files/" + f["id"]
    assert client.delete("/api/folders", params={"name": "Demo"}).status_code == 409
    assert client.get(route + "/download").content == SIMPLE
    assert client.get(route + "/preview").json()["maxPower"] == 200
    dupe = client.put(route, json={"duplicate": True, "name": "clone.gcode"}).json()
    assert dupe["id"] != f["id"] and dupe["hash"] == f["hash"]
    assert client.put(route, json={"name": "x.svg"}).status_code == 400
    assert client.put(route, json={"name": "move.gcode", "folder": ""}).status_code == 200
    assert client.delete("/api/folders", params={"name": "Demo"}).status_code == 200
    listing = client.get("/api/files").json()
    assert len(listing["files"]) == 2 and listing["usage"] == len(SIMPLE)


def test_hostile_uploads(client):
    cases = [
        ("../run.nc", SIMPLE),
        ("a\\bad.nc", SIMPLE),
        ("test.gcode", b"\x00"),
        ("test.zip", b"PK"),
        ("test.svg", b"<svg><script>alert()</script></svg>"),
        ("test.svg", b'<svg><path onclick="go()"/></svg>'),
        ("test.svg", b'<svg><image href="https://invalid"/></svg>'),
        ("test.svg", b'<!DOCTYPE svg [<!ENTITY a "a">]><svg>&a;</svg>'),
        ("test.png", b"not an image"),
        ("test.bmp", b"GIF89a"),
        ("test.dxf", b"not a DXF"),
    ]
    for name, payload in cases:
        res = client.post("/api/files", files={"file": (name, payload)})
        assert res.status_code == 400, (name, res.text)
    assert not client.get("/api/files").json()["files"]
    r = client.post("/api/files", headers={"Content-Length": "50000000"}, content=b"x")
    assert r.status_code == 413


def test_crash_reconciliation(tmp_path: Path):
    db = Store(tmp_path)
    for state in ("running", "paused", "aborting", "queued"):
        db.execute(
            """INSERT INTO jobs(id,name,file_id,hash,instructions,profile,metadata,state,created,owner)
            VALUES(?, 'test','f','h','h','{}','{}',?,1,'me')""",
            state,
            state,
        )
    db.close()
    db = Store(tmp_path)
    assert (
        db.get("SELECT count(*) n FROM jobs WHERE state='interrupted' AND error='restart'")["n"]
        == 3
    )
    assert db.get("SELECT state FROM jobs WHERE id='queued'")["state"] == "queued"
    db.close()


def test_same_user_cannot_reuse_preflight_after_new_login(client, setup_data):
    job = queue(client, upload(client))
    proof = check_job(client, job)
    assert (
        client.post(
            "/api/login", json={"name": setup_data["name"], "password": setup_data["password"]}
        ).status_code
        == 200
    )
    assert client.post(job + "/start", json=proof).json()["code"] == "expired"
    assert client.get(job).json()["state"] == "queued"


def test_recheck_credentials_during_preparation(client):
    job = queue(client, upload(client))
    proof = check_job(client, job)
    svc = client.app.state.service

    async def revoke(key):
        svc.db.execute("DELETE FROM credentials")

    svc.jobs.before_start = revoke
    assert client.post(job + "/start", json=proof).status_code == 401
    assert svc.machine.run is None
    assert svc.machine.state == "idle"


def test_explicit_presence_is_boolean(client):
    job = queue(client, upload(client))
    proof = check_job(client, job)
    assert client.post(job + "/start", json={**proof, "present": "yes"}).status_code == 422
    assert client.get(job).json()["state"] == "queued"


def test_stale_resume_can_never_resume_a_new_hold(client, observed):
    route = "/api/machine/control"
    job = queue(client, upload(client, SLOW))
    assert client.post(job + "/start", json=check_job(client, job)).is_success
    assert client.post(route, json={"action": "pause"}).is_success
    resume = observed(client, "resume")
    assert client.post(route, json={"action": "resume"}).json()["code"] == "changedState"
    assert client.post(route, json={**resume, "instance": "previous"}).status_code == 409
    assert client.post(route, json=resume).is_success
    assert client.post(route, json={"action": "pause"}).is_success
    assert client.post(route, json=resume).json()["code"] == "changedState"
    assert client.get(job).json()["state"] == "paused"
    assert client.post(route, json={**resume, "action": "abort"}).is_success
    assert client.get(job).json()["state"] == "aborted"


def test_repeat_preview_uses_new_pose(client, observed):
    job = queue(client, upload(client))
    assert client.post(job + "/start", json=check_job(client, job)).is_success
    original = wait_for(client, job, "completed")
    assert original["metadata"]["position"] == [0, 0, 0]
    assert client.post("/api/machine/control", json=observed(client, "origin")).is_success
    second = "/api/jobs/" + client.post(job + "/repeat").json()["id"]
    metadata = client.get(second).json()["metadata"]
    assert "offset" not in metadata and "position" not in metadata
    assert metadata["repeat"] == original["id"]
    assert client.get(second + "/preview").json()["markBounds"] == [14, 4, 24, 4]
    assert client.get(job + "/preview").json()["markBounds"] == [2, 2, 12, 2]


@pytest.mark.parametrize("command", ["pause", "abort"])
def test_audit_failure_cannot_prevent_software_stop(client, monkeypatch, command):
    import sqlite3

    from openlaserpi.controllers.grbl import HOLD, RESET

    job = queue(client, upload(client, SLOW))
    assert client.post(job + "/start", json=check_job(client, job)).is_success
    svc = client.app.state.service
    wire = svc.machine.wire

    def audit(actor, action, *args):
        if action.startswith("control."):
            assert HOLD in wire.tx
        raise sqlite3.OperationalError("Write failed")

    with monkeypatch.context() as patch:
        patch.setattr(svc.db, "audit", audit)
        r = client.post("/api/machine/control", json={"action": command})
        assert r.status_code == 503 and r.json()["code"] == "historyUnavailable"
    assert wire.active is None and wire.pwm == 0 and list(wire.tx)[-2:] == [HOLD, RESET]
    assert svc.machine.fault == "historyUnavailable"
    assert svc.machine.run is None
    assert client.post("/api/machine/control", json={"action": "recover"}).status_code == 503
    assert client.get(job).json()["state"] != "completed"


@pytest.mark.parametrize(
    ("code", "reason"),
    [
        (b"G1 X3 F80\nM3 S20\nG1 X4", "stationaryPower"),
        (b"G0 X3\nG1.000000000000001 X4 F80", "precision"),
        (b"G0 X30 Y20\nG2 X30.0002 F80 I-10", "arc"),
    ],
)
def test_unrepresentable_program_cannot_obtain_authorization(client, code, reason):
    entry = upload(client, b"G90 G21\n" + code + b"\nM5")
    for result in (
        client.get("/api/files/" + entry["id"] + "/preview"),
        client.post(queue(client, entry) + "/preflight"),
    ):
        assert result.status_code == 400
        assert result.json() == {"code": reason, "line": 3}
    assert not client.app.state.service.jobs.approvals
    assert not client.app.state.service.machine.wire.tx


def _stamp(client):
    status = client.get("/api/status").json()
    return {"instance": status["instance"], "epoch": status["machine"]["epoch"]}


def test_quick_repeat_checks_current_origin_and_program_without_reusing_approval(client):
    original = upload(client, b"G21 G91\nM5 S0\nG0 X4 Y1\n")
    first = queue(client, original)
    then = _stamp(client)
    proof = check_job(client, first)
    assert client.post(first + "/start", json=proof).is_success
    final = wait_for(client, first, "completed")
    assert client.delete("/api/files/" + original["id"]).is_success
    # History may outlive the upload. A second review uses its archived bytes.
    now = _stamp(client)
    for wrong in (then, {**now, "instance": "f" * 32}, {**now, "epoch": now["epoch"] + 1}):
        stale = client.post(first + "/repeat", json=wrong)
        assert stale.status_code == 409 and stale.json()["code"] == "changedState"
    for malformed in ({"epoch": 1}, {**now, "epoch": False}, {**now, "present": True}):
        assert client.post(first + "/repeat", json=malformed).is_error
    assert client.get("/api/jobs").json()["stats"]["queued"] == 0
    repeated = client.post(first + "/repeat", json=now).json()
    second = "/api/jobs/" + repeated["id"]
    assert repeated["hash"] == final["hash"] and repeated["state"] == "queued"
    assert client.post(second + "/repeat", json=now).status_code == 409
    assert client.post(second + "/start", json=proof).status_code == 409
    assert client.get(second).json()["metadata"]["repeat"] == final["id"]
    report = client.post(second + "/preflight", json=now).json()
    assert report["approval"] != proof["approval"]
    assert report["preview"]["position"][:2] == [4, 1]
    assert client.get(first + "/preview").json()["position"][:2] == [0, 0]
    assert client.get("/api/status").json()["machine"]["job"] is None
    assert client.get("/api/jobs").json()["stats"]["queued"] == 1


def test_quick_repeat_refuses_another_profile_or_alarm_before_adding_any_job(client):
    first = queue(client, upload(client))
    assert client.post(first + "/start", json=check_job(client, first)).is_success
    wait_for(client, first, "completed")
    profile = client.get("/api/status").json()["machine"]["profile"]
    other = client.post("/api/profiles", json={**profile, "name": "Second simulator"}).json()
    assert client.post("/api/profiles/" + other["id"] + "/select").is_success
    mismatch = client.post(first + "/repeat", json=_stamp(client))
    assert mismatch.is_error and mismatch.json()["code"] == "profileMismatch"
    assert client.post("/api/profiles/simulator/select").is_success
    assert client.post("/api/machine/inject", json={"kind": "alarm"}).is_success
    assert client.post(first + "/repeat", json=_stamp(client)).is_error
    assert client.get("/api/jobs").json()["stats"]["queued"] == 0


def frame_request(client, key):
    proof = client.post(key + "/preflight").json()
    request = {"approval": proof["approval"], "present": True}
    result = client.post(key + "/frame", json=request)
    assert result.status_code == 200, result.text
    assert result.json()["machine"]["job"]["frameRef"] == proof["frameRef"]
    assert proof["approval"] not in result.text
    return proof


def recheck_request(client, reference):
    status = client.get("/api/status").json()
    return dict(instance=status["instance"], epoch=status["machine"]["epoch"], afterFrame=reference)


def finish_frame(client, proof):
    deadline = time.monotonic() + 3
    while time.monotonic() < deadline:
        now = client.get("/api/status").json()["machine"]
        assert now["pwm"] == 0
        if not now["job"]:
            assert now["state"] == "idle"
            assert now["completedFrame"] == proof["frameRef"]
            return recheck_request(client, proof["frameRef"])
        assert now["completedFrame"] is None
        time.sleep(0.01)
    raise AssertionError("frame did not finish")


def test_only_the_completed_frame_has_one_followup_and_no_start(client):
    asset = upload(client)
    key, other = queue(client, asset), queue(client, asset)
    proof = frame_request(client, key)
    assert proof["canRecheck"] and proof["frameRef"] != proof["approval"]
    after = finish_frame(client, proof)
    review = key + "/preflight"
    assert client.post(other + "/preflight", json=after).status_code == 409
    assert client.post(review, json={**after, "afterFrame": "f" * 32}).status_code == 409
    assert client.post(review, json={**after, "epoch": 0}).status_code == 409
    assert client.post(review, json={**after, "afterFrame": "XX"}).status_code == 422
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: client.post(review, json=after), range(2)))
    assert sorted(r.status_code for r in results) == [200, 409]
    fresh = next(r for r in results if r.status_code == 200).json()
    assert fresh["approval"] != proof["approval"] and fresh["frameRef"] != proof["frameRef"]
    assert fresh["preview"]["position"] == [2, 2, 0]
    assert fresh["preview"]["frameBounds"] == proof["preview"]["frameBounds"]
    assert (
        client.post(
            key + "/start", json={"approval": fresh["approval"], "present": False}
        ).status_code
        != 200
    )
    assert (
        client.post(
            key + "/start", json={"approval": proof["frameRef"], "present": True}
        ).status_code
        == 409
    )
    assert client.get(key).json()["state"] == "queued"
    assert client.get(other).json()["state"] == "queued"


def test_an_aborted_frame_cannot_be_followed_and_cannot_be_dequeued_in_motion(client):
    key = queue(client, upload(client, SLOW))
    proof = frame_request(client, key)
    inspection = key + "/preflight"
    assert client.delete(key).status_code == 409
    assert (
        client.post(inspection, json=recheck_request(client, proof["frameRef"])).status_code == 409
    )
    assert client.post("/api/machine/control", json={"action": "abort"}).status_code == 200
    assert client.get("/api/status").json()["machine"]["completedFrame"] is None
    assert (
        client.post(inspection, json=recheck_request(client, proof["frameRef"])).status_code == 409
    )
    assert client.get(key).json()["state"] == "queued"
    assert client.delete(key).status_code == 200


@pytest.mark.parametrize("change", ["pose", "file", "session", "secondFrame"])
def test_frame_inspection_bound_to_unchanged_source_session_and_machine(client, observed, change):
    file = upload(client)
    key = queue(client, file)
    proof = frame_request(client, key)
    finish_frame(client, proof)
    if change == "pose":
        assert (
            client.post("/api/machine/control", json=observed(client, "origin")).status_code == 200
        )
        assert client.get("/api/status").json()["machine"]["completedFrame"] is None
    elif change == "file":
        assert client.put("/api/files/" + file["id"], json={"name": "new.gcode"}).status_code == 200
    elif change == "secondFrame":
        finish_frame(client, frame_request(client, key))
    else:
        account = {"name": "op2", "password": secrets.token_urlsafe(16)}
        client.post("/api/users", json={**account, "role": "operator"})
        assert client.post("/api/login", json=account).status_code == 200
    assert (
        client.post(key + "/preflight", json=recheck_request(client, proof["frameRef"])).status_code
        == 409
    )
    assert client.get(key).json()["state"] == "queued"


@pytest.mark.parametrize("pin", [True, False])
def test_position_dependent_programs_require_explicit_inspection_after_framing(client, pin):
    content = SIMPLE if pin else b"G21 G91\nM5\nG0 X2 Y2\nM4 S200\nG1 X12 F1200\nM5\n"
    file = upload(client, content)
    if pin:
        info = client.get("/api/files/" + file["id"] + "/preview").json()
        stamp = {k: info[k] for k in ("instance", "epoch", "revision")}
        row = client.post(
            "/api/jobs", json={"file": file["id"], "preview": stamp, "review": {"pinStart": True}}
        )
        assert row.status_code == 200, row.text
        key = "/api/jobs/" + row.json()["id"]
    else:
        key = queue(client, file)
    proof = frame_request(client, key)
    assert not proof["canRecheck"]
    after = finish_frame(client, proof)
    assert client.post(key + "/preflight", json=after).status_code == 409
    assert client.get(key).json()["state"] == "queued"


def test_board_search_filters_before_pagination_without_returning_the_design(client):
    upload_a = upload(client, name="triangle.gcode")
    upload_b = upload(client, name="star.gcode")
    route = queue(client, upload_b)
    for name in ("Prüfung 1", "Prüfung 2"):
        data = {"file": upload_a["id"], "material": "Buche 4 mm", "project": name}
        result = client.post("/api/jobs", json=data)
        assert result.is_success
    query = {"text": "4 PRU\u0308Fung triangle", "state": "queued"}
    before = client.get("/api/status").json()["catalogRevision"]
    board = client.post("/api/jobs/search", json=query).json()
    assert board["stats"]["queued"] == 2 and not board["items"]
    assert [r["project"] for r in board["queue"]] == ["Prüfung 2", "Prüfung 1"]
    assert all(r["machine"] and "metadata" not in r and "profile" not in r for r in board["queue"])
    assert client.post("/api/jobs/search", json={"text": "%"}).json()["stats"]["total"] == 0
    assert client.get("/api/status").json()["catalogRevision"] == before
    assert client.post("/api/jobs/search", json={"state": "unsafe"}).status_code >= 400
    assert client.post("/api/jobs/search", json={"limit": 101}).status_code >= 400
    assert client.post(route + "/start", json=check_job(client, route)).is_success
    wait_for(client, route, "completed")
    report = client.get("/api/jobs?view=board&limit=1").json()
    assert len(report["queue"]) == 2 and report["stats"]["history"] == 1
    assert [r["name"] for r in report["items"]] == ["star.gcode"]
    end = client.post(
        "/api/jobs/search", json={"text": "star", "state": "completed", "offset": 1}
    ).json()
    assert not end["items"] and not end["queue"] and end["stats"]["history"] == 1


def test_time_ranges_and_historical_profile_are_applied_before_paging(tmp_path):
    store = Store(tmp_path)
    path = tmp_path / "state.sqlite"
    for i, (state, time_, seconds, profile_id, revision, protocol, rate, material) in enumerate(
        (
            ("queued", 100, 0, "lab", 1, "simulator", 40, "Maple"),
            ("completed", 101, 3, "lab", 1, "simulator", 40, "Maple"),
            ("completed", 102, 7, "lab", 1, "simulator", 40, "Maple"),
            ("aborted", 103, 10, "lab", 1, "simulator", 40, "Maple"),
            ("completed", 104, 4, "lab", 1, "grbl", None, "Maple"),
            ("completed", 105, 8, "lab", 1, "simulator", 50, "Maple"),
            ("completed", 106, 20, "lab", 2, "simulator", 40, "Maple"),
            ("completed", 107, 21, "other", 1, "simulator", 40, "Maple"),
            ("completed", 108, 22, "lab", 1, "simulator", 40, "Oak"),
        )
    ):
        profile = json.dumps(
            {
                "id": profile_id,
                "revision": revision,
                "data": {"protocol": protocol, "name": profile_id},
            }
        )
        meta = json.dumps(
            {
                "simulationRate": rate,
                "material": material,
                "position": [i, 2, 0],
                "offset": [0, 0, 0],
            }
            if i
            else {"material": material, "repeat": "1"}
        )
        store.execute(
            """INSERT INTO jobs(id,name,file_id,hash,instructions,profile,metadata,state,created,owner,started,finished,duration)
            VALUES(?, 'part','f','h','h',?,?,?,?, 'user',1,5,?)""",
            str(i),
            profile,
            meta,
            state,
            time_,
            seconds,
        )
    store.close()
    search = Search(
        text="maple",
        state="completed",
        profileId="lab",
        createdFrom=102,
        createdBefore=107,
        limit=1,
        offset=1,
    )
    data = json.loads(board(path, search))
    assert data["stats"]["total"] == 4 and data["items"][0]["id"] == "5"
    assert len(data["profiles"]) == 2 and not data["queue"]
    result = comparison(path, "0", 40)
    assert result["median"] == 5 and result["samples"] == 2
    assert result["previous"]["position"] == [1, 2, 0]
    assert result["previous"]["sameProfile"] and result["previous"]["sameMaterial"]
    assert comparison(path, "4", 40)["samples"] == 0


def test_comparison_endpoint_and_invalid_dates(client):
    job = queue(client, upload(client))
    result = client.get(job + "/comparison").json()
    assert result["simulation"] and not result["samples"] and result["median"] is None
    assert (
        client.post("/api/jobs/search", json={"createdFrom": 10, "createdBefore": 9}).status_code
        >= 400
    )
    assert client.post("/api/jobs/search", json={"createdFrom": True}).status_code >= 400
    assert client.get("/api/jobs/missing/comparison").status_code == 404
