"""Credential lifecycle, session binding and least privilege."""

import secrets

import pytest
from openlaserpi.authentication.service import COOKIE
from starlette.websockets import WebSocketDisconnect


def login(client, data):
    return client.post("/api/login", json={"name": data["name"], "password": data["password"]})


def token(client):
    raw = client.post("/api/tokens", json={"name": "Test", "scope": "read"}).json()["token"]
    return {"Authorization": "Bearer " + raw}


def test_password_change_invalidates_all_credentials(client, setup_data):
    session = client.cookies[COOKIE]
    original = setup_data["password"]
    replacement = " " + secrets.token_urlsafe(16) + " "
    keys = token(client)
    client.cookies.clear()
    assert login(client, setup_data).status_code == 200
    assert len(client.get("/api/me/sessions").json()) == 2
    params = {"password": original, "replacement": replacement}
    endpoint = "/api/me/password"
    assert client.post(endpoint, json=params, headers=keys).status_code == 403
    assert client.post(endpoint, json={**params, "password": "bad"}).status_code == 403
    assert (
        client.post(endpoint, json={**params, "replacement": ""}).json()["code"] == "chooseSignIn"
    )
    assert client.get("/api/status", headers=keys).status_code == 200
    with client.websocket_connect("/api/events", headers={"origin": "http://testserver"}) as socket:
        socket.receive_json()
        result = client.post(endpoint, json=params)
        assert result.status_code == 200
        assert original not in result.text and replacement not in result.text
        with pytest.raises(WebSocketDisconnect):
            socket.receive_json()
    assert client.get("/api/me").status_code == 401
    assert client.get("/api/me", headers={"Cookie": COOKIE + "=" + session}).status_code == 401
    assert client.get("/api/status", headers=keys).status_code == 401
    assert login(client, setup_data).status_code == 401
    assert login(client, {**setup_data, "password": replacement.strip()}).status_code == 401
    assert login(client, {**setup_data, "password": replacement}).status_code == 200


def test_revoke_other_sessions_preserves_tokens(client, setup_data):
    headers = token(client)
    assert client.get("/api/me/sessions", headers=headers).status_code == 403
    assert client.delete("/api/me/sessions", headers=headers).status_code == 403
    first = client.cookies[COOKIE]
    client.cookies.clear()
    assert login(client, setup_data).status_code == 200
    result = client.get("/api/me/sessions").json()
    assert [r["current"] for r in result] == [1, 0]
    assert set(result[0]) == {"current", "created", "expires"}
    assert client.delete("/api/me/sessions").json() == {"revoked": 1}
    assert client.get("/api/me", headers={"Cookie": COOKIE + "=" + first}).status_code == 401
    assert client.get("/api/me").status_code == 200
    assert client.get("/api/me", headers=headers).status_code == 200


def test_assign_role_requires_admin_password_and_revokes_access(client, setup_data):
    main = client.get("/api/me").json()
    credentials = {"name": "second", "password": secrets.token_urlsafe(16)}
    second = client.post("/api/users", json={**credentials, "role": "operator"}).json()["id"]
    owner = client.cookies[COOKIE]
    client.cookies.clear()
    assert login(client, credentials).json()["role"] == "operator"
    old = client.cookies[COOKIE]
    key = token(client)
    payload = {"role": "monitor", "password": setup_data["password"]}
    url = "/api/users/" + second + "/role"
    assert client.put(url, json=payload).status_code == 403
    client.cookies.clear()
    client.cookies.set(COOKIE, owner)
    assert (
        client.put("/api/users/" + main["id"] + "/role", json=payload).json()["code"] == "selfRole"
    )
    assert client.put(url, json={**payload, "password": "wrong"}).status_code == 403
    assert client.get("/api/me", headers=key).status_code == 200
    assert client.put(url, json=payload).status_code == 200
    assert client.get("/api/me", headers=key).status_code == 401
    assert client.get("/api/me", headers={"Cookie": COOKIE + "=" + old}).status_code == 401
    client.cookies.clear()
    assert login(client, credentials).json()["role"] == "monitor"
    assert client.post("/api/machine/control", json={"action": "home"}).status_code == 403


def test_another_tab_replaced_the_login(client):
    first = client.get("/api/me").json()
    bound = {"X-OpenLaserPi-Account": first["id"]}
    assert client.get("/api/status", headers=bound).status_code == 200
    other = {"name": "other", "password": secrets.token_urlsafe(16)}
    second = client.post("/api/users", json={**other, "role": "operator"}).json()["id"]
    assert login(client, other).json()["id"] == second
    assert client.get("/api/status", headers=bound).status_code == 401
    assert client.post("/api/logout", headers=bound).status_code == 401
    assert client.get("/api/me").json()["id"] == second
    with client.websocket_connect("/api/events", headers={"origin": "http://testserver"}) as socket:
        assert socket.receive_json()["viewerId"] == second
