# Home Assistant and MQTT

This optional publisher starts disabled. An administrator can configure it in **Integrations**. No cloud account is used. Provision a separate authenticated MQTT account with only publish rights. Use a broker with a certificate trusted by the host. Cleartext MQTT requires explicit acceptance and sends the password over the network. The browser-to-server connection should also use HTTPS or a protected SSH tunnel.

1. Add the broker to [Home Assistant MQTT](https://www.home-assistant.io/integrations/mqtt/). Use the same discovery prefix in both products.
2. Enter the broker host, port, username, password, language and interval in OpenLaserPi, then enable and save. Leave TLS on. The default TLS port is 8883. A changed host, username, port or TLS setting requires fresh credentials.
3. Check **Connected** and the displayed device ID. In Home Assistant look for an OpenLaserPi device under the MQTT integration. State fields include an explicit simulation flag. There are no command entities. A missing physical measurement remains unavailable.
4. To remove entities, disable discovery or the connection while still able to reach the broker. The service tries to clear its retained discovery message. Clean up any orphaned discovery topic in the broker if it was offline.

## Check a draft

Choose **Test connection** to try the host, TLS settings and credentials currently in the form. This contacts the broker. A separate clean-session client attempts one login and disconnects without subscribing, publishing or replacing the saved publisher. The result separates network, TLS and login status. A failed earlier step can leave later steps unconfirmed. Saved credentials are usable only for the matching connection. Unencrypted login still requires explicit consent.

A successful login says nothing about publish permissions, delivery or Home Assistant discovery. Save separately to use new settings. Copy the displayed topics for the saved connection when configuring a consumer. Review any unsaved changes before troubleshooting a prefix mismatch.

## Wire contract

The Paho client uses MQTT 3.1.1 with a clean session and bounded in-flight and queued messages. The configuration is in SQLite. The password file lives at `private/mqtt.json` with mode 0600. The API never returns it. Restrict local access to the data directory and secure system backups containing it. The device identifier is generated once. Avoid running two clones with the same identifier at the same time.

| Topic with default prefixes | QoS | Retained | Purpose |
| --- | --- | --- | --- |
| `homeassistant/device/<id>/config` | 1 | Yes | HA device discovery including stable component IDs |
| `openlaserpi/<id>/availability` | 1 | Yes | online after connection, offline on graceful stop or broker last will |
| `openlaserpi/<id>/state` | 0 | No | Snapshot every 1–60 s. Discovery includes an expiry for stale state. |
| `openlaserpi/<id>/events/job` | 1 | No | Running, completed, aborted, failed or interrupted job transition while online |

Messages use UTF-8. Availability is a literal string. Other payloads are JSON. Telemetry includes machine state, connection, simulation, executed progress in percent, job ID (or optional job name), elapsed time, ETA, error code, air, commanded PWM, feed, camera availability, CPU percentage and temperature, RAM and disk percentages, and the most recent result. Durations use seconds. Null means unavailable. Event payloads include id, state, time, simulation and fault. Notifications are best effort. A broker outage never changes the controller. Check persistent history after an outage.

## Example Home Assistant automation

Replace the topic with the value shown by your installation. This example reports a simulator result. Consider the same read-only events for auxiliary lighting or a reminder to inspect extraction. Exhaust, fire detection, door and enable circuits must work independently. Never use a completion, offline or pause message to infer that a physical hazard has ended.

```yaml
alias: OpenLaserPi simulation finished
triggers:
  - trigger: mqtt
    topic: openlaserpi/REPLACE_DEVICE_ID/events/job
conditions:
  - condition: template
    value_template: "{{ trigger.payload_json.simulation and trigger.payload_json.state in ['completed', 'failed', 'aborted', 'interrupted'] }}"
actions:
  - action: persistent_notification.create
    data:
      title: OpenLaserPi simulation
      message: "{{ trigger.payload_json.id }} · {{ trigger.payload_json.state }}"
```

Linear feed is in mm/min. During a simulated A-axis rotation it is null and `angularFeed` reports degrees/min. Neither quantity represents measured speed.

See [HA device discovery](https://www.home-assistant.io/integrations/mqtt/#device-discovery) and the [Paho client reference](https://eclipse.dev/paho/files/paho.mqtt.python/html/client.html). Tests exchange real packets with a scripted peer and a separate authenticated TLS Mosquitto instance. [The isolated integration run](https://github.com/leMax6608/OpenLaserPi/actions/runs/52293041590) used Home Assistant Core 2026.12.3 with MQTT 5 on a loopback listener in the same private namespace. The publisher connected through TLS using MQTT 3.1.1. Home Assistant registered one device, all 18 read-only entities and loss of availability. The external network was disabled. The host, network policy and automation rules in a workshop still need local verification.
