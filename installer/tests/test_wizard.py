"""Offscreen Qt with a real, local protocol fixture. No desktop settings are written."""

import re
import time
from pathlib import Path

import pytest

pytest.importorskip("PySide6")
pytest.importorskip("paramiko")

from desktop import deploy, network  # noqa: E402
from desktop.main import Wizard, application, catalog  # noqa: E402
from PySide6.QtWidgets import QComboBox, QRadioButton, QWidget  # noqa: E402


@pytest.fixture(scope="module")
def app():
    return application()


@pytest.fixture
def wizard(app, monkeypatch, tmp_path):
    original = network.identify
    monkeypatch.setattr(
        network, "identify", lambda host, port, *_: original(host, port, tmp_path / "known_hosts")
    )
    window = Wizard()
    window.show()
    app.processEvents()
    yield window
    wait(app, window)
    window.close()
    app.processEvents()


def wait(app, window):
    end = time.monotonic() + 15
    while window.task and time.monotonic() < end:
        app.processEvents()
        time.sleep(0.01)
    app.processEvents()
    assert window.task is None


def shot(app, window, name):
    app.processEvents()
    folder = Path(__file__).parents[2] / ".tmp" / "screens"
    folder.mkdir(exist_ok=True, parents=True)
    assert window.grab().save(str(folder / ("setup-" + name + ".png")))
    assert window.viewport_area.horizontalScrollBar().maximum() == 0, sorted(
        [
            (widget.minimumSizeHint().width(), widget.objectName(), type(widget).__name__)
            for widget in window.page.findChildren(QWidget)
            if widget.isVisible()
        ],
        reverse=True,
    )[:8]


def advance(app, window):
    assert window.next_btn.isEnabled()
    window.next_btn.click()
    wait(app, window)


def test_catalogs_complete():
    en = catalog("en")
    de = catalog("de")
    assert len(en) > 80 and set(en) == set(de)
    for k in en:
        assert sorted(re.findall(r"{\w+}", en[k])) == sorted(re.findall(r"{\w+}", de[k]))
    assert {"error." + code for code in deploy.ERRORS} <= set(en)
    assert {"stage." + code for code in deploy.STAGES} <= set(en)


def test_language_and_imager(wizard, app):
    assert wizard.language == "en"
    shot(app, wizard, "welcome")
    wizard.page.findChild(QComboBox, "language").setCurrentIndex(1)
    assert wizard.language == "de"
    wizard.page.findChild(QRadioButton, "fresh").click()
    assert wizard.imager.isVisible() and "löscht" in wizard.instructions.text()
    shot(app, wizard, "imager")
    advance(app, wizard)
    wizard.host_field.setText("http://invalid.local/")
    advance(app, wizard)
    assert wizard.error.text() == catalog("de")["error.host"]
    wizard.prev.click()
    assert wizard.language == "de" and wizard.imager.isVisible()


def test_flow_failed_login_and_recovery(wizard, app, peer, package, monkeypatch):
    monkeypatch.setattr(deploy.Package, "bundled", lambda: package)
    monkeypatch.setattr(
        network, "discover", lambda: [network.Found("test.local", "127.0.0.1", peer.port)]
    )
    advance(app, wizard)
    wizard.page.findChild(type(wizard.next_btn), "discover").click()
    wait(app, wizard)
    wizard.results.setCurrentIndex(1)
    assert wizard.port_field.value() == peer.port and wizard.host_field.text() == "127.0.0.1"
    advance(app, wizard)
    assert wizard.step == 2 and not wizard.next_btn.isEnabled()
    assert not peer.checked
    assert "".join(wizard.fingerprint.view.text().split()) == wizard.identity.fingerprint
    wizard.fingerprint.copy_button.click()
    assert app.clipboard().text() == wizard.identity.fingerprint
    assert not wizard.confirm.isChecked()
    wizard.confirm.click()
    shot(app, wizard, "host")
    advance(app, wizard)
    wizard.user_field.setText(peer.login.username)
    wizard.page.findChild(QComboBox, "method").setCurrentIndex(1)
    shot(app, wizard, "login")
    wizard.secret.setText("wrong")
    advance(app, wizard)
    assert wizard.error.text() == catalog("en")["error.auth"]
    assert not wizard.secret.text()
    wizard.secret.setText(peer.secret)
    advance(app, wizard)
    assert wizard.step == 4 and not wizard.next_btn.isEnabled()
    assert not wizard.lan.isChecked()
    wizard.trust.click()
    wizard.lan.click()
    assert not wizard.next_btn.isEnabled() and not wizard.trust.isChecked()
    wizard.lan.click()
    wizard.trust.click()
    shot(app, wizard, "review")
    peer.failure = "installation"
    advance(app, wizard)
    assert wizard.step == 5
    assert wizard.error.text() == catalog("en")["error.installation"]
    assert peer.secret not in wizard.log.toPlainText()
    assert wizard.next_btn.text() == catalog("en")["retry"]
    advance(app, wizard)
    assert wizard.step == 4 and not wizard.next_btn.isEnabled()
    peer.failure = None
    wizard.trust.click()
    advance(app, wizard)
    assert wizard.installed and wizard.step == 5
    assert not wizard.installed.lan and wizard.bar.value() == 100
    assert wizard.title.text() == catalog("en")["finished"]
    assert peer.secret not in wizard.log.toPlainText() and not peer.upload.exists()
    shot(app, wizard, "installed")


