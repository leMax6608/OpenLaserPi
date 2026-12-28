# Threat and hazard model

Applies to the 0.1 alpha. This is a review of design controls and unresolved risks, not a safety certification, penetration test or approval to operate a machine.

## Boundaries

| Component | Trust and responsibility |
| --- | --- |
| Local operator and independent equipment | Physical supervision, protective enclosure, hazard assessment, emergency stop, interlocks, local enable, permitted materials, ventilation, fire response, power isolation |
| Controller | Untrusted incoming serial bytes. May reset on port open, run startup blocks or continue buffered work after communication loss. No controller qualifies for physical control in this version. |
| Server | Single process and single machine owner. Authorizes requests, serializes state transitions, stores jobs and issues short-lived preflight approvals. Cannot directly verify independent protection. |
| Browser | Untrusted input, including reported operator presence. Receives status and sends explicit requests. No direct USB access. A closed or frozen tab cannot guarantee a stop. |
| Files and extensions | Untrusted geometry, programs, metadata and declarative JSON. A successful parse never grants permission to run. |
| Camera and broker | Optional sources and consumers of workshop information. Neither is in the safety chain. Avoid relying on camera views for physical measurements. |
| Desktop Setup and host root | Privileged installation and recovery boundary. Verify the package provenance and host fingerprint independently before entering credentials. |
| Network and storage | Assume untrusted clients, other local services, drive theft and unexpected power loss. A compromised host, administrator or dependency can defeat software controls. |

## Physical failure analysis

Severity can include permanent injury, hazardous exposure, equipment damage and fire. The table identifies the residual risk and a response for each class. Follow site-specific emergency procedures and the manufacturer’s instructions.

| Failure | Server behavior | Operator or independent control |
| --- | --- | --- |
| Unexpected motion or emission during discovery | Enumeration only. Startup, profile selection, page reload and reconnection send no serial commands. Read-only inspection requires deliberate opt-in, matching device and a one-use administrator review. | Independently isolate motor and laser power before any approved diagnosis. A reset on open may execute stored controller commands. Do not connect equipment with unknown startup behavior. |
| Wrong machine, USB replacement, mixed firmware | Match the current selection and enumerated identity before opening. Restrict outbound bytes and stop the transaction on invalid frames or unexpected identity. Unidentified capabilities remain unavailable. | Physically trace the cable and verify the variant, board and firmware locally. USB descriptors and software reports are insufficient proof. |
| Missing interlock or out-of-range travel | All physical motion, accessories and emission remain locked. Simulated preflight checks supported modal state, origin, motion bounds, feeds, power and declared capabilities. | Require an independently reviewed safety chain. Confirm the effective travel envelope, fixture clearance and permitted operation for the exact machine. |
| Command accepted while motion is pending | Simulation records sent, accepted and executed separately. It waits for the virtual planner to drain and a subsequent idle status. | Never use acknowledgement, elapsed time or a zero PWM field as proof that the beam is off. |
| Pause, fault, stalled planner or unexpected reset | A normal pause may resume only with a new operator action. Faults invalidate approval. The simulator attempts hold and reset on an open simulated link. No physical stop channel is implemented. | Use the independent physical emergency procedure if a real machine may still be active. A browser stop or firmware hold has no safety rating. |
| USB, Wi-Fi, host or power loss | Missing telemetry becomes unavailable. An interrupted persisted job is reconciled at restart. No automatic job resume or queue advance. | Treat a disconnected controller as potentially active. Isolate locally under the approved procedure. Inspect machine, material, origin and retained controller state before any new authorization. |
| Fire, hazardous fumes or reflected radiation | No material or process data is certified. Sample presets apply only to the compatible simulator. Monitoring events do not prove protection. | A trained operator must remain present. Use a suitable enclosure, assessed protective equipment, independently working extraction and approved material. Maintain fire precautions and a site emergency plan. Reject unverified composition, finishes and adhesives. |
| Lost or misleading image | Frames are best-effort, dated, optional and can be stale. Calibration is a planar approximation. | Inspect the real bed locally. Do not use the image to establish clearance, interlock state or safe absence of emission. |

