"""Opt-in distribution check of the actual download page in a temporary directory."""

import hashlib
import json
import os
import tempfile
import time
from pathlib import Path

from PySide6.QtWidgets import QApplication, QRadioButton

from .images.prepare import ICON_NAME, MANIFEST_NAME, Kit, checksum, image_name
from .wizard import Wizard


def matches(kit: Kit, manifest: Path, expected: str) -> bool:
    """Compare the files a user gets with the independent Linux build, including local URLs."""
    directory = manifest.parent
    image = directory / image_name(kit.base.arch)
    icon = directory / ICON_NAME
    sidecar = directory / (image.name + ".sha256")
    if manifest.name != MANIFEST_NAME or set(directory.iterdir()) != {
        image,
        manifest,
        icon,
        sidecar,
    }:
        return False
    data = manifest.read_bytes()
    if hashlib.sha256(data).hexdigest() != expected:
        return False
    [entry] = json.loads(data)["os_list"]
    with kit.open() as (record, _), image.open("rb") as source:
        digest = checksum(source)
        return (
            entry["extract_size"] == record.size
            and entry["extract_sha256"] == record.digest
            and entry["url"] == image.as_uri()
            and entry["icon"] == icon.as_uri()
            and entry["init_format"] == kit.base.init_format
            and entry["image_download_size"] == image.stat().st_size
            and entry["image_download_sha256"] == digest
            and icon.read_bytes() == kit.icon.read_bytes()
            and sidecar.read_bytes() == f"{digest}  {image.name}\n".encode("ascii")
        )


def exercise(app: QApplication, kit: Kit) -> int:
    """Use the same UI and worker as a normal setup. Stop before opening Imager."""
    if (
        os.environ.get("OLP_TEST_SERVER_HASH") != kit.server
        or os.environ.get("OLP_TEST_IMAGE_HASH") != kit.digest
    ):
        return 10
    wizard = Wizard("de")
    try:
        wizard.show()
        app.processEvents()
        fresh = wizard.page.findChild(QRadioButton, "fresh")
        if not fresh:
            return 11
        fresh.click()
        wizard.next_btn.click()
        card = wizard.card
        if (
            not card
            or card.kit != kit
            or card.method.currentIndex()
            or not wizard.next_btn.isEnabled()
        ):
            return 11
        with tempfile.TemporaryDirectory(prefix="OpenLaserPi image ") as folder:
            target = Path(folder).resolve(strict=True)
            card.directory = target
            wizard.next_btn.click()
            started = time.monotonic()
            while wizard.task:
                app.processEvents()
                if time.monotonic() - started > 900:
                    card.cancelled.set()
                time.sleep(0.025)
            app.processEvents()
            if wizard.error.isVisible():
                for index, code in enumerate(
                    (
                        "imageNetworkError",
                        "imageSourceError",
                        "imageSpaceError",
                        "imageStorageError",
                        "imageRecipeError",
                        "imageCancelled",
                    ),
                    start=12,
                ):
                    if wizard.error.text() == wizard.t("error." + code):
                        return index
                return 18
            if not wizard.output or wizard.title.text() != wizard.t("cardReady"):
                return 19
            manifest, expected = wizard.output
            if manifest.parent.parent != target or not matches(kit, manifest, expected):
                return 20
            if wizard.grab().isNull():
                return 21
        return 0
    finally:
        wizard.close()
        app.processEvents()
