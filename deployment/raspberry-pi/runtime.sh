#!/usr/bin/env bash
# Shared by the native installer and fresh, network-isolated Debian test stages.
prepare_wheels() {
    local source_tree=$1 archive=$2 expected=$3 output=$4
    python3 -I "$source_tree/deployment/raspberry-pi/offline.py" "$archive" "$expected" "$output"
}

install_runtime() {
    local source_tree=$1 runtime=$2 wheel_dir=$3 pins=$4
    local args=(--isolated --disable-pip-version-check install --only-binary=:all: --require-hashes --no-cache-dir)
    if [[ -n $wheel_dir ]]; then
        [[ $wheel_dir == /* && -d $wheel_dir ]] || { echo "Use an absolute local wheel directory." >&2; return 1; }
        args+=(--no-index "--find-links=$wheel_dir")
    fi
    python3 -I -m venv "$runtime"
    "$runtime/bin/python" -I -m pip "${args[@]}" -r "$pins"
    "$runtime/bin/python" -I -m pip --isolated --disable-pip-version-check check
    "$runtime/bin/python" -I - "$source_tree/backend" <<'PYTHON'
import io
import sys
sys.path.insert(0,sys.argv[1])
from openlaserpi.main import app
from openlaserpi.configuration.profiles import builtin_profiles
from PIL import Image
assert builtin_profiles()
for kind in ("JPEG", "PNG", "BMP"):
    buffer = io.BytesIO()
    Image.new("L", (4, 4), 255).save(buffer, kind)
    with Image.open(buffer, formats=[kind]) as image:
        image.load()
PYTHON
}
