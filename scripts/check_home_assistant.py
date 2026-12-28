"""Load the real MQTT integration in a pinned, isolated Home Assistant Core image."""

import asyncio
import json
import logging
import os
import tempfile
from pathlib import Path

from homeassistant import bootstrap, core, loader
from homeassistant.helpers import device_registry, entity_registry

BRIDGE = Path("/bridge")


async def exercise(hass, fixture):
    await hass.async_start()
    flow = hass.config_entries.flow
    form = await flow.async_init("mqtt", context={"source": "user"})
    assert form["type"] == "form"
    result = await flow.async_configure(
        form["flow_id"],
        {
            "broker": "127.0.0.1",
            "port": "18884",
            "username": "observe",
            "password": fixture["password"],
            "protocol": "5",
            "other_settings": {
                "transport": "tcp",
                "set_client_cert": False,
                "set_ca_cert": "off",
            },
        },
    )
    if result["type"] != "create_entry":
        raise RuntimeError(f"MQTT setup failed: {list(result.get('errors', {}))}")
    entry = result["result"]
    print(
        "MQTT entry",
        entry.state,
        "components",
        sorted(c for c in hass.config.components if "mqtt" in c),
        flush=True,
    )
    if entry.state.value != "loaded":
        reason = str(getattr(entry, "reason", None)).replace(fixture["password"], "[redacted]")
        raise RuntimeError(f"Unexpected MQTT entry state: {entry.state}, {reason}")
    device_id = fixture["id"]
    expected = set(fixture["fields"])
    er = entity_registry.async_get(hass)
    dr = device_registry.async_get(hass)
    observed = {}
    for _ in range(200):
        for ent in er.entities.values():
            if ent.platform == "mqtt" and ent.unique_id.startswith(device_id + "_"):
                field = ent.unique_id.removeprefix(device_id + "_")
                assert ent.domain in {"binary_sensor", "sensor"}
                observed[field] = ent
        if set(observed) == expected:
            break
        await asyncio.sleep(0.2)
    if set(observed) != expected:
        print(
            "Registry platforms",
            [
                (e.platform, e.domain, e.unique_id.startswith(device_id))
                for e in er.entities.values()
            ],
            flush=True,
        )
        print("MQTT entry after discovery", entry.state, flush=True)
        raise RuntimeError(f"Unmatched discovery fields {sorted(expected ^ set(observed))}")
    devices = {entry.device_id for entry in observed.values()}
    assert len(devices) == 1
    device = dr.async_get(next(iter(devices)))
    assert device and device.manufacturer == "OpenLaserPi"

    def state(key):
        entity = hass.states.get(observed[key].entity_id)
        return entity.state if entity else None

    for _ in range(80):
        if state("state") == "idle" and state("simulation") == "on" and state("connected") == "on":
            break
        await asyncio.sleep(0.2)
    else:
        raise RuntimeError(
            f"Unexpected live states: {state('state')}, {state('simulation')}, {state('connected')}"
        )
    assert state("air") == "off"
    assert state("job") in ("unknown", "unavailable")
    assert state("eta") in ("unknown", "unavailable")
    print(
        f"Home Assistant registered one device, {len(observed)} read-only entities and live simulator state.",
        flush=True,
    )
    (BRIDGE / "disconnect").touch()
    for _ in range(60):
        if all(state(key) == "unavailable" for key in ("state", "simulation", "connected", "air")):
            print(
                "Home Assistant marked the simulated machine unavailable after publisher loss.",
                flush=True,
            )
            return
        await asyncio.sleep(0.2)
    raise RuntimeError("Availability did not reach Home Assistant before sensor expiry")


async def main(fixture, directory):
    class Filtered(logging.Formatter):
        def format(self, record):
            return super().format(record).replace(fixture["password"], "[redacted]")

    handler = logging.StreamHandler()
    handler.setFormatter(Filtered("%(levelname)s %(name)s: %(message)s"))
    logging.basicConfig(level=logging.WARNING, handlers=[handler], force=True)
    hass = core.HomeAssistant(directory)
    loader.async_setup(hass)
    hass.config.skip_pip = True
    config = {
        "homeassistant": {
            "name": "Fixture",
            "unit_system": "metric",
            "time_zone": "UTC",
            "latitude": 0.0,
            "longitude": 0.0,
            "elevation": 0,
            "country": "DE",
        },
        "http": {"server_host": "127.0.0.1", "server_port": 8123},
    }
    # The MQTT client reads the active YAML again when the config entry is created.
    (Path(directory) / "configuration.yaml").write_text(json.dumps(config))
    try:
        if not await bootstrap.async_from_config_dict(config, hass):
            raise RuntimeError("Failed to load Home Assistant")
        await exercise(hass, fixture)
    finally:
        await hass.async_stop(force=True)


if __name__ == "__main__":
    if os.getuid() == 0 or not (BRIDGE / "ready").is_file() or Path.cwd() != Path("/tmp"):
        raise SystemExit("Use the private Home Assistant test container")
    with tempfile.TemporaryDirectory() as temp:
        data = json.loads((BRIDGE / "ready").read_text())
        asyncio.run(asyncio.wait_for(main(data, temp), timeout=120))
