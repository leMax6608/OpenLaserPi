"""Real loopback MQTT 3.1.1 wire exchange with an isolated, scripted peer."""

import json
import secrets
import socket
import ssl
import threading
import time

import pytest
from openlaserpi.integrations.mqtt import Broker, discovery, telemetry
from pydantic import ValidationError
from tls_peer import tls_peer


class BrokerPeer:
    def __init__(self, accept=True, tls=None):
        self.tls = tls
        self.accept = accept
        self.socket = socket.socket()
        self.socket.bind(("127.0.0.1", 0))
        self.port = self.socket.getsockname()[1]
        self.socket.listen(1)
        self.socket.settimeout(8)
        self.packets = []
        self.received = threading.Event()
        self.stopped = threading.Event()
        self.connect = b""
        self.error = None
        self.conn = None
        self.thread = threading.Thread(target=self.run, daemon=True)
        self.thread.start()

    def run(self):
        try:
            self.conn, _ = self.socket.accept()
            if self.tls:
                self.conn = self.tls.wrap_socket(self.conn, server_side=True)
            with self.conn as conn, conn.makefile("rb") as stream:
                conn.settimeout(8)
                while first := stream.read(1):
                    code = first[0] >> 4
                    length = 0
                    for shift in range(0, 28, 7):
                        b = stream.read(1)[0]
                        length += (b & 127) << shift
                        if b < 128:
                            break
                    data = stream.read(length)
                    if code == 1:
                        self.connect = data
                        conn.sendall(b"\x20\x02\x00\x00" if self.accept else b"\x20\x02\x00\x05")
                    elif code == 3:
                        n = int.from_bytes(data[:2], "big")
                        topic = data[2 : 2 + n].decode()
                        payload = data[2 + n :]
                        if first[0] & 2:
                            conn.sendall(b"\x40\x02" + payload[:2])
                            payload = payload[2:]
                        self.packets.append((topic, payload, bool(first[0] & 1)))
                        if topic.endswith("/state"):
                            self.received.set()
                    elif code == 14:
                        return
                    else:
                        raise AssertionError(f"Unexpected MQTT packet {code}")
        except Exception as exc:
            self.error = exc
        finally:
            self.socket.close()
            self.stopped.set()


def test_mqtt_publish_only(client, tmp_path):
    peer = BrokerPeer()
    password = secrets.token_urlsafe(20)
    route = "/api/integrations/mqtt"
    config = {
        "enabled": True,
        "tls": False,
        "host": "127.0.0.1",
        "port": peer.port,
        "username": "test",
        "period": 1,
    }
    request = {"config": config, "password": password}
    assert client.put(route, json=request).json()["code"] == "brokerTls"
    result = client.put(route, json={**request, "allowPlaintext": True})
    assert result.status_code == 200
    assert password not in result.text
    assert password not in (tmp_path / "state.sqlite-wal").read_bytes().decode("latin-1")
    assert (tmp_path / "private" / "mqtt.json").stat().st_mode & 0o077 == 0
    assert peer.received.wait(5), peer.error
    assert password.encode() in peer.connect
    assert b"/availability" in peer.connect and b"offline" in peer.connect
    assert client.get(route).json()["connected"]
    key = result.json()["id"]
    topic = f"openlaserpi/{key}"
    config_topic = f"homeassistant/device/{key}/config"
    assert peer.packets[0][0] == config_topic and peer.packets[0][2]
    payload = json.loads(peer.packets[0][1])
    assert payload["device"]["identifiers"] == [key]
    assert "command_topic" not in str(payload)
    assert (topic + "/availability", b"online", True) in peer.packets
    assert peer.packets[2][0] == topic + "/state" and not peer.packets[2][2]
    state = json.loads(peer.packets[2][1])
    assert state["simulation"] and state["state"] == "idle" and state["connected"]
    content = b"G21 G90\nG0 X4 Y3\nM5\n"
    file = client.post("/api/files", files={"file": ("private.nc", content)}).json()
    job = client.post("/api/jobs", json={"file": file["id"]}).json()
    url = "/api/jobs/" + job["id"]
    code = client.post(url + "/preflight").json()["approval"]
    assert client.post(url + "/start", json={"approval": code, "present": True}).status_code == 200
    for _ in range(100):
        if len([r for r in peer.packets if r[0].endswith("/events/job")]) == 2:
            break
        time.sleep(0.025)
    results = [json.loads(r[1])["state"] for r in peer.packets if r[0].endswith("/events/job")]
    assert results == ["running", "completed"]
    assert not any(b"private.nc" in body for _, body, _ in peer.packets)
    assert (
        client.put(
            route, json={"config": {**config, "host": "example.invalid"}, "allowPlaintext": True}
        ).json()["code"]
        == "brokerAuth"
    )
    assert (
        client.put(
            route, json={"config": {**config, "enabled": False}, "clearPassword": True}
        ).status_code
        == 200
    )
    assert peer.stopped.wait(3)
    assert peer.error is None
    assert (topic + "/availability", b"offline", True) in peer.packets
    assert (config_topic, b"", True) in peer.packets
    assert not (tmp_path / "private" / "mqtt.json").exists()


