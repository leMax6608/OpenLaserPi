#!/usr/bin/env bash
# Installed only in a throwaway copy of the root filesystem. Never run on the host.
set -euo pipefail
export LC_ALL=C
grep -qw 'openlaserpi.ci=guest' /proc/cmdline
arch=$(dpkg --print-architecture)
grep -qw "openlaserpi.arch=$arch" /proc/cmdline
case "$arch:$(uname -m):$(getconf LONG_BIT)" in
    arm64:aarch64:64|armhf:armv7l:32) ;;
    *) echo "OLP_CI wrong guest architecture $arch $(uname -m)" >&2; exit 1 ;;
esac
echo "OLP_CI observed $arch $(uname -m) $(getconf LONG_BIT)-bit guest"
test -e /sys/class/block/vda
echo "OLP_CI entering guest verification"
findmnt -rn -o TARGET,SOURCE,FSTYPE | grep -E '^(/ |/usr/lib/modules|/boot/)' || true
function storage() {
    echo "OLP_CI storage and guest swap"
    df -Pk /var
    stat -c '%n %s bytes' /var/swap 2>/dev/null || true
}
storage
seed=/usr/local/share/openlaserpi-seed
first=openlaserpi-firstboot.service
echo "OLP_CI guest $(uname -r) $(systemctl --version | head -n1)"
function diagnostics() {
    echo "OLP_CI failure near guest assertion $1"
    storage
    systemctl list-jobs --no-pager
    systemctl --no-pager --failed
    systemctl show userconfig.service -p ActiveState -p Result
    systemctl show cloud-final.service -p ActiveState -p Result
    systemctl show "$first" -p ExecMainStartTimestampMonotonic -p Result
    cloud-init status --long 2>/dev/null | grep -E '^(status|extended_status|detail):' || true
    for item in /var/lib/cloud/instance/user-data.txt /boot/firmware/user-data; do
        if grep -Fq 'olp-boot-check' "$item" 2>/dev/null; then echo "OLP_CI hostname requested in $item"; fi
    done
    id -u olpci || true
    hostname || true
    systemctl show ssh.service -p ActiveState -p Result
    journalctl --no-pager -b -u cloud-final.service -u userconfig.service | grep -Ei 'error|fail|warning' | tail -15 || true
    journalctl --no-pager -b -u "$first" -u openlaserpi-firstboot.timer -u openlaserpi.service | tail -60
}
trap 'echo "OLP_CI verifier exit $?"' EXIT
trap 'diagnostics "$LINENO"' ERR
for attempt in $(seq 1 325); do
    if [[ $attempt -eq 1 ]]; then echo "OLP_CI waiting for the real installer or the existing service"; fi
    if systemctl is-failed --quiet "$first"; then false; fi
    if [[ -s $seed/completed ]] && systemctl is-active --quiet openlaserpi &&
        [[ $(systemctl show -p ActiveState --value "$first") == inactive ]]; then break; fi
    if (( attempt % 15 == 0 )); then
        echo "OLP_CI waiting $attempt $(systemctl show -p ActiveState "$first") $(systemctl show -p ActiveState cloud-final.service)"
    fi
    sleep 2
done
test -s "$seed/completed"
storage
test -f "/lib/modules/$(uname -r)/modules.dep"
mountpoint -q /boot/firmware
systemctl is-active --quiet openlaserpi
systemctl is-enabled --quiet openlaserpi
test -z "$(ls -A /sys/class/net | grep -v '^lo$' || true)"
test -e /var/lib/openlaserpi/state.sqlite
# Check the effect of Imager's metadata independently of the provisioner's marker.
test "$(hostname)" = olp-boot-check
instance=$(cat /var/lib/cloud/data/instance-id)
[[ $instance =~ ^rpi-imager-[0-9]{13}$ ]]
grep -Fq "ds=nocloud;i=$instance " /proc/cmdline
grep -Fq 'olp-boot-check' /var/lib/cloud/instance/user-data.txt
test "$(id -u olpci)" = 1000
test "$(passwd -S olpci | cut -d' ' -f2)" = L
cmp /var/lib/olp-ci.pub /home/olpci/.ssh/authorized_keys
systemctl is-enabled --quiet ssh
systemctl is-active --quiet ssh
auth=$(/usr/sbin/sshd -T)
grep -Fxq "passwordauthentication no" <<< "$auth"
grep -Fxq "pubkeyauthentication yes" <<< "$auth"
if test -f /var/lib/olp-cloud-marker; then
    grep -Fxq "$instance" /var/lib/olp-cloud-marker
else
    test ! -f /var/lib/olp-ci-boot1
    printf '%s\n' "$instance" > /var/lib/olp-cloud-marker
fi
echo "OLP_CI Imager hostname, instance and locked guest with key-only SSH verified"
test "$(stat -c %U /var/lib/openlaserpi/state.sqlite)" = openlaserpi
test "$(systemctl show -p User --value openlaserpi)" = openlaserpi
grep -qx 'OLP_HOST=127.0.0.1' /etc/openlaserpi/server.env
test "$(getent group dialout | grep -c 'openlaserpi' || true)" -eq 0
for attempt in $(seq 1 60); do
    if curl --max-time 4 -fsS http://127.0.0.1:8787/api/health > /run/health.json 2>/dev/null; then break; fi
    sleep 1
done
python3 -I - <<'PY'
import json, sqlite3
info = json.load(open("/run/health.json"))
assert info["ok"] and not info["maintenance"]
with sqlite3.connect("file:/var/lib/openlaserpi/state.sqlite?mode=ro", uri=True) as db:
    assert db.execute("PRAGMA integrity_check").fetchone() == ("ok",)
    assert db.execute("SELECT COUNT(*) FROM users").fetchone() == (0,)
    assert db.execute("SELECT COUNT(*) FROM jobs").fetchone() == (0,)
    assert db.execute("SELECT COUNT(*) FROM credentials").fetchone() == (0,)
print("OLP_CI healthy loopback", info["version"], "empty accounts and jobs")
PY
if [[ -f /var/lib/olp-ci-boot1 ]]; then
    test "$(systemctl show "$first" -p ExecMainStartTimestampMonotonic --value)" -eq 0
    test "$(stat -c '%i %Y' "$seed/attempted" "$seed/completed" /etc/openlaserpi/server.env)" = "$(cat /var/lib/olp-ci-boot1)"
    # Only the disposable guest gets an application account, after both clean startup checks.
    pid=$(systemctl show -p MainPID --value openlaserpi)
    test "$pid" -gt 1
    runuser -u openlaserpi -- /opt/openlaserpi/current/venv/bin/python -I /var/lib/olp-ci-memory.py "$pid"
    test "$(systemctl show -p MainPID --value openlaserpi)" = "$pid"
    test "$(systemctl show -p NRestarts --value openlaserpi)" -eq 0
    echo "OLP_CI second boot passed"
else
    test "$(systemctl show "$first" -p ExecMainStartTimestampMonotonic --value)" -gt 0
    test "$(systemctl show "$first" -p Result --value)" = success
    test "$(systemctl show cloud-final.service -p ExecMainExitTimestampMonotonic --value)" -gt 0
    test "$(systemctl show cloud-final.service -p ExecMainExitTimestampMonotonic --value)" -le "$(systemctl show "$first" -p ExecMainStartTimestampMonotonic --value)"
    stat -c '%i %Y' "$seed/attempted" "$seed/completed" /etc/openlaserpi/server.env > /var/lib/olp-ci-boot1
    echo "OLP_CI first boot passed"
fi