def test_local_source_requires_digest_and_consent(wizard, app, peer, package):
    session = deploy.Session.sign_in(peer.fingerprint(), peer.login, True)
    wizard.resize(750, 570)
    wizard.language = "de"
    wizard.authorized(session)
    wizard.source.setCurrentIndex(3)
    wizard.archive.choose(package.file)
    wizard.sha.setText("0" * 64)
    wizard.verify_button.click()
    wait(app, wizard)
    assert wizard.error.text() == catalog("de")["error.checksum"]
    assert not wizard.next_btn.isEnabled()
    wizard.sha.setText(package.release.sha256)
    wizard.verify_button.click()
    wait(app, wizard)
    wizard.trust.click()
    assert wizard.next_btn.isEnabled()
    shot(app, wizard, "review-small")
    wizard.sha.setText("a" * 64)
    assert not wizard.next_btn.isEnabled()


def test_matching_offline_pack_with_retry_and_change_of_consent(
    wizard, app, peer, package, pack, monkeypatch
):
    monkeypatch.setattr(deploy.Package, "bundled", lambda: package)
    session = deploy.Session.sign_in(peer.fingerprint(), peer.login, True)
    wheels = pack()
    wizard.resize(790, 630)
    wizard.language = "de"
    wizard.authorized(session)
    wizard.trust.click()
    assert wizard.next_btn.isEnabled()
    wizard.dependencies.setCurrentIndex(wizard.modes.index("packLocal"))
    assert not wizard.trust.isChecked() and not wizard.next_btn.isEnabled()
    assert wizard.zip_pick.isVisible()
    assert wizard.offline_name.toPlainText() == wheels.name
    wizard.zip_path.choose(wheels.file)
    wizard.zip_sha.setText("0" * 64)
    wizard.zip_verify.click()
    wait(app, wizard)
    assert wizard.error.text() == catalog("de")["error.packChecksum"]
    wizard.trust.click()
    assert not wizard.next_btn.isEnabled()
    wizard.zip_sha.setText(wheels.digest)
    wizard.zip_verify.click()
    wait(app, wizard)
    assert not wizard.trust.isChecked() and wizard.pack == wheels
    assert wizard.pack_info.value == wheels.digest
    wizard.pack_info.copy_button.click()
    assert app.clipboard().text() == wheels.digest
    assert "".join(wizard.pack_info.view.text().split()) == wheels.digest
    assert not wizard.trust.isChecked()
    shot(app, wizard, "offline-review")
    wizard.trust.click()
    assert wizard.next_btn.isEnabled()
    wizard.zip_sha.setText("f" * 64)
    assert not wizard.trust.isChecked() and not wizard.next_btn.isEnabled()
    wizard.zip_sha.setText(wheels.digest)
    wizard.zip_verify.click()
    wait(app, wizard)
    wizard.trust.click()
    advance(app, wizard)
    assert wizard.installed and peer.received == [wheels.digest]
    assert catalog("de")["stage.verifyPack"] in wizard.log.toPlainText()
    assert catalog("de")["stage.packages"] not in wizard.log.toPlainText()


