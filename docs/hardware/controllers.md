# Controller boundary

| Target | Implemented | Evidence |
| --- | --- | --- |
| OpenLaserPi Virtual 400 | Simulated XY, configurable supplemental Z or A jogging, feed, commanded PWM, air, alarms, jobs | Python and Chromium |
| GRBL 1.1 | Diagnostic serial subset, status, build, whitelisted settings, modal report | Software tests with a real PySerial port on a PTY |
| grblHAL | Experimental extended-axis status and family identification | Parser fixtures only |
| FluidNC | Experimental family identification and compatible status subset, no network configuration dump | Parser fixtures only |
| Marlin | Offline build report only. No transport or control support. | Synthetic M115 fixtures |
| SCULPFUN S30 family | Unconfigured GRBL profile, physical operation locked | No physical tests |

Discovery enumerates USB ports and resolves persistent Linux by-id links. No port opens without an administrator choosing a physical profile and confirming isolation on a server with diagnostics enabled. The adapter limits output to status, build and read-only reports, stops on unexpected state and closes after inspection. Opening a port can still pulse DTR or RTS and reset a controller. Board startup scripts can be hazardous. Keep emission and motor power independently isolated. Captured position units depend on the reporting configuration. A snapshot is never a live connection.

For the simulator, one line is outstanding. Acceptance, planner execution and the final dwell fence plus an idle report are distinct. Feed hold affects the simulation only. Flush and reset do not prove physical motion has stopped. No real recovery, unlock, homing, firmware write or laser emission command path is enabled.

## Sources

- [GRBL 1.1 interface and synchronization](https://github.com/gnea/grbl/wiki/Grbl-v1.1-Interface)
- [GRBL real-time commands](https://github.com/gnea/grbl/wiki/Grbl-v1.1-Commands) and [laser mode](https://github.com/gnea/grbl/wiki/Grbl-v1.1-Laser-Mode)
- [pySerial port opening and control-line notes](https://pyserial.readthedocs.io/en/latest/pyserial_api.html)
- [grblHAL system commands](https://github.com/grblHAL/grblhal_docs/blob/main/content/markdown/04-Reference/01-system-commands-reference.md) and [FluidNC documentation](https://wiki.fluidnc.com/)
- [SCULPFUN S30 5 W](https://www.sculpfun.com/products/sculpfun-s30-laser-engraver-machine-5w) and [S30 Pro Max](https://www.sculpfun.com/collections/standard-frame/products/sculpfun-s30-pro-max-laser-engraver-machine) describe different modules and possible frames. The marketed bed is not a measured safe envelope.

## Diagnostic transaction

Enabling the host option only makes read-only inspection available. Start with **Settings → Connection setup** or return to **Machine** from an already selected physical profile. A saved profile copy selects its device by the listed by-id path where possible. Manually entered paths must also match a current USB enumeration. An arbitrary path, TCP URL or pipe is never opened.

An administrator session can request `GET /api/machine/ports?epoch=<selection epoch>`. Enumeration does not open a port. A matching, disconnected selection can yield a single-use ticket valid for at most 120 seconds. Check the controller identity, connected cable, firmware family and baud rate locally before confirming independent physical isolation. Treat missing and duplicated USB serial numbers as ambiguous. USB descriptor matching cannot establish a trusted safety boundary.

The UI sends the ticket and the isolation acknowledgement to `POST /api/machine/inspect`. No client-provided path or raw query is accepted. Re-selection, a new session, expiry, a changed USB descriptor or another inspection invalidates the review. The pending I/O task retains ownership even if the request disappears. The adapter stops querying after a fault, unexpected reset, active pins, nonzero reported feed or spindle speed, or reported accessory activity. A response timeout is an unknown condition. A successful response is a historical snapshot. Verify the values against the actual installation. It never writes a setting or promotes a profile to verified.

Only a qualified, physically present operator can determine that the equipment is isolated. If there is any uncertainty, leave the port closed and use the simulator.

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
