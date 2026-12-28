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
# A private new file, mounted read-only in the guest by its own initramfs.
test ! -e modules.ext4 && test ! -L modules.ext4
/usr/sbin/mke2fs -q -t ext4 -L OLP_MODULES -d linux/modules modules.ext4 1G
test -f modules.ext4 && test ! -L modules.ext4
partuuid=$(python3 -I -c 'import struct; print("%08x-02" % struct.unpack_from("<I",open("../boot","rb").read(512),440)[0])')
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
# Boot with the exact deployment partition sizes. Only the test files differ.
( set -o noclobber; cat ../boot root ../tail > disk.raw )
rm root
for phase in first second; do
    echo "Booting offline guest ($phase)."
    if ! timeout --kill-after=20s 780s qemu-system-aarch64 \
        -machine virt,accel=tcg -cpu cortex-a72 -m 1536 -smp 2 \
        -no-reboot -nodefaults -display none -nic none -monitor none -serial stdio \
        -kernel linux/kernel -initrd linux/initrd \
        -append "console=ttyAMA0 root=PARTUUID=$partuuid rw rootwait panic=10 ds=nocloud openlaserpi.ci=guest systemd.show_status=yes systemd.log_color=no systemd.unit=multi-user.target" \
        -drive file=disk.raw,format=raw,if=none,id=os -device virtio-blk-device,drive=os \
        -drive file=modules.ext4,format=raw,if=none,id=modules,readonly=on -device virtio-blk-device,drive=modules \
        -device virtio-rng-device > "$phase.log" 2>&1 ||
        ! grep -Fq "OLP_CI $phase boot passed" "$phase.log"; then
        grep -Ei 'OLP_CI|failed|cycle|error|timeout|openlaserpi|waiting|cloud-init|panic' "$phase.log" | tail -65 || true
        grep -Ei 'mount|virtio|vda|vdb|provision|module|ext4|service|emergency' "$phase.log" | tail -65 || true
        exit 1
    fi
    grep 'OLP_CI' "$phase.log"
done
