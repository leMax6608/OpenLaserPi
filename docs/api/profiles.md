# Machine and process exchange

All six schema documents are generated from the same Python models used for server input. Run `make schemas` to regenerate the checked-in JSON Schema 2020-12 files. `make check` detects drift. They work locally without a schema registry. Human procedures, available capabilities, cross-field checks, aggregate budgets, live state and permission rules are still enforced separately.

| Record | Reference | Example |
| --- | --- | --- |
| Machine profile | [Schema](schemas/machine-v1.schema.json) | [SCULPFUN S30](../../profiles/machines/sculpfun-s30.json), [GRBL](../../profiles/machines/grbl.json), [simulation](../../profiles/machines/simulator.json) |
| Material collection | [Schema](schemas/materials-v1.schema.json) | [Illustrative virtual stock](../../profiles/materials/examples.json) |
| Project | [Schema](schemas/project-v1.schema.json) | [Studio v1](studio.md) |
| Material pattern | [Schema](schemas/pattern-v1.schema.json) | [Studio guide](../getting-started/studio.md) |
| Camera input | [Schema](schemas/camera-v1.schema.json) | [Camera providers](../integrations/cameras.md) |
| Extension manifest | [Schema](schemas/extension-v1.schema.json) | [Extension API](../../plugins/README.md) |

## Profiles

Use `version: 1` and UTF-8. Dimensions and Z travel are millimetres. Maximum feed is in mm/min. A simulated third axis can be Z in millimetres or rotary A in degrees for manual jogging. Simulated XY jobs use a lower-left machine zero, positive X and Y and a separately established work offset. Imported physical direction signs and origin metadata describe an intended installation. They cannot enable real commands.

Unconfirmed dimensions, module power, controller scale and maximum feed should stay null. Do not copy spindle values or switch settings from a different machine. The optional module wattage is a separately established optical rating. The controller maximum is a numeric setpoint scale. Capabilities are declarations, never evidence of a working interlock or limit switch. See [the physical checklist](../hardware/validation.md).

Built-ins are protected. Duplicate one to configure your installation. Select a different profile before changing an active custom profile. An imported file creates a new profile. Selecting a profile invalidates current assumptions and never updates controller firmware.

### Local version history after alpha.1

Administrators can open **Profile history** on a custom profile and compare earlier values with current ones. Review the changes, check the version and confirm the restore. The server appends a new version under the existing ID. It never selects the restored profile or opens its port. The active profile is read-only. Another session's edit invalidates the comparison. The first edit after the upgrade starts the local history. Up to ten previous versions are retained per profile. Deleting the profile removes its local history. Completed jobs keep their own copies.

- `GET /api/profiles/{id}/history` requires an administrator session and returns `current` with up to ten entries in `previous`, newest first. Prior values are private to administrators. The current record is visible to signed-in users.
- `POST /api/profiles/{id}/restore` accepts for example `{"revision":4,"source":2,"confirm":true}`. A stale revision or active or built-in profile fails with HTTP 409. The restore rechecks the digest and input schema before saving.
- `PUT /api/profiles/{id}?revision=4` and `DELETE /api/profiles/{id}?revision=4` require the observed revision. Deletion without a revision is no longer accepted. Use `POST /api/profiles/{id}/select?revision=4` to prevent stale selection. The WebSocket field `profilesRevision` tracks changes within a running server. Up to 200 profiles, including built-ins, may be stored.
- Migration 007 adds the history table and leaves existing profiles intact. Take a backup before upgrade. Rollback requires the matching old database as described in the [recovery guide](../installation/recovery.md).

Profile exports now omit the port and notes by default. Include them only for a private copy. Downloads from history intentionally include local details. Read every field before sharing. Names, device identifiers or notes can disclose private information.

## Process presets

A collection contains one to 100 recipes. Each recipe contains material metadata and an independent settings object. Keep separate entries for cut, line, fill and raster operations. A speed unit is always specified or defaults to mm/min. The compiler converts mm/s to mm/min exactly once. Power is a percentage of the compatible controller scale, never a measured optical output. Air requests require compatible capabilities. A process may restrict the profile ID, controller family and module. Incompatible values fail validation.

Applying a recipe copies settings to a layer or object. Later local edits do not change the stored recipe. Record actual test conditions in notes before marking a recipe tested. The record revision and update time are server metadata. The test status is a contributor declaration and cannot authorize operation. Treat every community preset as unverified. Imported compiled G-code retains its own commands.
