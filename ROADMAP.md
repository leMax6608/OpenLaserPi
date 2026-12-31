# Delivery checklist

A check means there is an implementation and recorded software evidence. See the [validation matrix](docs/development/validation.md) before relying on any target.

### Product requirement · Local USB operation

The target workflow is direct USB control from a supervised, machine-mounted touchscreen using the equipment the operator already owns. The product requirements no longer prescribe purchasing additional hardware. This goal does not establish that a specific installation is safe or change the current control policy.

### A · Foundation
- [x] Installed server and UI build identifiers with an explicit stale tab reload option
- [x] Opt-in username-only accounts on a direct local connection, including explicit conversion from an existing paired session
- [x] Local sign-in QR codes and a guarded, reversible network configuration helper for native hosts
- [x] Local build, versioned storage, access control, single-page bilingual setup and diagnostics
- [x] GRBL protocol, single owner, safe simulator and failure injection
- [x] Responsive control surface, original branding and CI

### B · Control
- [x] Identify conflicting GRBL setting numbers and recheck the USB device list before saving measurements
- [x] Opt-in nameplate suggestions, explicit single-device selection and actionable port acquisition errors
- [x] Report upload progress, stop after the current file, continue unsent items and retry only failed transfers
- [x] Filter jobs across history pages, keep the query during review and remove a reviewed queue entry without starting work.
- [x] Show numeric errors for isolated queries and identify rejected ESP32 extension names without storing device text
- [x] Keep a session-owned GRBL monitor open across page changes, reuse its report after disconnect and show the selected control mode before opening
- [x] Reuse fresh identification for a single motion proposal, check measured corner ranges and detect input access returning in the browser fixture
- [ ] Validate the dedicated keyboard read ACL, F8 and Esc on Linux at a qualified installation, including an unplug and a Pi reboot
- [x] Guide USB profile and local input review with field-level feedback and passive keyboard refresh
- [x] Machine profiles, read-only USB inspection, simulated controls and interlocks
- [x] Add and select custom profiles in one step, revise disconnected lasers and complete an empty profile from a reviewed survey
- [x] One-tap step selection, separate homing, unit conversion and profile-specific motion limits
- [x] Strict parsing, preview, approvals, persistent queue and history
- [x] Direct file opening on Overview, design drop into Studio and collision-safe uploads
- [x] Native installation and recovery
- [x] Revision comparison, privacy-aware sharing and explicit local profile restore after alpha.1
- [x] Isolated virtual beds with reviewed S30 dimensions and private copies of compatible presets
- [x] Experimental supervised Linux GRBL XY streaming, home, jog, position, origin, frame, air, pause, abort, local authorization and recovery with virtual devices
- [x] Recognize the exact local review, preserve tested motion inputs and verify a changed setup before USB open
- [x] Retire USB reviews on observed device changes and explain incompatible controller replies
- [x] Inline, passive device selection for incomplete GRBL profiles with expiry and cancellation on tab change
- [x] Redacted failed-query information during connection and pre-motion identification, restricted to operator sessions
- [x] USB survey, reviewed firmware and controller settings, alarm codes, source lines and bounded timing trace
- [x] Version-specific S30 Grbl_Esp32 queries and XY fixture tests with synthetic values