def test_armhf_review_never_downgrades_to_online(wizard, app, peer, package, pack, monkeypatch):
    monkeypatch.setattr(deploy.Package, "bundled", lambda: package)
    peer.spec["arch"] = "armhf"
    wheels = pack("armhf")
    session = deploy.Session.sign_in(peer.fingerprint(), peer.login, True)
    calls = []

    def find(server, platform):
        calls.append((server, platform))
        return wheels

    monkeypatch.setattr(deploy.Pack, "official", find)
    wizard.authorized(session)
    wizard.trust.click()
    assert not calls and not wizard.next_btn.isEnabled()
    assert "packOnPi" not in wizard.modes
    wizard.locate_pack.click()
    wait(app, wizard)
    assert calls == [(package.release, wheels.target)]
    assert not wizard.trust.isChecked()
    wizard.trust.click()
    assert wizard.next_btn.isEnabled()
    wizard.source.setCurrentIndex(3)
    assert wizard.pack is None and not wizard.next_btn.isEnabled()
    assert not wizard.locate_pack.isVisible()


def test_missing_offline_prerequisites_are_explained(wizard, app, peer, package, monkeypatch):
    monkeypatch.setattr(deploy.Package, "bundled", lambda: package)
    peer.spec["runtime"] = False
    session = deploy.Session.sign_in(peer.fingerprint(), peer.login, True)
    wizard.authorized(session)
    wizard.dependencies.setCurrentIndex(wizard.modes.index("packLocal"))
    assert wizard.pack_help.text() == catalog("en")["error.prerequisites"]
    assert not wizard.zip_pick.isVisible()
    wizard.trust.click()
    assert not wizard.next_btn.isEnabled()
    wizard.dependencies.setCurrentIndex(wizard.modes.index("packOnPi"))
    wizard.trust.click()
    assert wizard.next_btn.isEnabled()


@pytest.fixture
def prepared_card(wizard, app, tmp_path, monkeypatch, package):
    from desktop import image_kit
    from image_sample import make_kit
    from PySide6.QtCore import QStandardPaths
    from PySide6.QtGui import QDesktopServices
    from PySide6.QtWidgets import QFileDialog

    kit, file, raw = make_kit(tmp_path)
    opened = []
    monkeypatch.setattr(image_kit, "available", lambda: True)
    monkeypatch.setattr(
        image_kit, "bundled", lambda sha: kit if sha == package.release.sha256 else None
    )
    monkeypatch.setattr(deploy.Package, "bundled", lambda: package)
    monkeypatch.setattr(QStandardPaths, "writableLocation", lambda *_: str(tmp_path))
    monkeypatch.setattr(QFileDialog, "getOpenFileName", lambda *_: (str(file), ""))
    monkeypatch.setattr(QFileDialog, "getExistingDirectory", lambda *_: str(tmp_path))
    monkeypatch.setattr(QDesktopServices, "openUrl", lambda url: opened.append(url) is None)
    wizard.build_page()
    app.processEvents()
    return file, raw, opened


