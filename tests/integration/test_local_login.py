"""An explicitly local account does not share the password or paired-device flow."""

import pytest
from fastapi.testclient import TestClient
from openlaserpi.authentication.service import COOKIE
from openlaserpi.core import Config
from openlaserpi.main import create_app


def local(name):
    return {"name": name, "nameOnly": True}


def test_no_password_setup_signout_fresh_login_and_return_to_password(api, setup_data):
    name = setup_data["name"]
    data = {**setup_data, **local(name), "password": ""}
    assert api.post("/api/setup", json={**data, "safety": False}).status_code == 400
    assert api.post("/api/setup", json={**data, "passwordless": True}).status_code == 400
    assert api.post("/api/setup", json={**data, "password": "x"}).status_code == 400
    user = api.post("/api/setup", json=data).json()
    assert user["nameOnly"] and "recoveryKey" not in user
    assert api.post("/api/me/pair").status_code == 403
    assert api.post("/api/logout").is_success
    assert api.post("/api/login", json={"name": name, "password": ""}).status_code == 422
    assert api.post("/api/login", json={"name": name, "password": "a"}).status_code == 401
    assert api.post("/api/login", json={**local(name), "pairing": True}).status_code == 422
    assert api.post("/api/login", json=local(name)).is_success
    assert api.put(
        "/api/users/" + user["id"] + "/access", json={"name": "changed", "password": ""}
    ).is_success
    assert api.post("/api/me/password", json={"password": "", "replacement": "a"}).is_success
    assert api.get("/api/me").status_code == 401
    assert api.post("/api/login", json=local("changed")).status_code == 401
    assert api.post("/api/login", json={"name": "changed", "password": "a"}).is_success


def test_local_login_is_per_account_and_explicit(client, setup_data):
    assert client.post("/api/login", json=local(setup_data["name"])).status_code == 401
    item = client.post("/api/users", json={**local("reader"), "role": "monitor"}).json()
    assert set(item) == {"id"}
    original = client.cookies[COOKIE]
    assert client.post("/api/login", json=local("reader")).json()["role"] == "monitor"
    assert client.get("/api/users").status_code == 403
    assert client.post("/api/machine/control", json={}).status_code == 403
    assert client.get("/api/me", headers={"Cookie": COOKIE + "=" + original}).status_code == 401
    assert client.post(
        "/api/login", json={"name": setup_data["name"], "password": setup_data["password"]}
    ).is_success
    assert client.put("/api/users/" + item["id"] + "?disabled=true").is_success
    assert client.post("/api/login", json=local("reader")).status_code == 401


def test_converting_password_requires_current_secret_and_revokes_sessions(client, setup_data):
    original = client.cookies[COOKIE]
    body = {"password": "wrong", "nameOnly": True}
    assert client.post("/api/me/password", json=body).status_code == 403
    assert client.post("/api/me/password", json={**body, "password": ""}).status_code == 422
    assert client.post(
        "/api/me/password", json={**body, "password": setup_data["password"]}
    ).json()["nameOnly"]
    assert client.get("/api/me", headers={"Cookie": COOKIE + "=" + original}).status_code == 401
    assert (
        client.post(
            "/api/login", json={"name": setup_data["name"], "password": setup_data["password"]}
        ).status_code
        == 401
    )
    assert client.post("/api/login", json=local(setup_data["name"])).is_success


def test_existing_paired_browser_can_opt_in_and_old_key_stops_working(api, setup_data):
    data = {**setup_data, "password": "", "passwordless": True}
    key = api.post("/api/setup", json=data).json()["recoveryKey"]
    assert api.post("/api/login", json=local(data["name"])).status_code == 401
    assert api.post("/api/me/password", json={"password": "", "nameOnly": True}).json()["nameOnly"]
    assert api.post("/api/login", json={"name": data["name"], "password": key}).status_code == 401
    assert api.post("/api/login", json=local(data["name"])).is_success


@pytest.mark.parametrize(
    "peer,headers",
    [
        ("203.0.113.8", {}),
        ("8.8.8.8", {}),
        ("127.0.0.1", {"Forwarded": "for=192.168.1.4"}),
        ("192.168.1.3", {"X-Forwarded-For": "127.0.0.1"}),
    ],
)
def test_proxy_and_public_requests_cannot_use_an_open_account(tmp_path, setup_data, peer, headers):
    app = create_app(Config(tmp_path, tmp_path / "web"))
    base = {"x-openlaserpi": "1"}
    with TestClient(app, headers=base, client=("192.168.1.44", 123)) as trusted:
        setup = {**setup_data, "password": "", "nameOnly": True}
        setup["code"] = app.state.service.auth.setup_key.read_text()
        assert trusted.post("/api/setup", json=setup).is_success
        token = trusted.post("/api/tokens", json={"name": "read"}).json()["token"]
        session = trusted.cookies[COOKIE]
    with TestClient(app, headers={**base, **headers}, client=(peer, 123)) as remote:
        assert remote.post("/api/login", json=local(setup["name"])).status_code == 403
        assert remote.get("/api/me", headers={"Cookie": COOKIE + "=" + session}).status_code == 403
        assert (
            remote.get("/api/me", headers={"Authorization": "Bearer " + token}).status_code == 403
        )
