"""Use a real HTTP(S) peer on loopback. No camera device or LAN is contacted."""

import io
import socket
import ssl
import threading
import time
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from ipaddress import ip_address

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from openlaserpi.cameras import imaging, network
from openlaserpi.core import Problem
from PIL import Image

HOST = "192.168.120.16"
MISMATCH = "192.168.120.17"


def picture(progressive):
    """Include a second JPEG as an application segment before the main scan."""
    thumbnail = imaging.encode(Image.new("RGB", (4, 4), "red"))
    out = io.BytesIO()
    imaging.chart((320, 240)).save(out, format="JPEG", progressive=progressive)
    main = out.getvalue()
    app = b"\xff\xe2" + (len(thumbnail) + 2).to_bytes(2, "big") + thumbnail
    return main[:2] + app + main[2:]


@pytest.mark.parametrize("progressive", [True, False])
@pytest.mark.parametrize("split", [1, 7, 100, 4096])
def test_embedded_thumbnail_and_split_markers(progressive, split):
    full = picture(progressive)
    stream = b"--frame\r\n\r\n" + full + b"\r\n--frame\r\n\r\n" + full
    buffer = bytearray()
    scanner = network.JpegBoundary()
    for pos in range(0, len(stream), split):
        buffer.extend(stream[pos : pos + split])
        result = scanner.complete(buffer)
        if result is not None:
            break
    assert result == full
    assert imaging.image(result).size == (320, 240)


@pytest.mark.parametrize(
    "data",
    [
        b"X" * (network.PREAMBLE_LIMIT + 2),
        b"\xff\xd8\xff\xd9",
        b"\xff\xd8\xff\xe2\x00\x01",
        b"\xff\xd8\xff\xd8",
        b"\xff\xd8\xff\x00",
        b"\xff\xd8" + b"\xff" * 4100,
        b"\xff\xd8" + b"\xff\xe0\x00\x02" * 4097,
    ],
)
def test_invalid_or_unbounded_markers_rejected(data):
    with pytest.raises(Problem, match="cameraFailed"):
        network.JpegBoundary().complete(bytearray(data))


def tls(tmp_path):
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "Camera test")])
    now = datetime.now(UTC)
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(minutes=2))
        .not_valid_after(now + timedelta(minutes=10))
        .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
        .add_extension(
            x509.SubjectAlternativeName([x509.IPAddress(ip_address(HOST))]), critical=False
        )
        .sign(key, hashes.SHA256())
    )
    private = tmp_path / "peer.key"
    private.touch(mode=0o600)
    private.write_bytes(
        key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
    )
    known = tmp_path / "peer.pem"
    known.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(known, private)
    return context, known


