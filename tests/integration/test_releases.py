"""Reproducible server verification without making a network request or running an installer."""

import io
import json
import tarfile

import pytest
from openlaserpi.core import digest
from openlaserpi.system import releases

NEXT = "0.1.0-alpha.3"
STABLE = "0.1.0"


def packaged(version=NEXT, bad="", link=False):
    data = io.BytesIO()
    names = [
        "install.sh",
        "uninstall.sh",
        "frontend/dist/index.html",
        "backend/openlaserpi/__init__.py",
        "scripts/package_server.py",
    ]
    if bad:
        names.append(bad)
    manifest = b""
    with tarfile.open(fileobj=data, mode="w:gz") as tar:
        for name in [*names, "SHA256SUMS"]:
            item = tarfile.TarInfo("openlaserpi-" + version + "/" + name)
            value = manifest if name == "SHA256SUMS" else name.encode()
            if link and name == bad:
                item.type = tarfile.SYMTYPE
                item.linkname = "/outside"
            else:
                item.size = len(value)
            tar.addfile(item, io.BytesIO(value))
            manifest += f"{digest(value)}  {name}\n".encode()
    return data.getvalue()


def metadata(version, body):
    entry = releases.Release(version, digest(body), len(body))
    return {
        "draft": False,
        "prerelease": "-" in version,
        "tag_name": "v" + version,
        "body": "Preview description",
        "assets": [
            {
                "state": "uploaded",
                "size": entry.size,
                "name": entry.filename,
                "browser_download_url": entry.url,
                "digest": "sha256:" + entry.sha256,
            }
        ],
    }


def feed(monkeypatch, body, download=None):
    rows = [metadata(NEXT, body), metadata(STABLE, packaged(STABLE))]

    def fetch(url):
        if url == releases.API + "?per_page=50":
            return io.BytesIO(json.dumps(rows).encode())
        if url == releases.API + "/tags/v" + NEXT:
            return io.BytesIO(json.dumps(rows[0]).encode())
        assert url == rows[0]["assets"][0]["browser_download_url"]
        return io.BytesIO(body if download is None else download)

    monkeypatch.setattr(releases, "fetch", fetch)
    return rows


def update(account, body):
    return {
        "version": NEXT,
        "confirmation": "UPDATE",
        "password": account["password"],
        "channel": "preview",
        "sha256": digest(body),
    }


def test_order_and_release_channels(client, monkeypatch):
    values = [
        "0.0.5",
        "0.1.0-alpha.1",
        NEXT,
        "0.1.0-alpha.10",
        "0.1.0-beta.1",
        "0.1.0-rc.2",
        STABLE,
        "1.0.0",
    ]
    assert sorted(reversed(values), key=releases.version_key) == values
    rows = feed(monkeypatch, packaged())
    result = client.post("/api/system/releases").json()
    assert result["newer"] and result["latest"]["version"] == STABLE
    rows[1]["draft"] = True
    assert client.post("/api/system/releases").json()["latest"] is None
    assert client.post("/api/system/releases?channel=preview").json()["latest"]["version"] == NEXT
    rows[0]["assets"][0]["browser_download_url"] = "https://example.invalid/evil"
    assert not releases.discover(True)
    for version in ("1.2.3-beta", "1.0.00", "v1.0.0", "0.1.0/../", "0.1.0;cmd"):
        with pytest.raises(releases.InvalidRelease):
            releases.version_key(version)


@pytest.mark.parametrize(
    "url",
    [
        "http://github.com/x",
        "https://github.com@example.org/a",
        "file:///tmp/x",
        "https://github.com:9090",
        "https://github.com.example.com/x",
    ],
)
def test_redirect_policy(url):
    assert not releases.url_allowed(url)
    assert releases.url_allowed("https://release-assets.githubusercontent.com/download")


@pytest.mark.parametrize(
    ("name", "link"),
    [("../escape", False), ("x", True), ("install.sh", False), ("folder//other", False)],
)
def test_bad_archive_paths(tmp_path, name, link):
    body = packaged(bad=name, link=link)
    file = tmp_path / "archive"
    file.write_bytes(body)
    entry = releases.Release(NEXT, digest(body), len(body))
    destination = tmp_path / "extracted"
    with pytest.raises(releases.InvalidRelease):
        releases.validate_archive(file, entry, destination)
    assert not (tmp_path / "escape").exists()


