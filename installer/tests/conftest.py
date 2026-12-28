"""A disposable SSH peer with no shell or file access outside its test directory."""

import hashlib
import io
import json
import os
import secrets
import shlex
import socket
import tarfile
import threading
import zipfile
from contextlib import suppress

import pytest

os.environ["QT_QPA_PLATFORM"] = "offscreen"

try:
    import paramiko
except ImportError:
    paramiko = None

MOCK_DIR = "/tmp/openlaserpi-setup-ABCDEFGH"
MOCK_PACK = MOCK_DIR + "/wheels.zip"
PINS = b"test-lock"
MOCK_UPLOAD = MOCK_DIR + "/server.tar.gz"


@pytest.fixture
def package(tmp_path):
    from desktop.deploy import Package
    from openlaserpi import VERSION

    path = tmp_path / f"openlaserpi-{VERSION}-server.tar.gz"
    bodies = {
        "install.sh": b"exit 1",
        "deployment/requirements.txt": PINS,
        "uninstall.sh": b"exit 1",
        "frontend/dist/index.html": b"test",
        "backend/openlaserpi/__init__.py": f'VERSION = "{VERSION}"\n'.encode(),
        "scripts/package_server.py": b"pass",
    }
    bodies["SHA256SUMS"] = "".join(
        f"{hashlib.sha256(data).hexdigest()}  {name}\n" for name, data in bodies.items()
    ).encode()
    with tarfile.open(path, mode="w:gz") as tar:
        for name, value in bodies.items():
            item = tarfile.TarInfo(f"openlaserpi-{VERSION}/" + name)
            item.size = len(value)
            tar.addfile(item, io.BytesIO(value))
    return Package.local(path, hashlib.sha256(path.read_bytes()).hexdigest())


@pytest.fixture
def pack(tmp_path, package):
    from desktop.packs import Pack, Platform

    def build(arch="arm64", header=None, compression=zipfile.ZIP_STORED):
        platform = Platform("trixie", arch, "cp313")
        out = tmp_path / platform.filename(package.release.version)
        info = {
            "version": package.release.version,
            "release": "trixie",
            "arch": arch,
            "python": "cp313",
            "lock": hashlib.sha256(PINS).hexdigest(),
            **(header or {}),
        }
        with zipfile.ZipFile(out, "w", compression=compression) as z:
            z.writestr("openlaserpi.json", json.dumps(info))
            z.writestr("test-1-py3-none-any.whl", b"fixture bytes")
        return Pack.local(
            package.release, platform, out, hashlib.sha256(out.read_bytes()).hexdigest()
        )

    return build


