"""The setup wizard only manages installation. Daily operation belongs to the web UI."""

import http.client
import json
from collections.abc import Callable
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from openlaserpi import VERSION
from PySide6.QtCore import QSettings, Qt, QTimer, QUrl, Slot
from PySide6.QtGui import QCloseEvent, QDesktopServices, QMouseEvent
from PySide6.QtWidgets import (
    QCheckBox,
    QFileDialog,
    QFrame,
    QHBoxLayout,
    QLabel,
    QPlainTextEdit,
    QProgressBar,
    QRadioButton,
    QScrollArea,
    QSpinBox,
    QVBoxLayout,
    QWidget,
)

from . import deploy, image_kit, network
from .card import IMAGER, CardPage
from .deploy import Installed, Package, Session
from .images.prepare import Kit
from .images.recipe import ImageError
from .network import Failure, Found, Identity, Login
from .packs import Pack
from .tunnel import Tunnel
from .widgets import (
    CheckValue,
    LocalPath,
    Worker,
    button,
    catalog,
    choice,
    edit,
    field,
    icon,
    label,
    notice,
    row,
)

RECOVERY = "https://github.com/leMax6608/OpenLaserPi/blob/main/docs/installation/recovery.md"


class CheckText(QLabel):
    def mouseReleaseEvent(self, event: QMouseEvent):
        buddy = self.buddy()
        if (
            event.button() == Qt.MouseButton.LeftButton
            and isinstance(buddy, QCheckBox)
            and buddy.isEnabled()
        ):
            buddy.click()
        super().mouseReleaseEvent(event)


