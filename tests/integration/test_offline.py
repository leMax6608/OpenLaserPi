"""Verify the offline pack contract and its simulator smoke test."""

import hashlib
import importlib.util
import json
import os
import subprocess
import sys
import tomllib
import zipfile
from pathlib import Path

import pytest
from openlaserpi.core import Config

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location(
    "offline", ROOT / "deployment/raspberry-pi/offline.py"
)
offline = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(offline)


def test_explicit_state_does_not_need_a_home_directory(monkeypatch, tmp_path):
    monkeypatch.setenv("OLP_DATA", str(tmp_path))
    monkeypatch.setattr(Path, "home", lambda: pytest.fail("No home for this service UID"))
    assert Config.from_env().root == tmp_path.resolve()


@pytest.mark.skipif(sys.platform == "win32", reason="Linux smoke test passes a POSIX socket")
def test_offline_harness_reaches_job_completion_and_backup(tmp_path):
    """Run the actual script used by the image, wheel and container gates on every PR."""
    result = subprocess.run(
        [sys.executable, str(ROOT / "scripts/check_wheels.py")],
        cwd=tmp_path,
        env={
            "PATH": os.environ["PATH"],
            "PYTHONPATH": str(ROOT / "backend"),
            "PYTHONDONTWRITEBYTECODE": "1",
            "TMPDIR": str(tmp_path),
        },
        capture_output=True,
        text=True,
        timeout=120,
        check=True,
    )
    assert "Offline server verified" in result.stdout


@pytest.mark.parametrize("arch", ["armv7l", "aarch64", "x86_64"])
@pytest.mark.parametrize("abi", ["cp311", "cp313"])
def test_locked_artifact_inventory(arch, abi):
    packages = tomllib.loads((ROOT / "uv.lock").read_text())["package"]
    deps = offline.requirements()
    chosen = {}
    for item in packages:
        name = item["name"]
        if name not in deps:
            continue
        if arch == "armv7l" and name in offline.REBUILT:
            assert item["sdist"]["hash"][7:] in deps[name][1]
            chosen[name + "-" + item["version"] + "-" + abi + "-" + abi + "-linux_armv7l.whl"] = (
                "d" * 64
            )
            continue
        for w in item.get("wheels", ()):
            key = w["url"].split("/")[-1]
            native = (
                arch in key
                and "manylinux" in key
                and (abi + "-" + abi + "-" in key or "cp311-abi3" in key or "cp36-abi3" in key)
            )
            if key.endswith("-none-any.whl") or native:
                chosen[key] = w["hash"][7:]
                break
        else:
            pytest.fail(f"Missing wheel for {name} {abi} {arch}")
    lines = offline.inspect_wheels(chosen, "armhf" if arch == "armv7l" else arch)
    assert len(lines.splitlines()) == len(deps)
    assert all(" --hash=sha256:" in line for line in lines.splitlines())


PLATFORM = {
    "arch": "armhf",
    "release": "trixie",
    "python": "cp313",
    "version": "0.1.0-alpha.1",
    "lock": "fixture",
}
WHEEL = "pillow-13.0.0-cp313-cp313-linux_armv7l.whl"
OTHER = "pyserial-3.5-py3-none-any.whl"
BODY = b"portable fixture"


def pack(folder, files):
    path = folder / "wheels.zip"
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr("openlaserpi.json", json.dumps(PLATFORM))
        for name, value in files.items():
            archive.writestr(name, value)
    return path, hashlib.sha256(path.read_bytes()).hexdigest()


@pytest.fixture
def limited(tmp_path, monkeypatch):
    digest = hashlib.sha256(BODY).hexdigest()
    lock = tmp_path / "pinned"
    lock.write_text(
        f"pillow==13.0.0 --hash=sha256:{'a' * 64}\npyserial==3.5 --hash=sha256:{digest}\n"
    )
    monkeypatch.setattr(offline, "LOCK", lock)
    return {WHEEL: b"unexecuted target build", OTHER: BODY}


def test_prepares_only_pinned_local_wheels(tmp_path, limited):
    file, sha = pack(tmp_path, limited)
    dest = tmp_path / "wheels"
    offline.verify(file, sha, dest, PLATFORM)
    assert (dest / WHEEL).read_bytes() == limited[WHEEL]
    lines = (dest / "requirements.txt").read_text().splitlines()
    assert lines == [
        f"{name} --hash=sha256:{hashlib.sha256(data).hexdigest()}"
        for name, data in zip(("pillow==13.0.0", "pyserial==3.5"), limited.values(), strict=True)
    ]


@pytest.mark.parametrize(
    "condition",
    ["path", "pin", "hash", "extra", "missing", "abi", "arch", "digest", "existing", "link"],
)
def test_invalid_pack_cannot_produce_a_requirements_file(tmp_path, limited, condition):
    dest = tmp_path / "wheels"
    if condition == "path":
        limited["../outside"] = b"bad"
    elif condition == "pin":
        limited[OTHER.replace("3.5", "3.4")] = limited.pop(OTHER)
    elif condition == "hash":
        limited[OTHER] = b"altered"
    elif condition == "extra":
        limited["unused-1.0-py3-none-any.whl"] = b"extra"
    elif condition == "missing":
        del limited[OTHER]
    elif condition == "abi":
        limited[WHEEL.replace("armv7l", "aarch64")] = limited.pop(WHEEL)
    elif condition == "existing":
        dest.mkdir()
    path, sha = pack(tmp_path, limited)
    if condition == "link":
        link = tmp_path / "link"
        link.symlink_to(path)
        path = link
    if condition == "digest":
        sha = "0" * 64
    with pytest.raises((ValueError, OSError)):
        offline.verify(
            path, sha, dest, {**PLATFORM, "arch": "arm64"} if condition == "arch" else PLATFORM
        )
    assert not (dest / "requirements.txt").exists()
    assert not (tmp_path / "outside").exists()
