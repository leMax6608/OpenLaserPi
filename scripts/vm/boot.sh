#!/usr/bin/env bash
# Run only in GitHub's disposable ARM64 job. Inputs are private, verified regular files.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "$(uname -m)" = aarch64
test "$(id -u)" != 0
test -f root && test ! -L root
test -f boot && test ! -L boot
scripts=$(dirname "$(realpath "$0")")
mkdir guest
cp --reflink=auto root guest/root
cd guest
cp "$scripts"/{user-data,meta-data,seed.cfg,guest.sh,firstboot-check.service} .
docker build --platform linux/arm64 --progress plain -f "$scripts/Dockerfile" \
    -o type=local,dest=linux "$scripts"
file linux/kernel linux/initrd
# Model an expanded card in the guest copy. The distributable image is unchanged.
truncate -s +1600M root
/usr/sbin/e2fsck -fn root
/usr/sbin/resize2fs root
cat > commands <<'CFG'
mkdir /var/lib/cloud
mkdir /var/lib/cloud/seed
mkdir /var/lib/cloud/seed/nocloud
write user-data /var/lib/cloud/seed/nocloud/user-data
write meta-data /var/lib/cloud/seed/nocloud/meta-data
write seed.cfg /etc/cloud/cloud.cfg.d/99-olp-ci.cfg
write firstboot-check.service /etc/systemd/system/firstboot-check.service
write guest.sh /var/lib/openlaserpi-ci.sh
symlink /etc/systemd/system/multi-user.target.wants/firstboot-check.service ../firstboot-check.service
CFG
/usr/sbin/debugfs -w -f commands root
/usr/sbin/e2fsck -fn root
python3 -I - <<'PY'
from pathlib import Path
import struct
import shutil
with Path('disk.raw').open('xb') as disk:
    for source in ('../boot','root','../tail'):
        with Path(source).open('rb') as data:
            shutil.copyfileobj(data,disk,1024**2)
    disk.seek(446+16+12)
    disk.write(struct.pack('<I',Path('root').stat().st_size//512))
PY
rm root
for phase in first second; do
    echo "Booting offline guest ($phase)."
    if ! timeout --kill-after=20s 780s qemu-system-aarch64 \
        -machine virt,accel=tcg -cpu cortex-a72 -m 1536 -smp 2 \
        -no-reboot -nodefaults -display none -nic none -monitor none -serial stdio \
        -kernel linux/kernel -initrd linux/initrd \
        -append 'console=ttyAMA0 root=/dev/vda2 rw rootwait panic=10 systemd.unit=multi-user.target ds=nocloud openlaserpi.ci=guest systemd.show_status=yes' \
        -drive file=disk.raw,format=raw,if=none,id=os -device virtio-blk-device,drive=os \
        -device virtio-rng-device > "$phase.log" 2>&1 ||
        ! grep -Fq "OLP_CI $phase boot passed" "$phase.log"; then
        grep -Ei 'OLP_CI|failed|cycle|error|timeout|openlaserpi|waiting|cloud-init|panic' "$phase.log" | tail -65 || true
        tail -40 "$phase.log"
        exit 1
    fi
    grep 'OLP_CI' "$phase.log"
done
