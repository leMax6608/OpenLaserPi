ARG BASE=debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
FROM ${BASE} AS runtime
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    ca-certificates python3-venv libjpeg62-turbo libffi8 zlib1g && \
    install -d -o nobody -g nogroup /work
WORKDIR /src
ENV PYTHONDONTWRITEBYTECODE=1 HOME=/work
COPY deployment/requirements.txt deployment/
COPY deployment/raspberry-pi/offline.py deployment/raspberry-pi/
COPY backend/openlaserpi/__init__.py backend/openlaserpi/

FROM runtime AS build
RUN if [ "$(dpkg --print-architecture)" = armhf ]; then \
      DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      python3-dev build-essential libjpeg62-turbo-dev zlib1g-dev libffi-dev; fi
COPY scripts/build_wheels.py scripts/
COPY deployment/offline/build.txt deployment/offline/
COPY uv.lock ./
USER nobody
ENV SOURCE_DATE_EPOCH=1704067200 MAX_CONCURRENCY=2 CFLAGS="-O2 -g0"
RUN python3 -m venv /work/build && mkdir /work/result && \
    /work/build/bin/python scripts/build_wheels.py /work
RUN --network=none /work/build/bin/python scripts/build_wheels.py /work --out /work/result

FROM runtime AS checked
COPY --from=build /work/result /packs
COPY backend/ backend/
COPY profiles/ profiles/
COPY examples/compass.openlaserpi.json examples/
COPY scripts/check_wheels.py scripts/
USER nobody
COPY deployment/raspberry-pi/runtime.sh deployment/raspberry-pi/
SHELL ["/bin/bash", "-euo", "pipefail", "-c"]
RUN --network=none source /src/deployment/raspberry-pi/runtime.sh; cd /packs; sha256sum --check *.sha256; \
    prepare_wheels /src /packs/*.zip "$(cut -c1-64 *.sha256)" /work/verified; \
    install_runtime /src /work/app /work/verified /work/verified/requirements.txt; \
    PYTHONPATH=/src/backend /work/app/bin/python /src/scripts/check_wheels.py

FROM scratch AS result
COPY --from=checked /packs/ /
