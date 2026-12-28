"""Network-isolated, ephemeral HTTPS, WSS and authenticated MQTT interoperability test."""

import http.client
import json
import os
import secrets
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
import time
from contextlib import ExitStack
from pathlib import Path

import paho.mqtt.client as mqtt
from websockets.exceptions import InvalidStatus
from websockets.sync.client import connect

HOST = "openlaserpi.local:8443"
ORIGIN = "https://" + HOST
IP = "127.0.0.1"
ROOT = Path(__file__).resolve().parents[1]


def configure(temp: Path, password: str):
    cert = temp / "fullchain.pem"
    key = temp / "privkey.pem"
    subprocess.run(
        [
            "openssl",
            "req",
            "-x509",
            "-nodes",
            "-newkey",
            "rsa:2048",
            "-days",
            "1",
            "-subj",
            "/CN=openlaserpi.local",
            "-addext",
            "subjectAltName=DNS:openlaserpi.local,IP:127.0.0.1",
            "-keyout",
            str(key),
            "-out",
            str(cert),
        ],
        stderr=subprocess.DEVNULL,
        check=True,
    )
    site = (ROOT / "deployment/nginx/openlaserpi.conf").read_text()
    site = site.replace("/etc/openlaserpi/tls/", str(temp) + "/")
    server = """pid nginx.pid;
error_log stderr warn;
events { worker_connections 128; }
http {
    access_log off;
    client_body_temp_path body;
    proxy_temp_path proxy;
    fastcgi_temp_path fastcgi;
    uwsgi_temp_path uwsgi;
    scgi_temp_path scgi;
"""
    (temp / "nginx.conf").write_text(server + site + "}\n")
    passwords = temp / "passwords"
    passwords.write_text(f"publish:{password}\nobserve:{password}\n")
    passwords.chmod(0o600)
    subprocess.run(["mosquitto_passwd", "-U", str(passwords)], check=True)
    (temp / "acl").write_text("""user publish
topic write homeassistant/device/+/config
topic write openlaserpi/#
user observe
topic read #
""")
    (temp / "broker.conf").write_text(f"""listener 18883 {IP}
allow_anonymous false
certfile {cert}
keyfile {key}
password_file {passwords}
acl_file {temp / "acl"}
persistence false
log_type error
""")
    return cert


def launch(stack, folder, command, port, **settings):
    proc = subprocess.Popen(command, cwd=folder, env={**os.environ, **settings})

    def stop():
        if proc.poll() is None:
            proc.terminate()
            proc.wait(timeout=15)

    stack.callback(stop)
    for _ in range(120):
        if proc.poll() is not None:
            raise RuntimeError(f"{command[0]} stopped")
        try:
            with socket.create_connection((IP, port), timeout=0.5):
                return proc
        except ConnectionRefusedError:
            time.sleep(0.15)
    raise RuntimeError(f"{command[0]} unavailable")


class Proxy:
    def __init__(self, certificate):
        self.ctx = ssl.create_default_context(cafile=str(certificate))
        self.cookie = ""

    def request(self, route, method="GET", data=None, expected=200, origin=ORIGIN):
        con = http.client.HTTPSConnection(IP, 8443, context=self.ctx, timeout=10)
        try:
            headers = {
                "Host": HOST,
                "Origin": origin,
                "Cookie": self.cookie,
                "X-OpenLaserPi": "1",
                "Content-Type": "application/json",
            }
            con.request(
                method, route, body=json.dumps(data) if data is not None else None, headers=headers
            )
            response = con.getresponse()
            raw = response.read()
            assert response.status == expected, (route, response.status)
            assert "max-age=" in response.headers["Strict-Transport-Security"]
            policy = response.headers["Content-Security-Policy"]
            if route == "/pdf-frame.html":
                assert "sandbox allow-scripts" in policy and "connect-src 'none'" in policy
                assert len(response.headers.get_all("Content-Security-Policy")) == 1
            if token := response.headers.get("Set-Cookie"):
                assert all(x in token.lower() for x in ("secure", "httponly", "samesite=strict"))
                self.cookie = token.split(";")[0]
            if route.startswith("/api/"):
                assert response.headers["Cache-Control"] == "no-store"
                return json.loads(raw)
            return raw
        finally:
            con.close()

    def events(self, origin=ORIGIN):
        sock = socket.create_connection((IP, 8443), timeout=10)
        return connect(
            "wss://" + HOST + "/api/events",
            sock=sock,
            ssl=self.ctx,
            origin=origin,
            additional_headers={"Cookie": self.cookie},
            proxy=None,
        )


