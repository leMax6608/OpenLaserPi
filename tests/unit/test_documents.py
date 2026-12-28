"""Check in-repository documentation links without contacting third parties."""

import re
from pathlib import Path
from urllib.parse import unquote, urlsplit

import pytest

ROOT = Path(__file__).resolve().parents[2]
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
    for guide in ["installation/linux.md", "de/schnellstart.md"]:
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