@pytest.fixture
def peer(tmp_path, monkeypatch, request):
    https = getattr(request, "param", False)
    first, second = picture(True), picture(False)
    calls = []

    class CameraPeer(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, fmt, *args):
            pass

        def do_GET(self):
            calls.append((self.path, self.headers))
            try:
                if self.path in {"/slow", "/slow-body"}:
                    if self.path == "/slow":
                        self.wfile.write(b"HTTP/1.1 200 OK\r\nX-Partial: ")
                    else:
                        self.wfile.write(b"HTTP/1.1 200 OK\r\nContent-Type: image/jpeg\r\n\r\n")
                    for _ in range(80):
                        self.wfile.write(b"a")
                        time.sleep(0.035)
                    self.wfile.write(b"\r\n\r\n")
                    return
                if self.path == "/redirect":
                    self.send_response(302)
                    self.send_header("Location", "/snap")
                    self.end_headers()
                    return
                self.send_response(200)
                if self.path == "/stream":
                    self.send_header("Content-Type", "multipart/x-mixed-replace; boundary=frame")
                    self.send_header("Transfer-Encoding", "chunked")
                    self.end_headers()
                    header = b"--frame\r\nContent-Type: image/jpeg\r\n\r\n"
                    for part in (
                        header,
                        first[:1],
                        first[1:12],
                        first[12:-1],
                        first[-1:] + b"\r\n" + header + second,
                    ):
                        self.wfile.write(b"%x\r\n" % len(part) + part + b"\r\n")
                    self.wfile.write(b"0\r\n\r\n")
                    return
                self.send_header(
                    "Content-Type", "text/html" if self.path == "/text" else "image/jpeg"
                )
                data = first[:-2] if self.path == "/truncated" else first
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            except OSError:
                # The consumer closes after the first image or timeout.
                pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), CameraPeer)
    if https:
        ctx, ca = tls(tmp_path)
        server.socket = ctx.wrap_socket(server.socket, server_side=True)
        monkeypatch.setenv("SSL_CERT_FILE", str(ca))
    original = socket.create_connection

    def connect(address, *args, **kwargs):
        # Only the destination is substituted. Preserve certificate and header checks.
        assert address[0] in (HOST, MISMATCH)
        assert address[1] == server.server_port
        return original(server.server_address, *args, **kwargs)

    monkeypatch.setattr(socket, "create_connection", connect)
    task = threading.Thread(target=server.serve_forever, args=(0.03,), daemon=True)
    task.start()
    try:
        yield ("https" if https else "http") + f"://{HOST}:{server.server_port}", first, calls
    finally:
        server.shutdown()
        server.server_close()
        task.join(2)
        assert not task.is_alive()


@pytest.mark.parametrize("peer", [True, False], indirect=True)
def test_http_capture_rotation_and_snapshot(client, peer):
    address, first, calls = peer
    assert network.network_frame(address + "/stream") == first
    config = dict(
        provider="network",
        source=address + "/snap",
        enabled=True,
        name="Bench",
        width=320,
        height=240,
        rotation=90,
        fps=4,
    )
    row = client.post("/api/cameras", json=config)
    assert row.is_success, row.text
    url = "/api/cameras/" + row.json()["id"]
    response = client.get(url + "/frame")
    assert response.status_code == 200 and response.headers["x-openlaserpi-provider"] == "network"
    assert imaging.image(response.content).size == (240, 320)
    assert response.content != first
    assert client.get("/api/status").json()["camera"] is True
    shot = client.post(url + "/snapshot").json()
    assert client.get("/api/captures/" + shot["id"]).content == response.content
    assert calls[0][0] == "/stream" and calls[1][0] == "/snap"
    for _, headers in calls:
        assert not headers.get("Authorization") and not headers.get("Cookie")
        assert headers["Host"].startswith(HOST + ":")


@pytest.mark.parametrize("path", ["/redirect", "/text", "/truncated"])
def test_camera_fails_closed_without_a_retry(peer, path):
    address, _, calls = peer
    with pytest.raises(Problem, match="cameraFailed"):
        network.network_frame(address + path)
    assert [item[0] for item in calls] == [path]


@pytest.mark.parametrize("peer", [True], indirect=True)
def test_tls_certificate_is_checked(peer):
    address, _, calls = peer
    with pytest.raises(ssl.SSLCertVerificationError):
        network.network_frame(address.replace(HOST, MISMATCH) + "/snap")
    assert not calls


@pytest.mark.parametrize("peer", [True, False], indirect=True)
@pytest.mark.parametrize("path", ["/slow", "/slow-body"])
def test_slow_camera_releases_the_capture_worker(client, peer, monkeypatch, path):
    address, _, calls = peer
    monkeypatch.setattr(network, "DEADLINE", 0.3)

    def create(path):
        c = dict(provider="network", source=address + path, enabled=True, name=path[1:])
        res = client.post("/api/cameras", json=c)
        assert res.is_success
        return "/api/cameras/" + res.json()["id"] + "/frame"

    blocked = create(path)
    available = create("/snap")
    start = time.monotonic()
    assert client.get(blocked).status_code == 503
    assert client.get(available).status_code == 200
    assert time.monotonic() - start < 1.6
    assert [item[0] for item in calls] == [path, "/snap"]
