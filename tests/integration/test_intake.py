"""Verify admission boundaries before form and JSON parsing with real ASGI requests."""

import asyncio
import json

import httpx2
import pytest
from openlaserpi.authentication.service import COOKIE
from starlette.websockets import WebSocketDisconnect

PROGRAM = b"G21 G90\nG0 X20 Y20\nM5"


async def transaction(app, path, headers, receive):
    outgoing = []

    async def send(frame):
        outgoing.append(frame)

    await app(
        {
            "type": "http",
            "asgi": {"version": "3.0"},
            "method": "POST",
            "scheme": "http",
            "server": ("testserver", 80),
            "client": ("127.0.0.1", 7),
            "http_version": "1.1",
            "path": path,
            "query_string": b"",
            "headers": [(b"host", b"testserver"), (b"x-openlaserpi", b"1"), *headers],
        },
        receive,
        send,
    )
    return outgoing[0]["status"], json.loads(outgoing[1]["body"])


async def no_body():
    raise AssertionError("A rejected upload must not acquire body bytes")


def credentials(client):
    return [(b"cookie", f"{COOKIE}={client.cookies[COOKIE]}".encode())]


def test_protected_routes_do_not_read_anonymous_or_readonly_bodies(client):
    token = client.post("/api/tokens", json={"name": "Read", "scope": "read"}).json()["token"]
    for path in [
        "/api/files",
        "/api/studio/import",
        "/api/studio/generate",
        "/api/projects",
        "/api/plugins/any/import",
        "/api/system/backups/import",
    ]:
        headers = [(b"content-type", b"multipart/form-data; boundary=something")]
        status, payload = client.portal.call(transaction, client.app, path, headers, no_body)
        assert (status, payload) == (401, {"code": "unauthorized"})
        status, payload = client.portal.call(
            transaction,
            client.app,
            path,
            [*headers, (b"authorization", f"Bearer {token}".encode())],
            no_body,
        )
        assert (status, payload) == (403, {"code": "forbidden"})
    assert not client.app.state.service.writers


def test_strict_envelope_and_upload_schema(client):
    docs = client.get("/api/openapi.json").json()["paths"]
    for path, children in [
        ("/api/files", {"file", "folder"}),
        ("/api/studio/import", {"file", "unit"}),
        ("/api/plugins/{key}/import", {"file"}),
    ]:
        schema = docs[path]["post"]["requestBody"]["content"]["multipart/form-data"]["schema"]
        assert set(schema["properties"]) == children and schema["required"] == ["file"]
        assert schema["additionalProperties"] is False
    for files in [
        [("file", ("first.nc", PROGRAM)), ("file", ("other.nc", PROGRAM))],
        [("file", ("item.nc", PROGRAM)), ("folder", (None, "")), ("folder", (None, ""))],
        [("file", ("item.nc", PROGRAM)), ("unknown", (None, ""))],
        [("missing", ("item.nc", PROGRAM))],
        [("file", ("item.nc", PROGRAM)), ("folder", (None, "a" * 1025))],
        [("file", (None, "item.nc"))],
    ]:
        response = client.post("/api/files", files=files)
        assert response.status_code == 400 and response.json() == {"code": "invalid"}
        assert not client.app.state.service.uploads
    assert not client.get("/api/files").json()["files"]
    assert client.post("/api/files", files={"file": ("ok.nc", PROGRAM)}).is_success


def test_ambiguous_authorization_aborts_sessions_and_websocket(client):
    token = client.post("/api/tokens", json={"name": "read"}).json()["token"]
    for headers in [
        [("authorization", token)],
        [("authorization", "Bearer " + token), ("authorization", "Bearer " + token)],
    ]:
        assert client.get("/api/status", headers=headers).status_code == 401
        with (
            pytest.raises(WebSocketDisconnect),
            client.websocket_connect("/api/events", headers=httpx2.Headers(headers)),
        ):
            pass
    assert client.get("/api/status", headers={"authorization": "Bearer " + token}).is_success


def test_excess_chunked_body_and_timeout(client):
    parts = [b"{" + b" " * 4090, b" " * 15 + b"}"]

    async def receive():
        chunk = parts.pop(0)
        return {"type": "http.request", "body": chunk, "more_body": bool(parts)}

    async def late():
        raise TimeoutError

    h = [*credentials(client), (b"content-type", b"application/json")]
    for reader, expected in [
        (receive, (413, {"code": "tooLarge"})),
        (late, (408, {"code": "transferTimeout"})),
    ]:
        assert (
            client.portal.call(transaction, client.app, "/api/machine/control", h, reader)
            == expected
        )
    assert not client.app.state.service.writers
    assert client.post("/api/login", content=b"x" * 4097).status_code == 413


def test_two_slow_forms_limit_the_third_without_dropping_an_abort(client, observed):
    assert client.post(
        "/api/machine/control", json=observed(client, "jog", delta=30, speed=1)
    ).is_success

    async def exercise():
        service = client.app.state.service
        wait = asyncio.Event()
        entered = asyncio.Queue()
        headers = [
            *credentials(client),
            (b"content-type", b"multipart/form-data; boundary=example"),
        ]

        async def stalled():
            entered.put_nowait(1)
            await wait.wait()
            return {"type": "http.request", "body": b"--example--\r\n"}

        async def pause():
            return {"type": "http.request", "body": b'{"action":"pause"}'}

        async def abort():
            return {"type": "http.request", "body": b'{"action":"abort"}'}

        tasks = [
            asyncio.create_task(transaction(client.app, "/api/files", headers, stalled))
            for _ in range(2)
        ]
        try:
            for _ in range(2):
                await asyncio.wait_for(entered.get(), timeout=3)
            assert service.uploads == 2
            assert await transaction(client.app, "/api/files", headers, no_body) == (
                429,
                {"code": "transferBusy"},
            )
            # Reserve the remaining normal writes as well. Controls have a separate admission path.
            service.writers += 6
            try:
                assert await transaction(client.app, "/api/projects", headers, no_body) == (
                    429,
                    {"code": "transferBusy"},
                )
                status, response = await transaction(
                    client.app,
                    "/api/machine/control",
                    [*credentials(client), (b"content-type", b"application/json")],
                    pause,
                )
                assert status == 200 and response["machine"]["state"] == "paused"
                status, response = await transaction(
                    client.app,
                    "/api/machine/control",
                    [*credentials(client), (b"content-type", b"application/json")],
                    abort,
                )
                assert status == 200 and response["machine"]["state"] == "idle"
            finally:
                service.writers -= 6
        finally:
            wait.set()
            await asyncio.gather(*tasks)
        assert not service.uploads and not service.writers

    client.portal.call(exercise)
