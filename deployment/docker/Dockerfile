FROM node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS web
WORKDIR /src
RUN npm install -g pnpm@11.25.0
COPY frontend/package.json frontend/pnpm-lock.yaml frontend/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY frontend/ .
RUN pnpm build

FROM python:3.13-slim-trixie@sha256:8ecf205d1da0963036b80808e1d91b2a92c6eb305ecf9e663b5b4934e33d0f1f
WORKDIR /opt/openlaserpi
COPY deployment/requirements.txt ./requirements.txt
RUN python -m pip install --no-cache-dir --only-binary=:all: --require-hashes -r requirements.txt && \
    python -m pip check && groupadd -g 11073 openlaserpi && \
    useradd -u 11073 -g 11073 -d /var/lib/openlaserpi -s /usr/sbin/nologin openlaserpi && \
    install -d -o 11073 -g 11073 -m 0700 /var/lib/openlaserpi
COPY LICENSE NOTICE.md ./
COPY deployment/docker/maintenance.py ./
COPY backend/ backend/
COPY profiles/ profiles/
COPY examples/compass.openlaserpi.json examples/
COPY --from=web /src/dist/ frontend/dist/
ENV OLP_MAINTENANCE=/tmp/openlaserpi-maintenance.lock
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=/opt/openlaserpi/backend OLP_HOST=0.0.0.0 OLP_DATA=/var/lib/openlaserpi
USER 11073:11073
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["python","-c","from urllib.request import urlopen;urlopen('http://127.0.0.1:8787/api/health',timeout=3).close()"]
ENTRYPOINT ["python","-m","openlaserpi.main"]
