"""Launch the installer UI, optionally check a packaged build without connecting."""

import logging
import os
import sys

from openlaserpi import VERSION
from PySide6.QtCore import QSettings
from PySide6.QtGui import QFont, QFontDatabase
from PySide6.QtWidgets import QApplication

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
    validate = sys.argv[1:] == ["--self-test"]
    if validate:
        os.environ["QT_QPA_PLATFORM"] = "offscreen"
    app = application()
    if validate:
        if not catalog("en") or catalog("en").keys() != catalog("de").keys() or icon().isNull():
            return 2
        if Package.bundled().release.version != VERSION or not (ROOT / "target.py").is_file():
            return 3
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
