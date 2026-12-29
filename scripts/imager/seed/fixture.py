"""Check the upstream output. Only a public key ever leaves the generating process."""

import re
import subprocess
from pathlib import Path

import yaml
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat


def check(directory: Path, key: bytes) -> None:
    data = (directory / "user-data").read_bytes()
    assert data.startswith(b"#cloud-config\n")
    user_data = yaml.safe_load(data)
    user = user_data["user"]
    assert user_data["hostname"] == "olp-boot-check"
    assert user_data["ssh_pwauth"] is False
    assert user["name"] == "olpci" and user["lock_passwd"] is True
    assert "passwd" not in user and user.get("sudo") is None
    assert user["ssh_authorized_keys"] == [key.decode("ascii")]
    assert user_data["runcmd"] == [["systemctl", "enable", "--now", "ssh"]]
    metadata = yaml.safe_load((directory / "meta-data").read_bytes())
    identifier = metadata["instance-id"]
    assert re.fullmatch("rpi-imager-[0-9]{13}", identifier)
    assert (directory / "cmdline").read_text() == " ds=nocloud;i=" + identifier


def main():
    key = (
        Ed25519PrivateKey.generate()
        .public_key()
        .public_bytes(Encoding.OpenSSH, PublicFormat.OpenSSH)
    )
    with Path("guest.pub").open("xb") as file:
        file.write(key + b"\n")
    subprocess.run(["../make-seed"], timeout=10, check=True)
    check(Path("."), key)
    print("Verified official user data, account lock, SSH key and NoCloud instance binding.")


if __name__ == "__main__":
    main()
