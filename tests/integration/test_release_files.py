"""Exercise the distribution gate locally, without credentials or publication."""

import hashlib
import importlib
import json
import shutil
import zipfile
from pathlib import Path

import pytest

COMMIT = "e" * 40


@pytest.fixture
def gate(monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[2] / "scripts"))
    return importlib.import_module("release_files")


def pair(folder: Path, name: str, data: bytes):
    folder.mkdir(exist_ok=True, parents=True)
    (folder / name).write_bytes(data)
    sha = hashlib.sha256(data).hexdigest()
    (folder / (name + ".sha256")).write_bytes(f"{sha}  {name}\n".encode())


@pytest.mark.parametrize("version", ["0.1.0", "latest", "../rc", "1.2.3-beta", "1.0.1-rc.01"])
def test_only_preview_versions(gate, version):
    with pytest.raises(ValueError):
        gate.inventory(version)


@pytest.mark.parametrize("problem", ["extra", "deleted", "sha", "checksum_link", "payload_link"])
def test_pair_integrity(gate, tmp_path, problem):
    d = tmp_path / "input"
    pair(d, "file.zip", b"release")
    body = d / "file.zip"
    checksum = d / "file.zip.sha256"
    if problem == "extra":
        (d / "secret").touch()
    elif problem == "deleted":
        checksum.unlink()
    elif problem == "sha":
        body.write_bytes(b"other")
    else:
        f = checksum if problem == "checksum_link" else body
        other = f.rename(tmp_path / "elsewhere")
        f.symlink_to(other)
    with pytest.raises(ValueError):
        gate.checked_pair(d, body.name)


@pytest.fixture
def distribution(tmp_path, monkeypatch, gate):
    checkout = tmp_path.resolve() / "checkout"
    incoming = tmp_path / "incoming"
    packing = importlib.import_module("package_server")
    sources = importlib.import_module("setup_sources")
    for item in (gate.ROOT / packing.INVENTORY).read_text().splitlines():
        p = checkout / item
        p.parent.mkdir(parents=True, exist_ok=True)
        if item.startswith("frontend/dist/"):
            if item.replace("frontend/dist/", "frontend/public/") in packing.FILES:
                shutil.copyfile(gate.ROOT / item.replace("frontend/dist/", "frontend/public/"), p)
            else:
                p.write_text("test data")
            if item not in packing.FILES:
                public = checkout / "frontend/public" / p.name
                public.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(p, public)
        else:
            shutil.copyfile(gate.ROOT / item, p)
    web = checkout / "frontend/dist"
    (web / "assets").mkdir()
    (web / "assets/app-abc12345.js").write_text("app")
    (web / "bundle.json").write_text(
        json.dumps({"index.html": {"isEntry": True, "file": "assets/app-abc12345.js"}})
    )
    monkeypatch.setattr(packing, "ROOT", checkout)
    monkeypatch.setattr(gate, "ROOT", checkout)
    lock = checkout / "deployment/requirements.txt"
    monkeypatch.setattr(gate.offline, "LOCK", lock)
    wheel_content = b"demo dependency"
    lock.write_text(f"sample==1.0 --hash=sha256:{hashlib.sha256(wheel_content).hexdigest()}\n")
    v = gate.version()
    names = gate.inventory(v)
    legal = checkout / "installer/licenses"
    monkeypatch.setattr(sources, "LICENSES", legal)
    for name in sources.NOTICES:
        (legal / name).write_bytes(b"notice")
    src = b"source"
    manifest = {
        "test": {
            "url": "https://files.pythonhosted.org/example.tar.gz",
            "sha256": hashlib.sha256(src).hexdigest(),
        }
    }
    (legal / "sources.json").write_text(json.dumps(manifest))
    server = packing.package(incoming / "setup-server")
    for runner in gate.LINUX:
        pair(incoming / ("server-" + runner), server.name, server.read_bytes())
    for job, name in names.items():
        dest = incoming / job
        if job == "setup-server":
            continue
        if job == "setup-sources":
            with zipfile.ZipFile(tmp_path / name, "w") as archive:
                archive.writestr("example.tar.gz", src)
                for notice in sources.notice_files():
                    archive.write(notice, notice.name)
            pair(dest, name, (tmp_path / name).read_bytes())
        elif job.startswith("wheels-"):
            _, distro, arch = job.split("-")
            target = dict(
                version=v,
                python=gate.DISTROS[distro],
                release=distro,
                arch=arch,
                lock=gate.digest(lock),
            )
            with zipfile.ZipFile(tmp_path / name, "w") as archive:
                archive.writestr("openlaserpi.json", json.dumps(target))
                archive.writestr("sample-1.0-py3-none-any.whl", wheel_content)
            pair(dest, name, (tmp_path / name).read_bytes())
        else:
            pair(dest, name, job.encode())
    return incoming, names


