# Isolated GUI compatibility test, never a deployment image.
FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
ARG TARGETARCH
RUN export DEBIAN_FRONTEND=noninteractive && apt-get update -qq && apt-get install -y --no-install-recommends \
    ca-certificates curl python3 locales libstdc++6 libatomic1 libfontconfig1 libfreetype6 libx11-6 \
    libx11-xcb1 libxcb1 libxcb-glx0 libxkbcommon0 libxkbcommon-x11-0 libwayland-client0 \
    libwayland-cursor0 libegl1 libgl1 libopengl0 libdbus-1-3 libdrm2 libgbm1 libinput10 \
    libudev1 libxcb-cursor0 libxcb-xinerama0 libxcb-icccm4 libxcb-render-util0 libxcb-keysyms1 \
    libxcb-shape0 libsm6 libxrandr2 libgl1-mesa-dri fonts-dejavu-core xvfb xauth xdotool scrot \
    tesseract-ocr tesseract-ocr-eng && localedef -i en_GB -f UTF-8 en_GB.UTF-8 && apt-get clean
WORKDIR /opt
RUN case "$TARGETARCH" in \
        amd64) sha=92d3abad09947ac7f65020c984725166ac609a44074be26bc5fff88b8a3e6234 ;; \
        arm64) sha=8556e8d9b2f1699752c36d6e97fa1f66ad171aacdc80583befc867ad99c299e3 ;; \
        *) exit 1 ;; \
    esac && \
    curl -fsSL --max-time 120 --retry 3 --proto '=https' --proto-redir '=https' \
        "https://github.com/raspberrypi/rpi-imager/releases/download/v2.1.0/imager_2.1.0_$TARGETARCH.AppImage" -o imager && \
    echo "$sha  imager" | sha256sum --check && chmod 755 imager && \
    ./imager --appimage-extract >/dev/null && test -x squashfs-root/AppRun
COPY screen.py /opt/screen.py
ENV HOME=/tmp LANG=en_GB.UTF-8 LC_ALL=en_GB.UTF-8 QT_SCALE_FACTOR=2 QT_QPA_PLATFORM=xcb QT_QUICK_BACKEND=software \
    XDG_CACHE_HOME=/tmp/cache XDG_CONFIG_HOME=/tmp/config XDG_DATA_HOME=/tmp/share \
    XDG_RUNTIME_DIR=/tmp/runtime OMP_THREAD_LIMIT=1
USER 65534
ENTRYPOINT ["xvfb-run", "-a", "-s", "-screen 0 1920x1360x24 -nolisten tcp", "python3", "-I", "/opt/screen.py"]
