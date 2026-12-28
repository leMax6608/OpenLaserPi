"""Check in-repository documentation links without contacting third parties."""

import re
from pathlib import Path
from urllib.parse import unquote, urlsplit

import pytest

ROOT = Path(__file__).resolve().parents[2]
PACKAGED = set((ROOT / "scripts/server-files.txt").read_text(encoding="ascii").splitlines())
DOCUMENTS = sorted(
    {
        *ROOT.glob("*.md"),
        *((ROOT / "docs").rglob("*.md")),
        ROOT / "plugins/README.md",
        ROOT / "installer/licenses/README.md",
        ROOT / ".github/PULL_REQUEST_TEMPLATE.md",
    }
)


@pytest.mark.parametrize("file", DOCUMENTS, ids=[str(p.relative_to(ROOT)) for p in DOCUMENTS])
def test_local_links_and_images(file):
    source = file.read_text(encoding="utf-8")
    stripped = re.sub(r"^" + chr(96) * 3 + r".*?^" + chr(96) * 3, "", source, flags=re.S | re.M)
    links = re.findall(r"\[[^]\n]*\]\(([^\s)]+)", stripped)
    links += re.findall(r'<(?:img|source) [^>]*?src(?:set)?="([^"]+)"', stripped)
    for link in links:
        url = urlsplit(link)
        if url.scheme:
            assert url.scheme in {"https", "http", "mailto"}, link
            continue
        target = (file.parent / unquote(url.path)).resolve() if url.path else file
        assert target.is_relative_to(ROOT) and target.exists(), link
        if file.relative_to(ROOT).as_posix() in PACKAGED:
            assert target.relative_to(ROOT).as_posix() in PACKAGED, (file, link)
        if target.is_file():
            assert target.stat().st_size > 0, link
        if url.fragment and target.suffix == ".md":
            titles = re.findall(r"^#{1,6}\s+(.+)$", target.read_text(encoding="utf-8"), re.M)
            anchors = {
                re.sub(r"[^\w -]", "", title.lower()).strip().replace(" ", "-") for title in titles
            }
            assert unquote(url.fragment) in anchors, link


def test_public_guides_and_clean_installer_use_identical_verified_archive():
    instructions = []
    downloads = (ROOT / "docs/installation/downloads.md").read_text(encoding="utf-8")
    packages = re.findall(
        r"\[.+?\]\((https://github\.com/leMax6608/OpenLaserPi/releases/download/[^)/]+/[^)/]+)\)"
        r" \| `([a-f0-9]{64})`",
        downloads,
    )
    assert len(set(packages)) == len(packages) == 13
    assert len({address for address, _ in packages}) == len(packages)
    [(archive, sha)] = [(url, digest) for url, digest in packages if url.endswith("-server.tar.gz")]
    directory, name = archive.rsplit("/", 1)
    workflow = (ROOT / ".github/workflows/published.yml").read_text(encoding="utf-8")
    source = re.search(r"ref: ([a-f0-9]{40})", workflow)
    assert source and source.group(1) in downloads
    for guide in ["installation/linux.md", "de/installation.md"]:
        text = (ROOT / "docs" / guide).read_text(encoding="utf-8")
        [script] = re.findall(r"^```sh\n(\(\n  set -eu\n.*?^\))\n```", text, re.S | re.M)
        assert script.index("sha256sum --check") < script.index("tar -xzf")
        assert script.index("SHA256SUMS") < script.index("sudo bash install.sh")
        instructions.append(script)
    assert instructions[0] == instructions[1]
    for script in [workflow, instructions[0]]:
        assert "file=" + name in script
        assert f'"{directory}/$file"' in script
        assert " --proto '=https' --proto-redir '=https'" in script
        assert sha + ' "$file"' in script


def test_published_image_guides_bind_scripts_and_archives_to_same_tag():
    downloads = (ROOT / "docs/installation/downloads.md").read_text(encoding="utf-8")
    [server] = re.findall(r"[-a-z0-9.]+-server[.]tar[.]gz", downloads)
    [wheels] = re.findall(r"[-a-z0-9.]+-wheels-trixie-arm64-cp313[.]zip", downloads)
    [commit] = re.findall(r"commit/([a-f0-9]{40})", downloads)
    [tag] = set(re.findall(r"releases/download/(v[^/]+)/", downloads))
    blocks = []
    for guide in ["installation/image.md", "de/abbild.md"]:
        text = (ROOT / "docs" / guide).read_text(encoding="utf-8")
        [script] = re.findall(r"^```sh\n(\(\n  set -eu\n.*?^\))\n```", text, re.S | re.M)
        assert f"--branch {tag} " in script and commit in script
        assert f"releases/download/{tag}\n" in script
        for filename, part in [(server, "server"), (wheels, "wheels")]:
            line = next(row for row in downloads.splitlines() if filename in row)
            [digest] = re.findall(r"[a-f0-9]{64}", line)
            assert f"{part}={filename}\n" in script
            assert "--" + part + "-sha256 " + digest in script
        blocks.append(script)
    assert blocks[0] == blocks[1]


def test_desktop_downloads_match_the_verified_inventory_in_both_languages():
    guides = [
        (ROOT / "docs" / folder / "downloads.md").read_text(encoding="utf-8")
        for folder in ("installation", "de")
    ]
    records = []
    for guide in guides:
        header, _, _ = guide.partition("<details>")
        assets = re.findall(
            r"\| (.+?) \| \[([^\]]+)\]\((https://github\.com/leMax6608/OpenLaserPi/releases/download/[^)]+)\) \| (\d+[.,]\d) MB \|",
            header,
        )
        expected = [
            ("Windows · Intel / AMD", "x64 · EXE", "windows-x64-unsigned.exe"),
            ("Windows · ARM", "ARM64 · EXE", "windows-arm64-unsigned.exe"),
            ("Mac · Apple silicon", "ARM64 · DMG", "macos-arm64-unsigned.dmg"),
            ("Mac · Intel", "x64 · DMG", "macos-x64-unsigned.dmg"),
            ("Linux · Intel / AMD", "x64 · TAR.GZ", "linux-x64-unsigned.tar.gz"),
        ]
        for (host, kind, url, size), (target, label, suffix) in zip(assets, expected, strict=True):
            assert host == target and kind == label and url.endswith("-" + suffix)
            assert float(size.replace(",", ".")) > 0
            assert guide.count(url) == 2
            assert re.search(re.escape(url) + r"\) \| " + chr(96) + "[0-9a-f]{64}", guide)
        links = re.findall(
            r"\((https://github\.com/leMax6608/OpenLaserPi/(?:releases|commit|actions)/[^)]+)\)",
            guide,
        )
        hashes = re.findall("[a-f0-9]{64}", guide)
        assert len(hashes) == 13 and len(set(links)) == 18
        records.append((links, hashes, [s.replace(",", ".") for _, _, _, s in assets]))
    assert records[0] == records[1]
