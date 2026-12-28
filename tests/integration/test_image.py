"""Image creation never reads or writes a block device."""

import hashlib
import importlib.util
import lzma
import struct
import subprocess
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


def test_partition_table_and_both_digests(tmp_path, monkeypatch):
    header = bytes(mbr()) + bytes(512)
    root = bytes(1080) + b"\x53\xef" + bytes(966)
    raw = header + root + bytes(513)
    blob = lzma.compress(raw)
    expected = hashlib.sha256(blob).hexdigest()
    base = tmp_path / "untouched"
    base.write_bytes(blob)
    image.verified_copy(base, tmp_path / "base.xz", len(blob), expected, len(blob))
    monkeypatch.setitem(image.OS, "extract_size", len(raw))
    monkeypatch.setitem(image.OS, "extract_sha256", hashlib.sha256(raw).hexdigest())
    image.unpack(tmp_path)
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
    meta = image.manifest(name, 12, "a" * 64, 5, "b" * 64)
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
