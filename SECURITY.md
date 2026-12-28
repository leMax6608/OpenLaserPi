# Security and safety

Use this alpha in an isolated workshop network. Motion is simulated. Never rely on this service as a protective device. Avoid exposing the service to the public Internet. Do not send passwords, raw logs, camera images, personal files or private keys in issues.

Report suspected vulnerabilities privately through GitHub's private security reporting when enabled, or contact the maintainer through their published GitHub contact channel. If neither is available, open a public issue asking for a private channel without disclosing details.

## Dependency review

Run `uv audit --locked` and `pnpm --dir frontend audit`. On 2026-12-28 uv reported [GHSA-rr9w-vmjp-9cg9](https://github.com/advisories/GHSA-rr9w-vmjp-9cg9) against Pillow 13.0.0, with no patched version. OpenLaserPi does not use ImageMath or accept TIFF input. The quality gate uses uv's **ignore until fixed** for just that advisory. It must fail again when remediation is available. Keep the importer restricted and remove the exception on upgrade. Review all new advisories independently.

Security controls reduce risk. They have not been independently audited. Only the current development branch receives fixes during alpha.
