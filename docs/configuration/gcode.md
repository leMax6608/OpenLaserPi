# Program contract · version 1

Use ASCII .gcode, .gc or .nc, up to 79 command bytes per line after removing spaces and comments. The default upload cap is 8 MiB. Source lines are limited to 4096 characters and programs to 250,000 blocks, 500,000 source lines and seven days of ideal linear-feed time. Use at most 12 digits per number, including up to nine after the decimal point. Semicolon and simple parenthesis comments are supported. Preserve an unaltered copy of your export.

- Declare G20 or G21, G90 or G91 and an explicit initial motion. X and Y are supported. G17, G40, G54, G91.1, G94 and integer N labels are understood. Only the current known G54 offset is applied. Machine coordinates are checked after transforming from work coordinates. Other offsets, G53, G92, work-coordinate writes, firmware commands and unknown words fail validation.
- G0 runs at the profile's rapid-feed limit with output suppressed. G1, G2, G3 require a positive feed within the profile limit. Incremental I/J and signed R arcs use the XY plane. Arc extrema are checked independently of preview sampling. A radius mismatch over 0.001 mm fails. An angularly ambiguous arc with distinct endpoints fails. Full circles need an explicit X or Y endpoint coincident with the start and incremental center offsets. The [GRBL 1.1h test](../development/firmware.md) reproduces error 26 when both axis words are missing. No helical motion.
- Use S in the controller's numeric range. M3 and M4 are recognized as simulated laser-mode commands. M5 disables output. Following the [GRBL laser mode documentation](https://github.com/gnea/grbl/wiki/Grbl-v1.1-Laser-Mode), the importer refuses nonzero M3 when the cutting mode is unknown or a cutting block would leave the head stationary. This includes a change of power without motion. An explicitly active G0 suppresses output. The check is conservative. It cannot model an actual planner stopping between segments. Studio generates M4. The display is a commanded setpoint. It cannot measure light or model actual M4 acceleration compensation. G4 P is accepted for positive dwell up to 60 seconds only with the spindle disabled.
- M8 requires air capability. M9 disables it. Finish with emission and air off. M2/M30 are optional and final. No program, setup, profile or console can authorize physical actuation.

## Additional limits on supervised USB jobs

The broader command set above describes simulation. [Supervised USB](../hardware/usb-control.md) requires absolute millimetre XY lines, G54, supported modal words and G0 or G1. G2, G3, incremental motion, inch programs, M3, configuration writes and raw commands are refused. M4 power requires a real G1 displacement of at least one configured full step on an axis. Use integral S words and at most four decimal places and eight digits in numeric words. A dwell is limited to one second with emission off. Feed is capped by the slower axis.

Imported files are never rewritten to satisfy these checks. A Studio simulation export remains ineligible on hardware. Reopen its editable project and review a copy for the actual machine. Confirm limits, the work offset and independent physical protection before any approved test.

## Preview and history

The preview shows dashed travel, solid processing, a separate bounding box, work origin cross and current position. Use the fit and zoom buttons, drag to pan, or focus the canvas and use the arrow keys, +, − and 0. Long previews sample up to 12,000 segments. Validation traverses every block. Duration excludes acceleration, streaming overhead and setup.

The file hash, machine/profile snapshot, operator and processing data remain associated with the job. A two-minute one-use approval covers a single frame trace or start. An origin or state change invalidates it. A new copy in the queue requires another check. Queue order never causes movement.

The simulation commits running counts to storage at most once per 30 seconds, plus pause, resume and terminal transitions. An interrupted run may have advanced beyond the last stored count. Counts serve diagnosis only. Progress during a live run measures executed blocks and is truncated below 100% until the final explicit checks. Neither an acknowledgement nor an estimate is proof of completion. Repeating an earlier job reuses its immutable content with a new start pose.
