import time

import pytest
from openlaserpi.configuration.profiles import builtin_profiles
from openlaserpi.integrations.mqtt import telemetry


def select(client, axes):
    profile = builtin_profiles()["simulator"].model_copy(deep=True)
    profile.name = "Custom " + axes
    profile.axes = axes
    profile.capabilities.rotary = axes == "XYA"
    profile.zTravel = 8 if axes == "XYZ" else None
    prepared = client.post("/api/profiles", json=profile.model_dump())
    assert prepared.is_success
    assert client.post("/api/profiles/" + prepared.json()["id"] + "/select").is_success


def idle(client):
    deadline = time.monotonic() + 3
    while time.monotonic() < deadline:
        status = client.get("/api/status").json()["machine"]
        assert not status["fault"] and status["pwm"] == 0
        if status["state"] == "idle":
            return status["position"]
        time.sleep(0.01)
    raise AssertionError("Motion unfinished")


@pytest.mark.parametrize("axes", ["XYZ", "XYA"])
def test_supplemental_axis_and_return_to_zero(client, observed, axes):
    select(client, axes)
    axis = axes[-1]

    def move(action="jog", **fields):
        return client.post("/api/machine/control", json=observed(client, action, **fields))

    assert move(axis="A" if axis == "Z" else "Z", delta=1).json()["code"] == "axis"
    if axes == "XYZ":
        assert move(axis=axis, delta=9).json()["code"] == "bounds"
        assert move(axis=axis, delta=-1).json()["code"] == "bounds"
    else:
        assert move(axis=axis, delta=45, angularSpeed=3700).status_code == 422
    assert move(axis="X", delta=1, speed=6000).is_success
    assert idle(client) == [1, 0, 0]
    assert move(axis=axis, delta=5, angularSpeed=3600).is_success
    assert idle(client) == [1, 0, 5]
    assert move("origin").is_success
    home = move("home", angularSpeed=3600)
    assert home.is_success and home.json()["machine"]["job"]["total"] == (2 if axis == "A" else 1)
    assert idle(client) == [0, 0, 0]
    assert move("return", angularSpeed=3600).is_success
    assert idle(client) == [1, 0, 5]
    assert client.get("/api/status").json()["machine"]["work"] == [0, 0, 0]
    lines = client.get("/api/machine/log").json()
    assert any(axis + "5." in line["command"] for line in lines)


def test_rotary_does_not_publish_degrees_as_linear_speed(client, observed):
    select(client, "XYA")
    request = observed(client, "jog", axis="A", delta=-90, angularSpeed=5)
    assert client.post("/api/machine/control", json=request).is_success
    until = time.monotonic() + 1
    while time.monotonic() < until:
        status = client.get("/api/status").json()
        if status["machine"]["angularFeed"] == 5:
            break
        time.sleep(0.01)
    state = telemetry(status, False, None)
    assert state["angularFeed"] == 5 and state["feed"] is None
    assert client.post("/api/machine/control", json={"action": "abort"}).is_success
    assert client.get("/api/status").json()["machine"]["angularFeed"] is None
