"""The byte-identical file is the only program scheduled after export review."""

import time

import pytest

PROGRAM = b"; LightBurn 1.4.00\n; GRBL device profile, current position\n; Bounds: X30 Y20 to X32 Y21\nG21 G91 G0 X2 Y3\nM4 S70\nG1 X2 F700\nG1 Y1\nM5\nM2\n"


def offer(client):
    row = client.post("/api/files", files={"file": ("trial.gc", PROGRAM)}).json()
    report = client.get("/api/files/" + row["id"] + "/preview").json()
    assert report["program"]["header"]["origin"] == "current"
    assert report["program"]["startDependent"]
    return {
        "file": row["id"],
        "preview": {k: report[k] for k in ("instance", "epoch", "revision")},
        "review": {"pinStart": True, "sValueMax": 1000},
    }


def queue(client, data):
    r = client.post("/api/jobs", json=data)
    assert r.status_code == 200, r.text
    return "/api/jobs/" + r.json()["id"]


def wait(client):
    end = time.monotonic() + 3
    while time.monotonic() < end:
        machine = client.get("/api/status").json()["machine"]
        if machine["state"] == "idle":
            return machine
        time.sleep(0.015)
    raise AssertionError("Simulator did not stop in time")


def move(client, observed, dx):
    cmd = observed(client, "jog", axis="X", delta=dx, speed=600)
    assert client.post("/api/machine/control", json=cmd).status_code == 200
    return wait(client)


def test_pinned_origin_is_a_precondition_without_auto_movement(client, observed):
    move(client, observed, 15)
    pending = queue(client, offer(client))
    review = client.get(pending).json()["metadata"]["review"]
    assert review == {
        "sValueMax": 1000,
        "placement": {
            "profile": "simulator",
            "revision": 1,
            "position": [15, 0, 0],
            "offset": [0, 0, 0],
        },
    }
    assert client.get(pending + "/preview").json()["markBounds"] == [17, 3, 19, 4]
    assert client.post("/api/machine/control", json=observed(client, "origin")).status_code == 200
    for result in (client.post(pending + "/preflight"), client.get(pending + "/preview")):
        assert result.status_code == 409 and result.json()["code"] == "exportPlacement"
    assert client.get(pending).json()["state"] == "queued"
    assert wait(client)["offset"] == [15, 0, 0]
    assert client.get(pending + "/download").content == PROGRAM


def test_keep_expected_pose_on_repeat_and_use_real_start_for_history(client, observed):
    pending = queue(client, offer(client))
    move(client, observed, 9)
    assert client.post(pending + "/preflight").json()["code"] == "exportPlacement"
    move(client, observed, -9)
    proof = client.post(pending + "/preflight").json()
    assert proof["preview"]["markBounds"] == [2, 3, 4, 4]
    start = client.post(pending + "/start", json={"present": True, "approval": proof["approval"]})
    assert start.status_code == 200
    wait(client)
    item = client.get(pending).json()
    assert item["state"] == "completed" and item["executed"] == item["total"]
    move(client, observed, 3)
    assert client.get(pending + "/preview").json()["markBounds"] == [2, 3, 4, 4]
    assert client.post(pending + "/repeat").json()["code"] == "exportPlacement"
    assert client.get(pending + "/download").content == PROGRAM
    assert client.post("/api/machine/control", json=observed(client, "home")).status_code == 200
    wait(client)
    repeat = client.post(pending + "/repeat").json()
    assert repeat["state"] == "queued"
    record = client.get("/api/jobs/" + repeat["id"]).json()["metadata"]
    assert record["review"] == item["metadata"]["review"]
    assert not {"position", "offset", "simulationRate"}.intersection(record)


def test_unpinned_exports_still_allow_new_origin_after_review(client, observed):
    req = offer(client)
    req["review"].pop("pinStart")
    pending = queue(client, req)
    move(client, observed, 8)
    check = client.post(pending + "/preflight").json()
    assert check["preview"]["markBounds"] == [10, 3, 12, 4]
    assert check["preview"]["program"]["header"]["bounds"] == [30, 20, 32, 21]
    assert client.get(pending + "/download").content == PROGRAM


def test_cannot_change_review_between_approval_and_start(client):
    job = queue(client, offer(client))
    proof = client.post(job + "/preflight").json()
    client.portal.call(
        client.app.state.service.db.execute,
        "UPDATE jobs SET metadata=json_remove(metadata,'$.review') WHERE id=?",
        job.split("/")[-1],
    )
    reply = client.post(job + "/start", json={"present": True, "approval": proof["approval"]})
    assert reply.status_code == 409 and reply.json()["code"] == "expired"
    assert client.get(job).json()["state"] == "queued"


@pytest.mark.parametrize("value", [0, -1, 65536, 1.5, True, "1000"])
def test_export_power_scale_is_a_positive_controller_integer(client, value):
    req = offer(client)
    req["review"]["sValueMax"] = value
    assert client.post("/api/jobs", json=req).status_code == 422


def test_mismatched_scale_or_stale_preview_cannot_add_job(client, observed):
    req = offer(client)
    result = client.post("/api/jobs", json={**req, "review": {"sValueMax": 255}})
    assert result.status_code == 409 and result.json()["code"] == "exportScale"
    result = client.post("/api/jobs", json={**req, "preview": None})
    assert result.status_code == 409 and result.json()["code"] == "exportPreview"
    move(client, observed, 5)
    result = client.post("/api/jobs", json=req)
    assert result.status_code == 409 and result.json()["code"] == "expired"
    assert client.get("/api/jobs").json()["stats"]["queued"] == 0


def test_pending_preview_uses_only_the_queued_profile(client):
    pending = queue(client, offer(client))
    clone = next(p for p in client.get("/api/profiles").json() if p["id"] == "simulator")
    other = client.post(
        "/api/profiles", json={**clone["data"], "name": "Other", "maxPower": 2000}
    ).json()
    assert client.post("/api/profiles/" + other["id"] + "/select").status_code == 200
    assert client.get(pending + "/preview").json()["code"] == "profileMismatch"
    assert client.post(pending + "/preflight").json()["code"] == "profileMismatch"


@pytest.mark.parametrize(
    ("extra", "expected"),
    [
        ([], "preview"),
        (["--simulate"], "simulated"),
        (["--s-value-max", "255", "--simulate"], "rejected"),
    ],
)
def test_command_line_uses_only_temporary_simulation(tmp_path, extra, expected):
    import json
    import os
    import subprocess
    import sys
    from pathlib import Path

    name = tmp_path / "PRIVATE-JOB.gc"
    name.write_bytes(PROGRAM)
    env = {**os.environ, "OLP_DATA": str(tmp_path / "unused"), "OLP_SERIAL_DIAGNOSTICS": "1"}
    script = Path(__file__).resolve().parents[2] / "scripts/check_export.py"
    run = subprocess.run(
        [sys.executable, "-I", str(script), *extra, str(name)],
        capture_output=True,
        env=env,
        cwd=tmp_path,
        timeout=20,
    )
    assert run.returncode == int(expected == "rejected"), run.stderr
    result = json.loads(run.stdout)
    assert result["status"] == expected and result["simulation"]
    assert result["profile"]["protocol"] == "simulator"
    assert result["program"]["header"]["origin"] == "current"
    assert b"PRIVATE-JOB" not in run.stdout + run.stderr
    assert list(tmp_path.iterdir()) == [name] and name.read_bytes() == PROGRAM
    if expected == "simulated":
        assert result["exactDownload"] and result["total"] == result["executed"]
    else:
        assert "executed" not in result
