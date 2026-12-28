#!/usr/bin/env bash
# Examine a private, regular partition file in a disposable hosted VM.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
arch=${2:?}
case "$arch:$(uname -m)" in
    arm64:aarch64) platform=linux/arm64 ;;
    armhf:x86_64) platform=linux/arm/v7 ;;
    *) echo "Unexpected architecture or host" >&2; exit 1 ;;
esac
test "$(id -u)" != 0
source_dir=$(pwd -P)
cd "$1"
test -f root && test ! -L root
systemd-analyze verify openlaserpi-firstboot.service openlaserpi-firstboot.timer
mkdir -p userspace/var/lib userspace/tmp
# Extract only the required directories. No filesystem is ever mounted.
for part in 'usr userspace' 'etc userspace' 'var/lib/dpkg userspace/var/lib'; do
    /usr/sbin/debugfs -R "rdump /$part" root 2>>rdump.log
done
for component in bin sbin lib; do
    ln -s "usr/$component" "userspace/$component"
done
test -f userspace/usr/bin/python3.13
test -f userspace/etc/os-release
test -f userspace/var/lib/dpkg/status
test -f userspace/usr/local/share/openlaserpi-seed/wheels.zip
systemd-analyze verify userspace/etc/systemd/system/openlaserpi-firstboot.{service,timer}
test -L userspace/etc/systemd/system/timers.target.wants/openlaserpi-firstboot.timer
image=$(tar -C userspace --owner=0 --group=0 -cf - . | docker image import --platform "$platform" -)
trap 'docker image rm "$image" >/dev/null' EXIT
docker run --rm --platform "$platform" --env "OLP_TEST_ARCH=$arch" --network none --read-only --cap-drop=ALL --security-opt=no-new-privileges \
  --tmpfs /tmp:rw,exec,nosuid,size=900m \
  -v "$source_dir/scripts/check_wheels.py:/check.py:ro" "$image" /bin/bash -euo pipefail -c '
    test "$(dpkg --print-architecture)" = "$OLP_TEST_ARCH"
    cd /usr/local/share/openlaserpi-seed
    sha256sum --check SHA256SUMS
    tar -xzf server.tar.gz -C /tmp
    release=(/tmp/openlaserpi-*)
    python3 -I "${release[0]}/scripts/package_server.py" --verify
    source "${release[0]}/deployment/raspberry-pi/runtime.sh"
    digest=$(grep "  wheels.zip$" SHA256SUMS | cut -c1-64)
    prepare_wheels "${release[0]}" wheels.zip "$digest" /tmp/verified
    install_runtime "${release[0]}" /tmp/app /tmp/verified /tmp/verified/requirements.txt
    grep "^PRETTY_NAME=" /etc/os-release
    python3 --version
    cd /tmp
    PYTHONPATH="${release[0]}/backend" /tmp/app/bin/python /check.py
'
bash "$source_dir/scripts/vm/boot.sh" "$arch"
mkdir -p "$source_dir/reports"
cp guest-memory.json "$source_dir/reports/guest-$arch.json"
