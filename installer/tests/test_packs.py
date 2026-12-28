import contextlib
import io
import zipfile

import pytest

pytest.importorskip("paramiko")

from desktop.deploy import Host, Session  # noqa: E402
from desktop.network import Failure  # noqa: E402
from desktop.packs import Pack, Platform  # noqa: E402
from openlaserpi.system import releases  # noqa: E402


@pytest.mark.parametrize(
    "change,error",
    [
        ({"python": "3.12.4"}, "packPlatform"),
        ({"codename": "testing"}, "packPlatform"),
        ({"codename": "trixie "}, "protocol"),
        ({"runtime": False}, "prerequisites"),
        ({"runtime": "true"}, "protocol"),
        ({"arch": "armhf", "codename": "noble", "python": "3.12.5"}, "packPlatform"),
    ],
)
def test_incompatible_runtime(peer, change, error):
    with pytest.raises(Failure, match=error):
        Host.read({**peer.spec, **change}).platform()


@pytest.mark.parametrize("arch", ["armhf", "arm64", "amd64"])
def test_offline_sftp_passes_verified_pack_and_cleans_both_files(peer, package, pack, arch):
    peer.spec["arch"] = arch
    wheels = pack(arch)
    with contextlib.closing(Session.sign_in(peer.fingerprint(), peer.login, True)) as session:
        if arch == "armhf":
            with pytest.raises(Failure, match="packRequired"):
                session.install(package, "", False, True)
            assert not peer.upload.exists()
        log = []
        server = session.install(
            package, "", False, True, lambda name, pct: log.append((name, pct)), pack=wheels
        )
        assert not server.lan
        assert peer.received == [wheels.digest]
        assert [p for _, p in log] == sorted(p for _, p in log)
        assert "packages" not in dict(log)
        assert dict(log)["verifyPack"] == 12
        assert not peer.upload.exists() and not peer.pack.exists()


def test_no_online_fallback_on_transfer_failure_or_mismatch(peer, package, pack):
    wheels = pack()
    with contextlib.closing(Session.sign_in(peer.fingerprint(), peer.login, True)) as session:
        with pytest.raises(Failure, match="packPlatform"):
            session.install(package, "", False, True, pack=pack("armhf"))
        with pytest.raises(Failure, match="consent"):
            session.install(package, "", False, False, pack=wheels)
        peer.drop_pack = True
        with pytest.raises(Failure, match="transfer"):
            session.install(package, "", False, True, pack=wheels)
        assert not peer.upload.exists() and not peer.pack.exists()
        peer.drop_pack = False
        wheels.file.write_bytes(b"changed")
        with pytest.raises(Failure, match="packChecksum"):
            session.install(package, "", False, True, pack=wheels)
        assert not peer.received and not peer.upload.exists()


@pytest.mark.parametrize(
    "key,value",
    [("version", "1.2.3"), ("release", "bookworm"), ("arch", "armhf"), ("other", "bad")],
)
def test_review_rejects_mislabeled_zip(pack, key, value):
    with pytest.raises(Failure, match="packPlatform"):
        pack(header={key: value})


def test_approved_bytes_still_need_matching_environment(package, pack, tmp_path):
    with pytest.raises(Failure, match="packPlatform"):
        pack(compression=zipfile.ZIP_DEFLATED)
    wheels = pack(header={"lock": "0" * 64})
    with pytest.raises(Failure, match="packPlatform"):
        wheels.verify(tmp_path, package.file)
    with pytest.raises(Failure, match="packChecksum"):
        Pack.local(package.release, wheels.target, wheels.file, "1" * 64)
    with pytest.raises(Failure, match="packPlatform"):
        Pack.local(
            package.release, Platform("bookworm", "arm64", "cp311"), wheels.file, wheels.digest
        )


@pytest.fixture
def feed(monkeypatch, pack, package):
    local = pack()
    server = package.release

    def asset(name, digest, size, url):
        return {
            "name": name,
            "digest": "sha256:" + digest,
            "size": size,
            "state": "uploaded",
            "browser_download_url": url,
        }

    row = {
        "tag_name": "v" + server.version,
        "draft": False,
        "prerelease": "-" in server.version,
        "assets": [
            asset(server.filename, server.sha256, server.size, server.url),
            asset(local.name, local.digest, local.size, local.url),
        ],
    }
    reads = []

    def metadata(suffix):
        assert suffix == "/tags/v" + server.version
        reads.append(suffix)
        return row

    def fetch(url):
        assert url == local.url
        reads.append(url)
        return io.BytesIO(local.file.read_bytes())

    monkeypatch.setattr(releases, "metadata", metadata)
    monkeypatch.setattr(releases, "fetch", fetch)
    return local, row, reads


def test_release_pack_fetched_only_after_review_and_recheck(feed, package, tmp_path):
    local, row, reads = feed
    download = Pack.official(package.release, local.target)
    assert download.digest == local.digest
    assert len(reads) == 1
    dest = tmp_path / "approved"
    dest.mkdir()
    assert download.verify(dest, package.file).read_bytes() == local.file.read_bytes()
    assert reads[:2] == [reads[0], reads[0]] and reads[-1] == local.url
    row["assets"][1]["digest"] = "sha256:" + "e" * 64
    with pytest.raises(Failure, match="packChecksum"):
        download.verify(dest, package.file)
    assert reads.count(local.url) == 1


@pytest.mark.parametrize("issue", ["server", "duplicate", "url", "pending", "absent"])
def test_release_linked_to_exact_server_build(feed, issue):
    local, row, reads = feed
    if issue == "server":
        row["assets"][0]["digest"] = "sha256:" + "d" * 64
    if issue == "duplicate":
        row["assets"].append(row["assets"][-1])
    if issue == "url":
        row["assets"][-1]["browser_download_url"] = "https://example.org/other.zip"
    if issue == "pending":
        row["assets"][-1]["state"] = "new"
    if issue == "absent":
        row["assets"].pop()
    with pytest.raises(Failure, match="packRelease"):
        Pack.official(local.server, local.target)
    assert len(reads) == 1
