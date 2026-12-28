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
    assert set(layout) == {"health", "recent", "tools", "camera"}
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
    f = client.post("/api/files", files={"file": ("a.gc", b"G21 G90\nG0 X0 Y0\nM5\n")}).json()
    job = client.post("/api/jobs", json={"file": f["id"]}).json()
    assert client.get("/api/jobs?view=queue").json()["items"][0]["id"] == job["id"]
    assert client.get("/api/jobs?view=history").json()["items"] == []
    assert client.get("/api/jobs?offset=" + str(2**100)).status_code == 400
    assert client.get("/api/files?limit=0").status_code == 422
    assert client.get("/api/files?limit=1").json()["files"][0]["id"] == f["id"]
