"""Password-free browser enrollment, rotation and one-time proof."""

import pytest
from openlaserpi.authentication.service import COOKIE


def enroll(api, setup_data):
    data = {**setup_data, "passwordless": True}
    del data["password"]
    result = api.post("/api/setup", json=data)
    assert result.status_code == 200
    assert "Max-Age=2592000" in result.headers["set-cookie"]
    assert "HttpOnly" in result.headers["set-cookie"]
    return result.json()["recoveryKey"]


def sign_in(api, name, proof, pairing=False):
    return api.post("/api/login", json={"name": name, "password": proof, "pairing": pairing})


def test_pair_once_and_recover(api, setup_data):
    recovery = enroll(api, setup_data)
    name = setup_data["name"]
    assert recovery not in api.get("/api/me").text
    assert api.get("/api/me").json()["passwordless"]
    code = api.post("/api/me/pair").json()["code"]
    assert len(code) == 12 and code.isdigit()
    first = api.cookies[COOKIE]
    api.cookies.clear()
    assert sign_in(api, name, "").status_code == 422
    assert sign_in(api, name, code).status_code == 401
    assert sign_in(api, "other", code, True).status_code == 401
    assert sign_in(api, name, code, True).status_code == 200
    assert sign_in(api, name, code, True).status_code == 401
    assert (
        api.post("/api/me/password", json={"password": code, "replacement": "a"}).status_code == 403
    )
    assert api.post("/api/logout").is_success
    assert sign_in(api, name, recovery).is_success
    result = api.post("/api/me/password", json={"password": recovery, "replacement": "a"})
    assert result.is_success
    assert api.get("/api/me", headers={"Cookie": COOKIE + "=" + first}).status_code == 401
    assert sign_in(api, name, recovery).status_code == 401
    assert not sign_in(api, name, "a").json()["passwordless"]


@pytest.mark.parametrize(
    "action", ["expired", "revoked", "logout", "replaced", "attempts", "changed"]
)
def test_outstanding_codes_expire_and_follow_owner(api, setup_data, action):
    recovery = enroll(api, setup_data)
    code = api.post("/api/me/pair").json()["code"]
    name = setup_data["name"]
    if action == "expired":
        next(iter(api.app.state.service.auth.pairings.values())).expires = 0
    elif action == "revoked":
        assert api.delete("/api/me/sessions").is_success
    elif action == "logout":
        assert api.post("/api/logout").is_success
    elif action == "replaced":
        assert api.post("/api/me/pair").is_success
    elif action == "changed":
        assert api.post(
            "/api/me/password", json=dict(password=recovery, passwordless=True)
        ).is_success
    else:
        for _ in range(5):
            assert sign_in(api, name, "wrong", True).status_code == 401
    api.cookies.clear()
    assert sign_in(api, name, code, True).status_code == 401
    assert api.get("/api/me").status_code == 401


def test_change_existing_account_and_add_viewer(client, setup_data):
    assert client.post("/api/me/pair").status_code == 403
    body = {"password": setup_data["password"], "passwordless": True}
    assert client.post("/api/me/password", json={**body, "password": "wrong"}).status_code == 403
    assert client.post("/api/me/password", json={**body, "replacement": "mixed"}).status_code == 400
    assert client.post("/api/me/password", json=body).json()["passwordless"]
    assert sign_in(client, setup_data["name"], setup_data["password"]).status_code == 401
    viewer = client.post(
        "/api/users", json=dict(name="viewer", passwordless=True, role="monitor")
    ).json()
    assert viewer["recoveryKey"] not in client.get("/api/users").text
    assert sign_in(client, "viewer", viewer["recoveryKey"]).json()["role"] == "monitor"
    assert client.get("/api/users").status_code == 403
    tok = client.post("/api/tokens", json=dict(name="test", scope="read")).json()["token"]
    assert (
        client.post("/api/me/pair", headers={"authorization": "Bearer " + tok}).status_code == 403
    )


@pytest.mark.parametrize("password", ["a", " ", "🐾", "A-3"])
def test_password_has_no_minimum_or_composition_rules(api, setup_data, password):
    data = {**setup_data, "password": password}
    assert api.post("/api/setup", json=data).is_success
    assert api.post(
        "/api/me/password", json=dict(password=password, replacement=password)
    ).is_success
    assert sign_in(api, data["name"], password).is_success
