"""Bounded command protocol for the official native installer and release checks."""

import contextlib
import json
import re
import shlex
import sys
import tempfile
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import paramiko
from openlaserpi import VERSION
from openlaserpi.system import releases

from .network import Failure, Identity, Login, authenticate, session_data
from .packs import Pack, Platform

Progress = Callable[[str, int], None]
STAGES = {
    "verifyRemote": 45,
    "packages": 50,
    "runtime": 65,
    "maintenance": 82,
    "service": 88,
    "checkHealth": 95,
}
ERRORS = {
    "platform",
    "usbRelease",
    "usbAcl",
    "packPlatform",
    "prerequisites",
    "sudo",
    "storage",
    "unmanaged",
    "health",
    "transfer",
    "checksum",
    "archive",
    "installation",
    "busy",
    "protocol",
    "target",
}
TARGET = Path(__file__).with_name("target.py")


def ignore(stage: str, percent: int) -> None:
    pass


@dataclass(frozen=True)
class Host:
    os: str
    release: str
    arch: str
    python: str
    sudo: bool
    free: int
    installed: str
    managed: bool
    codename: str
    runtime: bool
    acl: bool

    def platform(self) -> Platform:
        if not self.runtime:
            raise Failure("prerequisites")
        major, minor = self.python.split(".")[:2]
        return Platform(self.codename, self.arch, f"cp{major}{minor}")

    @classmethod
    def read(cls, record: dict[str, Any]) -> "Host":
        try:
            host = cls(**record)
            if (
                not re.fullmatch(r"[a-z0-9._-]{1,48}", host.os)
                or not re.fullmatch(r"[\w.-]{0,40}", host.release, re.ASCII)
                or not re.fullmatch(r"\d+\.\d+\.\d+", host.python)
                or not re.fullmatch(r"[a-z0-9._-]{0,40}", host.codename)
                or type(host.runtime) is not bool
                or type(host.acl) is not bool
                or type(host.free) is not int
                or type(host.sudo) is not bool
                or type(host.managed) is not bool
                or type(host.installed) is not str
                or (host.installed and not host.managed)
            ):
                raise Failure("protocol")
            if host.installed:
                releases.version_key(host.installed)
            if host.arch not in ("arm64", "amd64", "armhf"):
                raise Failure("architecture")
            if not (3, 11) <= tuple(map(int, host.python.split(".")[:2])) <= (3, 14):
                raise Failure("python")
            if host.free < 512 * 1024**2:
                raise Failure("storage")
            if host.arch == "armhf":
                host.platform()
            return host
        except (TypeError, AttributeError, ValueError, releases.InvalidRelease) as exc:
            raise Failure("protocol") from exc


@dataclass(frozen=True)
class Installed:
    version: str
    lan: bool
    port: int
    usb: bool = False

    @classmethod
    def read(cls, record: dict[str, Any], version: str, *, usb: bool = False) -> "Installed":
        port = record.get("port")
        if (
            record.get("ok") is not True
            or record.get("version") != version
            or type(port) is not int
            or not 1 <= port <= 65535
            or type(record.get("lan")) is not bool
            or type(record.get("usb")) is not bool
            or (usb and not record["usb"])
        ):
            raise Failure("health")
        return cls(version, record["lan"], port, record["usb"])


@dataclass(frozen=True)
class Package:
    release: releases.Release
    file: Path | None = None

    def usb_issue(self, host: Host, offline: bool) -> str | None:
        if releases.version_key(self.release.version) < releases.version_key("0.1.0-alpha.2"):
            return "usbRelease"
        if offline and not host.acl:
            return "usbAcl"
        return None

    @classmethod
    def local(cls, file: Path, sha: str) -> "Package":
        match = re.fullmatch(r"openlaserpi-([0-9a-z.-]+)-server\.tar\.gz", file.name)
        if not match:
            raise Failure("archive")
        try:
            entry = releases.Release(match[1], sha.strip().lower(), file.stat().st_size)
            releases.validate_archive(file, entry)
        except (releases.InvalidRelease, OSError) as exc:
            raise Failure("checksum") from exc
        return cls(entry, file)

    @classmethod
    def bundled(cls) -> "Package":
        path = Path(__file__).parent / "bundle" / f"openlaserpi-{VERSION}-server.tar.gz"
        try:
            if not getattr(sys, "frozen", False) and not path.exists():
                path = Path(__file__).resolve().parents[2] / "artifacts" / path.name
            sha = path.with_suffix(".gz.sha256").read_text().split()[0]
        except (OSError, IndexError) as exc:
            raise Failure("bundle") from exc
        return cls.local(path, sha)

    def verify(self, folder: Path) -> Path:
        try:
            if self.file is not None:
                releases.validate_archive(self.file, self.release)
                return self.file
            entry = releases.official(self.release.version, self.release.sha256)
            return releases.download(entry, folder)
        except releases.Unavailable as exc:
            raise Failure("github") from exc
        except (OSError, releases.InvalidRelease) as exc:
            raise Failure("checksum") from exc


def choices(preview: bool) -> list[Package]:
    try:
        return [Package(r) for r in releases.discover(preview)]
    except (releases.Unavailable, releases.InvalidRelease) as exc:
        raise Failure("github") from exc