### C · Studio
- [x] Recalculate stale program and framing previews in place without carrying over approval or creating a job
- [x] Repair mixed image and vector layers and undo one complete power adjustment at a time
- [x] Copy part of a design to another project at its physical size and reset all output settings
- [x] Keep hidden cuts disabled when drawing, import into independent raster layers and reveal small artwork without rescaling it
- [x] Detect a changed project on save, including a different drawing with the same revision after a restore
- [x] Download the open draft and use a compact touch menu for secondary actions on small screens
- [x] Place path points by coordinate or offset, recover unfinished paths and undo individual points
- [x] Choose one or both processes and update linked personal values after comparing the revision
- [x] Align edges and centers as a group while dragging, with touch selection inside simple shapes and an independent grid-only preference
- [x] Open a project, a local PDF or an arrangement of drawings directly from Overview without replacing existing edits
- [x] Open a project from Studio with keyboard search, revision-checked previews, local draft protection and direct renaming in Projects
- [x] Start a drawing directly on the bed and create editable QR engravings with local raster presets
- [x] Design editing, imports, projects and deterministic transforms
- [x] Fit text to rectangular and elliptical signs, preview outlines and separate selected engraving from the cut
- [x] Plan with a disconnected profile, preview proportional reductions and restore selection on undo
- [x] Persist a measured sheet, show its margin on the canvas and recheck it at the current work zero
- [x] Place repeated parts on measured stock with a preview, margins, clearance and one-step undo
- [x] Separate tab drafts, return from job review and recover conflicts as new projects
- [x] Move the simulated head from Studio and place a selection at the reported position with a fresh preview and one undo
- [x] Nine-point placement on the bed or measured material with inset, transformed bounds and undo
- [x] Drag handles, numeric group transforms, direct node editing and separation of imported contours
- [x] Explicit transfer between profiles, position-aware previews and USB-specific exports
- [x] Material library, per-layer settings, raster and vector generation, test patterns
- [x] Save one or both processes from a layer and apply compatible favorites in Studio
- [x] Private and workshop preset history, comparison, new copies and reviewed restore
- [x] Create and correct grouped name tags with paired material settings, optional holes and an inside-first cut layer
- [x] Insert saved drawings across folders, paste an image and preserve the original source revision
- [x] Assign individual SVG colors and DXF layers, omit guides and apply a saved pair of material presets
- [x] Insert several designs in one edit, reserve existing bounds, select DXF units per file and review scaling
- [x] Start a separate drawing from a compatible material preset, with mobile filters and storage protection
- [x] Create and apply paired material presets on a selection, with separate engraving and cutting values
- [x] Personal presets, workshop copies, individual favorites and import review
- [x] Browser workflow through simulated completion
- [x] Review a drawing directly, check unchanged work without duplicate queue entries and compare the program again at USB confirmation
- [x] Prepare once from a drawing or program, retry preflight on the same queued job and review the frame with zero output
- [x] Inspect the same job again after a confirmed frame without reusing any start consent
- [x] Review saved job settings and reuse a layer or object as a separate preset after alpha.1

### D · Ecosystem
- [x] Measure camera alignment on the simulation chart and test rejection of stale source geometry
- [x] Protected camera, MQTT Discovery, interoperability, trusted extensions
- [x] Backups, restore, diagnostics, GitHub discovery and authenticated staging with local privileged apply

### E · Distribution
- [x] Desktop setup, build automation, platform checks and artifacts
- [x] English and German guides, screenshots, accessibility and performance review
- [x] Verify startup, packaging, browser and desktop tests from a clean public clone
- [x] Publish [v0.1.0-alpha.1](https://github.com/leMax6608/OpenLaserPi/releases/tag/v0.1.0-alpha.1) with [verified hashes](docs/installation/downloads.md)
- [x] Verify offline deployment on Linux and test proxy access
- [x] Verify local image assembly, filesystem integrity and extracted Raspberry Pi OS Lite userspace
- [x] Reconstruct a verified OS image in desktop Setup and display the local catalog in Raspberry Pi Imager
- [x] Verify provisioning, a second offline start and [memory use](docs/development/performance.md#constrained-offline-guest) in 512 MiB ARM64 and ARMv7 guests
- [x] Test discovery against an authenticated local broker
- [x] Validate download, staging and version detection with the public preview and a simulated earlier version

### Next evidence to collect

- [x] Check [five posted LightBurn program texts](docs/integrations/lightburn.md#posted-program-texts-tested-on-2026-12-28) against the simulator, including two rejections
- [x] Add an administrator-only [hardware log](docs/hardware/validation.md#using-the-local-log), sampled host measurements and limited export
- [ ] Verify on-disk LightBurn exports from a current application with recorded version and device settings
- [ ] Qualify USB, Pi and network cameras and measure calibration error on actual beds
- [x] Verify Home Assistant entity creation and availability on a separate installation
- [x] Build ARMv7 dependencies from pinned sources and test on emulated Debian
- [ ] Qualify a 32-bit Raspberry Pi OS installation on physical hardware
- [ ] Review signing and notarization with project-owned identities
- [ ] Test desktop deployment against a physical Pi and document any model-specific constraints

### Independent validation gates

Hardware qualification is tracked in [issue #1](https://github.com/leMax6608/OpenLaserPi/issues/1).
- [ ] Qualify Imager customization and first boot with an approved local Pi
- [x] Install and upgrade the native service on a Raspberry Pi 5 host with isolated simulation
- [ ] Verify Pi power-loss recovery and service state with an approved local procedure
- [ ] Identify the installed S30 variant, firmware, physical safety chain and travel
- [ ] Approved emission-disabled controller and motion qualification
- [ ] Qualified review before any supervised emission test
