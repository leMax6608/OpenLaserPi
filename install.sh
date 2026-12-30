#!/usr/bin/env bash
set -euo pipefail
umask 022
src=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
# shellcheck source=deployment/raspberry-pi/maintenance.sh
source "$src/deployment/raspberry-pi/maintenance.sh"

# shellcheck source=deployment/raspberry-pi/runtime.sh
source "$src/deployment/raspberry-pi/runtime.sh"

bind=127.0.0.1
serial=0
control=0
config_changed=0
deps=0
rollback=0
check_only=0
wheels=
offline=
checksum=
for argument in "$@"; do
    case "$argument" in
      --lan) bind=0.0.0.0 ;;
      --serial-diagnostics) serial=1 ;;
      --serial-control) serial=1; control=1 ;;
      --install-deps) deps=1 ;;
      --rollback) rollback=1 ;;
      --check) check_only=1 ;;
      --offline=*) offline=${argument#*=} ;;
      --sha256=*) checksum=${argument#*=} ;;
      --wheelhouse=*) wheels=${argument#*=} ;;
      --help) echo "install.sh [--check] [--install-deps] [--lan] [--serial-diagnostics | --serial-control] [--offline=/path/pack.zip --sha256=DIGEST | --wheelhouse=/path] [--rollback]"; exit 0 ;;
      *) fail "Unknown option: $argument" ;;
    esac
done
if [[ -n $offline || -n $checksum ]]; then
    [[ -n $offline && $checksum =~ ^[a-f0-9]{64}$ ]] || fail "Supply --offline and a trusted --sha256 digest."
    [[ -z $wheels && $deps == 0 && $rollback == 0 ]] || fail "Prepare OS prerequisites separately before --offline."