@pytest.mark.parametrize("language", ["de", "en"])
def test_prepare_card_and_open_only_the_verified_manifest(wizard, app, prepared_card, language):
    import lzma

    from desktop.images.prepare import IMAGE_NAME

    file, raw, opened = prepared_card
    wizard.page.findChild(QComboBox, "language").setCurrentIndex(int(language == "de"))
    wizard.page.findChild(QRadioButton, "fresh").click()
    assert wizard.next_btn.text() == catalog(language)["cardNext"]
    shot(app, wizard, "card-start-" + language)
    advance(app, wizard)
    assert wizard.card.method.currentIndex() == 0 and wizard.next_btn.isEnabled()
    assert wizard.card.steps.text() == catalog(language)["cardProgressCreate"]
    wizard.card.method.setCurrentIndex(1)
    assert not wizard.next_btn.isEnabled()
    wizard.card.choose.click()
    assert wizard.card.file.path == file and wizard.next_btn.isEnabled()
    wizard.page.findChild(type(wizard.next_btn), "chooseFolder").click()
    shot(app, wizard, "card-file-" + language)
    wizard.resize(740, 550)
    shot(app, wizard, "card-compact-" + language)
    advance(app, wizard)
    assert wizard.output and not opened
    repo = wizard.output[0]
    assert wizard.card.steps.text() == catalog(language)["cardProgressReady"]
    assert not wizard.destination_hint.isVisible()
    assert lzma.decompress((repo.parent / IMAGE_NAME).read_bytes()) == raw
    assert not wizard.error.isVisible()
    shot(app, wizard, "card-finished-compact-" + language)
    wizard.resize(900, 724)
    shot(app, wizard, "card-finished-" + language)
    wizard.card.launch()
    assert wizard.card.steps.text() == catalog(language)["cardProgressSent"]
    assert [Path(uri.toLocalFile()) for uri in opened] == [repo]
    wizard.card.folder_link()
    assert Path(opened[-1].toLocalFile()) == repo.parent
    repo.write_bytes(b"replaced")
    wizard.card.launch()
    assert len(opened) == 2 and wizard.error.text() == catalog(language)["error.imageMissing"]
    wizard.prev.click()
    assert wizard.page.findChild(QRadioButton, "fresh").isChecked()
    advance(app, wizard)
    wizard.card.again()
    assert not wizard.output
    assert wizard.card.method.currentIndex() == 0
    assert repo.read_bytes() == b"replaced"


def test_invalid_local_os_retry_and_cancel_during_download(wizard, app, prepared_card, monkeypatch):
    import threading

    from desktop.images import prepare

    file, _, opened = prepared_card
    wizard.page.findChild(QRadioButton, "fresh").click()
    advance(app, wizard)
    wizard.card.method.setCurrentIndex(1)
    wizard.card.choose.click()
    before = set(file.parent.iterdir())
    file.write_bytes(b"unexpected edition")
    advance(app, wizard)
    assert not wizard.output and wizard.error.text() == catalog("en")["error.imageSourceError"]
    assert wizard.next_btn.isEnabled()
    wizard.card.method.setCurrentIndex(0)
    paused = threading.Event()
    release = threading.Event()

    def downloading(base, f, progress):
        paused.set()
        release.wait(5)
        progress("imageDownload", 20)
        pytest.fail("worker did not honour cancellation")

    monkeypatch.setattr(prepare, "download", downloading)
    wizard.next_btn.click()
    try:
        assert paused.wait(3)
        assert wizard.prev.isEnabled() and not wizard.exit.isEnabled()
        assert not wizard.close()
        wizard.prev.click()
        assert not wizard.prev.isEnabled()
    finally:
        release.set()
    wait(app, wizard)
    assert not wizard.output and wizard.error.text() == catalog("en")["error.imageCancelled"]
    # The server fixture also matches OpenLaserPi-* on a case-insensitive filesystem.
    # Check every path, including any partially downloaded or hidden OS files.
    assert not opened and set(file.parent.iterdir()) == before
    assert file.read_bytes() == b"unexpected edition"
    assert wizard.exit.isEnabled() and wizard.prev.isEnabled() and wizard.next_btn.isEnabled()


