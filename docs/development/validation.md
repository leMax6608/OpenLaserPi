# Compatibility and test results

**Hardware status.** Alpha 1 is limited to simulation and diagnosis. The development build can issue physical commands on a locally reviewed installation. No laser has been qualified. The [hardware checklist](../hardware/validation.md) describes the work required before any machine can be qualified.

## USB setup · 2027-01-01

- Private PTY tests cover volatile S30 radio shutdown at enrollment and connection, a fresh OFF report, rejected and ineffective commands, passive surveys and an unexpected return to ON before an action.

- S30 protocol regression on private PTYs covers 1 and 3 kHz PWM, rejection of adjacent values, changed frequency after review and renewed Bluetooth activity before motion. No physical motion or emission tested.

- Browser tests with a private PTY cover first setup without a keyboard even when all three protection flags are present. Verify that GPIO fields require an explicit choice on XY homing profiles, and that blocked browser sessions cannot submit a proposal. No physical hardware tested.

## Workshop tools and browser workflows · 2026-12-31

[Workflows](../getting-started/workshop.md) · [API](../api/http.md) · [USB setup](../hardware/usb-control.md) · [Recovery](../installation/recovery.md)

| Environment | Result |
| --- | --- |
| macOS arm64, Python 3.12.16 | 1,797 tests passed, including 130 desktop tests. A follow-up run of 39 camera and MQTT cases included two additional TLS cases. The Linux header test ran in the separate ARM64 guest. |
| Debian Linux 6.12.117 arm64, Python 3.12.16 | All 1,670 non-desktop tests passed across the full run and a nine-case rerun after provisioning the guest shell utilities, installed package path and temporary storage. Isolated RAM disk, loopback, private pseudo-terminals and GCC 14.2.0. |
| Web client | 333 unit tests passed in 45 files. All 230 Chromium scenarios passed across the suite and focused reruns. Follow-up Firefox and WebKit checks included desktop Studio, CSV correction and material comparison. These compatibility checks do not claim a full pass in those engines. |
| GRBL 1.1h in the AVR emulator | 10 scenarios passed. The frame finished with zero PWM. All serial links were virtual. |
| Desktop Setup | Verified German and English summaries for 12 package and dependency choices, readable paths and exact copied values. Exercised the image flow with fixtures. The local Apple silicon developer build passed its offline self-test with the bundled server. |
| Packaging | Checked 286 server paths, nine exchange schemas and the frontend build from an isolated checkout with an offline, locked dependency installation. |

### Data and recovery

- Upgraded a disposable schema 9 installation from `ad266c1737bf` containing a project, program, job, personal favorite and backup. The old program retained its archived design. It acquired no inferred project link. New exports retained the exact project revision after a numeric default round trip.
- Added tags and a material observation in schema 10. Restored the pre-migration archive, then the automatically created rescue archive. Verified the recovered records, SQLite integrity and foreign keys. A separate test checks that an edit during export prevents a stale association.
- Tested conflict resolution for multiple file moves and repeated the checks inside the write transaction. Tested private preset visibility, camera references, filtered history, release notes with missing fields and the invalidation of backup status after local file changes.

### Interaction and performance

- Exercised German and English workflows for direct review, motion-only previews, table import, material comparisons, camera alignment and USB diagnostics. The table fixture kept leading zeroes and generated independent raster settings. A grid search independently checked empty rectangle areas.
- Verified late, missing and truncated first-run responses, pending reconnects and changed sessions. Checks included a separate read-only observer, an explicitly configured operator and two browsers competing for one simulated USB connection. A missed input deadline stopped one loaded Chromium fixture. It passed in isolation with unchanged watchdog limits. The German Studio toolbar passed its repeat check at 1,024 and 1,180 pixels after the layout adjustment.
- A scripted MQTT peer on loopback accepted and rejected logins. A matching TLS identity reached the login step. A mismatched address stopped before any MQTT credentials were sent. The check sent no application messages and saved no settings.
- A zero-output workload of 250,000 blocks completed preflight in 2.636 seconds on the development Mac. The benchmark obtained 28 status responses during this sample. It did not start a job. This is a local observation under concurrent load. Raspberry Pi performance was not measured.

There was no physical USB controller, Pi board, GPIO input, protective device, laser, camera or card writer in these checks. Browser engines ran on a desktop. The results do not qualify hardware, material settings or device-specific touch behavior.

## Direct browser control across operators · 2026-12-31

Chromium at 820 × 1180 CSS pixels on macOS used a private GRBL pseudo-terminal and simulated installation reviews. An administrator established the reference and framed with output off. A second operator could see the installation but could not submit competing commands. After disconnection, the operator signed in from a fresh browser context, connected, established the reference and ran the virtual job without pairing or repeating setup. Only the current owner saw the pending action. Neither keyboard events nor GPIO contacts were present.

API tests cover a missing session, different operators, read-only users, name-only login, proxy headers and mixed input proposals. The installation stores a boolean mode flag and no browser or account identifier. Local network access cannot verify physical presence. No iPad, Safari, Pi, protective device or real laser was tested.

## Tablet jog speed selection

Chromium simulation on macOS arm64 verified that choosing a speed and changing units sent no movement request. The manual panel passed layout checks at 320, 390, 820, 1120 and 1440 CSS pixels. A separate PTY test with synthetic maintained contacts stopped on stale inputs in its first run and passed in isolation. No timing threshold was changed. Actual iPad, GPIO and S30 operation remain unverified.

## Keyboard-free operation · 2026-12-31

Local macOS arm64, Python 3.12.16 and Chromium. Tests used a private pseudo-terminal and synthetic inputs provided only by the browser test harness.

- The simulated GPIO installation used the production input gate. A browser request for a reference move remained disabled until a separate input edge sequence arrived. The virtual machine reached idle and the browser stop produced an abort fault without a keyboard.
- A missing enrolled keyboard allowed a separate read-only session, including navigation to Studio. No control connection opened. A newly discovered keyboard was never selected automatically.
- No physical GPIO, emergency stop, power switch, USB controller, laser or Raspberry Pi was tested. The browser has no endpoint for generating input edges.

## Local input and motion review · 2026-12-31

On macOS arm64 with Python 3.12.16 and Chromium, a private pseudo-terminal modeled GRBL and the S30 build. All local input and root installation events came from fixtures. No physical serial port, evdev device or laser was used.

- A fresh monitor supplied one set of readings for a motion proposal. Tests rejected an unrelated session, a stale ticket, a different device, an invalid corner, alarm without a startup lock and attempts to reuse a proposal for an open or laser approval. Active radio and unsupported power settings kept live status available.
- The combined serial and input run passed 486 of 487 cases. One setup exceeded the local polling limit during identification while browser tests ran. The worker stopped with `localStale` before the intended configuration change. That case and a deliberate input stall passed in a focused rerun with the original 250 ms guard. Keep the guard and measure latency on each target host.
- The local helper tests covered F8, Esc, the wrong input node, stale, held and too-short presses, missing release, timeout and rollback. The suite also passed 321 frontend tests, 60 documentation checks and `make check`.
- The [setup view](../screenshots/usb-prepare-de.png) uses test measurements. Desktop and mobile views were inspected. All 32 Chromium scenarios in the USB and laser setup suites passed. The browser verified a virtual reference move after separate local approval and input confirmation, detection of a missing keyboard and return of the assigned input without an automatic connection.

Still untested on a real host are Linux evdev access, input filtering, read permission renewal, reboot behavior, hardwired protection, the device-specific USB startup and all physical operations. See [hardware validation](../hardware/validation.md).

## Persistent GRBL connection · 2026-12-31

Tested on macOS arm64 with Python 3.12.16 and local Chromium using disposable pseudo-terminals. No physical USB device, safety circuit or laser was opened. The Pi served the previous frontend bundle and was not updated.

- A single **Connect** opened one saved device across views, reloads and more than 31 status samples. The isolated monitor accepted no commands from clients. The tests checked the serial transcript, single-use tickets, competing tabs, token denial, logout, device replacement, dropped links, reset, alarms, motion, door and timeout. A pre-existing stationary alarm stayed visible with no unlock command.
- An incomplete profile used one controller read. The server closed the port and required the same device list before returning a proposal. A separate save updated only the selected profile. S30 fixtures covered Bluetooth and power conflicts, local enrollment, reference, positioning and a supervised Studio job.
- All 426 selected backend integration cases passed (USB, serial, profile selection and history). One documentation link initially failed because the new screenshot was missing from the package inventory. After regenerating the inventory all 60 documentation cases passed. The archive smoke test loaded the SPA and health check, created a disposable German setup and verified simulator startup with both serial flags off. `make check` passed.
- All 321 frontend tests passed. The USB and inventory browser suites covered 27 distinct scenarios across runs. One outdated navigation assertion failed in the first 26-case run. The updated diagnostic flow passed in the 11-case follow-up. The four final connection cases included an additional alarm scenario. Screens were reviewed in desktop and phone layouts in both languages.
- The [mobile read-only view](../screenshots/usb-monitor-de.png) shows an isolated test controller. Neither the recorded module rating nor the protocol fixture verifies real optical power or an installed safety circuit.

## Missing USB port and maintenance · 2026-12-31

On macOS arm64 with Python 3.12.16, the full suite before adding the port-only editor passed 1,718 tests. The Linux header and C compiler check was skipped. The maintenance and shutdown checks included the real local simulator process, SIGINT, a failed cleanup, a cleanly disconnected profile and an unresolved USB session. Five upgrade-client cases had assumed the old server's simulator-only maintenance policy. They now exercise the unresolved-session guard on current code. The pinned Alpha 1 installer check still uses that release's policy.

After adding the editor, 167 enrollment, profile history, profile selection and documentation tests and 321 frontend tests passed. The private USB fixture covered device replacement, disappearance, duplicate identifiers, stale inventory, concurrent edits and administrator permissions. Three Chromium scenarios passed in 45.2 seconds, including the two-stage supervised virtual job, unplug and reappearance, and changing only the saved port. The 360 px views passed the overflow checks and were reviewed visually. No device was opened by discovery or by editing a profile. No physical host, local protection or laser was validated.

A separate clone of `codex/usb-connection` at `5704015` passed `make check`, served the SPA and health endpoint on loopback, and produced a matching server archive checksum. Ctrl+C closed the app cleanly, but the uv wrapper reported error 130. Running the locked environment's interpreter directly removed that message in a follow-up check against the same clone. The make target also overrides inherited USB, host and managed-service settings for the demo. All three launcher and shutdown tests and 60 documentation checks passed.

## Controller diagnostics through commissioning · 2026-12-31

On macOS arm64 with Python 3.12.16, 338 tests passed across the USB worker, enrollment, readback and HTTP API suites. The production build and all 321 frontend tests passed, including translations and report filtering. ESLint, Prettier on the changed frontend files, Ruff and mypy passed. All 60 documentation checks passed after the new screenshot was added to the 277-path server inventory.

Three additional Chromium cases exercised a saved virtual S30. A single isolated read displayed both Bluetooth and PWM conflicts, and preparing a profile copy reused the result. A failed enrollment produced a limited JSON download with no identity, location or authorization fields. Changing the virtual controller before opening caused a fault, and explicit recovery cleared the report without reconnecting. The desktop and phone views were checked. The [mobile screenshot](../screenshots/controller-check-de.png) deliberately uses incompatible test values.

In one run of the existing supervised job scenario under heavy host load, idle monitoring timed out and dismissed the pending operation. An isolated run passed in 26.7 seconds with the same controller deadlines. The duplicate stop warning was consolidated. This is software-only evidence from private pseudo-terminals. Actual radio state, PWM, the installed module and independent protective measures require local verification before use.

## USB adapter detection and connection · 2026-12-31

On macOS arm64 with Python 3.12.16, the enrollment suite passed 66 tests. Both the survey and translation suites passed (30 tests), along with the production frontend build, focused ESLint, Ruff and backend mypy. All 19 tests in the Chromium USB and inventory suites passed in 2.1 minutes. A private PTY verified one-click reconnection from the dashboard after commissioning, supervised motion and job completion, the S30 fixture, a failed opening query, missing and reattached devices, and changing the USB selection before a read. A keyboard appeared in the setup list without being selected. No physical input device, Pi, laser or safety circuit was tested.

## S30 Bluetooth state and PWM review · 2026-12-30

On macOS, 276 tests passed across the USB worker, enrollment and readback suites. The virtual ESP32 accepted supervised homing with reviewed BT/OFF. A change to ON blocked the next motion before dispatch. Invalid reply order, contradictory state, active radio and incompatible PWM were rejected. The survey, locale and diagnostic suites passed 31 frontend tests. The production build, ESLint on changed files, Ruff and mypy passed. No controller settings changed. No physical qualification or deployment. Pending evidence includes board-specific radio query support, actual PWM fields, independent local protection and supervised commissioning.

## USB control navigation · 2026-12-30

On macOS, both Chromium scenarios in `usb.spec.ts` selected by `One click|Supervised USB via` passed (31.5 s). Private PTYs covered read-only status, commissioned disconnect and reopen, persistence on Dashboard, explicit homing, movement, framing and a supervised job. Seven diagnostic and locale checks passed. TypeScript, Vite and targeted ESLint checks passed. No physical device opened or release deployed. Actual control requires a matching local installation and verified controller settings.

## Direct USB observation · 2026-12-30

On macOS, the German Chromium test in `usb.spec.ts` passed against a private PTY. It verified no machine POST before Connect, one inspection request, live work coordinates, no control session, explicit stop and readiness to reconnect. Seven locale and diagnostic tests passed. TypeScript, Vite, ESLint and Ruff passed for the relevant changes. The packaged server manifest covered 418 files. Real controller behavior remains untested.

## USB connection and control checks · 2026-12-30

On macOS, 269 tests passed across the USB worker, enrollment and readback suites using simulated devices. The survey suite passed 22 frontend tests. The production TypeScript/Vite build succeeded. Coverage includes simultaneous Bluetooth, PWM and homing restrictions and preserving user measurements when saving a connection. The native arm64 service reported active after upgrade to build `97ff3d1bc32f355d`. The installed manifest and HTTP entry bundle matched the local build and the health endpoint responded. No physical serial, motion or emission tests were run.