fi
if [[ -n $wheels && ( $wheels != /* || ! -d $wheels ) ]]; then fail "Expected a local absolute wheel path."; fi
require_system
arch=$(dpkg --print-architecture)
if [[ $arch == armhf && -z $offline && $rollback == 0 ]]; then
    fail "Experimental ARMv7 requires a matching Debian wheel pack with --offline and --sha256."
fi
if (( check_only && (rollback || deps) )); then fail "Use --check separately."; fi
if (( rollback && control )); then fail "Configure USB separately after rollback."; fi
# Prevent a job from starting during dependency or runtime preparation.
if (( ! check_only )) && [[ -f $base/managed ]]; then guard_maintenance; fi
if (( deps )); then
    echo OLP_STAGE=packages
    apt-get update
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends python3 python3-venv ca-certificates curl
    if (( control )); then DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends acl; fi
fi
python3 -I -c 'import sys,venv;sys.exit(not ((3,11)<=sys.version_info[:2]<=(3,14)))' || fail "Install Python 3.11–3.14 and python3-venv."
command -v curl >/dev/null || fail "Install curl or use --install-deps."
if (( rollback )); then
    rollback_installation
    exit 0
fi
[[ -f $src/frontend/dist/index.html ]] || fail "Download a server archive or run make build on the build host."
if [[ -f "$src/SHA256SUMS" ]]; then python3 -I "$src/scripts/package_server.py" --verify; fi
[[ $(df -Pk /var | awk 'END {print $4}') -ge 524288 ]] || fail "At least 512 MiB of free space required."
version=$(python3 -I "$src/scripts/package_server.py" --version)
if [[ -n $offline ]]; then
    offline_tmp=$(mktemp -d /var/tmp/openlaserpi-wheels.XXXXXXXXXXXX)
    wheels="$offline_tmp/wheels"
    prepare_wheels "$src" "$offline" "$checksum" "$wheels"
fi
build_id=$(
    {
        python3 -I "$src/scripts/package_server.py" --manifest
        python3 -I -c 'import sys,sysconfig;print(sys.implementation.cache_tag,sysconfig.get_platform())'
        if [[ $arch == armhf ]]; then echo "$checksum"; fi
    } | sha256sum | cut -c1-16
)
dest="$base/releases/$version-$build_id"
echo "Verified source tree $version-$build_id on $(dpkg --print-architecture)"
if (( check_only )); then exit 0; fi
if [[ -e "$base" && ! -f $base/managed ]]; then fail "Unmanaged installation directory. Inspect $base first."; fi
if ! id openlaserpi >/dev/null 2>&1; then
    useradd --system --user-group --home-dir "$data" --shell /usr/sbin/nologin openlaserpi
elif [[ $(getent passwd openlaserpi | cut -d: -f6) != "$data" ]]; then
    fail "Unrelated openlaserpi account exists."
fi
install -d -m 0755 "$base" "$base/releases"
install -d -m 0700 -o openlaserpi -g openlaserpi "$data"
install -d -m 0750 -g openlaserpi "$config"
touch "$base/managed"
if [[ ! -e "$config/server.env" ]]; then
    printf "OLP_HOST=%s\nOLP_PORT=8787\nOLP_SERIAL_DIAGNOSTICS=%s\nOLP_SERIAL_CONTROL=%s\n" "$bind" "$serial" "$control" > "$config/server.env"
    chown root:openlaserpi "$config/server.env"
    chmod 0640 "$config/server.env"
elif (( control )) && { ! grep -qx OLP_SERIAL_CONTROL=1 "$config/server.env" || ! grep -qx OLP_SERIAL_DIAGNOSTICS=1 "$config/server.env"; }; then
    echo "Enabling the supervised USB workflow. No device has been enrolled."
    [[ -f "$config/server.env" && ! -L "$config/server.env" ]] || fail "Inspect the server environment first."
    updated=$(mktemp "$config/.usb.XXXXXXXX")
    sed -E '/^OLP_SERIAL_(CONTROL|DIAGNOSTICS)=/d' "$config/server.env" > "$updated"
    printf '\nOLP_SERIAL_DIAGNOSTICS=1\nOLP_SERIAL_CONTROL=1\n' >> "$updated"
    chown root:openlaserpi "$updated"
    chmod 0640 "$updated"
    mv -T "$updated" "$config/server.env"
    config_changed=1
else
    echo "Preserving $config/server.env and existing access settings."
fi
if grep -qx OLP_SERIAL_DIAGNOSTICS=1 "$config/server.env"; then
    getent group dialout >/dev/null || fail "Missing dialout group."
    usermod -a -G dialout openlaserpi
fi
if [[ ! -f $dest/ready ]]; then
    install -d -m 0755 "$dest"
    cd "$src"
    python3 -I scripts/package_server.py --manifest > "$dest/SHA256SUMS"
    while read -r hash file; do
        [[ "$hash" =~ ^[a-f0-9]{64}$ && "$file" != /* && "$file" != *..* ]] || fail "Invalid release manifest."
        install -D -m 0644 "$file" "$dest/$file"
    done < "$dest/SHA256SUMS"
    (cd "$dest" && sha256sum --check --quiet SHA256SUMS)
    chmod 0755 "$dest/deployment/raspberry-pi/usb_setup.py" "$dest/deployment/raspberry-pi/network.sh"
    echo OLP_STAGE=runtime
    pins="$dest/deployment/requirements.txt"
    if [[ -n $offline ]]; then pins="$wheels/requirements.txt"; fi
    install_runtime "$dest" "$dest/venv" "$wheels" "$pins"
    touch "$dest/ready"
fi
current=$(readlink -f "$base/current" || true)
if [[ $current == "$dest" && $config_changed == 0 ]] && systemctl is-active --quiet openlaserpi && server_ready; then
    echo "Already installed and healthy."
    exit 0
fi
echo OLP_STAGE=maintenance
if [[ -d "$current" && $current != "$dest" && -e $data/state.sqlite ]]; then
    stop_for_checkpoint
    record_checkpoint save "$dest" "$current" "$dest"
    restart_original=0
else
    enter_maintenance
fi
echo OLP_STAGE=service
point_to "$dest"
systemctl enable openlaserpi
systemctl restart openlaserpi
if ! wait_healthy; then
    systemctl stop openlaserpi
    fail "Health verification failed (API or web application). Check journalctl -u openlaserpi and use --rollback for an existing installation."
fi
echo "OpenLaserPi is healthy. Use port 8787 or your configured port."
if [[ -e $data/private/setup-code ]]; then
    echo "For initial LAN setup read /var/lib/openlaserpi/private/setup-code locally as root."
fi
