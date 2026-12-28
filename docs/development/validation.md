# Validation log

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
| SCULPFUN S30, Raspberry Pi, physical USB, enclosure/interlock and optical output | Not run | Independent local review required |

Counts apply to the revision tested. The controller PTY is software. The browser test uses a disposable data directory and a faster virtual clock. No tests should target a live server or machine.
