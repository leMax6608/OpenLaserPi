#!/usr/bin/env bash
# Run only in GitHub's disposable hosted job. Inputs are private, verified regular files.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
arch=${1:?}
case "$arch:$(uname -m)" in
    arm64:aarch64)
        platform=linux/arm64
        emulator=qemu-system-aarch64
        cpu=cortex-a72 ;;
    armhf:x86_64)
        platform=linux/arm/v7
        emulator=qemu-system-arm
        cpu=cortex-a15 ;;
    *) echo "Unexpected architecture or host" >&2; exit 1 ;;
esac
test "$(id -u)" != 0
test -f root && test ! -L root
test -f boot && test ! -L boot
scripts=$(dirname "$(realpath "$0")")
evidence=$(pwd -P)/guest-memory.json
mkdir guest
cp --reflink=auto root guest/root
cd guest
cp "$scripts"/{seed.cfg,guest.sh,firstboot-check.service,memory.py} .
# Generate test-only data on the native runner. This build never sees the OS image.
docker build --progress plain -o type=local,dest=cloud "$scripts/../imager/seed"
test "$(find cloud -type f | wc -l)" = 4
for item in user-data meta-data cmdline guest.pub; do
    test -f "cloud/$item" && test ! -L "cloud/$item"
    test "$(stat -c %s "cloud/$item")" -lt 4096
done
datasource=$(cat cloud/cmdline)
[[ $datasource =~ ^\ ds=nocloud\;i=rpi-imager-[0-9]{13}$ ]]
grep -Fxq "instance-id: ${datasource##*=}" cloud/meta-data
cp "$scripts/../benchmark.py" .
chmod 0644 memory.py benchmark.py
docker build --platform "$platform" --progress plain -f "$scripts/Dockerfile" \
    -o type=local,dest=linux "$scripts"
file linux/kernel linux/initrd
# A private new file, mounted read-only in the guest by its own initramfs.
test ! -e modules.ext4 && test ! -L modules.ext4
/usr/sbin/mke2fs -q -t ext4 -L OLP_MODULES -d linux/modules modules.ext4 1G
test -f modules.ext4 && test ! -L modules.ext4
partuuid=$(python3 -I -c 'import struct; print("%08x-02" % struct.unpack_from("<I",open("../boot","rb").read(512),440)[0])')
cat > commands <<'CFG'
write seed.cfg /etc/cloud/cloud.cfg.d/99-olp-ci.cfg
write cloud/guest.pub /var/lib/olp-ci.pub
write firstboot-check.service /etc/systemd/system/firstboot-check.service
write guest.sh /var/lib/openlaserpi-ci.sh
write memory.py /var/lib/olp-ci-memory.py
write benchmark.py /var/lib/olp-ci-benchmark.py
symlink /etc/systemd/system/multi-user.target.wants/firstboot-check.service ../firstboot-check.service
CFG
/usr/sbin/debugfs -w -f commands root
/usr/sbin/e2fsck -fn root
# Boot with the exact deployment partition sizes. Only the test files differ.
( set -o noclobber; cat ../boot root ../tail > disk.raw )
rm root
# Only the disposable guest gets the key-only user. No legacy userconf file.
test -f disk.raw && test ! -L disk.raw
offset=$(python3 -I -c 'import struct; print(512 * struct.unpack_from("<I",open("disk.raw","rb").read(512),454)[0])')
test "$offset" -gt 0
test "$offset" -lt "$(stat -c %s ../boot)"
for item in user-data meta-data; do
    mcopy -o -i "disk.raw@@$offset" "cloud/$item" "::/$item"
    mtype -i "disk.raw@@$offset" "::/$item" | cmp - "cloud/$item"
done
for phase in first second; do
    echo "Booting offline guest ($phase)."
    rc=0
    timeout --kill-after=20s 1440s "$emulator" \
        -machine virt,accel=tcg -cpu "$cpu" -m 512 -smp 2 \
        -no-reboot -nodefaults -display none -nic none -monitor none -serial stdio \
        -kernel linux/kernel -initrd linux/initrd \
        -append "console=ttyAMA0 root=PARTUUID=$partuuid rw rootwait panic=10$datasource openlaserpi.ci=guest openlaserpi.arch=$arch systemd.getty_auto=no systemd.show_status=yes systemd.log_color=no systemd.unit=multi-user.target" \
        -drive file=disk.raw,format=raw,if=none,id=os -device virtio-blk-device,drive=os \
        -drive file=modules.ext4,format=raw,if=none,id=modules,readonly=on -device virtio-blk-device,drive=modules \
        -device virtio-rng-device > "$phase.log" 2>&1 || rc=$?
    # Collect test results from the powered-off disposable partition instead of
    # sharing a terminal with getty and the kernel. Leave the image untouched.
    offset=$(stat -c %s ../boot)
    dd if=disk.raw of=checked.root iflag=skip_bytes skip="$offset" bs=2M status=none conv=sparse
    /usr/sbin/debugfs -R 'cat /var/lib/olp-guest.log' checked.root > checks.log
    rm checked.root
    tail -90 checks.log
    if [[ $rc -ne 0 ]] || ! grep -Fxq "OLP_CI $phase boot passed" checks.log; then
        grep -Ei 'OLP_CI|failed|cycle|error|timeout|openlaserpi|waiting|cloud-init|panic' "$phase.log" | tail -65 || true
        grep -Ei 'firstboot-check|reboot|poweroff|shutdown|OLP_CI|guest modules|openlaserpi|hangup|assertion' "$phase.log" || true
        grep -Ei 'mount|virtio|vda|vdb|provision|module|ext4|service|emergency' "$phase.log" | tail -65 || true
        exit 1
    fi
    grep 'OLP_CI' "$phase.log" || true
done
# This evidence belongs to the CI workspace and never to the source image.
sed -n 's/^OLP_CI sample //p' checks.log | python3 -I -m json.tool > "$evidence"
