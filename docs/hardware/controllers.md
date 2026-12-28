# Controller boundary

| Target | Implemented | Evidence |
| --- | --- | --- |
| OpenLaserPi Virtual 400 | Simulated XY, configurable supplemental Z or A jogging, feed, commanded PWM, air, alarms, jobs | Python and Chromium |
| GRBL 1.1 | Diagnostic serial subset, status, build, whitelisted settings, modal report | Software tests with a real PySerial port on a PTY |
| grblHAL | Experimental extended-axis status and family identification | Parser fixtures only |
| FluidNC | Experimental family identification and compatible status subset, no network configuration dump | Parser fixtures only |
| Marlin and other firmware | No transport or control support | Requires a separately documented machine and dialect |
| SCULPFUN S30 family | Unconfigured GRBL profile, physical operation locked | No physical tests |

Discovery enumerates USB ports and resolves persistent Linux by-id links. No port opens without an administrator choosing a physical profile and confirming isolation on a server with diagnostics enabled. The adapter limits output to status, build and read-only reports, stops on unexpected state and closes after inspection. Opening a port can still pulse DTR or RTS and reset a controller. Board startup scripts can be hazardous. Keep emission and motor power independently isolated. Captured position units depend on the reporting configuration. A snapshot is never a live connection.

For the simulator, one line is outstanding. Acceptance, planner execution and the final dwell fence plus an idle report are distinct. Feed hold affects the simulation only. Flush and reset do not prove physical motion has stopped. No real recovery, unlock, homing, firmware write or laser emission command path is enabled.

## Sources

- [GRBL 1.1 interface and synchronization](https://github.com/gnea/grbl/wiki/Grbl-v1.1-Interface)
- [GRBL real-time commands](https://github.com/gnea/grbl/wiki/Grbl-v1.1-Commands) and [laser mode](https://github.com/gnea/grbl/wiki/Grbl-v1.1-Laser-Mode)
- [pySerial port opening and control-line notes](https://pyserial.readthedocs.io/en/latest/pyserial_api.html)
- [grblHAL system commands](https://github.com/grblHAL/grblhal_docs/blob/main/content/markdown/04-Reference/01-system-commands-reference.md) and [FluidNC documentation](https://wiki.fluidnc.com/)
- [SCULPFUN S30 5 W](https://www.sculpfun.com/products/sculpfun-s30-laser-engraver-machine-5w) and [S30 Pro Max](https://www.sculpfun.com/collections/standard-frame/products/sculpfun-s30-pro-max-laser-engraver-machine) describe different modules and possible frames. The marketed bed is not a measured safe envelope.
