"""Hosted Linux runners only. Deploy through a disposable, loopback-only OpenSSH fixture."""

import contextlib
import json
import os
import pwd
import socket
import subprocess
import sys
import tempfile
import threading
import urllib.request
from pathlib import Path

from package_server import ROOT, version

sys.path.insert(0, str(ROOT / "installer"))
from desktop.deploy import Pack, Package, Session  # noqa: E402
from desktop.network import Login, identify  # noqa: E402
from desktop.tunnel import Tunnel  # noqa: E402


def require(clean: bool):
    if not clean:
        raise RuntimeError("Run only on an empty, GitHub-hosted Linux test machine")


def run():
    require(
        os.getenv("GITHUB_ACTIONS") == "true" and os.getenv("RUNNER_ENVIRONMENT") == "github-hosted"
    )
    require(
        sys.platform == "linux"
        and os.getuid() != 0
        and not any(
            Path(p).exists()
            for p in (
                "/opt/openlaserpi",
                "/var/lib/openlaserpi",
                "/etc/openlaserpi",
                "/etc/systemd/system/openlaserpi.service",
            )
        )
    )
    user = pwd.getpwuid(os.getuid()).pw_name
    require(user == "runner")
    app = ROOT / "artifacts" / f"openlaserpi-{version()}-server.tar.gz"
    build = Package.local(app, app.with_suffix(".gz.sha256").read_text().split()[0])
    with (
        tempfile.TemporaryDirectory(dir=os.environ["RUNNER_TEMP"]) as folder,
        socket.socket() as listener,
    ):
        tmp = Path(folder)
        for name in ("host", "client"):
            subprocess.run(
                ["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", str(tmp / name)], check=True
            )
        expected = subprocess.check_output(
            ["ssh-keygen", "-lf", str(tmp / "host.pub")], text=True
        ).split()[1]
        config = tmp / "fixture.conf"
        config.write_text(f"""HostKey {tmp}/host
AuthorizedKeysFile {tmp}/client.pub
UsePAM yes
AuthenticationMethods publickey
PasswordAuthentication no
KbdInteractiveAuthentication no
AllowUsers {user}
PermitRootLogin no
AllowTcpForwarding local
PermitOpen 127.0.0.1:8787
AllowAgentForwarding no
X11Forwarding no
PermitTTY no
Subsystem sftp internal-sftp
""")
        subprocess.run(["sudo", "-n", "/usr/sbin/sshd", "-t", "-f", str(config)], check=True)
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
        listener.listen(2)
        listener.settimeout(30)
        peers = []

        def serve():
            # Exactly two accepted sockets. No system sshd configuration or keys change.
            for _ in range(2):
                conn, _ = listener.accept()
                with conn:
                    peers.append(
                        subprocess.Popen(
                            ["sudo", "-n", "/usr/sbin/sshd", "-i", "-e", "-f", str(config)],
                            stdin=conn,
                            stdout=conn,
                        )
                    )

        thread = threading.Thread(target=serve, daemon=True)
        thread.start()
        identity = identify("127.0.0.1", port, tmp / "known_hosts")
        require(identity.fingerprint == expected)
        with contextlib.closing(
            Session.sign_in(identity, Login(user, "", tmp / "client"), True)
        ) as session:
            thread.join(5)
            require(len(peers) == 2)
            listener.close()
            assert session.host and session.host.sudo and not session.host.managed

            def event(stage: str, progress: int):
                print(f"{progress}% {stage}", flush=True)

            platform = session.host.platform()
            file = Path(os.environ["RUNNER_TEMP"]) / platform.filename(version())
            pack = Pack.local(
                build.release,
                platform,
                file,
                file.with_suffix(".zip.sha256").read_text().split()[0],
            )
            print(f"Verify an offline install over SFTP with {pack.name}", flush=True)
            server = session.install(build, "", False, True, event, pack=pack)
            assert not server.lan and server.version == version()
            active = session.refresh_host()
            assert active.managed and active.installed == server.version
            print("Reconnected to the managed server without reinstalling", flush=True)
            with contextlib.closing(Tunnel(session.link, server.port)) as tunnel:
                opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
                with opener.open(tunnel.url + "api/health", timeout=10) as response:
                    assert json.load(response)["version"] == version()
            before = subprocess.check_output(
                ["systemctl", "show", "-p", "MainPID", "--value", "openlaserpi"]
            )
            assert session.install(build, "", False, True, event, pack=pack) == server
            print(
                "Verified offline first install and repeat. Rechecking online workflow.", flush=True
            )
            assert session.install(build, "", False, True, event) == server
            assert before == subprocess.check_output(
                ["systemctl", "show", "-p", "MainPID", "--value", "openlaserpi"]
            )
        for peer in peers:
            peer.wait(timeout=20)
        subprocess.run(
            [
                "sudo",
                "-n",
                "bash",
                "/opt/openlaserpi/current/uninstall.sh",
                "--purge",
                "--confirm-data-loss",
            ],
            check=True,
        )
        require(not Path("/var/lib/openlaserpi").exists())


if __name__ == "__main__":
    run()
