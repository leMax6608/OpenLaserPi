"""Local-only discovery, explicit host-key pinning and bounded SSH sessions."""

import contextlib
import hmac
import ipaddress
import re
import socket
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import paramiko
from zeroconf import IPVersion, ServiceBrowser, ServiceListener, Zeroconf

HOST_KEY_FILES = {
    "ssh-ed25519": "ed25519",
    "ecdsa-sha2-nistp256": "ecdsa",
    "ecdsa-sha2-nistp384": "ecdsa",
    "ecdsa-sha2-nistp521": "ecdsa",
    "ssh-rsa": "rsa",
}
LOCAL = tuple(
    ipaddress.ip_network(cidr)
    for cidr in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16", "127.0.0.0/8")
)
DNS = re.compile(r"[A-Za-z0-9](?:[A-Za-z0-9\-]{0,61}[A-Za-z0-9])?")


class Failure(Exception):
    """Stable public code. Exception details and remote output never enter the UI."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def private(ip: str) -> bool:
    try:
        addr = ipaddress.IPv4Address(ip)
        return any(addr in network for network in LOCAL)
    except ValueError:
        return False


def check_host(name: str) -> None:
    if (
        len(name) > 253
        or not all(DNS.fullmatch(label) for label in name.split("."))
        or (re.fullmatch(r"[.0-9]+", name) and not private(name))
    ):
        raise Failure("host")


def resolve(name: str, port: int) -> str:
    check_host(name)
    if not 1 <= port <= 65535:
        raise Failure("host")
    try:
        for record in socket.getaddrinfo(name, port, socket.AF_INET, socket.SOCK_STREAM):
            ip = str(record[4][0])
            if private(ip):
                return ip
    except OSError:
        pass
    raise Failure("resolve")


@dataclass(frozen=True)
class Found:
    host: str
    ip: str
    port: int


class Listener(ServiceListener):
    def __init__(self):
        self.items: dict[str, Found] = {}
        self.lock = threading.Lock()

    def add_service(self, zc: Zeroconf, type_: str, name: str):
        with self.lock:
            if len(self.items) >= 40:
                return
        data = zc.get_service_info(type_, name, timeout=600)
        if not data or not data.port or not data.server:
            return
        label = data.server.rstrip(".")
        try:
            check_host(label)
        except Failure:
            return
        for ip in data.parsed_addresses(IPVersion.V4Only):
            if private(ip):
                with self.lock:
                    self.items[name] = Found(label, ip, data.port)
                break

    def update_service(self, zc: Zeroconf, type_: str, name: str):
        self.add_service(zc, type_, name)

    def remove_service(self, zc: Zeroconf, type_: str, name: str):
        with self.lock:
            self.items.pop(name, None)


def discover(seconds: float = 3.0) -> list[Found]:
    listener = Listener()
    try:
        with Zeroconf(ip_version=IPVersion.V4Only) as zc:
            browser = ServiceBrowser(zc, "_ssh._tcp.local.", listener)
            time.sleep(seconds)
            browser.cancel()
        with listener.lock:
            return sorted(listener.items.values(), key=lambda x: x.host)
    except OSError as exc:
        raise Failure("mdns") from exc


@dataclass(frozen=True)
class Identity:
    host: str
    ip: str
    port: int
    kind: str
    fingerprint: str
    known: bool

    @property
    def instruction(self) -> str:
        return "ssh-keygen -lf /etc/ssh/ssh_host_" + HOST_KEY_FILES[self.kind] + "_key.pub"


@dataclass(frozen=True)
class Login:
    username: str
    secret: str = field(repr=False)
    key: Path | None = field(default=None, repr=False)


def connect(ip: str, port: int) -> paramiko.Transport:
    if not private(ip):
        raise Failure("host")
    channel = None
    sock = None
    try:
        sock = socket.create_connection((ip, port), timeout=10)
        channel = paramiko.Transport(sock)
        channel.banner_timeout = 10
        channel.auth_timeout = 12
        channel.channel_timeout = 15
        channel.start_client(timeout=15)
        if channel.get_remote_server_key().get_name() not in HOST_KEY_FILES:
            raise Failure("hostType")
        return channel
    except Exception as exc:
        if channel:
            channel.close()
        if sock:
            sock.close()
        if isinstance(exc, Failure):
            raise
        raise Failure("connection") from exc


def known(host: str, ip: str, port: int, key: paramiko.PKey, file: Path) -> bool:
    if not file.exists():
        return False
    try:
        saved = paramiko.HostKeys(str(file))
        matched = False
        for addr in {host, ip}:
            names = saved.lookup(addr if port == 22 else f"[{addr}]:{port}")
            if names:
                if key.get_name() not in names or names[key.get_name()] != key:
                    raise Failure("changed")
                matched = True
        return matched
    except (OSError, ValueError, paramiko.SSHException) as exc:
        raise Failure("knownHosts") from exc


def identify(host: str, port: int, known_hosts: Path | None = None) -> Identity:
    ip = resolve(host, port)
    with contextlib.closing(connect(ip, port)) as channel:
        key = channel.get_remote_server_key()
        saved = known(host, ip, port, key, known_hosts or Path.home() / ".ssh" / "known_hosts")
        return Identity(host, ip, port, key.get_name(), key.fingerprint, saved)


def authenticate(identity: Identity, login: Login, compared: bool) -> paramiko.Transport:
    if not compared:
        raise Failure("confirmKey")
    if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_.-]{0,63}", login.username) or (
        not login.key and not login.secret
    ):
        raise Failure("credentials")
    link = connect(identity.ip, identity.port)
    try:
        key = link.get_remote_server_key()
        if key.get_name() != identity.kind or not hmac.compare_digest(
            key.fingerprint, identity.fingerprint
        ):
            raise Failure("changed")
        if login.key:
            try:
                # Paramiko 5.1 passes this through to cryptography, which requires bytes.
                passphrase: Any = login.secret.encode("utf-8") or None
                local = paramiko.PKey.from_path(login.key, passphrase)
            except Exception as exc:
                raise Failure("privateKey") from exc
            link.auth_publickey(login.username, local)
        else:
            link.auth_password(login.username, login.secret, fallback=False)
        if not link.is_authenticated():
            raise Failure("auth")
        link.set_keepalive(20)
        return link
    except Exception as exc:
        link.close()
        if isinstance(exc, Failure):
            raise
        if isinstance(exc, paramiko.AuthenticationException):
            raise Failure("auth") from exc
        raise Failure("connection") from exc


def safe_error(exc: Exception) -> str:
    if isinstance(exc, Failure):
        return exc.code
    return "internal"


def session_data(channel: Any, timeout: float = 20):
    """Yield short stdout lines, discard stderr, bound total data and duration."""
    limit = 128 * 1024
    buffer = b""
    deadline = time.monotonic() + timeout
    while True:
        if time.monotonic() > deadline:
            raise Failure("timeout")
        if channel.recv_ready():
            record = channel.recv(16384)
            limit -= len(record)
            buffer += record
            if len(buffer) > 32768 or limit < 0:
                raise Failure("protocol")
            while b"\n" in buffer:
                line, buffer = buffer.split(b"\n", 1)
                yield line.decode("utf8", "replace")
        elif channel.recv_stderr_ready():
            limit -= len(channel.recv_stderr(16384))
            if limit < 0:
                raise Failure("protocol")
        elif channel.exit_status_ready():
            if buffer:
                yield buffer.decode("utf8", "replace")
            return
        else:
            time.sleep(0.025)
