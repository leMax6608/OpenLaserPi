# Extension API 1

An extension is a UTF-8 JSON document with a fixed set of declarations. OpenLaserPi never imports Python, runs JavaScript from a manifest, downloads plugin dependencies, opens extension-defined sockets or installs executable files. Use the same code review and release process as the server for any new executable adapter. A process running arbitrary Python would have service-level access.

## Try it

In **Extensions**, review a bundled package or upload a local JSON manifest. Inspect its version, functions and normalized SHA-256 digest. The digest binds approval to the reviewed content. A digest by itself cannot establish authorship. Confirm the source and install. Then explicitly enable and configure the extension. Updating requires a higher three-part numeric version, the same ID and a matching revision. The replacement is disabled until re-enabled.

- [Workshop monitor](../profiles/plugins/workshop.json) adds an Overview CPU threshold, an estimated-time rule to program reviews and result notices for active browser sessions. Optionally publish duplicate job transition events to the accessory topic. The publisher must also be configured under Integrations.
- [Coordinate drawing](../profiles/plugins/coordinates.json) loads [polyline.csv](../examples/polyline.csv) into a zero-power XY project. It also offers a profile, camera, project and material collection. Each copy is an explicit action. Use Studio and the normal job gates to proceed.

## Manifest

Supply api 1, id (3–72 lower-case letters, digits, dot and hyphen, starting with a letter), version, bilingual name and description objects with en and de, and one or more contributes entries. The API schema is available in authenticated `/api/openapi.json`. Up to 24 packages are allowed, each at most 128 KiB after normalization.

| Entry | Shape and behavior |
| --- | --- |
| dashboard | A metric and positive threshold for cpu, memory, disk, temperature, feed or pwm |
| analysis | A metric and positive threshold for seconds, burn, travel or total blocks in the verified preview. Display only. |
| notifications | Subset of running, completed, aborted, failed and interrupted. Up to four recent messages appear for eight seconds. |
| mqttEvent | One of lighting, exhaust, notification. Opt-in forwarding of job metadata to `<base>/events/<value>`. This does not control any accessory. Use independent safeguards. |
| importer | unit mm or in, separator comma or semicolon, optional closed. Accepts two plain numeric columns per ASCII line, up to 10,000 rows and 512 KiB. No formulas or headers. |
| materials | Version 1 collection. No imported test claims. Normal profile validation applies. |
| project | Version 1 Studio data. Explicit copy and independent compilation. |
| profile | Template for a built-in controller adapter. No device port. Only administrators can create a copy. No switch or controller write. |
| camera | Local camera provider template, disabled, with no viewing, calibration or recording rules. No network targets. Only administrators can create a copy. |

## REST

All paths below start with `/api/plugins`. Use a logged-in browser session with `X-OpenLaserPi: 1` for administrator writes.

- GET the collection to list installed entries. Administrators can GET `/examples` or POST a manifest to `/inspect`. Inspect returns normalized manifest, sha256, revision and provides.
- POST the collection with manifest, sha256, revision and approved true. PUT `/{id}?revision=N` with options (enabled, dashboardLimit, analysisLimit, notifications, mqtt). DELETE at the same path removes the package. Copies already in libraries remain.
- Operators can POST `/{id}/copy/project`, `/{id}/copy/materials` and multipart file to `/{id}/import`. Copying profile or camera requires an administrator session.

Extension rules receive only defined fields. They cannot change preflight, grant a role, inject commands or advance the queue. Individual invalid persisted manifests are skipped and counted. Event callbacks are isolated from the command loop. There is no third-party executable plugin ABI.
