"""Image creation never reads or writes a block device."""

import hashlib
import importlib.util
import json
import lzma
import struct
import subprocess
import sys
import zipfile
from dataclasses import replace
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location("prepare_image", ROOT / "scripts/prepare_image.py")
image = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(image)


def mbr():
    sector = bytearray(512)
    sector[510:] = b"\x55\xaa"
    struct.pack_into("<4xB3xII", sector, 446, 12, 1, 1)
    struct.pack_into("<4xB3xII", sector, 462, 0x83, 2, 4)
    return sector


def test_partition_table_and_both_digests(tmp_path):
    header = bytes(mbr()) + bytes(512)
    root = bytes(1080) + b"\x53\xef" + bytes(966)
    raw = header + root + bytes(513)
    blob = lzma.compress(raw)
    expected = hashlib.sha256(blob).hexdigest()
    base = tmp_path / "untouched"
    base.write_bytes(blob)
    image.verified_copy(base, tmp_path / "base.xz", len(blob), expected, len(blob))
    system = replace(
        image.distribution("arm64"),
        extract_size=len(raw),
        extract_sha256=hashlib.sha256(raw).hexdigest(),
    )
    image.unpack(tmp_path, system)
    assert (tmp_path / "boot").read_bytes() == header
    assert (tmp_path / "root").read_bytes() == root
    assert (tmp_path / "tail").read_bytes() == bytes(513)
    assert base.read_bytes() == blob


@pytest.mark.parametrize(
    "index,value", [(510, 0), (450, 0), (466, 10), (470, 1), (474, 10), (482, 3)]
)
def test_bad_partition_table(index, value):
    raw = mbr()
    raw[index] = value
    with pytest.raises(ValueError):
        image.layout(raw, 6 * 512)


def test_refuse_non_files_mismatch_and_overwrite(tmp_path):
    source = tmp_path / "file"
    source.write_bytes(b"fixture")
    link = tmp_path / "link"
    link.symlink_to(source)
    dest = tmp_path / "dest"
    for path in (link, tmp_path):
        with pytest.raises(ValueError, match="regular"):
            image.verified_copy(path, dest, 20, "0" * 64)
    with pytest.raises(ValueError, match="Digest"):
        image.verified_copy(source, dest, 20, "0" * 64)
    with pytest.raises(FileExistsError):
        image.verified_copy(source, dest, 20, image.digest(source))
    with pytest.raises(ValueError, match="too large"):
        image.verified_copy(source, tmp_path / "small", 1, image.digest(source))
    assert source.read_bytes() == b"fixture"


def test_reject_image_path_traversal_through_link(tmp_path):
    (tmp_path / "root").symlink_to(tmp_path / "file")
    with pytest.raises(ValueError, match="Regular"):
        image.tool(tmp_path, "debugfs", "-w")


def test_local_manifest_and_unit(tmp_path):
    name = tmp_path / "Example Folder/sample.img.xz"
    meta = image.portable.manifest(name, image.distribution("arm64"), 12, "a" * 64, 5, "b" * 64)
    os = meta["os_list"][0]
    assert os["url"] == name.as_uri() and os["image_download_sha256"] == "b" * 64
    assert os["init_format"] == "cloudinit-rpi"
    assert os["extract_size"] == 12 and os["extract_sha256"] == "a" * 64
    assert all("64bit" in tag for tag in os["devices"])
    for script in (
        "scripts/check_pi_image.sh",
        "deployment/image/provision.sh",
        "scripts/vm/boot.sh",
        "scripts/vm/guest-modules",
        "scripts/vm/guest.sh",
    ):
        subprocess.run(["bash", "-n", str(ROOT / script)], check=True)
    service = (image.MEDIA / image.UNIT).read_text()
    assert "ConditionPathExists=!" + image.SEED + "/attempted" in service
    assert "ExecStart=/bin/bash " + image.SEED + "/provision.sh" in service


def test_boot_timer_avoids_order_cycle():
    unit = (image.MEDIA / image.UNIT).read_text()
    timer = (image.MEDIA / image.TIMER).read_text()
    assert "WantedBy=" not in unit
    assert "multi-user.target cloud-final.service" in unit
    assert "WantedBy=timers.target" in timer
    assert "Unit=" + image.UNIT in timer and "OnBootSec=45s" in timer
    assert "ConditionPathExists=!" + image.SEED + "/attempted" in timer


def test_boot_space_excludes_reserved_blocks():
    stats = "Free blocks: 106582\nReserved block count: 30000\nBlock size: 4096"
    assert image.free_space(stats) == (106582 - 30000) * 4096
    assert image.free_space(stats) < 512 * image.CHUNK


def test_planned_swap_and_first_boot_need_separate_space():
    unit = 128 * image.CHUNK
    assert image.expansion(image.SEED_TARGET + 1) == 0
    assert image.expansion(image.SEED_TARGET - 1) == unit
    for available in (0, 100, 410, 1024, 1800, 2304):
        before = available * image.CHUNK
        growth = image.expansion(before)
        assert before + growth >= image.SEED_TARGET
        assert growth % unit == 0
    assert image.MINIMUM_FREE // 2 >= 1024 * image.CHUNK


