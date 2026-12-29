"""Inspect a file or the preserved job copy without changing controller state."""

import threading
from concurrent.futures import ThreadPoolExecutor

import pytest

PROGRAM = (
    b"; header\r\nG21 G90\r\n\tG0 X20\rM4\nG1 X50 F100 S50\r\nM5\n; <img src='unsafe'>\n\nM2\n"
)


def upload(c, content=PROGRAM, name="example.nc"):
    f = c.post("/api/files", files={"file": (name, content)})
    assert f.status_code == 200, f.text[:150]
    r = f.json()
    return "/api/source/files/" + r["id"], {"hash": r["hash"]}


def test_view_without_a_preflight_and_report_the_original_error_line(client):
    url, data = upload(client, PROGRAM.replace(b"X50", b"X500"))
    failed = client.get(url.replace("/source", "") + "/preview")
    assert failed.json()["line"] == 5
    status = client.get("/api/status").json()
    view = client.post(url, json={**data, "line": 5})
    assert view.status_code == 200
    assert view.json() == {
        **data,
        "line": 5,
        "first": 1,
        "total": 9,
        "lines": PROGRAM.decode().replace("X50", "X500").splitlines(),
        "hits": 0,
        "match": 0,
        "wrapped": False,
    }
    after = client.get("/api/status").json()
    assert after["catalogRevision"] == status["catalogRevision"]
    assert after["machine"]["epoch"] == status["machine"]["epoch"]
    assert not after["machine"]["job"]


def test_literal_case_insensitive_search_counts_rows_wraps_and_reports_context(client):
    lines = [f"; note {n}" for n in range(1, 151)]
    lines[0] = "G21 G90 G0 X1"
    lines[40] = "; [a-Z]+ test [A-z]+"
    lines[45] = "; A test"
    lines[72] = "; [a-z]+ "
    lines[149] = "; [A-Z]+"
    url, data = upload(client, "\r\n".join(lines).encode())

    def search(mode, origin, expected, index, count=3, wrapped=False, text="[a-Z]+"):
        res = client.post(url, json={**data, "line": origin, "mode": mode, "text": text})
        assert res.status_code == 200, res.text[:100]
        r = res.json()
        assert (r["line"], r["match"], r["hits"], r["wrapped"]) == (expected, index, count, wrapped)
        assert r["lines"] == lines[r["first"] - 1 : r["first"] + 14] and len(r["lines"]) == 15
        assert r["lines"][r["line"] - r["first"]] == lines[expected - 1]

    search("find", 1, 41, 1)
    search("next", 41, 73, 2)
    search("next", 73, 150, 3)
    search("next", 150, 41, 1, wrapped=True)
    search("previous", 63, 41, 1)
    search("previous", 150, 73, 2)
    search("previous", 41, 150, 3, wrapped=True)
    search("find", 90, 41, 1, 2, text="[a-z]+ ")
    search("find", 1, 1, 0, 0, text="no such row")


def test_reader_can_review_archived_source_independently_of_the_original_asset(client):
    url, data = upload(client)
    key = url.split("/")[-1]
    job = client.post("/api/jobs", json={"file": key}).json()["id"]
    route = "/api/source/jobs/" + job
    assert client.delete("/api/files/" + key).status_code == 200
    assert client.post(url, json=data).status_code == 404
    token = client.post("/api/tokens", json={"name": "screen", "scope": "read"}).json()["token"]
    assert client.post("/api/logout").status_code == 200
    assert client.post(route, json=data).status_code == 401
    headers = {"authorization": "Bearer " + token}
    assert client.post(route, headers=headers, json=data).json()["lines"][4] == "G1 X50 F100 S50"
    assert client.post("/api/jobs/" + job + "/preflight", headers=headers).status_code == 403


def test_source_bound_to_record_and_not_a_blob_lookup(client):
    url, data = upload(client)
    other, body = upload(client, b"G21 G90 G0 X2", "another.nc")
    assert client.post(other, json=data).status_code == 409
    assert client.post(url, json=body).status_code == 409
    assert client.post(url.replace("/files/", "/jobs/"), json=data).status_code == 404
    assert client.post(url, json={**data, "line": 10}).json()["code"] == "sourceLine"
    design, details = upload(
        client,
        b'<svg width="20" height="20" xmlns="http://www.w3.org/2000/svg"><rect x="1" y="1" width="10" height="10"/></svg>',
        "drawing.svg",
    )
    assert client.post(design, json=details).json()["code"] == "compiled"


@pytest.mark.parametrize(
    "extra",
    [
        {"mode": "find", "text": ""},
        {"mode": "next", "text": "   "},
        {"mode": "seek", "text": "word"},
        {"mode": "eval", "text": "G0 X5"},
        {"mode": "find", "text": "\xa0"},
        {"mode": "find", "text": "a\n"},
        {"mode": "previous", "text": "x" * 81},
        {"line": 0},
        {"line": True},
        {"line": "2"},
        {"line": 500001},
        {"hash": "../config"},
        {"raw": "G0 X1"},
    ],
)
def test_query_validation(client, extra):
    url, data = upload(client)
    assert client.post(url, json={**data, **extra}).status_code in (400, 422)


def test_reject_modified_blob(client):
    url, data = upload(client)
    client.app.state.service.library.path(data["hash"]).write_bytes(b"changed")
    assert client.post(url, json=data).json()["code"] == "integrity"


def test_recheck_read_authorization_after_slow_scan(client, monkeypatch):
    from openlaserpi.api import jobs

    url, data = upload(client)
    started, finish = threading.Event(), threading.Event()
    real = jobs.excerpt

    def slower(lib, query):
        result = real(lib, query)
        started.set()
        assert finish.wait(3)
        return result

    monkeypatch.setattr(jobs, "excerpt", slower)
    with ThreadPoolExecutor(1) as pool:
        future = pool.submit(client.post, url, json=data)
        try:
            assert started.wait(3)
            assert client.post("/api/logout").status_code == 200
        finally:
            finish.set()
        assert future.result().status_code == 401


def test_many_long_lines_keep_the_response_bounded(client):
    data = b"G21 G90 G0 X1\r\n" + (b";" + b"r" * 4094 + b"\r\n") * 256
    url, record = upload(client, data)
    result = client.post(url, json={**record, "line": 257})
    assert result.status_code == 200 and len(result.content) < 65536
    assert len(result.json()["lines"]) == 15
    assert result.json()["lines"][-1] == ";" + "r" * 4094
