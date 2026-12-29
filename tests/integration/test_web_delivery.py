"""Static application payloads are independent of session and controller state."""

import gzip
import os

import pytest
from fastapi.testclient import TestClient
from openlaserpi import VERSION
from openlaserpi.core import Config
from openlaserpi.main import create_app
from openlaserpi.system.health import build_info

SAMPLE = b"/* OpenLaserPi */\n" * 175
SCRIPT = "/assets/main-123HelLo.js"
INDEX = b"<!doctype html>build one"


def test_deployment_labels_are_bounded_and_do_not_guess_a_package_from_a_folder(tmp_path):
    root = tmp_path / "releases" / f"{VERSION}-0123456789abcdef"
    web = root / "frontend/dist"
    (web / "assets").mkdir(parents=True)
    (web / "index.html").write_text(
        '<script type="module" src="/assets/index-x_2-0qAZ.js"></script>'
    )
    assert build_info(web, root) == {}
    (web / "assets/index-x_2-0qAZ.js").write_bytes(SAMPLE)
    assert build_info(web, root) == {"webBuild": "x_2-0qAZ"}
    (root / "SHA256SUMS").write_text("manifest fixture")
    assert build_info(web, root) == {"nativeBuild": "0123456789abcdef", "webBuild": "x_2-0qAZ"}
    assert build_info(web, tmp_path) == {"webBuild": "x_2-0qAZ"}
    (web / "index.html").write_text('<script src="/assets/index-../../home.js"></script>')
    assert build_info(web, root) == {"nativeBuild": "0123456789abcdef"}


@pytest.fixture
def www(tmp_path):
    web = tmp_path / "web"
    assets = web / "assets"
    assets.mkdir(parents=True)
    (web / "index.html").write_bytes(INDEX)
    for name in (
        SCRIPT[1:],
        "assets/style-12345678.css",
        "assets/reader-MR3_g-D1.mjs",
        "assets/font-11111111.woff2",
        "unversioned.js",
    ):
        (web / name).write_bytes(SAMPLE)
        (web / (name + ".gz")).write_bytes(gzip.compress(SAMPLE, mtime=0))
    (assets / "small-00112233.js").write_bytes(b"small")
    with TestClient(create_app(Config(tmp_path / "data", web))) as client:
        yield client, web


@pytest.mark.parametrize(
    ("accept", "expected"),
    [
        ("", "identity"),
        ("identity", "identity"),
        ("GZip", "gzip"),
        ("deflate,gzip;q=1,br", "gzip"),
        ("gzip;q=0,*;q=1", "identity"),
        ("gzip;q=0.2,identity;q=0.9", "identity"),
        ("gzip; q=1.1", "identity"),
        ("gzip;q=0.9,identity;q=0.2", "gzip"),
        ("*", "gzip"),
        ("br", "identity"),
        ("x-gzip", "gzip"),
        ("gzip, gzip;q=0", "identity"),
        ("identity;q=0, *;q=0", None),
    ],
)
def test_compression_negotiation(www, accept, expected):
    client, _ = www
    headers = {"accept-encoding": accept}
    response = client.get(SCRIPT, headers=headers)
    assert response.headers["vary"] == "Accept-Encoding"
    if expected is None:
        assert response.status_code == 406 and response.headers["cache-control"] == "no-store"
        return
    assert response.status_code == 200 and response.content == SAMPLE
    assert response.headers.get("content-encoding", "identity") == expected
    assert "immutable" in response.headers["cache-control"]
    size = int(response.headers["content-length"])
    assert size == (len(gzip.compress(SAMPLE, mtime=0)) if expected == "gzip" else len(SAMPLE))
    assert "javascript" in response.headers["content-type"]
    assert response.headers["x-content-type-options"] == "nosniff"
    head = client.head(SCRIPT, headers=headers)
    assert head.status_code == 200 and not head.content
    assert int(head.headers["content-length"]) == size


def test_precompressed_etags_offline_fallback_and_ranges(www):
    client, _ = www
    a = client.get(SCRIPT, headers={"accept-encoding": "gzip"})
    etag = a.headers["etag"]
    conditional = client.get(SCRIPT, headers={"accept-encoding": "gzip", "if-none-match": etag})
    assert conditional.status_code == 304
    assert conditional.headers["vary"] == "Accept-Encoding"
    assert "immutable" in conditional.headers["cache-control"]
    plain = client.get(SCRIPT, headers={"accept-encoding": "identity", "if-none-match": etag})
    assert plain.status_code == 200 and plain.headers["etag"] != etag
    part = client.get(SCRIPT, headers={"accept-encoding": "gzip", "range": "bytes=2-12"})
    assert part.status_code == 206 and part.content == SAMPLE[2:13]
    assert "content-encoding" not in part.headers
    fallback = client.get("/assets/small-00112233.js", headers={"accept-encoding": "gzip"})
    assert fallback.content == b"small" and "content-encoding" not in fallback.headers
    assert client.get(SCRIPT + ".gz").status_code == 404


def test_compress_only_build_scripts_and_css(www):
    client, _ = www
    for name, kind in [
        ("style-12345678.css", "text/css"),
        ("reader-MR3_g-D1.mjs", "text/javascript"),
    ]:
        result = client.get("/assets/" + name, headers={"accept-encoding": "gzip"})
        assert result.headers["content-encoding"] == "gzip"
        assert result.headers["content-type"] == kind
        assert result.content == SAMPLE
    for path in (
        "/assets/font-11111111.woff2",
        "/unversioned.js",
        "/api/setup",
        "/api/health",
        "/api/status",
    ):
        response = client.get(path, headers={"accept-encoding": "gzip"})
        assert "content-encoding" not in response.headers
        if not path.endswith(".woff2"):
            assert response.headers["cache-control"] == "no-store"


@pytest.mark.parametrize("route", ["/", "/index.html"])
def test_same_size_release_cannot_revalidate_previous_shell(www, route):
    client, web = www
    index = web / "index.html"
    os.utime(index, (0, 0))
    before = client.get(route)
    assert before.content == INDEX
    index.write_bytes(INDEX.replace(b"one", b"two"))
    os.utime(index, (0, 0))
    after = client.get(
        route,
        headers={
            "If-None-Match": before.headers["etag"],
            "If-Modified-Since": before.headers["last-modified"],
        },
    )
    assert after.status_code == 200 and after.content.endswith(b"two")
    assert after.headers["cache-control"] == "no-store"
