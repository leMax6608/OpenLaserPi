# Troubleshooting

If there is any uncertainty about an actual controller, follow independent local emergency and isolation procedures. A disconnected browser, dark camera image, lost USB link or previous status report says nothing conclusive about emitted light or motion. Keep the system isolated until a qualified person resolves the cause.

## I cannot reach setup

1. On the host run `systemctl status openlaserpi --no-pager` and `curl -fsS http://127.0.0.1:8787/api/health`. A response proves HTTP availability only. Read `sudo journalctl -u openlaserpi -n 80 --no-pager` locally for service errors.
2. Enter the host IP instead of its .local name. Check Wi-Fi client isolation, address, SSH port and the target's local display. Discovery lists systems advertising SSH by mDNS. A Pi can be reachable without advertising this service.
3. For a loopback installation, keep the desktop Setup tunnel open or run `ssh -N -L 8787:127.0.0.1:8787 YOUR_USER@PI_IP` after verifying the SSH host key. Open [the forwarded address](http://127.0.0.1:8787). If the local port is busy, change **only the first** 8787 in the forward and use that port in the browser.
4. For a first LAN install, retrieve the one-time pairing code on the Pi with `sudo cat /var/lib/openlaserpi/private/setup-code`. Docker has [different pairing instructions](../installation/linux.md#optional-docker). A missing code after setup is normal. Do not copy it into an issue.

A changed SSH fingerprint requires independent verification on the host. A reinstalled operating system can generate new keys, and an unexpected system can answer at an old IP. Disconnect, confirm the device and compare the entire host fingerprint on a trusted console. Do not accept an unexplained change or disable checking. If a valid key is refused, check the selected user, public key installation, private key format, passphrase and SFTP availability. See [desktop setup and recovery](../installation/setup.md).

## I can open the page but data is stale

- Leave the running job under local supervision. Browser refreshes and sign-ins do not restart a job. Open the same origin in a second tab to check whether the session expired. Restore connectivity and inspect **Jobs** before sending any command.
- A reverse proxy must preserve the application's security headers and forward WebSocket upgrades for `/api/events`. Match the exact public scheme, hostname and port with `OLP_ORIGIN`. Use HTTPS with `OLP_SECURE=1`. A secure cookie will not work on ordinary LAN HTTP.
- After an update, close obsolete tabs and reopen the same URL. Keep the server clock synchronized. A disabled account, password reset or changed role invalidates old credentials. Ask another local administrator to check your role. Do not edit the database to bypass authentication.

## A file or project did not open

- Check the [file contract](../getting-started/studio.md#file-support-and-boundaries) and [program subset](../configuration/gcode.md). For drawings, convert text to outlines and remove unsupported references at the source. Keep a copy of the original. Re-export a plain, supported file and compare dimensions and paths.
- Use **Projects** for a versioned design and **Files** for a compiled job. A drawing needs a process assignment and G-code generation. PDF conversion requires the packaged server and a modern browser. If a page cannot be rendered correctly, export a supported raster from the trusted source.
- Check **System** storage, upload size and per-installation limits. Remove unused files and camera captures only after backup. History can reference the same bytes. Deleting a file listing may not free its content.
- If someone edited a project concurrently, preserve your changes in a new copy. Compare the latest server revision before editing again.

## A job cannot start

| Symptom | Check |
| --- | --- |
| Controls disabled | Sign in as an operator or administrator. Confirm a fresh idle simulator and a valid profile. USB control requires [independent local qualification](../hardware/usb-control.md), the owning session, a current reference and a fresh local confirmation. A profile alone cannot authorize it. |
| Preflight failed | Inspect the line and error, declared units, G54 origin, arcs, feed and power scale. Compare machine-space bounds. Never delete protective commands to make an export pass. |
| Approval expired | Open a fresh preflight in the same authenticated session. A frame trace consumes an approval. A changed pose, profile, origin, fault or restart invalidates it. |
| Simulation paused | Review the situation. Only a normal pause permits an explicit authorized resume. Abort if uncertain. |
| Alarm, reset or interrupted job | Identify the fault, clear its cause, recover the simulator explicitly and check the last state in history. Make a new copy to repeat a job. Revalidate it from the current origin. There is no resume after interruption. |
| Preset conflict | Compare operation, machine, controller, module, feed and air capabilities. Select another preset or edit a copy. Inspect object overrides as well as layers. |

## A peripheral is unavailable

A readable one-shot status can still lack the machine position or the paired feed and spindle fields required by the control adapter. In **Read USB profile**, check any reported GRBL setting numbers against the documentation for your exact board and the saved profile. A conflict with the profile is different from an unreadable serial response. Do not copy example values to a controller. If the device list fails temporarily, retry the list in place. If the inventory changed, go back and verify the adapter before any new read.

- **USB** · Enumeration does not open a port. Use the [read-only inspection procedure](../hardware/controllers.md#diagnostic-transaction) only with explicit local approval, independent isolation and verified startup behavior. When the OS reports an acquisition error the interface distinguishes a busy port, missing permissions and a missing adapter. [PySerial on POSIX](https://github.com/pyserial/pyserial/blob/v3.5/serial/serialposix.py#L288-L354) preserves the OS error number on open and exclusive-lock failures. Only release a previous owner such as CNCjs after confirming the installation is safe. For permission errors check the service account and its serial group. Do not grant public access to the device. If a port disappeared, confirm the local connection and rescan. Never grant broad device access or run the server as root.
- **Camera** · Check the capture program and device permissions, local IP, format, stale time and resource limits. Reduce resolution and frame rate. Recalibrate after any mounting change. See [camera setup](../integrations/cameras.md).
- **MQTT** · Check the broker's trusted certificate, credentials, ACL, discovery prefix and distinct device ID. Missing data can mean the broker or device is offline. Retained discovery is configuration. Use the availability topic as well. See [MQTT](../integrations/mqtt.md).

## Maintenance and reporting

Resolve uncertain conditions locally before maintenance. Restore an idle simulator and collect a backup plus the separate key before an upgrade. For a failed install or restore follow [rollback](../installation/linux.md#administration-and-rollback) and [disaster recovery](../installation/recovery.md).

In **System**, export diagnostics, inspect the contents and remove any private details. Include version, OS, CPU architecture, browser and a minimal safe simulator reproduction when [requesting help](../../SUPPORT.md). Keep full logs, personal files and credentials private.
