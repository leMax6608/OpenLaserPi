# Changelog

Changes follow semantic versioning. The 0.x series is experimental. Store an independent copy of your data and recovery key before changing releases.

## Unreleased

- Record local observations per profile version, compare saved controller responses, sample the server and preview a limited sharing report. Hardware controls remain locked.

- Prepare a microSD image on Windows, macOS or Linux using the bundled installer data and a verified local or downloaded OS. Open the custom manifest in Raspberry Pi Imager. Reconnect to an existing server through SSH without installing again.

- Build a version-specific portable image recipe from a verified OS and application. Check the reconstructed bytes and validate the local manifest against the Raspberry Pi Imager schema.

- Compare imported programs to compatible material presets without changing the instructions. Inspect declared and computed locations, marking feed, S commands and coordinate modes. Pin a reviewed position or expected S-value maximum to a queued job and check local exports in a temporary simulator.

- Calibrate against an expiring still and compare independent reference marks with pixel adjustments and an exportable error report. Invalidate outdated camera overlays when the input geometry or camera revision changes.

- Use work-relative limits for the Studio bed, rulers, guides and camera. Keep the toolbar clear of the drawing, flag oversized selection frames and center a selection with an undoable edit.

- Compare up to ten earlier material versions. Reuse an untested personal copy or confirm a restore with revision and visibility checks. Preserve per-account stars. Accept decimal commas and points in Studio and block output while visible fields are invalid.

- Rehearse a measured or documented work area without connecting to equipment. Copy selected material entries into a private, untested simulation library with conflict checks.

- Time native packaging phases separately and verify the original server digest again within each packaged Setup utility. Check the exact native distribution before running installation tests.
- Prepare alpha.2 builds under a distinct version. Keep and validate encrypted full-state checkpoints across native upgrades and rollback. Restore missing referenced assets, invalidate sessions and tokens, select simulation and disable external integrations. Keep one newer-state rescue copy.
- Bind equipment-specific process settings to the reviewed profile version and reject old generated artifacts after changing it. Downgrade imported test claims to untested. Preview PWM while typing with the compiler's decimal half-up rounding.

- Keep up to ten earlier versions per custom profile, compare changes and explicitly restore into a new revision. Shared exports omit port and notes by default. Deletion now requires the current revision. Migration 007 adds history to local storage and backups.

- Review Studio settings per layer and object from a job record, copy them into personal presets and see the simulation rate alongside elapsed time.
- Use locale-specific decimal marks for machine readouts, storage and preview measurements.

- Check pending protocol feedback during virtual holds, reject duplicate acknowledgments and invalidate an uncertain link after short writes. No change to the physical control lock.
- Show planned diagnostic reads before an inspection. Parse FluidNC build versions separately from compatibility versions. Request the documented grblHAL extended identity and omit vendor settings.

## 0.1.0-alpha.1 · initial prerelease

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
