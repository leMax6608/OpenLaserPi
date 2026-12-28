"""Exercise the documented telemetry example on a real loopback socket."""

import json
import runpy
import socket
import threading
import time
from pathlib import Path

import pytest
import uvicorn
from fastapi.testclient import TestClient
from openlaserpi.core import Config
from openlaserpi.main import create_app
from websockets.exceptions import InvalidStatus


def test_monitor_authentication_and_output(tmp_path, setup_data, capsys):
    monitor = runpy.run_path(str(Path(__file__).parents[2] / "examples/monitor.py"))["monitor"]
    cfg = Config(tmp_path, tmp_path / "web")
    with TestClient(create_app(cfg), headers={"x-openlaserpi": "1"}) as client:
        assert client.post("/api/setup", json=setup_data).is_success
        token = client.post("/api/tokens", json={"name": "Telemetry", "scope": "read"}).json()[
            "token"
        ]
    server = uvicorn.Server(
        uvicorn.Config(
            create_app(cfg),
            proxy_headers=False,
            ws="websockets-sansio",
            log_level="error",
        )
    )
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        thread.start()
        try:
            until = time.monotonic() + 10
            while not server.started and time.monotonic() < until:
                time.sleep(0.01)
            assert server.started
            with pytest.raises(ValueError):
                monitor(port, "bad format", 1)
            with pytest.raises(InvalidStatus) as failure:
                monitor(port, "olp_" + "x" * 43, 1)
            assert failure.value.response.status_code == 403
            monitor(port, token, 2)
        finally:
            server.should_exit = True
            thread.join(10)
        assert not thread.is_alive()
    output = capsys.readouterr()
    assert token not in output.out + output.err
    first, second = map(json.loads, output.out.splitlines())
    assert first["simulation"] and second["state"] == "idle"
    assert first["progress"] is None and first["time"] < second["time"]
