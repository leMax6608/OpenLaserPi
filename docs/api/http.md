# Server API and events

Use a private, authenticated connection. The native default is [loopback](http://127.0.0.1:8787). Access it through a verified SSH tunnel when the Pi is on another computer. A running server serves the current [OpenAPI document](http://127.0.0.1:8787/api/openapi.json) to a signed-in client. Replace the origin with yours. All paths below start with `/api`. This interface may change during alpha. Use the server version from `GET /health` and test integrations on isolated simulation data.

## Authentication

The web app uses an HttpOnly session cookie. Cookie clients send `X-OpenLaserPi: 1` for every non-read request, including first run, login and logout. Browser origins must match the configured origin. Third-party sites have no general CORS access.

The web app includes `X-OpenLaserPi-Account` with the signed-in user ID from `GET /api/me`. A stale browser tab receives HTTP 401 if the session cookie now belongs to a different account. This optional precondition never grants access. Browser session event frames also carry `viewerId` so a reconnect cannot silently switch the account behind an open editor. Reauthenticate before trying a failed write again. The client never replays it.

A local script can send `Authorization: Bearer <secret>` with a scoped token created under **Settings → API tokens**. Start with read-only access. Tokens cannot administer the server or issue or list credentials. See [accounts](../configuration/accounts.md) for role and revocation semantics. Never pass a credential in the URL or a command-line argument.

```sh
uv run --locked python examples/monitor.py --count 5
```

The [example](../../examples/monitor.py) prompts locally, connects only to the loopback web service, consumes events and sends no application data. A local port forward must point to a trusted server. It outputs no names, device identifiers or tokens.

## Resource map

| Path | Contract |
| --- | --- |
| `/health`, `/setup` | Public health and initial setup state. First setup creates a local administrator. Remote first run requires the one-time pairing code. |
| `/login`, `/logout`, `/me` | Create or revoke a session, read identity or update language and theme. For an explicitly local account, submit `nameOnly: true` with a name and no password on creation and login. For rotation use `POST /me/password` with the current password or an empty string from a paired or name-only session. No recovery key is returned in this mode. Paired-browser registration or rotation sets `passwordless` to true and omits the new password. Save the returned `recoveryKey` once. `POST /me/pair` returns a short-lived code for that account. Submit the code as `password` with `pairing: true` and the username in `name` to `POST /login`. See [accounts](../configuration/accounts.md). Session-only account endpoints include `/me/password`, `/me/sessions` and `/me/dashboard`. |
| `GET /me/recent` | Session-only overview. Up to three projects by modification time, four files and four jobs by creation time. No geometry, program content, approvals or machine authorization. Refresh on `catalogRevision` or a machine state change. |
| `/users`, `/tokens` | Administrator account management and per-session token management. Credentials are only returned once. |
| `GET /machine/labels` | Administrator. Local nameplate suggestions with manufacturer, model and nominal watts. Also provided as `labelHints` in the initial setup response. No saved profile, calibration or device probe. |
| `/status`, `/events` | Authenticated current snapshot and server-to-client WebSocket snapshots |
| `/profiles/{id}/validation` | Administrator sessions only. [Private observations, host sampling and a shareable report](profiles.md#hardware-log). |
| `PUT /users/{id}/access` | Rename your account using the new `name` and current `password`, recovery key or empty string for a name-only session. An administrator may rename another account or set a `replacement` password for it. |
| `/profiles` | List, create or explicitly select a profile. After alpha.1, deletion and editing both require a current `revision`. See the [schema and profile history](profiles.md). |
| `/machine/control`, `/machine/console`, `/machine/log` | Simulator control, selected read-only simulator queries and their recent responses. On an active USB connection, only pause and software stop go through this control route. |
| `/machine/usb/*` | [Experimental supervised GRBL](#supervised-usb). No general serial proxy. |
| `/machine/ports`, `/machine/inspect` | Administrator-only [USB review and read-only snapshot](../hardware/controllers.md#diagnostic-transaction). The optional review ticket includes a server-defined `queries` list for display. Discovery opens no device. |
| `/machine/reports` | Administrator-only POST with `text`. [Parse a saved response](../hardware/controllers.md#review-a-saved-firmware-response) without opening a device. |
| `/files`, `/folders` | Upload one multipart file under the field `file` with optional `folder`. List metadata, use a record ID for download, preview, move, duplicate or removal. Use `?limit=4` for recent entries. |
| `/projects`, `/materials`, `/materials/import` | Shared projects, personal or workshop presets and collection import. See [recipe review and stars](studio.md#recipes). Updates carry `?revision=N`. A stale revision conflicts. |
| `/studio/import`, `/studio/text`, [`/studio/labels`](studio.md#lettering-for-a-set-of-signs), `/studio/pixels`, `/studio/pattern` | Design inputs, text outlines, image processing and simulated material grids |
| `GET /studio/example` | Read the built-in zero-output simulator drawing as a validated project. Reading leaves storage, the queue and controller state alone. Use `POST /projects` with operator rights to save a copy. |
| `/studio/preview`, `/studio/generate` | Validate a project or write a new compiled artifact with its source snapshot. See [Studio](studio.md). |
| `/jobs` | Queue an artifact by file ID. List jobs with `view=all`, `view=queue` or `view=history`, limit 1–500 and zero-based offset. Statistics cover the whole table. |
| `GET /jobs?view=board`, `POST /jobs/search` | Read the [queue and history](#searching-jobs-after-alpha1) together. |
| `/jobs/{id}` | Record, approved workflow, preview, download or explicit repeat. Use `?includeDesign=false` for compact metadata. Removing a queued job cannot delete completed history. |
| `/jobs/{id}/processes` | Read [process settings](studio.md#archived-designs) by layer and object. Available after alpha.1. |
| `/jobs/{id}/design` | Download the verified [original Studio project](studio.md#archived-designs). Returns 404 for an imported machine program. |
| `/cameras`, `/captures` | Protected frames, optional snapshots, archives and calibration. See [camera API](../integrations/cameras.md). |
| `/integrations/mqtt`, `/plugins` | [Telemetry](../integrations/mqtt.md) and [versioned extension management](../../plugins/README.md) |
| `GET /system/access` | Administrator session only, 20/minute per user. Returns `mode` (loopback, lan, proxy, container or unknown), `filtered`, `managed` and up to eight private IPv4 `addresses`. [Local access](../installation/linux.md#open-on-another-device) has no web write operation. No forwarding headers, credentials, DNS requests or network probes. |
| `/system`, `/system/backups`, `/system/releases`, `/system/updates`, `/system/service` | Administrator-only diagnostic export and [maintenance](../installation/recovery.md) |

`GET /status` and the `/events` stream can include two optional labels under `host`. `webBuild` identifies the served JavaScript entry file. `nativeBuild` is the first 16 hex digits of the server package digest in a native installation. Other deployments can omit it. Use these labels for troubleshooting. Check the full digest against a trusted source before installing a package.

During serial acquisition, `serialInUse` (409) indicates a busy port or exclusive-lock conflict, `serialDenied` (503) indicates missing service permissions, and `serialGone` (409) indicates that the device disappeared. These codes describe the attempt to acquire a port. A later loss of communication still requires the separate fault procedure.

Use status codes and machine-readable error codes. Validation failures generally use 400 or 422. Expect 401 for a lost credential, 403 for a denied operation, 404 for a missing object, 409 for conflicting state or revision, 413 for a size limit, 429 for throttling and 503 during maintenance or some transport failures. An error may include a program line or field identifiers. Map codes through the [English](https://github.com/leMax6608/OpenLaserPi/tree/main/frontend/src/locales/en) or [German](https://github.com/leMax6608/OpenLaserPi/tree/main/frontend/src/locales/de) catalogs. Never retry a state-changing request automatically after an ambiguous response. Read current state and require a new operator decision.

## Workshop records after alpha.1

The following operations work on the local catalogue. The [workshop guide](../getting-started/workshop.md) explains the corresponding controls. On a conflict, read the current data and review again. Requests to list or compare records never issue an approval, create an inspection ticket or connect a controller.

| Route | Request and result |
| --- | --- |
| `GET /me/overview` | Session only. Number of queued jobs, oldest waiting record or null, content quota and bytes used. The optional `compactBed` flag in `/me/dashboard` belongs to the account. The preferred landing page stays in browser storage. |
| `GET /profiles/presence` | Reader session, up to 30 requests per minute. Per-profile revision, port observation, installed setup stage and service enablement. No port paths, device IDs or reusable authorization. Discard results if the profile revision changes. |
| `GET /profiles/{id}/impact` | Administrator. Summarize related open jobs and presets visible to that administrator before changing the profile. |
| `PUT /projects/{id}/labels` | Operator. Send drawing `revision`, label `version` from the listing's `labelVersion` (initially 0), `pinned` and `tags`. Up to 12 distinct printable tags of 1–48 characters without commas. Responds with the next label version. The drawing revision stays unchanged. |
| `GET /projects/{id}/programs` | Reader. The most recent 25 linked library records starting at `offset`, with `more` and originating project revision. |
| `GET /files/{id}/uses` | Reader. Up to 25 jobs at `offset`, their file revisions, archive availability and the current saved drawing when present. Its `same` flag requires matching revision and content. |
| `GET /files/{id}/design` | Reader. Download the verified immutable Studio source. A file without an archived design returns 404. |
| `POST /files/move/check`, `POST /files/move/apply` | Operator. Send a destination `folder` (empty for root) and 1–250 distinct `items` with `id`, `revision` and proposed `name`. Check returns a status per item and suggestions for collisions. Resolve or omit conflicts explicitly. Apply rechecks the entire selection in one transaction. An unresolved conflict moves nothing. |
| `GET /jobs/{id}/comparison` | Reader. Predecessor summary when available, elapsed median and sample count. See [comparison criteria](#searching-jobs-after-alpha1). |
| `GET /materials/{id}/tests` | Reader with access to the preset. Returns up to 25 observations starting at `offset`, and recent completed job choices for the current profile revision. |
| `POST /materials/{id}/tests`, `DELETE /materials/{id}/tests/{testId}` | Operator with access to the preset. Add or remove a manual observation. Supply preset `revision`, selected `profile` ID, `profileRevision` and at least one of `cell`, `note` or `capture`. Optional `job` must reference a completed job for that profile revision. Photos linked to jobs require the corresponding job ID. A journal entry never changes the preset or its test status. |
| `GET /cameras/example` | Reader. Returns a generated JPEG chart without opening a physical camera or saving a configuration. |
| `POST /integrations/mqtt/check` | Administrator, six attempts per minute. Same draft fields as the MQTT settings form. Performs a separate [broker check](../integrations/mqtt.md) with no saved configuration change. |

For a saved drawing, `POST /studio/generate` can include `saved` with the project `id` and `revision`. The server compares the typed project with the saved data, retaining the exact design and program digests from preview. It checks the revision again after asynchronous work. Omit the link for unsaved edits. A link identifies the source at generation time. Deleting the editable record does not change the design archived with the program.

## Supervised USB

This interface is for the local web app on an explicitly enabled Linux installation. A port, profile, successful diagnostic or local key alone is insufficient. Verify the independent physical safety measures first. The factory default stays in simulation. Nothing in this interface installs a trusted configuration, changes firmware or turns a status message into proof that the machine stopped.

All routes in this section are relative to `/api/machine/usb`. Requests tied to a machine carry the server `instance` and `machine.epoch` observed in the same live snapshot. Use query parameters on GET and a JSON object on POST. On stale state, discard the request and its confirmation. Never automatically repeat a command that lost its response.

| Route | Authorization and effect |
| --- | --- |
| `GET /installation?instance=…&epoch=…` | Administrator session, disconnected machine. Return an opaque receipt for the locally installed record for this profile, or `null`. No device scan or port access. |
| `GET /configuration` | Operator session. Inspect eligibility, review stage and the selected local input's availability. Only administrators receive the keyboard inventory and, for tested motion setups, the previously reviewed corner and input details. The inventory reads metadata without opening input or serial devices. A lost read permission is `keyAccess`. |
| `GET /inventory`, `POST /survey` | Administrator session. Enumerate unique ports. The `exclusions` summary counts duplicates, unsupported devices and overflow beyond the first 24, without exposing excluded identities. Use an expiring single-use ticket for one explicit, isolated read. With `statusOnly: true` the server requests only `?` and returns the last GRBL state with field presence and warning flags. Use a fresh ticket for a full survey. The survey stores no profile and does not connect for control. |
| `POST /monitor` | Administrator session. With a saved GRBL port on a USB-control host, supply the matching single-use inventory `ticket`, `present` and `isolated` with the machine stamp. Starts an exclusive status connection. Wait for fresh telemetry before showing a connection. On a fresh sample, `machine.monitor.enrolled` indicates that a local record matched the profile at connection time. It is a display hint only and never authorizes control or attests to live inputs. |
| `GET /monitor/{key}` | Administrator session. Fetch the filtered controller report read at connection time without a serial transaction. The key is `machine.monitor.id` and the report requires fresh status. |
| `DELETE /monitor/{key}` | Administrator session. Request closure of this link only. Wait for `inspection` to clear before using the machine again. |
| `POST /monitor/{key}/prepare` | Same administrator session that opened the monitor. Send the machine stamp. Validate the existing readings and check the local input inventory. A successful response closes the monitor and returns a fresh configuration with the new epoch and a one-use `prepared` object. A missing input (`usbLocalInput`) or incompatible settings leave the monitor running. |
| `POST /monitor/{key}/review` | Administrator session with the current stamp. Close the link and return the validated report, rechecked inventory, new epoch and a retired selection identifier. Device substitution and stale links invalidate the proposal. This does not save a profile or open another port. |
| `POST /enroll` | Administrator session. With a custom profile, issue a separate review using a ticket from `/api/machine/ports`. For a tested motion setup an administrator can supply `stage: "laser"` with `motion` set to the current installation receipt instead of resubmitting the corner and wiring. The server reads those values from the root-owned motion record. The local administrator must inspect and authorize the matching fingerprint independently at the Pi. |
| `POST /enroll` with `measured: true` | Motion proposal only. Use the returned epoch, `prepared.ticket`, measured corner, selected input and fresh presence, isolation and review checks. Settings come exclusively from the closed monitor. The server checks USB identity again. No second serial open and no machine permission. |
| `POST /open` | Operator session, physically isolated machine and a current local installation record. Clients should send `installation` from the reviewed configuration. A different record or stage fails before serial access. Begins identification. A successful response does not imply the connection is ready. Await the new state. |
| `GET /evidence` | Administrator session, fresh connection. Returns firmware, the numeric XY settings used for qualification, selected named settings, reported work offset at check, reviewed bed corner, effective feed limit and Unix check time. Reads immutable evidence without any additional controller queries. No device ID, installation digest or setup ticket is returned. |
| `GET /trace` | Operator session. Read the bounded exchange log of the active or failed USB connection. This endpoint sends no serial traffic. |
| `POST /plan`, `DELETE /plan?reference=…` | Owning operator session. Request one reviewed operation or withdraw it. The response includes a private single-use token and a separate request ID. Store the token only in memory. An outstanding request expires in 60 seconds and a newer request replaces it. |
| `POST /execute` | Owning session. Execute only the reviewed manual action or approved normal resume. Requires the enrolled input or direct browser control, matching token, continued presence, checked protection and unchanged state. The local event is valid for at most 15 seconds and never starts motion on its own. |
| `POST /close`, `POST /recover` | An operator can disconnect a known idle or unreferenced connection with air off. Only an administrator can acknowledge physical isolation after a fault. Recovery clears the previous frame qualification. It cannot home, resume, unlock or reconnect. |

Administrators receive an opaque `generation` with the USB inventory and `GET /api/machine/ports`. This value changes when a scan observes a different set of USB devices or identities. It grants no permissions. The ports endpoint without an epoch issues no tickets. Outstanding reviews are invalidated across tabs on a change. For administrators, `GET /configuration` also returns this marker when inspecting a saved GRBL port, including before local installation. A changed marker invalidates the device review before inspection or enrollment. A failed configuration fetch requires a new request.

The configuration's `portState` is independent of permission to control a machine. It can be `unselected`, `missing`, `ambiguous`, `unsupported`, `detected` or null if unavailable. A detected USB adapter may still have a different identity from the installed record. Check `issue`, `stage` and `installation` together. Only the server can check those bindings again at open. Neither a scan nor hotplug starts a connection.

For an administrator with a missing port on a custom GRBL profile, `alternatives` reports the number of USB serial devices found and a list of eligible paths with descriptions. It is null for all other cases. A scan examines up to 24 choices, checks uniqueness against the full inventory and issues no tickets. Submit a [port-only profile edit](profiles.md) after local identification. Never choose a different device just because the list has one entry.


The `installation` receipt covers the review ID, profile binding, stage and hardware settings. It is not the local review code and grants no permissions. The browser checks for a matching receipt only during the visible local confirmation step, refreshes the selected device inventory once on a match and displays the available mode alongside **Connect**. The click includes the receipt and confirms presence and isolation for this opening. A stale or mismatched record cannot open a control session. Failed opens never switch mode or port automatically.

### Read-only status sessions

The owner, profile, authorization and selected device stay on the server across navigation and reloads. Initial identification uses fixed read queries. A live link then sends one `?` per second. Status has `connected: true` only with a fresh reply under two seconds old. Read `machine.monitor.state` and `machine.monitor.machine` with their reported units. These are raw controller positions with an unverified origin. Calibrated `machine.position` stays unavailable and `machine.usb.active` stays false.

During monitoring the reported machine state is `connecting`, `monitoring`, `alarm`, `unknown` or `disconnecting`. A pre-existing stationary alarm remains visible. New activity, reset, invalid replies, loss of authorization or device failure close the link, discard live coordinates and can leave a bounded `machine.monitorError`. No alarm unlock, travel, output, settings write or reconnect is issued. A new connection requires a new action. The separate short observation endpoint keeps its 30-second limit.

### Supervised operations

An eligible administrator can request a [direct browser control](../hardware/usb-control.md#direct-browser-control) motion proposal with `panel: true` instead of `localKey` or `pins`. The monitor preparation endpoint accepts this choice as well. The installation stores a boolean mode flag. It contains no account or browser identifier. After local setup, any directly connected operator or administrator with an authenticated browser session can request control. Name-only logins cannot use this method. Promotion reuses the tested record. Only the session that opened the USB connection can issue movement or job commands. A new session must open its own connection after disconnection. The status field `method: "panel"` uses `panelReady` for the pending one-use review. Physical `levels` remain null, `confirmed` stays false and `confirmationMs` stays zero.

The start and frame responses include `jobSummary` from the verified preflight. Compare its `id` and `hash` with the job before displaying the local prompt. `frameBounds` is the workpiece rectangle in millimetres. `maxPower` and `ceiling` are controller units. A frame reports zero output and `seconds: null` because the program estimate describes a different route. The operator session can dismiss the unsubmitted request using the returned `requestId`. This will never stop an active operation.

For a job, use the normal preflight first. Include its approval and job ID in the plan. Submit the fresh local token as `localToken` together with the original approval, `present` and `protections` on the job's start or frame endpoint. Manual execution cannot substitute for these endpoints. Each frame, start and resume needs its own review. The backend checks the profile, file, epoch, reference, input and session again.

For physical jobs the complete streaming parser finishes **before** the local confirmation request. The server retains only a frozen summary of the verified bytes, work context, count, estimate and bounds in the expiring approval. Before submission it reads the file again, verifies the content hash, revision, owner, profile, pose and epoch, then checks the session and local confirmation again after asynchronous work. The USB owner hashes the immutable bytes in interruptible chunks, compares them with the same review, checks live settings and reference, and consumes the local confirmation once. It parses and checks each block again as it streams. A different file, expired confirmation or changed input cannot inherit this review. A disconnected browser never grants automatic permission.

### Position and frame

On the machine page, **Position & frame** previews a point or an axis-aligned rectangle in work coordinates. Selecting a location never sends a request. The simulator accepts `moveTo` and `dryFrame` on the control route. On supervised USB, both are manual actions under the plan and execute protocol above.

- A `target` has absolute `x` and `y` in mm, signed, as finite JSON numbers with up to four decimal places. For `dryFrame` add positive `width` and `height` in mm. The target is the lower left. No Z, power, raw command or stored offset is accepted.
- The server maps the start and every corner into the active bed using the referenced offset. It checks feed, envelope, step resolution and generated blocks. The physical commands use absolute linear travel with output disabled. The travel path starts at the current position. It ends at the target, also after a frame.
- The review covers the whole approach. The operator must independently isolate emission and check the route, fixtures and clearance. A completed motion-stage rectangle can record the isolated frame check. It cannot change the approved stage or the work origin. Framing a particular job still requires its own current preflight and local approval.

### Multiple clients

The session that explicitly opens the link owns it. A second login by the same person is a different session. Other operators can request a pause or stop. Only the owner can initiate motion or release a confirmed normal hold. An API token cannot own the connection. In `GET /status` and the `/events` stream, `machine.usb.owned` is specific to the viewer. Only the owning session sees `sessionSeconds`, `request`, `requestId`, `confirmed`, `reviewMs`, `confirmationMs` and resume eligibility. The control token never appears in telemetry. Browser tabs sharing a cookie share the session. They still need the exact one-shot token for the current plan. `sampleMs` measures the age of the last available status at the server when the snapshot was made.

Closing a page or losing the browser connection does not log the operator out or stop a server job. The operator must remain present. Explicit logout, credential revocation, account disablement, role change or session timeout release a known idle connection. With active work or air assist, the server attempts a software stop and latches an uncertain fault. Independent physical intervention may be required. Do not rely on notification timing for protection.

### Reusing an identification

The monitor reports `owner` for the viewing session, `recent` for the five-minute identification window and `homingLock` only for a recognized startup lock. None authorize an action. A pre-existing alarm without that evidence is view-only. A missing or stale report cannot begin a proposal.

`prepared.expires` is a Unix timestamp. It refers to the original connection time, independent of status polls. `prepared.limits` is either `null` or two inclusive ranges in X, Y order, in machine millimetres. They constrain the **lower-left corner** of the measured bed. They are never a suggested position or a travel command. The device list, session and selection must remain unchanged. The ticket cannot start another port transaction, approve a job or advance to laser operation. The local installation review has its own 15-minute window. A control connection always performs fresh identification.

### Controller failures and the USB log

The USB inventory marks a unique match for the active profile with `saved: true`. The client checks the inventory generation again and uses the matching survey ticket once. A missing, ambiguous or changed port cancels the quick check. A report remains a snapshot after the port closes. A separate local installation record and operation review are required for control.

For the supported Grbl_Esp32 build, `controlIssues` and `powerTargets` describe incompatible named settings, even alongside numeric GRBL setting issues when the necessary fields are present. A rejected local review can carry `controllerCheck` in the error body. If the USB worker rejects a complete identification at opening or before a command, `machine.usb.controllerCheck` can carry the same details. This snapshot is available to operator and administrator sessions during the fault. The server clears it on explicit recovery. Invalid or partial identifications do not reuse earlier readings.

The browser's optional `openlaserpi-controller.json` report has version 1. It includes the firmware build, available numeric registers 30 through 32 and recognized radio, spindle, PWM and laser scale fields only. It excludes position, machine names, USB identifiers, credentials, tickets and installation receipts. It cannot be imported as approval.

A GRBL survey result or local review error can include `settingIssues`, a map of known condition names to the affected register numbers. For example, `{"profileScale":[30],"profileWidth":[130]}` reports two differences from the stored profile. `missing` identifies absent keys. Successful profile surveys already include values separately in `settings`. The server never uses this map to authorize anything or suggest a command to send. The existing `issue` or HTTP error code remains authoritative. Ignore unknown reasons.

After a failed local session, `machine.usb.settingIssues` is available under the same operator-session restrictions as `readback`. It carries no register values, peer strings, credentials or motion approvals and is cleared on recovery. The web client compares the current inventory generation before saving a survey. Listing ports does not open the controller. An unchanged inventory cannot establish the continued identity or safety of the machine.

On a failed USB connection, `machine.usb.incident` may include the Unix time `at`, operation `phase`, identified `dialect`, optional numeric controller `kind` and `number`, the last fully written job file `line` and the three progress counters. The job archive keeps the same fields under `metadata.incident` after recovery. Repeating a failed job creates a fresh queued record. File line numbers start at one and include blanks and comments. Alarms may arrive asynchronously. A line number alone does not establish a cause.

For an opening or pre-motion identification failure, `machine.usb.readback` can carry the same bounded [diagnostic fields](#temporary-diagnostics) as the isolated read. This value is restricted to operator and administrator sessions. Monitor sessions, tokens and background integrations receive `null`. A reset, stop signal or error from a later motion command never becomes a query result. The report stays in memory until explicit recovery or shutdown. It is absent from stored job history, and it does not change the underlying fault code or authorize a retry.

The optional in-memory trace contains up to 96 classified events in chronological order. Each has `atMs` (Unix milliseconds at observation), an outgoing normalized `command` or an empty string, `reply`, `durationUs` (monotonic time from completed host write to observation, if matched) and an optional file `line`. An `ok` confirms acceptance only. `sent` for a real-time byte indicates a completed host write. `noReply` and `writeFailed` leave machine state uncertain. The trace samples status transitions and at most one unchanged status per 15 seconds. It contains no arbitrary device messages. Coordinates may reveal the design. Keep downloaded copies private. A clean disconnect or explicit fault recovery clears the server copy. The log does not survive a restart.

## Upload admission and limits

Authenticate before sending the body. Protected writes require either the session header convention above or exactly one Bearer authorization header. The server checks authorization before parsing file data. File and Studio uploads accept one multipart `file` and at most one optional UTF-8 field (`folder` or `unit` respectively, up to 1024 bytes). The CSV extension accepts only the file, up to 512 KiB. Send each file separately. The standard file size cap is 8 MiB and the multipart envelope has 64 KiB of extra space.

At most two multipart submissions and eight ordinary writes can be active at once. A busy response is HTTP 429. Use bounded retries for a read or a confirmed rejected upload. Never retry a machine command blindly. Machine control uses a separate path and a 4 KiB input cap. JSON project, Studio, extension and preset import bodies are limited to 5 MiB. The server limits idle upload reads to 30 seconds and ordinary body transfers to three minutes. The encrypted backup import has separate size and time limits. HTTP 408 signals timeout, 413 a size violation. Malformed or unauthorized transfers are discarded. See [upload security](../../SECURITY.md).

## File collections

`POST /api/files` rejects an occupied name by default. The web app requests `POST /api/files?collision=keep` for interactive uploads. This mode verifies existing bytes, reopens a matching upload or adds a numbered copy such as `outline (2).nc`. Matching is scoped to the destination folder and the requested name and its numbered variants. Records produced by Studio are always separate from plain uploads, even for byte-identical programs. Use the returned file ID and revision. The endpoint never enqueues a job.

Use `GET /api/files` for metadata and counts. Pass `limit` (1–200, default 50), `offset` (0–5000), `sort` (`created`, `name`, `size`, `used`), optional `kind` (`design`, `gcode`), an optional exact `folder` (empty for root) and a literal `search` substring. Unicode case folding applies to the name filter. All sorts except name are descending. The result includes filtered `total`, `limit`, `offset`, `files`, available `folders` and overall storage accounting. Storage counts distinct file and job blobs, editable projects and unique archived designs. See [content quotas](../installation/recovery.md#content-storage) for accounting rules and System for free disk space. Paging reflects current records and is not a frozen export. Reload when `catalogRevision` or `instance` changes.

- `GET /api/files/{id}` returns the metadata for a single record across all folders. It omits the original project snapshot.
- `PUT /api/files/{id}` accepts `name`, `folder`, an optional `duplicate` flag and an optional expected `revision`. Send the revision to prevent editing an outdated entry. A DELETE can specify `?revision=N`.
- `PUT /api/folders` accepts `previous` and `name`. It renames every member in one transaction. Duplicate targets fail and affected file revisions change. Folder removal requires an empty folder.
- `GET /api/files/{id}/preview` requires an idle machine with a known work position and a valid compiled file. It returns the verified toolpath, `instance`, `epoch` and file `revision`. Send these three fields under `preview` in the queue request to reject outdated views. A queue entry created without preview also requires a fresh, mandatory server preflight before authorization.

### Read a source window

`POST /api/source/files/{id}` and `POST /api/source/jobs/{id}` accept a reader credential and a JSON body containing the expected `hash`, a one-based `line`, `mode` and `text`. The default `seek` needs no search text. Use `find`, `next` or `previous` with a literal ASCII substring of up to 80 characters. Searching ignores case, matches a row once and wraps in either direction. Search text stays out of URLs. Each response includes at most 15 lines, their `first` line number, `total` lines, focused `line`, `hits`, one-based `match` or zero, `wrapped` and the content digest. Readers must already have access to the record. The server verifies the immutable content and rechecks authorization after reading.

### Inspecting planned moves

Preview responses keep the v1 `segments` array of bed X/Y endpoints, effective PWM percentage, feed in mm/min, one-based block ordinal and zero-based layer index. The parallel `trace` array stores `[sourceLine, elapsedSeconds, effectiveS, spindleMode, motionMode, airRequested, chord, chords]`. Blank lines and comments count toward the one-based source line. A display chord is one of the straight pieces used to draw an arc. Time is estimated from the program start through that chord. A rapid uses the configured feed limit as an estimate. A suppressed move has zero effective output even if a modal S value is present.

`segmentCount` counts all display chords before sampling. The default budget of 12,000 includes the final motion endpoint. There are no synthetic moves joining omitted chords. Filtering and stepping through the display never change job progress. Full validation and exact arc extrema remain independent of sampling.

## WebSocket lifecycle

Use `ws://127.0.0.1:8787/api/events` for a local loopback connection or `wss://` on an HTTPS origin. A browser supplies its same-origin cookie and Origin header. Native clients can supply their bearer header directly. The server verifies credentials on each iteration. Clients must not send application messages. Unsupported client messages, invalid origins, invalid credentials and excess clients cause closure. The service allows up to 24 clients, with a two-second send deadline.

A message is a complete JSON snapshot. Expect roughly one per second when idle and up to four per second while busy.

| Field | Interpretation |
| --- | --- |
| `instance`, `sequence` | The runtime instance and its increasing packet number. Discard duplicates and older packets from that instance. Gaps are normal. A different instance needs a fresh live subscription and a new review. |
| `materialsRevision` | Server-wide change counter for material writes, including stars. It contains no preset details. Refresh the list without changing copied project values. |
| `time`, `catalogRevision` | Server Unix seconds and in-memory revision for file and job list refresh. Time is informational, not the ordering mechanism. |
| `machine` | Simulation flag, profile data and revision, state generation (`epoch`), connection, inspection activity, fault, machine and work positions, offset, commanded feed and PWM, air and current job. A null value means unavailable. |
| `machine.job` | Job or manual action, sent, accepted and executed block counts, elapsed seconds, estimated time left and progress by executed block count. An acknowledgement is not proof of motion. Active progress stays below 100%. When `draining` is true the simulator is verifying the final stationary position. Read the terminal job record to determine the outcome. |
| `host`, `camera` | Host telemetry and camera availability. CPU is sampled off the machine loop. Missing values must not be interpreted as zero. |
| `tools`, `notices` | Enabled declarative dashboard and analysis metadata and extension notices |
| `degraded` | Optional status providers temporarily unavailable (`camera`, `plugins` or `mqtt`). An empty list means no provider exception is active. Check device freshness and broker connection independently. |

The browser marks a stream stale after 4.5 seconds without a fresh frame, on network loss or on socket closure. It reopens a read-only stream. Reconnect never starts or resumes work. A lost link cannot establish that equipment has stopped. Use the independent local safety procedure.

### Temporary diagnostics

An administrator can pass `{"ticket":"…","isolated":true,"statusOnly":true}` to `POST /api/machine/inspect` on a GRBL profile. This uses the same session-bound review as inspection and cannot be combined with `watch`. After the port closes, `state` contains the parsed controller state. An optional `shape` describes the greeting (`none`, `grbl` or `esp32`), position field (`MPos` or `WPos`), rate format (`FS`, `F` or `none`), and whether this frame included a work offset (`offset`). Warnings flag a nonzero feed or spindle field or nonempty accessory report (`activity`), reported triggered inputs (`inputs`) and a startup lock (`locked`). An absent or false flag cannot prove the equipment safe. The result excludes coordinates, rates, input values, device labels, and raw data. This transaction reads no settings and never authorizes control.

Failed reads may include an optional `usb` summary alongside the existing error code, for example `{"stage":"status","kind":"partial","bytes":12,"lines":0,"baud":115200}`. Counts cover only the current startup window or latest query. The [stages and classifications](../../backend/openlaserpi/transport/readback.py) are diagnostic hints. They cannot authorize a controller operation. The browser exports these five values in a version 1 JSON document. The optional fields `answered` and `field` describe previously validated query groups and a status field category. For `stage: "named"` an optional `channel` is the name of the outgoing query from the [fixed list](../../backend/openlaserpi/controllers/esp32.py). No setting value is included. With `kind: "response"` a matching numeric fault may include `reply` such as `{"kind":"error","number":9}`. Its kind is `alarm` or `error` and the number is an integer from 0 to 99999. No free-form text is copied. A missing code does not establish that the controller is clear.

A reviewed `POST /api/machine/inspect` may include an explicit boolean `watch` with `isolated` and the one-use `ticket`. See [the GRBL observation procedure](../hardware/controllers.md#observe-an-isolated-grbl-11-controller). The request remains pending during observation. The protected status and event streams publish a separate `machine.observation` with an ID, elapsed sample age in seconds, sample count, reporting units, stopping flag and a limited status object. A null status means no current value. The ordinary connection flag stays false. Administrators may send `DELETE /api/machine/observation/{id}` for that active observation. Wait for inspection to end before changing the profile. A cancelled request does not release a pending I/O task early.

## Control requests

Send `POST /api/machine/control` with an enumerated action. Include the current snapshot's `instance` and `machine.epoch` as top-level `instance` and `epoch` in the request. A mismatch fails with `409 changedState` or the more specific current-state denial. Review the new state before acting again. A new WebSocket or repeated HTTP call cannot grant control. A pause or abort request does not require the two fields, so a client can still attempt a stop after losing live data. The server still checks authorization and state. If history or audit storage fails during control, the simulation stops. Resolve storage errors, restart and inspect the history. An interrupted attempt is never resumed.

### Jog and feed units

For a simulated jog, `axis` must be supported. Linear `delta` is in millimetres and `speed` in mm/min. The web control converts inch increments, in/min and mm/s at the UI boundary. Supplemental Z travel must be configured. In an XYA simulator, `delta` on A is in degrees and `angularSpeed` in degrees/min (1 to 3600, default 180). The simulation limits absolute A position to ±360° and each jog to 100 units. Mixed home and return moves split linear and angular travel. For a rotary segment `machine.angularFeed` replaces `machine.feed`, which is null. A and Z are manual simulator axes only. Compiled jobs remain planar.

## Searching jobs after alpha.1

`GET /api/jobs?view=board&limit=50&offset=0` returns a consistent snapshot with `queue` (queued and in progress), `items` (one history page) and `stats`. The offset is a row count in history. This view caps the history page at 100. Rows include file name, material, project and machine, without the archived program or design.

Send a reader request to `POST /api/jobs/search` with the usual account and CSRF headers to filter that same view. For example, `{"text":"beech 4 star","state":"completed","limit":50,"offset":0}` requires every word to occur in the row, ignoring letter case. Search terms are literal. File and job lookup compare canonically equivalent Unicode spellings without modifying the records. Use up to 120 characters. The allowed states are `all` (default), `queued`, `completed`, `aborted`, `failed` and `interrupted`. Page size is 1–100 with a default of 50. Counts include all matches before pagination. Searching leaves the catalogue revision unchanged.

Optional `profileId` selects the exact recorded profile, including a profile that has since been deleted. `createdFrom` is inclusive and `createdBefore` exclusive. Both are integer Unix seconds. Send local midnight and the following local midnight for a calendar day. When both bounds are supplied the end must be later. Counts and pages use all active filters.

For a matching run, `GET /jobs/{id}/comparison` requires the same program hash, profile ID and revision, protocol, material and simulation rate. It excludes the record itself. Only completed positive durations with start and finish times contribute. Without matches, `median` is null. A median is a description of earlier runs, independent of the planner estimate and any start decision.

## Preparing a job after alpha.1

`POST /api/jobs` accepts `reuse: true` only with the stamped `preview` containing the current instance, machine epoch and file revision. An exact match on owner, file, name, hashes, profile revision and metadata can return the existing queued record with `reused: true`. No approval is shared. Always request a new preflight. Omitting `reuse` still creates another entry. A history repeat always creates a new entry.

**Prepare job** stores a reviewed program, queues it and requests a fresh check. `POST /api/jobs/{id}/preflight` accepts an optional JSON body with `instance` and `epoch` from the review. A stale pair fails with `409 changedState`. The browser checks that the returned bounds, starting position, offset, maximum power and block count still match. The approval is held in memory for the selected job and never placed in the URL. A failed check leaves the existing queue entry available for inspection and retry. Reloading requires another check. Preparation never starts motion, issues a local USB permit or confirms operator presence.

`POST /api/jobs/{id}/repeat` with the same `{instance, epoch}` shape is the shortcut for checking a past program. It requires an idle machine, the original profile ID, version and content, and the owning session on USB. Any recorded placement constraints still apply. The response is a new queue record, never an approval. Check it with `POST /api/jobs/{newId}/preflight` using the original stamp. If the machine changes between calls, keep the new record and check it again after inspection. A bodyless repeat remains the separate queue-only action. All execution paths require a fresh preflight and authorization.

### Checking again after framing

Each preflight returns an independent `frameRef` and `canRecheck` in addition to the single-use approval. The reference identifies a contour and carries no authority. While the machine is tracing it, `machine.job.frameRef` is set and removal of that queue entry is refused. Acknowledgment alone never sets `machine.completedFrame`. Only a successful completion reaching idle can set it, and any change of the machine epoch invalidates it.

While the same job view stays visible and connected, the initiating client may request one new `POST /api/jobs/{id}/preflight` with `{instance, epoch, afterFrame}` using the new status stamp and the matching reference. The server requires the same credential, queue entry, profile, source revision, work offset and outline. It consumes the follow-up before parsing, reads the program again and returns a fresh approval only if normal preflight succeeds. Pinned placements and programs that depend on the starting position require manual review. A failed or interrupted follow-up is never retried automatically.

Separate operator presence and, for USB, a new local request and independent physical approval are still required for every start. No polling, status event or receipt can start a job.

## Simulated job ownership

Create or select an immutable artifact. An operator must run fresh preflight and explicitly confirm presence after reviewing the returned preview. A short-lived, one-use approval covers one simulated frame trace or start. It belongs to one credential and the server rechecks job, profile, position, state generation and file fingerprint. Any subsequent trace, profile selection, origin change or restart calls for fresh approval. A normal paused job can resume explicitly. An alarm, reset or interrupted job requires investigation and a new attempt. Monitoring, brokers and plugins have no automatic start path.

### Optional compiled-program checks after alpha.1

`GET /api/files/{id}/preview` and job previews include `program`. Its `header` is null or an untrusted version, origin and optional bounds hint. `units` and `distance` refer to blocks with coordinates, and `startDependent` flags unresolved start axes. `markFeed` (mm/min) and `markS` (controller units) are the minimum and maximum on moving paths with positive commanded output. They are null when there are none. `modes` records the M3 or M4 modes used on those paths. `air` indicates that M8 was requested somewhere in the program. These facts cover all validated blocks, including paths omitted from the drawing sample.

`POST /api/jobs` accepts the following optional fields in addition to `file`, `material` and `project`.

- `preview` contains the exact `instance`, `epoch` and file `revision` of the returned preview. A review requires this stamp.
- `review.sValueMax` is an optional integer from 1 to 65535. It must equal the active profile scale.
- `review.pinStart` can be set to true to bind a job to the server's machine position, work offset, profile and revision at queue time. A review must request at least one of these checks.

The stored `metadata.review` includes the maximum or null, and `placement` or null. A placement has `position`, `offset`, `profile` and `revision`. These constraints survive repeats. Current state and approval are always checked independently. Values never generate controller commands. See [program review and export evidence](../integrations/lightburn.md#comparing-a-compiled-file-after-alpha1).