def test_first_boot_then_existing_tunnel_without_install_or_sudo(wizard, app, prepared_card, peer):
    from openlaserpi import VERSION

    _, _, opened = prepared_card
    wizard.page.findChild(QRadioButton, "fresh").click()
    advance(app, wizard)
    wizard.card.method.setCurrentIndex(1)
    wizard.card.choose.click()
    advance(app, wizard)
    advance(app, wizard)
    wizard.host_field.setText("127.0.0.1")
    wizard.port_field.setValue(peer.port)
    advance(app, wizard)
    wizard.confirm.click()
    advance(app, wizard)
    wizard.user_field.setText(peer.login.username)
    wizard.page.findChild(QComboBox, "method").setCurrentIndex(1)
    wizard.secret.setText(peer.secret)
    peer.spec["sudo"] = False
    advance(app, wizard)
    assert wizard.awaiting and wizard.step == 4 and not wizard.attach
    assert wizard.next_btn.text() == catalog("en")["cardRetry"]
    peer.spec.update(managed=True, installed=VERSION)
    advance(app, wizard)
    assert wizard.attach and not wizard.awaiting
    assert not opened and wizard.next_btn.isEnabled()
    shot(app, wizard, "installed-existing")
    peer.health = {"ok": True, "version": "0.0.0"}
    advance(app, wizard)
    assert not opened and wizard.error.text() == catalog("en")["error.tunnel"]
    assert wizard.next_btn.text() == catalog("en")["web"]
    peer.health = {"ok": True, "version": VERSION}
    advance(app, wizard)
    assert wizard.installed.version == VERSION and wizard.step == 5
    assert len(opened) == 1 and opened[0].toString() == wizard.tunnel.url
    assert wizard.tunnel.url in wizard.tunnel_address.text()
    assert wizard.access_result.text() == catalog("en")["existingResult"]
    assert len(peer.commands) == 2
    assert all(
        c.startswith(b"/usr/bin/python3 -I -c") and c.endswith(b" probe") for c in peer.commands
    )
    assert peer.destinations == [("127.0.0.1", 8787)] * 2
    assert not peer.received and not peer.upload.exists()
    assert wizard.state.text() == catalog("en")["existingVerified"]
    shot(app, wizard, "verified-existing")


def test_existing_installation_can_still_be_explicitly_updated(
    wizard, app, peer, package, monkeypatch
):
    monkeypatch.setattr(deploy.Package, "bundled", lambda: package)
    peer.spec.update(managed=True, installed=package.release.version)
    session = deploy.Session.sign_in(peer.fingerprint(), peer.login, True)
    wizard.authorized(session)
    assert wizard.attach
    wizard.page.findChild(type(wizard.next_btn), "updateExisting").click()
    app.processEvents()
    assert not wizard.attach and not wizard.next_btn.isEnabled()
    assert not wizard.lan.isEnabled()
    assert len(peer.commands) == 1 and not peer.received
    wizard.trust.click()
    assert wizard.next_btn.isEnabled()


@pytest.mark.parametrize("language", ["en", "de"])
def test_accept_one_os_without_moving_or_starting(wizard, app, prepared_card, language):
    from PySide6.QtCore import QMimeData, QPointF, Qt, QUrl
    from PySide6.QtGui import QDragEnterEvent, QDragLeaveEvent, QDragMoveEvent, QDropEvent

    file, _, opened = prepared_card
    original = file.read_bytes()
    before = set(file.parent.iterdir())
    wizard.page.findChild(QComboBox, "language").setCurrentIndex(int(language == "de"))
    wizard.page.findChild(QRadioButton, "fresh").click()
    advance(app, wizard)
    card = wizard.card
    assert card.method.currentIndex() == 0 and card.source is None
    target = card.choose
    assert target.isVisible() and target.text() == catalog(language)["cardDrop"]
    wizard.resize(740, 550)
    shot(app, wizard, "image-drop-" + language)
    data = QMimeData()
    data.setUrls([QUrl.fromLocalFile(str(file))])
    button = Qt.MouseButton.LeftButton
    modifiers = Qt.KeyboardModifier.ShiftModifier
    move = Qt.DropAction.MoveAction
    copy = Qt.DropAction.CopyAction
    unsupported = QDragEnterEvent(QPointF(2, 2), move, data, button, modifiers)
    target.dragEnterEvent(unsupported)
    assert not unsupported.isAccepted()
    offered = QDragEnterEvent(QPointF(2, 2), move | copy, data, button, modifiers)
    target.dragEnterEvent(offered)
    assert offered.isAccepted() and offered.dropAction() == copy
    assert target.property("hovered") and card.source is None
    target.dragLeaveEvent(QDragLeaveEvent())
    assert not target.property("hovered")
    motion = QDragMoveEvent(QPointF(3, 3), move | copy, data, button, modifiers)
    target.dragMoveEvent(motion)
    assert motion.isAccepted() and motion.dropAction() == copy
    event = QDropEvent(QPointF(5.0, 5.0), move | copy, data, button, modifiers)
    target.dropEvent(event)
    assert event.isAccepted() and event.dropAction() == copy
    assert card.source == file and card.method.currentIndex() == 1
    assert not opened and not wizard.output and wizard.task is None
    assert set(file.parent.iterdir()) == before and file.read_bytes() == original
    assert card.file.path == file and wizard.next_btn.isEnabled()
    advance(app, wizard)
    assert wizard.output and not opened
    assert file.read_bytes() == original


