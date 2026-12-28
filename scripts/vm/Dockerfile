# This Debian kernel and initramfs exist only inside an isolated CI boot fixture.
FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979 AS kernel
COPY --chmod=0755 guest-modules /etc/initramfs-tools/scripts/local-bottom/guest-modules
RUN case "$(dpkg --print-architecture)" in \
        arm64) package=linux-image-arm64 ;; \
        armhf) package=linux-image-armmp ;; \
        *) exit 1 ;; \
    esac && apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    "$package" initramfs-tools busybox zstd && \
    version="$(ls /lib/modules)" && \
    printf '%s\n' virtio_mmio virtio_blk virtio_rng ext4 vfat nls_ascii nls_cp437 loop >>/etc/initramfs-tools/modules && \
    mkinitramfs -o /initrd "$version" && \
    lsinitramfs /initrd | grep -Fx scripts/local-bottom/guest-modules && \
    cp -a "/lib/modules/$version" /modules && \
    cp "/boot/vmlinuz-$version" /kernel && echo "$version"
FROM scratch
COPY --from=kernel /initrd /kernel /
COPY --from=kernel /modules/ /modules/
