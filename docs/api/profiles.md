# Machine and process exchange

The exchange schemas are generated from the Python models used by the server. Run `make schemas` to regenerate the checked-in JSON Schema 2020-12 files. `make check` detects drift. They work locally without a schema registry. Human procedures, available capabilities, cross-field checks, aggregate budgets, live state and permission rules are still enforced separately.

| Record | Reference | Example |
| --- | --- | --- |
| Machine profile | [Schema](schemas/machine-v1.schema.json) | [SCULPFUN S30](../../profiles/machines/sculpfun-s30.json), [GRBL](../../profiles/machines/grbl.json), [simulation](../../profiles/machines/simulator.json) |
| Hardware observations | [Summary schema](schemas/hardware-report-v1.schema.json) | [Local validation guide](../hardware/validation.md) |
| Simulation reference | [Schema](schemas/reference-v1.schema.json) | [S30 frame references](../../profiles/references/sculpfun-s30.json) |
| Material collection | [Schema](schemas/materials-v1.schema.json) | [Illustrative virtual stock](../../profiles/materials/examples.json) |
| Project | [Schema](schemas/project-v1.schema.json) | [Studio v1](studio.md) |
| Material pattern | [Schema](schemas/pattern-v1.schema.json) | [Studio guide](../getting-started/studio.md) |
| Camera input | [Schema](schemas/camera-v1.schema.json) | [Camera providers](../integrations/cameras.md) |
| Extension manifest | [Schema](schemas/extension-v1.schema.json) | [Extension API](../../plugins/README.md) |

## Profiles

Use `version: 1` and UTF-8. Dimensions and Z travel are millimetres. Maximum feed is in mm/min. A simulated third axis can be Z in millimetres or rotary A in degrees for manual jogging. Simulated XY jobs use a lower-left machine zero, positive X and Y and a separately established work offset. Imported physical direction signs and origin metadata describe an intended installation. They cannot enable real commands.

Unconfirmed dimensions, module power, controller scale and maximum feed should stay null. Do not copy spindle values or switch settings from a different machine. The optional module wattage is a separately established optical rating. The controller maximum is a numeric setpoint scale. Capabilities are declarations, never evidence of a working interlock or limit switch. See [the physical checklist](../hardware/validation.md).

Only the protected simulator is installed by default. Choose **Machine → Add laser**. Enter the manufacturer and model and change the suggested display name if needed. **Save and continue** selects the new record with the port closed. The JSON files for GRBL and the S30 are optional examples. Upgrades hide inactive system templates and keep the original records for historical references. Use **Edit laser** on a disconnected custom physical profile. Select another profile before restoring a revision or deleting a record. An imported file creates a new profile. Selecting a profile invalidates current assumptions and never updates controller firmware.

### Selection and editing after alpha.1

Use the pencil in the header switcher to edit a saved laser without selecting it. For the selected, disconnected laser, **Overview → Edit laser** opens the same form. Name, USB device and bed dimensions are visible first. Expand **Model & laser module**, **Controller & limits**, **Axes & origin**, **Accessories & safety inputs** or **Notes** for the rest. In **Machine profiles**, expand **More actions** for export, duplication, history, simulation, hardware records and eligible deletions.

The visible USB selector checks for newly plugged devices about every seven seconds. It pauses for manual entry or a hidden page. A failed scan requires an explicit retry. **Use this port** copies a single suggestion into an empty draft or replaces a temporary device name with its matching persistent path. Only the operating system device list is read. The visible review and optional diagnostics share one passive scan. An unchanged inventory cannot extend a review. Observing a change invalidates pending USB tickets and clears the selection and isolation confirmation. A poll cannot detect every physical disconnect, for example if a device returns between scans with the same identifiers. A missing path is preserved until you explicitly replace or clear it. A USB adapter cannot identify the attached laser module. On a USB control installation, a saved GRBL profile without calibration or controller settings can include a variant, module and nominal watts and still offer **Read USB profile**. Changes to the name, port, baud rate and notes can go straight into this review. A unique model and nominal power match can suggest the nameplate selection. It is not a hardware identification. The baud rate has its own disclosure. Reading the controller requires separate local confirmation and physical isolation. Compare firmware, travel and power scale with the equipment. Supply usable dimensions separately. Closing the review discards its results.