## Separate radio configuration from USB authorization · 2026-12-30

On macOS arm64, 42 focused ESP32 and survey tests passed, including profile data and homing calculations with a configured Bluetooth mode. Worker tests still reject BT, AP and STA before operation. The frontend build, ESLint, Ruff and all 418 package checksums passed. No firmware setting was changed. No physical control test was performed.

## Optional ESP32 pump setting · 2026-12-30

On macOS arm64, 268 USB readback, enrollment and worker cases and 21 frontend survey cases passed, plus TypeScript, Vite, ESLint and Ruff. A private pseudo-terminal returned error 3 for the Air query. Survey completed modes, offsets and final status without pump evidence. Other rejections, alarms, and failures with the pump required remained blocking. The native ARM64 update on a Raspberry Pi 5 passed manifest, service, checkpoint and served entry script checks. No physical laser communication was tested by the installer.

## USB monitoring and identification · 2026-12-30

On macOS arm64, 275 serial, readback, observation and worker cases passed with test doubles and private pseudo-terminals. All 38 observation cases passed again after refining cancellation to retain incoming alarms. Regression coverage includes split lines, stopping during a read, late acknowledgments, controller restart and door feedback during ESP32 queries. All 418 server package entries matched the manifest. No physical port was opened.

## Fragmented USB greeting · 2026-12-30

On macOS arm64, 131 serial and readback cases passed. A deterministic split greeting crossing the opening deadline failed on the previous reader. The revised reader finishes buffered startup data with a fixed grace period, sends one status poll for a valid greeting and sends none for alarms, repeated resets or truncated input. All 418 packaged entries matched their checksums. No physical port was opened.

## Native web readiness · 2026-12-30

On macOS arm64, 23 deployment and web delivery tests passed. A temporary loopback simulator served the production build and passed the native readiness function. Controlled responses rejected a missing application page and a stale entry script even with a healthy API. No physical service was restarted.

## ESP32 ROM segment alignment · 2026-12-30

On macOS arm64, a synthetic 115200 baud boot sequence reproduced a greeting error at line nine with 288 bytes buffered in the previous reader. Matching counts do not identify the original device text. The new reader accepted fragmented input and a single burst, and a private pseudo-terminal completed identification, including named ESP32 settings, modes and offsets. The fixture recorded only read queries. Unexpected text, invalid order, alarms and duplicate banners still blocked the connection. 90 readback tests and 171 serial, USB worker, web delivery and packaging tests passed, plus seven frontend report tests, TypeScript, Vite, ESLint and Ruff. No physical device was opened.

## Maintenance with a disconnected profile · 2026-12-30

On macOS arm64, 26 system and native checkpoint integration cases passed, including a disconnected GRBL profile, refusal with persistent USB state, and restore into simulation. The web build, targeted ESLint, Prettier, Ruff and runtime inventory checks passed. No device was opened. Older running versions and already stopped installations still require simulator selection before native maintenance.

## Protect local work at session expiry · 2026-12-29

On macOS arm64, 308 frontend tests, TypeScript, Vite, targeted ESLint, three Chromium cases and two WebKit cases passed. With tab storage denied and an expired session, the original operator could sign back in and save the drawing. A different operator received an empty editor. Only isolated simulators were used.

## Recalculate an interrupted Studio preview · 2026-12-29

On macOS arm64, 19 server tests for Studio, six targeted frontend cases and 60 documentation checks passed, along with TypeScript, Vite and changed-file ESLint. The stale preview journey passed in Chromium, Firefox and WebKit. It exercised a transient 503, a work zero change from another client, retained material, preserved files, an empty queue and cleared framing consent. Five additional Chromium journeys covered account edits, framing, Studio through completion, live progress and both phone languages. Reviewed the refreshed desktop, mobile and paused simulator screenshots. No hardware was connected.

## Preinstalled WebKit dependencies · 2026-12-29