def test_output_only_contains_checked_assets(distribution, gate, tmp_path):
    incoming, names = distribution
    output = tmp_path / "out"
    (incoming / "unexpected.txt").write_text("not a release")
    gate.prepare(incoming, output, COMMIT, "1234")
    files = set(names.values())
    assert len(files) == 13
    assert {p.name for p in output.iterdir()} == files | {f + ".sha256" for f in files} | {
        "SHA256SUMS",
        "BUILD.json",
    }
    summary = json.loads((output / "BUILD.json").read_bytes())
    assert summary["commit"] == COMMIT
    assert not summary["setupSigned"] and not summary["physicalControl"]
    assert summary["sha256"] == {p: gate.digest(output / p) for p in files}
    sums = (output / "SHA256SUMS").read_text().splitlines()
    assert len(sums) == 27
    for line in sums:
        sha, name = line.split("  ")
        assert gate.digest(output / name) == sha
    with pytest.raises(FileExistsError):
        gate.prepare(incoming, output, COMMIT, "1234")


@pytest.mark.parametrize(
    "fault", ["arm", "source", "wheels", "missing_app", "notice", "extra_code"]
)
def test_reject_inconsistent_distribution(distribution, gate, tmp_path, fault):
    incoming, names = distribution
    output = tmp_path / "out"
    if fault == "arm":
        pair(incoming / "server-ubuntu-24.04-arm", names["setup-server"], b"other server")
    elif fault == "source":
        (gate.ROOT / "install.sh").write_bytes(b"different install")
    elif fault == "wheels":
        job = "wheels-trixie-arm64"
        pair(
            incoming / job,
            names[job],
            (incoming / "wheels-bookworm-arm64" / names["wheels-bookworm-arm64"]).read_bytes(),
        )
    elif fault == "missing_app":
        (incoming / "setup-windows-11-arm").rename(incoming / "unknown")
    elif fault == "notice":
        (gate.ROOT / "installer/licenses/README.md").write_bytes(b"new")
    else:
        (incoming / "setup-windows-2025" / "external.cmd").touch()
    with pytest.raises(ValueError):
        gate.prepare(incoming, output, COMMIT, "1234")
    assert not output.exists()


@pytest.fixture
def publisher(gate):
    return importlib.import_module("publish_preview")


def intent(publisher):
    owner = publisher.REPO.split("/")[0]
    v = publisher.version()
    env = {
        "GITHUB_REPOSITORY": publisher.REPO,
        "GITHUB_SHA": COMMIT,
        "GITHUB_REF": "refs/heads/main",
        "GITHUB_ACTOR": owner,
        "GITHUB_TRIGGERING_ACTOR": owner,
        "GITHUB_EVENT_NAME": "push",
    }
    event = {
        "forced": False,
        "deleted": False,
        "head_commit": {"id": COMMIT, "message": f"chore(release): publish v{v}"},
    }
    return env, event, v


@pytest.mark.parametrize(
    "key",
    [
        "GITHUB_REPOSITORY",
        "GITHUB_SHA",
        "GITHUB_REF",
        "GITHUB_ACTOR",
        "GITHUB_TRIGGERING_ACTOR",
        "GITHUB_EVENT_NAME",
    ],
)
def test_publish_requires_a_direct_owner_push(publisher, key):
    env, event, v = intent(publisher)
    assert publisher.authorize(env, event, v) == COMMIT
    env[key] = "pull_request"
    with pytest.raises(ValueError):
        publisher.authorize(env, event, v)


@pytest.mark.parametrize("key", ["forced", "deleted", "message", "id"])
def test_reject_different_release_intent(publisher, key):
    env, event, v = intent(publisher)
    if key in ("forced", "deleted"):
        event[key] = True
    else:
        event["head_commit"][key] = "chore: update notes"
    with pytest.raises(ValueError):
        publisher.authorize(env, event, v)


def test_publish_requires_hash_and_current_run(publisher, distribution, tmp_path, gate):
    incoming, _ = distribution
    d = tmp_path / "checked"
    gate.prepare(incoming, d, COMMIT, "1234")
    sha = gate.digest(d / "SHA256SUMS")
    v = gate.version()
    assert len(publisher.candidates(d, COMMIT, "1234", v, sha)) == 28
    with pytest.raises(ValueError, match="Wrong version"):
        publisher.candidates(d, COMMIT, "2345", v, sha)
    with pytest.raises(ValueError, match="Untrusted"):
        publisher.candidates(d, COMMIT, "1234", v, "0" * 64)
    (d / "BUILD.json").write_text("different")
    with pytest.raises(ValueError, match="checksums"):
        publisher.candidates(d, COMMIT, "1234", v, sha)


