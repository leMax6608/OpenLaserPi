#!/usr/bin/env bash
# Test the actual compressed distribution without touching /Applications.
set -euo pipefail
mount=$(mktemp -d)
image=(artifacts/OpenLaserPi-Setup-*-macos-*-unsigned.dmg)
hdiutil attach -nobrowse -readonly -mountpoint "$mount" "${image[0]}"
trap 'hdiutil detach "$mount" -quiet; rmdir "$mount"' EXIT
"$mount/OpenLaserPi Setup.app/Contents/MacOS/OpenLaserPi Setup" --self-test