![Editing a test profile with the virtual USB fixture](../screenshots/edit-laser-usb.png)

The machine switcher in the header changes the selection without leaving the current page. Selection requires an administrator, an idle or disconnected machine, no pending operation and no unresolved fault. It clears old inspection tickets and invalidates previous job approvals.

- `POST /api/profiles/select-new` accepts `{"instance":"…","epoch":12,"profile":{…}}`. Use the server `instance` and `machine.epoch` observed when opening the form. Creation, selection and audit share one database transaction.
- `POST /api/profiles/{id}/select` accepts `revision`, `instance` and `epoch` as query parameters. If either state parameter is supplied, both must match. Always send all three when selecting from a list.
- `PUT /api/profiles/{id}/selected?revision=4` accepts the same body as `select-new`. This route applies only to the selected, disconnected custom physical profile. It cannot change a simulation into a physical target or vice versa. A new revision requires a new review. Earlier records stay in history.

For a missing USB port, the same PUT route also accepts a smaller body with exactly `instance`, `epoch`, `generation` and `port`. An administrator session supplies the first three from `GET /api/machine/usb/configuration` and an explicitly selected `alternatives.ports[].path`. The server enumerates again, rechecks the session, profile revision and machine state, and changes only the port. A returned adapter, changed inventory, unsupported path or ambiguous device produces `409 serialReview`. Get a fresh inventory and discard the earlier selection. This edit grants no control rights.

All three return the new status snapshot. They do not open a port. Use the next snapshot after a conflict. An administrator can separately save an inactive draft with `POST /api/profiles`.

### Local version history after alpha.1

Administrators can open **More actions → Profile history** on a custom profile and compare earlier values with current ones. Review the changes, check the version and confirm the restore. The server appends a new version under the existing ID. It never selects the restored profile or opens its port. History restore requires an inactive profile. Another session's edit invalidates the comparison. The first edit after the upgrade starts the local history. Up to ten previous versions are retained per profile. Deleting the profile removes its local history. Completed jobs keep their own copies.

- `GET /api/profiles/{id}/history` requires an administrator session and returns `current` with up to ten entries in `previous`, newest first. Prior values are private to administrators. The current record is visible to signed-in users.
- `POST /api/profiles/{id}/restore` accepts for example `{"revision":4,"source":2,"confirm":true}`. A stale revision or active or built-in profile fails with HTTP 409. The restore rechecks the digest and input schema before saving.
- `PUT /api/profiles/{id}?revision=4` and `DELETE /api/profiles/{id}?revision=4` require the observed revision. Deletion without a revision is no longer accepted. Use `POST /api/profiles/{id}/select?revision=4` to prevent stale selection. The WebSocket field `profilesRevision` tracks changes within a running server. Up to 200 profiles, including built-ins, may be stored.
- Migration 007 adds the history table and leaves existing profiles intact. Take a backup before upgrade. Rollback requires the matching old database as described in the [recovery guide](../installation/recovery.md).

Profile exports now omit the port and notes by default. Include them only for a private copy. Downloads from history intentionally include local details. Read every field before sharing. Names, device identifiers or notes can disclose private information.

### Rehearsing a physical profile after alpha.1

Open **More actions → Create simulation profile** on an equipment profile. Choose a frame, enter measured XY dimensions in millimetres or use the saved dimensions. The local [reference catalogue](../../profiles/references/sculpfun-s30.json) links to the sources of the standard frame sizes. The server matches manufacturer and model names, ignoring case. Adding a reviewed JSON file under `profiles/references` extends the list. Every frame ID must be unique and each manufacturer/model pair must occur in only one file. Use a public HTTPS source with no credentials, query, or fragment. The application opens that page only on request.

The new profile always uses the simulator's XY axes with a lower-left origin. Simulation starts with its own offset. There is no serial access. No hardware connection, rating, pin, firmware, module, calibration, or profile note carries over. Feed and S scale can come from the original profile when known, the virtual defaults or manual input. An S value specifies a controller command. A preview cannot predict power delivered to the workpiece or cut quality.

