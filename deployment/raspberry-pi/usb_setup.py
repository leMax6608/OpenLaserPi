#!/opt/openlaserpi/current/venv/bin/python -I
"""Local USB enrollment for the managed Linux service. Never open a serial port."""

import argparse
import json
import os
import re
import stat
import subprocess
import sys
import tempfile
from pathlib import Path

BASE = Path("/opt/openlaserpi/current")
DATA = Path("/var/lib/openlaserpi")
sys.path.insert(0, str(BASE / "backend"))

from openlaserpi.core import Problem, check, digest  # noqa: E402
from openlaserpi.safety import commission, local_key  # noqa: E402
from openlaserpi.safety.enrollment import MAX_BYTES, PENDING, Candidate  # noqa: E402
from openlaserpi.transport.serial import ports  # noqa: E402


def pending(code: str, uid: int) -> Candidate:
    # Private, untrusted service data. Resolve each component from its parent.
    check(re.fullmatch(r"[a-f0-9]{64}", code), "invalid")
    directory = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    root = os.open(DATA, directory)
    try:
        private = os.open("private", directory, dir_fd=root)
        try:
            fd = os.open(PENDING, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=private)
        finally:
            os.close(private)
    finally:
        os.close(root)
    try:
        info = os.fstat(fd)
        check(
            stat.S_ISREG(info.st_mode)
            and info.st_uid == uid
            and info.st_nlink == 1
            and not info.st_mode & 0o077
            and 0 < info.st_size <= MAX_BYTES,
            "commissionFile",
        )
        data = os.read(fd, MAX_BYTES + 1)
    finally:
        os.close(fd)
    check(len(data) == info.st_size and digest(data) == code, "usbReviewExpired")
    candidate = Candidate.model_validate_json(data)
    candidate.verify()
    return candidate


def assign_key(key: str, *, remove: bool = False) -> None:
    """Grant a volatile read ACL on just this event node. No general input access."""
    selected = local_key.devices().get(key)
    if not selected:
        raise Problem("keyUnavailable")
    fd = os.open("/dev/input/" + selected.name, os.O_PATH | os.O_NOFOLLOW)
    try:
        info = os.fstat(fd)
        check(
            stat.S_ISCHR(info.st_mode)
            and os.major(info.st_rdev) == 13
            and (selected / "dev").read_text().strip() == f"13:{os.minor(info.st_rdev)}"
            and local_key.identify(selected) == key,
            "keyUnavailable",
        )
        options = ["-x", "u:openlaserpi"] if remove else ["-m", "u:openlaserpi:r"]
        subprocess.run(
            ["/usr/bin/setfacl", *options, f"/proc/self/fd/{fd}"],
            check=True,
            pass_fds=(fd,),
            stdin=subprocess.DEVNULL,
            timeout=5,
            env={"PATH": "/usr/bin:/bin", "LC_ALL": "C"},
        )
    finally:
        os.close(fd)


def write_record(record: commission.Installation, gid: int) -> None:
    location = commission.LOCATION
    data = record.model_dump_json().encode()
    check(len(data) <= 8192, "commissionFile")
    with tempfile.NamedTemporaryFile(dir=location.parent, delete=False) as out:
        try:
            out.write(data)
            out.flush()
            os.fchown(out.fileno(), 0, gid)
            os.fchmod(out.fileno(), 0o640)
            os.fsync(out.fileno())
            os.replace(out.name, location)
        except Exception:
            Path(out.name).unlink(missing_ok=True)
            raise
    check(commission.installed() == record, "commissionFile")


def text(de: bool, en: str, german: str) -> str:
    return german if de else en


def confirm(de: bool, word: str) -> None:
    message = text(
        de,
        "Type {word} to confirm or press Enter to cancel. ",
        "Zum Bestätigen {word} eingeben. Eingabe ohne Text bricht ab. ",
    )
    check(input(message.format(word=word)) == word, "safety")


def display_key(key: str, de: bool) -> None:
    selected = local_key.devices().get(key)
    if not selected:
        raise Problem("keyUnavailable")
    label = json.dumps((selected / "device/name").read_text().strip()[:90])
    print(f"/dev/input/{selected.name}  {label}  {key[:16]}")
    print(
        text(
            de,
            "Dedicated local F8/Esc keyboard only. The server will have read access to this device until disconnection or reboot. Never use a keyboard for passwords. A key cannot detect an enclosure or a switch.",
            "Nur eine eigene lokale F8/Esc-Tastatur verwenden. Bis zum Trennen oder Neustart erhält der Server Lesezugriff auf dieses Gerät. Keine Passwörter darauf eingeben. Eine Taste erkennt weder Gehäuse noch Schalter.",
        )
    )


