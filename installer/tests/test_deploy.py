import socket
import urllib.request

import pytest

paramiko = pytest.importorskip("paramiko")

from desktop import deploy, network, target  # noqa: E402
from desktop.network import Failure, Login  # noqa: E402
from desktop.tunnel import Tunnel  # noqa: E402


@pytest.mark.parametrize(
    "name",
    [
        "169.1.1.1",
        "8.8.8.8",
        "172.32.0.1",
        "..",
        "m\npi",
        "--wrong",
        "host && a",
        "http://pi",
        "user@my-pi",
    ],
)
def test_local_destinations(name):
    with pytest.raises(Failure, match="host"):
        network.check_host(name)


def test_closed_port_and_bad_identity():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        with pytest.raises(Failure, match="connection"):
            network.identify("127.0.0.1", sock.getsockname()[1])


def test_key_rotation_before_auth(peer, tmp_path):
    pin = peer.fingerprint()
    with pytest.raises(Failure, match="confirmKey"):
        deploy.Session.sign_in(pin, peer.login, False)
    assert not peer.checked
    hosts = paramiko.HostKeys()
    hosts.add(f"[127.0.0.1]:{peer.port}", peer.key.get_name(), peer.key)
    hosts.save(str(tmp_path / "known_hosts"))
    assert peer.fingerprint().known
    peer.key = paramiko.RSAKey.generate(2048)
    with pytest.raises(Failure, match="changed"):
        deploy.Session.sign_in(pin, peer.login, True)
    with pytest.raises(Failure, match="changed"):
        peer.fingerprint()
    assert not peer.checked


def test_rejected_credentials_and_key_login(peer, tmp_path):
    pin = peer.fingerprint()
    assert peer.secret not in repr(peer.login)
    with pytest.raises(Failure, match="auth"):
        deploy.Session.sign_in(pin, Login("tester", "rejected"), True)
    path = tmp_path / "ssh-test"
    peer.user_key.write_private_key_file(str(path), password=peer.secret)
    with pytest.raises(Failure, match="privateKey"):
        deploy.Session.sign_in(pin, Login("tester", "bad", path), True)
    connection = deploy.Session.sign_in(pin, Login("tester", peer.secret, path), True)
    try:
        assert connection.host.sudo
        assert peer.checked == ["password", "key"]
    finally:
        connection.close()


@pytest.mark.parametrize(
    "field,value,error",
    [
        ("arch", "armel", "architecture"),
        ("free", 1024, "storage"),
        ("python", "3.9.9", "python"),
        ("os", "bad@remote", "protocol"),
    ],
)
def test_preflight(peer, field, value, error):
    peer.spec[field] = value
    with pytest.raises(Failure, match=error):
        deploy.Session.sign_in(peer.fingerprint(), peer.login, True)
    assert not peer.upload.exists()


@pytest.mark.parametrize("sudo", [True, False])
def test_session_ssh_sftp_consent_failure_and_retry(peer, package, sudo):
    peer.spec["sudo"] = sudo
    session = deploy.Session.sign_in(peer.fingerprint(), peer.login, True)
    try:
        with pytest.raises(Failure, match="consent"):
            session.install(package, "", False, False)
        if not sudo:
            with pytest.raises(Failure, match="sudo"):
                session.install(package, "", False, True)
        peer.failure = "busy"
        with pytest.raises(Failure, match="busy"):
            session.install(package, peer.secret, False, True)
        assert not peer.upload.exists()
        peer.failure = None
        log = []
        result = session.install(
            package, peer.secret, True, True, lambda name, pct: log.append((name, pct))
        )
        assert result.lan and result.version == package.release.version
        assert not peer.upload.exists()
        assert [x[1] for x in log] == sorted(x[1] for x in log)
        assert log[-1] == ("done", 100)
        assert peer.secret not in repr(log)
        assert all(peer.secret.encode() not in command for command in peer.commands)
        tunnel = Tunnel(session.link, result.port)
        try:
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            with opener.open(tunnel.url, timeout=4) as response:
                assert response.read() == b"ok"
            assert peer.destinations == [("127.0.0.1", 8787)]
        finally:
            tunnel.close()
    finally:
        session.close()


def test_local_integrity_and_remote_extraction(package, tmp_path):
    dest = tmp_path / "extracted"
    target.extract(package.file, dest, package.release.version)
    assert (dest / "install.sh").read_text() == "exit 1"
    package.file.write_bytes(b"bad")
    with pytest.raises(Failure, match="checksum"):
        package.verify(tmp_path)
    with pytest.raises(Failure, match="checksum"):
        deploy.Package.local(package.file, "0" * 64)


def test_broker_failure_and_unexpected_protocol(peer, package):
    peer.failure = "details never passed to UI"
    session = deploy.Session.sign_in(peer.fingerprint(), peer.login, True)
    try:
        with pytest.raises(Failure, match="target"):
            session.install(package, "", True, True)
    finally:
        session.close()


@pytest.mark.parametrize("managed", [True, False])
def test_existing_access_is_unchanged_when_enabling_usb(peer, package, managed):
    peer.spec.update(managed=managed, installed=package.release.version if managed else "")
    session = deploy.Session.sign_in(peer.fingerprint(), peer.login, True)
    try:
        server = session.install(package, "", True, True, usb=True)
        assert server.usb and server.lan is (not managed)
        assert peer.commands[-1].endswith(b" local-usb" if managed else b" lan-usb")
        assert not peer.upload.exists()
    finally:
        session.close()


def test_no_usb_transfer_for_unavailable_or_ambiguous_request(peer, package, pack):
    from dataclasses import replace

    peer.spec["acl"] = False
    session = deploy.Session.sign_in(peer.fingerprint(), peer.login, True)
    old = replace(package, release=replace(package.release, version="0.1.0-alpha.1"))
    try:
        with pytest.raises(Failure, match="consent"):
            session.install(package, "", False, True, usb="true")
        with pytest.raises(Failure, match="usbRelease"):
            session.install(old, "", False, True, usb=True)
        with pytest.raises(Failure, match="usbAcl"):
            session.install(package, "", False, True, usb=True, pack=pack())
        assert len(peer.commands) == 1 and peer.commands[0].endswith(b" probe")
    finally:
        session.close()


@pytest.mark.parametrize("reported", [None, False, 1, "enabled"])
def test_explicit_usb_request_must_be_verified_on_target(reported):
    with pytest.raises(Failure, match="health"):
        deploy.Installed.read(
            {"ok": True, "version": "x", "port": 8787, "lan": False, "usb": reported}, "x", usb=True
        )