@pytest.fixture
def peer(tmp_path):
    if not paramiko:
        pytest.skip("Install the setup dependency group")
    from desktop.deploy import TARGET
    from desktop.network import Login, identify

    class Files(paramiko.SFTPServerInterface):
        def open(self, path, flags, attr):
            if path == MOCK_PACK and fake.drop_pack:
                return paramiko.SFTP_FAILURE
            if path not in (MOCK_UPLOAD, MOCK_PACK):
                return paramiko.SFTP_PERMISSION_DENIED
            handle = paramiko.SFTPHandle(flags)
            handle.writefile = fake.files[path].open("wb")
            return handle

        def stat(self, path):
            if path in fake.files and fake.files[path].is_file():
                return paramiko.SFTPAttributes.from_stat(fake.files[path].stat())
            return paramiko.SFTP_NO_SUCH_FILE

        def remove(self, path):
            if path in fake.files:
                fake.files[path].unlink(missing_ok=True)
                return paramiko.SFTP_OK
            return paramiko.SFTP_PERMISSION_DENIED

        def rmdir(self, path):
            return paramiko.SFTP_OK if path == MOCK_DIR else paramiko.SFTP_PERMISSION_DENIED

    class Peer(paramiko.ServerInterface):
        def __init__(self):
            self.secret = secrets.token_urlsafe(24)
            self.login = Login("tester", self.secret)
            self.key = paramiko.RSAKey.generate(2048)
            self.user_key = paramiko.RSAKey.generate(2048)
            self.upload = tmp_path / "incoming"
            self.pack = tmp_path / "offline-pack"
            self.files = {MOCK_UPLOAD: self.upload, MOCK_PACK: self.pack}
            self.drop_pack = False
            self.received = []
            self.destinations = []
            self.channels = []
            self.links = []
            self.checked = []
            self.commands = []
            self.errors = []
            self.failure = None
            self.health = None
            self.spec = dict(
                os="debian",
                release="13",
                arch="arm64",
                codename="trixie",
                runtime=True,
                acl=True,
                python="3.13.5",
                sudo=True,
                free=800 * 1024**2,
                installed="",
                managed=False,
            )
            self.socket = socket.socket()
            self.socket.bind(("127.0.0.1", 0))
            self.port = self.socket.getsockname()[1]
            self.socket.listen(5)
            self.socket.settimeout(0.2)
            self.running = True
            self.worker = threading.Thread(target=self.listen, daemon=True)
            self.worker.start()

        def fingerprint(self):
            return identify("127.0.0.1", self.port, tmp_path / "known_hosts")

        def listen(self):
            while self.running:
                try:
                    sock, _ = self.socket.accept()
                except TimeoutError:
                    continue
                except OSError:
                    break
                thread = threading.Thread(target=self.service, args=(sock,), daemon=True)
                thread.start()

        def service(self, sock):
            with suppress(OSError, EOFError, paramiko.SSHException):
                link = paramiko.Transport(sock)
                self.links.append(link)
                link.add_server_key(self.key)
                link.set_subsystem_handler("sftp", paramiko.SFTPServer, Files)
                link.start_server(server=self)
                while self.running and link.is_active():
                    channel = link.accept(0.1)
                    if channel:
                        self.channels.append(channel)
                        if channel.get_name() in set(self._forwards):
                            channel.settimeout(3)
                            request = channel.recv(8192)
                            if request.startswith(b"GET /"):
                                body = (
                                    json.dumps(self.health).encode()
                                    if request.startswith(b"GET /api/health ")
                                    else b"ok"
                                )
                                header = f"HTTP/1.1 200 OK\r\nContent-Length: {len(body)}\r\n\r\n".encode()
                                channel.sendall(header + body)
                            channel.close()

        _forwards = []

        def check_channel_direct_tcpip_request(self, chanid, origin, destination):
            self.destinations.append(destination)
            self._forwards.append(str(chanid))
            return paramiko.OPEN_SUCCEEDED

        def check_auth_password(self, username, password):
            self.checked.append("password")
            return (
                paramiko.AUTH_SUCCESSFUL
                if password == self.secret and username == "tester"
                else paramiko.AUTH_FAILED
            )

        def check_auth_publickey(self, username, key):
            self.checked.append("key")
            return (
                paramiko.AUTH_SUCCESSFUL
                if key == self.user_key and username == "tester"
                else paramiko.AUTH_FAILED
            )

        def get_allowed_auths(self, username):
            return "publickey,password"

        def check_channel_request(self, kind, chanid):
            return (
                paramiko.OPEN_SUCCEEDED
                if kind == "session"
                else paramiko.OPEN_FAILED_ADMINISTRATIVELY_PROHIBITED
            )

        def check_channel_exec_request(self, channel, command):
            self.commands.append(command)
            threading.Timer(0.03, self.answer, args=(channel, command)).start()
            return True

        def answer(self, channel, command):
            try:
                args = shlex.split(command.decode())
                assert self.secret not in args
                index = args.index(TARGET.read_text(encoding="utf-8"))
                action = args[index + 1 :]

                def emit(data):
                    channel.sendall((json.dumps(data) + "\n").encode())

                if action == ["probe"]:
                    emit(self.spec)
                elif action == ["stage"]:
                    emit({"folder": MOCK_DIR})
                elif action[0] == "install":
                    assert args[0] == "/usr/bin/sudo"
                    if not self.spec["sudo"]:
                        assert channel.recv(2048).decode() == self.secret + "\n"
                    assert (
                        action[1] == MOCK_DIR
                        and action[2] == hashlib.sha256(self.upload.read_bytes()).hexdigest()
                    )
                    emit({"stage": "verifyRemote"})
                    if len(action) == 6:
                        assert action[5] == hashlib.sha256(self.pack.read_bytes()).hexdigest()
                        self.received.append(action[5])
                        emit({"stage": "runtime"})
                    else:
                        assert len(action) == 5 and not self.pack.exists()
                        emit({"stage": "packages"})
                    if self.failure:
                        emit({"error": self.failure})
                    else:
                        emit({"stage": "service"})
                        emit({"stage": "checkHealth"})
                        emit(
                            {
                                "ok": True,
                                "version": action[3],
                                "lan": action[4] in ("lan", "lan-usb"),
                                "usb": action[4] in ("local-usb", "lan-usb"),
                                "port": 8787,
                            }
                        )
                else:
                    raise AssertionError
                channel.send_exit_status(0)
            except (OSError, EOFError):
                return
            except Exception as exc:
                self.errors.append(exc)
                channel.send_exit_status(99)
            finally:
                with suppress(OSError, EOFError):
                    channel.close()

        def close(self):
            self.running = False
            self.socket.close()
            for link in self.links:
                link.close()
            self.worker.join(1)

    fake = Peer()
    try:
        yield fake
    finally:
        fake.close()
        assert not fake.errors
