"""Publish only a checked owner-requested preview. Never amend an existing release."""

import argparse
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from release_files import (  # noqa: E402
    check_sizes,
    digest,
    inventory,
    releases,
    require,
    validate_version,
    version,
)

REPO = releases.OWNER


def authorize(env: dict[str, str], payload: dict, v: str) -> str:
    validate_version(v)
    owner = REPO.split("/")[0]
    sha = env.get("GITHUB_SHA", "")
    require(env.get("GITHUB_REPOSITORY") == REPO, "Unexpected repository")
    require(env.get("GITHUB_ACTOR") == owner, "Owner push required")
    require(env.get("GITHUB_TRIGGERING_ACTOR") == owner, "Only the owner can rerun publication")
    require(env.get("GITHUB_EVENT_NAME") == "push", "Owner push required")
    require(env.get("GITHUB_REF") == "refs/heads/main", "Wrong branch")
    require(re.fullmatch(r"[a-f0-9]{40}", sha), "Missing commit")
    require(payload["forced"] is False and payload["deleted"] is False, "Unexpected push")
    commit = payload["head_commit"]
    require(commit["id"] == sha, "Commit does not match the trigger")
    require(commit["message"].strip() == f"chore(release): publish v{v}", "Wrong release intent")
    # Pull request and workflow_run payloads do not grant publication.
    return sha


def candidates(folder: Path, sha: str, run_id: str, v: str, manifest_hash: str) -> dict[str, str]:
    files = set(inventory(v).values())
    names = files | {f + ".sha256" for f in files} | {"BUILD.json", "SHA256SUMS"}
    require(folder.is_dir() and not folder.is_symlink(), "Missing release staging directory")
    require({p.name for p in folder.iterdir()} == names, "Unexpected files")
    sizes: dict[str, int] = {}
    for name in names:
        path = folder / name
        require(path.is_file() and not path.is_symlink(), "Unsafe file")
        sizes[name] = path.stat().st_size
    check_sizes(v, sizes)
    hashes = {name: digest(folder / name) for name in sorted(names)}
    require(manifest_hash == hashes["SHA256SUMS"], "Untrusted manifest")
    lines = "".join(f"{h}  {n}\n" for n, h in hashes.items() if n != "SHA256SUMS")
    require(lines.encode() == (folder / "SHA256SUMS").read_bytes(), "Invalid release checksums")
    data = json.loads((folder / "BUILD.json").read_bytes())
    require(
        data["commit"] == sha
        and data["version"] == v
        and data["workflow"] == f"{releases.SITE}/actions/runs/{run_id}"
        and data["channel"] == "prerelease"
        and data["setupSigned"] is False
        and data["physicalControl"] is False
        and data["hardwareTested"] is False
        and data["sha256"] == {f: hashes[f] for f in files},
        "Wrong version, workflow or commit",
    )
    return hashes


def check_remote(row: dict, sha: str, tag: str, expected: dict[str, str], draft: bool) -> None:
    require(row["tag_name"] == tag and row["target_commitish"] == sha, "Wrong release target")
    require(row["draft"] is draft and row["prerelease"] is True, "Wrong release channel")
    require(len(row["assets"]) == len(expected), "Wrong asset count")
    remote = {}
    for item in row["assets"]:
        require(item["state"] == "uploaded", "Upload incomplete")
        remote[item["name"]] = item["digest"]
    require(remote == {k: "sha256:" + h for k, h in expected.items()}, "GitHub digest mismatch")


def api(endpoint: str, patch: dict | None = None):
    args = ["gh", "api", f"repos/{REPO}/{endpoint}"]
    if patch is not None:
        args += ["--method", "PATCH", "--input", "-"]
    return json.loads(
        subprocess.check_output(args, input=json.dumps(patch).encode() if patch else None)
    )


def check_target(tag: str, sha: str) -> None:
    require(api("git/ref/heads/main")["object"]["sha"] == sha, "The default branch advanced")
    refs = api("git/matching-refs/tags/" + tag)
    require(all(ref["ref"] != "refs/tags/" + tag for ref in refs), "Tag already exists")


def publish(folder: Path, notes: Path, sha: str, tag: str, expected: dict[str, str]) -> None:
    check_target(tag, sha)
    listing = "releases?per_page=100"
    require(all(r["tag_name"] != tag for r in api(listing)), "Release or draft already exists")
    subprocess.run(
        [
            "gh",
            "release",
            "create",
            tag,
            "--repo",
            REPO,
            "--target",
            sha,
            "--draft",
            "--prerelease",
            "--latest=false",
            "--title",
            "OpenLaserPi " + tag,
            "--notes-file",
            str(notes),
            *[str(folder / n) for n in sorted(expected)],
        ],
        check=True,
    )
    # A failed check leaves only the draft for the owner to inspect. Never overwrite it.
    for attempt in range(6):
        drafts = [r for r in api(listing) if r["tag_name"] == tag]
        if (
            len(drafts) == 1
            and len(drafts[0]["assets"]) == len(expected)
            and all(item.get("digest") for item in drafts[0]["assets"])
        ):
            break
        if attempt < 5:
            time.sleep(3)
    require(len(drafts) == 1, "Cannot identify uploaded draft")
    row = drafts[0]
    check_remote(row, sha, tag, expected, draft=True)
    require(type(row["id"]) is int and row["id"] > 0, "Invalid draft identifier")
    check_target(tag, sha)
    result = api(
        "releases/" + str(row["id"]), {"draft": False, "prerelease": True, "make_latest": "false"}
    )
    check_remote(result, sha, tag, expected, draft=False)
    require(api("commits/" + tag)["sha"] == sha, "Published tag verification failed")
    print(f"Verified {len(expected)} assets at {releases.SITE}/releases/tag/{tag}")


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--publish", type=Path)
    args = cli.parse_args()
    v = version()
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_bytes())
    sha = authorize(dict(os.environ), event, v)
    tag = "v" + v
    notes = ROOT / "release" / (tag + ".md")
    require(notes.is_file() and not notes.is_symlink(), "Missing notes")
    require(0 < notes.stat().st_size < 6000, "Check release notes length")
    require(
        subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip() == sha,
        "Expected an exact checkout",
    )
    if args.publish:
        run_id = os.environ["GITHUB_RUN_ID"]
        hashes = candidates(args.publish, sha, run_id, v, os.environ["CHECKED_MANIFEST"])
        require(os.environ.get("GH_TOKEN"), "No workflow credential")
        publish(args.publish, notes, sha, tag, hashes)
    else:
        print(f"Validated prerelease request for {tag} at {sha}")


if __name__ == "__main__":
    main()