def test_mqtt_disconnect_does_not_change_controller(client):
    peer = BrokerPeer()
    config = dict(host="127.0.0.1", port=peer.port, tls=False, enabled=True, username="test")
    route = "/api/integrations/mqtt"
    client.put(route, json=dict(config=config, allowPlaintext=True, password=secrets.token_hex(12)))
    assert peer.received.wait(5)
    before = client.get("/api/status").json()["machine"]
    peer.conn.shutdown(socket.SHUT_RDWR)
    for _ in range(50):
        if not client.get(route).json()["connected"]:
            break
        time.sleep(0.02)
    assert client.get(route).json()["error"] == "brokerLost"
    assert client.get("/api/status").json()["machine"] == before
    client.put(route, json={"config": {"enabled": False}, "clearPassword": True})


@pytest.mark.parametrize(
    "patch",
    [
        {"host": "https://broker"},
        {"host": "169.254.169.254"},
        {"prefix": "home/+"},
        {"discoveryPrefix": "#"},
        {"period": 0},
        {"port": 65537},
    ],
)
def test_broker_schema(patch):
    with pytest.raises(ValidationError):
        Broker.model_validate(patch)


def test_discovery_uses_localized_sensors_and_no_command_topics():
    config = Broker(language="de")
    payload = discovery(config, "olp_test")
    components = payload["components"]
    assert components["state"]["name"] == "Maschinenzustand"
    assert components["simulation"]["platform"] == "binary_sensor"
    assert all(
        c["availability_topic"] == "openlaserpi/olp_test/availability" for c in components.values()
    )
    assert len({c["unique_id"] for c in components.values()}) == len(components)
    state = telemetry(
        {"machine": {"job": {"name": "private", "id": "1234"}}, "time": 10, "host": {}}, False
    )
    assert state["job"] == "1234" and state["temperature"] is None
    assert set(components) == set(state) - {"time"}


@pytest.mark.parametrize("accept", [True, False])
def test_probe_is_one_login_and_never_saves_or_publishes(client, tmp_path, accept):
    peer = BrokerPeer(accept)
    url = "/api/integrations/mqtt"
    prior = client.get(url).json()
    before = client.get("/api/status").json()["machine"]["epoch"]
    password = secrets.token_urlsafe(16)
    cfg = {"host": "127.0.0.1", "port": peer.port, "username": "diagnosis", "tls": False}
    data = {"config": cfg, "password": password}
    assert client.post(url + "/check", json=data).json()["code"] == "brokerTls"
    result = client.post(url + "/check", json={**data, "allowPlaintext": True})
    assert result.json() == {"network": "ok", "tls": "off", "login": "ok" if accept else "rejected"}
    assert peer.stopped.wait(2) and peer.error is None
    assert b"check_" in peer.connect and prior["id"].encode() not in peer.connect
    assert not peer.packets
    assert "diagnosis" not in result.text and password not in result.text
    assert not (tmp_path / "private" / "mqtt.json").exists()
    assert client.get(url).json() == prior
    assert client.get("/api/status").json()["machine"]["epoch"] == before
    assert (
        client.post(url + "/check", json={"config": cfg, "allowPlaintext": True}).json()["code"]
        == "brokerAuth"
    )


def test_probe_reports_failed_stages_without_leaking_diagnostics(client, monkeypatch):
    cfg = {"host": "localhost", "username": "fixture"}
    url = "/api/integrations/mqtt/check"
    payload = {"config": cfg, "password": secrets.token_urlsafe(16)}
    for error, expected in [
        (ConnectionRefusedError, ("failed", "pending")),
        (ssl.SSLCertVerificationError, ("ok", "failed")),
        (TimeoutError, ("unconfirmed", "pending")),
    ]:

        def fail(*args, kind=error, **kwargs):
            raise kind("private diagnostic detail")

        monkeypatch.setattr("paho.mqtt.client.Client.connect", fail)
        response = client.post(url, json=payload)
        assert response.json() == {"network": expected[0], "tls": expected[1], "login": "pending"}
        assert "private" not in response.text
    token = client.post("/api/tokens", json={"name": "Reader", "scope": "read"}).json()["token"]
    assert (
        client.post(url, json=payload, headers={"authorization": "Bearer " + token}).status_code
        == 403
    )


@pytest.mark.parametrize("matches", [True, False])
def test_probe_validates_tls_before_authentication(client, tmp_path, monkeypatch, matches):
    host = "127.0.0.1"
    context, ca = tls_peer(tmp_path, host if matches else "127.0.0.2")
    monkeypatch.setenv("SSL_CERT_FILE", str(ca))
    peer = BrokerPeer(tls=context)
    route = "/api/integrations/mqtt"
    prior = client.get(route).json()
    config = {"host": host, "port": peer.port, "tls": True, "username": "diagnosis"}
    password = secrets.token_urlsafe(16)
    result = client.post(route + "/check", json={"config": config, "password": password})
    assert result.is_success and password not in result.text
    assert peer.stopped.wait(5)
    if matches:
        assert result.json() == {"network": "ok", "tls": "ok", "login": "ok"}
        assert peer.error is None and b"check_" in peer.connect
    else:
        assert result.json() == {"network": "ok", "tls": "failed", "login": "pending"}
        assert isinstance(peer.error, ssl.SSLError) and not peer.connect
    assert not peer.packets
    assert client.get(route).json() == prior
    assert not (tmp_path / "private" / "mqtt.json").exists()
