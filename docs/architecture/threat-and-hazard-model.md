# Threat and hazard model

The released alpha.1 serial path is diagnostic only. This document also covers the experimental supervised GRBL worker in the development version. It describes design controls and unresolved risks. There is no safety certification, penetration test or approval to operate a machine.

## Boundaries

| Component | Trust and responsibility |
| --- | --- |
| Local operator and independent equipment | Physical supervision, protective enclosure, hazard assessment, emergency stop, interlocks, local enable, permitted materials, ventilation, fire response, power isolation |
| Controller | Untrusted incoming serial bytes. May reset on port open, run startup blocks or continue buffered work after communication loss. Only the documented XY subset is eligible for supervised control after local qualification. No physical controller has been verified. |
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
| Missing interlock or out-of-range travel | Control starts disabled. Require an enrolled profile, a known reference, independent local confirmation, supported modes, origin, motion bounds, feeds, power and declared capabilities. Stop on observed unsafe inputs. An uninstrumented guard cannot be checked by the server. | Require an independently reviewed safety chain. Confirm the effective travel envelope, fixture clearance and permitted operation for the exact machine. |
| Command accepted while motion is pending | Both controllers distinguish sent, accepted and execution checkpoints. USB completion also needs synchronization, fresh idle, position and modal checks. These are controller reports. | Never use acknowledgement, elapsed time or a zero PWM field as proof that the beam is off. |
| Pause, fault, stalled planner or unexpected reset | Resume requires a confirmed normal pause and a new authorization. Faults invalidate approval. On a qualified, usable GRBL link the worker independently attempts hold and reset, then latches an uncertain state. After a fault the local operator must confirm isolation and repeat motion qualification. | Use the independent physical emergency procedure if a real machine may still be active. A browser stop or firmware hold has no safety rating. |
| USB, Wi-Fi, host or power loss | Missing telemetry becomes unavailable. An interrupted persisted job is reconciled at restart. No automatic job resume or queue advance. | Treat a disconnected controller as potentially active. Isolate locally under the approved procedure. Inspect machine, material, origin and retained controller state before any new authorization. |
| Fire, hazardous fumes or reflected radiation | No material or process data is certified. Sample presets apply only to the compatible simulator. Monitoring events do not prove protection. | A trained operator must remain present. Use a suitable enclosure, assessed protective equipment, independently working extraction and approved material. Maintain fire precautions and a site emergency plan. Reject unverified composition, finishes and adhesives. |
| Lost or misleading image | Frames are best-effort, dated, optional and can be stale. Calibration is a planar approximation. | Inspect the real bed locally. Do not use the image to establish clearance, interlock state or safe absence of emission. |

See the [physical validation record](../hardware/validation.md), [GRBL behavior](../hardware/controllers.md), [University of Illinois laser cutter guidance](https://drs.illinois.edu/Page2/SafetyLibrary/LaserCutters) and [MIT EHS laser cutter guidance](https://ehs.mit.edu/workplace-safety-program/laser-cutter-safety/). General guidance cannot replace review of an open-frame engraver or the local installation.

### Local authorization and its limits

- The [enrollment record](0004-local-enable.md) is owned by root, outside the server backup. It binds a profile revision, device, reviewed settings and local input to a particular installation. A job also requires the opening session, current controller state, a matching program and a new, single-use intent. An observed address, keyboard ID or USB serial number is not a trusted identity.
- With a dedicated local keyboard the server observes a fresh press and release of F8 on the selected input. It cannot determine whether a person, a programmable device or another privileged process produced that event. A keyboard cannot confirm enclosure state, power isolation, emergency stop, ventilation or continuous supervision. A standard power switch provides none of that feedback. Keep independent protective measures in force.
- With the alternative input chain the server observes only the specified feedback states. An electrical failure, a stuck level or an incorrect installation can conceal a fault. A qualified person must verify the independent protective function. Software is never the sole interruption path.
- The worker checks input continuity during polling, transfer, holds, hashing and long stretches of comments. A stalled or compromised host can fail to issue even a software stop. A blocked kernel call or scheduler can delay observation. Independent protection must remain effective without the host.
- A changed file or position cancels start. The parser checks the complete source before local approval. The driver compares the exact digest and frozen context again before transmission and parses the same bytes as it sends. CNC controller arithmetic, workholding, material response, real laser output and physical travel remain outside those checks. Never infer feasibility from the drawing or preview alone.
- The owning session survives a tab close. Network loss can leave a job running. Explicit credential expiry or revocation during active work causes a software stop attempt. The physical operator must continue supervising, even when the screen, server or network is unavailable.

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
