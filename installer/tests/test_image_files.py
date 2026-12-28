"""Exercise the actual portable image producer without a drive or network access."""

import hashlib
import io
import json
import lzma
import os
import shutil
import zlib
from dataclasses import replace
from pathlib import Path
from unittest.mock import patch

import pytest
from desktop.images import prepare
from desktop.images.recipe import (
    BLOCK,
    HEADER,
    LENGTH,
    Base,
    Build,
    ImageError,
    decode_part,
    encode,
)

PROJECT = Path(__file__).resolve().parents[2]


def digest(b):
    return hashlib.sha256(b).hexdigest()


def make_kit(folder):
    """Include new space, an unchanged block, a changed byte and a partial last block."""
    before = b"A" * BLOCK + b"B" * BLOCK + b"private-base-tail"
    after = before[:123] + b"C" + before[124:] + bytes(BLOCK * 2) + b"first boot seed"
    raw = folder / "system.img"
    raw.write_bytes(before)
    file = folder / "system.img.xz"
    data = lzma.compress(before, preset=1)
    file.write_bytes(data)
    original = Base(**json.loads((PROJECT / "deployment/image/raspios-lite.json").read_bytes()))
    base = replace(
        original,
        size=len(data),
        sha256=digest(data),
        extract_size=len(before),
        extract_sha256=digest(before),
    )
    server = digest(b"server")
    plan = Build(base, server, digest(b"wheels"), len(after), digest(after))
    recipe = folder / "kit.olpi"
    with recipe.open("xb") as target:
        encode(plan, io.BytesIO(before), io.BytesIO(after), target)
    return (
        prepare.Kit(
            base, recipe, digest(recipe.read_bytes()), server, PROJECT / "frontend/public/icon.png"
        ),
        file,
        after,
    )


@pytest.fixture
def kit(tmp_path):
    return make_kit(tmp_path)


@pytest.mark.parametrize("kind", ["xz", "raw", "automatic"])
def test_writes_verified_image_in_a_new_folder_and_never_uses_user_drives(kit, tmp_path, kind):
    bundle, file, expected = kit
    assert bundle.recipe.stat().st_size < 32000
    assert b"private-base-tail" not in bundle.recipe.read_bytes()
    target = tmp_path / "Prüfung #1"
    target.mkdir()
    existing = target / ("OpenLaserPi-" + prepare.VERSION)
    existing.mkdir()
    (existing / prepare.IMAGE_NAME).write_text("mine")
    download = io.BytesIO(file.read_bytes())
    download.status = 200
    download.headers = {"Content-Length": str(bundle.base.size)}
    source = {"xz": file, "raw": file.with_suffix(""), "automatic": None}[kind]
    events = []
    with patch.object(prepare.urllib.request, "build_opener") as network:
        network.return_value.open.return_value = download
        repo = prepare.prepare(bundle, target, source, "de", lambda key, p: events.append((key, p)))
        if source is not None:
            network.assert_not_called()
        else:
            network.return_value.open.assert_called_once_with(bundle.base.url, timeout=20)
    assert repo.name == prepare.MANIFEST_NAME
    assert repo.parent != existing and repo.parent.parent == target.resolve()
    assert (existing / prepare.IMAGE_NAME).read_text() == "mine"
    assert len(list(repo.parent.iterdir())) == 4
    image = repo.parent / prepare.IMAGE_NAME
    entry = json.loads(repo.read_bytes())["os_list"][0]
    assert entry["url"] == image.as_uri() and "%23" in entry["url"]
    assert entry["icon"] == (repo.parent / prepare.ICON_NAME).as_uri()
    assert (repo.parent / prepare.ICON_NAME).read_bytes() == bundle.icon.read_bytes()
    assert entry["init_format"] == "cloudinit-rpi"
    assert "ersten Start" in entry["description"]
    assert entry["release_date"] == bundle.base.published
    assert entry["image_download_size"] == image.stat().st_size
    sha = digest(image.read_bytes())
    assert entry["image_download_sha256"] == sha
    assert (
        repo.parent / (image.name + ".sha256")
    ).read_bytes() == f"{sha}  {image.name}\n".encode()
    assert entry["extract_size"] == len(expected)
    assert entry["extract_sha256"] == digest(expected)
    assert lzma.decompress(image.read_bytes()) == expected
    assert events[0] == ("imageCheckKit", 0) and events[-1] == ("imageReady", 100)
    assert [value for _, value in events] == sorted(value for _, value in events)
    assert digest(file.read_bytes()) == bundle.base.sha256


