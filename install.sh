#!/usr/bin/env bash
set -euo pipefail
umask 022
src=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
# shellcheck source=deployment/raspberry-pi/maintenance.sh
source "$src/deployment/raspberry-pi/maintenance.sh"

bind=127.0.0.1
serial=0
deps=0
rollback=0
check_only=0
wheels=
for argument in "$@"; do
    case "$argument" in
      --lan) bind=0.0.0.0 ;;
      --serial-diagnostics) serial=1 ;;
      --install-deps) deps=1 ;;
      --rollback) rollback=1 ;;
      --check) check_only=1 ;;
      --wheelhouse=*) wheels=${argument#*=} ;;
      --help) echo "install.sh [--check] [--install-deps] [--lan] [--serial-diagnostics] [--wheelhouse=/path] [--rollback]"; exit 0 ;;
      *) fail "Unknown option: $argument" ;;
    esac
done
require_system
if (( check_only && (rollback || deps) )); then fail "Use --check separately."; fi
# Prevent a job from starting during dependency or runtime preparation.
if (( ! check_only )) && [[ -f $base/managed ]]; then guard_maintenance; fi
if (( deps )); then
    echo OLP_STAGE=packages
    apt-get update
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends python3 python3-venv ca-certificates curl
fi
python3 -I -c 'import sys,venv;sys.exit(not ((3,11)<=sys.version_info[:2]<=(3,14)))' || fail "Install Python 3.11–3.14 and python3-venv."
command -v curl >/dev/null || fail "Install curl or use --install-deps."
if (( rollback )); then
    [[ -L $base/previous && -f $base/previous.sqlite ]] || fail "No rollback snapshot."
    previous=$(readlink -f "$base/previous")
    [[ -d $previous && $previous == "$base"/releases/* ]] || fail "Missing previous build."
    enter_maintenance
    snapshot_db "$base/replaced-$(date +%s).sqlite"
    rm -f -- "$data/state.sqlite-shm" "$data/state.sqlite-wal"
    install -o openlaserpi -g openlaserpi -m 0600 "$base/previous.sqlite" "$data/state.sqlite"
    point_to "$previous"
    systemctl restart openlaserpi
    wait_healthy || fail "Rollback needs review. See journalctl -u openlaserpi."
    echo "Previous build and database restored. Current files preserved."
    exit 0
fi
[[ -f $src/frontend/dist/index.html ]] || fail "Download a server archive or run make build on the build host."
if [[ -f "$src/SHA256SUMS" ]]; then python3 -I "$src/scripts/package_server.py" --verify; fi
[[ $(df -Pk /var | awk 'END {print $4}') -ge 524288 ]] || fail "At least 512 MiB of free space required."
version=$(python3 -I "$src/scripts/package_server.py" --version)
build_id=$(python3 -I "$src/scripts/package_server.py" --manifest | sha256sum | cut -c1-16)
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
    printf "OLP_HOST=%s\nOLP_PORT=8787\nOLP_SERIAL_DIAGNOSTICS=%s\n" "$bind" "$serial" > "$config/server.env"
    chown root:openlaserpi "$config/server.env"
    chmod 0640 "$config/server.env"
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
    echo OLP_STAGE=runtime
    python3 -I -m venv "$dest/venv"
    args=(--isolated --disable-pip-version-check install --only-binary=:all: --require-hashes --no-cache-dir)
    if [[ -n $wheels ]]; then args+=(--no-index "--find-links=$wheels"); fi
    "$dest/venv/bin/python" -I -m pip "${args[@]}" -r "$dest/deployment/requirements.txt"
    "$dest/venv/bin/python" -I -m pip check
    "$dest/venv/bin/python" -I -c 'import sys; sys.path.insert(0,sys.argv[1]); from openlaserpi.main import app; from openlaserpi.configuration.profiles import builtin_profiles; assert builtin_profiles()' "$dest/backend"
    touch "$dest/ready"
fi
current=$(readlink -f "$base/current" || true)
if [[ $current == "$dest" ]] && systemctl is-active --quiet openlaserpi && health >/dev/null; then
    echo "Already installed and healthy."
    exit 0
fi
echo OLP_STAGE=maintenance
enter_maintenance
if [[ -d "$current" && $current != "$dest" && -e $data/state.sqlite ]]; then
    snapshot_db "$base/previous.sqlite"
    ln -sfn "$current" "$base/previous"
fi
echo OLP_STAGE=service
point_to "$dest"
systemctl enable openlaserpi
systemctl restart openlaserpi
if ! wait_healthy; then
    systemctl stop openlaserpi
    fail "Health verification failed. Check journalctl -u openlaserpi and use --rollback for an existing installation."
fi
echo "OpenLaserPi is healthy. Use port 8787 or your configured port."
if [[ -e $data/private/setup-code ]]; then
    echo "For initial LAN setup read /var/lib/openlaserpi/private/setup-code locally as root."
fi
