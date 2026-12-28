#!/usr/bin/env bash
# Test only the checked build for this architecture, without touching /Applications.
set -euo pipefail
case "$(uname -m)" in
    x86_64) arch=x64 ;;
    arm64) arch=arm64 ;;
    *) echo "Unsupported macOS test host" >&2; exit 1 ;;
esac
version=$(python3 -I scripts/package_server.py --version)
image="$PWD/artifacts/OpenLaserPi-Setup-$version-macos-$arch-unsigned.dmg"
[[ -f $image && ! -L $image && -f $image.sha256 && ! -L $image.sha256 ]]
actual=$(shasum -a 256 "$image" | cut -c1-64)
[[ "$(cat "$image.sha256")" == "$actual  $(basename "$image")" ]] || {
    echo 'Disk image digest mismatch' >&2
    exit 1
}
mount=$(mktemp -d)
attached=0
cleanup() {
    if (( attached )); then hdiutil detach "$mount" -quiet; fi
    rmdir "$mount"
}
trap cleanup EXIT
if diskutil image attach --help 2>&1 | grep -- '--mountPoint' >/dev/null; then
    diskutil image attach --nobrowse --readOnly --mountPoint "$mount" "$image"
else
    hdiutil attach -nobrowse -readonly -mountpoint "$mount" "$image"
fi
attached=1
python3 -I - "$mount/OpenLaserPi Setup.app/Contents/MacOS/OpenLaserPi Setup" <<'PYTHON'
import subprocess
import sys
subprocess.run([sys.argv[1],"--self-test"],timeout=100,check=True)
PYTHON