Administrator sessions can request `GET /api/profiles/{id}/simulation` for `revision`, `frames` and `virtual` limits. For example, after importing the S30 example at revision 1 send `POST /api/profiles/{id}/simulation` using the returned ID with a reviewed selection.

```json
{
  "name": "S30 planning",
  "revision": 1,
  "area": "reference",
  "reference": "s30-5",
  "width": 380,
  "height": 385,
  "limits": "virtual",
  "maxFeed": 6000,
  "maxPower": 1000,
  "air": false,
  "presets": [],
  "confirm": true
}
```

- `area` can be `profile`, `reference` or `custom`. Supply a frame ID only for `reference`. Width and height must each be 0.001 to 5000 mm. For `limits` use `virtual`, `profile` or `custom`. Non-custom values must exactly match the reviewed source. The feed is in mm/min.
- To include material entries, send up to 50 distinct `{"id":"…","revision":1}` records from the signed-in user's visible library, bound to this exact profile revision. A stale record, wrong module, unavailable air request or excessive feed rolls back the entire operation. Generic entries remain available separately. No scripts or conversion of existing machine files are involved.
- The response includes the `profile` record and the new `presets` IDs. Original entries stay unchanged. Copies are private to the author, unstarred and untested. Selecting the simulator is an explicit separate action. A simulated job still requires validation and operator confirmation.

### Hardware log

Open **Machine profiles → More actions → Hardware log** on a physical profile without selecting or connecting a device. All routes under `/api/profiles/{id}/validation` require an administrator session. A log is private to the server's administrators. It never sets capabilities, fills profile fields, issues commands or grants permission. Always follow the [physical validation plan](../hardware/validation.md) and obtain separate local approval.

| Request | Data and effect |
| --- | --- |
| `GET` | Current `profileRevision`, log `revision`, `updated`, profile, available manufacturer references, previous profile revisions with notes and `data`. Use `?profileRevision=N` to read a retained version. |
| `PUT` | Send `profileRevision`, `revision` and the complete `notes` object from `data.notes`. Dimensions are optional millimetres. `checks` values are `notRun`, `recorded` or `attention`. Recording does not signal a pass. |
| `POST /host` | Send both revisions. Measures the host, without starting a workload. Replaces only the latest reading of the same workload class. |
| `POST /report` | Supply both revisions and `text` from an [existing response](../hardware/controllers.md#review-a-saved-firmware-response). A protocol mismatch or malformed input is rejected. Only the parsed version and selected numeric settings persist. |
| `GET /summary?profileRevision=N&revision=M` | Review the [public document](schemas/hardware-report-v1.schema.json) before sharing. The schema contains no text notes, timestamps, profile identifiers, ports, network names or free disk space. |
| `DELETE ?profileRevision=N&revision=M` | Clear the specified log. Its revision counter prevents stale clients from recreating the deleted contents. Existing backups may retain earlier data. |

Use the returned revisions for the next operation. Open the latest version again after a conflict. The ten prior profile versions can be read or cleared while retained. Editing, restoring or copying a profile starts without observations. Deleting a profile also removes its logs. Hardware observations are covered by encrypted backups and excluded from profile exports. The live SQLite database relies on operating system permissions.

## Process presets

A collection contains one to 100 recipes. Each recipe contains material metadata and an independent settings object. Keep separate entries for cut, line, fill and raster operations. A speed unit is always specified or defaults to mm/min. The compiler converts mm/s to mm/min exactly once. Power is a percentage of the compatible controller scale, never a measured optical output. Air requests require compatible capabilities. A process may restrict the profile ID, controller family and module. Incompatible values fail validation.

Applying a recipe copies settings to a layer or object. Later local edits do not change the stored recipe. Record actual test conditions in notes before marking a recipe tested. The record revision and update time are server metadata. The test status is a contributor declaration and cannot authorize operation. Treat every community preset as unverified. Imported compiled G-code retains its own commands.
