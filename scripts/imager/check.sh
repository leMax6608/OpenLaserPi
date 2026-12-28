#!/usr/bin/env bash
# The official Imager gets a private X display, no block devices and no networking.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "$(id -u)" != 0
test -d "$1" && test ! -L "$1"
folder=$(realpath "$1")
test -f "$folder/OpenLaserPi.rpi-imager-manifest"
mkdir -p .tmp/imager-evidence
docker build --progress plain --tag olp-imager-test scripts/imager
timeout 105s docker run --rm --init --read-only --network none \
  --user "$(id -u):$(id -g)" --pids-limit 180 --memory=1400m \
  --cap-drop=ALL --security-opt=no-new-privileges \
  --tmpfs /tmp:rw,nosuid,nodev,size=250m,mode=1777 \
  -v "$folder:$folder:ro" -v "$PWD/.tmp/imager-evidence:/evidence" \
  olp-imager-test "$folder/OpenLaserPi.rpi-imager-manifest"
