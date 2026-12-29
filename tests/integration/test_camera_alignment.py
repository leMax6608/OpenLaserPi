"""Camera calibration uses private, scoped stills, independent of work zero."""

import io
import math
import time
from dataclasses import replace
from threading import Event, Thread

import pytest
from openlaserpi.cameras import imaging
from openlaserpi.cameras.alignment import MAX_OBSERVATIONS
from openlaserpi.cameras.schema import Camera
from PIL import Image

CHART = {
    "name": "Fixture",
    "provider": "chart",
    "enabled": True,
    "fps": 4,
    "width": 320,
    "height": 240,
}
CORNERS = [[1 / 11, 1 / 11], [10 / 11, 1 / 11], [10 / 11, 10 / 11], [1 / 11, 10 / 11]]
MARKS = [
    {"x": 100, "y": 300, "u": 0.25, "v": 0.25},
    {"x": 300, "y": 300, "u": 0.75, "v": 0.25},
    {"x": 100, "y": 100, "u": 0.25, "v": 0.75},
    {"x": 300, "y": 100, "u": 0.75, "v": 0.75},
]
BASE = "/api/cameras"


def create(client, cfg=None):
    row = client.post(BASE, json=cfg or CHART)
    assert row.status_code == 200, row.text
    return BASE + "/" + row.json()["id"]


def review(client, rev=1, purpose="corners"):
    status = client.get("/api/status").json()
    return dict(
        instance=status["instance"],
        revision=rev,
        profile=status["machine"]["profileId"],
        profileRevision=status["machine"]["revision"],
        purpose=purpose,
    )


def freeze(client, url, revision=1, purpose="corners"):
    reply = client.post(url + "/freeze", json=review(client, revision, purpose))
    assert reply.status_code == 200
    assert reply.headers["content-type"] == "image/jpeg"
    assert reply.headers["cache-control"] == "no-store"
    assert reply.headers["x-openlaserpi-revision"] == str(revision)
    assert imaging.image(reply.content).size == (320, 240)
    return reply.headers["x-openlaserpi-review"]


def calibrate(client, url):
    ticket = freeze(client, url)
    reply = client.post(url + "/calibrate", json={"ticket": ticket, "corners": CORNERS})
    assert reply.status_code == 200, reply.text
    assert reply.json()["calibrated"] and reply.json()["revision"] == 2
    return ticket


def test_independent_mark_residuals_and_privacy(client, observed):
    url = create(client)
    ticket = calibrate(client, url)
    assert (
        client.post(url + "/calibrate", json={"ticket": ticket, "corners": CORNERS}).status_code
        == 409
    )
    ticket = freeze(client, url, 2, "alignment")
    assert (
        client.post(url + "/calibrate", json={"ticket": ticket, "corners": CORNERS}).status_code
        == 409
    )
    body = {"ticket": ticket, "marks": MARKS}
    data = client.post(url + "/alignment", json=body).json()
    assert (
        data["chart"]
        and data["maximum"] == data["rms"] == 0
        and data["referenceOrigin"] == "bottom-left"
    )
    assert data["bed"] == [400, 400] and data["mmPerPixel"] == pytest.approx([1.25, 5 / 3])
    assert data["pixels"] == data["sourcePixels"] == [320, 240] and data["cameraRevision"] == 2
    assert ticket not in str(data) and CHART["name"] not in str(data)
    assert 0 < time.time() - data["frameTime"] < 8
    # The independent optical plane is fixed to the bed after a work-zero change.
    cmd = observed(client, "jog", axis="X", delta=6, speed=200)
    assert client.post("/api/machine/control", json=cmd).status_code == 200
    deadline = time.monotonic() + 3
    while (
        time.monotonic() < deadline
        and client.get("/api/status").json()["machine"]["state"] != "idle"
    ):
        time.sleep(0.01)
    assert client.post("/api/machine/control", json=observed(client, "origin")).status_code == 200
    assert client.get("/api/status").json()["machine"]["offset"][0] == 6
    body["marks"] = [{**MARKS[0], "u": 103 / 400, "v": 104 / 400}, *MARKS[1:]]
    result = client.post(url + "/alignment", json=body)
    assert result.status_code == 200
    assert result.json()["maximum"] == pytest.approx(5)
    assert result.json()["rms"] == pytest.approx(2.5)
    first = result.json()["marks"][0]
    assert [first["dx"], first["dy"]] == pytest.approx([3, -4])
    assert client.get("/api/captures").json() == []


