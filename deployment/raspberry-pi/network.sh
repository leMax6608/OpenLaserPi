#!/usr/bin/env bash
# Run only from a root-owned native installation. Never source server.env.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
umask 077
here=/opt/openlaserpi/current/deployment/raspberry-pi
# shellcheck source=deployment/raspberry-pi/maintenance.sh
source "$here/maintenance.sh"

mode=
locale=--en
for arg in "$@"; do
    case "$arg" in
        --local|--lan) [[ -z "$mode" ]] || exit 1; mode=$arg ;;
        --de|--en) locale=$arg ;;
        *) echo "network.sh --lan|--local [--de|--en]" >&2; exit 1 ;;
    esac
done
say() { if [[ $locale == --de ]]; then printf '%s\n' "$2"; else printf '%s\n' "$1"; fi; }
[[ -n $mode ]] || { echo "network.sh --lan|--local [--de|--en]" >&2; exit 1; }
if (( EUID != 0 )); then
    say "Run this command with sudo on the server." "Führe den Befehl mit sudo auf dem Pi aus." >&2
    exit 1
fi
require_system
if [[ -e $guard || -L $guard ]]; then
    say "Maintenance is active. Check the service before retrying." "Wartung aktiv. Prüfe den Dienst vor dem nächsten Versuch." >&2
    exit 1
fi
if [[ ! -f $base/managed || ! -d $config || ! -O $config || -L $config ]] ||
    [[ -n $(find "$config" -maxdepth 0 -perm /022 -print) ]] ||
    ! systemctl is-active --quiet openlaserpi; then
    say "Check the managed service and configuration permissions." "Prüfe den installierten Dienst und die Rechte am Konfigurationsordner." >&2
    exit 1
fi

env_file=$config/server.env
work=$(mktemp -d "$config/.network.XXXXXXXXXXXX")
restore=0
finish_network() {
    local failed=0
    if (( restore )); then
        if systemctl stop openlaserpi && mv -fT "$work/original" "$env_file" &&
            systemctl start openlaserpi && wait_healthy; then
            say "Start failed. Restored the previous configuration." "Start fehlgeschlagen. Vorherige Einstellungen wiederhergestellt." >&2
        else
            say "Recovery failed. Check server.env and journalctl -u openlaserpi." "Wiederherstellung fehlgeschlagen. Prüfe server.env und journalctl -u openlaserpi." >&2
            failed=1
        fi
    fi
    if (( failed )) && [[ -f $work/original ]]; then
        printf '%s\n' "$work/original" >&2
    else
        rm -f -- "$work/original" "$work/proposed" "$work/urls"
        rmdir -- "$work" || true
    fi
    cleanup_installation
}
trap finish_network EXIT
trap 'exit 1' INT TERM HUP

"$base/current/venv/bin/python" -I -B "$here/network.py" "$work" "$mode" "$locale"
[[ -f $work/proposed ]] || exit 0
unchanged() {
    [[ ! -L $env_file && -f $env_file ]] && cmp -s -- "$env_file" "$work/original" && return 0
    say "Configuration changed. Try again." "Konfiguration geändert. Bitte erneut versuchen." >&2
    exit 1
}
unchanged
chown --reference="$env_file" "$work/original" "$work/proposed"
chmod --reference="$env_file" "$work/original" "$work/proposed"
say "Checking for an idle simulator…" "Prüfe, ob der Simulator stillsteht …"
if [[ $locale == --de ]]; then
    busy_message="Dienst belegt oder Maschinenzustand unbekannt. Prüfe den lokalen Aufbau und wechsle erst danach in den ruhenden Simulator."
fi
enter_maintenance
restart_original=1
unchanged
restore=1
mv -fT "$work/proposed" "$env_file"
restart_original=0
systemctl start openlaserpi
wait_healthy
restore=0
say "Service ready. Open in a browser" "Dienst bereit. Im Browser öffnen"
cat "$work/urls"
