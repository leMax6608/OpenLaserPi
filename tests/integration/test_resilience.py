"""Failure isolation of optional providers from status and job persistence."""

import logging
import threading
import time

from openlaserpi.cameras.hub import Cameras
from openlaserpi.integrations.mqtt import Publisher


def fault(*args, **kwargs):
    raise RuntimeError("sensitive provider message")


def test_degraded_telemetry_keeps_websocket_and_warnings_bounded(client, monkeypatch, caplog):
    service = client.app.state.service
    caplog.set_level(logging.WARNING)
    with monkeypatch.context() as broken:
        broken.setattr(Cameras, "available", property(fault))
        broken.setattr(service.plugins, "tools", fault)
        with client.websocket_connect("/api/events", headers={"origin": "http://testserver"}) as ws:
            frame = ws.receive_json()
            assert frame["machine"]["state"] == "idle"
            assert frame["degraded"] == ["camera", "plugins"]
            assert frame["camera"] is None and frame["tools"] == frame["notices"] == []
            for _ in range(3):
                assert client.get("/api/status").json()["degraded"] == frame["degraded"]
            broken.undo()
            assert ws.receive_json()["degraded"] == []
    assert caplog.text.count("Optional component unavailable") == 2
    assert "sensitive provider message" not in caplog.text


def test_publish_failure_does_not_stop_later_progress_checkpoints(client, monkeypatch, caplog):
    service = client.app.state.service
    visits = []
    recovered = threading.Event()
    real = service.jobs.save_progress

    def progress():
        visits.append(time.monotonic())
        real()

    def report(_snapshot):
        if len(visits) < 2:
            fault()
        recovered.set()

    with monkeypatch.context() as broken:
        broken.setattr(service.jobs, "save_progress", progress)
        broken.setattr(service.mqtt, "connection", object())
        broken.setattr(service.mqtt, "report", report)
        assert recovered.wait(6)
        assert len(visits) >= 2 and not service.publisher.done()
        assert "mqtt" not in client.get("/api/status").json()["degraded"]
    assert "sensitive provider message" not in caplog.text


def test_failing_observer_is_redacted_and_does_not_own_other_events(client, caplog):
    received = []
    done = threading.Event()

    def mutate(event):
        event["state"] = "modified"
        fault()

    def recorder(event):
        received.append(event)
        if event["state"] == "completed":
            done.set()

    service = client.app.state.service
    service.jobs.observers.extend([mutate, recorder])
    f = client.post("/api/files", files={"file": ("zero.nc", b"G21G90\nM5\nG0X12Y2\n")}).json()
    job = client.post("/api/jobs", json={"file": f["id"]}).json()
    url = "/api/jobs/" + job["id"]
    proof = client.post(url + "/preflight").json()
    assert (
        client.post(
            url + "/start", json={"approval": proof["approval"], "present": True}
        ).status_code
        == 200
    )
    assert done.wait(timeout=5)
    assert [item["state"] for item in received] == ["running", "completed"]
    assert client.get(url).json()["state"] == "completed"
    assert caplog.text.count("Job observer unavailable") == 2
    assert "sensitive provider message" not in caplog.text


def test_next_valid_publication_clears_transient_error(client):
    class PublishOnce:
        publish = staticmethod(fault)

    publisher = client.portal.call(Publisher, client.app.state.service.db)
    publisher.connection = PublishOnce()
    data = client.get("/api/status").json()
    publisher.report(data)
    assert publisher.error == "brokerLost"
    publisher.connection.publish = lambda *_args: True
    publisher.report(data)
    assert publisher.sent > 0 and publisher.error is None
