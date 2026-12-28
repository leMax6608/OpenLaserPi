# ADR 0003 · Prepare an Imager file on the desktop

**Accepted.** Keep storage selection, formatting and verification in [Raspberry Pi Imager](https://www.raspberrypi.com/documentation/computers/imager.html). Setup handles only ordinary files. It never needs a disk handle, a filesystem driver, administrator privileges or a Wi-Fi password to prepare an image.

## Build

A hosted ARM64 job takes the [pinned Lite OS](https://github.com/leMax6608/OpenLaserPi/blob/main/deployment/image/raspios-lite.json) from Raspberry Pi, verifies compressed and expanded SHA-256 values, and uses the [Linux builder](../installation/image.md) on a private copy. The seed contains the approved server, matching offline dependencies, their checksums and first-boot units. The job checks the injected files, ext4 metadata and remaining free space. Only a separate guest copy receives a locked test account and test code. No user account or private credentials go into the distributable input.

With `--setup-recipe` the builder writes a small, version-specific `.olpi` file. It reconstructs a second local image with the same portable code used by the desktop and compares the *expanded* byte count and hash. An archive compressed on a different platform can have a different compressed digest. Imager receives both actual local hashes. The workflow verifies the metadata against a [pinned upstream schema](https://github.com/raspberrypi/rpi-imager/blob/59702384339f6096b9b84c98935384564a705fd1/doc/json-schema/os-list-schema.json).

## File format

- `OLPIMG01` header, packed little endian with Python `struct` format `<8s48sQQ32s32s32s32s`. Fields in order are magic, NUL-padded ASCII application version, original and final byte lengths, then the four raw SHA-256 digests of the original expanded image, server archive, offline pack and final expanded image.
- Every 1 MiB block of the result has a little-endian 32-bit length followed by that many bytes. Zero means copy the corresponding source block, padding with zero bytes beyond its end. Otherwise decode one bounded zlib stream, exactly one block or the remaining partial block, and combine it with the original using byte-wise exclusive OR. Identical bytes contribute zero. The decoder rejects trailing data, oversized changes, unbounded expansion, truncation and unexpected final bytes.
- The file contains the changes between two specific images. It does not contain a full copy of Raspberry Pi OS. The [third-party notices](../../NOTICE.md) apply to the bundled application and dependencies. Keep locally generated OS images private.
- A recipe is trusted installation material. A malicious image can execute code on boot. The decoder has no command language, but structural validation cannot establish the provenance of an image. Use only a verified Setup distribution. Never accept a recipe from a project or a machine profile.

## Local output

Setup accepts only the pinned OS file, in raw or XZ format. It verifies compressed bytes in a private temporary file before decompression. It builds an XZ image in an exclusively created directory and reopens it to check the expanded result. A new manifest pairs it with an icon and describes the OS, model filter and `cloudinit-rpi` customization type. The Imager metadata contains absolute file URLs. Keep the four files in their original directory. Failed or cancelled operations remove only their own output.

The simulated machine remains the default. Neither success in a VM nor an Imager-compatible file verifies a Pi board, removable media, a physical safety circuit or a laser.
