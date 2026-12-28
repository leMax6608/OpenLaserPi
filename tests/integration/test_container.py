import hashlib
import json
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture
def container(monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT / "scripts"))
    import package_container

    return package_container


@pytest.mark.parametrize("arch", ["arm64", "amd64"])
def test_standalone_compose_uses_the_same_unprivileged_runtime(container, arch):
    original = (ROOT / "docker-compose.yml").read_text()
    tag = "openlaserpi:test"
    result = container.compose(original, tag, arch)
    assert "build:" not in result and "pull_policy: never" in result
    assert "image: " + tag in result and "platform: linux/" + arch in result
    assert "127.0.0.1:8787:8787" in result
    assert "openlaserpi-state:/var/lib/openlaserpi" in result
    assert "read_only: true" in result and "cap_drop: [ALL]" in result
    assert "privileged:" not in result and "devices:" not in result


@pytest.mark.parametrize(
    "tag,arch,extra",
    [
        ("ubuntu:tag", "amd64", ""),
        ("openlaserpi:tag", "armhf", ""),
        ("openlaserpi:tag", "arm64", "privileged: true"),
        ("openlaserpi:tag", "arm64", "env_file: .env"),
    ],
)
def test_unexpected_content_is_not_exported(container, tag, arch, extra):
    with pytest.raises(ValueError):
        container.compose((ROOT / "docker-compose.yml").read_text() + extra, tag, arch)


def test_checksums_exclude_unrelated_files_and_reject_links(container, tmp_path):
    with pytest.raises(ValueError):
        container.build(tmp_path, "arm64")
    for name in ("openlaserpi.tar.gz", "image.json", "compose.yaml", "unrelated"):
        (tmp_path / name).write_text(name)
    hashes = container.manifest(tmp_path)
    assert len(hashes.splitlines()) == 3 and "unrelated" not in hashes
    assert hashlib.sha256(b"image.json").hexdigest() in hashes
    (tmp_path / "compose.yaml").unlink()
    (tmp_path / "compose.yaml").symlink_to(tmp_path / "unrelated")
    with pytest.raises(ValueError):
        container.manifest(tmp_path)


def test_arch_and_identity_before_export(container, monkeypatch):
    tag = "openlaserpi:test"
    entry = {
        "Os": "linux",
        "Architecture": "arm64",
        "Id": "sha256:" + "d" * 64,
        "RepoTags": [tag],
        "Config": {
            "User": "11073:11073",
            "Entrypoint": ["python", "-m", "openlaserpi.main"],
            "Healthcheck": {"Test": ["CMD", "check"]},
        },
    }
    monkeypatch.setattr(subprocess, "check_output", lambda args: json.dumps([entry]))
    assert container.inspect(tag, "arm64") == entry["Id"]
    with pytest.raises(ValueError):
        container.inspect(tag, "amd64")
    entry["Config"]["User"] = "root"
    with pytest.raises(ValueError):
        container.inspect(tag, "arm64")


def test_host_runner_check_refuses_developer_machine():
    if sys.platform == "win32":
        pytest.skip("This is a Linux-only CI harness")
    result = subprocess.run(
        [sys.executable, str(ROOT / "scripts/check_container.py")],
        env={},
        capture_output=True,
        timeout=15,
    )
    assert result.returncode != 0 and b"Requires a clean hosted test runner" in result.stderr


@pytest.fixture
def guard(tmp_path, monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT / "deployment/docker"))
    import maintenance

    monkeypatch.setattr(maintenance, "GUARD", tmp_path / "compose.lock")
    monkeypatch.setenv("OLP_MAINTENANCE", str(maintenance.GUARD))
    monkeypatch.setattr(maintenance, "authorized", lambda: True)
    return maintenance


def test_compose_maintenance_checks_the_service_and_guards_writes(
    guard, tmp_path, setup_data, observed, monkeypatch
):
    from fastapi.testclient import TestClient
    from openlaserpi.core import Config
    from openlaserpi.main import create_app

    app = create_app(Config(tmp_path, tmp_path / "web", maintenance=guard.GUARD))
    with TestClient(app, headers={"x-openlaserpi": "1"}) as client:
        monkeypatch.setattr(guard, "status", lambda port: client.get("/api/health").json())
        assert client.post("/api/setup", json=setup_data).status_code == 200
        assert (
            client.post(
                "/api/machine/control", json=observed(client, "jog", delta=50, speed=5)
            ).status_code
            == 200
        )
        assert guard.execute("prepare") == "busy"
        assert not guard.GUARD.exists()
        assert client.post("/api/machine/control", json={"action": "abort"}).status_code == 200
        assert guard.execute("prepare") == "ready"
        assert guard.execute("prepare") == "exists"
        assert client.post("/api/machine/control", json=observed(client, "home")).status_code == 503
        assert client.get("/api/health").json()["safe"]
        assert guard.execute("cancel") == "cancel"
        assert not guard.GUARD.exists()


def test_no_compose_approval_on_incomplete_health_or_error(guard, monkeypatch, capsys):
    for status in ({"ok": True, "safe": True}, {"ok": True, "maintenance": True, "safe": 1}, {}):
        monkeypatch.setattr(guard, "status", lambda port, status=status: status)
        assert guard.run(["prepare", "de"]) == 1
        assert not guard.GUARD.exists()
    assert "Dienst" in capsys.readouterr().out

    def loss(port):
        raise ConnectionError

    monkeypatch.setattr(guard, "status", loss)
    assert guard.run(["prepare"]) == 1
    assert not guard.GUARD.exists()
    guard.GUARD.write_bytes(b"other")
    assert guard.run(["cancel"]) == 1
    assert guard.GUARD.read_bytes() == b"other"
