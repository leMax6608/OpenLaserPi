import json
import subprocess
from pathlib import Path

from fastapi.testclient import TestClient
from openlaserpi.core import Config
from openlaserpi.main import create_app

ROOT = Path(__file__).resolve().parents[2]


def test_maintenance_guard(tmp_path, setup_data, observed):
    guard = tmp_path / "maintenance"
    app = create_app(Config(tmp_path, tmp_path / "web", maintenance=guard))
    with TestClient(app, headers={"x-openlaserpi": "1"}) as c:
        assert c.post("/api/setup", json=setup_data).status_code == 200
        assert not c.get("/api/health").json()["safe"]
        guard.touch()
        assert c.get("/api/health").json()["safe"]
        assert c.post("/api/machine/control", json={"action": "home"}).status_code == 503
        guard.unlink()
        assert (
            c.post("/api/machine/control", json=observed(c, "jog", delta=50, speed=5)).status_code
            == 200
        )
        guard.touch()
        assert not c.get("/api/health").json()["safe"]
        assert c.post("/api/machine/control", json={"action": "abort"}).status_code == 200
        guard.unlink()
        assert c.post("/api/machine/inject", json={"kind": "linkLost"}).status_code == 200
        guard.touch()
        assert not c.get("/api/health").json()["safe"]


def test_installer_shell_syntax():
    for path in [
        "install.sh",
        "uninstall.sh",
        "deployment/raspberry-pi/maintenance.sh",
        "deployment/raspberry-pi/network.sh",
        "deployment/raspberry-pi/runtime.sh",
        "scripts/test_linux.sh",
        "scripts/check_ha.sh",
    ]:
        subprocess.run(["bash", "-n", str(ROOT / path)], check=True)
    for path in ["install.sh", "uninstall.sh"]:
        subprocess.run(["bash", str(ROOT / path), "--help"], check=True)
    invalid = subprocess.run(
        ["bash", str(ROOT / "uninstall.sh"), "--purge"], capture_output=True, check=False
    )
    assert invalid.returncode != 0 and b"--confirm-data-loss" in invalid.stderr


def test_refuse_ambiguous_offline_flags():
    for flags, part in (
        (["--offline=/missing"], "trusted"),
        (["--sha256=" + "0" * 64], "trusted"),
        (["--offline=/missing", "--sha256=" + "0" * 64, "--install-deps"], "prerequisites"),
        (["--wheelhouse=https://invalid.example/path"], "local absolute"),
        (["--wheelhouse=relative"], "local absolute"),
    ):
        result = subprocess.run(
            ["bash", str(ROOT / "install.sh"), *flags], capture_output=True, check=False, text=True
        )
        assert result.returncode and part in result.stderr


def test_declared_dependencies_hashed():
    requirements = (ROOT / "deployment/requirements.txt").read_text()
    for entry in requirements.replace("\\\n", "").splitlines():
        if entry.strip():
            assert "==" in entry and "--hash=sha256:" in entry
    assert (
        "node_modules"
        not in json.loads((ROOT / "frontend/package.json").read_text())["dependencies"]
    )
