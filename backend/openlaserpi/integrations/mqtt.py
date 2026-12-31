"""Publish-only MQTT connection. No code path from a broker to a machine."""

import asyncio
import json
import logging
import os
import re
import ssl
import threading
import time
from ipaddress import ip_address
from pathlib import Path
from typing import Any

import paho.mqtt.client as mqtt
from openlaserpi import VERSION
from openlaserpi.background import finish
from openlaserpi.configuration.profiles import Language
from openlaserpi.core import Model, Problem, check, uid
from openlaserpi.database.store import Store
from pydantic import Field, SecretStr, field_validator

log = logging.getLogger(__name__)


class Broker(Model):
    enabled: bool = False
    host: str = Field(default="", max_length=253)
    port: int = Field(default=8883, ge=1, le=65535)
    tls: bool = True
    username: str = Field(default="", max_length=128)
    prefix: str = Field(default="openlaserpi", pattern=r"^[a-zA-Z0-9_-]{1,48}$")
    discovery: bool = True
    discoveryPrefix: str = Field(default="homeassistant", pattern=r"^[a-zA-Z0-9_-]{1,48}$")
    language: Language = "en"
    shareNames: bool = False
    period: int = Field(default=3, ge=1, le=60)

    @field_validator("host")
    @classmethod
    def hostname(cls, value: str) -> str:
        if not value:
            return ""
        try:
            address = ip_address(value)
            if not (
                address.is_multicast
                or address.is_unspecified
                or address.is_link_local
                or "%" in value
            ):
                return str(address)
        except ValueError:
            if all(
                re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", label, re.I)
                for label in value.split(".")
            ) and not re.fullmatch(r"[0-9.]+", value):
                return value.lower()
        raise ValueError("Invalid host")

    @property
    def identity(self) -> list[Any]:
        return [self.host, self.port, self.username, self.tls]


class Update(Model):
    config: Broker
    password: SecretStr = Field(default_factory=lambda: SecretStr(""), max_length=512)
    clearPassword: bool = False
    allowPlaintext: bool = False


SENSORS = {
    "state": ("Machine state", "Maschinenzustand", ""),
    "simulation": ("Simulation", "Simulation", "binary"),
    "connected": ("Controller connected", "Controller verbunden", "binary"),
    "job": ("Job", "Auftrag", ""),
    "progress": ("Progress", "Fortschritt", "%"),
    "elapsed": ("Elapsed", "Laufzeit", "s"),
    "eta": ("Remaining time", "Restzeit", "s"),
    "fault": ("Fault", "Störung", ""),
    "air": ("Air assist", "Druckluft", "binary"),
    "camera": ("Camera available", "Kamera verfügbar", "binary"),
    "cpu": ("CPU load", "CPU-Last", "%"),
    "memory": ("RAM usage", "RAM-Belegung", "%"),
    "disk": ("Disk usage", "Speicherbelegung", "%"),
    "temperature": ("CPU temperature", "CPU-Temperatur", "°C"),
    "feed": ("Feed", "Vorschub", "mm/min"),
    "angularFeed": ("Rotary speed", "Drehgeschwindigkeit", "°/min"),
    "pwm": ("Commanded PWM", "PWM-Sollwert", ""),
    "last_result": ("Last result", "Letztes Ergebnis", ""),
}


def discovery(config: Broker, key: str) -> dict[str, Any]:
    base = f"{config.prefix}/{key}"
    components = {}
    for field, (english, german, unit) in SENSORS.items():
        template = "{{ value_json." + field + " }}"
        item: dict[str, Any] = {
            "platform": "binary_sensor" if unit == "binary" else "sensor",
            "unique_id": key + "_" + field,
            "name": german if config.language == "de" else english,
            "state_topic": base + "/state",
            "availability_topic": base + "/availability",
            "expire_after": max(30, config.period * 3 + 5),
            "value_template": template,
        }
        if unit == "binary":
            item["value_template"] = (
                "{{ 'ON' if value_json."
                + field
                + " is true else ('OFF' if value_json."
                + field
                + " is false else 'None') }}"
            )
        elif unit:
            item["unit_of_measurement"] = unit
        if field == "temperature":
            item["device_class"] = "temperature"
        components[field] = item
    return {
        "device": {
            "identifiers": [key],
            "name": "OpenLaserPi " + key[-6:],
            "manufacturer": "OpenLaserPi",
            "model": "Local server",
            "sw_version": VERSION,
        },
        "origin": {"name": "OpenLaserPi", "sw_version": VERSION},
        "components": components,
    }


def telemetry(snapshot: dict[str, Any], names: bool, last: str | None = None) -> dict[str, Any]:
    m, h = snapshot["machine"], snapshot["host"]
    run = m["job"] or {}
    return {
        "time": snapshot["time"],
        **{
            k: m.get(k)
            for k in (
                "connected",
                "state",
                "simulation",
                "air",
                "feed",
                "angularFeed",
                "pwm",
                "fault",
            )
        },
        **{k: h.get(k) for k in ("cpu", "memory", "disk", "temperature")},
        "camera": snapshot.get("camera"),
        "job": run.get("name" if names else "id"),
        **{k: run.get(k) for k in ("progress", "elapsed", "eta")},
        "last_result": last,
    }


