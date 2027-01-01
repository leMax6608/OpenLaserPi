# Supervised GRBL control over USB

[Deutsch](../de/usb-steuerung.md) · [Qualification checklist](validation.md) · [SCULPFUN S30](grbl-esp32.md) · [API](../api/http.md#supervised-usb)

**Experimental in the 0.1.0-alpha.2 server.** Alpha 1 can inspect a controller and run simulations. The development build can issue real motion, air and laser commands. It uses the controller's existing firmware. It never flashes the machine or writes GRBL settings.

> [!WARNING]
> No physical machine has been qualified. A power switch alone cannot establish emergency stop or interlock behavior. Keep the system in simulation until a qualified local person has approved the independent protections and procedures for this exact installation.

## Connecting a saved laser

**Dashboard** and **Machine** show whether the Pi detects the saved USB adapter. No port opens when a device appears. If it is missing, verify the cable and socket. If the device changed, review the binding locally. The app will not substitute a different device.

If a saved port is missing, the administrator can choose **Search for USB ports** or wait for the list to refresh. Check the adapter at the machine. To correct a saved path, choose **Choose another port → Save port**. This creates a profile revision with only the port changed. A cable swap during review discards the selection when detected. No new controller is selected automatically and the previous local authorization does not transfer.

Check the selected device and mode. Only choose **Connect read-only** for observation or **Connect** for commissioned control when present at the machine with the motors and laser independently isolated from power. Opening USB can reset a controller. The app remembers the port and baud rate. It does not retain consent or reopen a device on its own.

| Mode shown before connecting | What to expect |
| --- | --- |
| Read only | An administrator can connect using just the saved GRBL port. No GPIO, keyboard, firmware entry or measured coordinates are needed. Keep both energy sources isolated. The controller position has an unverified origin. |
| Motion only | A matching local installation is required. The server verifies the device and controller. Establish a reference separately before positioning. Laser output is blocked. |
| Motion and laser output | The installation also needs the reviewed emission stage. Connecting never starts a job or authorizes laser output. |

**Controller details** shows the settings read when the connection opened. A read-only session can close and reuse this report for a profile review. Saving still requires explicit confirmation. Existing jobs keep their original profile. To run a short check instead, use **Machine → USB diagnostics → Check status**. Only this temporary observation ends on navigation or after 30 seconds.

Switching pages and refreshing a browser preserve a live server session while the login is valid. **Disconnect** releases the port. A missing or stale report cannot show a current position. If the connection ends unexpectedly, inspect the machine locally. See [controller diagnostics](controllers.md).

### From read-only to supervised control

Once a qualified person has verified independent protection, an administrator with a complete, personal GRBL profile can choose **Set up control** directly on the live position panel. Use the original session within five minutes of connecting. Keep the motors and laser isolated. If the panel lists Bluetooth, power or homing restrictions, open **Controller details** first.

- Under **Control method**, select direct browser control, a dedicated keyboard or isolated GPIO feedback. Direct control requires an eligible local session, homing and limits. A missing local input leaves live position visible. For a homing machine using a dedicated USB keyboard, attach it directly to the Pi. Detection never selects it. A power switch cannot confirm a local action.
- A successful check closes the status link. Enter the independently measured lower-left corner. The two ranges, when available, show what the controller limits and post-homing position allow. Never copy a limit as a measurement.
- Choose **Prepare local review**. The Pi reuses the saved readings for this motion proposal only. Changing device, login, profile or machine state invalidates the proposal. Closing the form cannot move the machine.
- Follow the [local review](#qualify-motion-with-emission-physically-disabled). After installation the ordinary **Connect** button opens control in the approved mode. It repeats identification before any action can be requested.

[See the setup view on a virtual S30](../screenshots/usb-prepare-de.png) · [Deutsch](../de/usb-steuerung.md)

## Install on the Pi

Start with a [native systemd host](../installation/linux.md) and leave the machine disconnected. Before updating, back up your data and recovery key. The current service accepts a cleanly disconnected laser profile. Older builds may require the idle simulator. From the extracted **server-ubuntu-24.04-arm** development artifact, compare the archive SHA-256 with the independently supplied digest. On a supported online host run the following in a fresh directory containing both files.

```sh
(
  set -eu
  name=openlaserpi-0.1.0-alpha.2
  sha256sum --check "$name-server.tar.gz.sha256"
  tar -xzf "$name-server.tar.gz"
  cd "$name"
  sha256sum --check --quiet SHA256SUMS
  sudo bash install.sh --install-deps --serial-control
  systemctl is-active openlaserpi
  curl -fsS http://127.0.0.1:8787/api/health
)
```

An offline install requires the `acl` system package in addition to the [usual prerequisites](../installation/offline.md). For the default loopback listener verify the host key locally, then use `ssh -N -L 8787:127.0.0.1:8787 YOUR_USER@openlaserpi.local` from your computer. Open [the local app](http://127.0.0.1:8787). Create the administrator, select simulation and complete a practice job. USB control remains disconnected.

## Review the installation

Follow the [physical validation checklist](validation.md) with a qualified local supervisor. Independently verify the enclosure, interlocks, eye protection, emergency stop, ventilation, material, fire precautions and safe starting position. A camera cannot replace the operator. Opening a port may reset the board. USB may supply power even with the machine switch off.

1. Before any USB transaction obtain separate local approval and independently isolate both motion and laser energy. Verify the selected interface and close all other senders. Never proceed with unresolved isolation or unexpected startup behavior.
2. Use **Machine → Add laser**, enter the full name or type the manufacturer and model separately. For an exact match check the label on the module before choosing **Use these details**. This only fills in product details and the optical rating. Select **Save and continue**. When USB control is enabled, the device list for an incomplete personal profile appears directly on the Machine page. Discovery does not open a port. A single eligible device can be selected with **Use this port** for a blank port field. Duplicate identifiers and unsupported adapters have separate explanations. Choose the exact device and documented baud rate. A saved stable path can be preselected. Check its identity again. After changing devices, switching tabs or reconnecting, confirm isolation again. Use **Rescan devices** if the list expires. **Read controller** already includes the status check. **Test USB status (?)** is an optional smaller request that closes the port after one status. Recheck the device and isolation before each read. A unique matching by-id entry can remain selected after a status test. Each read requires separate consent. Compare the readback to the board, firmware, limits, reference, distances, power scale, feed rates and accessories. **Controller settings** includes axis feed limits and any reported full-scale value. Enter your own measurements. An unfinished XY profile can carry user-entered dimensions into review, even from an unsaved edit. Check them again. A known origin, controller settings or enabled equipment keep the full read on the copy-only path. Each field shows the tighter of the applicable limits. The link above the buttons takes you to the next incomplete field, including hidden details. It never accepts a check. Choose **Complete this profile** or **Save as copy**. Both leave USB disconnected. The [S30 notes](grbl-esp32.md) explain why travel reported by firmware can differ from usable space.
3. **Set up USB control** requires a measured lower-left corner in machine coordinates. Under **Control method** choose [direct browser control](#direct-browser-control), a dedicated keyboard physically attached to the Pi or professionally designed isolated guard feedback. The first two require verified XY homing and switches. A machine without homing needs a separately sensed XY fixture at machine zero. Never assume a datum or bypass an interlock.
4. The keyboard only verifies a local action. It cannot detect a cover, laser state or emergency stop. Never type passwords on this device. The service receives temporary read access to that specific keyboard. For isolated GPIO feedback enter the chip, label and individual line offsets from the reviewed wiring. Duplicate offsets are rejected. See the [input contract](../architecture/0004-local-enable.md) and [schema](../api/schemas/installation-v1.schema.json).

### Working without a keyboard

With only the machine power switch, use **Connect read-only** in the read-only panel. This requires the isolation described above. **Open Studio** keeps the live session on the server. If a previously registered keyboard is unavailable, an administrator can use **Connect read-only** on Dashboard or Machine. Disconnect before switching modes. Plugging in a keyboard never promotes a live session to control.

On a new XY homing setup without a keyboard, eligible administrators can choose direct browser control immediately. Profile input flags alone do not select GPIO. For wired feedback, open the additional inputs and select GPIO under **Control method**. The GPIO option requires verified independent protection, physical feedback contacts, a local confirmation button and installation approval on the Pi. The browser requests operations and can request **Stop** directly. A software stop cannot confirm that motion or emission has stopped. A manual power switch supplies no status to the Pi.

### Direct browser control

Under **Machine → Set up USB control → Control directly in the browser**, an administrator can configure supervised operation without F8 or GPIO. All operators and administrators can then use their own sign-in from any local browser. There is no separate device or account pairing. It requires a verified XY homing setup with limits, a direct local network connection and a password or trusted browser account. Name-only accounts, API tokens, forwarded requests and configured proxy origins cannot use it. If the keyboard list is visible, choose direct browser control under **Control method**.

Use this only where the machine independently enforces the required protections. The Pi has no safety feedback or physical presence check in this mode. Keep the tablet attended and the network isolated. Plain HTTP exposes credentials to interception. Exclude remote access and use protected transport.

An administrator must review the specific installation in each of the two stages below. The motion test and output-off frame still apply. During operation, inspect the displayed checks and program. The final action button acknowledges the checks and issues the command immediately. No separate button or keyboard is needed. A completed job never starts another one.

To switch browsers, wait for the machine to be idle, disconnect USB and sign in as an operator or administrator on the new device. Connect again and establish the reference. This needs no further installation review. A second session cannot inherit the open connection or a pending action. If a tablet is lost, isolate the machine and revoke the local record using the [local access procedure](#local-access-lifecycle). Existing keyboard and GPIO installations keep their input requirements. Older development builds with a browser or account fingerprint require a fresh setup.

### Optional dedicated keyboard

If the input form is collapsed, choose **More input options**. The setup form displays the range calculated from the measured corner and profile size. Compare both ends of each axis to the machine. Use **Control method** to choose a dedicated keyboard connected to the Pi and choose **Refresh USB keyboards** in the form. It lists local inputs without sending a serial command. The measured corner stays in the dialog. Select the device and review the physical checks again. Changes to the active configuration require reopening the form.

## Qualify motion with emission physically disabled

Select **Motion only** and **Check setup** or **Prepare local review** when using existing readings. Within 15 minutes a local administrator must review the exact command, device and configuration on the Pi. Decline any discrepancy. The server cannot install its own authorization. Opening USB after enrollment performs fresh checks. Boot, discovery and reconnect never schedule motion.

The Pi shows a short review. Type `?` for the complete settings before deciding. If using a dedicated keyboard, press and release F8 on that keyboard within 30 seconds when requested. Esc cancels. The helper checks the same Linux input node before granting temporary read access. An SSH keystroke or the text “F8” cannot pass the test. The event is discarded before the server may open USB.

Leave the review page open. **Copy command** selects the text if direct copying is unavailable. The page checks for the exact local installation. It also offers a manual refresh. A matching installation returns to the **Connect** button with its reviewed mode. Nothing has connected yet. Verify the profile, stage, isolation and actual hardware again before opening a link.

An authorized motion test requires a separate on-site procedure with the emission source independently isolated throughout. Check the reference, directions, actual travel, fixture clearances, work zero and output-off frame. On keyboard or GPIO installations inspect each request, press and release F8 on the designated keyboard or use the verified local button, then confirm the reviewed action in the session that opened the connection. A local press expires after 15 seconds and cannot initiate movement on its own.

### If an identification query fails

Check **Machine → Last controller query** in an operator or administrator session. For an unexpected reply during connection or the identity recheck before motion, this section reports the failed step, format and baud rate. **Diagnostic details → Save USB report** exports only classified fields and counts. Keep the system physically isolated during fault review. The information is temporary. Acknowledging a fault clears it and leaves the link closed. No check can confirm a stop on an unresponsive link.

## Supervised jobs

A completed isolated frame is only one prerequisite. Independently verify all protective functions and fault responses and obtain a new qualification decision before considering laser output. Disconnect while confirmed idle, isolate the machine again, and require a second local review for the same installation. The form shows the tested lower-left corner and local input from the motion record for comparison. No retyping is needed. To change either, repeat motion qualification. Changing a profile or recovering from a fault also requires renewed motion qualification.

Use [Studio](../getting-started/studio.md) or an [accepted exported program](../configuration/gcode.md). Verify material settings and clearance, then review the entire program. Review each frame, start and authorized normal resume separately. Direct browser control sends the reviewed operation with the final button. Keyboard and GPIO installations also need a fresh local confirmation. A job never starts the next queued file. Remain physically present throughout.

**Review start** and **Review frame** open the operation review. Compare the job name, material, size and peak PWM with the workpiece. For a frame, check the approach and the zero output target. Confirm presence, the work area and protections here, then use the enrolled method and the final button. Leaving the tab or navigating to another view, including with Back, dismisses a pending request. Returning requires a fresh review. Navigation cannot stop a submitted operation.

![Local start request using a virtual USB fixture](../screenshots/usb-review.png)

**Treat a fault as an unknown physical state.** Use independent emergency protection and the approved local response procedure. Esc on the dedicated keyboard or a software abort only requests a stop. A disconnected machine can still move or emit. After independent isolation, inspect the cause, source line and USB log before acknowledging the fault. Recovery never unlocks the controller or resumes a job.

## Local access lifecycle

For the keyboard method, after a reboot or keyboard reconnection, review the exact device with the machine isolated and the control connection closed. A local administrator can renew temporary read permission with `sudo /opt/openlaserpi/current/deployment/raspberry-pi/usb_setup.py key`. Use the same physical F8 check when prompted. Dashboard and Machine check for the assigned device and renewed access automatically. They never reconnect or issue controller commands in response. Never add the service to the system input group. Revoke the configuration with `sudo /opt/openlaserpi/current/deployment/raspberry-pi/usb_setup.py remove` after closing the connection and isolating the machine. Backups exclude local hardware authority.

An older development record containing an account or browser identifier cannot authorize control. Close USB and isolate the machine. On the Pi, use the removal command above, review the warning and enter `REMOVE` only for the obsolete record. Repeat both setup stages. Unrecognized or damaged files stay blocked and require local inspection.
