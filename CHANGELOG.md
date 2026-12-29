# Changelog

OpenLaserPi follows [semantic versioning](https://semver.org/). [Back up your data and recovery key](docs/installation/recovery.md#protect-your-data) before upgrading.

## Unreleased

- Check the active editor against its tab backup before signing out or reloading. Return directly to an unprotected drawing before a server restore.

- Keep unsaved work reachable from the overview and Projects when tab storage or the recent list fails. Show long host uptime in days and distinguish high disk use from low free space.

- Identify GRBL settings that conflict with a profile, show missing status fields and retain measurements when a device list refresh fails.
- Recheck the USB inventory before saving a survey. Going back preserves an unambiguous stable adapter, never its read permission.

- Commit a power slider drag in one undo step. Keep direction and optimization under **Path options**.
- Offer compatible image and vector operations, split incompatible artwork into a fresh layer and clear old success messages on navigation.

- Copy a selection across projects, including on phones. New layers start at zero power. Duplicate objects into free space without shrinking them.

- Find a machine by model or USB port and retry a failed profile list in place. Distinguish a busy adapter, missing service permissions and device removal while opening USB.

- Suggest nameplate details on an exact match. Pick a single USB adapter in one step and review manually entered dimensions without typing them again.

- Identify the installed server and UI builds under System. Display a manual reload option when an open tab detects a newer interface.

- Match Unicode filenames, job labels and projects across browsers without renaming them.

- Show file upload progress and final names. Stop after the current file, continue unsent files and retry only the failures.

- Fit small imports in the Studio view, put independent image layers before cuts, keep hidden layers off and open compiled programs from the file picker.
- Keep the drawing accessible when saved content changes, and download a local copy of an unsaved project. On small phones, look under **More** for secondary controls.

- Search the queue and full job history by material, file, project, machine and outcome. Return to the same results, remove a queued program after review and reopen an archived design under a unique name.
- Clear USB confirmations when a visible scan detects a device change. Retry failed setup requests in place and carry edits into controller review. Explain missing version, controller, build and buffer information without exporting raw device text.

- Draw exact paths with coordinates, relative offsets, live angle and length, point undo and redo, tab recovery and touch controls.
- Preserve custom settings when choosing a paired material. Review changes and update a personal preset directly in Studio. Number duplicate presets automatically.

- Save focused Studio fields with Ctrl+S or ⌘S, keep editing after saving a copy and recover tab drafts when browser storage fails.
- Refresh the USB device list while editing a laser. Complete a new GRBL profile even if the nameplate and wattage are already filled in. Prevent unchanged edits from creating profile revisions.
- Keep the latest material list after concurrent changes and retry failed requests in place. Reject requests from a tab that still shows a different account after a login change.

- Edit a laser directly from Overview or the machine switcher. Review detected ports and basic GRBL settings without changing the selected device. Find secondary profile tools under **More actions**.

- Set up a local account and simulator on one page. Add or select a laser directly from Overview. Empty job and file panels stay hidden until the first item.
- Optionally choose **No password** on a trusted local network. Anyone who can reach the server there and knows the username gets that account’s permissions. Existing accounts keep their sign-in method until explicitly changed. Browser pairing remains separate.

- Drag closed shapes by their interiors and align matching centers or edges on the canvas. Hold Alt or Option to bypass snapping.

- Open a saved project, pick a PDF page or arrange several designs directly from Overview. Project downloads stay compact for reimport.

- Open saved artwork from Studio by thumbnail or name. Rename and number copies in Projects, and protect the latest draft when browser storage is full.

- Jump to the first incomplete USB setup field, compare measured size limits, review the calculated machine range and refresh local keyboards without losing the measured corner.
- Identify the rejected USB query by name and preserve strict numeric error or alarm codes without recording raw controller text.
- Start with text, signs, a QR code or a library file directly on an empty bed. Create editable QR artwork offline and apply your own image engraving settings.
- Open the private server address on another device with a locally generated QR code. Configure a trusted network on a native host with a local confirmation, a service check and recovery on startup failure.

- Insert artwork from the file library without downloading it. Select across pages, paste images and find space for successive drawings.
- Assign SVG colors and DXF layers to cutting or engraving at import, leave out guides and insert the result in one step.
- Identify which query failed while connecting or rechecking a USB controller. Show operators the same redacted diagnostic report as the standalone inspection.

- Use the existing manual controls alongside Studio, or align artwork to a stationary head with nine reference points. Preserve the material margin, reject stale placement and discard pending USB requests when the panel closes.

- Turn a column of names into editable signs with optional mounting holes and one set of cut and engrave presets. Update one label without ungrouping the sign.

- Replace a new drawing's generated name in one click and undo a whole rename at once.
- Complete the switch to password-free sign-in without reloading the application. Clear previous import warnings when choosing a new group of files.

- Arrange up to twelve design files together with a gap and an optional column count. Keep existing artwork in place, confirm any reduction and undo the insertion in one step.
- Show device and baud selection directly after creating a custom GRBL profile when USB control is enabled. Discard stale approvals after a tab change, including a late device lookup during enrollment.
- Start a separate Studio drawing from a compatible material preset. Keep older drafts, filter by thickness on phones and apply an image preset to the first image only.
- Select common jog distances in one tap, see the active distance between the arrows and enter decimal speeds with a comma or point. Homing has a separate labeled control.
- Save layer settings as personal presets and apply matching favorites in Studio. Adjust speed, power, passes and supported Air Assist next to the selection.
- Create your own laser profile, test USB status separately and identify rejected status fields or the last completed read requests.
- Rename accounts, reset user passwords and frame workpieces from Studio with zero output.

### Added

- Preview the actual lettering, fit it on a rotated rectangle or ellipse and isolate the process of selected artwork in one step.
- Open job review directly from Studio with one button or Ctrl/⌘+Enter. Automatically reuse exact queued work during review and preserve the separate export and queue actions.
- Display the checked workpiece and requested PWM at local USB confirmation. Ask about presence and material there once per action. Discard pending requests when leaving the tab or navigating away, including with Back.
- Detect a matching on-device USB setup in the open review dialog. Reuse tested coordinates and inputs during a separate local review. Opening the port still requires an explicit action.
- Recheck eligible toolpaths once after confirmed framing, show size, peak PWM and time next to the confirmation, and keep each start explicit.
- Plan on the dimensions of a disconnected laser, fit oversized drawings proportionally and keep the active layer and selection across undo and redo.
- Save a measured material outline and inset with the project. Studio shows the available area and checks it again before running a generated job.
- Arrange several copies of a selection on a measured sheet and preview the count, clearance and placement before committing one Studio edit.
- Continue drafts and saved projects, open recent designs and review queued programs on the overview. The file picker and active job come first on small screens.

- Review queued jobs and prepare a fresh copy from job history. Repeat checks use the current machine position and require new approval.

- Open a design or G-code directly from the dashboard. Repeated uploads reuse identical originals or keep a separate, numbered copy.
- Place designs on measured stock, save paired cutting and engraving presets from Studio and tune the selected layer without leaving the canvas. Switch pages or recover a separate draft from another tab.
- Prepare the exact program from preview and review its preflight before authorizing a job. Switch profiles from the status bar and download a redacted USB diagnosis.
- Prepare a [microSD image](docs/installation/card.md) on Windows, macOS or Linux. Download the matching Raspberry Pi OS or drop an existing file into Setup. Open the catalog in Raspberry Pi Imager and connect to the installed server over SSH.
- Reuse the [cut or engraving settings from a finished job](docs/getting-started/studio.md#reuse-a-process-from-history) as a personal preset.
- Review up to ten earlier versions of a [material preset](docs/getting-started/studio.md#compare-a-preset-with-earlier-settings) or [machine profile](docs/api/profiles.md). Compare changes and restore a revision without overwriting its history.
- Create a virtual bed from measured or documented dimensions. Copy selected presets to try them in simulation. Keep [equipment notes](docs/hardware/validation.md#using-the-local-log) and host measurements in a private log.
- Compare [exported G-code](docs/integrations/lightburn.md) to a saved preset without changing the instructions. Check the starting position and controller power range again before simulation.
- Add [supervised USB control](docs/hardware/usb-control.md) for selected GRBL 1.1 XY controllers, including a [version-specific SCULPFUN protocol](docs/hardware/grbl-esp32.md). Separate local hardware enrollment, motion qualification and job approvals are required. No physical laser has been tested.
- Drag, scale, align and rotate selections, edit individual nodes, separate contours and optionally [cut openings first](docs/getting-started/studio.md#cut-openings-before-the-outside-edge).
- Inspect planned moves, original code and fault lines. Bind physical exports to their reviewed installation and copy projects to a different profile with a fresh process review.
- Check [camera alignment](docs/integrations/cameras.md#calibration) with independent reference marks and export the measured offsets.

### Changed

- Load a smaller compressed web interface and reuse unchanged modules while refreshing the application entry after upgrades.
- Choose the USB port directly in diagnostics and keep a matching stable device path between checks. Warn about reported activity even when the controller also reports idle.

- [Native rollback](docs/installation/recovery.md#native-rollback) restores encrypted checkpoints including files and captures. The installer keeps a recovery copy of newer work. Restoring resets access, pauses integrations and selects simulation.
- Machine-specific presets refer to a reviewed profile revision. A profile change requires a fresh review. Imported test claims reset to untested. Profile exports omit local port names and notes by default.
- USB inspection lists the intended reads. FluidNC version reports and grblHAL identification use separate parsers. Simulation remains the default. The native Linux control option requires a separate on-site review.

### Fixed

- Studio, rulers and camera overlays now use the same work zero as the toolpath preview. Center a selection on the bed with an undoable edit.
- Decimal fields accept commas and points. Invalid edits block generation, and the displayed power command rounds exactly as the compiler does.
- The serial adapter rejects duplicate acknowledgments, short writes and unsafe controller feedback. The [firmware test](docs/development/firmware.md) exercises the result without a physical controller.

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
