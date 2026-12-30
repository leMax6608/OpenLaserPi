#!/usr/bin/env bash
# Shared by the privileged installer and uninstaller.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
base=/opt/openlaserpi
data=/var/lib/openlaserpi
config=/etc/openlaserpi
unit=/etc/systemd/system/openlaserpi.service
guard=/run/openlaserpi.maintenance
guard_owned=0
offline_tmp=
checkpoint_pending=
restart_original=0
cleanup_installation() {
    if [[ $checkpoint_pending == "$base"/checkpoints/*.???????????? && ! -L $checkpoint_pending ]]; then
        rm -f -- "$checkpoint_pending/from" "$checkpoint_pending/to" "$checkpoint_pending/state.olpb" "$checkpoint_pending/SHA256SUMS"
        rmdir -- "$checkpoint_pending" || true
    fi
    if (( restart_original )) && ! systemctl is-active --quiet openlaserpi; then
        systemctl start openlaserpi || echo "Check the original service with journalctl -u openlaserpi." >&2
    fi
    if (( guard_owned )); then rm -f -- "$guard"; fi
    if [[ $offline_tmp == /var/tmp/openlaserpi-wheels.???????????? ]]; then
        rm -rf -- "$offline_tmp"
    fi
}

fail() { printf '%s\n' "$*" >&2; exit 1; }
require_system() {
    [[ $EUID -eq 0 ]] || fail "Run with sudo on the target Linux host."
    [[ $(uname -s) == Linux && -d /run/systemd/system ]] || fail "A systemd Linux host is required."
    [[ -f /etc/debian_version ]] || fail "Only Debian family systems are covered."
    case "$(dpkg --print-architecture)" in
        amd64|arm64|armhf) ;;
        *) fail "This package needs amd64, arm64 or a matching experimental ARMv7 wheel pack." ;;
    esac
    exec 9>/run/openlaserpi-installer.lock
    flock -n 9 || fail "Another installation is active."
    trap cleanup_installation EXIT
    [[ ! -L $base && ! -L $config && ! -L $data ]] || fail "Unexpected symlink in installation paths."
    if [[ -e $unit && ! -f $base/managed ]]; then
        fail "Existing unmanaged service detected. Review the manual migration guide."
    fi
}

service_get() {
    local port=8787
    if [[ -f $config/server.env ]]; then
        port=$(sed -n 's/^OLP_PORT=\([0-9]*\)$/\1/p' "$config/server.env")
        port=${port:-8787}
    fi
    [[ "$port" =~ ^[0-9]+$ ]] || return 1
    curl -fsS --noproxy '*' --max-time 3 "http://127.0.0.1:$port$1"
}

health() {
    service_get /api/health
}

# Keep the maintenance gate independent of static files. A broken web
# installation must still be repairable when the machine is safely idle.
server_ready() {
    local web="$base/current/frontend/dist" entry
    health | grep -q '"ok":true' || return 1
    service_get / | cmp -s - "$web/index.html" || return 1
    entry=$(sed -nE 's@.*<script [^>]*src="(/assets/index-[a-zA-Z0-9_-]{8}\.js)".*@\1@p' "$web/index.html") || return 1
    [[ "$entry" =~ ^/assets/index-[a-zA-Z0-9_-]{8}\.js$ ]] || return 1
    service_get "$entry" | cmp -s - "$web$entry"
}

guard_maintenance() {
    install -m 0600 /dev/null "$guard"
    guard_owned=1
    if systemctl is-active --quiet openlaserpi; then
        health | python3 -I -c 'import json,sys; data=json.load(sys.stdin);sys.exit(0 if data.get("maintenance") and data.get("safe") else 1)' ||
          fail "${busy_message:-Server busy or machine state unknown. Resolve this locally first.}"
    elif [[ -e $data/state.sqlite ]]; then
        runuser -u openlaserpi -- python3 -I - "$data/state.sqlite" <<'PYTHON' || fail "An idle simulator is required. Resolve interrupted work and isolate physical equipment first."
import json,sqlite3,sys
db=sqlite3.connect("file:"+sys.argv[1]+"?mode=ro",uri=True)
db.execute("PRAGMA trusted_schema=OFF")
if db.execute("SELECT 1 FROM jobs WHERE state IN ('running','paused','aborting') LIMIT 1").fetchone():
    sys.exit(1)
session=db.execute("SELECT value FROM config WHERE key='usbActive'").fetchone()
if session and json.loads(session[0]) is not None:
    sys.exit(1)
row=db.execute("SELECT value FROM config WHERE key='profile'").fetchone()
key=json.loads(row[0]) if row else "simulator"
profile=db.execute("SELECT data FROM records WHERE kind='profiles' AND id=?", (key,)).fetchone()
sys.exit(0 if profile and json.loads(profile[0])["protocol"]=="simulator" else 1)
PYTHON
    fi
}

enter_maintenance() {
    guard_maintenance
    if systemctl is-active --quiet openlaserpi; then
        systemctl stop openlaserpi
    fi
}

wait_healthy() {
    # Allow for cold startup on a small board or in an emulated guest.
    for attempt in $(seq 1 90); do
        if server_ready 2>/dev/null; then return 0; fi
        sleep 1
    done
    return 1
}

point_to() {
    local target=$1
    [[ $target == "$base"/releases/* && -f $target/deployment/systemd/openlaserpi.service ]] || fail "Invalid release path."
    ln -sfn "$target" "$base/next"
    mv -Tf "$base/next" "$base/current"
    install -m 0644 "$target/deployment/systemd/openlaserpi.service" "$unit"
    systemctl daemon-reload
}

checkpoint_io() {
    local engine=$1 command=$2 release=$3 quota
    [[ -d $engine && $engine == "$base"/releases/* && -f $engine/ready ]] || fail "No checkpoint runtime."
    quota=$(sed -n 's/^OLP_STORAGE_MB=\([0-9]\{1,9\}\)$/\1/p' "$config/server.env")
    [[ -n $quota ]] || quota=512
    (
        cd /
        runuser -u openlaserpi -- "$engine/venv/bin/python" -I -B \
            "$engine/deployment/raspberry-pi/checkpoint.py" "$command" "$release" "$quota"
    )
}

# The directory and the two links are root-owned. The service receives only a
# descriptor for one archive, never write access to release metadata or code.
record_checkpoint() {
    local command=$1 engine=$2 from=$3 to=$4 link dir old tracked
    if [[ $command == save ]]; then
        link=before
        tracked=$from
    else
        link=rescue
        tracked=$to
    fi
    install -d -m 0700 "$base/checkpoints"
    dir=$(mktemp -d "$base/checkpoints/$link.XXXXXXXXXXXX")
    checkpoint_pending=$dir
    printf '%s\n' "$from" > "$dir/from"
    printf '%s\n' "$to" > "$dir/to"
    (umask 077; checkpoint_io "$engine" "$command" "$tracked" > "$dir/state.olpb")
    test -s "$dir/state.olpb" || fail "Checkpoint archive missing."
    (cd "$dir" && sha256sum from to state.olpb > SHA256SUMS && sync -f .)
    old=$(readlink "$base/$link" || true)
    ln -sfn "$dir" "$base/$link.new"
    mv -Tf "$base/$link.new" "$base/$link"
    checkpoint_pending=
    # Retain exactly one rollback point and one rescue from a prior rollback.
    if [[ $old == "$base"/checkpoints/"$link".???????????? && $old != "$dir" && ! -L $old ]]; then
        rm -f -- "$old/from" "$old/to" "$old/state.olpb" "$old/SHA256SUMS"
        rmdir -- "$old" || true
    fi
}

rollback_installation() {
    local before prior current
    before=$(readlink "$base/before" || true)
    [[ $before == "$base"/checkpoints/before.???????????? && -d $before && ! -L $before ]] ||
        fail "No full rollback checkpoint. Use the recovery instructions for the original installer."
    (cd "$before" && sha256sum --check --quiet SHA256SUMS) || fail "Invalid checkpoint digest."
    prior=$(cat "$before/from")
    current=$(readlink -f "$base/current")
    [[ $current == "$(cat "$before/to")" && $prior != "$current" ]] || fail "Checkpoint belongs to another installation."
    [[ $prior == "$base"/releases/* && -f $prior/ready && $(readlink -f "$prior") == "$prior" ]] ||
        fail "Missing previous build."
    stop_for_checkpoint
    record_checkpoint rescue "$current" "$current" "$prior"
    checkpoint_io "$current" restore "$prior" < "$before/state.olpb"
    restart_original=0
    point_to "$prior"
    systemctl restart openlaserpi
    wait_healthy || fail "Rollback needs review. See journalctl -u openlaserpi."
    echo "Previous build, database and referenced assets restored. Review accounts. Sessions, tokens and integrations are disabled."
    echo "Encrypted rescue checkpoint is in $base/rescue/state.olpb."
}

stop_for_checkpoint() {
    if systemctl is-active --quiet openlaserpi; then restart_original=1; fi
    enter_maintenance
}
