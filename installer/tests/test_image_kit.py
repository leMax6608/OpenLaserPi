"""Keep the optional image input tied to the same application as SSH Setup."""

import json
from dataclasses import asdict
from types import SimpleNamespace

import pytest
from desktop import image_kit
from desktop.images.recipe import ImageError
from image_sample import make_kit


@pytest.fixture
def native(tmp_path, monkeypatch):
    folder = tmp_path / "desktop/bundle"
    folder.mkdir(parents=True)
    kit, _, _ = make_kit(folder)
    recipe = kit.recipe.rename(folder / image_kit.RECIPE_NAME)
    (folder / (recipe.name + ".sha256")).write_text(f"{kit.digest}  {recipe.name}\n")
    spec = tmp_path / "deployment/image" / image_kit.OS_FILE
    spec.parent.mkdir(parents=True)
    spec.write_text(json.dumps(asdict(kit.base)))
    (folder / image_kit.OS_FILE).write_bytes(spec.read_bytes())
    (folder / "icon.png").write_bytes(kit.icon.read_bytes())
    metadata = {
        "serverSha256": kit.server,
        "imageRecipeSha256": kit.digest,
        "osSha256": kit.base.sha256,
    }
    path = folder.parent / "licenses/build.json"
    path.parent.mkdir()
    path.write_text(json.dumps(metadata))
    monkeypatch.setattr(image_kit, "ROOT", folder.parent)
    monkeypatch.setattr(image_kit, "sys", SimpleNamespace(frozen=True))
    return kit, folder, path


def test_freezer_and_frozen_application_agree(native, tmp_path):
    kit, folder, _ = native
    build = image_kit.packaging(kit.server, kit.digest, folder, tmp_path)
    assert image_kit.available()
    bundled = image_kit.bundled(kit.server)
    with build.open() as (before, _), bundled.open() as (after, _):
        assert before == after


@pytest.mark.parametrize("key", ["serverSha256", "osSha256", "imageRecipeSha256"])
def test_wrong_build_fields(native, key):
    kit, _, path = native
    data = json.loads(path.read_bytes())
    data[key] = "a" * 64
    path.write_text(json.dumps(data))
    with pytest.raises(ImageError):
        with image_kit.bundled(kit.server).open():
            pytest.fail("accepted inconsistent fields")


def test_wrong_image_artifact_is_not_packaged(native, tmp_path):
    kit, folder, _ = native
    with pytest.raises(ImageError):
        image_kit.packaging("0" * 64, kit.digest, folder, tmp_path)
    with pytest.raises(ImageError):
        image_kit.packaging(kit.server, "0" * 64, folder, tmp_path)
    (folder / image_kit.RECIPE_NAME).write_bytes(b"other")
    with pytest.raises(ImageError):
        image_kit.packaging(kit.server, kit.digest, folder, tmp_path)


def test_absent_kit_keeps_regular_ssh_flow(native):
    _, folder, _ = native
    (folder / image_kit.RECIPE_NAME).unlink()
    assert not image_kit.available()


def test_desktop_edition_cannot_be_substituted(native, tmp_path):
    kit, folder, _ = native
    data = asdict(kit.base)
    data.update(
        name="Raspberry Pi OS Lite (32-bit)",
        url=kit.base.url.replace("arm64", "armhf"),
        devices={"Raspberry Pi 4": "pi4-32bit"},
    )
    for root in (tmp_path / "deployment/image", folder):
        (root / image_kit.OS_FILE).write_text(json.dumps(data))
    with pytest.raises(ImageError):
        image_kit.packaging(kit.server, kit.digest, folder, tmp_path)
    with pytest.raises(ImageError):
        image_kit.bundled(kit.server)