@pytest.mark.parametrize(
    "urls",
    [
        [],
        ["https://example.invalid/test.img.xz"],
        ["file://example.invalid/dir/test.img"],
        ["file:relative.img"],
        ["file:////example.invalid/share/test.img"],
        ["file:///tmp/test.img#fragment"],
        ["file:///tmp/test.img?x=1"],
        ["file:///tmp/one.img", "file:///tmp/second.img.xz"],
        ["file:///tmp/one.img.zip"],
        ["file:///tmp/one.img%00.img"],
        ["file:///tmp/one.img:alternate.img"],
    ],
)
def test_reject_remote_or_ambiguous_os_drops(app, urls):
    from desktop.image_input import selected_file
    from PySide6.QtCore import QMimeData, QUrl

    data = QMimeData()
    data.setUrls([QUrl(url) for url in urls])
    assert selected_file(data) is None


def test_browse_or_drop_on_default_source(wizard, app, prepared_card):
    from desktop.image_input import selected_file
    from PySide6.QtCore import QMimeData, QUrl

    file, _, opened = prepared_card
    data = QMimeData()
    alternate = file.parent / "my OS #2 ü.IMG.XZ"
    data.setUrls([QUrl.fromLocalFile(str(alternate))])
    assert selected_file(data) == alternate
    wizard.page.findChild(QRadioButton, "fresh").click()
    advance(app, wizard)
    wizard.card.choose.click()
    assert wizard.card.source == file
    assert wizard.card.method.currentIndex() == 1
    assert not opened and not wizard.output and not wizard.task
    wizard.card.method.setCurrentIndex(0)
    assert not wizard.card.file.isVisible() and wizard.next_btn.isEnabled()
    assert wizard.card.choose.text() == catalog("en")["cardDrop"]


@pytest.mark.parametrize("failure", ["server", "recipe", "download", "source", "ok"])
def test_installed_download_check_reaches_ready_and_cleans_up(
    wizard, app, prepared_card, tmp_path, monkeypatch, failure
):
    """The full native check must never leave the temp directory or open Imager."""
    import tempfile

    from desktop import image_check, image_kit
    from desktop.images import prepare
    from desktop.images.recipe import ImageError

    file, _, opened = prepared_card
    kit = image_kit.bundled(deploy.Package.bundled().release.sha256)
    monkeypatch.setenv("OLP_TEST_SERVER_HASH", "x" if failure == "server" else kit.server)
    monkeypatch.setenv("OLP_TEST_IMAGE_HASH", "x" if failure == "recipe" else kit.digest)
    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path))
    before = set(tmp_path.iterdir())
    requests = []

    def official(base, dest, progress):
        requests.append(base)
        if failure == "download":
            raise ImageError("imageNetworkError")
        if failure == "source":
            raise ImageError("imageSourceError")
        dest.write(file.read_bytes())

    monkeypatch.setattr(prepare, "download", official)
    code = image_check.exercise(app, kit)
    assert code == {"server": 10, "recipe": 10, "download": 12, "source": 13, "ok": 0}[failure]
    assert requests == ([] if failure in ("server", "recipe") else [kit.base])
    assert not opened
    assert set(tmp_path.iterdir()) == before


@pytest.mark.parametrize("changed", ["icon", "manifest", "extra", "url", "digest", "image"])
def test_installed_catalog_has_only_expected_local_files(tmp_path, changed):
    import hashlib
    import json

    from desktop import image_check
    from desktop.images import prepare
    from image_sample import make_kit

    kit, file, _ = make_kit(tmp_path)
    manifest = prepare.prepare(kit, tmp_path, file)
    original = hashlib.sha256(manifest.read_bytes()).hexdigest()
    assert image_check.matches(kit, manifest, original)
    icon = manifest.parent / prepare.ICON_NAME
    if changed == "icon":
        icon.write_bytes(b"changed")
    elif changed == "manifest":
        manifest.write_bytes(b"changed")
    elif changed == "extra":
        (manifest.parent / "extra").write_bytes(b"unexpected")
    elif changed == "image":
        (manifest.parent / prepare.IMAGE_NAME).write_bytes(b"changed")
    else:
        catalog = json.loads(manifest.read_bytes())
        key = "url" if changed == "url" else "extract_sha256"
        catalog["os_list"][0][key] = "changed"
        manifest.write_text(json.dumps(catalog))
        original = hashlib.sha256(manifest.read_bytes()).hexdigest()
    assert not image_check.matches(kit, manifest, original)


