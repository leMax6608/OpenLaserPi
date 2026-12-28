# This Debian kernel and initramfs exist only inside an isolated CI boot fixture.
FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979 AS kernel
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    linux-image-arm64 initramfs-tools zstd && \
    version="$(ls /lib/modules)" && \
    printf '%s\n' virtio_mmio virtio_blk virtio_rng ext4 >>/etc/initramfs-tools/modules && \
    mkinitramfs -o /initrd "$version" && \
    cp "/boot/vmlinuz-$version" /kernel && echo "$version"
FROM scratch
COPY --from=kernel /initrd /kernel /
