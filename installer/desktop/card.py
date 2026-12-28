"""Image preparation remains a substep of the first page of OpenLaserPi Setup."""

import hashlib
import threading
from collections.abc import Callable
from pathlib import Path
from typing import TYPE_CHECKING

from PySide6.QtCore import QStandardPaths, QUrl
from PySide6.QtGui import QDesktopServices
from PySide6.QtWidgets import QFileDialog, QProgressBar

from .image_input import ImageInput
from .images.prepare import ICON_NAME, MANIFEST_NAME, ImageError, Kit, image_name, prepare
from .network import Failure
from .widgets import button, choice, edit, field, label, notice, row

if TYPE_CHECKING:
    from .wizard import Wizard

IMAGER = "https://www.raspberrypi.com/software/"


def display_path(path: Path) -> str:
    home = Path.home()
    return str(Path("~") / path.relative_to(home)) if path.is_relative_to(home) else str(path)


class CardPage:
    def __init__(self, wizard: "Wizard", kit: Kit):
        self.w = wizard
        self.kit = kit
        self.cancelled = threading.Event()
        self.source: Path | None = None
        self.output = wizard.output
        self.w.prev.show()
        if self.output:
            self.ready(self.output)
        else:
            self.options()

    def options(self):
        w = self.w
        t = w.t
        base = self.kit.base
        w.title.setText(t("cardTitle"))
        w.form.addWidget(label(t("cardExplain")))
        self.method = choice(
            "systemSource", [t("cardAuto", size=(base.size + 999999) // 1000000), t("cardLocal")]
        )
        field(w.form, t("cardBase", date=base.published), self.method)
        self.file = edit("osFile")
        self.file.setAccessibleName(t("cardName"))
        self.file.setReadOnly(True)
        self.file.setPlaceholderText(base.url.split("/")[-1])
        self.choose = ImageInput(self.pick, self.select)
        w.form.addLayout(row(self.file, self.choose))
        self.expected = label(t("cardRequired") + "\n" + base.url.split("/")[-1], "text", True)
        w.form.addWidget(self.expected)
        self.method.currentIndexChanged.connect(self.changed)
        default = QStandardPaths.writableLocation(QStandardPaths.StandardLocation.DownloadLocation)
        self.directory = Path(default) if default and Path(default).is_dir() else Path.home()
        self.destination = edit("imageFolder", display_path(self.directory))
        self.destination.setReadOnly(True)
        self.destination.setAccessibleName(t("cardFolder"))
        title = label(t("cardFolder"), "field")
        title.setBuddy(self.destination)
        w.form.addWidget(title)
        w.form.addLayout(
            row(self.destination, button(t("cardChooseFolder"), "chooseFolder", self.folder))
        )
        notice(w.form, t("cardLimits"), "guide")
        self.bar = QProgressBar()
        self.bar.setTextVisible(False)
        self.bar.setAccessibleName(t("cardStage"))
        self.state = label("", "field")
        w.form.addWidget(self.bar)
        w.form.addWidget(self.state)
        self.reset()
        self.changed(0)

    def reset(self):
        self.w.next_btn.setText(self.w.t("cardBuild"))
        self.w.prev.setText(self.w.t("back"))
        self.bar.hide()
        self.state.hide()

    def changed(self, index: int):
        self.w.error.hide()
        self.choose.setText(self.w.t("cardPick" if index else "cardDrop"))
        self.choose.appearance("drop", index == 0)
        for item in (self.file, self.expected):
            item.setVisible(index == 1)
        self.w.next_btn.setEnabled(index == 0 or bool(self.source))

    def pick(self):
        file, _ = QFileDialog.getOpenFileName(
            self.w, self.w.t("cardPick"), str(self.directory), self.w.t("cardFilter")
        )
        if file:
            self.select(Path(file))

    def select(self, file: Path):
        if self.w.task is not None:
            return
        self.source = file
        self.file.setText(file.name)
        self.file.setToolTip(display_path(file))
        self.method.setCurrentIndex(1)
        self.changed(1)

    def folder(self):
        folder = QFileDialog.getExistingDirectory(
            self.w, self.w.t("cardChooseFolder"), str(self.directory)
        )
        if folder:
            self.directory = Path(folder)
            self.destination.setText(display_path(self.directory))
            self.w.error.hide()

    def cancel(self):
        self.cancelled.set()
        self.w.prev.setEnabled(False)
        self.w.prev.setText(self.w.t("cardStopping"))

    def progress(self, stage: str, percent: int):
        self.bar.setValue(percent)
        self.state.setText(f"{percent}%   ·   " + self.w.t("stage." + stage))

    def advance(self):
        if self.output:
            self.w.goto(1)
            return
        w = self.w
        destination = self.directory
        source = self.source if self.method.currentIndex() else None
        if self.method.currentIndex() and source is None:
            w.warn("error.imageSourceError")
            return
        self.cancelled.clear()
        language = w.language
        kit = self.kit
        cancelled = self.cancelled

        def start(report: Callable[[str, int], None]):
            last = None

            def progress(key: str, percent: int):
                nonlocal last
                if cancelled.is_set():
                    raise ImageError("imageCancelled")
                if last != (key, percent):
                    last = (key, percent)
                    report(key, percent)

            try:
                repo = prepare(kit, destination, source, language, progress)
                return repo, hashlib.sha256(repo.read_bytes()).hexdigest()
            except ImageError as exc:
                raise Failure(str(exc)) from exc
            except OSError as exc:
                raise Failure("imageStorageError") from exc

        w.run(start, self.created)
        w.busy.hide()
        w.prev.setText(w.t("cardStop"))
        w.prev.setEnabled(True)
        self.progress("imageCheckKit", 0)
        self.bar.show()
        self.state.show()
        w.viewport_area.ensureWidgetVisible(self.state)

    def created(self, result: tuple[Path, str]):
        self.w.output = result
        self.w.build_page()

    def ready(self, output: tuple[Path, str]):
        w = self.w
        t = w.t
        manifest, _ = output
        w.title.setText(t("cardReady"))
        notice(w.form, t("cardReadyHint"))
        notice(w.form, display_path(manifest.parent), "code")
        w.form.addLayout(
            row(
                button(t("cardLaunch"), "launchImager", self.launch, "primary"),
                button(t("cardShow"), "openFolder", self.folder_link),
            )
        )
        w.form.addWidget(label(t("cardSteps")))
        notice(w.form, t("cardManual"), "guide")
        w.form.addLayout(
            row(
                button(
                    t("cardInstall"),
                    "installImager",
                    lambda: QDesktopServices.openUrl(QUrl(IMAGER)),
                ),
                button(t("cardAgain"), "anotherImage", self.again),
            )
        )
        w.next_btn.setText(t("cardConnect"))

    def launch(self):
        assert self.output is not None
        repo, sha = self.output
        self.w.error.hide()
        try:
            if (
                repo.name != MANIFEST_NAME
                or any(
                    p.is_symlink() or not p.is_file()
                    for p in (
                        repo,
                        repo.parent / image_name(self.kit.base.arch),
                        repo.parent / ICON_NAME,
                    )
                )
                or repo.stat().st_size > 64 * 1024
                or hashlib.sha256(repo.read_bytes()).hexdigest() != sha
            ):
                self.w.warn("error.imageMissing")
                return
            # Open only this generated manifest. Never pass a device name or write flag.
            if not QDesktopServices.openUrl(QUrl.fromLocalFile(str(repo))):
                self.w.warn("error.imageLaunch")
        except OSError:
            self.w.warn("error.imageMissing")

    def folder_link(self):
        assert self.output is not None
        folder = self.output[0].parent
        if (
            folder.is_symlink()
            or not folder.is_dir()
            or not QDesktopServices.openUrl(QUrl.fromLocalFile(str(folder)))
        ):
            self.w.warn("error.imageFolder")

    def again(self):
        self.w.output = None
        self.w.build_page()
