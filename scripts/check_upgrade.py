"""Exercise native upgrades on a fresh hosted VM, with optional public release staging."""

import hashlib
import http.cookiejar
import json
import os
import secrets
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = Path("/opt/openlaserpi")
STATE = Path("/var/lib/openlaserpi")
API = "http://127.0.0.1:8787/api/"
OLD = "0.1.0-alpha.1"
PIN = "70e550ce3ec7b19ac50ff89148f2006a3d3e9eca984e6cbf8b9368bc24bc5f1d"
GCODE = b"G90 G21\nM5\nG0 X4 Y12\n"


class Local:
    def __init__(self):
        self.open = urllib.request.build_opener(
            urllib.request.ProxyHandler({}),
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()),
        ).open

    def request(self, route, body=None, method=None, mime="application/json", raw=False):
        if body is not None and not isinstance(body, bytes):
            body = json.dumps(body).encode()
        request = urllib.request.Request(
            API + route,
            data=body,
            headers={"X-OpenLaserPi": "1", "Content-Type": mime},
            method=method,
        )
        timeout = 120 if route == "system/updates" else 30
        with self.open(request, timeout=timeout) as r:
            return r.read() if raw else json.load(r)

    def verify(self, version, schema):
        assert self.request("health") == {
            "ok": True,
            "version": version,
            "maintenance": False,
            "safe": False,
        }
        actual = output(
            "sudo",
            "-u",
            "openlaserpi",
            "/usr/bin/python3",
            "-I",
            "-c",
            "import sqlite3;db=sqlite3.connect('file:/var/lib/openlaserpi/state.sqlite?mode=ro',uri=True);"
            "print(db.execute('PRAGMA user_version').fetchone()[0])",
        )
        assert int(actual) == schema

    def upload(self):
        boundary = secrets.token_hex(18)
        parts = [
            b"--" + boundary.encode(),
            b'Content-Disposition: form-data; name="file"; filename="wood.nc"',
            b"Content-Type: application/octet-stream",
            b"",
            GCODE,
            b"--" + boundary.encode() + b"--",
            b"",
        ]
        return self.request(
            "files", b"\r\n".join(parts), mime="multipart/form-data; boundary=" + boundary
        )["id"]


def output(*args):
    return subprocess.check_output(args, timeout=60).strip()


def run(*args):
    subprocess.run(args, timeout=480, check=True)


def install(directory, *args, refusal=None):
    cmd = ["sudo", "bash", directory / "install.sh", *args]
    if refusal is None:
        run(*cmd)
    else:
        response = subprocess.run(cmd, capture_output=True, timeout=30)
        assert response.returncode != 0 and refusal in response.stderr
        assert not Path("/run/openlaserpi.maintenance").exists()


def extract_candidate(old, archive, new, version, digest):
    """Use exactly the updater that shipped with the pinned starting release."""
    run(
        sys.executable,
        "-I",
        "-B",
        "-c",
        """
import sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
from openlaserpi import VERSION
from openlaserpi.system import releases
source = Path(sys.argv[2])
entry = releases.Release(sys.argv[4], sys.argv[5], source.stat().st_size)
assert VERSION == sys.argv[6] and entry.filename == source.name
releases.validate_archive(source, entry, Path(sys.argv[3]))
""",
        old / "backend",
        archive,
        new,
        version,
        digest,
        OLD,
    )


def approval(version, digest, password):
    return {
        "version": version,
        "sha256": digest,
        "channel": "preview",
        "confirmation": "UPDATE",
        "password": password,
    }


def expect_blocked(client, request):
    try:
        client.request("system/updates", request)
    except urllib.error.HTTPError as error:
        with error:
            assert error.code == 409 and json.load(error)["code"] == "unsafeState"
    else:
        raise AssertionError("A disconnected machine allowed update staging")


def stage_public(client, request):
    """Exercise the old service with the public asset pinned by the installation workflow."""
    version, digest = request["version"], request["sha256"]
    discovery = client.request("system/releases?channel=preview", {})
    assert discovery["current"] == OLD and discovery["newer"]
    # A later preview may exist on a manual rerun. Always request the pinned version.
    if discovery["latest"]["version"] == version:
        assert discovery["latest"]["sha256"] == digest
    response = client.request("system/updates", request)
    assert response["release"]["version"] == version and response["release"]["sha256"] == digest
    backup = response["backup"]
    encrypted = client.request("system/backups/" + backup["id"], raw=True)
    assert encrypted.startswith(b"OLP-BACKUP\x01")
    assert hashlib.sha256(encrypted).hexdigest() == backup["sha256"]
    assert client.request("status")["machine"]["state"] == "idle"