@pytest.mark.parametrize("reason", ["missing", "hostname", "policy"])
def test_offline_self_test_refuses_an_incomplete_tls_runtime(app, monkeypatch, reason):
    import ssl
    import sys
    from types import SimpleNamespace

    from desktop import main

    def initialize():
        if reason == "missing":
            raise FileNotFoundError("missing resource")
        return SimpleNamespace(
            check_hostname=reason != "hostname",
            verify_mode=ssl.CERT_OPTIONAL if reason == "policy" else ssl.CERT_REQUIRED,
        )

    monkeypatch.setattr(ssl, "create_default_context", initialize)
    monkeypatch.setattr(main, "application", lambda: app)
    monkeypatch.setattr(sys, "argv", ["setup", "--self-test"])
    assert main.main() == 22


@pytest.mark.parametrize("language", ["en", "de"])
def test_supervised_setup_is_explicit_and_resets_approval(
    wizard, app, peer, package, monkeypatch, language
):
    monkeypatch.setattr(deploy.Package, "bundled", lambda: package)
    wizard.language = language
    wizard.resize(860, 680)
    session = deploy.Session.sign_in(peer.fingerprint(), peer.login, True)
    wizard.authorized(session)
    assert wizard.usb.isEnabled() and not wizard.usb.isChecked()
    wizard.trust.click()
    assert wizard.next_btn.isEnabled()
    wizard.usb.click()
    assert (
        wizard.usb.isChecked() and not wizard.trust.isChecked() and not wizard.next_btn.isEnabled()
    )
    assert wizard.usb.accessibleName() == catalog(language)["usbSetup"]
    wizard.viewport_area.ensureWidgetVisible(wizard.trust, 10, 100)
    shot(app, wizard, "usb-" + language)
    wizard.trust.click()
    advance(app, wizard)
    assert wizard.installed.usb and not wizard.installed.lan
    assert peer.commands[-1].endswith(b" local-usb")
    assert not any(b"usb_setup.py --de" in cmd for cmd in peer.commands)
    shot(app, wizard, "usb-done-" + language)


def test_setup_offline_switch_requires_acl_and_revokes_consent(
    wizard, app, peer, package, monkeypatch
):
    monkeypatch.setattr(deploy.Package, "bundled", lambda: package)
    peer.spec["acl"] = False
    session = deploy.Session.sign_in(peer.fingerprint(), peer.login, True)
    wizard.authorized(session)
    wizard.usb.click()
    wizard.trust.click()
    assert wizard.next_btn.isEnabled()
    wizard.dependencies.setCurrentIndex(wizard.modes.index("packLocal"))
    assert not wizard.usb.isEnabled() and not wizard.usb.isChecked()
    assert not wizard.trust.isChecked()
    assert wizard.usb_help.text() == catalog("en")["error.usbAcl"]
    wizard.dependencies.setCurrentIndex(wizard.modes.index("packOnPi"))
    assert wizard.usb.isEnabled() and not wizard.usb.isChecked()
    assert not wizard.next_btn.isEnabled()


def test_old_server_packages_keep_usb_disabled(wizard, app, peer, package, monkeypatch):
    from dataclasses import replace

    old = replace(package, release=replace(package.release, version="0.1.0-alpha.1"))
    monkeypatch.setattr(deploy.Package, "bundled", lambda: old)
    session = deploy.Session.sign_in(peer.fingerprint(), peer.login, True)
    wizard.authorized(session)
    assert not wizard.usb.isEnabled() and not wizard.usb.isChecked()
    assert wizard.usb_help.text() == catalog("en")["error.usbRelease"]
    wizard.trust.click()
    assert wizard.next_btn.isEnabled()
    assert peer.commands[-1].endswith(b" probe")


