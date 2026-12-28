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
    wizard.archive.setText(str(package.file))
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
    wizard.zip_path.setText(str(wheels.file))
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
    assert wheels.digest in wizard.pack_info.toPlainText()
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