class Connection:
    """Network I/O runs on Paho's loop thread. It never uses the database."""

    def __init__(self, config: Broker, device: str, password: str):
        self.config = config
        self.base = f"{config.prefix}/{device}"
        self.discovery_topic = f"{config.discoveryPrefix}/device/{device}/config"
        self.device = device
        self.connected = threading.Event()
        self.closed = threading.Event()
        self.error: str | None = None
        client = mqtt.Client(
            mqtt.CallbackAPIVersion.VERSION2,
            client_id=device,
            clean_session=True,
            protocol=mqtt.MQTTv311,
        )
        self.client = client
        client.max_queued_messages_set(12)
        client.max_inflight_messages_set(5)
        client.connect_timeout = 4
        client.reconnect_delay_set(min_delay=2, max_delay=90)
        client.username_pw_set(config.username, password)
        if config.tls:
            client.tls_set()
        client.will_set(self.base + "/availability", "offline", qos=1, retain=True)
        client.on_connect = self.on_connect
        client.on_disconnect = self.disconnected
        client.on_connect_fail = self.connection_failed

    def start(self) -> None:
        self.client.connect_async(self.config.host, self.config.port, keepalive=20)
        self.client.loop_start()

    def on_connect(
        self, client: mqtt.Client, _userdata: Any, _flags: Any, reason: Any, _properties: Any
    ) -> None:
        if self.closed.is_set():
            client.disconnect()
            return
        if reason.is_failure:
            self.error = "brokerAuth"
            return
        self.error = None
        if self.config.discovery:
            client.publish(
                self.discovery_topic,
                json.dumps(discovery(self.config, self.device)),
                qos=1,
                retain=True,
            )
        client.publish(self.base + "/availability", "online", qos=1, retain=True)
        self.connected.set()

    def disconnected(
        self, _client: Any, _userdata: Any, _flags: Any, reason: Any, _properties: Any
    ) -> None:
        self.connected.clear()
        if reason.is_failure and not self.error:
            self.error = "brokerLost"

    def connection_failed(self, _client: Any, _userdata: Any) -> None:
        self.error = "brokerLost"
        self.connected.clear()

    def publish(self, topic: str, data: dict[str, Any], important: bool = False) -> bool:
        if not self.connected.is_set() or self.closed.is_set():
            return False
        message = self.client.publish(
            self.base + "/" + topic,
            json.dumps(data, allow_nan=False),
            qos=int(important),
            retain=False,
        )
        return message.rc == mqtt.MQTT_ERR_SUCCESS

    def stop(self, remove: bool = False) -> None:
        self.closed.set()
        try:
            if self.connected.is_set():
                if remove and self.config.discovery:
                    self.client.publish(self.discovery_topic, b"", qos=1, retain=True)
                final = self.client.publish(
                    self.base + "/availability", "offline", qos=1, retain=True
                )
                if final.rc == mqtt.MQTT_ERR_SUCCESS:
                    final.wait_for_publish(timeout=1.5)
        finally:
            self.client.disconnect()
            self.client.loop_stop()
            self.connected.clear()


def probe(cfg: Broker, password: str) -> dict[str, str]:
    """One clean-session login. Never use the publisher ID, a will or a subscription."""
    result = {"network": "unconfirmed", "tls": "pending" if cfg.tls else "off", "login": "pending"}
    client = mqtt.Client(
        mqtt.CallbackAPIVersion.VERSION2,
        client_id="check_" + uid()[:16],
        clean_session=True,
        protocol=mqtt.MQTTv311,
        reconnect_on_failure=False,
    )
    client.connect_timeout = 4

    def acknowledge(
        _client: Any, _userdata: Any, _flags: Any, reason: Any, _properties: Any
    ) -> None:
        result["login"] = "rejected" if reason.is_failure else "ok"

    client.on_connect = acknowledge
    try:
        # The same client library and certificate policy as the publisher.
        # Its connect() returns only after TCP and any TLS handshake.
        client.username_pw_set(cfg.username, password)
        if cfg.tls:
            client.tls_set()
        code = client.connect(cfg.host, cfg.port, keepalive=20)
        result["network"] = "ok"
        if cfg.tls:
            result["tls"] = "ok"
        until = time.monotonic() + 4
        while (
            code == mqtt.MQTT_ERR_SUCCESS
            and result["login"] == "pending"
            and time.monotonic() < until
        ):
            code = client.loop(timeout=0.25)
        if result["login"] == "pending":
            result["login"] = "unconfirmed"
    except ssl.SSLError:
        result.update(network="ok", tls="failed")
    except (TimeoutError, ConnectionResetError):
        # A timeout during connect() cannot distinguish a slow TCP connection
        # from a stalled TLS handshake. Do not claim a certificate failure.
        if result["network"] == "ok":
            result["login"] = "unconfirmed"
    except (OSError, ValueError, RuntimeError):
        if result["network"] == "ok":
            result["login"] = "unconfirmed"
        else:
            result["network"] = "failed"
    finally:
        try:
            client.disconnect()
        except (OSError, ValueError, RuntimeError):
            pass
    return result


