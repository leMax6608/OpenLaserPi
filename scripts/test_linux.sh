#!/usr/bin/env bash
# Run only on a fresh hosted CI VM. Never point this script at a user installation.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted ]]
[[ ! -e /opt/openlaserpi && ! -e /var/lib/openlaserpi && ! -e /etc/openlaserpi ]]
if id openlaserpi >/dev/null 2>&1; then exit 1; fi
cd artifacts
sha256sum --check *.tar.gz.sha256
tar -xzf openlaserpi-*-server.tar.gz
cd openlaserpi-*/
sha256sum --check --quiet SHA256SUMS
sudo bash install.sh --install-deps
sudo bash install.sh --check
sudo systemctl is-active --quiet openlaserpi
systemd-analyze verify /etc/systemd/system/openlaserpi.service
url=http://127.0.0.1:8787
curl -fsS "$url/api/health" | grep '"ok":true'
curl -fsS "$url" | grep OpenLaserPi
python3 - <<'PY'
import urllib.request,json,secrets
body=json.dumps(dict(name="Test",password=secrets.token_urlsafe(24),language="en",mode="simulation",profile="simulator",safety=True)).encode()
req=urllib.request.Request("http://127.0.0.1:8787/api/setup",data=body,headers={"Content-Type":"application/json","X-OpenLaserPi":"1"})
with urllib.request.urlopen(req) as r:
    assert json.load(r)["role"]=="admin"
PY
before=$(systemctl show -p MainPID --value openlaserpi)
sudo bash install.sh
test "$before" = "$(systemctl show -p MainPID --value openlaserpi)"
# Exercise an actual second versioned release directory and database rollback.
printf '\nCI upgrade fixture\n' >> README.md
python3 scripts/package_server.py --manifest > SHA256SUMS
sudo bash install.sh
test "$before" != "$(systemctl show -p MainPID --value openlaserpi)"
sudo bash install.sh --rollback
curl -fsS "$url/api/setup" | grep '"ready":true'
sudo bash uninstall.sh
sudo test -s /var/lib/openlaserpi/state.sqlite
sudo bash install.sh
curl -fsS "$url/api/setup" | grep '"ready":true'
sudo bash uninstall.sh --purge --confirm-data-loss
[[ ! -e /var/lib/openlaserpi && ! -e /etc/openlaserpi && ! -e /opt/openlaserpi ]]
