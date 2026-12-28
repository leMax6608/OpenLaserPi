FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    ca-certificates python3-venv openssl mosquitto nginx-light ffmpeg && \
    install -d -o nobody -g nogroup /work
WORKDIR /src
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=/src/backend HOME=/work
COPY deployment/requirements.txt deployment/
USER nobody
RUN python3 -m venv /work/app && \
    /work/app/bin/python -I -m pip --isolated --disable-pip-version-check install \
      --only-binary=:all: --require-hashes --no-cache-dir -r deployment/requirements.txt
COPY deployment/nginx/openlaserpi.conf deployment/nginx/
COPY scripts/check_workshop.py scripts/ha_fixture.py scripts/check_camera.py scripts/
COPY backend/ backend/
COPY profiles/ profiles/
COPY frontend/dist/ frontend/dist/
RUN --network=none /work/app/bin/python scripts/check_camera.py
RUN --network=none /work/app/bin/python scripts/check_workshop.py