@pytest.mark.parametrize(
    "fault",
    [
        "digest",
        "header",
        "target",
        "truncated",
        "appended",
        "server",
        "base",
        "oversize",
        "wrong-raw",
        "extra-xz",
        "bad-xz",
        "folder",
    ],
)
def test_wrong_release_or_invalid_source_leaves_no_image(kit, tmp_path, fault):
    bundle, file, _ = kit
    original = bundle.recipe.read_bytes()
    wrong = {
        "header": b"NOTOLPI1" + original[8:],
        "target": original[: HEADER.size - 32] + bytes(32) + original[HEADER.size :],
        "truncated": original[:-1],
        "appended": original + b"extra",
        "oversize": original[: HEADER.size] + LENGTH.pack(2 * BLOCK),
    }
    if fault in wrong:
        payload = wrong[fault]
        bundle.recipe.write_bytes(payload)
        bundle = replace(bundle, digest=digest(payload))
    elif fault == "digest":
        bundle = replace(bundle, digest="0" * 64)
    elif fault == "server":
        bundle = replace(bundle, server=digest(b"another release"))
    elif fault == "base":
        bundle = replace(bundle, base=replace(bundle.base, extract_sha256="b" * 64))
    elif fault == "wrong-raw":
        file = file.with_suffix("")
        file.write_bytes(bytes(bundle.base.extract_size))
    elif fault == "extra-xz":
        file.write_bytes(file.read_bytes() + b"changed")
    elif fault == "bad-xz":
        file.write_bytes(bytes(bundle.base.size))
    elif fault == "folder":
        file = tmp_path
    target = tmp_path / "output"
    target.mkdir()
    with pytest.raises(ImageError):
        prepare.prepare(bundle, target, file)
    assert list(target.iterdir()) == []


def test_rejects_high_expansion_changes_extra_frames_and_bad_streams():
    for payload in [
        zlib.compress(b"x" * BLOCK),
        zlib.compress(b"z") * 2,
        b"corrupt",
        zlib.compress(b"xx")[:-1],
    ]:
        with pytest.raises(ImageError):
            decode_part(io.BytesIO(LENGTH.pack(len(payload)) + payload), b"x", 1)


@pytest.mark.parametrize(
    "interrupt",
    ["imageCheckKit", "imageCheckSource", "imageAssemble", "imageCheckOutput", "imageReady"],
)
def test_interrupted_builds_remove_only_their_own_files(kit, tmp_path, interrupt):
    bundle, file, _ = kit
    folder = tmp_path / "work"
    folder.mkdir()

    def report(stage, percentage):
        if stage == interrupt:
            raise ImageError("imageCancelled")

    with pytest.raises(ImageError, match="imageCancelled"):
        prepare.prepare(bundle, folder, file, progress=report)
    assert list(folder.iterdir()) == []
    assert digest(file.read_bytes()) == bundle.base.sha256


def test_no_overwrite_on_collision_between_copy_and_write(kit, tmp_path):
    bundle, file, _ = kit
    output = tmp_path / "safe"
    output.mkdir()
    manifest = None

    def report(stage, percentage):
        nonlocal manifest
        if stage == "imageCheckOutput" and manifest is None:
            manifest = next(output.iterdir()) / prepare.MANIFEST_NAME
            manifest.write_bytes(b"belongs to someone else")

    with pytest.raises(ImageError, match="imageStorageError"):
        prepare.prepare(bundle, output, file, progress=report)
    assert manifest.read_bytes() == b"belongs to someone else"
    assert list(manifest.parent.iterdir()) == [manifest]


def test_short_disk_space_blocks_download(kit, tmp_path):
    bundle, _, _ = kit
    with (
        patch.object(shutil, "disk_usage") as capacity,
        patch.object(prepare, "download") as download,
    ):
        capacity.return_value.free = 42
        with pytest.raises(ImageError, match="imageSpaceError"):
            prepare.prepare(bundle, tmp_path)
        download.assert_not_called()


@pytest.mark.skipif(
    os.name == "nt", reason="Symbolic link creation depends on Windows account policy"
)
def test_rejects_symlinks_and_pipes_before_opening_them(kit, tmp_path):
    bundle, file, _ = kit
    link = tmp_path / "linked"
    link.symlink_to(file)
    fifo = tmp_path / "test.fifo"
    os.mkfifo(fifo)
    with patch.object(prepare.os, "open", side_effect=AssertionError("must not open")):
        for path in (link, fifo, tmp_path):
            with pytest.raises(ImageError, match="imageSourceError"):
                with prepare.regular(path, "imageSourceError"):
                    pytest.fail("accepted a non-regular file")
    output = tmp_path / "out"
    output.symlink_to(tmp_path, target_is_directory=True)
    with pytest.raises(ImageError, match="imageStorageError"):
        prepare.prepare(bundle, output, file)


def test_pinned_download_rejects_wrong_protocol_host_or_credentials():
    for url in (
        "http://downloads.raspberrypi.com/os",
        "https://elsewhere.invalid/os",
        "https://a@downloads.raspberrypi.com/os",
    ):
        with pytest.raises(ImageError, match="imageNetworkError"):
            prepare.DownloadPolicy().redirect_request(None, None, None, None, None, url)


def test_bad_download_never_reaches_decompression(kit, tmp_path):
    bundle, _, _ = kit
    fake = io.BytesIO(b"x" * bundle.base.size)
    fake.status = 200
    fake.headers = {}
    with (
        patch.object(prepare.urllib.request, "build_opener") as net,
        patch.object(lzma, "open") as decompress,
    ):
        net.return_value.open.return_value = fake
        with pytest.raises(ImageError, match="imageSourceError"):
            prepare.prepare(bundle, tmp_path)
        decompress.assert_not_called()
    assert not list(tmp_path.glob("OpenLaserPi*"))