See the [physical validation record](../hardware/validation.md), [GRBL behavior](../hardware/controllers.md), [University of Illinois laser cutter guidance](https://drs.illinois.edu/Page2/SafetyLibrary/LaserCutters) and [MIT EHS laser cutter guidance](https://ehs.mit.edu/workplace-safety-program/laser-cutter-safety/). General guidance cannot replace review of an open-frame engraver or the local installation.

## Security failure analysis

| Threat | Control in the alpha | Residual risk and verification |
| --- | --- | --- |
| First-user takeover, session theft or cross-origin control | Loopback default, pairing code for remote first run, scrypt, opaque expiring sessions, SameSite cookies, origin and host checks, custom request header, restricted WS origin, role and scope gates | Local untrusted processes can reach a loopback listener. Protect the host, complete setup immediately, use verified SSH or HTTPS. Test origin rejection, revoked cookies, token scopes and account changes. |
| Stale approval or control race | One owner, explicit actor and credential, serial review ticket, revision, digest, context, state generation and expiry checks. Recheck after asynchronous work. | Browser checkboxes cannot prove physical presence. No hardware control is exposed. Concurrency and authorization tests exercise competing requests and revocation. |
| Malicious file or format confusion | Request and storage budgets, generated blob paths, extension and format checks, no embedded SVG playback, bounded raster and geometry processing, strict G-code subset, download as attachment | Decoders and memory limits remain attack surfaces. Keep dependencies current, restrict uploads to trusted operators and monitor free space. Do not feed unattended watch folders. |
| Plugin, broker or camera compromise | Local versioned data manifests, review before enablement, read-only MQTT telemetry, scoped camera providers, bounded frame and message processing. No arbitrary plugin scripts, shell or command topics. | An administrator can configure network destinations. Restrict egress, firewall the camera and broker and protect their credentials. External automations must not start a machine or bypass safety equipment. |
| Mistaking a checklist or imported response for authorization | Administrator observations are stored separately, bound to profile revisions and excluded from command policy and shared profiles. Logs accept a response-only grammar, keep no original text, and require explicit review before exporting a limited schema. A host sample starts no job. |
| Disk theft, leaked diagnostics or backup substitution | Private storage, bounded audit records, redacted diagnostic export, authenticated encrypted recovery, schema and blob checks, password confirmation before restore | Active data and locally stored secrets are accessible to the service account. Protect the host and offline key separately. Backups can restore old accounts. Inspect and rotate credentials after recovery. |
| Compromised update or SSH endpoint | Explicit host-key check before authentication, HTTPS release metadata, SHA-256 checks, pinned dependencies, approval and separate native privileged install. A machine must be in a known quiet state. | An unsigned package has no publisher certificate. An attacker controlling both source and hashes may substitute content. Verify provenance through a separate trusted channel. Do not suppress platform security warnings without local review. |
| Service failure, resource pressure, log exhaustion | Bounded queues, camera workers, streaming parser, snapshot throttling, quota checks, rotating audit window and SQLite recovery. | No real-time scheduling or protection against all denial of service. Test the target under load. Service failure must never be the only way to interrupt energy. |

## Review before changing control scope

1. Preserve the negative tests under `tests/integration` and `tests/unit/test_protocol.py`.
2. Document the exact manufacturer specification, test fixture, new state transition and credible failure modes in a change proposal.
3. Demonstrate rejection paths with artificial inputs, including credential expiry during a delayed operation.
4. Obtain qualified, explicit local approval for separate emission-disabled tests. Capture evidence and remaining unknowns for the specific controller, module, host and wiring.
5. Keep physical control locked until an independently reviewed design and the necessary evidence exist. A successful simulator run, compiled artifact or modified JSON profile never supplies that evidence.
