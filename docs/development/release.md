# Prerelease procedure

This procedure is for the owner of the [canonical repository](https://github.com/leMax6608/OpenLaserPi). A manual run of [Verified prerelease](https://github.com/leMax6608/OpenLaserPi/blob/main/.github/workflows/release.yml) is a build rehearsal. It cannot publish a release. The publisher accepts preview versions only. It never replaces existing assets, tags or releases.

## Prepare a candidate

1. Review the [delivery checklist](../../ROADMAP.md), [validation matrix](validation.md), [third-party notices](../../NOTICE.md) and [security advisories](../../SECURITY.md). Record the exact limits on physical access and unsigned distribution.
2. Keep the application, frontend, packaging metadata, installer, documentation examples and changelog consistent. For example, `0.1.0-alpha.1` is `0.1.0a1` in the Python package. Regenerate the lockfiles and reviewed runtime inventory when needed.
3. Build from a clean public checkout. Follow [Contributing](../../CONTRIBUTING.md) and run the [native and offline checks](https://github.com/leMax6608/OpenLaserPi/blob/main/.github/workflows/linux.yml) on disposable hosts. Never target a real machine.
4. Review the release notes in English. Include the installation paths, migration considerations, known risks, test environments and open hardware work. Use absolute URLs into the versioned source for links on GitHub's release page.

### Describe upgrade impact

Include these optional fields as plain text in the release notes, one unindented line per key. Replace all example values with the values checked for that candidate.

```text
Minimum OpenLaserPi: 0.1.0-alpha.1
Affected protocols: grbl, grblhal, fluidnc
USB setup: review
```

Use a supported version string without a leading v. List affected protocols from `simulator`, `grbl`, `grblhal` and `fluidnc`, or write `none` alone. Set the USB value to `unchanged`, `review` or `repeat`. An absent, duplicated or invalid field is shown as unknown. Keep these lines in the release summary visible to the client. The System page matches the declared protocols against local profiles. The fields are advisory. Continue to verify signed-off test results, backup compatibility and any migration or setup instructions separately.

## Verify the files

Archive assembly, publication and readback use the same size limits.

| Asset | Maximum |
| --- | ---: |
| Server archive | 32 MiB |
| Wheel pack or source archive | 96 MiB |
| Desktop package with image recipe | 128 MiB |
| Entire preview | 960 MiB |

The workflow uses the same commit for all jobs. Quality, the browser matrix, Linux packages, Setup packages, offline dependencies, workshop integrations and image verification all have to pass. The following checks run before publication.

- compares Linux x64 and arm64 server archives with the server bundled by the Setup builds
- runs the update client's bounded archive validation, compares source files with the checkout and rechecks the generated web inventory
- verifies all six dependency packs with the native installer logic and checks the corresponding library sources and license files
- selects the exact desktop artifacts for Windows x64 and ARM64, macOS Intel and Apple silicon, and Linux x64
- checks the actual automatic OS download in each installed Setup package before collecting the files
- generates a `BUILD.json` tied to the commit and workflow run, per-file checksums and a combined `SHA256SUMS`.

## Check the packaged image workflow

Each installed program first runs `--self-test` offline. This also creates a [verified TLS context](https://docs.python.org/3.12/library/ssl.html#ssl.create_default_context). The Setup workflow uses `scripts/check_installed_setup.py` on the Windows installation, read-only DMG mount or extracted Linux bundle. A normal push runs just that offline check.

Desktop pull requests, explicit Setup workflow runs and release builds also set `OLP_TEST_INSTALLED_IMAGE=1`. The wrapper requires the independent `OLP_TEST_SERVER_HASH` and `OLP_TEST_IMAGE_HASH` values from the same commit before invoking `--self-test-image`. This option downloads the pinned Raspberry Pi OS over HTTPS through the offscreen German wizard. It needs at least 2 GiB free in the temporary directory and can take several minutes. It checks the expanded digest against the Linux recipe, the checksum sidecar, the two local URLs, the icon and the final page. The temporary directory is discarded. The test stops before launching Imager and cannot verify card writing, OS customization or a Pi board.

If HTTPS initialization fails, use the [managed build](../installation/setup.md#building) and check the system trust store. Keep certificate and hostname verification enabled. An image or packaging failure blocks publication. Look for its stage and exit code in the job log.

## Inspect the candidate

To rehearse the collection locally, download and unpack each individual `setup-*`, `server-*` and `wheels-*` artifact into `incoming/ARTIFACT-NAME/` for one commit. Use a fresh directory, a trusted checkout of that revision and the numeric run ID. No credential is needed for the local check.

```sh
python3 -I scripts/release_files.py incoming checked "$(git rev-parse HEAD)" "$RUN_ID"
(cd checked && shasum -a 256 -c SHA256SUMS)
```

The workflow keeps the assembled set as `checked-prerelease` for seven days. Setup now calls the reusable image verification workflow. The native jobs compare its recipe digest with the job output and confirm the recipe targets the same server as the SSH installer. Only the changes travel inside the native packages. The complete local Raspberry Pi OS image and the Docker transfer test are excluded. [Build an image privately](../installation/image.md) or [transfer a local container](../installation/docker.md) as required.

## Publish and verify

To request a prerelease, the owner adds `release/vVERSION.md` in a dedicated push to `main` with the exact commit subject `chore(release): publish vVERSION`, replacing VERSION with the agreed preview version. Keep the branch still until publication finishes. This is an explicit publishing action. Editing a workflow, publishing to a fork or opening a pull request does not trigger it. Do not use a forced push.

The publisher rechecks intent and commit, validates the assembled files against the read-only job's manifest hash and refuses an existing version. Only its final job has repository contents write permission. It uploads a [draft](https://cli.github.com/manual/gh_release_create), checks every [GitHub asset digest](https://docs.github.com/en/rest/releases/assets) and verifies the default branch again before publishing as a prerelease. It checks the public release metadata and tagged commit afterwards. This process supplies integrity checks relative to GitHub. It does not sign the distribution.

- If a runner was never allocated, rerun the failed jobs for the unchanged commit. Do not substitute binaries from another revision.
- If validation fails before upload, inspect the first failing step, repair it and repeat all affected checks. Prepare a new release request after changes.
- If upload or the draft check fails, inspect the owner-visible draft, permissions, run ID and current tags. A partial draft must remain unpublished. The automation never deletes an existing draft or moves a tag.
- If the public readback fails, check the tag and release from a separate session before taking further action. Treat any incorrect published build as a release incident. Never replace a public version in place.
- After publication verify the tagged source, download hashes, preview channel, platform-specific offline pack selection and actual installation path. Link the release from the README only after the public check.

## Check a published preview

Run `scripts/check_downloads.py` from the reviewed release checkout with Git and Python 3.11 or newer. Use the independent commit SHA, release workflow ID and a new destination. The script compares the exact public inventory and each byte digest, confirms channel selection, revalidates the archive against the checkout and rechecks the hosted metadata before moving the folder into place. It needs no credentials and never runs downloaded executables.

### Verify the first preview

Alpha 1 predates the verifier. Later versions depend on packaging functions introduced after that release. For alpha 1 only, use the [compatible verifier](https://github.com/leMax6608/OpenLaserPi/blob/f7a942638093ecf89693c0a2cb4aca87ddae54b9/scripts/check_downloads.py) with its pinned checksum. This example needs curl, Git, Python 3.11 or newer and at least 1 GiB of free space.

```sh
(
  set -eu
  root=$(mktemp -d)
  git clone --branch v0.1.0-alpha.1 --depth 1 https://github.com/leMax6608/OpenLaserPi.git "$root/source"
  test "$(git -C "$root/source" rev-parse HEAD)" = 23e945078fc1f6105d09fd0aea4d97cef3f328c9
  test ! -e "$root/source/scripts/check_downloads.py"
  check="$root/source/scripts/check_downloads.py"
  curl -fsSL --retry 3 --proto '=https' --proto-redir '=https' --max-filesize 32768 \
    "https://raw.githubusercontent.com/leMax6608/OpenLaserPi/f7a942638093ecf89693c0a2cb4aca87ddae54b9/scripts/check_downloads.py" -o "$check"
  python3 -I -c 'import hashlib, pathlib, sys
if hashlib.sha256(pathlib.Path(sys.argv[1]).read_bytes()).hexdigest() != sys.argv[2]:
    raise SystemExit("Verifier digest mismatch")' "$check" 3dc3be4b27b36f8927e7b7859982a9370731f9f521f90378788da086fa1188f0
  python3 -I "$root/source/scripts/check_downloads.py" "$root/verified" \
    --commit 23e945078fc1f6105d09fd0aea4d97cef3f328c9 --run-id 52318136699
  printf '%s\n' "$root/verified"
)
```

Preserve the expected digests in [the download record](../installation/downloads.md), pin the tested commit and server digest in the [published installation workflow](https://github.com/leMax6608/OpenLaserPi/blob/main/.github/workflows/published.yml) and refresh both installation guides. A unit check keeps the example commands consistent. Rerun the public check and installation workflow when investigating a report. A mismatch warrants investigation before installation, even when the version name matches.

## Check the upgrade from the original preview

On each isolated Linux runner, `scripts/check_upgrade.py` obtains the first release by its pinned digest and invokes that release's own archive validator on the candidate. It checks refusal to stage and install with a disconnected physical profile before switching back to simulation. The regular build then installs from the checked local candidate.

For a **published** target newer than the first preview, include `/usr/bin/python3 -I scripts/check_upgrade.py --published` after the fresh lifecycle check in the pinned workflow. It requires a clean GitHub-hosted runner and a verified public server file in `artifacts/`. It asks the old service to discover the preview, stages the exact pinned version, checks its encrypted backup and verifies that staging alone leaves the original version running. A separate local invocation of the old administrator tool applies the verified archive. Both paths check migration, rollback of deleted content, credential revocation, reinstallation and rescue import. This exercise removes its disposable installation. Never point it at a workstation or existing Pi.