@pytest.mark.parametrize(
    "issue",
    [
        "ok",
        "drift",
        "existing_release",
        "existing_tag",
        "draft",
        "checksum",
        "changed_branch",
        "incomplete",
        "different_commit",
    ],
)
def test_publisher_stops_before_publishing_a_wrong_draft(publisher, monkeypatch, tmp_path, issue):
    tag = "v" + publisher.version()
    expected = {"SHA256SUMS": "a" * 64}
    requests = []
    uploads = []
    updates = []
    asset = {"name": "SHA256SUMS", "state": "uploaded", "digest": "sha256:" + "a" * 64}
    row = {
        "id": 42,
        "draft": True,
        "prerelease": True,
        "target_commitish": COMMIT,
        "tag_name": tag,
        "assets": [asset],
    }

    def api(endpoint, patch=None):
        requests.append(endpoint)
        if endpoint == "git/ref/heads/main":
            changed = issue == "drift" or (issue == "changed_branch" and bool(uploads))
            return {"object": {"sha": "a" * 40 if changed else COMMIT}}
        if endpoint.startswith("git/matching-refs/"):
            return [{"ref": "refs/tags/" + tag}] if issue == "existing_tag" else []
        if endpoint.startswith("releases?"):
            if not uploads:
                return [row] if issue == "existing_release" else []
            if issue == "draft":
                row["draft"] = False
            if issue == "checksum":
                asset["digest"] = "sha256:" + "b" * 64
            if issue == "different_commit":
                row["target_commitish"] = "f" * 40
            if issue == "incomplete":
                asset["state"] = "open"
            return [row]
        if endpoint == "releases/42":
            updates.append(patch)
            return {**row, **patch}
        assert endpoint == "commits/" + tag
        return {"sha": COMMIT}

    def upload(args, check):
        assert check and args[:4] == ["gh", "release", "create", tag]
        assert "--draft" in args and "--prerelease" in args and "--latest=false" in args
        assert args[args.index("--target") + 1] == COMMIT
        uploads.append(args)

    monkeypatch.setattr(publisher, "api", api)
    monkeypatch.setattr(publisher.subprocess, "run", upload)
    if issue == "ok":
        publisher.publish(tmp_path, tmp_path / "notes", COMMIT, tag, expected)
        assert len(uploads) == 1
        assert updates == [{"draft": False, "prerelease": True, "make_latest": "false"}]
        assert requests[-1] == "commits/" + tag
    else:
        with pytest.raises(ValueError):
            publisher.publish(tmp_path, tmp_path / "notes", COMMIT, tag, expected)
        assert not updates
        if issue in {"drift", "existing_release", "existing_tag"}:
            assert not uploads


@pytest.fixture
def public_preview(gate, distribution, tmp_path, monkeypatch):
    check = importlib.import_module("check_downloads")
    incoming, _ = distribution
    root = tmp_path / "hosted"
    gate.prepare(incoming, root, COMMIT, "1234")
    v = gate.version()
    row = {
        "tag_name": "v" + v,
        "target_commitish": COMMIT,
        "id": 15,
        "prerelease": True,
        "draft": False,
        "assets": [
            {
                "name": p.name,
                "size": p.stat().st_size,
                "state": "uploaded",
                "digest": "sha256:" + gate.digest(p),
                "browser_download_url": gate.releases.SITE
                + "/releases/download/v"
                + v
                + "/"
                + p.name,
            }
            for p in root.iterdir()
        ],
    }

    def metadata(suffix):
        if suffix == "?per_page=50":
            return [row]
        assert suffix == "/tags/v" + v
        return row

    def receive(url, size, path, *, limit=gate.releases.MAX_ASSET):
        assert 0 < size <= limit <= gate.releases.MAX_DESKTOP
        asset = root / url.rsplit("/", 1)[1]
        assert asset.stat().st_size == size
        shutil.copyfile(asset, path)

    monkeypatch.setattr(gate.releases, "metadata", metadata)
    monkeypatch.setattr(gate.releases, "receive", receive)
    return check, row, root


