import secrets
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from openlaserpi.core import Config
from openlaserpi.main import create_app
from starlette.websockets import WebSocketDisconnect


def test_setup_login_and_headers(api, setup_data):
    assert not api.get("/api/setup").json()["ready"]
    assert api.get("/api/status").status_code == 401
    assert api.post("/api/setup", json={**setup_data, "safety": False}).status_code == 400
    assert (
        api.post("/api/setup", json={**setup_data, "password": "short"}).json()["code"]
        == "passwordShort"
    )
    response = api.post("/api/setup", json=setup_data)
    assert "httponly" in response.headers["set-cookie"].lower()
    assert "samesite=strict" in response.headers["set-cookie"].lower()
    assert "frame-ancestors 'none'" in response.headers["content-security-policy"]
    assert api.post("/api/setup", json=setup_data).status_code == 409
    assert api.get("/api/setup").json() == {"ready": True}
    assert api.get("/api/openapi.json").json()["info"]["title"] == "OpenLaserPi"
    assert api.put("/api/me", json={"language": "en", "theme": "dark"}).status_code == 200
    assert api.post("/api/logout").status_code == 200
    assert api.get("/api/status").status_code == 401
    creds = {k: setup_data[k] for k in ("name", "password")}
    assert api.post("/api/login", json={**creds, "password": "wrong"}).status_code == 401
    assert api.post("/api/login", json=creds).json()["theme"] == "dark"


def test_remote_pairing_and_csrf(tmp_path, setup_data):
    with TestClient(
        create_app(Config(tmp_path, tmp_path / "web")), base_url="http://192.168.10.3:8787"
    ) as api:
        assert api.get("/api/setup").json()["codeRequired"]
        assert api.post("/api/setup", json=setup_data).json()["code"] == "csrf"
        api.headers["x-openlaserpi"] = "1"
        assert api.post("/api/setup", json=setup_data).json()["code"] == "pairing"
        code = tmp_path / "private/setup-code"
        assert (
            api.post("/api/setup", json={**setup_data, "code": code.read_text()}).status_code == 200
        )
        assert not code.exists()
        assert api.post("/api/logout", headers={"Origin": "http://evil.example"}).status_code == 403
        assert api.get("/api/status", headers={"host": "evil.example"}).status_code == 403


def test_websocket_auth(api, setup_data):
    with (
        pytest.raises(WebSocketDisconnect),
        api.websocket_connect("/api/events", headers={"origin": "http://testserver"}),
    ):
        pass
    api.post("/api/setup", json=setup_data)
    with (
        pytest.raises(WebSocketDisconnect),
        api.websocket_connect("/api/events", headers={"origin": "http://untrusted.invalid"}),
    ):
        pass
    with api.websocket_connect("/api/events", headers={"origin": "http://testserver"}) as socket:
        assert socket.receive_json()["machine"]["state"] == "idle"
        socket.send_json({"action": "home"})
        with pytest.raises(WebSocketDisconnect):
            socket.receive_json()


def test_user_roles_and_tokens(client):
    data = {"name": "Ada", "role": "monitor", "password": secrets.token_urlsafe(16)}
    assert client.post("/api/users", json=data).status_code == 200
    created = client.post("/api/tokens", json={"name": "panel", "scope": "read"}).json()
    headers = {"authorization": "Bearer " + created["token"]}
    assert client.get("/api/status", headers=headers).status_code == 200
    assert client.get("/api/users", headers=headers).status_code == 403
    assert (
        client.post("/api/machine/control", headers=headers, json={"action": "home"}).status_code
        == 403
    )
    key = client.get("/api/tokens").json()[0]["id"]
    assert client.delete("/api/tokens/" + key).status_code == 200
    assert client.get("/api/status", headers=headers).status_code == 401
    client.post("/api/logout")
    data.pop("role")
    assert client.post("/api/login", json=data).json()["role"] == "monitor"
    assert client.get("/api/status").status_code == 200
    assert client.post("/api/machine/control", json={"action": "home"}).status_code == 403
    assert client.post("/api/tokens", json={"name": "admin", "scope": "operate"}).status_code == 403


def test_concurrent_commands_and_abort(client, observed):
    command = observed(client, "jog", delta=90, speed=30)

    def jog(_):
        return client.post("/api/machine/control", json=command).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(jog, range(2))) == [200, 409]
    assert client.post("/api/profiles/grbl/select").status_code == 409
    assert client.post("/api/machine/console", json={"command": "?"}).status_code == 409
    assert client.post("/api/machine/control", json={"action": "pause"}).status_code == 200
    assert client.get("/api/status").json()["machine"]["pwm"] == 0
    assert client.post("/api/machine/control", json={"action": "abort"}).status_code == 200
    assert client.post("/api/machine/control", json={"action": "resume"}).status_code == 409
    assert client.post("/api/machine/console", json={"command": "M3 S10"}).status_code == 400


def test_profiles_and_diagnostics_boundary(client):
    p = client.get("/api/profiles").json()[0]["data"]
    row = client.post("/api/profiles", json={**p, "name": "My profile"}).json()
    route = "/api/profiles/" + row["id"]
    assert client.put(route + "?revision=1", json={**p, "name": "Updated"}).json()["revision"] == 2
    assert client.delete(route + "?revision=2").status_code == 200
    assert (
        client.post("/api/profiles/sculpfun-s30/select").json()["machine"]["state"]
        == "disconnected"
    )
    assert client.post("/api/machine/inspect", json={"isolated": True}).status_code == 403
    for action in ("connect", "home", "jog", "origin", "air"):
        assert (
            client.post("/api/machine/control", json={"action": action}).json()["code"]
            == "physicalLocked"
        )
    assert client.post("/api/profiles/simulator/select").json()["machine"]["simulation"]


@pytest.mark.parametrize(
    "event", ["alarm", "reset", "door", "linkLost", "timeout", "badFrame", "controllerError"]
)
def test_operator_recovery_required(client, event, observed):
    route = "/api/machine/control"
    assert (
        client.post("/api/machine/inject", json={"kind": event}).json()["machine"]["fault"] == event
    )
    for action in ("connect", "resume", "jog", "home"):
        assert client.post(route, json={"action": action}).status_code == 409
    assert (
        client.post(route, json=observed(client, "recover")).json()["machine"]["state"]
        == "disconnected"
    )
    assert client.post(route, json=observed(client, "connect")).json()["machine"]["job"] is None
