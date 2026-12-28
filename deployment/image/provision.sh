#!/usr/bin/env bash
# Runs only on the prepared image. Never forces a retry over an existing installation.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
seed=/usr/local/share/openlaserpi-seed
[[ $EUID -eq 0 && $(pwd -P) == "$seed" ]]
case "$(dpkg --print-architecture)" in
    arm64) ;;
    armhf) [[ $(uname -m) =~ ^(armv7l|armv8l|aarch64)$ ]] ;;
    *) exit 1 ;;
esac
[[ ! -e /opt/openlaserpi && ! -e /var/lib/openlaserpi && ! -e /etc/openlaserpi ]]
( set -o noclobber; echo "Automatic provisioning attempted" > attempted )
sha256sum --check --quiet SHA256SUMS
stage=$(mktemp -d /var/tmp/openlaserpi-firstboot.XXXXXXXXXXXX)
trap 'rm -rf -- "$stage"' EXIT
tar --no-same-owner --no-same-permissions -xzf server.tar.gz -C "$stage"
build=("$stage"/openlaserpi-*)
[[ ${#build[@]} == 1 && -d ${build[0]} ]]
digest=$(awk '$2 == "wheels.zip" { print $1 }' SHA256SUMS)
bash "${build[0]}/install.sh" --offline="$seed/wheels.zip" --sha256="$digest"
echo "OpenLaserPi installed on loopback. Use a verified SSH tunnel for setup." > completed
cat completed