def test_preview_downloads_recheck_server_sources_and_wheels(public_preview, tmp_path):
    module, row, root = public_preview
    destination = tmp_path / "review"
    module.download_all(destination, COMMIT, "1234")
    assert len(list(destination.iterdir())) == len(row["assets"]) == 28
    for p in destination.iterdir():
        assert p.read_bytes() == (root / p.name).read_bytes()
    with pytest.raises(ValueError, match="new directory"):
        module.download_all(destination, COMMIT, "1234")


@pytest.mark.parametrize(
    "issue",
    [
        "name",
        "duplicate",
        "draft",
        "commit",
        "host",
        "large",
        "missing",
        "size",
        "digest",
        "run",
        "transfer",
        "replace",
        "channel",
    ],
)
def test_failed_downloads_publish_no_local_files(public_preview, tmp_path, monkeypatch, issue):
    module, row, root = public_preview
    destination = tmp_path / "review"
    asset = row["assets"][0]
    run = "1234"
    if issue == "name":
        asset["name"] = "../outside"
    elif issue == "duplicate":
        row["assets"].append(asset)
    elif issue == "draft":
        row["draft"] = True
    elif issue == "commit":
        row["target_commitish"] = "f" * 40
    elif issue == "host":
        asset["browser_download_url"] = "https://example.invalid/file"
    elif issue == "large":
        asset["size"] = 512 * 1024**2
    elif issue == "missing":
        row["assets"].pop()
    elif issue == "size":
        asset["size"] = True
    elif issue == "digest":
        asset["digest"] = "invalid"
    elif issue == "run":
        run = "1235"
    elif issue == "transfer":
        (root / asset["name"]).write_bytes(b"X" * asset["size"])
    elif issue == "replace":
        orig = module.releases.receive

        def replaced(*args, **kwargs):
            orig(*args, **kwargs)
            row["target_commitish"] = "0" * 40

        monkeypatch.setattr(module.releases, "receive", replaced)
    elif issue == "channel":
        monkeypatch.setattr(module.releases, "discover", lambda _: [])
    with pytest.raises((ValueError, module.releases.InvalidRelease)):
        module.download_all(destination, COMMIT, run)
    assert not destination.exists()
    assert not (tmp_path / "outside").exists()


def test_only_named_desktop_packages_get_a_larger_transfer_budget(gate, public_preview):
    check, row, _ = public_preview
    version = gate.version()
    names = gate.inventory(version)
    limits = gate.asset_limits(version)
    bigger = {key for key, name in names.items() if limits[name] > 96 * 1024**2}
    assert bigger == {"setup-" + runner for runner in gate.APPS}
    assert limits[names["setup-server"]] == gate.releases.MAX_DOWNLOAD == 32 * 1024**2
    assert limits[names["wheels-trixie-arm64"]] == 96 * 1024**2
    assert limits[names["setup-server"] + ".sha256"] == 256
    app = names["setup-ubuntu-24.04"]
    asset = next(a for a in row["assets"] if a["name"] == app)
    for size in (96 * 1024**2 + 1, limits[app]):
        asset["size"] = size
        assert check.remote_inventory(row, COMMIT, version)[app][0] == size
    asset["size"] += 1
    with pytest.raises(ValueError, match="Invalid size"):
        check.remote_inventory(row, COMMIT, version)
    with pytest.raises(ValueError, match="Release too large"):
        gate.check_sizes(version, limits)


def test_publisher_rejects_oversized_desktop_before_hashing(
    public_preview, gate, publisher, monkeypatch
):
    _, _, root = public_preview
    app = gate.inventory(gate.version())["setup-ubuntu-24.04"]
    with (root / app).open("r+b") as output:
        output.truncate(gate.releases.MAX_DESKTOP + 1)
    monkeypatch.setattr(publisher, "digest", lambda *_: pytest.fail("hashed oversized release"))
    with pytest.raises(ValueError, match="Invalid size"):
        publisher.candidates(root, COMMIT, "1234", gate.version(), "0" * 64)


@pytest.mark.parametrize(
    "size,extra",
    [
        (96 * 1024**2 + 1, {}),
        (1, {"limit": 128 * 1024**2 + 1}),
        (10, {"limit": 9}),
        (1, {"limit": True}),
    ],
)
def test_transfers_cannot_expand_the_default_budget(gate, tmp_path, monkeypatch, size, extra):
    target = tmp_path / "asset"
    monkeypatch.setattr(gate.releases, "fetch", lambda *_: pytest.fail("unexpected network"))
    with pytest.raises(gate.releases.InvalidRelease):
        gate.releases.receive(gate.releases.SITE, size, target, **extra)
    assert not target.exists()
