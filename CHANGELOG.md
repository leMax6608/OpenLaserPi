# Changelog

OpenLaserPi follows [semantic versioning](https://semver.org/). [Back up your data and recovery key](docs/installation/recovery.md#protect-your-data) before upgrading.

## 0.1.0-alpha.2 · Preview

**Experimental USB control can move a physical machine and emit laser energy.** Start in simulation. No physical laser, protective device or material has been qualified. Existing accounts keep their sign-in method until explicitly changed. Read the [hardware checklist](docs/hardware/validation.md) and [operating limits](docs/hardware/usb-control.md) before considering hardware access.

### Workshop tools

- Plan a [series of signs](docs/getting-started/workshop.md) from a local CSV or TSV, check individual rows and preview the cutting order. Estimate rectangular offcuts inside measured margins.
- Pin and tag saved projects. Follow links between saved revisions, programs and jobs. Resolve file move conflicts together. Compare presets and record manual observations with optional camera and job references.
- See waiting work, optional compact bed coordinates and content headroom on the overview. Choose a start page per browser. Review planned travel, elapsed time, repeat differences and comparable run times. Search by day, date range and recorded machine profile.
- Distinguish read-only USB observation, setup method, motion tests and powered operation. Check per-profile availability and affected work. See the time of the last live update after a disconnect. Reconnection backs off without replaying commands.
- Preview a camera chart, review alignment deviations, test an MQTT draft, inspect diagnostic JSON and compare local backup checks and release requirements. Desktop Setup explains access, package sources, network use and the Imager handoff.

### Setup and accounts

- Start in English or German with one local administrator and the simulator. Add a personal laser during setup or from the overview. New installations include no physical profiles.
- Choose [No password](docs/configuration/accounts.md#no-password) explicitly on an isolated network. Anyone who can reach the server and knows the username gets that account's permissions. Passwords and paired browsers remain available.
- Manage names, credentials and roles in Settings. Reject stale actions when another tab switches accounts. Open the private server address on a second device with a locally generated QR code.
- Install over SSH or [prepare a microSD image](docs/installation/card.md) from the matching Raspberry Pi OS download or local image. Raspberry Pi Imager handles customization and card writing.

### Studio and materials

- Create [name tags](docs/getting-started/studio.md#make-name-tags), fit lettering to shapes and engrave [QR codes](docs/getting-started/studio.md#engrave-a-qr-code) offline. Use the canvas or a phone to draw paths with exact coordinates, relative offsets, live angles and point-by-point undo.
- Drag, snap, rotate, mirror or align selections, edit nodes and separate contours. Copy artwork between projects at its original size. Pasted layers start at zero power. Copies avoid occupied space, including hidden artwork.
- Place drawings on measured stock with insets, arrange copies and select which [openings to cut first](docs/getting-started/studio.md#cut-openings-before-the-outside-edge). Align against a stationary head with nine reference points. Keep the work origin consistent across canvas, previews, camera overlays and G-code.
- Import up to twelve drawings together, paste images, choose a PDF page and map SVG colors or DXF layers. Confirm reductions explicitly. Fit small imports in view without shrinking the drawing. Keep hidden cuts disabled when adding artwork.
- Save separate or paired [cut and engraving presets](docs/getting-started/studio.md#material-workflow) for a material and thickness. Start a new drawing from a preset, apply it to a selection or reuse settings from a finished job. Adjust a copy or review edits before updating the original.
- Repair incompatible image and vector layers in one step. Undo a power adjustment in one action. Support both decimal separators and block generation while a number is invalid.
- Restore unsaved drafts, unfinished paths and selections from the current tab. Save focused fields with Ctrl+S or ⌘S, download a local project file and keep editing a copy. Check tab backups before sign-out, manual reload or service interruption. Protect newer saved content with revision and digest checks.

### Files and jobs

- Continue work from Overview or find a drawing by thumbnail. Open files directly, keep identical originals or number copies, follow multi-file progress, stop after the current upload and retry failed transfers. Search equivalent Unicode spellings.
- Preview a drawing without queuing a job. Recalculate an invalidated preview with a fresh review after the connection or work origin changes. Existing files stay intact. Framing always uses zero output.
- Review a job directly from Studio with Ctrl+Enter or ⌘+Enter. Reuse an exact queued program when available. Preflight checks run again before approval. Inspect the workpiece size, commanded PWM, estimated time, planned moves and corresponding source lines.
- Search the queue and history by material, file, project, machine and outcome. Remove a queued entry without deleting its source. Repeat only with new checks and approval.
- Compare [LightBurn exports](docs/integrations/lightburn.md) to a saved preset without rewriting the commands. Bind physical exports to their reviewed installation. Transferring a design to another profile requires reviewing its processes.

### Machine control

- Prepare a motion review from one fresh read-only connection. Keep status visible when a local input is missing. Show compatible corner ranges and recheck hardware on control connection.
- Use [direct browser control](docs/hardware/usb-control.md#direct-browser-control) for supervised operation without keyboard, GPIO or pairing to a specific browser or operator. Existing installations retain their current input requirements.
- Check F8 on the assigned Pi keyboard before granting or renewing its temporary read permission. Detect its return after a reboot without automatically reconnecting.
- Check for a missing USB adapter on Dashboard and Machine. A local administrator can replace the missing path without re-entering dimensions or firmware settings. Recheck the device identity on save.
- Keep a read-only USB link open across navigation and reloads. Reuse readings for profile review after disconnecting. Show the mode alongside **Connect** and keep motion limited to locally qualified installations. Report S30 Bluetooth state and PWM conflicts together and allow exporting a limited controller report.
- Edit a laser directly from the machine picker. Find profiles by model, module or port. Use optional nameplate suggestions and a passive USB list. Preserve measurements across retries and avoid revisions for unchanged profiles.
- Create a virtual bed for a measured area and copy selected presets for simulation. Compare and restore earlier [profiles](docs/api/profiles.md) and presets. Omit local port names from shared profiles and reset imported test claims.
- Add supervised control for selected Linux GRBL 1.1 XY configurations and a [version-specific SCULPFUN adapter](docs/hardware/grbl-esp32.md). Require independent physical safeguards, local authorization and verified controller settings. No automatic firmware changes.
- Show the intended USB reads, distinguish port contention from permission or removal errors and identify malformed responses, missing fields, settings conflicts and alarms. Recheck the device inventory before accepting results. Clear consent on device changes.
- Review local controls, use one-tap jog distances and check coordinates before framing. Keep movement confirmation separate from editing. Report unexpected activity even when the controller claims to be idle.
- Reject duplicate acknowledgments, short writes and unsafe feedback. Exercise the adapter with [emulated firmware](docs/development/firmware.md). Separate status and version parsing for grblHAL and FluidNC remains diagnostic.

### Operations

- Permit maintenance with a cleanly disconnected profile. An unresolved USB session still blocks updates. Exit the local demo cleanly on Ctrl+C after successful shutdown.
- Show the web interface and native build identifiers in System. Report host uptime in days and distinguish high disk usage from low free space. Reuse unchanged browser assets after an update.
- [Native rollback](docs/installation/recovery.md#native-rollback) restores encrypted checkpoints including files and captures. The installer preserves a recovery copy of newer work. Restoring resets access, pauses integrations and selects simulation.
- Check [camera alignment](docs/integrations/cameras.md#calibration) with independent reference marks, export offsets and keep a local [equipment log](docs/hardware/validation.md#using-the-local-log).

## [0.1.0-alpha.1](https://github.com/leMax6608/OpenLaserPi/releases/tag/v0.1.0-alpha.1) · 2026-12-28

### Control

- Local service with a bilingual web app, administrator setup, operator and monitor roles, expiring sessions and scoped API tokens.
- Virtual motion, origin, frame trace, air, alarms, pause, abort, explicit recovery and optional Z or rotary jogging in compatible simulator profiles.
- File folders, strict XY program parsing, sampled previews, single-use approvals, server-owned jobs and immutable job history with sent, acknowledged and executed counts.
- Machine profile editor, SCULPFUN S30 identification template, GRBL USB inspection, bounded status observation and offline firmware reports.

### Studio

- Shape, path, text, layer and object editing. Numeric and direct manipulation, snapping, undo, grouping, alignment and transformations.
- Vector and raster imports, experimental PDF page conversion, grayscale and dithering, reproducible toolpath generation and process previews.
- Personal and shared workshop libraries, per-account favorites and selective JSON imports with a review step.
- Separate cut and engraving settings, reusable material collections, object overrides, paired recipes by thickness, speed and power grids, cutting pass patterns, CSV export and independent copies from selected cells.

### Workshop and deployment

- Authenticated camera views, calibration, snapshots and interval capture. Read-only MQTT and Home Assistant discovery. Versioned declarative extensions.
- Storage monitoring, diagnostics, encrypted backup, restore review, GitHub release discovery and locally applied upgrades.
- Headless systemd and Docker deployment, plus a desktop SSH setup wizard for Windows, macOS and Linux. Platform builds are unsigned. Offline dependency packs, local Docker transfer and a private Raspberry Pi OS Lite image recipe with two virtual boots.
- English documentation with German setup, hardware and recovery guides. Automated server, browser, packaging and simulated deployment tests.

### Boundaries

Physical motion, emission, firmware changes, untrusted executable extensions, direct LightBurn control and automatic job restart are unavailable. Real controllers, cameras, material settings and Raspberry Pi boards require independent hardware qualification. Consult the [test matrix](docs/development/validation.md), [known security advisory](SECURITY.md#dependency-review) and [remaining work](ROADMAP.md).
