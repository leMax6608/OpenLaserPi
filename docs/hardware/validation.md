# Physical validation record

**Status · Not run.** Copy the record for each host, controller, firmware build, module, accessory or wiring change. Never point automated development tests at real equipment. A software approval, a passing test or a closed issue does not authorize physical operation.

## Using the local log

In **Machine profiles**, open **Hardware log** next to a physical profile. Leave simulation selected. Keep one log for each installation and equipment version. Notes are private to administrators. Never include credentials. For an equipment change, create or update a custom profile and start a fresh log.

- **Equipment** records label text, manual references, measured dimensions and open questions. Reference dimensions are displayed separately. Unknown values stay blank.
- **Checklist** follows the four sections below. Mark a point **Recorded** when there is an observation and **Needs review** if it is unresolved. Leave unperformed steps **Not checked**. No field or combination of fields authorizes any test.
- **Measurements** samples host CPU, memory, server process resident memory, free storage and available temperature ten times at about one-second intervals. Keep the laser disconnected. Run a baseline with no job and optionally repeat while a separate simulation is running. The last sample per workload class is kept. Measurements are sampled observations, so short spikes and transitions can be missed. An existing text response can be parsed without opening a device.
- **Share** previews a [limited JSON report](../api/profiles.md#hardware-log). Check whether even these measurements may identify your installation before attaching it to an issue. Nothing is posted automatically. The shareable file deliberately omits your private installation notes.

## 1. Identify the installation while powered off

| Manufacturer page | Nominal standard frame area on that page | Installed variant and measured usable envelope |
| --- | --- | --- |
| [SCULPFUN S30 5 W](https://www.sculpfun.com/products/sculpfun-s30-laser-engraver-machine-5w) | 380 × 385 mm | Unknown |
| [SCULPFUN S30 Pro 10 W](https://eu.sculpfun.com/en-at/products/sculpfun-s30-pro-laser-engraving-machine-10w) | Approximately 380 × 385 mm | Unknown |
| [SCULPFUN S30 Pro Max 20 W](https://www.sculpfun.com/collections/standard-frame/products/sculpfun-s30-pro-max-laser-engraver-machine) | 370 × 360 mm | Unknown |

These are reference values for identification. For an offline rehearsal, use a [separate simulation profile](../api/profiles.md#rehearsing-a-physical-profile-after-alpha1). The reference catalogue only supplies a rectangle and a source link. The actual frame, extensions, lens assembly, workholding and reachable coordinates can differ. The starting profile deliberately leaves the variant, dimensions, rating, feed, reporting conventions, controller range and safety inputs unverified. A PWM setpoint does not measure optical output.

- [ ] Record model labels, module, board version, installed extensions and origin conventions. Record only non-sensitive information in public reports.
- [ ] Obtain the exact manuals for the installed board, module, frame and safety equipment. Check their revisions and any startup behavior, including the effect of USB power, opening the port and resetting the host.
- [ ] Record the Pi model and memory, power supply, storage, OS, architecture, kernel, server version, package digest, transport and USB adapter. Never publish unique serials or a private network address.
- [ ] Name the qualified reviewer and record their local approval for each test scope privately. Identify who can isolate power and what constitutes immediate abandonment of a test.

## 2. Host only

Leave the machine physically disconnected.

- [ ] Install the verified server artifact. Capture startup time, idle RAM, CPU load and storage. Check the service runs unprivileged with only required device permissions.
- [ ] Complete setup and an English and German simulated project. Record the preview, accepted and executed counts and duration. Check mobile layout and operation with the Internet disconnected.
- [ ] Inject simulated door, alarm, planner stall, timeout, reset and disconnect faults. Verify unknown or alarm state, explicit recovery, invalid approvals and no queue advance.
- [ ] Use a disposable installation to test recovery after an interrupted simulated job. Check retained records and absence of movement or auto-resume. Exercise backup, restore, rollback and power-loss recovery without a laser.
- [ ] If cameras or MQTT will be used, measure idle and peak load, frame age, broker availability, reconnect behavior and storage pressure on that host.

## 3. Independent protection review

**Stop here unless a qualified local person has approved the procedure.** No software test can establish this section.

- [ ] Identify the emergency stop, energy isolation, enclosure, appropriate eye protection, interlocks and local enable. Confirm independent responses with a qualified person using the equipment manufacturer's safe test procedure.
- [ ] Review limit switches, homing behavior, fixture and bed clearances, restraint, cable routing, ventilation and fire precautions. Verify permitted materials and coatings. Prepare a local emergency response.
- [ ] Independently isolate the laser source and the motor power. Have the responsible person verify isolation, including USB back-power and any retained or automatic controller operations. Never defeat a safeguard.

## 4. Read-only communication

Requires explicit local approval, independent isolation and a physically present qualified supervisor. Do not connect any other sender.

- [ ] With outputs independently isolated, check the selected local input on the host. For keyboard installations, check F8 press and release on the selected node, Esc cancellation, timeout, unrelated keyboard rejection and permission loss after unplug and reboot. Verify that renewing the ACL cannot open USB or confirm a machine action.
- [ ] For direct browser control, review all operator and administrator accounts with all energy sources isolated. Check rejection of read-only users and concurrent commands. Test a new operator in a fresh browser after disconnection and verify the response to credential loss. Document how the machine prevents unsafe motion and emission independently of the browser and server. Assess network access, remote control, tablet loss and unattended operation. Do not approve a setup that relies on the tablet to enforce a physical guard.
- [ ] Confirm the identified controller supports the selected read-only protocol and exact baud configuration. Compare the USB identity and selected profile locally before opening.
- [ ] Follow the [diagnostic transaction](controllers.md#diagnostic-transaction). Inspect the response for resets, alarms, pins and unexpected state. On uncertainty, end testing and record the result. Never clear a protection or force the controller into idle to obtain a report.
- [ ] Compare firmware identity with the installed board. Cross-check selected reporting units, coordinates and offsets. For verified GRBL, compare reported limits, homing, spindle scale, laser mode, maximum rates and travel with the exact manual and the installed machine. Do not write firmware settings.
- [ ] Confirm no control path becomes available after identification. Check safe service restart and no automatic reconnection while equipment remains independently isolated. Keep sensitive reports private.

## 5. Separate motion qualification

**Not run.** Alpha.1 stops at inspection. The [development USB driver](usb-control.md) has two separately reviewed stages. Do not use another sender or a modified profile to bypass a safeguard.

Verify the independent local enable and fail-safe interlock chain, real-time stop semantics, state freshness and hard limits. Use a separate approved, emission-disabled motion plan to verify homing, directions, offsets, actual travel, framing without energy, accessories, buffer drain, true completion, pause, abort, loss of communications, power cycling and recovery. A qualified review must cover physical behavior under every failure. Record negative results first. Do not approve emission as part of this test record.

## Evidence template

| Field | Entry |
| --- | --- |
| Date and test owner | |
| Host, OS, architecture, software commit | |
| Model, module, firmware, frame, adapter | |
| Reviewed manuals and assumptions | |
| Approved scope and independent isolation evidence | |
| Test step, expected result, observed result | |
| Measured limits, load, thermal and storage conditions | |
| Failure, corrective action, retest | |
| Remaining unknowns and evidence links | |

Use **simulator-tested**, **integration-tested**, **hardware-tested for this exact configuration**, **experimental**, **not run** or **unsupported**. Attach only sanitized evidence. See [the hazard model](../architecture/threat-and-hazard-model.md).