class Session:
    def __init__(self, identity: Identity, link: paramiko.Transport):
        self.identity = identity
        self.link = link
        self.host: Host | None = None

    @classmethod
    def sign_in(cls, identity: Identity, login: Login, compared: bool) -> "Session":
        session = cls(identity, authenticate(identity, login, compared))
        try:
            session.refresh_host()
        except BaseException:
            session.close()
            raise
        return session

    def refresh_host(self) -> Host:
        self.host = Host.read(self.request(["probe"]))
        return self.host

    def close(self):
        self.link.close()

    def request(
        self, args: list[str], progress: Progress = ignore, admin: bool = False, password: str = ""
    ) -> dict[str, Any]:
        if not self.link.is_authenticated() or not self.link.is_active():
            raise Failure("connection")
        if "\n" in password or "\r" in password or "\x00" in password:
            raise Failure("sudo")
        command = ["/usr/bin/python3", "-I", "-c", TARGET.read_text(encoding="utf-8"), *args]
        if admin:
            sudo = ["/usr/bin/sudo", "-S", "-p", "", "-k"] if password else ["/usr/bin/sudo", "-n"]
            command = [*sudo, "--", *command]
        try:
            with contextlib.closing(self.link.open_session(timeout=12)) as channel:
                channel.settimeout(20)
                channel.exec_command(shlex.join(command))
                if admin and password:
                    channel.sendall((password + "\n").encode())
                channel.shutdown_write()
                result = None
                for line in session_data(channel, 1800 if admin else 40):
                    try:
                        data = json.loads(line)
                    except (ValueError, RecursionError) as exc:
                        raise Failure("protocol") from exc
                    if not isinstance(data, dict):
                        raise Failure("protocol")
                    if "stage" in data:
                        stage = data["stage"]
                        if not isinstance(stage, str) or stage not in STAGES:
                            raise Failure("protocol")
                        progress(stage, STAGES[stage])
                    elif "error" in data:
                        error = data["error"]
                        raise Failure(
                            error if isinstance(error, str) and error in ERRORS else "target"
                        )
                    elif result is not None:
                        raise Failure("protocol")
                    else:
                        result = data
                code = channel.recv_exit_status()
                if code == 127:
                    raise Failure("python")
                if code != 0 or result is None:
                    raise Failure("sudo" if admin and code == 1 else "target")
                return result
        except (OSError, EOFError, paramiko.SSHException) as exc:
            raise Failure("connection") from exc

    def install(
        self,
        package: Package,
        password: str,
        lan: bool,
        approved: bool,
        progress: Progress = ignore,
        *,
        pack: Pack | None = None,
        usb: bool = False,
    ) -> Installed:
        host = self.host
        if approved is not True or host is None or type(usb) is not bool or type(lan) is not bool:
            raise Failure("consent")
        if usb and (issue := package.usb_issue(host, pack is not None)):
            raise Failure(issue)
        mode = "lan" if lan and not host.managed else "local"
        if usb:
            mode += "-usb"
        if not host.sudo and not password:
            raise Failure("sudo")
        release = package.release
        if host.installed and releases.version_key(release.version) < releases.version_key(
            host.installed
        ):
            raise Failure("downgrade")
        if host.arch == "armhf" and pack is None:
            raise Failure("packRequired")
        if pack and (pack.server != release or host.platform() != pack.target):
            raise Failure("packPlatform")
        progress("verifyLocal", 8)
        with tempfile.TemporaryDirectory() as temp:
            path = package.verify(Path(temp))
            items = [(path, "server.tar.gz", release.size)]
            if pack:
                progress("verifyPack", 12)
                items.append((pack.verify(Path(temp), path), "wheels.zip", pack.size))
            try:
                sftp = paramiko.SFTPClient.from_transport(self.link)
                if sftp is None:
                    raise Failure("transfer")
                with contextlib.closing(sftp):
                    channel = sftp.get_channel()
                    if channel is None:
                        raise Failure("transfer")
                    channel.settimeout(30)
                    folder = self.request(["stage"]).get("folder")
                    if not isinstance(folder, str) or not re.fullmatch(
                        r"/tmp/openlaserpi-setup-[a-zA-Z0-9_-]{8}", folder
                    ):
                        raise Failure("protocol")
                    try:
                        last = 0
                        offset = 0
                        size = sum(item[2] for item in items)

                        def sent(n: int, total: int):
                            nonlocal last
                            value = 15 + int(min(offset + n, size) * 25 / size)
                            if value > last:
                                progress("transfer", value)
                                last = value

                        progress("transfer", 15)
                        for item, name, length in items:
                            with item.open("rb") as file:
                                result = sftp.putfo(
                                    file, folder + "/" + name, length, callback=sent, confirm=True
                                )
                            if result.st_size != length:
                                raise Failure("transfer")
                            offset += length
                        response = self.request(
                            [
                                "install",
                                folder,
                                release.sha256,
                                release.version,
                                mode,
                                *([pack.digest] if pack else []),
                            ],
                            progress,
                            True,
                            "" if host.sudo else password,
                        )
                        installed = Installed.read(response, release.version, usb=usb)
                        progress("done", 100)
                        return installed
                    finally:
                        for _, name, _ in items:
                            with contextlib.suppress(OSError, EOFError, paramiko.SSHException):
                                sftp.remove(folder + "/" + name)
                        with contextlib.suppress(OSError, EOFError, paramiko.SSHException):
                            sftp.rmdir(folder)
            except (OSError, EOFError, paramiko.SSHException) as exc:
                raise Failure("transfer") from exc