def apply_public(version, digest):
    archive = STATE / "updates" / f"openlaserpi-{version}-server.tar.gz"
    actual = output("sudo", "-u", "openlaserpi", "sha256sum", archive)
    assert actual.split()[0].decode("ascii") == digest
    print("Old server staged the pinned archive and made an encrypted backup.", flush=True)
    run(
        "sudo",
        "/usr/bin/python3",
        "-I",
        BASE / "current/deployment/raspberry-pi/apply_update.py",
        version,
        digest,
    )
    print(
        "Installed the staged update through the previous release's local apply tool.", flush=True
    )


def unpack(root, folder):
    first = root / f"openlaserpi-{OLD}-server.tar.gz"
    run(
        "curl",
        "-fLsS",
        "--proto",
        "=https",
        "--proto-redir",
        "=https",
        "--retry",
        "3",
        "-o",
        first,
        f"https://github.com/leMax6608/OpenLaserPi/releases/download/v{OLD}/{first.name}",
    )
    assert hashlib.sha256(first.read_bytes()).hexdigest() == PIN
    version = output(sys.executable, "-I", ROOT / "scripts/package_server.py", "--version").decode()
    assert version != OLD
    second = folder / f"openlaserpi-{version}-server.tar.gz"
    assert second.is_file() and not second.is_symlink() and second.stat().st_size <= 32 * 1024**2
    digest = hashlib.sha256(second.read_bytes()).hexdigest()
    assert second.with_suffix(".gz.sha256").read_text() == f"{digest}  {second.name}\n"
    old, new = root / f"openlaserpi-{OLD}", root / f"openlaserpi-{version}"
    run("tar", "-xzf", first, "-C", root)
    new.mkdir()
    extract_candidate(old, second, new, version, digest)
    print("The pinned original updater validated and extracted the full candidate.", flush=True)
    return old, new, version, digest


