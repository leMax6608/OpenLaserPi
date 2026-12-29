# Security and safety

Use an isolated workshop network. Keep the service off the public Internet. Do not send passwords, raw logs, camera images, personal files or private keys in issues.

**No password** is an explicit opt-in for isolated local networks. It gives anyone who can reach the local service the full permissions of a known account name, including any administrator permissions. Use a password for shared networks. See [account modes](docs/configuration/accounts.md#no-password).

## Machine access

New installations start in simulation. The published alpha.1 serial interface supports diagnostics only. The alpha.2 server also contains [experimental USB control](docs/hardware/usb-control.md). On a locally authorized installation it can command physical motion and laser output. No laser has been qualified. Opening a serial port can reset a controller, and an interrupted connection does not confirm that motion or emission has stopped.

Never rely on software as a protective device. Follow the [independent protection and local validation checklist](docs/hardware/validation.md) and review the [threat and hazard model](docs/architecture/threat-and-hazard-model.md) before considering hardware access. A power switch alone does not establish a safety interlock. Keep hardware disconnected during development and automated tests.

Report suspected vulnerabilities privately through GitHub's private security reporting when enabled, or contact the maintainer through their published GitHub contact channel. If neither is available, open a public issue asking for a private channel without disclosing details.

## Dependency review

Run `uv audit --locked` and `pnpm --dir frontend audit`. On 2026-12-28 uv reported [GHSA-rr9w-vmjp-9cg9](https://github.com/advisories/GHSA-rr9w-vmjp-9cg9) against Pillow 13.0.0, with no patched version. OpenLaserPi does not use ImageMath or accept TIFF input. The quality gate uses uv's **ignore until fixed** for just that advisory. It must fail again when remediation is available. Keep the importer restricted and remove the exception on upgrade. Review all new advisories independently.

Security controls reduce risk. They have not been independently audited. Only the current development branch receives fixes during alpha.

## Upload handling

Follow the [upload contract](docs/api/http.md#upload-admission-and-limits). The server uses a separate unprivileged data directory, generated immutable content paths and attachment downloads. File types are allowlisted. Route authorization precedes [bounded multipart parsing](https://www.starlette.io/requests/#request-files), with credential checks repeated after an upload. Limit access to trusted workshop users. These [defense-in-depth practices](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) cannot eliminate the risks of malformed content or denial of service.

## PDF import

Keep the browser updated. Use the packaged application server. It applies a separate sandbox and content security policy to the converter. Preserve those headers in any reverse proxy. The page runs without a same-origin grant, forms, plug-ins or network connections. An isolated worker parses the selected bytes. The isolated frame opens a one-use message channel with the application origin. Studio verifies the exact frame window and its opaque origin before transferring bytes on the private port. The response is limited to fixed status categories and a bounded grayscale image with dimensions. No PDF scripting API or HTML content is enabled. Input limits and a conversion timeout reduce resource exposure, but malformed documents can still exhaust browser resources. The converter is experimental and cannot establish the correctness of a page rendering. See [Studio limits](docs/getting-started/studio.md).