def remove_permission(de: bool) -> None:
    record = commission.installed()
    print(
        text(
            de,
            "Remove local USB permission for this installation?",
            "Lokale USB-Freigabe für diese Installation entfernen?",
        )
    )
    confirm(de, "REMOVE")
    # Keep the record until revocation succeeds so a failed removal can
    # be retried. Unplugging or rebooting already removes a device ACL.
    if record.localKey and record.localKey in local_key.devices():
        assign_key(record.localKey, remove=True)
    commission.LOCATION.unlink()


def apply(candidate: Candidate, gid: int, de: bool) -> None:
    profile, record = candidate.profile, candidate.record
    previous = commission.installed() if os.path.lexists(commission.LOCATION) else None
    if previous and previous.localKey and previous.localKey != record.localKey:
        print(
            text(
                de,
                "Remove the previous dedicated keyboard permission first.",
                "Entferne zuerst die Freigabe für die bisherige USB-Tastatur.",
            ),
            "sudo /opt/openlaserpi/current/deployment/raspberry-pi/usb_setup.py remove",
            file=sys.stderr,
        )
        raise Problem("keyUnavailable")
    device = record.device(profile, ports())
    print(
        text(
            de,
            "Review the machine and the measured configuration.",
            "Prüfe Maschine und gemessene Konfiguration.",
        )
    )
    # ASCII escaping prevents untrusted controller or profile strings from
    # issuing terminal control sequences.
    print(
        json.dumps(
            {
                "profile": profile.model_dump(exclude={"notes"}),
                "usb": device["device"],
                "review": record.model_dump(exclude_none=True),
                "settings": candidate.settings,
                "named": candidate.named,
            },
            indent=2,
            ensure_ascii=True,
        )
    )
    if record.localKey:
        display_key(record.localKey, de)
    print(
        text(
            de,
            "Keep motion and emission physically isolated during setup. Confirm the machine, travel, reference, independent emergency stop and guards have been checked locally by a qualified person.",
            "Bei der Einrichtung Antriebe und Laser physisch getrennt halten. Bestätige die fachkundige Vor-Ort-Prüfung von Maschine, Verfahrweg, Referenz, unabhängigem Not-Aus und Schutzvorrichtungen.",
        )
    )
    if record.stage == "laser":
        print(
            text(
                de,
                "This permits supervised jobs with laser output. Confirm the isolated motion and fault tests passed, including interlocks, and the enclosure, extraction and fire precautions are effective.",
                "Damit sind beaufsichtigte Aufträge mit Laserleistung möglich. Bestätige die bestandenen Bewegungs- und Fehlertests bei isoliertem Laser einschließlich Schutzkontakten sowie wirksame Einhausung, Absaugung und Brandschutz.",
            )
        )
    else:
        print(
            text(
                de,
                "Motion only. Maintain independent isolation of the laser source.",
                "Nur Bewegung. Die Laserquelle muss unabhängig abgeschaltet bleiben.",
            )
        )
    confirm(de, record.stage.upper())
    candidate.verify()
    check(record.device(profile, ports()) == device, "serialReview")
    try:
        if record.localKey:
            assign_key(record.localKey)
        write_record(record, gid)
    except (OSError, ValueError, Problem, subprocess.SubprocessError):
        if record.localKey and not (previous and previous.localKey):
            if record.localKey in local_key.devices():
                assign_key(record.localKey, remove=True)
        raise


def main() -> None:
    import pwd

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("request", metavar="SHA256|key|remove")
    parser.add_argument("--de", action="store_true")
    args = parser.parse_args()
    de = args.de
    try:
        check(
            sys.platform == "linux"
            and os.geteuid() == 0
            and sys.flags.isolated
            and sys.stdin.isatty()
            and Path(__file__).resolve()
            == (BASE / "deployment/raspberry-pi/usb_setup.py").resolve(),
            "forbidden",
        )
        account = pwd.getpwnam("openlaserpi")
        check(account.pw_uid > 0 and account.pw_dir == str(DATA), "forbidden")
        with commission.lease():
            if args.request == "remove":
                remove_permission(de)
            elif args.request == "key":
                key = commission.installed().localKey
                if not key:
                    raise Problem("keyUnavailable")
                display_key(key, de)
                confirm(de, "F8")
                assign_key(key)
            else:
                apply(pending(args.request, account.pw_uid), account.pw_gid, de)
        print(
            text(
                de,
                "Local configuration saved. No machine commands sent. Refresh the machine page.",
                "Lokale Konfiguration gespeichert. Keine Maschinenbefehle gesendet. Lade die Maschinenseite neu.",
            )
        )
    except (OSError, ValueError, KeyError, Problem, EOFError, subprocess.SubprocessError) as exc:
        code = exc.code if isinstance(exc, Problem) else type(exc).__name__
        print(
            text(
                de,
                "Review failed. Check the request, isolation, device, permissions and acl package.",
                "Prüfung fehlgeschlagen. Prüfe Anfrage, Isolierung, Gerät, Berechtigungen und acl-Paket.",
            ),
            f"({code})",
            file=sys.stderr,
        )
        raise SystemExit(1) from None


if __name__ == "__main__":
    main()