def verify_upgrade(root, published):
    old, new, version, digest = unpack(root, ROOT / "artifacts")
    install(old, "--install-deps")
    client = Local()
    client.verify(OLD, 6)
    login = {"name": "Test", "password": secrets.token_urlsafe(27)}
    client.request(
        "setup",
        {**login, "mode": "simulation", "profile": "simulator", "safety": True, "language": "de"},
    )
    preset = client.request(
        "materials",
        {
            "name": "Wood 4 mm",
            "thickness": 4,
            "category": "Wood",
            "version": 1,
            "personal": True,
            "favorite": True,
            "settings": {"operation": "cut", "speed": 400, "power": 0},
        },
    )
    assert preset["data"]["favorite"] and preset["data"]["personal"]
    key = client.upload()
    file = "files/" + key
    camera = client.request("cameras", {"name": "Chart", "provider": "chart", "enabled": True})
    photo = "captures/" + client.request("cameras/" + camera["id"] + "/snapshot", {})["id"]
    jpeg = client.request(photo, raw=True)
    assert jpeg.startswith(b"\xff\xd8")
    # Select a locked, unconnected profile. Never open a serial port.
    state = client.request("profiles/sculpfun-s30/select", {})["machine"]
    assert state["state"] == "disconnected" and not state["simulation"]
    update = approval(version, digest, login["password"])
    expect_blocked(client, update)
    run("sudo", "test", "!", "-e", STATE / "updates" / f"openlaserpi-{version}-server.tar.gz")
    install(new, refusal=b"Server busy or machine state unknown")
    client.verify(OLD, 6)
    state = client.request("profiles/simulator/select", {})["machine"]
    assert state["state"] == "idle" and state["simulation"]
    print("Blocked an upgrade while the selected machine was disconnected.", flush=True)
    if published:
        stage_public(client, update)
        client.verify(OLD, 6)
        apply_public(version, digest)
    else:
        install(new)
    schema = len(list((new / "backend/migrations").glob("*.sql")))
    assert schema >= 8
    client.verify(version, schema)
    assert any(
        p["id"] == preset["id"] and p["data"]["favorite"] for p in client.request("materials")
    )
    assert client.request(file + "/download", raw=True) == GCODE
    assert client.request(photo, raw=True) == jpeg
    # Produce a separate material version after the upgrade. Its history
    # should exist only on the newer side of the rollback boundary.
    oak = client.request("materials", {**preset["data"], "name": "Oak", "variant": "A"})
    route = "materials/" + oak["id"]
    revised = client.request(
        route + "?revision=1",
        {**oak["data"], "variant": "B"},
        method="PUT",
    )
    versions = client.request(route + "/history")
    assert versions["current"] == revised and versions["previous"][0]["data"]["variant"] == "A"
    print("Verified first public upgrade, wood settings and archived revisions.", flush=True)
    client.request(photo, method="DELETE")
    client.request(file, method="DELETE")
    client.request("studio/materials/" + preset["id"] + "?revision=1", method="DELETE")
    run("sudo", "test", "!", "-e", STATE / "blobs" / hashlib.sha256(GCODE).hexdigest())
    run("sudo", "test", "!", "-e", STATE / (photo + ".jpg"))
    client.request("folders", {"name": "Updated"})
    install(new, "--rollback")
    client.verify(OLD, 6)
    try:
        client.request("me")
    except urllib.error.HTTPError as error:
        assert error.code == 401
    else:
        raise AssertionError("Previous session was still valid")
    client.request("login", login)
    assert client.request(file + "/download", raw=True) == GCODE
    assert client.request(photo, raw=True) == jpeg
    assert preset in client.request("materials")
    assert all(p["id"] != oak["id"] for p in client.request("materials"))
    assert client.request("files")["folders"] == []
    assert not client.request("cameras")[0]["enabled"]
    assert client.request("status")["machine"]["state"] == "idle"
    install(new, "--rollback", refusal=b"belongs to another installation")
    print(
        "Verified schema 6, revoked session, recovered files, capture and private preset.",
        flush=True,
    )
    install(new)
    client.verify(version, schema)
    assert client.request(file + "/download", raw=True) == GCODE
    backup = subprocess.check_output(["sudo", "cat", BASE / "rescue/state.olpb"], timeout=30)
    assert backup.startswith(b"OLP-BACKUP\x01")
    response = client.request("system/backups/import", backup, mime="application/octet-stream")
    assert response["sha256"] == hashlib.sha256(backup).hexdigest()
    client.request(
        "system/backups/" + response["id"] + "/restore",
        {"password": login["password"], "confirmation": "RESTORE", "sha256": response["sha256"]},
    )
    client.request("login", login)
    assert client.request("files")["folders"] == ["Updated"]
    assert all(p["id"] != preset["id"] for p in client.request("materials"))
    assert client.request(route + "/history") == versions
    restored = client.request(route + "/restore", {"revision": 2, "source": 1, "confirm": True})
    assert restored["revision"] == 3 and restored["data"]["variant"] == "A"
    assert restored["data"]["personal"] and restored["data"]["favorite"]
    print(
        f"Reinstalled schema {schema} and restored newer changes from the encrypted rescue.",
        flush=True,
    )
    run("sudo", "bash", new / "uninstall.sh", "--purge", "--confirm-data-loss")


def main():
    if sys.argv[1:] not in ([], ["--published"]):
        raise SystemExit("Expected no option or --published")
    if not (
        __debug__
        and os.environ.get("GITHUB_ACTIONS") == "true"
        and os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted"
        and os.geteuid() != 0
        and not BASE.exists()
        and not STATE.exists()
        and not Path("/etc/openlaserpi").exists()
        and not Path("/etc/systemd/system/openlaserpi.service").exists()
        and subprocess.run(["id", "openlaserpi"], capture_output=True).returncode != 0
    ):
        raise SystemExit("A clean, disposable GitHub-hosted Linux runner is required.")
    with tempfile.TemporaryDirectory(dir=os.environ["RUNNER_TEMP"]) as folder:
        verify_upgrade(Path(folder), sys.argv[1:] == ["--published"])


if __name__ == "__main__":
    main()