@pytest.mark.parametrize("target", ["simulator", "sculpfun-s30"])
@pytest.mark.usefixtures("example_profiles")
def test_stage_verified_package_and_backup(client, setup_data, monkeypatch, tmp_path, target):
    machine = client.post(f"/api/profiles/{target}/select", json={}).json()["machine"]
    expected = "idle" if target == "simulator" else "disconnected"
    assert machine["state"] == expected
    body = packaged()
    feed(monkeypatch, body)
    approved = update(setup_data, body)
    assert client.post("/api/system/updates", json=approved).json()["code"] == "unmanaged"
    client.app.state.request_exit = lambda flag: pytest.fail("No automated service restart")
    assert (
        client.post("/api/system/updates", json={**approved, "channel": "stable"}).json()["code"]
        == "releaseInvalid"
    )
    response = client.post("/api/system/updates", json=approved)
    assert response.status_code == 200, response.text
    assert response.json()["release"]["sha256"] == digest(body)
    assert response.json()["backup"]["id"].startswith("r")
    files = list((tmp_path / "updates").glob("*.tar.gz"))
    assert len(files) == 1 and files[0].read_bytes() == body
    assert not (tmp_path / "install.sh").exists()
    assert client.app.state.service.machine.key == target
    assert client.get("/api/status").json()["machine"]["state"] == expected


@pytest.mark.parametrize("case", ["first", "later", "digest", "damaged", "capture"])
@pytest.mark.usefixtures("example_profiles")
def test_public_upgrade_gate_keeps_the_selected_version(
    client, setup_data, monkeypatch, tmp_path, case
):
    """Drive the CI upgrade client through the real API without an installer or a live URL."""
    import importlib
    import urllib.error
    from pathlib import Path

    from openlaserpi import VERSION

    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[2] / "scripts"))
    upgrade = importlib.import_module("check_upgrade")
    monkeypatch.setattr(upgrade, "OLD", VERSION)
    monkeypatch.setattr(upgrade, "run", lambda *_: pytest.fail("No platform command"))
    client.app.state.request_exit = lambda _: pytest.fail("No service stop")
    program = packaged()
    rows = feed(monkeypatch, program, download=b"incomplete" if case == "damaged" else None)
    if case != "later":
        del rows[1:]
    if case == "digest":
        rows[0]["assets"][0]["digest"] = "sha256:" + "7" * 64
    calls = []

    def handle(request, timeout):
        path = request.selector
        assert request.full_url.startswith(upgrade.API)
        assert 0 < timeout <= 120
        response = client.request(
            request.get_method(), path, headers=dict(request.header_items()), content=request.data
        )
        calls.append((path, response.status_code))
        if response.is_error:
            raise urllib.error.HTTPError(
                path, response.status_code, "status", {}, io.BytesIO(response.content)
            )
        if path.startswith("/api/system/backups/") and case == "capture":
            return io.BytesIO(response.content[:-1])
        return io.BytesIO(response.content)

    loop = upgrade.Local()
    loop.open = handle
    request = upgrade.approval(NEXT, digest(program), setup_data["password"])
    assert loop.request("profiles/sculpfun-s30/select", {})["machine"]["state"] == "disconnected"
    # Alpha 1 blocked any physical profile. The current service allows maintenance
    # after a clean disconnect, but must reject a persisted, unresolved USB session.
    db = client.app.state.service.db
    client.portal.call(db.set, "usbActive", {"profile": "sculpfun-s30", "revision": 1})
    upgrade.expect_blocked(loop, request)
    assert not (tmp_path / "updates").exists() and loop.request("system/backups") == []
    client.portal.call(db.set, "usbActive", None)
    assert loop.request("profiles/simulator/select", {})["machine"]["state"] == "idle"
    if case == "damaged":
        with pytest.raises(urllib.error.HTTPError):
            upgrade.stage_public(loop, request)
        assert not loop.request("system/backups")
    elif case in ("digest", "capture"):
        with pytest.raises(AssertionError):
            upgrade.stage_public(loop, request)
    else:
        upgrade.stage_public(loop, request)
    saved = list((tmp_path / "updates").glob("*"))
    if case in ("digest", "damaged"):
        assert not saved
    else:
        [archive] = saved
        assert archive.read_bytes() == program
        assert archive.name == "openlaserpi-" + NEXT + "-server.tar.gz"
    assert ("/api/system/updates", 409) in calls
    assert loop.request("health")["version"] == VERSION