@pytest.mark.parametrize("arch", ["arm64", "armhf"])
def test_linux_components_round_trip_through_portable_kit(tmp_path, arch):
    # No Linux binary, filesystem image, USB port or card reader is needed for this parity test.
    base = b"unchanged" * 2048
    target = b"a" + base[1:] + b"seed" * 512
    work = tmp_path / "work"
    work.mkdir()
    with lzma.open(work / "base.xz", "wb") as stream:
        stream.write(base)
    output = tmp_path / image.portable.image_name(arch)
    output.write_bytes(lzma.compress(target))
    system = replace(
        image.distribution(arch),
        extract_size=len(base),
        extract_sha256=hashlib.sha256(base).hexdigest(),
        size=(work / "base.xz").stat().st_size,
        sha256=image.digest(work / "base.xz"),
    )
    plan = image.Build(system, "1" * 64, "2" * 64, len(target), hashlib.sha256(target).hexdigest())
    image.recipe(work, output, plan)
    data = tmp_path / image.portable.recipe_name(arch)
    assert (
        tmp_path / (data.name + ".sha256")
    ).read_text() == f"{image.digest(data)}  {data.name}\n"
    (manifest,) = work.glob("OpenLaserPi-*/*.rpi-imager-manifest")

    entry = json.loads(manifest.read_bytes())["os_list"][0]
    assert entry["url"] == (manifest.parent / output.name).as_uri()
    assert f"{system.bits}-bit" in entry["description"]
    assert entry["devices"] == sorted(set(system.devices.values()))
    assert all(f"{system.bits}bit" in tag and not tag.startswith("pi1") for tag in entry["devices"])
    assert entry["extract_sha256"] == plan.digest
    assert entry["icon"] == (manifest.parent / image.portable.ICON_NAME).as_uri()
    with pytest.raises(ValueError, match="exists"):
        image.recipe(work, output, plan)


def test_catalog_smoke_input_is_local_and_non_bootable(tmp_path):
    import sys

    folder = tmp_path / "Local OS"
    subprocess.run([sys.executable, "-I", ROOT / "scripts/imager/sample.py", folder], check=True)
    subprocess.run(["bash", "-n", ROOT / "scripts/imager/check.sh"], check=True)
    catalog = json.loads((folder / image.portable.MANIFEST_NAME).read_bytes())
    [entry] = catalog["os_list"]
    assert set(catalog["imager"]) == {"devices"}
    assert "experimental" in entry["name"]
    devices = catalog["imager"]["devices"]
    assert len(devices) == len(image.distribution("arm64").devices) > 0
    assert all("Simulation only" in device["description"] for device in devices)
    assert all(set(device["tags"]).intersection(entry["devices"]) for device in devices)
    sample = folder / image.portable.IMAGE_NAME
    assert entry["url"] == sample.as_uri() and "%20" in entry["url"]
    assert entry["image_download_sha256"] == image.digest(sample)
    assert lzma.decompress(sample.read_bytes()) == bytes(8192)
    assert entry["init_format"] == "cloudinit-rpi"


@pytest.mark.parametrize("arch", ["../", "armv6", "armv7l", "linux/arm64"])
def test_unrecognized_edition_stops_before_file_access(tmp_path, arch):
    with pytest.raises(ValueError):
        image.distribution(arch)
    with pytest.raises(ValueError):
        image.portable.recipe_name(arch)
    result = subprocess.run(
        [sys.executable, "-I", str(ROOT / "scripts/prepare_image.py"), "--arch", arch],
        cwd=tmp_path,
        capture_output=True,
        timeout=10,
    )
    assert result.returncode == 2 and b"--arch" in result.stderr
    assert not list(tmp_path.iterdir())


@pytest.mark.parametrize("arch,other", [("armhf", "arm64"), ("arm64", "armhf")])
def test_mixed_edition_cannot_create_a_catalog(arch, other, monkeypatch):
    known = image.distribution(arch)
    wrong = image.distribution(other)
    for field in ("name", "url", "devices"):
        with pytest.raises(ValueError):
            replace(known, **{field: getattr(wrong, field)})
    with pytest.raises(ValueError):
        replace(known, url=known.url.replace(f"-{arch}-lite", f"-{other}-lite"))
    with pytest.raises(ValueError):
        replace(known, devices={"Pi 1": "pi1-32bit"})
    monkeypatch.setitem(image.EDITION, arch, image.EDITION[other])
    with pytest.raises(ValueError, match="architecture"):
        image.distribution(arch)


@pytest.mark.parametrize("arch,other", [("armhf", "arm64"), ("arm64", "armhf")])
def test_wrong_wheels_stop_image_preparation(tmp_path, monkeypatch, arch, other):
    work = tmp_path / "work"
    work.mkdir()
    server = tmp_path / "server"
    server.write_bytes(b"stand-in")
    monkeypatch.setattr(image.releases, "validate_archive", lambda *args: None)
    wheels = tmp_path / "pack.zip"
    with zipfile.ZipFile(wheels, "x") as archive:
        archive.writestr("openlaserpi.json", json.dumps({**image.WHEELS, "arch": other}))
        archive.writestr("stand-in.whl", b"fixture")
    with pytest.raises(ValueError, match="Wrong platform or lock"):
        image.prepare(
            work,
            server,
            image.digest(server),
            wheels,
            image.digest(wheels),
            image.distribution(arch),
        )
    assert not (work / "verify-wheels").exists()
    assert not (work / "SHA256SUMS").exists()


@pytest.mark.parametrize("script", ["scripts/check_pi_image.sh", "scripts/vm/boot.sh"])
def test_hosted_guest_checks_refuse_local_execution(tmp_path, script):
    result = subprocess.run(
        ["/bin/bash", str(ROOT / script), str(tmp_path), "armhf"],
        cwd=tmp_path,
        env={"PATH": "/bin:/usr/bin"},
        timeout=5,
    )
    assert result.returncode != 0 and not list(tmp_path.iterdir())
