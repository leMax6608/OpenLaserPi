ARG BASE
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
COPY scripts/check_wheels.py scripts/
USER nobody
RUN --network=none set -eu; cd /packs; sha256sum --check *.sha256; \
    python3 -I /src/deployment/raspberry-pi/offline.py /packs/*.zip "$(cut -c1-64 *.sha256)" /work/verified; \
    python3 -m venv /work/app; \
    /work/app/bin/python -I -m pip --isolated --disable-pip-version-check install --only-binary=:all: \
        --require-hashes --no-index --no-cache-dir --find-links=/work/verified -r /work/verified/requirements.txt; \
    /work/app/bin/python -I -m pip check; \
    PYTHONPATH=/src/backend /work/app/bin/python /src/scripts/check_wheels.py

FROM scratch AS result
COPY --from=checked /packs/ /
