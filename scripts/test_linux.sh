#!/usr/bin/env bash
# Run only on a fresh hosted CI VM. Never point this script at a user installation.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted ]]
[[ ! -e /opt/openlaserpi && ! -e /var/lib/openlaserpi && ! -e /etc/openlaserpi ]]
if id openlaserpi >/dev/null 2>&1; then exit 1; fi
checkout=$PWD
cd artifacts
sha256sum --check *.tar.gz.sha256
tar -xzf openlaserpi-*-server.tar.gz
cd openlaserpi-*/
sha256sum --check --quiet SHA256SUMS
# A modified file with an otherwise valid bundle must fail before installation.
cp README.md original
printf '\nModified local file\n' >> README.md
if sudo bash install.sh --check; then exit 1; fi
mv original README.md
sudo bash install.sh --install-deps
sudo bash install.sh --check
sudo systemctl is-active --quiet openlaserpi
systemd-analyze verify /etc/systemd/system/openlaserpi.service
before=$(systemctl show -p MainPID --value openlaserpi)
sudo /opt/openlaserpi/current/deployment/raspberry-pi/network.sh --local
test "$(systemctl show -p MainPID --value openlaserpi)" = "$before"
test ! -e /run/openlaserpi.maintenance
url=http://127.0.0.1:8787
curl -fsS "$url/api/health" | grep '"ok":true'
curl -fsS "$url" | grep OpenLaserPi
python3 - <<'PY'
import urllib.request,json,secrets,http.cookiejar,time,subprocess
endpoint="http://127.0.0.1:8787/api/"
opener=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
password=secrets.token_urlsafe(24)
def post(route,body):
    req=urllib.request.Request(endpoint+route,data=json.dumps(body).encode(),headers={"Content-Type":"application/json","X-OpenLaserPi":"1"})
    with opener.open(req,timeout=10) as r:
        return json.load(r)
assert post("setup",dict(name="Test",password=password,language="en",mode="simulation",profile="simulator",safety=True))["role"]=="admin"
copy=post("system/backups",{})
assert post("system/backups/"+copy["id"]+"/inspect",{})["sha256"]==copy["sha256"]
def pid():
    return int(subprocess.check_output(["systemctl","show","-p","MainPID","--value","openlaserpi"]))
original=pid()
assert post("system/service",dict(password=password,confirmation="RESTART"))["ok"]
for _ in range(35):
    time.sleep(1)
    if pid() not in (0,original):
        try:
            with opener.open(endpoint+"me",timeout=3) as response:
                assert json.load(response)["role"]=="admin"
                break
        except OSError:
            pass
else:
    raise RuntimeError("Managed restart failed")
assert post("system/service",dict(password=password,confirmation="STOP"))["ok"]
for _ in range(15):
    time.sleep(1)
    if pid()==0:
        break
else:
    raise RuntimeError("Managed stop failed")
PY
if sudo systemctl is-active --quiet openlaserpi; then exit 1; fi
sudo systemctl start openlaserpi
curl -fsS --retry 20 --retry-connrefused --retry-delay 1 "$url/api/health" | grep '"ok":true'
before=$(systemctl show -p MainPID --value openlaserpi)
sudo bash install.sh
test "$before" = "$(systemctl show -p MainPID --value openlaserpi)"
# Exercise the exact offline option on the native Python after OS prerequisites exist.
local_pack=$(mktemp -d)
trap 'rm -rf -- "$local_pack"' EXIT
/usr/bin/python3 -m venv "$local_pack/builder"
"$local_pack/builder/bin/python" "$checkout/scripts/build_wheels.py" "$local_pack"
"$local_pack/builder/bin/python" "$checkout/scripts/build_wheels.py" "$local_pack" --out "$local_pack"
bundle=("$local_pack"/*.zip)
digest=$(cut -c1-64 "$local_pack"/*.sha256)
# Pass only the checked wheel pack to the subsequent private OpenSSH fixture.
cp "${bundle[0]}" "${bundle[0]}.sha256" "$RUNNER_TEMP/"
if sudo bash install.sh --offline="${bundle[0]}" --sha256="$(printf '%064d' 0)"; then exit 1; fi
test "$before" = "$(systemctl show -p MainPID --value openlaserpi)"
test ! -e /run/openlaserpi.maintenance
sudo bash install.sh --check --offline="${bundle[0]}" --sha256="$digest"

# Exercise an actual second versioned release directory and database rollback.
printf '\nCI upgrade fixture\n' >> README.md
python3 scripts/package_server.py --manifest > SHA256SUMS
sudo bash install.sh --offline="${bundle[0]}" --sha256="$digest"
test "$before" != "$(systemctl show -p MainPID --value openlaserpi)"
sudo bash install.sh --rollback
curl -fsS "$url/api/setup" | grep '"ready":true'
sudo bash uninstall.sh
sudo test -s /var/lib/openlaserpi/state.sqlite
sudo bash install.sh --offline="${bundle[0]}" --sha256="$digest"
curl -fsS "$url/api/setup" | grep '"ready":true'
sudo bash uninstall.sh --purge --confirm-data-loss
[[ ! -e /var/lib/openlaserpi && ! -e /etc/openlaserpi && ! -e /opt/openlaserpi ]]