@pytest.mark.parametrize("language", ["en", "de"])
def test_summary_for_every_package_combination(wizard, app, peer, package, monkeypatch, language):
    monkeypatch.setattr(deploy.Package, "bundled", lambda: package)
    wizard.language = language
    wizard.resize(740, 550)
    wizard.authorized(deploy.Session.sign_in(peer.fingerprint(), peer.login, True))
    assert wizard.modes == ["packOnPi", "packRelease", "packLocal"]
    assert not wizard.lan.isChecked()
    assert wizard.access_help.text() == catalog(language)["lanHelp"]
    wizard.lan.click()
    assert wizard.access_help.text() == catalog(language)["lanOpen"]
    wizard.lan.click()
    assert not wizard.lan.isChecked()
    for source, origin in enumerate(["Bundle", "GitHub", "GitHub", "Local"]):
        wizard.source.setCurrentIndex(source)
        if source:
            wizard.selected(package)
        assert "".join(wizard.build_info.view.text().split()) == package.release.sha256
        wizard.build_info.copy_button.click()
        assert app.clipboard().text() == package.release.sha256
        for index, mode in enumerate(wizard.modes):
            wizard.dependencies.setCurrentIndex(index)
            assert wizard.downloads.text() == catalog(language)[f"downloads{origin}.{mode}"]
            assert not wizard.trust.isChecked() and not wizard.next_btn.isEnabled()
            if mode == "packOnPi":
                wizard.usb.click()
                assert wizard.downloads.text().endswith(catalog(language)["downloadsAcl"])
            else:
                assert catalog(language)["downloadsAcl"] not in wizard.downloads.text()
    wizard.viewport_area.ensureWidgetVisible(wizard.downloads)
    shot(app, wizard, "download-summary-" + language)
    assert not peer.upload.exists()


@pytest.mark.parametrize("language", ["en", "de"])
def test_path_summary_and_copy_keep_complete_destination(
    wizard, app, prepared_card, tmp_path, monkeypatch, language
):
    from PySide6.QtWidgets import QFileDialog

    folder = tmp_path / ("workshop-" * 8) / "parts-09"
    folder.mkdir(parents=True)
    monkeypatch.setattr(QFileDialog, "getExistingDirectory", lambda *_: str(folder))
    wizard.resize(740, 550)
    wizard.language = language
    wizard.page.findChild(QRadioButton, "fresh").click()
    advance(app, wizard)
    card = wizard.card
    card.folder()
    card.choose.click()
    app.processEvents()
    assert card.destination.path == folder
    assert card.destination.entry.text() == folder.name
    assert folder.name in wizard.destination_hint.text()
    assert str(folder) == wizard.destination_hint.toolTip()
    card.destination.entry.setFocus()
    app.processEvents()
    assert card.destination.entry.text() == str(folder)
    card.destination.copy_button.click()
    assert app.clipboard().text() == str(folder)
    card.file.copy_button.click()
    assert app.clipboard().text() == str(prepared_card[0])
    wizard.viewport_area.ensureWidgetVisible(card.destination)
    shot(app, wizard, "path-" + language)
    wizard.prev.click()
    assert not wizard.destination_hint.isVisible()


def test_finish_shows_only_confirmed_addresses(wizard, app, peer):
    from dataclasses import replace

    session = deploy.Session.sign_in(peer.fingerprint(), peer.login, True)
    wizard.session = session
    for ip, lan, port, expected in (
        ("127.0.0.1", False, 8866, "localResult"),
        ("127.0.0.1", True, 8867, "lanUnknown"),
        ("192.168.10.101", True, 8868, "lanResult"),
    ):
        session.identity = replace(session.identity, ip=ip)
        wizard.goto(5)
        wizard.success(deploy.Installed("1.0.0", lan, port))
        assert wizard.access_result.text() == wizard.t(
            expected, port=port, url=f"http://{ip}:{port}"
        )
        if expected != "lanResult":
            assert "http://" not in wizard.access_result.text()
    shot(app, wizard, "lan-result")
