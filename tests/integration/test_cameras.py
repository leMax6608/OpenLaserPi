"""Tests never open a physical device or a real camera address."""

import asyncio
import io
import time
from pathlib import Path

import pytest
from openlaserpi.cameras import imaging
from openlaserpi.cameras.hub import Cameras
from openlaserpi.cameras.schema import Calibration, Camera
from openlaserpi.core import Problem
from openlaserpi.database.store import Store
from PIL import Image
from pydantic import ValidationError

CHART = {
    "name": "Test",
    "provider": "chart",
    "enabled": True,
    "fps": 4,
    "width": 320,
    "height": 240,
}
CORNERS = ((0.12, 0.1), (0.85, 0.08), (0.98, 0.95), (0.03, 0.93))


@pytest.mark.parametrize(
    "source",
    [
        "http://localhost/a.jpg",
        "http://127.0.0.1/a",
        "http://10.0.0.1:0/image",
        "file:///etc/hosts",
        "http://169.254.169.254/latest",
        "http://example.org/cam",
        "http://192.168.3.8/a?k=private",
        "http://user:password@192.168.3.1/snapshot",
        "http://10.0.0.1/../file",
        "http://[::1]/snap",
        "http://172.32.0.1/camera",
        "http://[::ffff:7f00:1]/a",
    ],
)
def test_private_camera_address(source):
    with pytest.raises(ValidationError):
        Camera(name="Test", provider="network", source=source)


def test_platform_arguments_and_limits():
    usb = Camera(name="USB", provider="usb", source="/dev/video11")
    assert "/dev/video11" in imaging.command(usb)
    assert imaging.command(usb)[0] == "ffmpeg"
    pi = Camera(name="Pi", provider="pi", source="0")
    assert imaging.command(pi)[0] == "rpicam-still"
    with pytest.raises(Problem):
        imaging.capture(pi)
    with pytest.raises(ValidationError):
        Camera(name="Test", provider="usb", source="/dev/video1;foo")
    with pytest.raises(ValidationError):
        Camera.model_validate({**CHART, "interval": 1})
    with pytest.raises(ValidationError):
        Camera.model_validate({**CHART, "width": 40000})


def test_projective_math_maps_all_four_bed_corners():
    cfg = Calibration(corners=CORNERS)
    a, b, c, d, e, f, g, h = imaging.homography(cfg.corners, (640, 480), (320, 320))
    for (x, y), (u, v) in zip([(0, 0), (320, 0), (320, 320), (0, 320)], CORNERS, strict=True):
        assert (a * x + b * y + c) / (g * x + h * y + 1) == pytest.approx(u * 640)
        assert (d * x + e * y + f) / (g * x + h * y + 1) == pytest.approx(v * 480)
    for bad in [CORNERS[::-1], CORNERS[0:2] * 2, ((0, 0), (1, 1), (0, 1), (1, 0))]:
        with pytest.raises(ValidationError):
            Calibration(corners=bad)


def test_lens_and_rotation():
    cfg = Camera.model_validate(
        {**CHART, "rotation": 90, "lens": 0.12, "calibration": {"corners": CORNERS}}
    )
    frame = imaging.capture(cfg)
    assert imaging.image(frame.jpeg).size == (240, 320)
    assert frame.rectified and frame.rectified != frame.jpeg
    assert imaging.image(frame.rectified).size == (240, 320)
    assert frame.jpeg != imaging.capture(cfg.model_copy(update={"lens": 0})).jpeg


def test_camera_requires_session(api):
    for url in ("/api/cameras", "/api/captures", "/api/cameras/id/frame", "/api/captures/id"):
        assert api.get(url).status_code == 401