class Wizard(QWidget):
    def __init__(self, language: str = "en", remember: bool = False):
        super().__init__()
        self.setWindowTitle("OpenLaserPi Setup")
        self.setWindowIcon(icon())
        self.resize(900, 724)
        self.setMinimumSize(740, 550)
        self.setObjectName("frame")
        self.language = "de" if language == "de" else "en"
        self.remember = remember
        self.step = 0
        self.hostname = "openlaserpi.local"
        self.port = 22
        self.username = ""
        self.fresh = False
        self.kit: Kit | None = None
        self.card: CardPage | None = None
        self.output: tuple[Path, str] | None = None
        self.attach = False
        self.updating = False
        self.awaiting = False
        self.key_mode = True
        self.identity: Identity | None = None
        self.verified_identity: Identity | None = None
        self.session: Session | None = None
        self.package: Package | None = None
        self.installed: Installed | None = None
        self.tunnel: Tunnel | None = None
        self.task: Worker | None = None
        self.then: Callable[[Any], None] | None = None
        self.completed_steps: list[str] = []
        self.directory = Path.home()
        self.init_layout()
        self.build_page()

    def t(self, key: str, **args: Any) -> str:
        english = catalog("en")
        return (
            catalog(self.language)
            .get(key, english.get(key, english["error.internal"]))
            .format(**args)
        )

    def init_layout(self):
        layout = QHBoxLayout(self)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setSpacing(0)
        nav = QWidget()
        nav.setObjectName("navigation")
        nav.setFixedWidth(224)
        side = QVBoxLayout(nav)
        side.setContentsMargins(18, 30, 18, 24)
        side.setSpacing(7)
        brand = label("")
        brand.setFixedWidth(46)
        brand.setPixmap(icon().pixmap(45, 45))
        side.addLayout(row(brand, label("OpenLaserPi", "brand")))
        self.caption = label("", "version")
        side.addWidget(self.caption)
        side.addSpacing(32)
        self.steps = []
        for _ in range(6):
            view = label("")
            view.setMinimumHeight(40)
            self.steps.append(view)
            side.addWidget(view)
        side.addStretch()
        self.version = label("", "version")
        side.addWidget(self.version)
        layout.addWidget(nav)
        pane = QWidget()
        pane.setObjectName("pane")
        layout.addWidget(pane, 1)
        main = QVBoxLayout(pane)
        main.setContentsMargins(0, 0, 0, 0)
        main.setSpacing(0)
        self.viewport_area = QScrollArea()
        self.viewport_area.setWidgetResizable(True)
        self.viewport_area.setFrameShape(QFrame.Shape.NoFrame)
        self.viewport_area.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        main.addWidget(self.viewport_area, 1)
        self.error = label("", "error", True)
        self.error.setObjectName("alert")
        self.error.setMargin(11)
        feedback = QVBoxLayout()
        feedback.setContentsMargins(32, 0, 32, 12)
        self.destination_hint = label("", "field")
        self.destination_hint.setAlignment(Qt.AlignmentFlag.AlignRight)
        self.destination_hint.setObjectName("target")
        self.destination_hint.setMargin(8)
        feedback.addWidget(self.destination_hint)
        feedback.addWidget(self.error)
        main.addLayout(feedback)
        self.busy = QProgressBar()
        self.busy.setRange(0, 0)
        self.busy.setTextVisible(False)
        main.addWidget(self.busy)
        bottom = QWidget()
        bottom.setObjectName("bottom")
        controls = QHBoxLayout(bottom)
        controls.setContentsMargins(32, 17, 32, 17)
        controls.setSpacing(10)
        self.prev = button("", "back", self.back)
        self.exit = button("", "exit", self.close)
        self.next_btn = button("", "next", self.advance, "primary")
        controls.addWidget(self.prev)
        controls.addStretch()
        controls.addWidget(self.exit)
        controls.addWidget(self.next_btn)
        main.addWidget(bottom)
        self.busy.hide()

    def build_page(self):
        self.card = None
        self.destination_hint.hide()
        previous = self.viewport_area.takeWidget()
        if previous:
            previous.deleteLater()
        self.page = QWidget()
        self.page.setObjectName("page")
        self.form = QVBoxLayout(self.page)
        self.form.setContentsMargins(30, 28, 30, 12)
        self.form.setSpacing(12)
        self.caption.setText("   " + self.t("subtitle"))
        self.version.setText(self.t("setupVersion", version=VERSION))
        for index, step in enumerate(self.steps):
            prefix = "✓" if index < self.step else str(index + 1).zfill(2)
            step.setText(prefix + "    " + self.t(f"step{index}"))
            step.setProperty(
                "role",
                "current" if index == self.step else "visited" if index < self.step else "pending",
            )
            step.style().unpolish(step)
            step.style().polish(step)
        self.error.hide()
        self.exit.setText(self.t("quit"))
        self.prev.setVisible(0 < self.step < 5)
        self.prev.setText(self.t("back"))
        self.next_btn.setEnabled(True)
        self.next_btn.setText(
            self.t(("next", "identity", "next", "probe", "install", "web")[self.step])
        )
        self.form.addWidget(
            label(
                self.t(f"step{self.step}").upper() + "     " + str(self.step + 1) + " / 6",
                "section",
            )
        )
        self.title = label(self.t(f"page{self.step}"), "heading")
        self.form.addWidget(self.title)
        (self.welcome, self.find_pi, self.verify, self.credentials, self.review, self.result)[
            self.step
        ]()
        self.form.addStretch()
        self.viewport_area.setWidget(self.page)
        self.viewport_area.verticalScrollBar().setValue(0)
        self.page.setFocus()

    def path_view(self, name: str, title: str) -> LocalPath:
        return LocalPath(name, self.t(title), self.t("copyPath"), self.t("copied"))

    def check_view(self, name: str) -> CheckValue:
        check = CheckValue(name, self.t("copyHash"), self.t("copied"))
        self.form.addWidget(check)
        check.hide()
        return check

    def check(self, name: str, text: str) -> QCheckBox:
        box = QCheckBox()
        box.setObjectName(name)
        box.setAccessibleName(text)
        copy = CheckText(text)
        copy.setTextFormat(Qt.TextFormat.PlainText)
        copy.setWordWrap(True)
        copy.setBuddy(box)
        copy.setCursor(Qt.CursorShape.PointingHandCursor)
        group = row(box, copy)
        group.setStretch(1, 1)
        self.form.addLayout(group)
        return box

    def warn(self, code: str):
        self.error.setText(self.t(code))
        self.error.setAccessibleName(self.t(code))
        self.error.show()

    def run(self, work: Callable[[Callable[[str, int], None]], Any], then: Callable[[Any], None]):
        if self.task:
            return
        self.error.hide()
        self.then = then
        self.task = Worker(work)
        self.task.progress.connect(self.progress)
        self.task.finished.connect(self.finished)
        self.page.setEnabled(False)
        self.prev.setEnabled(False)
        self.exit.setEnabled(False)
        self.next_btn.setEnabled(False)
        self.next_btn.setText(self.t("working"))
        self.busy.setVisible(self.step != 5)
        self.task.start()

    @Slot()
    def finished(self):
        task, self.task = self.task, None
        callback, self.then = self.then, None
        assert task is not None and callback is not None
        self.page.setEnabled(True)
        self.prev.setEnabled(True)
        self.exit.setEnabled(True)
        self.next_btn.setEnabled(True)
        self.next_btn.setText(
            self.t(("next", "identity", "next", "probe", "install", "web")[self.step])
        )
        self.busy.hide()
        task.deleteLater()
        if self.card:
            self.card.reset()
        if self.step == 4:
            if self.awaiting:
                self.next_btn.setText(self.t("cardRetry"))
            elif self.attach:
                self.next_btn.setText(self.t("web"))
            else:
                self.can_install()
        if task.error:
            self.warn("error." + task.error)
            if self.step == 5 and not self.installed:
                self.title.setText(self.t("failure"))
                self.description.setText(self.t("recovery"))
                self.next_btn.setText(self.t("retry"))
                self.guide.show()
            return
        callback(task.result)

    def goto(self, step: int):
        self.kit = None
        self.step = step
        self.build_page()

    def close_link(self):
        self.attach = False
        self.updating = False
        if self.tunnel:
            self.tunnel.close()
            self.tunnel = None
        if self.session:
            self.session.close()
            self.session = None

    def back(self):
        if self.task:
            if self.card:
                self.card.cancel()
            return
        if self.step == 1:
            self.hostname = self.host_field.text().strip()
            self.port = self.port_field.value()
        if self.step == 3:
            self.clear_secret()
        if self.step == 4:
            self.close_link()
        self.goto(max(0, self.step - 1))

    def advance(self):
        if self.task:
            return
        if self.step == 0:
            if self.card:
                self.card.advance()
            elif self.fresh and image_kit.available():
                try:
                    self.kit = image_kit.bundled(Package.bundled().release.sha256)
                except (Failure, ImageError, OSError):
                    self.warn("error.imageRecipeError")
                    return
                self.build_page()
            else:
                self.goto(1)
        elif self.step == 1:
            self.hostname = self.host_field.text().strip()
            self.port = self.port_field.value()
            self.run(lambda _: network.identify(self.hostname, self.port), self.identified)
        elif self.step == 2:
            if not self.confirm.isChecked():
                self.warn("error.confirmKey")
                return
            self.verified_identity = self.identity
            self.goto(3)
        elif self.step == 3:
            self.sign_in()
        elif self.step == 4:
            if self.awaiting:
                session = self.session
                assert session
                self.run(lambda _: session.refresh_host(), lambda _: self.goto(4))
            elif self.attach:
                self.open_web()
            else:
                self.install()
        elif self.installed:
            self.open_web()
        elif self.session and self.session.link.is_active():
            self.goto(4)
        else:
            self.close_link()
            self.goto(1)

    def welcome(self):
        if self.kit:
            self.card = CardPage(self, self.kit)
            return
        self.form.addWidget(label(self.t("welcome")))
        lang = choice("language", ["English", "Deutsch"], int(self.language == "de"))
        field(self.form, self.t("language"), lang)
        lang.currentIndexChanged.connect(self.change_language)
        self.form.addWidget(label(self.t("starting"), "field"))
        existing = QRadioButton(self.t("existing"))
        existing.setObjectName("existing")
        fresh = QRadioButton(self.t("fresh"))
        fresh.setObjectName("fresh")
        existing.setChecked(not self.fresh)
        fresh.setChecked(self.fresh)
        self.form.addWidget(existing)
        self.form.addWidget(fresh)
        self.instructions = notice(
            self.form, self.t("cardIntro" if image_kit.available() else "imageHelp"), "guide"
        )
        self.imager = button(
            self.t("imager"), "imager", lambda: QDesktopServices.openUrl(QUrl(IMAGER))
        )
        self.form.addWidget(self.imager)
        self.requirements = notice(self.form, self.t("requires"))
        fresh.toggled.connect(self.imager_choice)
        self.imager_choice(self.fresh)

    def imager_choice(self, enabled: bool):
        self.fresh = enabled
        self.instructions.setVisible(enabled)
        self.imager.setVisible(enabled)
        self.requirements.setVisible(not enabled or not image_kit.available())
        self.next_btn.setText(self.t("cardNext" if enabled and image_kit.available() else "next"))

    def change_language(self, index: int):
        self.language = "de" if index else "en"
        if self.remember:
            QSettings("OpenLaserPi", "Setup").setValue("language", self.language)
        self.build_page()

    def find_pi(self):
        if self.fresh and self.output:
            self.form.addWidget(label(self.t("cardProgressFind"), "section"))
        self.form.addWidget(label(self.t("network")))
        self.host_field = edit("host", self.hostname)
        self.host_field.setMaxLength(253)
        self.port_field = QSpinBox()
        self.port_field.setObjectName("port")
        self.port_field.setRange(1, 65535)
        self.port_field.setValue(self.port)
        fields = QHBoxLayout()
        field(fields, self.t("hostname"), self.host_field)
        field(fields, self.t("port"), self.port_field)
        fields.setStretch(0, 3)
        fields.setStretch(1, 1)
        self.form.addLayout(fields)
        self.form.addWidget(
            button(
                self.t("discover"),
                "discover",
                lambda: self.run(lambda _: network.discover(), self.found),
            )
        )
        self.nodes: list[Found] = []
        self.results = choice("results", [])
        self.found_label = field(self.form, self.t("discovered"), self.results)
        self.results.hide()
        self.found_label.hide()
        self.results.currentIndexChanged.connect(self.host_selected)

    def found(self, nodes: list[Found]):
        self.nodes = nodes
        self.results.clear()
        if not nodes:
            self.results.hide()
            self.found_label.hide()
            self.warn("noHosts")
            return
        self.results.addItems(["—"] + [f"{n.host} · {n.ip} · {n.port}" for n in nodes])
        self.results.show()
        self.found_label.show()

    def host_selected(self, index: int):
        if index > 0:
            node = self.nodes[index - 1]
            self.host_field.setText(node.ip)
            self.port_field.setValue(node.port)

    def identified(self, identity: Identity):
        self.identity = identity
        self.goto(2)

    def verify(self):
        pin = self.identity
        assert pin
        notice(self.form, f"{pin.host}   ·   {pin.ip}   ·   {pin.port}", "code")
        self.form.addWidget(label(self.t("compare")))
        notice(self.form, pin.instruction, "code")
        self.fingerprint = self.check_view("fingerprint")
        self.fingerprint.show_value(pin.kind, pin.fingerprint)
        self.form.addWidget(label(self.t("keyMatches" if pin.known else "keyNew")))
        self.confirm = self.check("confirm", self.t("verified"))
        self.next_btn.setEnabled(False)
        self.confirm.toggled.connect(self.next_btn.setEnabled)

    def credentials(self):
        assert self.identity
        self.form.addWidget(label(self.identity.host + "   ·   " + self.identity.ip, "field"))
        self.user_field = edit("username", self.username)
        self.user_field.setMaxLength(64)
        field(self.form, self.t("username"), self.user_field)
        mode = choice("method", [self.t("key"), self.t("password")], int(not self.key_mode))
        field(self.form, self.t("authentication"), mode)
        self.key_path = edit("keyFile")
        self.key_path.setAccessibleName(self.t("filename"))
        self.key_path.setReadOnly(True)
        self.choose_key = button(self.t("choose"), "keySelect", self.pick_key)
        self.form.addLayout(row(self.key_path, self.choose_key))
        self.secret = edit("password", secret=True)
        self.secret_label = field(self.form, self.t("password"), self.secret)
        self.message = notice(self.form, self.t("secrets"), "guide")
        mode.currentIndexChanged.connect(self.method_changed)
        self.method_changed(mode.currentIndex())

    def method_changed(self, index: int):
        self.key_mode = index == 0
        self.clear_secret()
        self.key_path.setVisible(self.key_mode)
        self.choose_key.setVisible(self.key_mode)
        title = self.t("passphrase" if self.key_mode else "password")
        self.secret_label.setText(title)
        self.secret.setAccessibleName(title)

    def pick_key(self):
        selected, _ = QFileDialog.getOpenFileName(self, self.t("key"), str(Path.home() / ".ssh"))
        if selected:
            self.key_path.setText(selected)

    def clear_secret(self):
        self.secret.setText("")

    def sign_in(self):
        self.username = self.user_field.text().strip()
        if self.key_mode and not self.key_path.text():
            self.warn("error.credentials")
            return
        key = Path(self.key_path.text()) if self.key_mode else None
        login = Login(self.username, self.secret.text(), key)
        self.clear_secret()
        pin = self.identity
        assert pin
        self.run(
            lambda _: Session.sign_in(pin, login, pin is self.verified_identity), self.authorized
        )

    def authorized(self, session: Session):
        self.session = session
        self.updating = False
        self.goto(4)

    def review(self):
        session = self.session
        assert session and session.host
        host = session.host
        self.package = None
        version = host.installed or self.t("new")
        text = f"{self.hostname}   ·   {host.os} {host.release}   ·   {host.arch}\n"
        text += f"Python {host.python}   ·   {host.free // 1024**2} MiB {self.t('available')}\n"
        text += f"{self.t('previous')}   ·   {version}" if host.installed else version
        notice(self.form, text)
        self.attach = bool(host.managed and host.installed and not self.updating)
        self.awaiting = bool(self.output and not host.installed and not self.updating)
        if self.awaiting:
            self.title.setText(self.t("cardFirstBoot"))
            self.form.addWidget(label(self.t("existingWait")))
            notice(self.form, self.t("cardProvision"), "guide")
            self.form.addWidget(
                button(self.t("guide"), "guide", lambda: QDesktopServices.openUrl(QUrl(RECOVERY)))
            )
            self.form.addWidget(
                button(self.t("cardAdvanced"), "updateExisting", self.show_installer)
            )
            self.next_btn.setText(self.t("cardRetry"))
            return
        if self.attach:
            self.title.setText(self.t("existingTitle"))
            self.form.addWidget(label(self.t("existingHint")))
            self.form.addWidget(
                button(self.t("existingEdit"), "updateExisting", self.show_installer)
            )
            self.next_btn.setText(self.t("web"))
            return
        if self.output and not host.installed:
            notice(self.form, self.t("existingWait"), "guide")
        self.source = choice(
            "source", [self.t(k) for k in ("bundle", "stable", "preview", "local")]
        )
        field(self.form, self.t("source"), self.source)
        self.lookup = button(self.t("lookup"), "lookup", self.find_releases)
        self.form.addWidget(self.lookup)
        self.options: list[Package] = []
        self.versions = choice("versions", [])
        self.version_label = field(self.form, self.t("selectRelease"), self.versions)
        self.versions.currentIndexChanged.connect(self.version_selected)
        self.archive = self.path_view("archive", "filename")
        self.choose_archive = button(self.t("selectArchive"), "selectArchive", self.pick_package)
        self.form.addWidget(self.archive)
        self.form.addWidget(self.choose_archive)
        self.sha = edit("digest")
        self.sha.setMaxLength(64)
        self.sha_label = field(self.form, self.t("sha"), self.sha)
        self.verify_button = button(self.t("checkBuild"), "verifyBuild", self.check_build)
        self.form.addWidget(self.verify_button)
        self.build_info = self.check_view("server")
        self.pack: Pack | None = None
        self.modes = [] if host.arch == "armhf" else ["packOnPi"]
        if host.arch == "armhf":
            self.form.addWidget(label(self.t("packArm32")))
        if host.codename in ("bookworm", "trixie"):
            self.modes.append("packRelease")
        self.modes.append("packLocal")
        self.dependencies = choice("dependencies", [self.t(k) for k in self.modes])
        field(self.form, self.t("dependencies"), self.dependencies)
        self.pack_help = label("")
        self.form.addWidget(self.pack_help)
        self.offline_name = notice(self.form, "", "code")
        self.offline_name.setAccessibleName(self.t("packName"))
        self.locate_pack = button(self.t("packLookup"), "lookupPack", self.check_pack)
        self.form.addWidget(self.locate_pack)
        self.zip_path = self.path_view("zip", "packFilename")
        self.zip_pick = button(self.t("packPick"), "pickPack", self.pick_pack)
        self.form.addWidget(self.zip_path)
        self.form.addWidget(self.zip_pick)
        self.zip_sha = edit("zipDigest")
        self.zip_sha.setMaxLength(64)
        self.zip_label = field(self.form, self.t("packDigest"), self.zip_sha)
        self.zip_verify = button(self.t("packVerify"), "checkPack", self.check_pack)
        self.form.addWidget(self.zip_verify)
        self.pack_info = self.check_view("dependencies")
        self.sudo = edit("sudo", secret=True)
        self.sudo_label = field(self.form, self.t("sudo"), self.sudo)
        self.sudo_label.setVisible(not host.sudo)
        self.sudo.setVisible(not host.sudo)
        if host.sudo:
            self.form.addWidget(label(self.t("sudoReady")))
        if host.managed:
            self.form.addWidget(label(self.t("preserved")))
        self.lan = self.check("lan", self.t("lan"))
        self.lan.setEnabled(not host.managed)
        self.access_help = label(self.t("lanHelp"))
        self.access_help.setVisible(not host.managed)
        self.form.addWidget(self.access_help)
        self.lan.toggled.connect(
            lambda enabled: self.access_help.setText(self.t("lanOpen" if enabled else "lanHelp"))
        )
        self.usb = self.check("usb", self.t("usbSetup"))
        self.usb_help = label("")
        self.form.addWidget(self.usb_help)
        self.usb.toggled.connect(self.reset_consent)
        self.downloads = notice(self.form, "", "guide")
        self.usb.toggled.connect(self.download_plan)
        self.trust = self.check("trust", self.t("trust"))
        self.trust.toggled.connect(self.can_install)
        self.lan.toggled.connect(self.reset_consent)
        self.sha.textChanged.connect(self.invalidate)
        self.archive.changed.connect(self.invalidate)
        self.dependencies.currentIndexChanged.connect(self.runtime_changed)
        self.zip_sha.textChanged.connect(self.invalidate_pack)
        self.zip_path.changed.connect(self.invalidate_pack)
        self.source.currentIndexChanged.connect(self.source_changed)
        self.source_changed(0)

    def show_installer(self):
        self.updating = True
        self.goto(4)

    def source_changed(self, index: int):
        self.invalidate()
        self.error.hide()
        self.options = []
        self.versions.clear()
        self.versions.hide()
        self.version_label.hide()
        self.lookup.setVisible(index in (1, 2))
        for widget in (
            self.archive,
            self.choose_archive,
            self.sha,
            self.sha_label,
            self.verify_button,
        ):
            widget.setVisible(index == 3)
        if index == 0:
            try:
                self.selected(Package.bundled())
            except Failure as exc:
                self.warn("error." + exc.code)

    def invalidate(self):
        self.package = None
        self.build_info.hide()
        self.runtime_changed()

    def reset_consent(self):
        self.trust.setChecked(False)
        self.can_install()

    def can_install(self):
        ready = self.mode() == "packOnPi" or self.pack is not None
        self.next_btn.setEnabled(bool(self.package and ready and self.trust.isChecked()))

    def mode(self) -> str:
        return self.modes[self.dependencies.currentIndex()]

    def invalidate_pack(self):
        self.pack = None
        self.pack_info.hide()
        self.reset_consent()

    def download_plan(self):
        # The source of the server and of Python wheels are independent.
        # Only the on-Pi mode invokes --install-deps.
        origin = ("Bundle", "GitHub", "GitHub", "Local")[self.source.currentIndex()]
        mode = self.mode()
        plan = self.t("downloads" + origin + "." + mode)
        if mode == "packOnPi" and self.usb.isChecked():
            plan += " " + self.t("downloadsAcl")
        self.downloads.setText(plan)

    def runtime_changed(self):
        self.invalidate_pack()
        self.error.hide()
        self.zip_sha.clear()
        self.zip_path.choose(None)
        mode = self.mode()
        package = self.package
        self.dependencies.setEnabled(bool(package))
        assert self.session and self.session.host
        issue = package.usb_issue(self.session.host, mode != "packOnPi") if package else None
        self.usb.setChecked(False)
        self.usb.setEnabled(bool(package) and not issue)
        self.usb_help.setText(self.t("error." + issue if issue else "usbHelp"))
        available = False
        self.offline_name.hide()
        self.pack_help.setVisible(bool(package) and mode != "packOnPi")
        if mode != "packOnPi" and package:
            assert self.session and self.session.host
            try:
                platform = self.session.host.platform()
                self.pack_help.setText(
                    self.t("packHosted" if mode == "packRelease" else "packOffline")
                )
                self.offline_name.setPlainText(platform.filename(package.release.version))
                self.offline_name.show()
                available = True
            except Failure as exc:
                self.pack_help.setText(self.t("error." + exc.code))
        self.download_plan()
        self.locate_pack.setVisible(available and mode == "packRelease")
        for widget in (self.zip_path, self.zip_pick, self.zip_sha, self.zip_label, self.zip_verify):
            widget.setVisible(available and mode == "packLocal")

    def pick_pack(self):
        selected, _ = QFileDialog.getOpenFileName(
            self, self.t("packPick"), str(self.directory), "OpenLaserPi (*.zip)"
        )
        if selected:
            self.directory = Path(selected).parent
            self.zip_path.choose(Path(selected))
            self.zip_sha.clear()

    def check_pack(self):
        assert self.session and self.session.host
        package = self.package
        if not package or self.mode() == "packOnPi":
            return
        platform = self.session.host.platform()
        self.invalidate_pack()
        if self.mode() == "packRelease":
            self.run(lambda _: Pack.official(package.release, platform), self.selected_pack)
        else:
            file = self.zip_path.path
            if not file:
                self.warn("error.packRequired")
                return
            sha = self.zip_sha.text()
            self.run(lambda _: Pack.local(package.release, platform, file, sha), self.selected_pack)

    def selected_pack(self, pack: Pack):
        self.pack = pack
        self.reset_consent()
        self.error.hide()
        self.pack_info.show_value(f"{pack.size / 1024**2:.2f} MiB   ·   SHA-256", pack.digest)
        # Wait for the text block to wrap at this window width before scrolling.
        QTimer.singleShot(0, self.show_verification)

    def show_verification(self):
        if self.step == 4 and self.pack:
            self.viewport_area.ensureWidgetVisible(self.pack_info, 12, 72)

    def selected(self, package: Package):
        self.package = package
        self.reset_consent()
        self.error.hide()
        entry = package.release
        self.build_info.show_value(
            f"{entry.version}   ·   {entry.size / 1024:.1f} KiB   ·   SHA-256", entry.sha256
        )
        self.runtime_changed()

    def find_releases(self):
        preview = self.source.currentIndex() == 2
        self.invalidate()
        self.run(lambda _: deploy.choices(preview), self.received)

    def received(self, options: list[Package]):
        self.versions.clear()
        self.options = options
        if not options:
            self.warn("noReleases")
            self.can_install()
            return
        self.version_label.show()
        self.versions.show()
        self.versions.addItems([item.release.version for item in options])

    def version_selected(self, index: int):
        if 0 <= index < len(self.options):
            self.selected(self.options[index])

    def pick_package(self):
        selected, _ = QFileDialog.getOpenFileName(
            self, self.t("selectArchive"), str(self.directory), "OpenLaserPi (*.tar.gz)"
        )
        if selected:
            self.directory = Path(selected).parent
            self.archive.choose(Path(selected))
            self.sha.clear()

    def check_build(self):
        file = self.archive.path
        if not file:
            self.warn("error.archive")
            return
        sha = self.sha.text()
        self.invalidate()
        self.run(lambda _: Package.local(file, sha), self.selected)

    def install(self):
        session, package = self.session, self.package
        assert session and session.host
        approved = self.trust.isChecked()
        if not package or not approved:
            self.warn("error.consent")
            return
        pack = self.pack if self.mode() != "packOnPi" else None
        if self.mode() != "packOnPi" and not pack:
            self.warn("error.packRequired")
            return
        if not session.host.sudo and not self.sudo.text():
            self.warn("error.sudo")
            return
        secret = self.sudo.text()
        self.sudo.setText("")
        lan = self.lan.isChecked()
        usb = self.usb.isEnabled() and self.usb.isChecked()
        self.completed_steps = []
        self.goto(5)
        self.run(
            lambda progress: session.install(
                package, secret, lan, approved, progress, pack=pack, usb=usb
            ),
            self.success,
        )

    def result(self):
        self.description = label(self.t("installing"))
        self.form.addWidget(self.description)
        self.bar = QProgressBar()
        self.bar.setTextVisible(False)
        self.bar.setValue(0)
        self.bar.setAccessibleName(self.t("install"))
        self.form.addWidget(self.bar)
        self.state = label("", "field")
        self.form.addWidget(self.state)
        self.log = QPlainTextEdit()
        self.log.setObjectName("log")
        self.log.setReadOnly(True)
        self.log.setAccessibleName(self.t("log"))
        self.log.setMaximumBlockCount(40)
        self.log.setMinimumHeight(155)
        self.form.addWidget(self.log)
        self.guide = button(
            self.t("guide"), "guide", lambda: QDesktopServices.openUrl(QUrl(RECOVERY))
        )
        self.guide.hide()
        self.form.addWidget(self.guide)

    @Slot(str, int)
    def progress(self, stage: str, percent: int):
        if self.card:
            self.card.progress(stage, percent)
            return
        self.bar.setValue(percent)
        self.state.setText(f"{percent}%   ·   " + self.t("stage." + stage))
        if stage not in self.completed_steps:
            self.completed_steps.append(stage)
            self.log.appendPlainText(self.t("stage." + stage))

    def success(self, installed: Installed):
        self.installed = installed
        self.title.setText(self.t("finished"))
        self.description.setText(self.t("checked", version=installed.version, host=self.hostname))
        self.form.takeAt(self.form.count() - 1)
        if installed.usb:
            self.form.addWidget(label(self.t("usbReady")))
        self.tunnel_address = label("", "field", True)
        self.tunnel_address.hide()
        self.form.addWidget(self.tunnel_address)
        self.form.addWidget(label(self.t("tunnel")))
        command = f"ssh -N -L 127.0.0.1:8787:127.0.0.1:{installed.port} -p {self.port} {self.username}@{self.hostname}"
        notice(self.form, command, "code")
        if installed.lan:
            ip = self.session.identity.ip if self.session else ""
            if network.private(ip) and not ip.startswith("127."):
                self.access_result = notice(
                    self.form, self.t("lanResult", url=f"http://{ip}:{installed.port}")
                )
            else:
                self.access_result = notice(self.form, self.t("lanUnknown", port=installed.port))
            self.form.addWidget(label(self.t("direct")))
        else:
            self.access_result = notice(
                self.form, self.t("existingResult" if self.attach else "localResult")
            )
        self.form.addStretch()

    def open_web(self):
        session = self.session
        assert session
        connecting = self.step == 4
        if connecting:
            assert self.attach and session.host and session.host.installed
            installed = Installed(session.host.installed, False, 8787)
        else:
            assert self.installed
            installed = self.installed
        existing = self.tunnel

        def start(_progress: Any):
            tunnel = existing or Tunnel(session.link, installed.port)
            try:
                connection = http.client.HTTPConnection(
                    "127.0.0.1", urlsplit(tunnel.url).port, timeout=8
                )
                try:
                    connection.request("GET", "/api/health")
                    response = connection.getresponse()
                    report = json.loads(response.read(4096))
                    if (
                        response.status != 200
                        or report["ok"] is not True
                        or report["version"] != installed.version
                    ):
                        raise Failure("tunnel")
                finally:
                    connection.close()
                return tunnel
            except Exception as exc:
                if not existing:
                    tunnel.close()
                raise Failure("tunnel") from exc

        def verified(tunnel: Tunnel):
            if connecting:
                self.goto(5)
                self.success(installed)
                self.title.setText(self.t("existingOnline"))
                self.bar.setValue(100)
                self.state.setText(self.t("existingVerified"))
                self.log.hide()
            self.open_link(tunnel)

        self.run(start, verified)

    def open_link(self, tunnel: Tunnel):
        self.tunnel = tunnel
        self.tunnel_address.setText(self.t("activeTunnel", url=tunnel.url))
        self.tunnel_address.show()
        if not QDesktopServices.openUrl(QUrl(tunnel.url)):
            self.warn("error.tunnel")

    def closeEvent(self, event: QCloseEvent):
        if self.task:
            event.ignore()
            self.warn("keepOpen")
            return
        self.close_link()
        super().closeEvent(event)
