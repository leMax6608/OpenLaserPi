"""Reproducible server verification without making a network request or running an installer."""

import io
import json
import tarfile

import pytest
from openlaserpi.core import digest
from openlaserpi.system import releases

NEXT = "0.1.0-alpha.2"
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


def test_stage_verified_package_and_backup(client, setup_data, monkeypatch, tmp_path):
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
