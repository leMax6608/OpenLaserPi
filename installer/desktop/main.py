"""Launch Setup or explicitly check the local package or its online image workflow."""

import json
import logging
import os
import ssl
import sys

from openlaserpi import VERSION
from PySide6.QtCore import QSettings
from PySide6.QtGui import QFont, QFontDatabase
from PySide6.QtWidgets import QApplication

from desktop import image_kit
from desktop.deploy import Package
from desktop.widgets import ROOT, catalog, icon
from desktop.wizard import Wizard


def application() -> QApplication:
    logging.getLogger("paramiko").disabled = True
    logging.getLogger("paramiko.transport").setLevel(logging.CRITICAL + 1)
    app = QApplication(["OpenLaserPi Setup"])
    app.setApplicationName("OpenLaserPi Setup")
    app.setOrganizationName("OpenLaserPi")
    app.setApplicationVersion(VERSION)
    app.setStyle("Fusion")
    app.setPalette(app.style().standardPalette())
    font = ROOT / "bundle" / "outline.ttf"
    if not font.is_file():
        font = ROOT.parents[1] / "backend/openlaserpi/projects/fonts/outline.ttf"
    if QFontDatabase.addApplicationFont(str(font)) >= 0:
        family = QFont("OLP Outline")
        family.setPixelSize(14)
        app.setFont(family)
    app.setWindowIcon(icon())
    app.setStyleSheet(
        (ROOT / "style.qss").read_text(encoding="utf-8").replace("@icons", ROOT.as_posix())
    )
    return app


def main() -> int:
    image_test = sys.argv[1:] == ["--self-test-image"]
    validate = image_test or sys.argv[1:] == ["--self-test"]
    if validate:
        os.environ["QT_QPA_PLATFORM"] = "offscreen"
    app = application()
    if validate:
        # A frozen runtime can be missing files loaded only when HTTPS first starts.
        try:
            context = ssl.create_default_context()
        except (OSError, ValueError):
            return 22
        if not context.check_hostname or context.verify_mode != ssl.CERT_REQUIRED:
            return 22
        if not catalog("en") or catalog("en").keys() != catalog("de").keys() or icon().isNull():
            return 2
        release = Package.bundled().release
        if release.version != VERSION or not (ROOT / "target.py").is_file():
            return 3
        if os.environ.get("OLP_TEST_SERVER_HASH", release.sha256) != release.sha256:
            return 5
        if getattr(sys, "frozen", False):
            info = json.loads((ROOT / "licenses/build.json").read_bytes())
            if (
                info.get("version") != VERSION
                or info.get("serverSha256") != release.sha256
                or info.get("publisherSigned") is not False
                or info.get("notarized") is not False
            ):
                return 6
            if (
                image_test
                or image_kit.available()
                or "OLP_TEST_IMAGE_HASH" in os.environ
                or info.get("imageRecipeSha256")
            ):
                kit = image_kit.bundled(release.sha256)
                if os.environ.get("OLP_TEST_IMAGE_HASH", kit.digest) != kit.digest:
                    return 7
                with kit.open() as (record, _):
                    if record.server != release.sha256:
                        return 8
                if image_test:
                    from desktop.image_check import exercise

                    return exercise(app, kit)
        if image_test:
            return 9
        for code in ("de", "en"):
            wizard = Wizard(code)
            wizard.show()
            app.processEvents()
            wizard.advance()
            app.processEvents()
            if wizard.title.text() != catalog(code)["page1"] or wizard.grab().isNull():
                return 4
            wizard.close()
        return 0
    language = str(QSettings("OpenLaserPi", "Setup").value("language", "en"))
    wizard = Wizard(language, remember=True)
    wizard.show()
    return app.exec()


if __name__ == "__main__":
    raise SystemExit(main())
