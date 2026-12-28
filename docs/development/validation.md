# Validation log

| Environment | Scope | Evidence |
| --- | --- | --- |
| macOS 27.0.1 arm64, Python 3.12.16, Node 24.24.0 | 101 Python tests and 2 browser-catalog unit tests, checks and production build | Local run, 2026-12-28 |
| Playwright Chromium 1.66.1 | Clean setup, EN/DE, mobile, tablet, desktop, real server, controls, alarm, re-login, upload, hold across refresh, abort and completion | Local run, 2026-12-28 |
| Ubuntu 24.04 hosted runner | Foundation checks and simulation | [Quality 52256927992](https://github.com/leMax6608/OpenLaserPi/actions/runs/52256927992) |
| SCULPFUN S30, Raspberry Pi, physical USB, enclosure/interlock and optical output | Not run | Independent local review required |

Counts apply to the revision tested. The controller PTY is software. The browser test uses a disposable data directory and a faster virtual clock. No tests should target a live server or machine.
