#!/usr/bin/env bash
# Private X display, no block devices and no route to the host or internet.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "$(id -u)" != 0
test -d "$1" && test ! -L "$1"
folder=$(realpath "$1")
test -f "$folder/OpenLaserPi.rpi-imager-manifest"
mkdir -p .tmp/imager-evidence
docker build --progress plain --tag olp-imager-test scripts/imager
# Imager 2.1 polls for an active interface even for a file:// catalog. Supply
# an isolated link with no gateway, no peers and no external network access.
network=$(docker network create --internal --driver bridge \
  --opt com.docker.network.bridge.gateway_mode_ipv4=isolated \
  "imager-${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}-$$")
trap 'docker network rm "$network" >/dev/null' EXIT
timeout 105s docker run --rm --init --read-only --network "$network" \
  --user "$(id -u):$(id -g)" --pids-limit 180 --memory=1400m \
  --cap-drop=ALL --security-opt=no-new-privileges \
  --tmpfs /tmp:rw,nosuid,nodev,size=250m,mode=1777 \
  -v "$folder:$folder:ro" -v "$PWD/.tmp/imager-evidence:/evidence" \
  olp-imager-test "$folder/OpenLaserPi.rpi-imager-manifest"