@pytest.mark.parametrize(
    "marks",
    [
        MARKS[:2],
        MARKS * 4,
        [*MARKS[:2], MARKS[0]],
        [dict(m, x=200) for m in MARKS],
        [dict(m, u=0.5) for m in MARKS],
        [dict(MARKS[0], x=402), *MARKS[1:]],
        [dict(MARKS[0], x=0, y=0), *MARKS[1:]],
        [dict(MARKS[0], u=-1), *MARKS[1:]],
        [dict(MARKS[0], u=True), *MARKS[1:]],
        [dict(MARKS[0], u=0.001, v=0), *MARKS[1:]],
    ],
)
def test_bad_marks(client, marks):
    url = create(client, {**CHART, "calibration": {"corners": CORNERS}})
    ticket = freeze(client, url, 1, "alignment")
    assert client.post(url + "/alignment", json={"ticket": ticket, "marks": marks}).status_code in (
        400,
        422,
    )


@pytest.mark.parametrize(
    "changed", [{"revision": 2}, {"profile": "grbl"}, {"profileRevision": 3}, {"instance": "old"}]
)
def test_stale_review_never_opens_source(client, changed, monkeypatch):
    url = create(client)
    seen = []
    monkeypatch.setattr("openlaserpi.cameras.hub.capture", lambda *_: seen.append(True))
    assert client.post(url + "/freeze", json={**review(client), **changed}).status_code == 409
    assert not seen


@pytest.mark.usefixtures("example_profiles")
def test_revisions_and_profile_change_hide_stale_view(client):
    url = create(client)
    assert client.get("/api/status").json()["camerasRevision"] == 1
    old = freeze(client, url)
    assert client.put(url + "?revision=1", json={**CHART, "name": "A"}).status_code == 200
    assert (
        client.post(url + "/calibrate", json={"ticket": old, "corners": CORNERS}).status_code == 409
    )
    assert client.get(url + "/frame?revision=1").status_code == 409
    assert client.post(url + "/snapshot?revision=1").status_code == 409
    assert client.get("/api/captures").json() == []
    new = freeze(client, url, 2)
    assert client.post("/api/profiles/sculpfun-s30/select").status_code == 200
    assert (
        client.post(url + "/calibrate", json={"ticket": new, "corners": CORNERS}).status_code == 409
    )
    assert client.post(url + "/freeze", json=review(client, 2)).status_code == 409
    assert client.get(url + "/frame?revision=2").status_code == 200
    assert client.delete(url + "?revision=2").status_code == 200
    assert client.get("/api/status").json()["camerasRevision"] == 3


def test_observation_wrong_session_role_source_purpose_and_expiry(client, setup_data):
    url = create(client)
    second = create(client)
    ticket = freeze(client, url)
    body = {"ticket": ticket, "corners": CORNERS}
    assert client.post(second + "/calibrate", json=body).status_code == 409
    assert (
        client.post(url + "/alignment", json={"ticket": ticket, "marks": MARKS}).status_code == 409
    )
    token = client.post("/api/tokens", json={"name": "Test", "scope": "operate", "days": 1}).json()[
        "token"
    ]
    headers = {"authorization": "Bearer " + token}
    assert client.post(url + "/freeze", json=review(client), headers=headers).status_code == 403
    assert client.post(url + "/calibrate", json=body, headers=headers).status_code == 403
    assert (
        client.post(
            url + "/alignment", json={"ticket": ticket, "marks": MARKS}, headers=headers
        ).status_code
        == 403
    )
    client.cookies.clear()
    assert (
        client.post("/api/login", json={k: setup_data[k] for k in ("name", "password")}).status_code
        == 200
    )
    assert client.post(url + "/calibrate", json=body).status_code == 409
    ticket = freeze(client, url)
    store = client.app.state.service.cameras.observations
    item = store.active[ticket]
    store.active[ticket] = replace(item, expires=time.monotonic() - 1)
    assert client.post(url + "/calibrate", json={**body, "ticket": ticket}).status_code == 409
    src = client.app.state.service.cameras.get(item.context.camera)
    for _ in range(MAX_OBSERVATIONS + 2):
        store.add(item.context, item.purpose, src.frame)
    assert len(store.active) == MAX_OBSERVATIONS and ticket not in store.active


