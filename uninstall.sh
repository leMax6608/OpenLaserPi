#!/usr/bin/env bash
set -euo pipefail
src=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
# shellcheck source=deployment/raspberry-pi/maintenance.sh
source "$src/deployment/raspberry-pi/maintenance.sh"
if [[ ${1:-} == --help ]]; then echo "uninstall.sh [--purge --confirm-data-loss]"; exit 0; fi
purge=0
if [[ $# -eq 2 && $1 == --purge && $2 == --confirm-data-loss ]]; then purge=1
elif [[ $# -ne 0 ]]; then fail "Use --purge --confirm-data-loss to erase all local data."; fi
require_system
if [[ ! -f "$base/managed" ]]; then echo "No managed installation."; exit 0; fi
# Coordinate with the local enrollment tool. Once removed the trusted
# helper would no longer be available to revoke a dedicated keyboard ACL.
if [[ -d $config ]]; then
    exec 8<"$config"
    flock -n 8 || fail "An active USB session or local review must end before removal."
    if [[ -e "$config/commission.json" || -L "$config/commission.json" ]]; then
        fail "Isolate the machine and revoke local permission first with sudo /opt/openlaserpi/current/deployment/raspberry-pi/usb_setup.py remove"
    fi
fi
enter_maintenance
if [[ -f $unit ]]; then systemctl disable openlaserpi; rm -f -- "$unit"; systemctl daemon-reload; fi
rm -rf -- "$base/releases"
rm -f -- "$base/current" "$base/previous"
if (( purge )); then
    rm -rf -- "$data" "$config" "$base"
    if id openlaserpi >/dev/null 2>&1; then userdel openlaserpi; fi
    echo "Data, configuration, rollback snapshots and service removed."
else
    echo "Service removed. Preserved $data, $config, rollback data and the service account."
fi
