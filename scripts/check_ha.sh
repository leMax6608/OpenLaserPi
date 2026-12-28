#!/usr/bin/env bash
# Join two off-network containers on one private loopback. Nothing listens on the host.
set -euo pipefail
test "$GITHUB_ACTIONS" = true
test "$RUNNER_ENVIRONMENT" = github-hosted
image=ghcr.io/home-assistant/home-assistant:2026.12.3@sha256:fa89e5dd48140095bf5294949a4c8fdf5fd1bcf25bd2ef5b94638a68a140bbae
docker pull "$image"
bridge=$(mktemp -d)
container=olp-fixture-$$
cleanup() {
    docker rm -f "$container" >/dev/null 2>&1 || true
    sudo rm -rf -- "$bridge"
}
trap cleanup EXIT
sudo chown 65534:65534 "$bridge"
docker run -d --name "$container" --network none --cap-drop=ALL --security-opt=no-new-privileges \
  -v "$bridge:/bridge" olp-workshop /work/app/bin/python scripts/ha_fixture.py
for attempt in $(seq 1 50); do
    if sudo test -f "$bridge/ready"; then break; fi
    if [ "$(docker inspect -f '{{.State.Running}}' "$container")" != true ]; then
        docker logs "$container"
        exit 1
    fi
    sleep 1
done
sudo test -f "$bridge/ready"
docker run --rm --network "container:$container" --user 65534:65534 --cap-drop=ALL \
  --security-opt=no-new-privileges --entrypoint python3 -w /tmp -e HOME=/tmp \
  -v "$bridge:/bridge" -v "$PWD/scripts/check_home_assistant.py:/test.py:ro" \
  "$image" /test.py
