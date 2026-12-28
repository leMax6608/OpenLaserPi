# Delivery checklist

A check means there is an implementation and recorded software evidence. See the [validation matrix](docs/development/validation.md) before relying on any target.

### A · Foundation
- [x] Local build, versioned storage, access control, bilingual setup and diagnostics
- [x] GRBL protocol, single owner, safe simulator and failure injection
- [x] Responsive control surface, original branding and CI

### B · Control
- [x] Machine profiles, read-only USB inspection, simulated controls and interlocks
- [x] Strict parsing, preview, approvals, persistent queue and history
- [x] Native installation and recovery

### C · Studio
- [x] Design editing, imports, projects and deterministic transforms
- [x] Material library, per-layer settings, raster and vector generation, test patterns
- [x] Browser workflow through simulated completion

### D · Ecosystem
- [x] Protected camera, MQTT Discovery, interoperability, trusted extensions
- [x] Backups, restore, diagnostics, GitHub discovery and authenticated staging with local privileged apply

### E · Distribution
- [x] Desktop setup, build automation, platform checks and artifacts
- [ ] English and German guides, screenshots, accessibility and performance review
- [ ] Fresh clone verification and alpha publication

### Independent validation gates

Hardware qualification is tracked in [issue #1](https://github.com/leMax6608/OpenLaserPi/issues/1).
- [ ] Actual Pi installation and power-loss tests
- [ ] Identify the installed S30 variant, firmware, physical safety chain and travel
- [ ] Approved emission-disabled controller and motion qualification
- [ ] Qualified review before any supervised emission test