class Publisher:
    def __init__(self, db: Store):
        self.db = db
        self.lock = asyncio.Lock()
        self.probing = asyncio.Lock()
        self.file = db.root / "private" / "mqtt.json"
        self.device = db.setting("device") or "olp_" + uid()[:16]
        if not db.setting("device"):
            db.set("device", self.device)
        self.config = Broker.model_validate(db.setting("mqtt", {}))
        self.connection: Connection | None = None
        self.last: str | None = None
        self.sent = 0.0
        self.error: str | None = None

    def credentials(self, cfg: Broker) -> str:
        try:
            data = json.loads(self.file.read_bytes())
            if data["identity"] == cfg.identity:
                return str(data["password"])
        except (OSError, ValueError, KeyError, TypeError):
            pass
        return ""

    def info(self) -> dict[str, Any]:
        conn = self.connection
        return {
            "config": self.config.model_dump(),
            "id": self.device,
            "connected": bool(conn and conn.connected.is_set()),
            "passwordSet": bool(self.credentials(self.config)),
            "error": self.error or (conn.error if conn else None),
        }

    async def diagnose(self, data: Update) -> dict[str, str]:
        check(not self.probing.locked(), "transferBusy", 409)
        cfg = data.config
        check(not data.clearPassword, "brokerAuth")
        password = data.password.get_secret_value() or self.credentials(cfg)
        check(
            cfg.host and cfg.username and password and "\x00" not in password + cfg.username,
            "brokerAuth",
        )
        check(cfg.tls or data.allowPlaintext, "brokerTls")
        async with self.probing:
            return await finish(asyncio.to_thread(probe, cfg, password))

    async def activate(self) -> None:
        self.sent = 0
        self.error = None
        if self.config.enabled:
            password = self.credentials(self.config)
            if not password or not self.config.host or not self.config.username:
                self.error = "brokerAuth"
                return
            try:
                self.connection = await asyncio.to_thread(
                    Connection, self.config, self.device, password
                )
                self.connection.start()
            except Exception:
                self.error = "brokerLost"
                log.warning("MQTT unavailable")

    async def start(self) -> None:
        async with self.lock:
            await self.activate()

    async def update(self, data: Update, actor: str) -> dict[str, Any]:
        async with self.lock:
            cfg = data.config
            check(not (data.clearPassword and data.password.get_secret_value()), "invalid")
            password = (
                ""
                if data.clearPassword
                else data.password.get_secret_value() or self.credentials(cfg)
            )
            if cfg.enabled:
                check(
                    cfg.host
                    and cfg.username
                    and password
                    and "\x00" not in password + cfg.username,
                    "brokerAuth",
                )
                check(cfg.tls or data.allowPlaintext, "brokerTls")
                check(cfg.prefix != cfg.discoveryPrefix, "invalid")
            await self.close(remove=True)
            if password:
                write_private(self.file, {"identity": cfg.identity, "password": password})
            else:
                self.file.unlink(missing_ok=True)
            self.config = cfg
            self.db.set("mqtt", cfg.model_dump())
            self.db.audit(actor, "mqtt.enable" if cfg.enabled else "mqtt.disable")
            await self.activate()
            return self.info()

    def report(self, snapshot: dict[str, Any]) -> None:
        conn = self.connection
        if conn and time.monotonic() - self.sent >= self.config.period:
            try:
                if conn.publish("state", telemetry(snapshot, self.config.shareNames, self.last)):
                    self.sent = time.monotonic()
                    self.error = None
            except Exception:
                self.error = "brokerLost"

    def job(self, event: dict[str, Any]) -> None:
        self.last = event["state"]
        self.sent = 0
        if self.connection:
            try:
                self.connection.publish("events/job", event, important=True)
            except Exception:
                self.error = "brokerLost"

    async def close(self, remove: bool = False) -> None:
        conn, self.connection = self.connection, None
        if conn:
            try:
                await asyncio.wait_for(asyncio.to_thread(conn.stop, remove), timeout=7)
            except Exception:
                log.warning("MQTT shutdown incomplete")


def write_private(path: Path, data: dict[str, Any]) -> None:
    tmp = path.with_name("." + uid())
    try:
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as out:
            json.dump(data, out)
            out.flush()
            os.fsync(out.fileno())
        os.replace(tmp, path)
    except OSError as exc:
        raise Problem("storage", 507) from exc
    finally:
        tmp.unlink(missing_ok=True)
