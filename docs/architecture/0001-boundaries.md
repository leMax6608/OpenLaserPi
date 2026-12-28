# ADR 0001 · One local owner

**Accepted.** Use a single-process FastAPI service, SQLite WAL, typed validation, HTTP control requests and authenticated WebSocket snapshots. Serve the precompiled React application on the same origin. A process lock protects the state directory and an exclusive port lock protects diagnostic sessions. One scheduler owns a machine. Long processing work is bounded and dispatched away from that scheduler. No browser, extension or broker writes to the controller.

Designs, material recipes and machine profiles are versioned data. Compiled programs are immutable. Approval binds the job digest, selected machine revision, live position, work offset, operator and a short expiry. A restart loses all approvals and marks in-flight jobs interrupted. No queue advances itself.

The initial release supports complete simulated motion and restricts physical connections to deliberate, read-only identification. A serial port opening can reset some boards. No hardware evidence is available for a safety-rated local enable, interlocks or the exact target variant. No upload or setting can grant this missing capability.

Use semantic HTML, React, TypeScript, CSS variables and native SVG/Canvas. This keeps styling independent of runtime services and enables precise low-density touch layouts. No external fonts or tracking at runtime.
