"""A planning copy cannot select, probe, edit or impersonate equipment."""

import secrets

import pytest
from openlaserpi.configuration.simulations import Frame, references
from openlaserpi.core import PROFILES

PROFILES_API = "/api/profiles"
TARGET = "sculpfun-s30"
SIM = f"{PROFILES_API}/{TARGET}/simulation"


def draft(**changes):
    return {
        "name": "Test simulation",
        "revision": 1,
        "area": "reference",
        "reference": "s30-pro-max-20",
        "width": 370,
        "height": 360,
        "maxFeed": 6000,
        "maxPower": 1000,
        "limits": "virtual",
        "air": False,
        "confirm": True,
        **changes,
    }


def material(client, profile=TARGET, **changes):
    data = {
        "version": 1,
        "name": "Holz 4 mm",
        "thickness": 4,
        "category": "Holz",
        "favorite": True,
        "settings": {"operation": "cut", "speed": 400, "power": 0, "profileId": profile},
        **changes,
    }
    saved = client.post("/api/materials", json=data)
    assert saved.status_code == 200, saved.text
    return saved.json()


def ref(item):
    return {"id": item["id"], "revision": item["revision"]}


def sign_in(client, user):
    client.cookies.clear()
    response = client.post("/api/login", json={k: user[k] for k in ("name", "password")})
    assert response.status_code == 200


def library(client):
    return client.get("/api/materials").json()


def profile(client, key):
    return next(row for row in client.get(PROFILES_API).json() if row["id"] == key)


@pytest.mark.usefixtures("example_profiles")
def test_reference_inventory_is_local_and_non_authoritative(client, monkeypatch):
    def forbidden(*args, **kwargs):
        pytest.fail("No network or serial call in offline planning")

    monkeypatch.setattr("serial.Serial.open", forbidden)
    monkeypatch.setattr("urllib.request.urlopen", forbidden)
    assert (PROFILES / "references/sculpfun-s30.json").is_file()
    assert references()
    hints = client.get("/api/machine/labels").json()
    assert {"manufacturer": "SCULPFUN", "model": "S30", "watts": 5} in hints
    assert all(set(label) == {"manufacturer", "model", "watts"} for label in hints)
    result = client.get(SIM).json()
    assert result["revision"] == 1
    assert [(f["watts"], f["width"], f["height"]) for f in result["frames"]] == [
        (5, 380, 385),
        (10, 380, 385),
        (20, 370, 360),
    ]
    assert all(f["url"].startswith("https://") for f in result["frames"])
    assert client.get(PROFILES_API + "/grbl/simulation").json()["frames"] == []
    assert client.get(PROFILES_API + "/simulator/simulation").status_code == 409
    assert client.post(PROFILES_API + "/grbl/simulation", json=draft()).status_code == 409
    assert profile(client, TARGET)["data"]["width"] is None


@pytest.mark.parametrize(
    "url",
    [
        "http://example.org",
        "https://user:pw@example.org",
        "data:text/plain,x",
        "https://example.org?x=y",
    ],
)
def test_reference_pages_require_a_clean_https_link(url):
    with pytest.raises(ValueError):
        Frame(id="page", name="A", watts=3, width=30, height=35, url=url)


@pytest.mark.usefixtures("example_profiles")
def test_select_only_by_separate_explicit_action(client, monkeypatch):
    def forbidden(*args, **kwargs):
        pytest.fail("Cannot open a physical port")

    monkeypatch.setattr("serial.Serial.open", forbidden)
    original = profile(client, TARGET)
    client.post(PROFILES_API + "/" + TARGET + "/select")
    wood = material(client)
    before = client.get("/api/status").json()
    created = client.post(SIM, json=draft(presets=[ref(wood)])).json()
    copy = created["profile"]
    result = client.get("/api/status").json()
    assert result["machine"]["profileId"] == TARGET
    assert result["machine"]["state"] == "disconnected"
    assert result["machine"]["epoch"] == before["machine"]["epoch"]
    assert result["profilesRevision"] == before["profilesRevision"] + 1
    assert result["materialsRevision"] == before["materialsRevision"] + 1
    assert profile(client, TARGET) == original
    assert wood in library(client)
    [key] = created["presets"]
    item = next(row for row in library(client) if row["id"] == key)
    assert item["data"]["personal"] and not item["data"]["favorite"]
    assert item["data"]["status"] == "untested"
    assert item["data"]["settings"]["profileId"] == copy["id"]
    assert item["data"]["settings"]["protocol"] == "simulator"
    assert item["data"]["settings"]["speed"] == 400 and item["data"]["settings"]["power"] == 0
    assert item["data"]["thickness"] == 4
    active = client.post(PROFILES_API + "/" + copy["id"] + "/select?revision=1").json()["machine"]
    assert active["simulation"] and active["state"] == "idle"
    data = active["profile"]
    assert data["width"] == 370 and data["height"] == 360 and data["variant"] == "S30 Pro Max"
    assert data["origin"] == "bottom-left" and data["axes"] == "XY"
    assert data["capabilities"]["air"] is False
    assert data["watts"] is None and not data["port"]