def jpeg(size):
    stream = io.BytesIO()
    Image.new("RGB", size, "#e7e7e7").save(stream, format="JPEG")
    return stream.getvalue()


def test_input_size_even_at_same_aspect_requires_new_review(client, monkeypatch):
    cfg = {**CHART, "provider": "network", "source": "http://192.168.10.2/image.jpg"}
    current = jpeg((640, 480))
    monkeypatch.setattr(imaging, "network_frame", lambda _: current)
    custom = {**cfg, "calibration": {"corners": CORNERS, "inputSize": [640, 480]}}
    assert client.post(BASE, json=custom).status_code == 409
    url = create(client, cfg)
    assert client.put(url + "?revision=1", json=custom).status_code == 409
    calibrate(client, url)
    src = client.app.state.service.cameras.get(url.split("/")[-1])
    assert src.cfg.calibration.inputSize == (640, 480)
    ticket = freeze(client, url, 2, "alignment")
    assert client.get(url + "/frame?overlay=true").status_code == 200
    current = jpeg((800, 600))
    src.next_at = 0
    assert client.get(url + "/frame?overlay=true").json()["code"] == "cameraSize"
    assert (
        client.post(url + "/alignment", json={"ticket": ticket, "marks": MARKS}).status_code == 409
    )
    assert client.get(BASE).json()[0]["sizeMismatch"]
    assert imaging.image(client.get(url + "/frame").content).size == (320, 240)
    new = freeze(client, url, 2)
    assert (
        client.post(url + "/calibrate", json={"ticket": new, "corners": CORNERS}).status_code == 200
    )
    assert client.get(url + "/frame?overlay=true").status_code == 200
    assert not client.get(BASE).json()[0]["sizeMismatch"]
    legacy = Camera.model_validate({**cfg, "calibration": {"corners": CORNERS}})
    assert imaging.capture(legacy).rectified is None


def test_registration_marks_exist_at_rectified_coordinates():
    frame = imaging.capture(Camera.model_validate({**CHART, "calibration": {"corners": CORNERS}}))
    image = imaging.image(frame.rectified)
    for m in MARKS:
        x = m["u"] * image.width
        y = m["v"] * image.height
        # The dark cross is independent of the four corner fitting points.
        found = [
            (i, j)
            for i in range(-4, 5)
            for j in range(-4, 5)
            if max(image.getpixel((int(x) + i, int(y) + j))) < 115
        ]
        assert len(found) >= 6
        assert math.dist((0, 0), tuple(sum(p) / len(p) for p in zip(*found, strict=True))) <= 2.5


@pytest.mark.parametrize("endpoint", ["frame", "freeze", "snapshot"])
def test_account_revoked_during_capture(client, endpoint, monkeypatch):
    url = create(client)
    original = imaging.capture
    started, release = Event(), Event()

    def delayed(cfg):
        started.set()
        assert release.wait(5)
        return original(cfg)

    monkeypatch.setattr("openlaserpi.cameras.hub.capture", delayed)
    args = review(client)
    output = []

    def capture():
        if endpoint == "frame":
            reply = client.get(url + "/frame")
        else:
            reply = client.post(url + "/" + endpoint, json=args if endpoint == "freeze" else None)
        output.append(reply.status_code)

    task = Thread(target=capture)
    task.start()
    try:
        assert started.wait(4)
        assert client.post("/api/logout").status_code == 200
    finally:
        release.set()
        task.join(6)
    assert output == [401]
    assert not list(client.app.state.service.cameras.root.glob("*.jpg"))
