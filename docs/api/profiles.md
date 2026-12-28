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

Built-ins are protected. Duplicate one to configure your installation. Select a different profile before changing an active custom profile. To restore a previous version, import an exported JSON file as a new profile and explicitly select it. Selecting a profile invalidates current assumptions and never updates controller firmware. Remove private notes and device identifiers before sharing.

## Process presets

A collection contains one to 100 recipes. Each recipe contains material metadata and an independent settings object. Keep separate entries for cut, line, fill and raster operations. A speed unit is always specified or defaults to mm/min. The compiler converts mm/s to mm/min exactly once. Power is a percentage of the compatible controller scale, never a measured optical output. Air requests require compatible capabilities. A process may restrict the profile ID, controller family and module. Incompatible values fail validation.

Applying a recipe copies settings to a layer or object. Later local edits do not change the stored recipe. Record actual test conditions in notes before marking a recipe tested. The record revision and update time are server metadata. The test status is a contributor declaration and cannot authorize operation. Treat every community preset as unverified. Imported compiled G-code retains its own commands.