@pytest.mark.usefixtures("example_profiles")
def test_do_not_carry_private_machine_settings_or_trust_into_copy(client):
    original = profile(client, TARGET)["data"]
    saved = client.post(
        PROFILES_API,
        json={
            **original,
            "name": "Test board",
            "variant": "fixture",
            "width": 250,
            "height": 198.5,
            "module": "Physical module",
            "firmware": "Local build",
            "watts": 12,
            "maxFeed": 3245.5,
            "maxPower": 4095,
            "origin": "top-right",
            "port": "/dev/tty.private",
            "notes": "Keep here",
            "axes": "XYZ",
            "xDirection": -1,
            "capabilities": {"air": True},
        },
    ).json()
    key = saved["id"]
    preset = material(
        client,
        key,
        status="tested",
        notes="Personal observation",
        settings={
            "profileId": key,
            "module": "Physical module",
            "protocol": "grbl",
            "operation": "line",
            "speed": 30,
            "unit": "mm/s",
            "power": 16.15,
            "air": True,
        },
    )
    params = draft(
        area="profile",
        reference="",
        width=250,
        height=198.5,
        limits="profile",
        maxFeed=3245.5,
        maxPower=4095,
        presets=[ref(preset)],
    )
    endpoint = PROFILES_API + "/" + key + "/simulation"
    assert client.post(endpoint, json=params).json()["code"] == "capability"
    row = client.post(endpoint, json={**params, "air": True}).json()["profile"]
    copied = row["data"]
    assert copied["port"] == copied["notes"] == copied["module"] == ""
    assert copied["watts"] is None and copied["firmware"] != "Local build"
    assert copied["protocol"] == "simulator" and copied["xDirection"] == 1
    assert copied["axes"] == "XY" and copied["maxPower"] == 4095
    recipe = next(
        e["data"] for e in library(client) if e["data"]["settings"]["profileId"] == row["id"]
    )
    assert recipe["status"] == "untested" and recipe["settings"]["power"] == 16.15
    assert recipe["settings"]["module"] == "" and recipe["settings"]["protocol"] == "simulator"
    assert preset in library(client)


@pytest.mark.parametrize(
    "invalid",
    [
        {"confirm": False},
        {"confirm": "true"},
        {"revision": 2},
        {"width": 365},
        {"reference": "missing"},
        {"area": "custom"},
        {"width": 0},
        {"width": 0.0009, "area": "custom", "reference": ""},
        {"height": 0.0001, "area": "custom", "reference": ""},
        {"height": 5001},
        {"limits": "profile"},
        {"maxPower": 255},
        {"maxPower": 1.5},
        {"maxFeed": 500},
        {"air": "yes"},
        {"protocol": "grbl"},
        {"port": "/dev/tty1"},
        {"name": ""},
    ],
)
@pytest.mark.usefixtures("example_profiles")
def test_unconfirmed_or_inconsistent_choice_fails_without_writes(client, invalid):
    before = client.get(PROFILES_API).json()
    assert client.post(SIM, json=draft(**invalid)).status_code in (400, 409, 422)
    assert client.get(PROFILES_API).json() == before


@pytest.mark.parametrize(
    "cause", ["revision", "duplicate", "feed", "foreign", "generic", "missing", "private"]
)
@pytest.mark.usefixtures("example_profiles")
def test_presets_and_profile_are_committed_together(client, setup_data, cause):
    first = material(client)
    if cause == "private":
        guest = {"name": "Test", "password": secrets.token_urlsafe(16)}
        client.post("/api/users", json={**guest, "role": "operator"})
        sign_in(client, guest)
        second = ref(material(client, personal=True))
        sign_in(client, setup_data)
    elif cause == "foreign":
        second = ref(material(client, "simulator"))
    elif cause == "generic":
        second = ref(material(client, ""))
    elif cause == "duplicate":
        second = ref(first)
    else:
        second = ref(
            material(
                client,
                settings={
                    "profileId": TARGET,
                    "operation": "line",
                    "speed": 10_000 if cause == "feed" else 1400,
                    "power": 0,
                },
            )
        )
        if cause == "revision":
            second["revision"] += 1
        if cause == "missing":
            second["id"] = "unknown"
    initial = client.get(PROFILES_API).json(), library(client), client.get("/api/status").json()
    result = client.post(SIM, json=draft(presets=[ref(first), second]))
    assert result.status_code in (400, 404, 409)
    if cause in ("missing", "private"):
        assert result.status_code == 404
    assert client.get(PROFILES_API).json() == initial[0]
    assert library(client) == initial[1]
    status = client.get("/api/status").json()
    assert all(initial[2][k] == status[k] for k in ("profilesRevision", "materialsRevision"))


@pytest.mark.parametrize("role", ["monitor", "operator"])
@pytest.mark.usefixtures("example_profiles")
def test_require_admin_session(client, role):
    guest = {"name": "Test", "password": secrets.token_urlsafe(16)}
    client.post("/api/users", json={**guest, "role": role})
    sign_in(client, guest)
    assert client.get("/api/machine/labels").status_code == 403
    assert client.get(SIM).status_code == 403
    assert client.post(SIM, json=draft()).status_code == 403


@pytest.mark.usefixtures("example_profiles")
def test_generic_machine_uses_explicit_virtual_area_and_limits(client):
    row = client.post(
        PROFILES_API + "/grbl/simulation",
        json=draft(
            area="custom",
            reference="",
            width=125.6,
            height=125.75,
            limits="custom",
            maxFeed=1300,
            maxPower=255,
        ),
    ).json()["profile"]
    assert row["data"]["width"] == 125.6 and row["data"]["height"] == 125.75
    assert row["data"]["maxPower"] == 255 and row["data"]["maxFeed"] == 1300