class Subscriber:
    def __init__(self, stack, ctx, password):
        self.received = []
        self.ready = threading.Event()
        peer = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
        peer.username_pw_set("observe", password)
        peer.tls_set_context(ctx)
        peer.on_message = lambda _peer, _user, msg: self.received.append(msg)
        peer.on_subscribe = lambda *_args: self.ready.set()
        peer.connect(IP, 18883)
        peer.loop_start()
        stack.callback(peer.loop_stop)
        stack.callback(peer.disconnect)
        peer.subscribe("#", qos=1)
        if not self.ready.wait(6):
            raise TimeoutError("No MQTT subscription")

    def wait(self, topic, payload=None):
        for _ in range(150):
            for msg in self.received.copy():
                if msg.topic == topic and (payload is None or payload == msg.payload):
                    return msg
            time.sleep(0.1)
        raise TimeoutError("No expected MQTT message on " + topic)


def main():
    if os.getuid() == 0 or Path.cwd() != Path("/src") or os.getenv("HOME") != "/work":
        raise SystemExit("Use the disposable workshop test container")
    os.umask(0o077)
    with tempfile.TemporaryDirectory() as work, ExitStack() as stack:
        folder = Path(work)
        password = secrets.token_urlsafe(24)
        cert = configure(folder, password)
        launch(stack, folder, ["/usr/sbin/mosquitto", "-c", "broker.conf"], 18883)
        server = launch(
            stack,
            folder,
            [sys.executable, "-m", "openlaserpi.main"],
            8787,
            OLP_HOST=IP,
            OLP_SECURE="1",
            OLP_ORIGIN=ORIGIN,
            OLP_DATA=str(folder / "data"),
            SSL_CERT_FILE=str(cert),
        )
        launch(
            stack,
            folder,
            [
                "/usr/sbin/nginx",
                "-p",
                work + "/",
                "-c",
                "nginx.conf",
                "-g",
                "daemon off;",
                "-e",
                "stderr",
            ],
            8443,
        )
        proxy = Proxy(cert)
        assert b"OpenLaserPi" in proxy.request("/")
        proxy.request("/pdf-frame.html")
        assert proxy.request("/api/setup")["codeRequired"] is True
        proxy.request("/api/status", expected=401)
        proxy.request("/api/setup", origin="https://invalid.example", expected=403)
        proof = {
            "name": "Test",
            "password": secrets.token_urlsafe(24),
            "profile": "simulator",
            "language": "de",
            "mode": "simulation",
            "safety": True,
        }
        proxy.request("/api/setup", "POST", proof, expected=403)
        pairing = folder / "data/private/setup-code"
        assert (
            proxy.request("/api/setup", "POST", {**proof, "code": pairing.read_text()})["role"]
            == "admin"
        )
        assert not pairing.exists()
        with proxy.events() as events:
            assert json.loads(events.recv(timeout=4))["machine"]["simulation"] is True
        try:
            with proxy.events("https://invalid.example"):
                raise AssertionError("Wrong websocket origin admitted")
        except InvalidStatus as err:
            assert err.response.status_code == 403
        print("TLS proxy verified: pairing, origin, secure cookie, sandbox and WSS.", flush=True)
        client = Subscriber(stack, ssl.create_default_context(cafile=str(cert)), password)
        route = "/api/integrations/mqtt"
        config = {
            "enabled": True,
            "tls": True,
            "host": IP,
            "port": 18883,
            "username": "publish",
            "period": 1,
        }
        details = proxy.request(route, "PUT", {"config": config, "password": password})
        assert password not in json.dumps(details)
        device = details["id"]
        base = "openlaserpi/" + device
        discovery = "homeassistant/device/" + device + "/config"
        report = json.loads(client.wait(discovery).payload)
        assert len(report["components"]) >= 10 and "command_topic" not in json.dumps(report)
        client.wait(base + "/availability", b"online")
        update = client.wait(base + "/state")
        assert not update.retain and json.loads(update.payload)["simulation"] is True
        assert proxy.request(route)["connected"]
        late = Subscriber(stack, ssl.create_default_context(cafile=str(cert)), password)
        assert late.wait(discovery).retain
        assert late.wait(base + "/availability", b"online").retain
        assert not late.wait(base + "/state").retain
        server.kill()
        server.wait(timeout=5)
        client.wait(base + "/availability", b"offline")
        print(
            "Mosquitto TLS verified: ACL, discovery, retained availability, live state and last will."
        )


if __name__ == "__main__":
    main()
