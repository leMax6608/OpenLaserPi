from openlaserpi.system.health import health


def test_http_and_websocket_snapshots_share_one_sequence(client):
    first = client.get("/api/status").json()
    with client.websocket_connect("/api/events", headers={"origin": "http://testserver"}) as socket:
        second = socket.receive_json()
        assert client.post("/api/folders", json={"name": "Batch"}).status_code == 200
        third = client.get("/api/status").json()
    assert first["instance"] == second["instance"] == third["instance"]
    assert first["sequence"] < second["sequence"] < third["sequence"]
    assert third["catalogRevision"] == first["catalogRevision"] + 1
    assert client.post("/api/folders", json={"name": "Batch"}).status_code == 409
    assert client.get("/api/status").json()["catalogRevision"] == third["catalogRevision"]


def test_preferences_are_scoped_and_do_not_hide_critical_status(client, setup_data):
    url = "/api/me/dashboard"
    layout = client.get(url).json()
    assert set(layout) == {"health", "recent", "tools", "camera", "compactBed"}
    assert not layout["compactBed"]
    assert client.put(url, json={**layout, "compactBed": True}).json()["compactBed"]
    assert client.put(url, json={**layout, "state": False}).status_code == 422
    assert client.put(url, json={**layout, "recent": False}).status_code == 200
    assert not client.get(url).json()["recent"]
    assert client.get("/api/status").json()["machine"]["state"] == "idle"
    token = client.post("/api/tokens", json={"name": "Test", "scope": "operate"}).json()["token"]
    assert (
        client.put(url, json=layout, headers={"Authorization": "Bearer " + token}).status_code
        == 403
    )
    next_account = {"name": "New", "password": setup_data["password"]}
    assert client.post("/api/users", json={**next_account, "role": "monitor"}).status_code == 200
    assert client.post("/api/login", json=next_account).status_code == 200
    assert client.get(url).json() == layout


def test_health_omits_unsampled_cpu_and_reads_interval_off_loop(tmp_path, monkeypatch):
    def percent(interval):
        assert interval > 0
        return 12

    monkeypatch.setattr("psutil.cpu_percent", percent)
    assert health(tmp_path)["cpu"] is None
    assert health(tmp_path, 0.15)["cpu"] == 12


def test_queue_and_history_use_independent_windows(client):
    overview = "/api/me/overview"
    empty = client.get(overview).json()
    assert empty["queued"] == 0 and empty["first"] is None
    f = client.post("/api/files", files={"file": ("a.gc", b"G21 G90\nG0 X0 Y0\nM5\n")}).json()
    job = client.post("/api/jobs", json={"file": f["id"]}).json()
    assert client.get("/api/jobs?view=queue").json()["items"][0]["id"] == job["id"]
    now = client.get(overview).json()
    assert now["used"] == f["size"] and now["quota"] > now["used"]
    assert now["queued"] == 1 and now["first"]["id"] == job["id"]
    assert set(now["first"]) == {"id", "name", "hash", "state"}
    assert client.get("/api/jobs?view=history").json()["items"] == []
    assert client.get("/api/jobs?offset=" + str(2**100)).status_code == 400
    assert client.get("/api/files?limit=0").status_code == 422
    assert client.get("/api/files?limit=1").json()["files"][0]["id"] == f["id"]


def test_recent_work_is_bounded_refreshes_and_omits_design_data(client, monkeypatch):
    subject = "/api/me/recent"
    assert client.get(subject).json() == {"projects": [], "files": [], "jobs": []}
    design = client.get("/api/studio/example").json()
    revision = client.get("/api/status").json()["catalogRevision"]
    for i in range(6):
        project = client.post("/api/projects", json={**design, "name": f"Design {i}"}).json()
        file = client.post("/api/files", files={"file": (f"{i}.nc", b"G21 G90\nM5\n")}).json()
        assert client.post("/api/jobs", json={"file": file["id"]}).is_success
    assert client.get("/api/status").json()["catalogRevision"] == revision + 18

    def unexpected(*args):
        raise AssertionError("Overview must not inspect uploads or full project content")

    with monkeypatch.context() as guarded:
        guarded.setattr(client.app.state.service.library, "usage", unexpected)
        guarded.setattr(client.app.state.service.db, "record", unexpected)
        data = client.get(subject).json()
    assert [r["name"] for r in data["projects"]] == ["Design 5", "Design 4", "Design 3"]
    assert set(data["projects"][0]) == {"id", "name", "updated"}
    for kind in ("files", "jobs"):
        assert [r["name"] for r in data[kind]] == ["5.nc", "4.nc", "3.nc", "2.nc"]
    assert set(data["files"][0]) == {"id", "name", "kind", "created", "size"}
    assert set(data["jobs"][0]) == {"id", "name", "state", "created", "hash"}
    link = "/api/projects/" + project["id"] + "?revision=1"
    assert client.put(link, json={**design, "name": "Changed"}).is_success
    assert client.put(link, json=design).status_code == 409
    assert client.get(subject).json()["projects"][0]["name"] == "Changed"
    assert client.delete("/api/studio/projects/" + project["id"] + "?revision=2").is_success
    assert client.get("/api/status").json()["catalogRevision"] == revision + 20
    assert client.get(subject).json()["projects"][0]["name"] == "Design 4"
    token = client.post("/api/tokens", json={"name": "Test", "scope": "read"}).json()["token"]
    assert client.get(subject, headers={"Authorization": "Bearer " + token}).status_code == 403
    assert client.post("/api/logout").is_success
    assert client.get(subject).status_code == 401