def test_recheck_download_and_machine_gate(client, setup_data, monkeypatch, tmp_path):
    body = packaged()
    client.app.state.request_exit = lambda flag: pytest.fail("No restart")
    rows = feed(monkeypatch, body, download=b"stale")
    request = update(setup_data, body)
    assert client.post("/api/system/updates", json=request).json()["code"] == "releaseInvalid"
    rows[0]["assets"][0]["digest"] = "sha256:" + "f" * 64
    assert client.post("/api/system/updates", json=request).json()["code"] == "releaseInvalid"
    assert not list((tmp_path / "updates").iterdir())
    assert not client.get("/api/system/backups").json()
    assert client.post("/api/machine/inject", json={"kind": "alarm"}).status_code == 200
    assert client.post("/api/system/updates", json=request).json()["code"] == "unsafeState"
    payload = {"password": setup_data["password"], "confirmation": "RESTART"}
    assert client.post("/api/system/service", json=payload).json()["code"] == "unsafeState"


@pytest.mark.parametrize(("command", "restart"), [("RESTART", True), ("STOP", False)])
def test_native_stop_requires_reauthentication(client, setup_data, command, restart):
    payload = {"confirmation": command, "password": setup_data["password"]}
    assert client.post("/api/system/service", json=payload).status_code == 409
    called = []
    client.app.state.request_exit = called.append
    assert (
        client.post("/api/system/service", json={**payload, "password": "wrong"}).status_code == 403
    )
    assert not called
    assert client.post("/api/system/service", json=payload).status_code == 200
    assert called == [restart]
    assert client.post("/api/machine/control", json={"action": "home"}).status_code == 503


@pytest.fixture
def desktop_build(monkeypatch, tmp_path):
    import importlib
    from pathlib import Path

    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[2] / "scripts"))
    build = importlib.import_module("package_setup")
    server = tmp_path / f"openlaserpi-{build.V}-server.tar.gz"
    content = packaged(build.V)
    server.write_bytes(content)
    sha = digest(content)
    server.with_suffix(".gz.sha256").write_text(f"{sha}  {server.name}\n", encoding="ascii")
    monkeypatch.setenv("OLP_TEST_SERVER_HASH", sha)
    return build, server, sha


def test_bundle_matches_origin_job(desktop_build):
    build, server, sha = desktop_build
    assert build.inspect_server(server) == sha


@pytest.mark.parametrize(
    "reason", ["record", "checksum", "different", "invalid", "link", "missing"]
)
def test_mismatching_desktop_server_is_not_frozen(desktop_build, reason, monkeypatch, tmp_path):
    build, server, sha = desktop_build
    side = server.with_suffix(".gz.sha256")
    if reason == "record":
        side.write_text(f"{sha}  wrong.tar.gz\n")
    elif reason == "checksum":
        server.write_bytes(server.read_bytes() + b"unexpected change")
    elif reason == "different":
        monkeypatch.setenv("OLP_TEST_SERVER_HASH", "0" * 64)
    elif reason == "invalid":
        bad = packaged(build.V, bad="bad", link=True)
        side.write_text(f"{digest(bad)}  {server.name}\n")
        monkeypatch.setenv("OLP_TEST_SERVER_HASH", digest(bad))
        server.write_bytes(bad)
    elif reason == "link":
        original = server.rename(tmp_path / "original")
        server.symlink_to(original)
    elif reason == "missing":
        side.unlink()
    with pytest.raises((RuntimeError, releases.InvalidRelease)):
        build.inspect_server(server)


