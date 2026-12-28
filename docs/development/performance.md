# Performance measurements

Run `make benchmark` after [installing the development dependencies](../../README.md#run-from-source). For the large case run `uv run --locked python scripts/benchmark.py --moves 240000` with the built web application. The Linux packages workflow retains both JSON reports for each architecture.

The script launches a new, isolated uvicorn process bound to an OS-assigned loopback port with the production SPA. Time to health includes the Python imports, migrations and first health request. It samples process memory and CPU over a ten-second idle interval before setup. It then creates a temporary administrator with a random password, uploads alternating 1 mm simulated travel moves with zero output, queues them and measures a full preflight. It never starts a job. While waiting it reads status repeatedly, using a fresh local HTTP connection per request. No measurements leave the host. The server process removes its state on shutdown.

## Observations

Local baseline on 2026-12-28 at `42cad9c`, macOS 27 arm64, ten logical CPUs, Python 3.12.16. One process per row on a shared workstation under variable load. These are individual samples. Compare timings only with similar hardware and workload.

| Blocks | Health (ms) | Idle CPU | Idle RSS (MiB) | Sampled peak RSS (MiB) | Preflight (s) | Probes | Median / p95 / max (ms) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 60,002 | 535 | 0.2% | 69.8 | 107.9 | 0.760 | 12 | 35.66 / 66.19 / 66.19 |
| 240,002 | 4,223 | 0.2% | 69.8 | 111.6 | 3.107 | 44 | 40.76 / 56.61 / 78.86 |

Both inputs produced 7,500 sampled preview segments. Every block passed through the interpreter. At this revision, gzip at level six across all JavaScript files, including deferred routes, totaled 163 KiB.

RSS is the resident size of the child process, including mapped libraries. The peak column samples the post-upload and preflight phases, not the password setup, camera, rendering, browser or desktop installer. A short-lived allocation may be missed. Process CPU is a percentage of one logical core. Startup varies with storage cache and other activity. The numerical workload does not model every input, parser branch or serial timing. There is no real-time guarantee or Raspberry Pi qualification here. Record separate physical measurements of memory pressure, thermal throttling, USB timing and sustained operation on each host.
