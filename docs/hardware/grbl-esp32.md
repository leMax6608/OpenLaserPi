# SCULPFUN S30 and Grbl_Esp32

**Experimental USB support.** The protocol tests use a private virtual serial port. No S30, physical switch, optical output or firmware image has been tested. Check the installed board, module and firmware as part of the [physical validation record](validation.md). Do not flash a controller or change its settings to match this page.

## Save a connection first

After a successful survey, an incomplete custom profile can store the USB path, baud rate and firmware using **Save USB connection**. This option appears when those values would change. Existing measurements stay intact. The survey can report multiple control restrictions in `controlIssues` alongside the configured radio mode. Record the displayed field names and values when reporting a compatibility problem. A configured radio mode alone does not establish an active session.

Saving does not write controller settings, enable motion or establish a live connection. Enrollment and control still require exclusive access, supported power and homing settings and independent local qualification.

## Check a saved controller

For an isolated controller, [Connect in read-only mode](usb-control.md#connecting-a-saved-laser) keeps the port open and shows any detected Bluetooth or PWM conflicts above **Controller details**. The details come from the original identification transaction. **Disconnect and complete profile** reuses them after rechecking the device list. Sharing or updating a profile never changes firmware settings.

For a complete custom profile with a unique USB adapter and no local installation, an administrator can use **Machine → USB diagnostics → Check controller** after physically isolating both the laser and motors. The button confirms presence and isolation for one read. Opening USB can reset the controller. No keyboard, GPIO mapping, coordinate entry or profile duplication is required for this check.

The port closes after the check. **Review a profile copy** reuses the measured values without reading the controller again. Saving a copy still requires a fresh device list and manual review. **Check status** is a separate, temporary observation. For a locally commissioned machine **Connect** opens a control session in the displayed mode. The [supervised control guide](usb-control.md) covers the separate checks for motion and laser output.

A blocked review presents radio and power conflicts together. **Save controller report** exports a [restricted JSON snapshot](../api/http.md#controller-failures-and-the-usb-log). The reported and supported values are diagnostic information. Have a qualified person check the actual board, driver and module before making any changes. OpenLaserPi never writes these settings.

[Mobile example with a simulated S30 and deliberately conflicting settings](../screenshots/controller-check-de.png)

## Three different measurements

1. SCULPFUN gives a working area of approximately **380 × 385 mm** for the [standard S30 5 W](https://www.sculpfun.com/products/sculpfun-s30-laser-engraver-machine-5w).
2. The public [SculpFun machine definition](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/Machines/SculpFun.h#L18-L48) has default travel settings of **400 × 410 mm**. The settings actually reported by any specific board can be different.
3. **Your usable area** depends on the frame, module, switches, fixtures and coordinate system. Verify this area independently. Leave room for clamps and protective equipment.

On an isolated, approved installation with USB control enabled, **Machine** shows device selection when a custom profile has no saved port. For an incomplete profile with a detected port, open **Read USB profile** for a one-time survey. Choose **Read controller** after confirming isolation. The report shows the controller data separately from the label and the measured area. The measured fields start empty. A profile for a standard frame requires dimensions within both the reported limits and the selected frame. Other frames require their own documented measurements. Complete a new custom profile in place or save a separate copy. Either choice leaves the machine disconnected.

![German profile review on a virtual USB device showing different controller and standard-frame dimensions](../screenshots/usb-survey-de.png)

*Example from the browser test. The numbers entered in the form belong to the virtual test.*

## Identification and power

The following observations apply to one published source revision, `3275a7a`. A version string alone cannot identify the hardware or prove its behavior.

- [Config.h](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/Config.h#L49-L106), [Grbl.h](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/Grbl.h#L89-L96) and [Report.cpp](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/Report.cpp#L524-L582) describe a compatibility build which can look like stock GRBL. Only the exact `[VER:1.1h.20220925:]` and `[OPT:V,15,128]` pair selects the extra queries. The source specifies 115200 baud. Check the board manual before connecting.
- In this build, [the laser driver](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/Spindles/Laser.cpp#L68-L89) uses **Laser/FullPower** as the maximum S value. [The PWM driver](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/Spindles/PWMSpindle.cpp#L122-L156) clamps to that maximum. The [settings definitions](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/SettingsDefinitions.cpp#L340-L378) expose it separately from `$30`. OpenLaserPi requires both maxima to agree, `$31` to be zero, laser mode, a laser driver and the reviewed non-inverted PWM configuration. A mismatch stops setup. A requested PWM percentage cannot establish optical power or material suitability.
- This driver has no direction pin. Its [status query](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/Spindles/PWMSpindle.cpp#L185-L193) can report the `S` accessory for nonzero PWM under M4. The USB worker distinguishes that case from stock GRBL's `C`. Neither case authorizes M3. The [coolant state](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/CoolantControl.cpp#L101-L125) reports a command state. It cannot confirm airflow.
- The [named query parser](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/ProcessSettings.cpp#L507-L534) treats a [bracketed key without a payload](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/ProcessSettings.cpp#L576-L608) as a read. Only the fixed [list in the adapter](../../backend/openlaserpi/controllers/esp32.py) is used. It covers the radio mode, spindle type, laser scale, PWM, XY references, homing sequence, squaring and pump. No caller-supplied key, assignment, network credentials or bulk configuration dump is accepted. [Radio mode](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/WebUI/WebSettings.cpp#L68-L83) and runtime state are checked as described below. The operator must exclude other senders.
- For homing, the driver checks the [configured cycles](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/SettingsDefinitions.cpp#L379-L427), [direction and reference](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/Limits.cpp#L238-L252) and [firmware travel limits](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/Limits.cpp#L385-L405). Only XY together or separate X and Y cycles are supported. It compares the final machine position with the calculated position after pull-off. Confirm switches are physically fitted and functional. The manufacturer's [software guide](https://www.sculpfun.com/blogs/blog/setting-up-the-software) discusses machines with homing disabled. No reference is inferred from a fresh zero readout.

### Radio mode and runtime state

`Radio/Mode` describes a configured interface. With Bluetooth configured, OpenLaserPi asks for the [runtime state](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/WebUI/WebSettings.cpp#L848-L865) using a fixed, payload-free query. The [Bluetooth check](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/WebUI/BTConfig.cpp#L139-L141) reports whether Bluetooth started. It cannot count clients.

- `NONE` retains the existing no-radio configuration path.
- `BT` requires exactly one `OFF` reply followed by acknowledgement during local enrollment, session opening and each operation verification. The setting and reply are bound to the reviewed configuration. A rejected query cannot establish an off state.
- Active or unverified Bluetooth, STA and AP prevent control. The Pi network is independent. Read-only diagnostics never change the radio. With a matching build, compatible configuration and BT reporting ON, explicit USB enrollment and opening a control session send the fixed [runtime radio stop](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/WebUI/WebSettings.cpp#L902-L945) once. This can disconnect wireless clients. No persistent setting is written. The driver requires the shutdown message and acknowledgement, re-identifies the controller and requires OFF with unchanged settings, position and origin. It never tries to silence a reactivated radio during an operation. Keep other senders disconnected and account for the configured radio mode returning after a reset.

This is a point-in-time check. Independent physical protection, local approval, reference checks and all power checks remain mandatory. The Bluetooth branch has only been exercised on virtual serial devices.

### Power mismatches

The adapter accepts exactly 1000 or 3000 Hz on the recognized build. The [firmware PWM driver](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/Spindles/PWMSpindle.cpp#L91-L116) derives timer precision from frequency. The exact reading remains part of the installation digest. Changing between these frequencies requires a new review. Protocol compatibility does not qualify optical output.

The survey includes the exact reported fields and the corresponding driver values in `powerTargets` for mismatched spindle and PWM settings. Compare them with the installed module and board documentation before qualification. The S scale alone cannot establish PWM frequency, polarity or the off level. The application does not write these settings. Never copy a target value into a controller solely to pass this check.

### USB startup

The ESP32 ROM can emit a segment alignment line between two load records during boot. See an [ESP32 boot transcript](https://github.com/espressif/arduino-esp32/issues/3510). OpenLaserPi recognizes this narrow sequence only during port opening, before a GRBL greeting. A status report and firmware checks remain separate. Compare [CNCjs startup and status handling](https://github.com/cncjs/cncjs/blob/master/src/server/controllers/Grbl/GrblController.js#L546-L560). No reset, alarm unlock or firmware write is sent to establish communication.

A greeting error report can include the last recognized ROM phase and the complete failing line length. Byte counts include any following bytes already buffered. Reports omit serial text. Counts alone cannot identify a controller, board or firmware revision.

### Optional pump setting

The [Air setting](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/SettingsDefinitions.cpp) is present in the published source. Installed variants can reject this query. Only during profile discovery, an exact [invalid statement response](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/Error.h) (error 3) before any value for this specific query permits continuing without pump support. No default duty is inferred. Other queries remain mandatory. A pump may still be physically present.

Profiles without automatic air assist omit this query during local enrollment and subsequent verification. Older local records including the pump value may require fresh review because the settings digest changes. Profiles using automatic air assist still require a valid pump reading. Never run a process that requires airflow without independently verifying the equipment.

### Reading a failed identification

A failed `$I` check can now report the specific incompatibility. Check for a single version entry, a consistent controller family, and readable build options with suitable buffer sizes. In the [upstream GRBL reporter](https://github.com/gnea/grbl/blob/master/grbl/report.c), `V` denotes variable spindle output. The [manufacturer reporter](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/Report.cpp#L524-L581) also has a branch that can add machine and network information. A different ESP32 build reply stops identification before settings queries. The diagnostic export can carry an allow-listed `identityIssue` code, but no build string or board identifiers.

### Isolated status check

[Startup](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/Grbl.cpp#L30-L43) can print version and SDK information, followed by an optional [machine label](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/Report.cpp#L825-L827), outside the compatibility build. The isolated status test recognizes this narrow sequence for the 1.1h 20220925 build only before a matching [greeting](https://github.com/Sculpfun-design/S30-Series-Software-Firmware/blob/3275a7a939b59818e2109ca3b9a32032b5d30a85/Grbl_Esp32/src/Report.cpp#L301-L303). A second greeting, partial sequence or unknown line stops the check. Only the single [GRBL real-time status request](https://github.com/gnea/grbl/wiki/Grbl-v1.1-Interface) may follow. Full identification, enrollment and control retain their own stricter startup policy. A successful response does not imply support for that build.

## Evidence and limits

The [serial tests](https://github.com/leMax6608/OpenLaserPi/blob/main/tests/integration/test_usb_worker.py) cover exact query ordering, wrong and missing responses, changed settings, power scale, reference position, status accessories, flow control and an end-of-program response. The [browser tests](https://github.com/leMax6608/OpenLaserPi/blob/main/frontend/tests/e2e/usb.spec.ts) compare dimensions and run a two-stage virtual S30 workflow using a personal material in Studio. These are models of documented behavior. Record a conflicting real reply as an incompatibility and stop. Never relax a check on a running machine.

Continue with the [local authorization design](../architecture/0004-local-enable.md) and [independent protection review](validation.md#3-independent-protection-review).
