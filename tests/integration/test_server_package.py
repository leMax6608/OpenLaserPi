"""Exercise packaging with a private checkout and no dependency on a frontend build."""

import hashlib
import importlib.util
import json
import shutil
import subprocess
import sys
import tarfile
from pathlib import Path

import pytest
from openlaserpi.system.releases import Release, validate_archive


@pytest.fixture
def packer(tmp_path):
    root = Path(__file__).resolve().parents[2]
    script = "scripts/package_server.py"
    spec = importlib.util.spec_from_file_location("packer", root / script)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    base = tmp_path.resolve() / "source"
    for entry in (root / module.INVENTORY).read_text().splitlines():
        target = base / entry
        target.parent.mkdir(parents=True, exist_ok=True)
        if entry.startswith("frontend/dist/"):
            target.write_bytes(b"web fixture")
        else:
            shutil.copyfile(root / entry, target)
    web = base / "frontend/dist"
    (web / "assets").mkdir()
    pages = {
        "index.html": {
            "file": "assets/main-123HelLo.js",
            "isEntry": True,
            "css": ["assets/main-12345678.css"],
            "assets": ["assets/pdf.worker.min-0_L_vHx-.mjs", "assets/inter-01abc2b3.woff2"],
        }
    }
    (web / "bundle.json").write_text(json.dumps(pages))
    item = pages["index.html"]
    for path in [item["file"], *item["css"], *item["assets"]]:
        (web / path).write_text("fixture")
    module.ROOT = base
    return module


def test_reproducible_artifact_round_trip_and_local_files_excluded(packer, tmp_path):
    first = packer.package(tmp_path / "first")
    for item in (
        "profiles/machines/renamed.json",
        "frontend/dist/.env",
        "frontend/dist/assets/unknown-HmSt1234.js",
        "backend/openlaserpi/debug.py",
        "deployment/raspberry-pi/site-backup.zip",
        "deployment/systemd/private.conf",
    ):
        (packer.ROOT / item).write_text("untracked data")
    second = packer.package(tmp_path / "second")
    assert first.read_bytes() == second.read_bytes()
    with tarfile.open(first, "r:gz") as stored:
        assert all(b"untracked data" not in stored.extractfile(f).read() for f in stored)
    digest = hashlib.sha256(first.read_bytes()).hexdigest()
    assert first.with_suffix(".gz.sha256").read_text() == f"{digest}  {first.name}\n"
    release = Release(packer.version(), digest, first.stat().st_size)
    target = tmp_path / "fresh"
    validate_archive(first, release, target)
    assert (target / "docs/de/schnellstart.md").is_file()
    assert (target / "frontend/dist/assets/pdf.worker.min-0_L_vHx-.mjs").is_file()
    check = [sys.executable, "-I", str(target / "scripts/package_server.py"), "--verify"]
    subprocess.run(check, check=True, cwd=target)
    (target / "install.sh").write_bytes(b"changed")
    result = subprocess.run(check, capture_output=True, check=False)
    assert result.returncode and b"manifest" in result.stderr


@pytest.mark.parametrize("kind", ["file", "directory", "hardlink"])
def test_links_are_never_packaged(packer, kind, tmp_path):
    name = "profiles" if kind == "directory" else "install.sh"
    private = tmp_path / "data"
    target = packer.ROOT / name
    target.rename(private)
    if kind == "hardlink":
        target.hardlink_to(private)
    else:
        target.symlink_to(private)
    with pytest.raises(RuntimeError, match="link"):
        packer.paths()


@pytest.mark.parametrize(
    "asset",
    [
        "/etc/local",
        "assets/../../secret",
        "assets/site-12345678.js.map",
        "assets/password-12345678.json",
        "assets/../../x-12345678.js",
        "assets/folder/x-12345678.js",
        "assets/foo-12345678.js\nout",
    ],
)
def test_bundle_verifies_asset_names(packer, asset):
    (packer.ROOT / "frontend/dist/bundle.json").write_text(
        json.dumps({"index.html": {"isEntry": True, "file": asset}})
    )
    with pytest.raises(RuntimeError, match="asset"):
        packer.paths()


def test_no_unrecognized_entry_in_static_inventory(packer):
    with (packer.ROOT / packer.INVENTORY).open("a") as out:
        out.write("deployment/local.sqlite\n")
    with pytest.raises(RuntimeError, match="Unrecognized"):
        packer.paths()


def test_only_verified_compressed_counterparts_are_distributed(packer, tmp_path):
    import gzip

    web = packer.ROOT / packer.WEB
    script = web / "assets/main-123HelLo.js"
    body = b"const sample=true;\n" * 120
    script.write_bytes(body)
    gzip_file = script.with_suffix(".js.gz")
    encoded = gzip.compress(body, mtime=0)
    gzip_file.write_bytes(encoded)
    (web / "assets/unrelated-01234567.js.gz").write_bytes(b"unreviewed")
    assert gzip_file in packer.paths()
    assert "unrelated" not in packer.manifest()
    artifact = packer.package(tmp_path / "packed")
    with tarfile.open(artifact, "r:gz") as archive:
        compressed = [entry for entry in archive.getmembers() if entry.name.endswith(".js.gz")]
        assert len(compressed) == 1
        assert archive.extractfile(compressed[0]).read() == encoded
    for invalid in (
        encoded[:-2],
        encoded + b"extra",
        gzip.compress(b"another program", mtime=0),
        gzip.compress(body * 500, mtime=0),
        gzip.compress(body, mtime=88),
        encoded + gzip.compress(b"", mtime=0),
    ):
        gzip_file.write_bytes(invalid)
        with pytest.raises(RuntimeError, match="compressed asset"):
            packer.paths()
