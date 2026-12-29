"""Exercise the hosted runner's source rewrite without modifying any APT files."""

import subprocess
from pathlib import Path


def test_browser_mirror_keeps_signatures_and_other_repositories():
    script = Path(__file__).resolve().parents[2] / ".github/ubuntu-archive.sed"
    source = """Types: deb
URIs: http://azure.archive.ubuntu.com/ubuntu/
Suites: noble noble-updates noble-backports
Components: main restricted universe multiverse
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg

Types: deb
URIs: https://azure.archive.ubuntu.com/ubuntu
Suites: noble-security
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg

URIs: https://other.example/ubuntu
URIs: https://azure.archive.ubuntu.com/ubuntu-extra
# URIs: http://azure.archive.ubuntu.com/ubuntu
"""
    expected = source.replace(
        "http://azure.archive.ubuntu.com/ubuntu/", "https://archive.ubuntu.com/ubuntu", 1
    ).replace("https://azure.archive.ubuntu.com/ubuntu", "https://archive.ubuntu.com/ubuntu", 1)
    for data in (source, expected):
        result = subprocess.run(
            ["sed", "-E", "-f", str(script)],
            input=data,
            check=True,
            text=True,
            capture_output=True,
        )
        assert result.stdout == expected