On macOS arm64, actionlint, the Playwright version pairing test and the referenced browser executable check passed. The published v1.66.1-noble OCI index and its Linux amd64 manifest matched their SHA-256 digests. The actual Playwright listing split into 99 and 94 unique WebKit cases. This listing is a coverage check, not execution evidence. A runner from [the previous workflow](https://github.com/leMax6608/OpenLaserPi/actions/runs/52605519882) spent over 20 minutes in the dependency installation step. The new image needs a Linux runner for execution. The local host has no Docker runtime.

## Protect local work on reload and recovery · 2026-12-29

On macOS arm64, 308 frontend tests, TypeScript, Vite, ESLint and five focused Chromium cases passed. Expanded the destructive restore scenario using an isolated simulator with an evicted tab backup. WebKit exercised the interrupted and normal restore, successful sign-in, failed reload precondition, direct return to the drawing and explicit reload after save. The locale checks and changed-file lint passed after the final wording changes. These checks did not restore or change a production account or device.

## Dashboard health and access to drafts · 2026-12-29

On macOS arm64, 307 frontend tests, TypeScript, Vite, ESLint and five Chromium scenarios passed. The browser exercised disabled storage, failed project and activity reads, local draft recovery, save as copy, a clean retry and monitor permissions. Reviewed the German overview on desktop and at 320 CSS pixels. Host usage in screenshots came from the development machine. Simulation only.

## GRBL setting conflicts and USB inventory recheck · 2026-12-29

On macOS arm64, 48 selected tests used virtual GRBL and ESP32 responders for setting conflicts, enrollment and the machine owner. A multi-issue failure stopped before motion. Metadata carried register IDs only, stayed private to operator sessions and cleared on recovery. 305 Vitest tests, ESLint, TypeScript, mypy (99 files), Ruff and the production build passed. Chromium and WebKit covered an existing S30 profile with a virtual USB fixture, the phone conflict list, a failed refresh, a retry retaining dimensions and changed inventory before save. Firefox covered the conflicting settings and incomplete status. Inspected the German 360 px dialog. No physical serial port was opened.

## Studio clipboard, artwork layers and slider history · 2026-12-29

On macOS arm64, 304 Vitest tests, ESLint, TypeScript, Prettier and the production build passed. Focused Chromium runs covered local selection and file paste, copying an eight-object drawing into a new 360 px project at zero power, undo, redo, save, a mixed layer repair, an image preset, overrides, power input, first run and the German phone dock. WebKit covered the cross-project phone flow, mixed layer repair and slider. Firefox covered grouped paste and slider. Mouse drag, single undo, redo and a keyboard increment passed in all three engines. Inspected phone screenshots. These checks used isolated simulators, not a physical machine.

## Split hosted browser runs · 2026-12-29

The [previous WebKit job](https://github.com/leMax6608/OpenLaserPi/actions/runs/52601429724/job/162768042284) reported 188 passes but hit its 18-minute step timeout before a successful exit. Its result was a failure. Compatibility and Chromium jobs now use [Playwright file-level sharding](https://playwright.dev/docs/test-sharding) with one worker per runner, separate reports and a 25-minute step limit for each half. No test timeout, assertion or retry policy changed. On macOS arm64, `python -I scripts/check_browser_shards.py ENGINE` found 94 + 94 = 188 disjoint cases for each of chromium, firefox and webkit on this revision. This checks discovery, not execution. Actionlint 1.7.12, Ruff and the package mirror regression passed locally.

## Laser labels, profile recovery and USB acquisition · 2026-12-29

On macOS arm64, 302 Vitest tests passed. Separate pytest runs passed 45 profile and simulation tests, 62 USB enrollment tests, and 117 serial and readback tests. A pseudo-terminal reproduced exclusive-lock contention without a serial write. Ruff, mypy (99 files), ESLint, TypeScript, formatting and the web build passed. Focused Chromium, Firefox and WebKit runs covered an optional nameplate in setup, reusing out-of-range dimensions without accepting them, explicit device choice, a lost adapter, catalog retry, profile changes and mobile layouts. An initial refresh collapsed the open profile menu. After keeping matching rows mounted, the history and restoration scenario passed in Firefox and Chromium. Search field text and a mobile USB notice were corrected after inspecting the rendered views. Fixture and simulation evidence only.

## Studio imports, file transfers and release identification · 2026-12-29

On macOS arm64, 301 frontend tests passed along with TypeScript, lint, formatting, the web build, Ruff and mypy. Separate pytest selections passed for Studio and project APIs (33), Unicode file and job lookups (3), and host status and web delivery (23). Focused Chromium, Firefox and WebKit sessions exercised batch upload interruption and retry, design imports, project conflict and retry handling, small screens in both languages and stale interface detection. The WebKit download comparison initially disagreed on Unicode normalization. The updated check and normalization-aware search passed. A changed build was simulated through the status stream in all three engines. No live upgrade, physical machine or USB validation is implied.

## USB changes and job search · 2026-12-29

On macOS arm64, 132 serial, observation and enrollment tests passed, with eight focused checks after the configuration update. A separate selection of 84 readback and worker cases and 45 job and live status tests passed. The selections overlap. The UI passed 300 frontend tests, lint, type checks and production build. Python checks passed with Ruff and mypy. Targeted Chromium, Firefox and WebKit scenarios covered device changes, retrying setup, editing during a survey and USB fixture diagnostics. Chromium and WebKit exercised job search and removing an entry after preflight. WebKit also opened an archived Studio design and returned to the mobile results. Reviewed German mobile search and the desktop profile suggestion. All controller traffic was isolated to fixtures or pseudo-terminals. No physical tests.

## Precise paths and personal material revisions · 2026-12-29

On macOS, 299 frontend tests passed. Type checking, ESLint, a production build and targeted browser checks passed after fixing a naming collision with the shape preview. Five distinct Chromium scenarios covered touch placement, point history and draft recovery, saving a focused field, a paired 4 mm wood project through simulated completion, and comparison and confirmation of one personal preset. Three WebKit scenarios covered the path, personal update and invalid decimal input. The final Chromium path check also opened the draft through Projects and used constrained drawing. Reviewed the German path controls at phone and desktop sizes and the material comparison dialog. Isolated simulators only. No device connection, motion or emission tested.

## Safer editing and USB discovery · 2026-12-29

macOS arm64, local isolated simulation and USB fixtures. 299 frontend tests and four account API integration tests passed. Focused Chromium journeys covered save shortcuts, failed and damaged tab storage, material creation and retry, cable insertion and removal, USB consent, sign-in changes and failed logout. WebKit exercised the phone-sized laser form, review with existing nameplate data and inactive profile version history. Inspected the rendered phone and desktop forms. Production TypeScript build, frontend formatting, affected-file lint, Ruff and mypy passed. No physical serial device, motion, emission or safety input was tested.

## Material search shortcuts · 2026-12-29

On macOS arm64, 19 material unit tests and three focused Chromium journeys passed. They covered creating a draft from a German search without filling speed or power, applying paired 4 mm wood presets to a Studio layer, preserving local edits and the simulated S30 protocol workflow. The USB fixture used a pseudo-terminal. No hardware was operated.

## WebKit runner dependency download · 2026-12-29

Two WebKit jobs on the same revision timed out while downloading Ubuntu packages from the Azure mirror, before any application tests ran. The WebKit job now uses the main Ubuntu archive on hosted Noble images with a matching deb822 source. It keeps distribution signatures, suite selection and the complete test suite. The source rewrite passed a fixture test including a second application and unrelated repositories. Actionlint and 60 documentation checks passed locally.

For the application tree at 78c2a51, 1,655 backend tests passed on macOS with one Linux-specific skip. All 48 selected journeys passed in WebKit. Chromium and Firefox each passed 47 on the first run during a concurrent asset rebuild. Both remaining cases passed individually and in a repeated group of 15 per engine. A fresh clone produced a byte-identical server archive and passed three Chromium profile journeys. The Raspberry Pi 5 host ran build 55ee56a0a5f88c29 and passed ten browser journeys in isolated temporary simulator instances with serial access disabled. The live sign-in page matched the build at desktop and mobile widths. No physical laser was tested.

## Edit personal laser profiles from the switcher and Overview · 2026-12-29

The previous build f637013 ran on the Raspberry Pi 5 host with systemd enabled. Six isolated browser journeys passed against its installed runtime, covering English and German setup, name-only sign-in and existing browser pairing. No laser was connected by the tests.

The revised editor passed Chromium checks on macOS arm64 at desktop width and 320 px. Tests covered editing a saved laser without selecting it, preserving a missing USB path, refusing an unchanged selected revision, reopening invalid fields, and cancelling a read-only review without writing profile changes. A private terminal pair supplied GRBL responses. No physical compatibility or optical output was tested. Formatting, lint, type checks, 298 frontend tests, 10 firmware simulation tests and 73 documentation and packaging checks passed.

## Single-page setup and optional local username sign-in · 2026-12-29

The revised development build passed 140 targeted authentication, session, system, access and integration cases on macOS arm64, including a real service restart with temporary state. Chromium and WebKit each passed 26 setup, login, account, profile and file-opening journeys. Checked language selection, keyboard focus, 320 and 360 px layouts, pairing compatibility, conversion without retaining the old key, switching back to a password, use by a monitor, direct access from Overview and zero USB writes. Verified a rejected LAN setup code clears the safety acknowledgement and keeps the selected profile. No protected account is automatically converted.

### Previous native deployment · a400bfc

A physical Raspberry Pi 5 host running arm64 Debian 13 and Python 3.13.5 completed an in-place native systemd upgrade with the simulator selected. The installed files matched the built package manifest. The LAN service returned the expected frontend hash and rendered both sign-in languages. Chromium passed twelve journeys with the staged package, then repeated six with the installed runtime and assets in disposable instances. Serial access was disabled in those instances. The separate physical laser has not been tested. On a virtual Raspberry Pi OS Lite ARM64 system, Chromium passed 41 selected cases including simulated USB fixtures.

## Pick and align shapes on the canvas · 2026-12-29

On macOS arm64, 297 frontend tests, formatting, lint, type checks and production build passed. Each of Chromium, Firefox and WebKit passed 28 focused journeys. Tests covered touch selection through nested outlines, rotated and mirrored shapes, Shift selection inside a blank, dragging centers to non-grid coordinates, Alt, cancel, undo, a return to the same position, grid-only mode and persistence of that preference. Geometry tests covered shifted origins, sheet margins, mixed layers, hidden layers and oversized selections. The German canvas was inspected in a simulated session. No real machine was involved.

## Open a project, PDF or set of drawings from Overview · 2026-12-29

On macOS arm64, 291 frontend tests, formatting, lint, type checks and production build passed. Chromium, Firefox and WebKit each passed 45 focused journeys. Tests reopened a downloaded design under a new ID, checked that an edited tab stayed intact and rejected unrelated JSON or a program mixed with artwork. A local two-page PDF opened at the page picker without sending the source file to the server. Two dropped drawings entered a separate Studio draft with zero power and a single undo step. The desktop and phone layouts were inspected in German. No physical hardware was involved.

## Find and switch saved projects in Studio · 2026-12-29

On macOS arm64, 87 targeted Python tests, 288 frontend tests and 42 Studio, project, draft, account and gallery journeys per browser in Chromium and Firefox passed. The first Chromium checks identified an inaccessible button name, a narrow overflow and missing keyboard focus on dialog entry and exit. Rechecked the corrected picker, tab storage exhaustion, hidden and mirrored artwork, a concurrent rename, login expiry, read-only access and pagination. Inspected both themes, a 1420 px desktop, 768 px tablet, 844 × 390 landscape and 320 and 375 px phones. No hardware was connected.

A local synthetic SQLite listing of 100 rows with 512,000 characters of image data per row took about 26 ms on the first read and under 0.01 ms for a median cached read across ten repetitions. This measures only the in-memory summary reuse and SQLite work on this Mac, excluding HTTP, thumbnail rendering, browser time and disk writes. No Pi performance claim.

## Guided USB profile and local input setup · 2026-12-29

On macOS arm64, 352 targeted server tests, 280 frontend tests and 32 focused journeys per browser in Chromium, Firefox and WebKit passed. After bringing in the renewed login guard, 284 frontend tests and 13 USB and device sign-in journeys in Chromium passed. Tested missing and invalid measurements, measured bounds, saving a named copy, finding a newly attached keyboard without opening a controller, retaining measurements and clearing approvals after the input list changes. Reviewed German layouts from 320 px through tablet, short landscape and 1380 px. Controller, key and machine inputs were synthetic. No real port was opened and no interlock or controller was qualified.

### Rejected queries

On macOS arm64, 325 targeted USB and serial tests and 285 frontend tests passed. Each of Chromium, Firefox and WebKit passed 31 focused journeys including numeric rejection of the identity query on a private terminal. The test verified one inspection request, cleared consent, the bounded export and a disconnected state. Server tests covered alarms, invalid messages, named setting failures and clearing the code before the next request. The phone report was inspected in German. Build, types, lint, formatting and exchange schemas passed. No physical port was opened.

## Create and revise a QR engraving inside Studio · 2026-12-29

On macOS arm64, all 270 frontend tests, formatting, lint, type checks and production build passed. Each of Chromium, Firefox and WebKit passed 26 targeted journeys covering account access, Studio, gestures, file reuse, signs and QR artwork. A separate Chromium workflow saved, compiled, queued and completed a simulated coaster.

The QR test independently decoded a raster reconstructed from the downloaded G-code after undo, saving and reopening. The expected power scale, white edge and multilingual text matched. Checked a stale work zero and deletion of the last image preset, dark mode and access by keyboard. Reviewed the empty canvas at phone, landscape, tablet and desktop widths, including 320 px. No physical QR mark or machine was tested.

### Fit the actions to the usable width

Linux Chromium wrapped the German sheet actions at 375 and 475 px. On macOS arm64, reserving 18 px and increasing letter spacing reproduced the wrap before the fix. Chromium, Firefox and WebKit each passed 15 focused journeys after the change. The new regression covers both empty and saved drawings at 14 widths from 320 to 760 px. The desktop and phone layouts were inspected. All 274 frontend tests, formatting, lint, type checks and the production build passed locally.

## Open the server on a second device · 2026-12-29

On macOS arm64, 195 targeted server, packaging and documentation tests and 264 frontend tests passed. Each of Chromium, Firefox and WebKit passed five focused journeys including decoding the rendered QR pixels on a mocked two-address LAN, clipboard fallback, loopback and separate account pairing. Inspected desktop, 375 and 320 px layouts. A virtual Raspberry Pi OS Lite 64-bit 2026-12-24 userland ran the installed package on a Debian 6.12.117 kernel with Python 3.13.5 and systemd 257. An initial missing execute bit after installation was fixed. The fresh run preserved an existing guard, declined an unconfirmed change, refused simulator movement and unknown state, accepted the two private test addresses reported by the authenticated API, denied a client outside the selected subnet, restored loopback and recovered the original configuration after a deliberately failed start. Interfaces were virtual aliases without a real network adapter. No Pi hardware, phone camera, router or controller qualification.

### Keyboard focus on setup errors

The LAN setup correction in WebKit once returned to the account page without focusing the code field. Setup now applies one focus target after the form commits. Six setup journeys passed per engine in Chromium and Firefox, and 16 passed in WebKit, including typing a replacement code and submitting from the keyboard. The initial local matrix passed 151/151 in Chromium and Firefox and 150/151 in WebKit before this change. Formatting, lint, type checks, production build and all 274 frontend tests passed. The server suite passed 1,621 tests with one Linux-only skip on macOS, plus 10 AVR checks. The rebuilt server passed isolated Linux arm64 USB, offline, fault and virtual Raspberry Pi OS network checks. No physical deployment.

## Insert saved artwork without leaving Studio · 2026-12-29

On macOS arm64, 32 Studio, library and editor journeys passed separately in Chromium, Firefox and WebKit. All 237 frontend tests and 125 targeted Python checks passed along with production build, lint, formatting and type checks. Inspected light desktop and dark phone and desktop views. A mobile thumbnail visibility regression is now covered from 320 to 1440 px.

Tested file selection across pages, simultaneous file rename during conversion, no duplicate upload, explicit image file paste, ignored HTML and G-code, translated search and cancellation, independent layer settings and one-step undo. The browser test supplied a paste event with a generated PNG. It did not use the system clipboard or a real controller.

In the first Ubuntu Firefox run, the paste test counted a debounced pixel preview as an extra upload. The updated assertion waits for both rendered images and checks every other POST for exactly two imports. On macOS arm64 the revised test passed five consecutive runs in Firefox, three in Chromium and three in WebKit. Lint, type checks, formatting and the production build passed.

A separate failure at the pairing screen in Ubuntu Firefox and WebKit prompted a delayed-response test. Returning an old session list with HTTP 401 after the sign-in change reproduced an incorrect logout in Chromium even though the current session remained valid. After guarding the renewed cookie, all three login journeys passed once in Chromium and five times each in Firefox and WebKit on macOS arm64. The browser test also checks a genuine subsequent logout. All 241 frontend tests, 83 selected Python checks, lint, formatting, type checks and production build passed. The earlier CI logs alone do not identify which request reached the server late.

## Map colors and layers on import · 2026-12-29

Validated locally on macOS arm64 with 32 Python tests for Studio, intake and API behavior, 234 frontend tests, 13 package tests, formatting, lint, type checks and a production build. All 15 focused browser scenarios passed independently on Chromium, Firefox and WebKit. Checked accessible labels in both themes and inspected German screenshots at 320, 375, 768, 844 and 1440 px plus an English dark-mode DXF preview.

The Harbor example kept 36 engraving paths and one outline, skipped its guide and generated a two-layer simulator program with separate settings. DXF unit selection, cancellation, source preservation, stale work zero, explicit reduction and one-step undo were also exercised. No real controller was used.

## Query details on a failed connection · 2026-12-29

On macOS arm64, 279 USB tests, 230 frontend tests, formatting, lint, type checks and production build passed. Fourteen targeted journeys passed in each of Chromium, Firefox and WebKit. A malformed status at connect showed the expected query and field without controller data in the download. The fault survived reload. Physical isolation acknowledgement on the virtual device left the link closed and removed the temporary report. Additional pseudo-terminal tests covered invalid startup, identity and settings responses, operator and monitor sessions, token exclusion and the stop sequence after a failed second identity check. No real serial device was used. The packaged signs build also passed all five isolated Linux guest interruption checks (abort, local stop, reset, controller alarm and USB loss).

## Full connection and positioning regression · 2026-12-29

On macOS arm64, 1,590 Python tests passed with one Linux-header skip. All 230 frontend tests, 10 GRBL AVR emulator tests, configured dependency audits, lint, formatting, type checks and production build passed. Each of Chromium, Firefox and WebKit passed the full 136 scenarios against isolated simulators. A Debian ARM64 guest booted the built server, ran the virtual USB fixture, verified offline setup, image processing, a simulator job and encrypted backup. Five additional boots exercised disconnect, local stop, alarm, reset and abort. The queued job stayed pending throughout. No physical hardware was tested.

On the first [name-tag PR run](https://github.com/leMax6608/OpenLaserPi/actions/runs/52498261258/attempts/1), WebKit timed out during Ubuntu package downloads before a test could start. The next workflow revision gives browser installation its own time budget and keeps the complete suite and an 18-minute test limit. Checked the workflow files locally with actionlint 1.7.12.

## Move the head and align the design within Studio · 2026-12-29

On macOS arm64, frontend lint, type checking, production build and 230 frontend tests passed. Twelve targeted journeys passed in each of Chromium, Firefox and WebKit. The simulator covered head movement, work zero changes, separate undo, all nine anchors on transformed groups, expired placement, margins and frame coordinates. Reviewed rendered controls from 320 to 1440 px, including 844 × 390 landscape. Checked keyboard shortcuts, held Enter and accessibility in the browser. A private USB pseudo-terminal required separate local approval, rejected a second session and discarded a delayed plan when the panel closed and reopened. No physical port opened. The signs build also passed 132 browser journeys in each engine, 1,583 Python tests (one Linux-only skip) and ten AVR emulator checks. Its packaged server started in regular and offline ARM64 Debian guests using a virtual controller.

## Create and correct a set of signs · 2026-12-29

On macOS arm64, all 24 focused journeys passed in each of Chromium, Firefox and WebKit. All 218 frontend tests and 23 focused Studio API and compiler tests passed. Checked type safety, lint, formatting, and the production build. Reviewed English dark mode and German layouts from 320 to 1,440 CSS pixels including landscape, keyboard controls and axe. A first pass found an oversized zoom icon on the phone. The corrected test checks the actual dialog and the scrollable area for overflow.

Four names and personal 4 mm settings produced a two-layer simulator program with engraving before all eight inner cuts, then four outer cuts. The test read the saved design and downloaded program and verified the job stayed queued. Additional tests checked stale presets, interrupted layout, unsupported letters with their line number, missing room and one-step undo. A correction by double-click and another by keyboard preserved the cut transforms and the saved group. No physical stock, optics or machine were tested.

## Project titles, account changes and import diagnostics · 2026-12-29

On macOS arm64, an input trace exposed WebKit moving the caret to the end of the generated title after a click. Two rapid keyboard journeys failed on each of three repetitions. All six repetitions then passed after handling the first press directly, including save, undo and two distinct unsaved drawings. All 22 focused Firefox journeys passed after the change. The tests check that device sign-in keeps the current document, clears the recovery key from the dialog and pairs a second browser, and that an earlier file-count warning cannot mask an invalid SVG. A low disk space check blocked 24 installer tests during an earlier parallel run. All 125 installer tests passed with sufficient space.

## Arrange multiple design files in Studio · 2026-12-29

On macOS, 21 journeys passed in each of Chromium, Firefox and WebKit using isolated state. Coverage includes SVG, unit-less DXF in inches, bitmap import, a shifted origin, placement around an existing rectangle, German decimal entry, a distinct opt-in for powered layers, scaling confirmation, one undo and redo, rejected mixtures with programs, invalid SVG and no job creation. Inspected desktop, tablet and phone screenshots and tested with axe. All 211 frontend tests passed, including 8 new geometry and resource tests. The search reserves object bounds and can miss available space. This is a layout preview, not a kerf or materials test.

## USB setup directly on Machine · 2026-12-29

A regression against the previous client reproduced a controller enrollment POST after the operator left during the passive ticket lookup. Rechecking the active view after that lookup prevented the POST. On macOS, 20 focused journeys passed in each of Chromium, Firefox and WebKit. Coverage includes an isolated GRBL pseudo-terminal, in-place profile completion, lost tabs, a missing port, refresh and reconnect, and a disconnected profile after reading. A separate two-minute Chromium run observed the real client ticket expiry and a fresh unchecked selection on rescan. Reviewed the 320 and 360 pixel phone screens and the desktop view. 203 client tests and 272 USB integration tests passed. No physical port, keyboard or GPIO was used.

## Material library to Studio · 2026-12-29

Local macOS testing with private simulator state covered starting from a 4 mm birch preset, retaining an unsaved design, independent cut and engraving values, preview and queue without automatic start. A separate image journey saved a dithered first layer and verified zero PWM on the next import. After updating two mobile filter interactions, all 21 material and draft journeys passed in each of Chromium, Firefox and WebKit. Reviewed responsive screenshots at 320, 768 and 1440 CSS pixels. The suite also checked search, favorite and filter reset, axe scans, disabled examples and incompatible profiles. All 202 client tests passed, including unavailable storage, stale draft copies, image layer isolation and translation collisions. No real material or machine tests.

## Phone focus and review timing · 2026-12-29

A full WebKit run caught a lost edit during a fast jump to the process controls. The trace showed that the field still held zero when the previous design was checked again. Five immediate repeats passed, but a new same-frame navigation check reproduced the focus loss on demand before the fix. Studio now moves focus when it reveals the controls. The corrected test changes distance and process panels before a repaint and verifies that the server receives the new feed and power together. All six review and mobile journeys passed in Chromium and Firefox, and passed three times in WebKit (18 runs). All 197 frontend checks, lint and type checks passed on macOS arm64.

## Manual positioning and compact coordinates · 2026-12-29

On macOS arm64, six journeys passed in each of Chromium, Firefox and WebKit, covering initial setup, rotary and linear jogs, work offsets and two private pseudo-terminal controllers. A 320 px review showed the long German coordinate labels extending beyond the table. After shortening those labels in narrow layouts all three engines repeated the three affected journeys successfully. Checks include local decimal input, zero requests when selecting a distance, one requested jog with the expected speed in mm/min, imperial conversion, reconnect reset, out-of-bounds buttons, axe checks and panel widths from 320 to 1,440 CSS pixels.

The 197 frontend checks include checking import paths with filesystem case preserved before Linux builds. Type, lint, packaging and formatting checks passed for the changed files. All ten firmware-emulator tests passed. The firmware runs in software, without a USB device, movement or light. Dependency checks completed with the [existing advisory exception](../../SECURITY.md#dependency-review).

## USB review lifetime · 2026-12-29

Reproduced a pending motion dialog persisting after Back with a private pseudo-terminal. After the fix Chromium, Firefox and WebKit each passed the two supervised USB journeys. All three also passed an extended test that delays the plan response across Back and Forward. It checks deletion by request ID, the unchanged position and the need for fresh consent. Chromium passed 11 additional direct preparation, frame and repeat cases. The frontend type, lint and all 196 unit and component checks passed. The full backend run on macOS arm64 passed 1,582 checks and skipped the Linux-only input test. No physical input or serial device was used.

## Layer settings and favorites · 2026-12-29

On macOS arm64, 196 frontend checks and 13 server packaging checks passed. Chromium, Firefox and WebKit each passed 20 focused journeys across the library, selection, lettering and mobile Studio. The German 4 mm wood example saved different speed, power, pass and air settings from one layer, reopened a fresh drawing and applied the two favorites individually. The generated simulator program included the selected cut feed and PWM. Later project edits left both library records unchanged. English multiple-choice coverage excluded other profiles, artwork types and operations. Paired values were tested in mm/min and a favorite in mm/s. Reviewed phone, tablet and desktop layouts down to 320 CSS pixels and checked the selection and editor with axe. No material or physical machine was tested.

All six checks on [PR 35](https://github.com/leMax6608/OpenLaserPi/pull/35) passed. On the merged revision the [main gate](https://github.com/leMax6608/OpenLaserPi/actions/runs/52463193883) passed with two PR-only jobs skipped. Both [Linux package checks](https://github.com/leMax6608/OpenLaserPi/actions/runs/52463193852) and [all six offline installation jobs](https://github.com/leMax6608/OpenLaserPi/actions/runs/52463193975) passed.

## Fitted lettering and selection scope · 2026-12-29

On macOS arm64, 191 frontend tests passed, including 13 lettering and layer-order regressions. Two languages, an upright mirrored target, rotation, mixed process settings, whole groups and invalid geometry are covered across the tests. Chromium, Firefox and WebKit each passed nine focused journeys, including retry after a broken preview request. A German sign was saved and reopened, checked for engraving before cutting in the downloaded G-code, then completed in simulation. Inspected 320 px and 1280 px previews. Lint, TypeScript and the production build passed. Before the lettering change the direct review commit also passed 1,582 backend tests with one Linux-only skip on the Mac.

## Direct review and local confirmation · 2026-12-29

On macOS arm64, 78 Studio, job and export checks and 74 USB API and inspection checks passed. They cover concurrent preparations, an altered design or metadata, independent operators, exact queued copies, review integrity and local plan summaries. TypeScript, frontend lint, all 178 frontend unit tests, production build, backend lint and backend typing passed.

Chromium passed 25 focused drawing, import and repeat journeys. Firefox and WebKit each passed the 22 drawing and repeat journeys. Two additional supervised USB journeys passed in each engine with private pseudo-terminals and synthetic input events, including the S30 5 W protocol fixture, a discarded request and a fresh local confirmation. Visual inspection included German Studio widths from 320 to 1440 px, a phone inspector and the local prompt. No tests used a physical laser.

## USB setup across two local reviews · 2026-12-29

On macOS arm64, 136 USB, enrollment, container-contract and offline checks passed, including an installation receipt check that fails the test on any attempt to enumerate ports, keyboards or input permissions. Six USB journeys passed in each of Chromium, Firefox and WebKit. The PTY fixture simulates a root-owned installation, local button and GRBL traffic. Covered separate motion and laser reviews, rejection of changed input values before interrogation, altered records before open, refusal of stale receipts, the unprivileged user view and command selection without clipboard access. The connection still waited for a new unchecked confirmation. Inspected German mobile and desktop screens. This does not qualify a controller or a protective circuit.

## Offline gate recovery · 2026-12-29

Both architectures in [Linux run 52458377760](https://github.com/leMax6608/OpenLaserPi/actions/runs/52458377760) reached the standalone container test. The shared smoke client sent an empty JSON object to the stamped preflight route and got HTTP 422. Reproduced on macOS and fixed the client to include the current server and machine stamp. The actual loopback script now runs during the regular Python suite as well as the packaging gates. Changes to the smoke client also select the Linux matrix on a same-repository PR.

A separate ARM64 Linux VM without a home directory for the service UID revealed eager evaluation of the default data directory. With explicit `OLP_DATA`, startup no longer depends on a home directory. The packed application passed setup, image imports, zero-output simulated completion and encrypted backup inspection in that guest (Linux 6.12.117, Python 3.12.16, UID 981, loopback only). This guest run exercises the shared test without Docker.

## Preflight after zero-output framing · 2026-12-29

On macOS arm64, 117 scheduler, USB, simulator and placement checks, 178 frontend tests and the static gates passed. Chromium passed 18 journeys and a further five after a narrow-screen layout adjustment. Firefox and WebKit each passed the 12 framing and USB journeys. Reviewed the start controls at 320, 360 and 1320 CSS pixels. Scenarios include an interrupted outline, expired state, a relative file, pinned placement, another session, two racing checks, source edits, a failed follow-up, page reload and a private PTY with two separate physical approval **fixtures**. The frame reference could not be used to start a job.

The preceding daily workflow changes passed all four [PR checks](https://github.com/leMax6608/OpenLaserPi/pull/34). On this Mac a fresh public checkout built byte-identical server packages (`cc765383a3eeb9b2adbd37daafee11ea9ae292cf49971d5bccdaf56c5f728fd1`) before this follow-up change. That package passed the ARM64 Linux guest run and five fault runs. No hardware was connected.

## Daily workflow and serial diagnosis · 2026-12-29

On macOS arm64, all 100 journeys before the field-specific messages passed in each of Chromium, Firefox and WebKit after the setup regression fix. The additional diagnostic changes passed eight targeted journeys per engine, including two new private pseudo-terminal cases. The tests covered a two-value position on the three-axis GRBL adapter, valid status and build replies followed by malformed settings, one request per approval, redaction and a fresh port list. Reviewed German 360 px and English 390 px results. The 174 client tests, 95 targeted Python checks, static checks and production build passed. The full Python suite passed 1,549 tests with one Linux-header skip.

The packed server started as UID 981 on an isolated ARM64 Linux guest with two virtual CPUs, 1 GiB RAM and an in-memory filesystem. The virtual serial and input endpoints used the kernel's dummy USB controller. Six cold boots covered a normal virtual ESP32 workflow and one fault per boot. Unplug, local stop, alarm, reset and abort each retained the queued job without auto-resume or false completion. These runs used the application code before the final documentation edits, with no physical USB passthrough. They do not qualify a Raspberry Pi or laser.

## Proportional placement and editor history · 2026-12-29

On macOS arm64, 173 client tests and static checks passed. Tested nine anchors across 33 rotations, with mirrored shapes, asymmetric image content, a fractional inset, horizontal contours and preserved object overrides. Three browser scenarios passed in each of Chromium, Firefox and WebKit. An 800 × 400 mm SVG stayed unchanged on cancel. An explicit reduction to 25% produced [5, 13.5, 205, 113.5] mm frame bounds on a simulated 210 × 127 mm sheet. Undo restored the original object and redo restored the new size. Tested the selection and active layer through undo and redo of a deletion. Reviewed desktop and 360 px screenshots and checked axe output.

## Planning with a disconnected profile · 2026-12-29

On macOS arm64, 162 client tests, five Chromium journeys and three each on Firefox and WebKit passed. A disconnected, user-created profile allowed editing a 240 × 120 mm sheet and placing an 80 × 50 mm rectangle at (154, 64) with a 6 mm margin. The only write was the new project. No camera or control authority was inferred, the reported offset remained null and the backend refused a direct program preview request. Covered unknown dimensions, faults and offline data. Static checks and build passed. Reviewed 320, 360 and 1,440 px screenshots. No device was attached.

## USB connection setup regression · 2026-12-29

On macOS arm64, full runs of Chromium, Firefox and WebKit each passed 95 journeys and failed the same stale assertion about opening the advanced editor first. The revised test verifies the inline device and baud setup, the absence of an inspection action before saving, the independent advanced editor path, explicit isolation and the disconnected snapshot. It passed separately in all three engines. No live serial port was opened. The full Python suite passed 1,531 tests with one Linux-header skip. Ten GRBL emulator cases passed.

## Measured sheets · 2026-12-29

On macOS arm64, 81 Studio, archive, file, export and scheduling tests and 160 client tests passed. Six journeys passed in each of Chromium, Firefox and WebKit. Covered units, material dimensions on reopen, undo, corrections, multi-piece layouts, clipped and rotated work, coordinate rounding, hidden layers, raster corners and legacy designs. A simulated origin change invalidated file preview, new queue entries, pending preflight and repeat when only the sheet extended beyond the bed. The completed job remained viewable at its original placement. Reviewed the desktop and phone screenshots. No motion tests on hardware.

## Multi-piece layout · 2026-12-29

On macOS arm64, 157 client tests, nine Chromium, four WebKit and four Firefox checks passed. Covered all nine anchors, rotated and mirrored shapes, hidden layers, group identity, raster and point limits, unavailable space, invalid gaps, stale state, undo and save/reopen. The browser test arranged five 80 × 50 mm rectangles on 260 × 130 mm material with 5 mm clearance and margin. Both the generated path and the frame measured [5, 20, 255, 125] mm, and the simulator's scale of 1,000 mapped 13.5% to S135. The job remained queued. Reviewed desktop and 360 px screenshots and checked axe output. Static checks and production build passed.

## Overview shortcuts · 2026-12-29

On macOS arm64, 66 API, session, Studio and job tests, 142 client tests, 11 Chromium, six WebKit and six Firefox journeys passed. Covered a zero-power practice design, draft recovery, review of a queued program, compact session-only responses, project changes from outside the page, monitors, preferences, and SVG and G-code routing. Reviewed German 320, 350, 375 and 1,440 px screenshots and checked axe output. Production build and static checks passed.

## Repeat from history and check queued jobs · 2026-12-29

On macOS arm64, 112 job, export, API and USB tests passed. Checked relative placement after source deletion, expired state, a different simulator profile, alarms and approval isolation. Three new journeys passed per engine in Chromium, Firefox and WebKit, including double-clicks, a delayed check after leaving the page and retry of a forced preflight conflict on the same queued ID. Reviewed German 360 px screens and ran axe checks. Production build and static checks passed.

## Browser USB fixture · 2026-12-29

The S30 survey browser test initially failed because its isolated USB fixture still treated the status and field summary as a single string. Updated the fixture and verified the MPos field in the dialog. The end-to-end survey, Studio and supervised-job test passed in Chromium, Firefox and WebKit on macOS arm64. Two more Chromium USB checks and static checks passed. No physical device was involved. This simulated failure does not diagnose a user's actual serial connection.

## Static web delivery · 2026-12-29

On macOS arm64, two independent SPA builds produced byte-identical server archives. Thirty packaging and HTTP tests passed, including encoding negotiation, range requests, conditional requests with identical timestamps, tampered sidecars and unchanged API caching. Five Chromium, four Firefox and four WebKit journeys verified compressed module loading, a fresh HTML response on reload and PDF isolation. Chromium also recovered from an unavailable lazy page. Static checks passed. [Measured transfers and workloads](performance.md#initial-web-transfer) used a loopback simulator.

## Interpreting one status response · 2026-12-29

On macOS arm64, 230 serial, survey, enrollment and worker tests, 142 client tests and five targeted workflows per browser (Chromium, Firefox and WebKit) passed. The fixture returned `Idle` together with a nonzero spindle field, accessory and input flags and a private extension. The UI showed a warning and the API returned only fixed field labels and boolean indicators. Also checked missing rate and offset fields, startup lock, single-use tickets and connection state after the port closed. Production build and static checks passed. None of these tests measures optical output.

## USB device selection · 2026-12-29

On macOS arm64, 142 client tests and five targeted workflows in each of Chromium, Firefox and WebKit passed. With a private pseudo-terminal the operator selected the port on a disconnected custom profile, cancelled a baud change and requested one full inspection directly. No earlier status test was needed. Review after an optional test retained the unique stable path and replaced both ticket and consent. Covered missing, transient, ambiguous and changed paths. Checked the primary action was in view at 360 × 780. Static checks and build passed.

## Two-step setup · 2026-12-29

On macOS arm64, Chromium completed four first-run workflows. Covered a signed-in simulator, optional camera and MQTT steps, trusted-browser recovery, an imported profile, correction of a rejected setup code, and creating a custom profile without an extra connection wizard. The USB case issued only the setup POST and remained disconnected. The LAN code rejection was injected at the browser boundary. The 37 API, device-login and account tests exercised server behavior separately. Reviewed English and German screens at desktop, 390 px and 320 px, including dark mode, keyboard focus and axe checks. Production build, static checks and 140 client tests passed.

## Navigation and recovery · 2026-12-29

On macOS arm64, the original 79-test Chromium suite passed. A longer WebKit run exposed a race between updating the location and retiring the Studio editor. The sidebar could remember a job URL as the last drawing. Views now use the mounted route. Two Firefox workflows now wait for the intended page and use the mobile menu after sign-in. Regression tests interleaved navigation with an edit, blocked a page bundle, verified that machine status and menu stayed accessible, then retried explicitly. After the fixes 12 selected Chromium, seven WebKit and four Firefox tests passed. Static checks and isolated Vite builds passed.

## Opening files directly · 2026-12-29

On macOS arm64, 29 targeted storage tests and three Chromium journeys passed. Covered dashboard and Studio drops, reusing an unchanged upload, numbered copies for different files with the same name, Unicode limits, concurrent saves and a generated program with matching bytes. The original source and its recorded process stayed intact. The full server suite passed 1,482 tests with one Linux-only device check skipped. All 140 client tests, 10 AVR emulator tests and 15 selected browser journeys each in WebKit and Firefox passed. These checks used simulation, fixtures and pseudo-terminals only.

## Returning to a design · 2026-12-29

On macOS arm64, 140 client tests, seven selected Chromium journeys, lint, formatting, type checks and build passed. Covered two independent tab drafts, reload, cancellation and confirmed discard, preserving selection across pages, job return without approval reuse or duplicate queue entries, and three concurrent changes. A deleted or edited server project and a write conflict each required a separate explicit save. The other editor's revision stayed intact.

## Mobile Studio and first save · 2026-12-29

On macOS arm64, Chromium passed 14 targeted journeys. Both languages passed toolbar layout checks at 320, 360, 375, 430, 540 and 740 CSS pixels. Verified 125% zoom, selection and undo history survived first save, invalid input redirected focus, and geometry and process shortcuts stayed in view. Reviewed actual phone captures and fixed two German accessible name mismatches. Desktop and tablet used the full toolbar. Production build, static checks, 138 client tests and 12 package tests passed. These are emulated viewport sizes, not physical touch device results.

## Material settings on the selection · 2026-12-29

On macOS arm64, 138 client tests and 28 targeted Chromium tests passed. Created a personal pair for *Holz, 4 mm* without leaving Studio. Changing the layer copy to 12.5% and 970 mm/min generated `S125` and `F970` at the simulator's scale of 1000. The stored cut preset stayed at 13.5% and 980 mm/min. The engraving slot retained 5% and 23 mm/s. These are software fixtures only. Also exercised an independent object override, a changed machine during entry, raster-only selection, German phone and desktop layouts and automated accessibility checks. Format, lint, type checks and the production build passed.

## Studio placement · 2026-12-29

On macOS arm64, 136 client tests passed, including nine anchors on a shifted bed and repeated placement of a rotated shape across 360 angles on material in inches. Chromium verified an 80 × 50 mm design at X 69.5, Y 44.5 on 154 × 99 mm material. The compiled frame ended at X 149.5, Y 94.5. Undo restored the old position. Another test rejected applying a placement after a second client changed work zero. Reviewed 360 px and desktop screenshots and ran accessibility checks.

The ten recent USB and preparation journeys also passed on WebKit and Firefox 162.0.1. On macOS 27 the bundled Firefox initially failed before launching. Used a separate app-data name in a private test copy following [Playwright issue 42768](https://github.com/microsoft/playwright/issues/42768). No access to existing Firefox profiles was required.

## USB failure reports · 2026-12-29

On macOS arm64 with Python 3.12.16 the full suite passed **1,475 tests** with one Linux-specific device test skipped. **156 focused tests** covered inspection, survey and isolated status, including a valid ordered ESP32 prefix, incomplete and repeated startup lines, alarms before output, partial and legacy frames, ticket replay and redaction. Ten tests passed on emulated GRBL 1.1h. The simulated frame reported PWM zero.

**124 client tests** and five targeted Chromium journeys passed after the USB changes. The private terminal returned a comma-separated status. The German phone view identified the phase and baud rate, and the downloaded JSON contained only version, stage, class, counts and baud. Checked the phone screenshot. Format, lint, type, build and dependency checks passed under the documented audit policy. No physical device or actual S30 reply was available.

## Shorter preparation and setup · 2026-12-29

- macOS arm64, Chromium. **62 browser tests passed** in 4.9 minutes. Checked the two required laser fields, a disconnected profile revision, a preserved drawing during a profile change, in-place completion of a custom S30 5 W record on a PTY, a 360 px USB setup, independent GPIO input validation and duplicate-free preflight retry. Confirmed no automatic connection, motion or job start. Reviewed actual desktop and phone screenshots, including the [German review dialog](../screenshots/prepare-de.png).
- TypeScript. **122 tests passed**. Format, lint, type checks and production build passed. Python 3.12.16 on macOS. **1,438 passed**, one Linux-only test skipped and one packaging assertion failed because the new screenshot was added during the run. Updated the release inventory and reran all **60 documentation tests** successfully.
- The rerun on main also reported `uncertain` before an injected alarm. We could not establish the underlying fault from that report. Local instrumentation measured a 132 ms full collection during a PTY test after hundreds of other FastAPI instances. The PTY modules now schedule garbage collection before acquiring the first local input. Collection remains enabled. During a repeat of the full suite, both full collections in these modules occurred during setup. A failed test start now reports the worker fault separately. No production timer or authorization check changed.

## USB test timing · 2026-12-29

The [main run after PR 32](https://github.com/leMax6608/OpenLaserPi/actions/runs/52435973854) hit a stale local sample in the private PTY fixture before the logout test could start. A delay longer than the 250 ms sample interval reproduced the fault locally before worker acquisition. The fixture now constructs its input on the USB worker. The watchdog and all production limits are unchanged. On macOS arm64, 215 local USB API, worker and input tests then passed, including a deliberate stall after acquisition, which must still raise `localStale`.

## USB diagnostics, accounts and framing · 2026-12-29

| Environment | Result |
| --- | --- |
| Raspberry Pi 5, ARM64, Python 3.13.5, earlier alpha.2 build | Existing native service restarted with idle simulator selected. Direct LAN requests from macOS returned the web app and health report. Protected status returned 401 without a session. The host later stopped responding. No evidence of the controller response was available. Deployment of these changes and diagnosis on the physical machine remain unverified. |
| macOS arm64, Chromium | 54 browser journeys passed. Covered a clean simulator-only catalog, adding a laser, admin rename, status-only poll followed by a separate survey through a private PTY, and a 30 × 20 mm zero-power Studio frame left queued. Reviewed desktop and narrow Studio images. Three Chromium journeys passed after regrouping settings. Two additional WebKit journeys covered account editing, the frame and the S30 simulation. |
| macOS arm64, GRBL 1.1h AVR emulator | 10 scenarios passed. Rectangle reported PWM 0. No optical or physical testing. |
| macOS arm64, Python and TypeScript | 116 client tests passed. 105 targeted account, USB and protocol cases passed. A later full run found a duplicated translation key. Reused the existing translation and reran both languages. Account and document tests also covered session and token revocation following an administrator reset. Verified the server archive in a disposable directory, including simulator setup, restart and sign-in with the recovery key. |
| Physical S30 5 W | Not tested. A power switch alone does not qualify the installation. Keep emission and motors independently isolated during any approved initial inspection. Validate startup, baud rate, firmware, coordinate conventions and independent protection locally before controlled motion. |

## Published preview

[Alpha 1](https://github.com/leMax6608/OpenLaserPi/releases/tag/v0.1.0-alpha.1) was published on 28 December 2026. Its [22 release jobs](https://github.com/leMax6608/OpenLaserPi/actions/runs/52318136699) passed, including a retry on Intel macOS. We verified all 28 files after publication. A second [independent download](release.md#verify-the-first-preview) matched all 427,556,628 bytes and the original build manifest.

| Area | Tested | Limits |
| --- | --- | --- |
| Browser | Chromium, Firefox and WebKit on Linux, 23 journeys per engine | English and German. Device sizes are simulated. |
| Server | [Native installation](https://github.com/leMax6608/OpenLaserPi/actions/runs/52332438560), restart, backup and removal on Ubuntu 24.04 x64 and ARM64 | Hosted machines. No Pi board or serial controller. |
| Desktop Setup | Windows x64 and ARM64, macOS Intel and Apple silicon, Linux x64 | Unsigned. SSH tests use a private test host. |
| Raspberry Pi OS | Two offline starts of a [64-bit guest](https://github.com/leMax6608/OpenLaserPi/actions/runs/52309584007) | QEMU and a Debian kernel. No card writing, Pi firmware or Wi-Fi. |
| Machine | Simulator, protocol fixtures and serial loopback | SCULPFUN S30, physical controls and protective equipment remain unverified. |

## Development builds

- 2026-12-29, local macOS arm64. Browser sign-in and subnet filtering passed 31 API tests including one-time code expiry and replay, account rotation, role checks and rejected WebSockets. The broader account, storage, simulator and system selection passed 64 checks before the subnet cases were added. 116 frontend tests passed. Seven Chromium journeys passed after correcting the English button name and using an isolated browser context for the mobile accessibility scan.
- Raspberry Pi 5 Model B Rev 1.0, ARM64, Python 3.13.5. The managed alpha.2 server returned HTTP 200 on the direct wired and wireless LAN addresses and mDNS name, and HTTP 401 on unauthenticated status. No physical controller operation was tested.

- [Native upgrade and rollback](https://github.com/leMax6608/OpenLaserPi/actions/runs/52377170497) on x64 and ARM64 recovered a deleted program, snapshot and private preset. Restoring the rescue copy recovered the newer material history.
- The [controller tests](firmware.md) run GRBL 1.1h in a virtual microcontroller. One test supplements the simulated timer.
- The [performance report](performance.md) gives hardware context, test inputs, memory use and timings. Timings from virtual guests cannot predict speeds on a Pi.

<details>
<summary>Detailed results and earlier failures by revision</summary>

The [firmware fixture](firmware.md) passed five tests on macOS 27 arm64 with Python 3.12.16 and Apple Clang 21 on 2026-12-28. An unassisted stalled planner returned a late acknowledgment after an alarm. The separate one-interrupt case reached both expected step counts with zero virtual PWM edges. No physical target was accessed. The [Linux run](https://github.com/leMax6608/OpenLaserPi/actions/runs/52370223825) repeated the five scenarios in 10.65 seconds.

On 2026-12-28 the revised distribution checks passed 139 focused tests on macOS 27 arm64. Rechecked the sizes and hashes of all 28 previously downloaded alpha 1 assets. The release-specific desktop allowance leaves the native update and wheel limits unchanged.

On 2026-12-28 the English and German download pages were cross-checked against the saved public files. Verified the five desktop choices, sizes, matching package links, all 13 SHA-256 values and the tagged source. The local guide and packaging suite passed 68 tests.

On 2026-12-28 the original public alpha 1 validator on macOS 27 arm64 extracted the complete [candidate server](https://github.com/leMax6608/OpenLaserPi/actions/runs/52367261358), 3,701,756 bytes. In a separate temporary application, the alpha 1 API rejected staging before any download with the physical profile disconnected. With simulation selected and synthetic GitHub metadata it accepted the same archive, backed up the data and remained on alpha 1. This test stopped before privileged application.

| Environment | Scope | Evidence |
| --- | --- | --- |
| macOS 27.0.1 arm64, Python 3.12.16, Node 24.24.0 | 101 Python tests and 2 browser-catalog unit tests, checks and production build | Local run, 2026-12-28 |
| Playwright Chromium 1.66.1 | Clean setup, EN/DE, mobile, tablet, desktop, real server, controls, alarm, re-login, upload, hold across refresh, abort and completion | Local run, 2026-12-28 |
| Ubuntu 24.04 hosted runner | Foundation checks and simulation | [Quality 52256927992](https://github.com/leMax6608/OpenLaserPi/actions/runs/52256927992) |
| Ubuntu 24.04 hosted runner | 104 Python checks, browser and dependency gates | [Quality 52259655917](https://github.com/leMax6608/OpenLaserPi/actions/runs/52259655917) |
| Ubuntu 24.04 arm64 and amd64 hosted runners | Native systemd, setup, repeat install with PID check, upgrade, DB rollback, uninstall/reinstall, purge, Docker Compose health | [Linux packages 52259656098](https://github.com/leMax6608/OpenLaserPi/actions/runs/52259656098) |
| Ubuntu 24.04 hosted runner | 122 Python tests including Studio compilation, Quality | [Quality 52261128860](https://github.com/leMax6608/OpenLaserPi/actions/runs/52261128860) |
| macOS 27 arm64 | Studio and materials, 10 Vitest cases, 2 Chromium journeys including review, simulation and accessibility checks | Local run, 2026-12-28 |
| Ubuntu 24.04 hosted runner | Studio including generated program approval in Chromium | [Quality 52263962098](https://github.com/leMax6608/OpenLaserPi/actions/runs/52263962098) |
| Ubuntu 24.04 hosted runner | Paho against isolated MQTT wire peer, local image provider and data plugins | [Quality 52267406699](https://github.com/leMax6608/OpenLaserPi/actions/runs/52267406699) |
| macOS 27 arm64 | 188 Python tests including authenticated backups and update fixtures, 10 Vitest cases, 5 Chromium journeys including restore, verification, forced login and axe scans | Local run, 2026-12-28 |
| Ubuntu 24.04 hosted runner | 188 Python tests, 10 Vitest cases, five browser workflows and checks | [Quality 52269903890](https://github.com/leMax6608/OpenLaserPi/actions/runs/52269903890) |
| Ubuntu 24.04 arm64 and amd64 hosted runners | Native backup, stop, restart, upgrade, rollback and container | [Linux packages 52269903841](https://github.com/leMax6608/OpenLaserPi/actions/runs/52269903841) |
| macOS 27 arm64 | 24 Setup tests with real local SSH/SFTP and simulated target, packaged self-test and mounted unsigned DMG self-test | Local run, 2026-12-28 |
| Ubuntu 24.04 hosted runner | Portable Setup build, 24 installer tests and executable self-test | [Setup Linux job](https://github.com/leMax6608/OpenLaserPi/actions/runs/52273230249/job/161655401467) |
| Windows x64 and ARM64 hosted runners | First layout run exposed two horizontal overflows. Retested below with embedded typeface and narrower form controls. | [Initial Setup matrix](https://github.com/leMax6608/OpenLaserPi/actions/runs/52273230249) |
| Windows x64, Windows ARM64, Intel macOS 26, Ubuntu 24.04 hosted runners | Corrected layout, Setup unit and GUI tests, installer packaging and native binary smoke tests | [x64](https://github.com/leMax6608/OpenLaserPi/actions/runs/52273664821/job/161656816318), [ARM64](https://github.com/leMax6608/OpenLaserPi/actions/runs/52273664821/job/161656816295), [Intel](https://github.com/leMax6608/OpenLaserPi/actions/runs/52273664821/job/161656816315), [Linux](https://github.com/leMax6608/OpenLaserPi/actions/runs/52273664821/job/161656816372) |
| Ubuntu 24.04 arm64 and amd64 hosted runners | Service lifecycle, isolated OpenSSH client deployment, loopback tunnel and Docker Compose | [Linux packages 52273664692](https://github.com/leMax6608/OpenLaserPi/actions/runs/52273664692) |
| macOS 27 arm64 | 221 Python tests including Setup, ownership under cancellation, expiring device review and USB identity checks. 10 Vitest cases, six Chromium journeys including optional setup and a scripted USB snapshot | Local run, 2026-12-28 |
| Ubuntu 24.04 hosted runner | Six browser workflows, simulator, serial permission regression tests and quality checks | [Quality 52275334460](https://github.com/leMax6608/OpenLaserPi/actions/runs/52275334460) |
| macOS 27 arm64 | 227 Python tests including desktop tests, role changes, session revocation and approval binding. Seven disposable Chromium environments including account management | Local run, 2026-12-28 |
| macOS 26 arm64 hosted runner | Not run. GitHub could not allocate a machine after repeated attempts. Retrying with a macOS 15 arm64 image and an explicit architecture check. | [Queue cancellation](https://github.com/leMax6608/OpenLaserPi/actions/runs/52273664821/job/161656816323) |
| Ubuntu 24.04 hosted runner | Server tests, credentials, seven isolated Chromium journeys and dependency checks | [Quality 52277040896](https://github.com/leMax6608/OpenLaserPi/actions/runs/52277040896) |
| macOS 27 arm64 | Six generated exchange schemas verified, 32 local document link checks and three issue forms parsed | Local run, 2026-12-28 |
| Windows x64 and ARM64, macOS 15 arm64 and 26 Intel, Ubuntu x64 hosted runners | All five Setup builds, installer tests and native package smoke tests passed. Unsigned distribution rehearsal. | [Setup packages 52277040961](https://github.com/leMax6608/OpenLaserPi/actions/runs/52277040961) |
| Ubuntu 24.04 hosted runner | Documents, schema exports and seven isolated browser flows | [Quality 52277581896](https://github.com/leMax6608/OpenLaserPi/actions/runs/52277581896) |
| macOS 27 arm64 | 263 Python tests including desktop tests, 12 Vitest cases, nine isolated Chromium workflows. Separately verified the read-only example with a real loopback WebSocket and retested page focus at desktop and mobile widths. | Local runs, 2026-12-28 |
| Ubuntu 24.04 hosted runner | Live updates, control access on mobile and nine browser workflows | [Quality 52279798934](https://github.com/leMax6608/OpenLaserPi/actions/runs/52279798934) |
| macOS 27 arm64 | 281 Python tests including desktop tests, stale command rejection, off-loop parsing, write failures and confirmation fence. 12 Vitest cases. Nine isolated browser workflows checked the state-bound command API. | Local runs, 2026-12-28 |
| Ubuntu 24.04 hosted runner | Server validation including stop ordering, stream isolation and observed-state checks | [Quality 52280581982](https://github.com/leMax6608/OpenLaserPi/actions/runs/52280581982) |
| macOS 27 arm64 | 23 tests for saved firmware responses, four catalog checks, one Chromium workflow for report comparison, mobile overflow and axe checks. No serial device. | Local runs, 2026-12-28 |
| Ubuntu 24.04 hosted runner | Report import, comparison and bilingual coverage | [Quality 52281299731](https://github.com/leMax6608/OpenLaserPi/actions/runs/52281299731) |
| macOS 27 arm64 | 62 targeted tests including simulated XYZ and XYA travel, return, mixed units and MQTT. Two Chromium flows with inch conversion and mobile control review. | Local runs, 2026-12-28 |
| macOS 27 arm64 | Startup, memory, process CPU, preflight and concurrent status samples at 60,002 and 240,002 blocks | [Measurements and limitations](performance.md) |
| Ubuntu 24.04 hosted runner | 11 browser workflows and checks including rotary telemetry and mixed units | [Quality 52282614856](https://github.com/leMax6608/OpenLaserPi/actions/runs/52282614856) |
| Ubuntu 24.04 arm64 and amd64 hosted runners | Native installation, upgrades, isolated SSH, Docker and benchmark artifacts | [Linux packages 52282614680](https://github.com/leMax6608/OpenLaserPi/actions/runs/52282614680) |
| macOS 27 arm64 | 321 Python tests including desktop, nine storage boundaries, migration and revoked uploads. 12 Vitest cases, 11 Chromium workflows | Local run, 2026-12-28 |
| Ubuntu 24.04 hosted runner | Chunked uploads, metadata migration, ID-bound preflight and file integrity | [Quality 52283410520](https://github.com/leMax6608/OpenLaserPi/actions/runs/52283410520) |
| macOS 27 arm64 | 323 Python tests including desktop and PDF isolation, 23 Vitest cases. Two-page local document conversion, thumbnail pixels, print size, G-code, rejection of links and offline network checks in Chromium. Reviewed 390 and 1440 px layouts. | Local runs, 2026-12-28 |
| macOS 27 arm64 | 108 focused checks for parser, jobs, Studio and translations. Invalid stationary M3, precision loss and ambiguous arcs produce matching line errors in preview and preflight with no virtual TX or approval. | Local runs, 2026-12-28 |
| Ubuntu 24.04 hosted runner | PDF isolation, 12 Chromium journeys and gates | [Quality 52285428706](https://github.com/leMax6608/OpenLaserPi/actions/runs/52285428706) |
| macOS 27 arm64 | 50 catalog, storage, job and live status checks. Chromium upload, paging, rename, duplicate, session, preview invalidation and profile change. Layout and axe checks at 360 and 1280 px. | Local runs, 2026-12-28 |
| Ubuntu 24.04 hosted runner | Constant power, arc and numeric validation | [Quality 52285535685](https://github.com/leMax6608/OpenLaserPi/actions/runs/52285535685) |
| macOS 27 arm64 | 93 integration regressions plus five request-level admission tests with delayed uploads, unconsumed bodies, WebSocket denial, parallel pause and abort. 43 documentation, translation and admission checks including those five. | Local runs, 2026-12-28 |
| Ubuntu 24.04 hosted runner | 13 Chromium workflows, library paging and dependency gates | [Quality 52286523302](https://github.com/leMax6608/OpenLaserPi/actions/runs/52286523302) |
| Ubuntu 24.04 hosted runner | Pre-body authorization, bounded transfers and control under contention | [Quality 52287104935](https://github.com/leMax6608/OpenLaserPi/actions/runs/52287104935) |
| macOS 27 arm64 | 129 focused checks, four PySerial PTY sessions with user stop, alarm, session revocation and link loss. Chromium with a private PTY plus a separate scripted USB setup. Software-only duration test produced 29 samples in 29.25 seconds. | Local runs, 2026-12-28 |
| macOS 27 arm64 | Checked 36 documentation files and reviewed the rendered repository graphic in Chromium | Local run, 2026-12-28 |
| Ubuntu 24.04 hosted runner | 369 backend and script tests passed, two optional desktop modules skipped by the server job. 23 Vitest cases, 14 Chromium workflows including PTY status observation. | [Quality 52288712352](https://github.com/leMax6608/OpenLaserPi/actions/runs/52288712352) |
| macOS 27 arm64 | Two byte-identical complete builds from the same web output. SHA-256, 172 manifest entries, extraction, update verifier. 29 packaging, deployment and release checks, including unexpected local files and link rejection. | Local runs, 2026-12-28 |
| Ubuntu 24.04, both hosted CPU architectures | Compared builds, rejected tampered installer input, systemd lifecycle, backup, rollback, SSH tunnel and Docker service | [Linux packages 52289918801](https://github.com/leMax6608/OpenLaserPi/actions/runs/52289918801) · [Quality 52289918738](https://github.com/leMax6608/OpenLaserPi/actions/runs/52289918738) |
| macOS 27 arm64 | Verified six candidate wheel inventories in the lock, rejection cases and packaging (29 checks). Ran the wheel test's loopback server and simulation in the local development environment. No foreign binaries installed. | Local run, 2026-12-28 |
| macOS 27 arm64 | 71 API, MQTT peer, inventory, release packaging and documentation checks. nginx and Mosquitto container verification runs on Linux separately. | Local run, 2026-12-28 |
| Debian 13 container, Ubuntu 24.04 host | Real nginx, secure cookies, pairing, sandbox headers, HTTPS, origin rejection, WSS, real Mosquitto with authentication, ACL and TLS, late subscriber and last will after test server termination | [Workshop 52291467654](https://github.com/leMax6608/OpenLaserPi/actions/runs/52291467654) |
| Home Assistant Core 2026.12.3, isolated container | Initial integration test failed after connecting. No matching entities were registered within 40 seconds. Added discovery and entry state diagnostics. | [Workshop 52291958671](https://github.com/leMax6608/OpenLaserPi/actions/runs/52291958671) |
| Debian 12 and 13 images, two native architectures plus ARMv7 via QEMU | Six verified wheel packs and runtime tests without networking, including compiled cffi, Pillow and psutil for armhf. No host systemd or Pi test in these images. | [Offline 52290912004](https://github.com/leMax6608/OpenLaserPi/actions/runs/52290912004) |
| macOS 27 arm64 | 85 release, deployment, dependency, packaging and documentation checks including incompatible offline options and unexpected files | Local run, 2026-12-28 |
| Home Assistant Core 2026.12.3 | MQTT entry reached SETUP_ERROR before discovery. The fixture lacked the on-disk configuration that Core reads during entry setup. | [Workshop 52292585567](https://github.com/leMax6608/OpenLaserPi/actions/runs/52292585567) |
| Ubuntu 24.04 hosted amd64 and arm64 | Online native install, rejected incorrect dependency digest with unchanged PID, offline upgrade, rollback and offline reinstall, SSH target and Docker | [Linux packages 52292798054](https://github.com/leMax6608/OpenLaserPi/actions/runs/52292798054) |
| Home Assistant Core 2026.12.3, isolated container | Registered one device and all 18 MQTT sensors, idle simulation, absent job/ETA and unavailable state after abrupt loss. Unused analytics and marketplace components reported no network device in this deliberately disconnected namespace. | [Workshop 52293041590](https://github.com/leMax6608/OpenLaserPi/actions/runs/52293041590) |
| macOS 27 arm64 | 10 synthetic image tests covering both digest fields, partition table, file isolation, shell syntax and Imager metadata. No media or image build on the Mac. | Local run, 2026-12-28 |
| macOS 27 arm64 | Six archive and quota tests, plus Chromium completion, original design checksum, reopening as a new project and a 375 px job view with axe | Local run, 2026-12-28 |
| Debian 12 and 13, amd64, arm64 and armhf | Six verified offline wheel packs installed in clean runtimes with no external network. armhf under emulation. | [Offline 52292798036](https://github.com/leMax6608/OpenLaserPi/actions/runs/52292798036) |
| Ubuntu 24.04 hosted arm64 | Built a private Raspberry Pi OS Lite 64-bit file, checked partition, filesystem and injected bytes. Extracted Trixie userspace, Python 3.13.5, offline setup, image import, simulation and backup in an isolated container. No boot in this run. | [Image 52294084610](https://github.com/leMax6608/OpenLaserPi/actions/runs/52294084610) |
| Ubuntu 24.04 amd64 | Archive migration, storage limits and job history browser tests with prior suites | [Quality 52296365641](https://github.com/leMax6608/OpenLaserPi/actions/runs/52296365641) |
| ARM64 guest preparation | Initial test stopped before QEMU. The private root file still needed a recorded e2fsck before resize. Its free space before OS expansion was also below the installer minimum. | [Image 52296850263](https://github.com/leMax6608/OpenLaserPi/actions/runs/52296850263) |
| macOS 27 arm64 | Nine Studio review tests including service restart, changed design and origin races at compile and file commit. Chromium verified a second client invalidates both save and queue controls. | Local run, 2026-12-28 |
| macOS 27 arm64 | 81 job, localization, camera, extension, MQTT and resilience tests. WebSocket frames survived simultaneous camera and extension faults. The update loop and remaining observers continued after delivery failures. | Local run, 2026-12-28 |
| QEMU ARM64 virt | Resized image reached Debian guest kernel and systemd. The VM lacked matching modules for the boot partition and local filesystems failed before provisioning. | [Image 52297691887](https://github.com/leMax6608/OpenLaserPi/actions/runs/52297691887) |
| macOS 27 arm64 | Paired material settings, exact thickness search, live library change, local override, reviewed program, immutable queued stock. German 4 mm case in Chromium at 1366 and 375 px with axe, English Studio completion, 26 Vitest and 126 targeted server tests | Local run, 2026-12-28 |
| macOS 27 arm64 | 468 Python tests including desktop Setup, 26 Vitest tests and 17 independent Chromium journeys. Offline guide search, keyboard navigation, download and zero-power project copy at desktop and 375 px. | Local runs, 2026-12-28 |
| macOS 27 arm64 | Desktop v0.1.0-alpha.1 development build. 48 tests with offline ZIP validation, transfer interruption, digest and target mismatch, source change, armhf guard and seven bilingual wizard tests. 58 release, localization and document checks. | Local runs, 2026-12-28 |
| Ubuntu 24.04 hosted arm64 and amd64 | Actual OpenSSH/SFTP to a disposable server, local Ubuntu pack upload, offline install and idempotent second install, tunnel, repeated online workflow. | [Linux packages 52304552526](https://github.com/leMax6608/OpenLaserPi/actions/runs/52304552526) |
| Ubuntu 24.04 hosted arm64 and amd64 | First private image export and load succeeded. Isolated backup test failed with HTTP 507 because the test kept state in a 48 MiB tmpfs. The test now provisions a data volume. | [Linux packages 52305592407](https://github.com/leMax6608/OpenLaserPi/actions/runs/52305592407) |
| macOS 27 arm64 | Guard rejects active jog, partial health and service loss. Idle maintenance blocks movement and can be cancelled. 56 container, deployment and documentation checks. | Local runs, 2026-12-28 |
| Ubuntu 24.04 hosted arm64 and amd64 | Compressed local image transfer, verified reload and offline simulation, encrypted backup, Compose recovery and persistent data after guarded shutdown. | [Linux packages 52306253025](https://github.com/leMax6608/OpenLaserPi/actions/runs/52306253025) |
| Debian 12 and 13, amd64, arm64 and armhf | Six runtime packs including the offline help example, install and simulation in isolated containers. ARMv7 is emulated. | [Offline 52303492168](https://github.com/leMax6608/OpenLaserPi/actions/runs/52303492168) |
| QEMU ARM64 virt | Guest startup initially stopped at first-user setup. With a locked test account, provisioning then hit the 512 MiB installer minimum. Neither run completed startup. | [Image 52302590534](https://github.com/leMax6608/OpenLaserPi/actions/runs/52302590534), [Image 52305311824](https://github.com/leMax6608/OpenLaserPi/actions/runs/52305311824) |
| macOS 27 arm64 | 506 Python tests including Setup, 28 Vitest cases and 19 Chromium journeys. Selected B2 from a 4 mm birch comparison with arrow keys, verified CSV, copy independence, stale origin rejection and a 375 px axe scan. | Local runs, 2026-12-28 |
| macOS 27 arm64 | 19 journeys passed in Playwright WebKit 27.2. Playwright Firefox 162.0.1 could not launch, reporting a missing profile folder before the first navigation. | Local runs, 2026-12-28 · [Playwright #42768](https://github.com/microsoft/playwright/issues/42768) |
| QEMU ARM64 virt | Offline native provisioning completed and the server started, with 999244 KiB reported available after swap. The guest test stopped at the missing cloud-init marker. The OS uses a boot partition seed. | [Image 52307198894](https://github.com/leMax6608/OpenLaserPi/actions/runs/52307198894) |
| macOS 27 arm64 | Built an unsigned Apple silicon disk image with current SSH and offline pack support. 48 Setup tests, mounted binary self-test and digest checks of server, source ZIP and disk image passed. | Local run, 2026-12-28 |
| Windows x64, Windows ARM64, Intel macOS 26, Ubuntu 24.04 | Native desktop package tests including offline pack support passed. Apple silicon capacity was unavailable after two queue attempts. | [Setup 52304552575](https://github.com/leMax6608/OpenLaserPi/actions/runs/52304552575) |
| Ubuntu 24.04 hosted amd64 | WebKit completed 19 journeys. Firefox completed 18 and failed to display the first rasterized PDF page. | [Browser compatibility 52309731250](https://github.com/leMax6608/OpenLaserPi/actions/runs/52309731250) |
| macOS 27 arm64 | 37 distribution tests verified prerelease version rules, archive and dependency checks, simulated draft integrity, default branch drift, existing versions and owner-only publication. Local actionlint 1.7.12 passed. No live release in this check. | Local runs, 2026-12-28 |
| Ubuntu ARM64 runner, QEMU virt, Debian kernel 6.12.122 and systemd 257.13 | Booted a private copy of Raspberry Pi OS Lite 64-bit (2026-12-24) twice, no network device. Verified firmware partition user data, cloud-final ordering, locked guest account, local wheel installation, loopback-only health, unprivileged user, empty application accounts and jobs, SQLite integrity and no second provisioning. No Pi firmware or SSH test here. | [Image 52309584007](https://github.com/leMax6608/OpenLaserPi/actions/runs/52309584007) |
| Clean public clone of [4bff927](https://github.com/leMax6608/OpenLaserPi/commit/4bff927ec5a8a276c5d8b6890666ea73ce6f3404), macOS 27 arm64 | Fresh dependency installs, README demo on 127.0.0.1:8787, health, new database, no guest access or serial, formatting, static checks, 498 Python tests, 29 Vitest cases, audit with documented exception, server package and 19 Chromium scenarios. Three optional desktop modules skipped by the server run passed as 48 tests with Setup dependencies. Clean worktree afterwards. | Local run, 2026-12-28 |
| macOS 27 arm64 | 44 camera tests including HTTP and HTTPS sockets with ephemeral certificates, progressive JPEG and an embedded thumbnail, chunked MJPEG, rotation, snapshot, redirect and certificate rejection and recovery after slow headers and bodies. Synthetic imagery, socket destination restricted to loopback. 130 tests with related regressions. | Local run, 2026-12-28 |
| Ubuntu 24.04 hosted amd64 | After the hash-bound bootstrap change Firefox converted and checked both PDF pages. One new isolation assertion counted a console warning about X-Frame-Options precedence as a violation. WebKit passed all 20. | [Browser compatibility 52314083700](https://github.com/leMax6608/OpenLaserPi/actions/runs/52314083700) |
| Ubuntu 24.04 hosted amd64 | After the PDF bootstrap fix all 21 journeys passed on each engine, including a real blocked storage and API lookup inside the isolated frame. | [Firefox and WebKit](https://github.com/leMax6608/OpenLaserPi/actions/runs/52315039830), [Chromium](https://github.com/leMax6608/OpenLaserPi/actions/runs/52315039831) |
| macOS 27 arm64 | Two signed-in browser contexts, personal and workshop copies of matching stock, independent stars, select and re-export one legacy recipe. 13 server material tests including migration, wrong-owner denial and import review. | Local runs, 2026-12-28 |
| macOS 27 arm64 | Fresh clone of [23e9450](https://github.com/leMax6608/OpenLaserPi/commit/23e945078fc1f6105d09fd0aea4d97cef3f328c9), installation, health, guest denial, 526 server and project tests plus 48 Setup tests in a separate environment, 29 Vitest cases, 23 Chromium journeys, package build and dependency checks | Local run, 2026-12-28 |
| macOS 27 arm64 | 42 simulated stream and real PySerial PTY dialogue cases, 17 firmware-family and diagnostic cases, three focused browser journeys. Reproduced and fixed an uncertain resume write that left the virtual link open. No machine connected. | Local runs, 2026-12-28 |
| macOS 27 arm64 | 21 design archive and material tests and three focused journeys each in Chromium and WebKit. Closed every tab during a simulated wood job, checked all counters at completion and saved a new preset from the record on a phone viewport. | Local runs, 2026-12-28 |
| Ubuntu 24.04 hosted amd64 | 587 Python tests passed, three optional Setup modules skipped in the server job. 31 Vitest cases, 23 Chromium, 23 Firefox and 23 WebKit journeys passed. Includes preset copy from a completed job and localized decimal readouts. | [Quality 52324563987](https://github.com/leMax6608/OpenLaserPi/actions/runs/52324563987), [Browsers 52324564020](https://github.com/leMax6608/OpenLaserPi/actions/runs/52324564020) |
| macOS 27 arm64 | Profile edits, comparison and confirmed restore across sessions, stale version rejection, deletion, role checks and backup round trip. 61 server cases and three selected Chromium and WebKit workflows passed after fixing a test migration fixture and changing the delete client to require a revision. | Local runs, 2026-12-28 |
| macOS 27 arm64 | Profile changes and material copies. 20 material API cases, 1,000 half-step PWM boundaries in Python and TypeScript and 3 focused WebKit journeys. Full development run passed 675 Python tests (including 48 Setup and 14 distribution checks), 33 frontend tests and 25 Chromium journeys. | Local runs, 2026-12-28 |
| Public prerelease [v0.1.0-alpha.1](https://github.com/leMax6608/OpenLaserPi/releases/tag/v0.1.0-alpha.1) | 22 jobs passed on the completed attempt. Server tests passed 526 with 3 optional modules skipped. Each browser completed 23 journeys. Desktop platform builds, six dependency packs, workshop integration and two ARM64 guest boots passed. Intel macOS execution stalled in the first attempt, then passed all 48 Setup tests and package checks on rerun against the same commit. | [Run 52318136699](https://github.com/leMax6608/OpenLaserPi/actions/runs/52318136699) at [23e9450](https://github.com/leMax6608/OpenLaserPi/commit/23e945078fc1f6105d09fd0aea4d97cef3f328c9) |
| macOS 27 arm64 | Verified fresh source, demo and packaging. 526 Python tests and 29 Vitest passed, 3 optional modules skipped, 48 Setup tests passed separately and 23 Chromium journeys passed. Downloaded all 28 release files (427,556,628 bytes), cross-checked digests and reproduced the server archive byte for byte. Mounted the released arm64 DMG read-only and ran its self-test. | Public tag and [published downloads](../installation/downloads.md), 2026-12-28 |
| macOS 27 arm64 | Tested public stable and preview channel lookup, denial of a same-version update, actual staging and encrypted rescue with a simulated older version. Verified all six official pack selections and downloaded the Trixie ARM64 pack through the Setup client. No upgrade of a physical device. | Local disposable application, 2026-12-28 |
| Ubuntu 24.04 hosted amd64 | 613 Python tests passed with 3 optional Setup modules skipped in the server job. 33 Vitest cases and 25 journeys each in Chromium, WebKit and Firefox include profile restore and material revalidation. | [Quality 52330285279](https://github.com/leMax6608/OpenLaserPi/actions/runs/52330285279), [Browsers 52330285165](https://github.com/leMax6608/OpenLaserPi/actions/runs/52330285165) |
| Ubuntu 24.04 hosted amd64 and arm64 | Downloaded the public alpha.1 server with its pinned digest. Fresh systemd install, health, managed restart and stop, repeat, offline upgrade, database rollback, retained-data reinstall and purge passed. Repeated the actual download deployment through private OpenSSH and the web tunnel. These runs used the original installer. | [Published installation 52332438560](https://github.com/leMax6608/OpenLaserPi/actions/runs/52332438560) |
| macOS 27 arm64 | Native checkpoint tests for schema 6 and 7, recovery of a deleted file, JPEG and personal material, newer-state rescue, no-account rollback, lock contention, key and payload errors. 690 Python tests and 33 frontend cases in the full development run. Another focused run passed 22 backup and checkpoint cases including two additional failed-boot and release path tests. | Local runs, 2026-12-28 |
| Ubuntu 24.04 hosted amd64 and arm64 | Verified a native upgrade from the pinned public alpha.1 release to a development package with schema 7. Both runners rejected the disconnected profile. After deleting a file, JPEG and private wood preset, rollback restored all three, revoked the session and selected simulation. Re-upgrade and authenticated import of the rescue recovered the later changes. SSH, Docker, standalone transfer and service checks also passed. | [Linux packages 52333498559](https://github.com/leMax6608/OpenLaserPi/actions/runs/52333498559) |
| Ubuntu 24.04 hosted amd64 | 644 server tests with 3 optional modules skipped, 33 Vitest and 25 journeys in each of Chromium, Firefox and WebKit passed on the native rollback branch. | [Quality 52333498554](https://github.com/leMax6608/OpenLaserPi/actions/runs/52333498554), [Browsers 52333498500](https://github.com/leMax6608/OpenLaserPi/actions/runs/52333498500) |
| macOS 27 arm64 | 48 desktop tests and a new unsigned arm64 build, exact-version disk image selection, read-only mount and packaged self-test passed. The frozen executable rejected a deliberately different expected server digest. 22 release and 45 guide tests passed. The tag's image builder accepted the two verified published inputs in a local staging check. | Local runs, 2026-12-28 |
| macOS 27 arm64, Chromium and WebKit | S30 reference and own area, independent 4 mm wood copies, explicit selection, stale library rejection, mobile accessibility, no USB or manufacturer requests | Three focused journeys per browser, 2026-12-28 |
| Ubuntu 24.04 hosted runner | 27 Chromium journeys, 27 Firefox and 27 WebKit journeys with the S30 simulation flow | [Quality 52339634630](https://github.com/leMax6608/OpenLaserPi/actions/runs/52339634630) and [browser checks 52339634783](https://github.com/leMax6608/OpenLaserPi/actions/runs/52339634783) |
| macOS 27 arm64 | Profile and material histories, private visibility, stale restoration review, prior-schema migration, restored copies, two decimal marks and invalid process drafts in Chromium | 117 focused Python tests and 7 focused browser journeys, 2026-12-28 |
| Ubuntu 24.04 hosted arm64 and amd64 | Public alpha.1 systemd install → schema 8 upgrade, private material history and stars, rollback to schema 6, reinstallation, encrypted rescue with restored material version | [Linux packages 52341957536](https://github.com/leMax6608/OpenLaserPi/actions/runs/52341957536), both architectures passed |
| macOS 27 arm64 | Shifted work frame, X/Y edges, camera alignment, selection centering, rejected out-of-bounds paths, unchanged objects after moving work zero and DOM checks for toolbar clearance | 38 frontend tests and four focused Chromium journeys at desktop and mobile widths, 2026-12-28 |
| macOS 27 arm64, Chromium and WebKit | 66 camera and network tests, four browser journeys per engine including calibration, mark selection, German mobile layout, 4× adjustment, JSON export, cross-tab replacement and removal | Local runs on 2026-12-28 with chart and test servers only |
| macOS 27 arm64, Chromium and WebKit | In-process checks of five posted GRBL texts, three simulator completions with identical downloads and two expected preview rejections. German 4 mm comparison, private notes and pinned placement in both engines | [Sources, hashes and limits](../integrations/lightburn.md#posted-program-texts-tested-on-2026-12-28), 2026-12-28 |
| Ubuntu 24.04 x64, offline Debian container | Synthetic FFmpeg test source, subprocess JPEG output, rotation, lens correction and perspective overlay | [Workshop CI](https://github.com/leMax6608/OpenLaserPi/actions/runs/52347534079/job/161906408572), 2026-12-28. No camera device |
| macOS 27 arm64 | 113 document, archive and distribution checks including local links within the server inventory. Extracted the archive and verified its full manifest. | Local runs, 2026-12-28 |
| macOS 27 arm64 | Verified the real 555,581,064-byte Raspberry Pi OS Lite download and 3,120,562,176 expanded bytes. Validated sample local metadata against the pinned upstream Imager schema. 850 Python and 44 web tests passed, including 40 file/recipe tests with disposable data and no media access. | Local runs, 2026-12-28 |
| macOS 27 arm64 | Desktop card wizard in English and German at 900 × 724 and 740 × 550. Fixed a 15 px German button overflow. Exercised retries, cancellation and reconnection to a local SSH fixture with a version mismatch. 172 Setup, packaging, release-client and documentation tests passed. | Local runs, 2026-12-28 |
| macOS 27 arm64 | Non-bootable catalog fixture, URL encoding, checksums and GUI test shell syntax. All 15 image integration tests passed. The official Imager GUI test requires the isolated Linux runner. | Local runs, 2026-12-28 |
| Ubuntu 24.04 ARM64, isolated Debian container, Raspberry Pi Imager 2.1.0 | The official GUI loaded a local non-bootable catalog over a path with spaces. Verified the Pi 5 entry, OpenLaserPi name and icon in the OS list, with no drives and no default route. A loopback-only run showed the offline screen. | [GUI run 52359921822](https://github.com/leMax6608/OpenLaserPi/actions/runs/52359921822/job/161948921083) |
| ARM64 Ubuntu runner and macOS 27 arm64 | Built a private Raspberry Pi OS test image, checked the userspace and booted a copy twice under QEMU. Reconstructed the original on macOS from the pinned OS and the verified 26.9 MB recipe. All 5,268,045,824 expanded bytes matched the SHA-256 from the Linux build. The local run produced a 747,597,728-byte XZ file in 177.3 seconds (peak process RSS 125,255,680 bytes). No media access. | [Image 52355164113](https://github.com/leMax6608/OpenLaserPi/actions/runs/52355164113/job/161932615668), local reconstruction, 2026-12-28 |
| macOS 27 arm64 | Built an unsigned Apple Silicon DMG with the verified image kit and ran its self-test from a read-only mount. In the German Setup source UI, selecting the existing OS and generating a complete image took 195.9 seconds. Verified the manifest URL, compressed hash and the expanded digest against the Linux producer. | [Image producer](https://github.com/leMax6608/OpenLaserPi/actions/runs/52357565294/job/161940885922), local tests, 2026-12-28 |
| macOS 27 arm64 | After [three concurrent-edit timeouts on hosted Linux](https://github.com/leMax6608/OpenLaserPi/actions/runs/52366507071/job/161971428096), checked cancellation at the first obsolete sample and included sensor time in each interval. Ten readings with a 610 ms artificial sensor delay took 10.08 s. 48 focused tests and two Chromium workflows passed. | Local runs, 2026-12-28 |
| macOS 27 arm64, Chromium and WebKit | Local hardware log with German and English controls at 1440 and 360 px, sampled CPU and memory, profile version conflicts, read-only history, private note removal, shareable output and deletion. Two browser tests passed in both engines, with accessibility checks on both German screen sizes. The equipment was not connected. | Local runs, 2026-12-28 |
| macOS 27 arm64 | Desktop drop and browse paths, German and English, 740 × 550 and 900 × 724. Rejected remote URLs, ambiguous lists and move-only sources. Verified no writes or upload during selection and intact original bytes after preparation. 99 installer tests passed with deprecations treated as errors. | Local runs, 2026-12-28 |
| Raspberry Pi OS Lite 32-bit on macOS 27 arm64 | Verified compressed 562,463,932 bytes and expanded 2,818,572,288 bytes against the [2026-12-25 digest](https://downloads.raspberrypi.com/raspios_lite_armhf/images/raspios_lite_armhf-2026-12-25/2026-12-25-raspios-trixie-armhf-lite.img.xz.sha256) and official OS index. No drive opened. | Local, 2026-12-28 |
| Imager 2.1.0 on Linux arm64 | The complete prepared 64-bit catalog displayed the application icon, version and simulator notice. The test stopped at the operating system list. | [Catalog and screenshots](https://github.com/leMax6608/OpenLaserPi/actions/runs/52361750689) |
| macOS 27 arm64 | Two fresh simulator preflights of 60,002 and 240,002 blocks, 7,500 preview segments each. Reused the workload for the offline image guest. Unrelated hosts and non-isolated invocations refused. | [Measurements](performance.md#alpha-2-workload), 2026-12-28 |
| macOS 27 arm64 | Verified the source digest for Imager 2.1.0 and compared the generator and NoCloud headers with the pinned tree. Seven sample configuration checks and 101 image, packaging and documentation tests passed. Building the generator in Debian and booting the resulting guest require separate Linux checks. | Local runs, 2026-12-28 |
| Raspberry Pi OS Lite, QEMU virt, 512 MiB | Two offline starts on each architecture. Logged [peak memory and status latency](performance.md#constrained-offline-guest) during a separate preflight on the installed service. The real Imager 2.1.0 GUI also showed the local 32-bit catalog, logo, version and simulation limit. No storage target selected. | [64-bit](https://github.com/leMax6608/OpenLaserPi/actions/runs/52367261358/job/161974044953), [32-bit](https://github.com/leMax6608/OpenLaserPi/actions/runs/52367261343/job/161974043873), [32-bit catalog](https://github.com/leMax6608/OpenLaserPi/actions/runs/52366507079/job/161971427898) |
| macOS 27 arm64, installed Setup from a read-only DMG | An initial local build lacked a file needed by its Python runtime for TLS. The managed CPython 3.12.16 build completed the official OS download, reconstruction, digest checks and German ready page from the mounted app in 177.5 s. 266 installer, packaging, document and release tests passed. No Imager launch or media access. | Local run with [the matched server and kit](https://github.com/leMax6608/OpenLaserPi/actions/runs/52367261358), 2026-12-28 |
| macOS 27 arm64 | Nine GRBL firmware scenarios. In the laser-mode case the virtual X driver reached 250 steps with its PWM output low, then 500 steps with 1,194 PWM edges. No subsequent edges and a low virtual pin after M5. This uses one synthetic timer comparison. | [Firmware test](firmware.md), local run, 2026-12-28 |
| macOS 27 arm64, Chromium and WebKit | English USB setup, motion review and activation, held job, supervised resume, disconnect handling and German mobile setup including 320 px. Simulated controller and confirmation inputs. | Local runs, 2026-12-28 |
| Isolated arm64 Linux 6.12.117 guest, 2 virtual CPUs, Python 3.12.16 | Virtual USB CDC ACM and HID through dummy_hcd. Tested an unprivileged service, rejected setup, local setup in both stages, targeted device ACL, frame, 16-block job, pause and resume. Disconnect reported loss of the local device and unconfirmed stop. | Local integration, 2026-12-28. No physical buses, network or shared directories. |
| macOS 27 arm64 | USB control and scheduler integration, 1,090 Python passes and one Linux header test skipped. 47 Vitest cases passed. A separate local run passed 33 USB enrollment cases including altered files, session revocation and no automatic activation. | Local runs, 2026-12-28 |
| Linux 6.12.117 arm64 guest, Python 3.12.16 | 212 USB, API, local input and enrollment cases passed. Includes the [Grbl_Esp32](../hardware/grbl-esp32.md) model, independent scale comparison, active PWM reports and post-homing position. | Local runs, 2026-12-28. No physical or emulated ESP32 firmware. |
| macOS 27 arm64 | Three supervised USB workflows passed in each of Chromium and WebKit. Includes a virtual S30 survey and a personal 4 mm wood pair in Studio, a frame in the motion stage and the same job after a separate installation review. 137 worker and enrollment tests, 62 documentation and localization tests and 57 Vitest cases passed. | Local runs, 2026-12-28. All controller and keyboard data simulated. |
| Linux 6.12.117 arm64 guest | Repeated the 16-block run as an unprivileged user after renewing, revoking, checking loss of read access, and reinstalling a dedicated virtual keyboard permission. 246 integration and local-input tests passed, including credential revocation, maintenance and fault recovery. | Local runs, 2026-12-28. No physical devices. |
| macOS 27 arm64 | Backup and checkpoint tests including stripping historical USB permissions, 25 passed. Three Chromium USB flows and nine firmware scenarios passed. A re-uploaded Studio simulation was rejected by the USB preflight and by the worker. | Local runs, 2026-12-28 |
| macOS 27 arm64 | Desktop tests including package selection, consent resets, USB flags, old versions, SSH and changed installation responses. All 125 tests passed. | Local, 2026-12-28. Qt offscreen. |
| Raspberry Pi OS Lite 64-bit 2026-12-24 in an isolated VM, Debian 6.12.117 kernel, 2 virtual CPUs, Python 3.13.5, systemd 257 | Started with a read-only OS and RAM overlay, no guest networking except loopback. The target-side script rejected offline USB setup without acl. With acl installed, tested local install, explicit opt-in and repeat, health, preserved loopback, service restart once and dialout only. Used an alpha.2 server and unchanged alpha.1 wheel bytes with matching lock and updated pack metadata. | Local run, 2026-12-28. Guest swap units masked, no device access or physical Pi. |
| Studio direct manipulation, macOS arm64 | 13 numerical tests for work-plane geometry, anchored resizing, mirrors, groups, distribution and selection limits. Chromium and WebKit each passed 3 journeys covering touch, multi-selection, undo and a downloaded transformed cut with five exact motion blocks. Chromium also exercised two simultaneous touch contacts and the saved mixed-layer job. | Local runs, 2026-12-28 UTC. Browser input and virtual controller only. |
| Studio profile transfer and exported USB target marker | 313 Python tests on rerun including physical-profile binding, speed and step limits, uploaded copies with mismatched targets and archived previews. One initial timeout waiting for the virtual confirmation before homing (312 passed). Cause unconfirmed. Added fault and pending-review assertions. The same reset scenario passed 40 consecutive isolated trials without changing any timing guard. 76 client tests, 6 Chromium and 4 WebKit workflows passed, including German S30 protocol fixture, 4 mm stock and explicit template replacement. | macOS arm64, local runs 2026-12-28 UTC. No real device. |
| USB ownership and diagnostics in macOS arm64, Chromium and WebKit | 255 Python tests passed including an injected 300 ms observer stall, revocation during a hold, controller reports and an independent operator stop. Four USB journeys per browser passed, including phone pause and owner-only resume. | Local PTY simulations, 2026-12-28. No physical devices. |
| Linux arm64 multi-client tests and isolated virtual CDC/HID | 241 tests passed in the guest. The first independent unprivileged integration run stopped after homing and a missing test peer obscured the original reason. Fixed fault reporting, distinguished input starvation from unplug and repeated. The next run completed both stages, 16 blocks, pause, resume and removal with a latched fault. | Debian 6.12.117, CPython 3.12.16, guest-only USB endpoints. Original root cause undetermined. |
| XY positioning, macOS arm64, Chromium and WebKit | 341 Python tests, 86 frontend tests and 10 firmware scenarios passed. The emulator recorded X=300, Y=240, Z=0, PWM=0 for the isolated rectangle, then a temporary work offset without motion. Both browsers exercised the USB and signed work-coordinate paths. | Local, 2026-12-28. An early equality check exposed floating-point residue in reported work positions. After rounding telemetry only, the original assertion passed. |
| macOS 27 arm64, isolated Debian ARM64 kernel 6.12.117 | USB incident records, source lines, timing and bounded trace | 284 Python tests in the guest. The non-root virtual USB and HID exercise also completed with both authorization stages, 16 acknowledged and completed blocks, hold, resume and input removal. macOS passed 90 TypeScript tests, 85 protocol, localization and document tests, 10 firmware scenarios and four USB journeys in Chromium and WebKit. An initial strict browser locator matched the persistent alarm and the log. It now matches the exact log cell. No physical devices. | Local, 2026-12-29 UTC |
| Studio on macOS 27 arm64 | Node editing, independent contours and export | 113 Vitest tests including 23 node cases with mirrored rotation and 80,000 vertices. Five gesture journeys passed each in Chromium and WebKit. Downloaded coordinates, feed and power matched the six expected moves. German 390 px touch selection, SVG separation and project persistence passed. 62 document and localization checks passed. | Local, 2026-12-29 UTC |
| USB preflight on macOS 27 arm64 and isolated Debian ARM64 | Interrupted hash, frozen summary, stale session, corrupted file, long comment gaps and [zero-power transfer](performance.md#usb-worker-with-a-private-pty) | 317 Python checks passed in the guest including 60,005 blocks over an internal PTY. The separate Linux virtual-device exercise passed with an unprivileged service. On macOS, 166 scheduler, worker and job tests, seven additional integration cases and 26 inspection cases passed. No UART throughput or physical behavior was measured. | Local, 2026-12-29 UTC |
| macOS 27 arm64 | Closed contour ordering and pass ranges. 19 geometry tests, 12,000 seeded comparisons against Shapely 2.1.2 with GEOS 3.13.1 (3,241 valid sets and 8,759 rejected), zero discrepancies. German review, file download and touching-edge rejection passed in Chromium and WebKit. A separate PTY test compared every streamed program command with the approved export, including both passes of each outline. | Local, 2026-12-29 UTC, virtual devices only |
| macOS 27 arm64 | Planned moves and display sampling. 252 related Python and 116 frontend tests passed. English layer filtering and German 360 px inspection of 12,005 segments passed in Chromium and WebKit, including the final motion and file integrity. | Local, 2026-12-29 UTC, simulator |
| macOS 27 arm64 | Six WebKit journeys with the read-only G-code viewer, including a simulated S30 alarm at line 3, a broken file, last sampled line and nested cuts. All also passed in Chromium across focused runs. 20 source endpoint tests included session revocation and changed content. | Local, 2026-12-29 UTC, virtual devices |
| SCULPFUN S30, Raspberry Pi, physical USB, enclosure/interlock and optical output | Not run | Independent local review required |

Counts apply to the revision tested. The controller PTY is software. The browser test uses a disposable data directory and a faster virtual clock. No tests should target a live server or machine.

</details>
