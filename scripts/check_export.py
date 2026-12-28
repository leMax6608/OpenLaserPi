"""Exercise file exchange on a temporary, in-process virtual 400 mm machine.

Only the explicit --simulate flag runs the virtual job. There is deliberately
no device, URL, config directory, credential, serial or network argument.
"""

import argparse
import json
import secrets
import tempfile
import time
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient
from openlaserpi.core import Config, Problem, check, digest
from openlaserpi.main import create_app

MAX_BYTES = 8 * 1024**2
REPORT = ("program", "bounds", "markBounds", "position", "offset", "total", "seconds")
TIME_LIMIT = 90


def read_file(source: Path) -> bytes:
    check(source.is_file() and source.suffix.lower() in {".gc", ".nc", ".gcode"}, "invalid")
    with source.open("rb") as stream:
        raw = stream.read(MAX_BYTES + 1)
    check(len(raw) <= MAX_BYTES, "tooLarge")
    return raw


def response(reply) -> dict[str, Any]:
    data = reply.json()
    if reply.status_code != 200:
        raise Problem(
            data["code"], reply.status_code, **({"line": data["line"]} if "line" in data else {})
        )
    return data


def run(
    client: TestClient, raw: bytes, simulate: bool, maximum: int | None, summary: dict[str, Any]
) -> None:
    response(
        client.post(
            "/api/setup",
            json={
                "name": "Local",
                "password": secrets.token_urlsafe(24),
                "language": "en",
                "mode": "simulation",
                "profile": "simulator",
                "safety": True,
            },
        )
    )
    machine = response(client.get("/api/status"))["machine"]
    check(machine["simulation"] and machine["profile"]["protocol"] == "simulator", "physicalLocked")
    profile = machine["profile"]
    summary["profile"] = {
        key: profile[key] for key in ("width", "height", "maxFeed", "maxPower", "protocol")
    }
    row = response(client.post("/api/files", files={"file": ("sample.gc", raw)}))
    check(row["hash"] == summary["sha256"], "integrity")
    preview = response(client.get("/api/files/" + row["id"] + "/preview"))
    summary.update({key: preview[key] for key in REPORT})
    check(maximum is None or maximum == profile["maxPower"], "exportScale")
    if not simulate:
        summary["status"] = "preview"
        return
    stamp = {key: preview[key] for key in ("instance", "epoch", "revision")}
    job = response(
        client.post(
            "/api/jobs",
            json={
                "file": row["id"],
                "preview": stamp,
                "review": {"pinStart": True, "sValueMax": maximum},
            },
        )
    )
    url = "/api/jobs/" + job["id"]
    proof = response(client.post(url + "/preflight"))
    check(all(preview[k] == proof["preview"][k] for k in REPORT), "expired")
    check(response(client.get("/api/status"))["machine"]["simulation"], "physicalLocked")
    response(client.post(url + "/start", json={"approval": proof["approval"], "present": True}))
    until = time.monotonic() + TIME_LIMIT
    while True:
        job = response(client.get(url))
        if job["state"] != "running":
            break
        if time.monotonic() >= until:
            response(client.post("/api/machine/control", json={"action": "abort"}))
            raise Problem("timeout")
        time.sleep(0.05)
    check(
        job["state"] == "completed"
        and job["total"] == job["sent"] == job["accepted"] == job["executed"],
        "notCompleted",
    )
    check(client.get(url + "/download").content == raw, "integrity")
    summary.update(status="simulated", executed=job["executed"], exactDownload=True)


def inspect(source: Path, simulate: bool = False, maximum: int | None = None):
    info: dict[str, Any] = {"version": 1, "status": "rejected", "simulation": True}
    try:
        raw = read_file(source)
        info.update(sha256=digest(raw), bytes=len(raw))
        with tempfile.TemporaryDirectory(prefix="olp-local-check-") as directory:
            root = Path(directory)
            # Ignore all deployment variables and never bind a socket.
            app = create_app(Config(root, root / "ui", simulation_rate=2000, serial_enabled=False))
            with TestClient(app, headers={"x-openlaserpi": "1"}) as client:
                run(client, raw, simulate, maximum, info)
    except Problem as exc:
        info.update(error=exc.code, **exc.context)
    except OSError:
        info.update(error="fileAccess")
    return info


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("file", type=Path)
    cli.add_argument(
        "--simulate", action="store_true", help="Run one in-process simulator job after preflight"
    )
    cli.add_argument(
        "--s-value-max",
        type=int,
        help="Compare the maximum from the export settings with the virtual profile",
    )
    args = cli.parse_args()
    report = inspect(args.file, args.simulate, args.s_value_max)
    print(json.dumps(report, indent=2, allow_nan=False))
    raise SystemExit(1 if report["status"] == "rejected" else 0)
