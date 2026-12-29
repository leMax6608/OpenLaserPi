# Contributing to OpenLaserPi

Read [community expectations](CODE_OF_CONDUCT.md), [engineering rules](AGENTS.md) and the [threat and hazard model](docs/architecture/threat-and-hazard-model.md). Use a feature branch and a pull request. Discuss protocol extensions, new dependencies and changes to machine authorization before implementation.

## Build and test

Use Python 3.12 with uv 0.14.0, Node 24.24.0, pnpm 11.25.0, Git and GNU Make or a compatible make. Use an isolated checkout with no connected laser.

```sh
make setup
make check test audit
pnpm --dir frontend exec playwright install chromium --only-shell
make e2e
make desktop-check
make demo
```

On Linux the browser may need operating-system dependencies. The [quality workflow](https://github.com/leMax6608/OpenLaserPi/blob/main/.github/workflows/quality.yml) records the verified runner commands. Desktop checks require Qt dependencies as documented in [Setup](docs/installation/setup.md). On macOS or Linux, use `make firmware-check` to [exercise the serial adapter against GRBL 1.1h](docs/development/firmware.md) in a private emulator. Use `make format` before submitting. Use `make build` for static assets. The demo uses a persistent local directory under .local. Automated browser tests always start fresh, private loopback servers.

The WebKit CI job uses the [official Playwright image](https://playwright.dev/docs/docker) on Ubuntu 24.04. A Playwright upgrade must update the image version and OCI index digest in `.github/workflows/browsers.yml` together. Check the registry digest against the SHA-256 of the response bytes for the same `vVERSION-noble` tag at `https://mcr.microsoft.com/v2/playwright/manifests/vVERSION-noble`. Verify the Linux amd64 entry before pinning. Checkout can use its archive fallback in the image. The job builds from both lockfiles and checks the WebKit executable before running the browser suite.

The [browser matrix](https://github.com/leMax6608/OpenLaserPi/blob/main/.github/workflows/browsers.yml) repeats the same E2E suite in Firefox and WebKit. Install the matching Playwright binaries with `pnpm --dir frontend exec playwright install firefox webkit`. After `make build`, use `uv run --locked pnpm --dir frontend exec playwright test --browser=firefox` or `--browser=webkit`. Playwright WebKit is an engine check. Test branded browsers and assistive technology separately. If Firefox exits before opening a page on macOS 27, see [Playwright #42768](https://github.com/microsoft/playwright/issues/42768) and use the Linux runner. Keep OS privacy protections enabled.

- Keep code, comments, primary docs, issues and commit messages in English. Use conventional commits such as `fix(jobs): invalidate approval after origin change`. Keep unrelated changes separate.
- Add an English and a German entry for every visible message and error. Verify dynamic labels and placeholders in both languages. Test keyboard operation, touch widths, dark and light contrast. Provide screenshots from the actual application when they clarify a review.
- Stage reviewed runtime assets and guide files, then use `make inventory` and inspect the changes to scripts/server-files.txt. Server packaging includes only these paths and validated assets from Vite's output manifest. Never add private files to either list. Use `make package` from a clean checkout for distribution.
- Keep migrations additive and numbered. Include a backup and recovery path. Preserve versioned exchange formats. Investigate a lockfile change before committing it and review third-party notices. When backend runtime dependencies change, regenerate deployment/requirements.txt with `uv export --locked --no-dev --no-emit-project --no-header --no-annotate --output-file deployment/requirements.txt`.
- Test failures as well as success. Update [the validation log](docs/development/validation.md). Mark skipped platforms and untested hardware explicitly. Run destructive installation tests only on the fresh hosted runner indicated by the scripts.
- Never submit private data, credentials, controller serials, real customer drawings or personal camera captures. Submit only material you have the right to contribute under the project's [MIT license](LICENSE). Keep third-party licenses and attribution intact.

## Profiles, presets and extensions

Submit a focused data file with a simulator fixture, source and version. Keep unknown fields unknown. A controller name, material name or rated module power never establishes compatibility. Do not supply unverified emission defaults. Link the manual for the exact variant, list remaining assumptions and follow the [validation record](docs/hardware/validation.md). For new extension capabilities, see [the extension contract](plugins/README.md).

## Releases

Use semantic versions and mark all unqualified builds as prereleases. The Python distribution version uses the corresponding PEP 440 spelling. Record changes in the changelog and preserve interoperability. Verify cold installation, browser tests, hashes, third-party notices and recovery before publishing. Release preparation never authorizes firmware changes or a physical test.

Follow the [prerelease procedure](docs/development/release.md) for a build rehearsal, publication checks and failure recovery.

## Continuous integration

Run the checks for your change locally before opening a pull request against `main`. The **Quality** run groups the core checks, all three browsers and the Linux Setup tests into one result. A push to `main` still checks the integrated tree with Chromium. Release notes trigger the complete release gate. Path-specific Linux and integration checks remain independent.

Use **Actions → Setup packages → Run workflow** to rehearse all five desktop packages on native hosts, including the full Raspberry Pi OS download. This matrix is mandatory during prerelease publication. A normal pull request or merge never starts that distribution build. Failures remain visible in Actions. Check the failed step and runner availability before submitting another build.
