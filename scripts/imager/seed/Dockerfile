# Test helper only. Never copy this build environment into a product or OS image.
FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979 AS upstream
RUN export DEBIAN_FRONTEND=noninteractive && apt-get update -qq && \
    apt-get install -y --no-install-recommends ca-certificates curl g++ pkg-config qt6-base-dev \
        python3-cryptography python3-yaml
WORKDIR /tmp
USER 10001:10001
RUN mkdir generator
WORKDIR /tmp/generator
RUN revision=59702384339f6096b9b84c98935384564a705fd1 && \
    curl -fsS --proto '=https' --max-time 120 --retry 3 \
        "https://codeload.github.com/raspberrypi/rpi-imager/tar.gz/$revision" -o source.tar.gz && \
    echo "9dd6c3a5db328e9849cfc32bb91860da4860da82d1644553bb2d3b72dab3e37f  source.tar.gz" | sha256sum --check && \
    tar -xzf source.tar.gz --strip-components=2 \
        "rpi-imager-$revision/src/cmdline_params.h" \
        "rpi-imager-$revision/src/customization_generator.cpp" \
        "rpi-imager-$revision/src/customization_generator.h" \
        "rpi-imager-$revision/src/dependencies/sha256crypt" \
        "rpi-imager-$revision/src/dependencies/yescrypt"
COPY generate.cpp fixture.py ./
RUN --network=none cc -O2 -fPIC -c dependencies/sha256crypt/sha256crypt.c \
        dependencies/yescrypt/yescrypt-opt.c dependencies/yescrypt/yescrypt-common.c \
        dependencies/yescrypt/yescrypt-platform.c dependencies/yescrypt/sha256.c \
        dependencies/yescrypt/insecure_memzero.c dependencies/yescrypt/yescrypt_wrapper.c && \
    c++ -std=c++20 -fPIC -I. $(pkg-config --cflags Qt6Core) \
        generate.cpp customization_generator.cpp *.o $(pkg-config --libs Qt6Core) -o make-seed && \
    mkdir output && cd output && python3 -I ../fixture.py

FROM scratch
COPY --from=upstream /tmp/generator/output/ /