def test_frames_permissions_revocation_and_retention(client, tmp_path):
    base = "/api/cameras"
    row = client.post(base, json={**CHART, "calibration": {"corners": CORNERS}}).json()
    key = row["id"]
    url = f"{base}/{key}"
    first = client.get(url + "/frame")
    assert first.status_code == 200
    assert first.headers["x-openlaserpi-provider"] == "chart"
    assert first.headers["cache-control"] == "no-store"
    assert client.get(url + "/frame?overlay=true").content != first.content
    assert client.get("/api/status").json()["camera"] is None
    token = client.post(
        "/api/tokens", json={"name": "Observer", "scope": "read", "days": 1}
    ).json()["token"]
    headers = {"authorization": "Bearer " + token}
    assert "config" not in client.get(base, headers=headers).json()[0]
    assert client.post(url + "/snapshot", headers=headers).status_code == 403
    assert client.get(url + "/frame", headers=headers).status_code == 200
    assert client.post(base, json=CHART, headers=headers).status_code == 403
    shot = client.post(url + "/snapshot").json()
    saved = "/api/captures/" + shot["id"]
    assert client.get(saved).content == first.content
    assert (tmp_path / "captures" / (shot["id"] + ".jpg")).stat().st_mode & 0o077 == 0
    assert (
        client.put(url + "?revision=1", json={**row["config"], "rotation": 90}).status_code == 409
    )
    assert client.put(url + "?revision=1", json={**CHART, "enabled": False}).status_code == 200
    assert client.put(url + "?revision=1", json=CHART).status_code == 409
    assert client.get(url + "/frame").status_code == 409
    assert client.delete(url + "?revision=2").status_code == 200
    assert client.get(saved).status_code == 200
    assert client.delete(saved).status_code == 200
    assert client.get(saved).status_code == 404


def test_job_capture_is_opt_in(client):
    camera = client.post("/api/cameras", json={**CHART, "snapshots": True, "interval": 5}).json()
    content = b"G21 G90\nG0 X20 Y15\nM5\n"
    file = client.post("/api/files", files={"file": ("frame.gc", content)}).json()
    job = client.post("/api/jobs", json={"file": file["id"]}).json()
    url = "/api/jobs/" + job["id"]
    proof = client.post(url + "/preflight").json()
    assert client.get("/api/captures").json() == []
    assert (
        client.post(
            url + "/start", json={"present": True, "approval": proof["approval"]}
        ).status_code
        == 200
    )
    for _ in range(120):
        frames = client.get("/api/captures").json()
        if any(f["kind"] == "after" for f in frames):
            break
        time.sleep(0.025)
    assert {f["kind"] for f in frames} >= {"before", "after"}
    assert all(f["job"] == job["id"] for f in frames)
    assert client.get(url).json()["state"] == "completed"
    gif = client.get(f"/api/cameras/{camera['id']}/timelapse/{job['id']}")
    assert gif.status_code == 200
    assert Image.open(io.BytesIO(gif.content)).format == "GIF"


async def test_frames_are_coalesced_and_stale_fail_closed(tmp_path: Path, monkeypatch):
    db = Store(tmp_path)
    hub = Cameras(db)
    try:
        key = hub.save(Camera.model_validate(CHART), "sim", 1, "a")["id"]
        frames = await asyncio.gather(*(hub.frame(key) for _ in range(8)))
        assert len({f.timestamp for f in frames}) == 1
        assert hub.info(key)["available"]
        src = hub.get(key)
        src.frame = imaging.Frame(frames[0].jpeg, time.time() - 100, 320, 240)
        assert not hub.info(key)["available"]
        src.next_at = 0

        def fail(_):
            raise OSError("private")

        monkeypatch.setattr("openlaserpi.cameras.hub.capture", fail)
        with pytest.raises(Problem) as ex:
            await hub.frame(key)
        assert ex.value.code == "cameraFailed" and src.frame is None
    finally:
        await hub.close()
        db.close()


@pytest.mark.parametrize("mime", ["image/jpeg", "multipart/x-mixed-replace; boundary=frame"])
def test_network_mjpeg_limit_and_redirect(monkeypatch, mime):
    picture = imaging.encode(imaging.chart((320, 240)))

    class Response(io.BytesIO):
        status = 200

        def getheader(self, *args):
            return mime

    class Peer:
        def __init__(self, *args, **kwargs):
            pass

        def request(self, verb, path, headers):
            assert verb == "GET" and path == "/snap"

        def getresponse(self):
            return Response(b"--frame\r\n\r\n" + picture + b"trailing")

        def close(self):
            pass

    monkeypatch.setattr(imaging.http.client, "HTTPConnection", Peer)
    cfg = Camera(name="Workshop", provider="network", source="http://10.0.0.2/snap", enabled=True)
    assert imaging.network_frame(cfg.source) == picture
    Response.status = 302
    with pytest.raises(Problem):
        imaging.capture(cfg)