def test_native_packaging_reports_stalled_stage(desktop_build, capsys):
    import sys

    build, _, _ = desktop_build
    with pytest.raises(RuntimeError, match="during packaging test"):
        build.run(
            "packaging test", sys.executable, "-I", "-c", "import time; time.sleep(10)", timeout=0.1
        )
    assert "Starting packaging test" in capsys.readouterr().out


def test_frozen_interpreter_needs_verified_tls(desktop_build):
    import sys

    build, _, _ = desktop_build
    with pytest.raises(RuntimeError, match="TLS did not initialize"):
        build.run(
            "frozen application self-test",
            sys.executable,
            "-I",
            "-c",
            "raise SystemExit(22)",
            timeout=4,
        )


@pytest.mark.parametrize("mode", [None, "0", "1", "mismatched", "missing", "unknown"])
def test_installed_application_never_downloads_by_default(monkeypatch, tmp_path, mode):
    import importlib
    from pathlib import Path

    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[2] / "scripts"))
    installed = importlib.import_module("check_installed_setup")
    calls = []
    program = tmp_path / "Application Here"
    monkeypatch.setattr(installed, "run", lambda *args: calls.append(args))
    monkeypatch.delenv("OLP_TEST_INSTALLED_IMAGE", raising=False)
    monkeypatch.delenv("OLP_TEST_IMAGE_HASH", raising=False)
    monkeypatch.setenv("OLP_TEST_SERVER_HASH", "1" * 64)
    if mode:
        monkeypatch.setenv(
            "OLP_TEST_INSTALLED_IMAGE", "1" if mode in ("mismatched", "missing") else mode
        )
    if mode != "missing":
        monkeypatch.setenv("OLP_TEST_IMAGE_HASH", "z" if mode == "mismatched" else "2" * 64)
    if mode in ("mismatched", "missing", "unknown"):
        with pytest.raises(SystemExit, match="both independent"):
            installed.check(program)
    else:
        installed.check(program)
    assert calls[0] == (program, "--self-test", 100)
    assert calls[1:] == ([(program, "--self-test-image", 1050)] if mode == "1" else [])


@pytest.mark.parametrize("code", [12, 14, 17, 19, 20, 22, 38])
def test_installed_application_returns_nonzero_diagnostics(monkeypatch, tmp_path, code):
    import importlib
    from pathlib import Path
    from types import SimpleNamespace

    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[2] / "scripts"))
    installed = importlib.import_module("check_installed_setup")
    monkeypatch.setattr(
        installed.subprocess, "run", lambda *args, **kwargs: SimpleNamespace(returncode=code)
    )
    with pytest.raises(SystemExit, match=f"exit {code}"):
        installed.run(tmp_path / "Setup", "--self-test-image", 1050)


def test_release_impact_uses_only_declared_protocols_and_visible_local_names(client, monkeypatch):
    entries = feed(monkeypatch, packaged())
    url = "/api/system/releases"
    assert client.post(url).json()["impact"] == {
        "minimum": None,
        "meetsMinimum": None,
        "protocols": None,
        "usb": None,
    }
    entries[1]["body"] = (
        "Minimum OpenLaserPi: 0.0.1\r\nAffected protocols: simulator, grbl\r\n"
        "USB setup: review\nUpdates do not include setup notes here."
    )
    impact = client.post(url).json()["impact"]
    assert impact["minimum"] == "0.0.1" and impact["meetsMinimum"] is True
    assert impact["protocols"] == ["grbl", "simulator"] and impact["usb"] == "review"
    assert impact["profiles"] == [
        item["data"]["name"]
        for item in client.get("/api/profiles").json()
        if item["data"]["protocol"] in impact["protocols"]
    ]
    assert impact["profiles"]
    entries[1]["body"] = (
        "Minimum OpenLaserPi: 99.0.0\nAffected protocols: none\nUSB setup: unchanged"
    )
    impact = client.post(url).json()["impact"]
    assert impact["meetsMinimum"] is False
    assert impact["protocols"] == [] and impact["profiles"] == []
    result = releases.impact(
        "USB setup: review\nUSB setup: unchanged\nMinimum OpenLaserPi: 1.2\n"
        "Affected protocols: grbl, unrecognized",
        STABLE,
    )
    assert all(value is None for value in result.values())
