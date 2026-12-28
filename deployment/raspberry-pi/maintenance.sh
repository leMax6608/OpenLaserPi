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
cleanup_installation() {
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

health() {
    local port=8787
    if [[ -f $config/server.env ]]; then
        port=$(sed -n 's/^OLP_PORT=\([0-9]*\)$/\1/p' "$config/server.env")
        port=${port:-8787}
    fi
    [[ "$port" =~ ^[0-9]+$ ]] || return 1
    curl -fsS --noproxy '*' --max-time 3 "http://127.0.0.1:$port/api/health"
}

guard_maintenance() {
    install -m 0600 /dev/null "$guard"
    guard_owned=1
    if systemctl is-active --quiet openlaserpi; then
        health | python3 -I -c 'import json,sys; data=json.load(sys.stdin);sys.exit(0 if data.get("maintenance") and data.get("safe") else 1)' ||
          fail "Server busy or machine state unknown. Resolve this locally first."
    elif [[ -e $data/state.sqlite ]]; then
        runuser -u openlaserpi -- python3 -I - "$data/state.sqlite" <<'PYTHON' || fail "An idle simulator is required. Resolve interrupted work and isolate physical equipment first."
import json,sqlite3,sys
db=sqlite3.connect("file:"+sys.argv[1]+"?mode=ro",uri=True)
db.execute("PRAGMA trusted_schema=OFF")
if db.execute("SELECT 1 FROM jobs WHERE state IN ('running','paused','aborting') LIMIT 1").fetchone():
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
        if health 2>/dev/null | grep -q '"ok":true'; then return 0; fi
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


# Read service-owned state as the service account, never through privileged SQLite.
snapshot_db() {
    local output=$1
    [[ -f $data/state.sqlite && ! -L $data/state.sqlite ]] || fail "Invalid database path."
    (
        umask 077
        runuser -u openlaserpi -- python3 -I - "$data/state.sqlite" <<'PYTHON' > "$output.tmp"
import os,shutil,sqlite3,sys,tempfile
os.umask(0o077)
with tempfile.TemporaryDirectory(dir=os.path.dirname(sys.argv[1])) as temp:
    file=os.path.join(temp,"snapshot.sqlite")
    source=sqlite3.connect("file:"+sys.argv[1]+"?mode=ro",uri=True)
    source.execute("PRAGMA trusted_schema=OFF")
    target=sqlite3.connect(file)
    source.backup(target)
    target.execute("PRAGMA trusted_schema=OFF")
    target.execute("PRAGMA journal_mode=DELETE")
    target.execute("DELETE FROM credentials")
    target.commit()
    assert target.execute("PRAGMA integrity_check").fetchone()==("ok",)
    target.close()
    with open(file,"rb") as f:
        shutil.copyfileobj(f, sys.stdout.buffer)
PYTHON
    )
    test -s "$output.tmp" || fail "Database snapshot missing."
    mv -f "$output.tmp" "$output"
}
