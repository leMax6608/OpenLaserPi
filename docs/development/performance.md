# Performance measurements

Run `make benchmark` after [installing the development dependencies](../../README.md#run-from-source). For the large case run `uv run --locked python scripts/benchmark.py --moves 240000` with the built web application. The Linux packages workflow retains both JSON reports for each architecture.

The script launches a new, isolated uvicorn process bound to an OS-assigned loopback port with the production SPA. Time to health includes the Python imports, migrations and first health request. It samples process memory and CPU over a ten-second idle interval before setup. It then creates a temporary administrator with a random password, uploads alternating 1 mm simulated travel moves with zero output, queues them and measures a full preflight. It never starts a job. While waiting it reads status repeatedly, using a fresh local HTTP connection per request. No measurements leave the host. The server process removes its state on shutdown.

## Initial web transfer

On 2026-12-29, in the development build based on `da348e1`, the production entry, runtime and initial stylesheet occupied 545,064 bytes. Both loopback HTTP runs with `Accept-Encoding: gzip` received 175,996 bytes of response bodies, a reduction of 67.7%. The server read prebuilt streams from disk. The browser can reuse unchanged content-addressed modules across sessions. An upgrade fetches a fresh HTML entry even if the packaged timestamps match.

Reproduce with `make benchmark`. The `firstLoad` fields follow the Vite entry's static import graph, compare every decoded body with its build output, and count immutable responses. This excludes fonts, header bytes, images, API calls and lazy pages. It measures bytes rather than end-to-end page load time. The separate `jsGzipKiB` metric compresses every JS module, even those skipped at sign-in.

The same sessions ran the zero-output preflight workload on macOS 27 arm64, ten logical CPUs, Python 3.12.16 with ten seconds idle. The 60,002-block input took 0.581 s, with 73.9 MiB idle and 114.0 MiB sampled peak RSS. The 240,002-block input took 2.113 s, with 73.9 MiB idle and 116.1 MiB sampled peak RSS. Both returned 7,501 sampled segments. Timings depend on other activity and cannot be extrapolated to a Pi.

## Observations

Local baseline on 2026-12-28 at `42cad9c`, macOS 27 arm64, ten logical CPUs, Python 3.12.16. One process per row on a shared workstation under variable load. These are individual samples. Compare timings only with similar hardware and workload.

| Blocks | Health (ms) | Idle CPU | Idle RSS (MiB) | Sampled peak RSS (MiB) | Preflight (s) | Probes | Median / p95 / max (ms) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 60,002 | 535 | 0.2% | 69.8 | 107.9 | 0.760 | 12 | 35.66 / 66.19 / 66.19 |
| 240,002 | 4,223 | 0.2% | 69.8 | 111.6 | 3.107 | 44 | 40.76 / 56.61 / 78.86 |

Both inputs produced 7,500 sampled preview segments. Every block passed through the interpreter. At this revision, gzip at level six across all JavaScript files, including deferred routes, totaled 163 KiB.

RSS is the resident size of the child process, including mapped libraries. The peak column samples the post-upload and preflight phases, not the password setup, camera, rendering, browser or desktop installer. A short-lived allocation may be missed. Process CPU is a percentage of one logical core. Startup varies with storage cache and other activity. The numerical workload does not model every input, parser branch or serial timing. There is no real-time guarantee or Raspberry Pi qualification here. Record separate physical measurements of memory pressure, thermal throttling, USB timing and sustained operation on each host.

## Hosted Linux results

[Linux packages 52282614680](https://github.com/leMax6608/OpenLaserPi/actions/runs/52282614680) at `050a034` on 2026-12-28. GitHub-hosted Ubuntu 24.04 with kernel 7.0.0-1020-azure, four logical CPUs and Python 3.12.3. Temporary state on the runner. No USB or camera. Both jobs also exercised the separately installed native service and container.

| System | Blocks | Health (ms) | Idle CPU | Idle RSS (MiB) | Sampled peak RSS (MiB) | Preflight (s) | Probes | Median / p95 / max (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [aarch64](https://github.com/leMax6608/OpenLaserPi/actions/runs/52282614680/job/161686342714) | 60,002 | 1,178 | 0.2% | 70.4 | 74.7 | 0.799 | 12 | 47.50 / 52.99 / 52.99 |
| aarch64 | 240,002 | 469 | 0.1% | 66.1 | 78.0 | 2.903 | 41 | 47.48 / 57.68 / 63.18 |
| [x86_64](https://github.com/leMax6608/OpenLaserPi/actions/runs/52282614680/job/161686343045) | 60,002 | 990 | 0.1% | 72.0 | 76.4 | 0.710 | 12 | 36.82 / 52.31 / 52.31 |
| x86_64 | 240,002 | 384 | 0.1% | 67.6 | 79.6 | 2.573 | 38 | 44.01 / 57.36 / 67.96 |

After streaming verified preview inputs and eliminating duplicate JSON conversion, an additional local run of 240,002 blocks took 1.742 s. Startup took 436 ms, idle CPU was 0.2%, RSS was 70.2 MiB at idle and up to 109.9 MiB sampled. For 23 probes median / p95 / maximum were 41.98 / 63.82 / 65.83 ms. The same shared macOS host was used. These individual measurements do not establish a speedup.

## Alpha 2 workload

Local development runs on 2026-12-28 at `2fe928c` with the shared measurement function, macOS 27 arm64, ten logical CPUs, Python 3.12.16 and the production web build. Each row used a fresh empty directory and an independent simulator. Combined gzip size across JavaScript files was 215.6 KiB.

| Blocks | Health (ms) | Idle CPU | Idle RSS (MiB) | Sampled peak RSS (MiB) | Preflight (s) | Probes | Median / p95 / max (ms) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 60,002 | 374 | 0.1% | 72.0 | 109.3 | 0.537 | 7 | 61.17 / 72.77 / 72.77 |
| 240,002 | 334 | 0.2% | 72.1 | 111.7 | 2.075 | 21 | 75.56 / 87.20 / 88.53 |

### USB worker with a private PTY

Use `OLP_TEST_STREAM_LONG=1 uv run --locked python -m pytest -qs tests/integration/test_usb_worker.py -k long_zero` on a Unix development host. It opens an internal pseudo-terminal pair. There is no device argument. A fixed synthetic peer acknowledges every line, with no wire delay, motion planner or actual machine. A normal test run uses 1,205 blocks. The longer variant submits 60,005 zero-power blocks (900,038 bytes), checks every move count and requires synchronization and final position checks.

| Local test, Python 3.12.16 on 2026-12-29 UTC | Full preflight | Additional standalone reparse for comparison | Worker digest and summary check | Submitted to final checked idle | Status requests |
| --- | ---: | ---: | ---: | ---: | ---: |
| macOS 27 arm64 | 1.9456 s | 2.6825 s | 0.568 ms | 18.735 s | 83 |
| Debian 6.12.117 arm64 guest, 2 virtual CPUs, 1 GiB RAM | 1.0792 s | 0.7788 s | 0.398 ms | 13.761 s | 63 |

These are single observations on a shared Apple Silicon development host. The extra reparse measures the fallback path for a standalone operation with no verified review. The worker digest timing excludes disk I/O, authorization, optional snapshots and live firmware checks. The final time includes fresh checks over the virtual connection and parsing while sending. Host load, scheduling, controller buffers, UART, USB latency, feed and acceleration can all dominate a physical transfer. The times cannot predict Raspberry Pi or laser performance.

### Constrained offline guest

The image workflow boots an isolated QEMU virt guest twice with two virtual CPUs, 512 MiB of RAM, software emulation and a Debian test kernel. It checks the installed service and empty account tables on both starts. Only then does a test script in the private guest copy use a temporary administrator and run the same 60,002-block preflight against the installed systemd service. No job starts. It checks that the simulator stays idle and the service PID remains unchanged. The application, OS image and desktop recipe contain neither the workload nor the account.

The `guest-memory-ARCH` workflow artifact records guest observations in JSON. The service high water mark uses Linux [VmHWM](https://docs.kernel.org/filesystems/proc.html) and covers the whole server process lifetime including password hashing. Guest swap usage is a system-wide sample at the end. Reported usable memory excludes kernel reservations. Emulation, guest time and the host runner influence the timings. These figures cannot predict physical Pi performance or serial timing.

Both images completed this check on 2026-12-28 at [`19b3609`](https://github.com/leMax6608/OpenLaserPi/commit/19b36091595bf634f1d8c73cb65f2fc0d31667f3). Each guest ran Raspberry Pi OS Lite (Trixie), Python 3.13.5 and Linux 6.12.122. The 64-bit guest used the arm64 kernel on an ARM64 runner. The 32-bit guest used the armmp kernel on an x86-64 runner. We measured a single run on each host. Differences in emulation cost make direct speed comparisons unreliable.

| Guest | Usable RAM (MiB) | Idle RSS (MiB) | Lifetime peak (MiB) | Preflight (s) | Status probes | Median / p95 / max (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [64-bit](https://github.com/leMax6608/OpenLaserPi/actions/runs/52367261358/job/161974044953) | 466.3 | 69.1 | 101.0 | 16.651 | 131 | 100.42 / 125.80 / 155.59 |
| [32-bit](https://github.com/leMax6608/OpenLaserPi/actions/runs/52367261343/job/161974043873) | 486.2 | 49.6 | 81.6 | 42.208 | 299 | 76.67 / 95.73 / 139.96 |

Both previews contained 7,500 sampled segments. The final guest swap reading was zero in both runs. This workload excludes cameras, a local browser, raster conversion, a USB controller and real-time motion.
