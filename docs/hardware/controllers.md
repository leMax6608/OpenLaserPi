# Controller boundary

| Target | Implemented | Evidence |
| --- | --- | --- |
| OpenLaserPi Virtual 400 | Simulated XY, configurable supplemental Z or A jogging, feed, commanded PWM, air, alarms, jobs | Python and Chromium |
| GRBL 1.1 | USB inspection and optional [supervised XY control](../api/http.md#supervised-usb) on a qualified Linux installation | [GRBL 1.1h in a virtual ATmega328P](../development/firmware.md) and PySerial on a private PTY |
| grblHAL | Experimental extended-axis status and family identification | Synthetic build and status responses over a private PTY |
| FluidNC | Experimental family identification and compatible status subset, no network configuration dump | Synthetic build and status responses over a private PTY |
| Marlin | Offline build report only. No transport or control support. | Synthetic M115 fixtures |
| SCULPFUN S30 family | Optional JSON example and a [version-specific Grbl_Esp32 path](grbl-esp32.md) | PTY protocol fixtures only. No physical tests |

The status-only check follows the startup and status distinction used by [CNCjs](https://github.com/cncjs/cncjs/blob/master/src/server/controllers/Grbl/GrblController.js#L510-L527). In the two-second opening window, recognized ESP32 ROM lines require a following GRBL greeting. After that window a reset invalidates communication. A board already running can answer without sending a greeting. A status check sends only `?`. It grants no permissions and returns no raw text. Full inspection independently checks identity and settings.

The optional single-status test on the development branch shows the state and a short list of reported fields. The [GRBL 1.1 interface](https://github.com/gnea/grbl/wiki/Grbl-v1.1-Interface) allows some fields to vary between reports. A single `Idle` label cannot establish that the laser is off. Treat reported movement, spindle, accessory, input or lock indications as reasons for a local review. A status test does not grant control or replace the full profile read.

Discovery enumerates USB ports and resolves persistent Linux by-id links. During setup an administrator must choose a physical profile and confirm isolation on a server with diagnostics enabled. Inspection only requests status, build and read-only reports, stops on unexpected state and closes the port. Opening a port can still pulse DTR or RTS and reset a controller. Board startup scripts can be hazardous. Keep emission and motor power independently isolated. Captured position units depend on the reporting configuration. A snapshot is never a live connection.

The published alpha.1 release supports read-only inspection. The development version also has an experimental, separately enabled USB control path. An enrolled installation, independent physical protection, a supervised operator session and [local confirmation](../architecture/0004-local-enable.md) are required. No USB profile, log entry or inspection alone enables this path. There is no remote unlock, settings write or firmware upload.

The simulator and supervised USB worker distinguish acceptance, execution checkpoints and a final dwell fence with fresh idle and position checks. Each has at most one line awaiting acknowledgment. A hold or reset never proves physical motion or emission has stopped.

### Ordering and fault tests

The adapter stops on [GRBL messages](https://github.com/gnea/grbl/blob/master/grbl/report.c) about the door, limits, an alarm lock, a reset requirement or unexpected state changes. A delayed acknowledgment following an alarm can belong to the interrupted command. It cannot satisfy a new request. The [firmware test guide](../development/firmware.md) records this case and distinguishes the unassisted timer stall from the separate simulated timer event.

The receive-only dialogue handles the controller's [push and response messages](https://github.com/gnea/grbl/wiki/Grbl-v1.1-Interface) separately. A status push cannot pay for an outstanding line. The adapter limits the response window to 32 frames. A program-end message is only acceptable for an explicit M2 or M30, once. A duplicate or unsolicited acknowledgment, door report, reset, alarm or malformed input interrupts streaming. Pending input is also checked during holds, between blocks and before an operator can resume.

The simulator checks each short write, attempts a reset independently of hold and exposes an unknown state on uncertain transmission. A fallback reset cannot prove the original state transition occurred. Recover, review the situation and reconnect explicitly. The USB worker separately gates hold and resume, requires a new local confirmation for normal resume and latches faults until independent isolation is acknowledged.

The [dialogue tests](https://github.com/leMax6608/OpenLaserPi/blob/main/tests/integration/test_dialogue.py) use disposable local pseudoterminals for send-response timing, early idle, fragmented frames and the synchronization query. The [adapter tests](https://github.com/leMax6608/OpenLaserPi/blob/main/tests/integration/test_controller_families.py) use synthetic versions and check that device and network names stay out of responses. The PTYs are allocated inside the tests. No physical port or host setting is used.

## Reading a failed job

Open **Machine → USB log** to inspect [recent commands and replies](../api/http.md#controller-failures-and-the-usb-log) during an active or failed connection. Isolate the machine and address physical safety first. Preserve the log before acknowledging an incident if you need to investigate it. The job retains counters and a numeric alarm or error when available. It never uses an alarm as an instruction to retry. Check the original file at the indicated line and the commands that preceded it. A buffered motion can fail later.

![German incident details after a synthetic ALARM 10 in the private S30 protocol fixture](../screenshots/usb-fault-de.png)

The display uses the [GRBL error list](https://github.com/gnea/grbl/blob/master/doc/csv/error_codes_en_US.csv) and [alarm list](https://github.com/gnea/grbl/blob/master/doc/csv/alarm_codes_en_US.csv) only for recognized responses. In the reviewed SCULPFUN build, [alarm 10](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/Exec.h#L44-L55) describes a spindle control failure and the [error enumeration](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/Error.h#L28-L87) differs from stock GRBL. Other builds can reuse the same number. If identification is incomplete, consult the specific board manual. Never disable a limit, door input or other protective function to clear an alarm.

## Sources

- [GRBL 1.1 interface and synchronization](https://github.com/gnea/grbl/wiki/Grbl-v1.1-Interface)
- [GRBL real-time commands](https://github.com/gnea/grbl/wiki/Grbl-v1.1-Commands) and [laser mode](https://github.com/gnea/grbl/wiki/Grbl-v1.1-Laser-Mode)
- [pySerial port opening and control-line notes](https://pyserial.readthedocs.io/en/latest/pyserial_api.html)
- [grblHAL system commands](https://github.com/grblHAL/grblhal_docs/blob/main/content/markdown/04-Reference/01-system-commands-reference.md) and [FluidNC documentation](https://wiki.fluidnc.com/)
- [SCULPFUN S30 5 W](https://www.sculpfun.com/products/sculpfun-s30-laser-engraver-machine-5w) and [S30 Pro Max](https://www.sculpfun.com/collections/standard-frame/products/sculpfun-s30-pro-max-laser-engraver-machine) describe different modules and possible frames. The marketed bed is not a measured safe envelope.

## Diagnostic transaction

In the development build **Machine → USB diagnostics** can save a port and baud rate on a disconnected custom profile. When the port is blank and the inventory contains one device, the browser suggests it. A missing saved port never selects a replacement. Review the device identity, then save explicitly. This creates a new profile revision without sending any serial data. The fields remain editable using **Change USB settings**. Cancelling leaves the previous profile intact and clears the isolation checkbox.

Enabling the host option only makes read-only inspection available. Start with **Settings → Connection setup** or return to **Machine** from an already selected physical profile. A saved profile copy selects its device by the listed by-id path where possible. Manually entered paths must also match a current USB enumeration. An arbitrary path, TCP URL or pipe is never opened.

An administrator session can request `GET /api/machine/ports?epoch=<selection epoch>`. Enumeration does not open a port. A matching, disconnected selection can yield a single-use ticket valid for at most 120 seconds. Check the controller identity, connected cable, firmware family and baud rate locally before confirming independent physical isolation. Treat missing and duplicated USB serial numbers as ambiguous. USB descriptor matching cannot establish a trusted safety boundary.

For a GRBL profile, **Test USB status (?)** can request a single status without proceeding to identification. The port closes before returning the result. After any inspection the browser refreshes the list of eligible devices once. This enumerates ports without opening one. It requires fresh consent before another read. A non-idle reply must be investigated locally.

**Diagnostic details** describes the query that failed. A comma-separated status can indicate an earlier protocol. Unreadable bytes can occur at an incorrect baud rate. An incomplete frame may indicate a link or termination problem. Check the actual board, its documentation and the cable before retrying. Do not select a different controller profile to bypass a rejection. A missing reply cannot establish that the controller is stopped.

When a later step fails, **Earlier replies** lists previously received groups from that same attempt. An isolated status reply is distinct from a control qualification. A work position alone or feed without spindle information can be visible in a status test while the strict control survey requires MPos and FS. Field hints distinguish missing or duplicate fields, axis counts, invalid coordinates, offsets, rates and unsupported fields. They never broaden the accepted protocol or trigger another controller request.

**Save USB report** downloads a summary with the stage, reply classification, baud rate and byte and line counts. A v1 report may include `answered` with earlier query groups, `field` with a fixed error category and `channel` with the requested extension name. For a strict [numeric GRBL error or alarm](https://github.com/gnea/grbl/wiki/Grbl-v1.1-Interface) the report can include the category and number under `reply`. Look up that number in the documentation for the installed firmware. A rejected identity request cannot establish which variant is present. It omits untrusted device text, identifiers, positions, paths and credentials. Inspect the JSON before sharing it. No report is sent automatically.

The review displays the exact fixed query sequence from the server. These sequences apply to this revision. A selected profile is a declaration by the operator. Always compare it to the controller manual before review.

| Profile | Read-only query sequence | Interpretation |
| --- | --- | --- |
| GRBL 1.1 | `?` → `$I` → `$$` → `$G` | Stationary status, family, selected numeric settings and parser modes. `$13` controls reporting units. |
| grblHAL | `?` → `$I+` → `$G` | The [extended build query](https://github.com/grblHAL/core/blob/master/system.c) must include the exact grblHAL firmware marker. Skip settings. |
| FluidNC | `?` → `$I` → `$G` | Extract only the numeric FluidNC build from its [version report](https://github.com/bdring/FluidNC/blob/main/FluidNC/src/Report.cpp). The compatibility number can differ. Skip settings. |

Coordinates without reporting units remain raw. Family detection, version parsing and observed axis counts do not validate safety capabilities. No fallback to a different query sequence is attempted.

The UI sends the ticket and the isolation acknowledgement to `POST /api/machine/inspect`. No client-provided path or raw query is accepted. Re-selection, a new session, expiry, a changed USB descriptor or another inspection invalidates the review. The pending I/O task retains ownership even if the request disappears. The adapter stops querying after a fault, unexpected reset, active pins, nonzero reported feed or spindle speed, or reported accessory activity. A response timeout is an unknown condition. A successful response is a historical snapshot. Verify the values against the actual installation. It never writes a setting or promotes a profile to verified.

Only a qualified, physically present operator can determine that the equipment is isolated. If there is any uncertainty, leave the port closed and use the simulator.

### Observe an isolated GRBL 1.1 controller

With USB control enabled and a saved custom GRBL profile, an administrator can use [Connect in read-only mode](usb-control.md#connecting-a-saved-laser). Status remains available across page changes under the same server login. An existing stationary `Alarm` report is shown even without a new boot banner. Only the monitor accepts that case, without inferring the cause, unlocking or authorizing homing. See the [GRBL system command parser](https://github.com/gnea/grbl/blob/master/grbl/system.c) and [status interface](https://github.com/gnea/grbl/blob/master/doc/markdown/interface.md).

Under **USB diagnostics**, **Check status** opens a separate temporary observation. Only click if the laser and motors are physically isolated from power for the entire check. The click confirms this condition for that session. Opening USB may reset the board. The app checks the selected port and obtains a fresh single-use ticket. It never switches to a different port or enrolls the machine. End observation to close early. Leaving the view cancels the request. The session ends automatically after at most 30 seconds of observation. This path does not authorize motion or laser output.

In advanced diagnostics the default is a single snapshot. Only after explicit local isolation and the same administrator review can a GRBL 1.1 user select **Observe GRBL status for up to 30 seconds**. Changing the option clears the acknowledgement. Other controller families have no repeated polling mode. No operation changes the physical control lock.

1. The initial exchange sends the [documented GRBL queries](https://github.com/gnea/grbl/wiki/Grbl-v1.1-Commands) for status, identity, numeric settings and parser state. A complete observation needs idle state, explicit zero feed and spindle, known reporting units and unambiguous disabled output and coolant modes. A missing value ends the transaction. Free-form build suffixes and unknown status fields are excluded from the returned report.
2. The same open port receives at most one new status query per second with one outstanding request. The client can read the sample count, age and available machine and work coordinates in the diagnostic panel. The rest of the machine state stays disconnected. These samples do not authorize any commands. A sample older than two seconds is unavailable.
3. **End observation** requests port closure. Losing the HTTP request, session expiry, a revoked user, shutdown or the time bound also ends observation. An in-flight query cannot be recalled. No automatic reconnect is attempted. A changed position or offset, invalid framing, active pins, reset, controller activity, timeout or alarm stops further polling. Treat uncertainty as a reason to perform the independent local safety procedure.

Only the single-snapshot or time-limited observation is supported. A USB descriptor, even a unique one, is insufficient to identify a trusted machine. A stationary report or a zero spindle value does not prove that emission is off. The software peer tests cover PySerial over a pseudo-terminal, synthetic startup, delayed status, loss of a session, alarm and disconnect. They cannot establish actual behavior on opening or closing a USB port.

## Review a saved firmware response

Under **Machine profiles → Review firmware report**, an administrator can use an existing plain ASCII response. Exclude command prompts, startup scripts, UUIDs, addresses, network data and private identifiers. The browser sends the text to your local server, which parses it in memory. It does not open a port, request an inspection ticket, persist the text or change any profile. The limit is 32 KiB, 256 nonempty lines and 512 characters per line. Mixed, repeated or unknown records can be rejected. Closing the dialog discards the input. A response supplied by a user cannot establish the identity or current condition of a connected machine.

- For GRBL 1.1 include the build identification and optionally the numerical settings. Compare configured X and Y travel, maximum spindle value and individual feed limits with a saved GRBL profile. An axis rate below the requested maximum is highlighted. Values are not inferred from model names. Physical dimensions and usable travel still need independent verification. Missing or nonzero minimum power, absent or zero maximum power or disabled or missing laser mode invalidate power assumptions.
- For grblHAL and FluidNC the offline view recognizes only the family and selected version fields. Vendor-specific settings and network configuration are excluded.
- For Marlin the only supported workflow is an existing [M115 build response](https://marlinfw.org/docs/gcode/M115.html), optionally followed by selected capability flags. The firmware build can vary in [laser mode, power units, timing and motion syntax](https://marlinfw.org/docs/features/laser_spindle.html). [M114](https://marlinfw.org/docs/gcode/M114.html) may report a projected target. [M400](https://marlinfw.org/docs/gcode/M400.html) is a planner synchronization point. Neither establishes emission state or interlock operation. An emergency parser flag is not an emergency stop. A Marlin device needs a distinct profile and adapter with verified flow control, planner and stop semantics before a connection could be considered. There is no Marlin serial transport or motion support here.

For an offline demonstration, paste this synthetic sample with no device identifiers.

```text
FIRMWARE_NAME:Marlin 2.1.2.5
Cap:ARCS:1
Cap:MOTION_MODES:0
ok
```
