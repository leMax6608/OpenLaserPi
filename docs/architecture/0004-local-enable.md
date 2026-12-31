# ADR 0004 · Local authorization for USB control

**Accepted design. Physical qualification is outstanding.** Keep the familiar port, profile, preview and start sequence from [LaserGRBL](https://lasergrbl.com/usage/user-interface/) and [LightBurn](https://docs.lightburnsoftware.com/latest/Reference/LaserWindow/). A network client can be in a different room. Choose an independently reviewed input on the machine host or direct browser control for an independently protected installation. Continue to require independent physical protection and supervision.

## Scope

- A built-in reference is a starting point. For example, [SCULPFUN lists the S30 5 W](https://www.sculpfun.com/products/sculpfun-s30-laser-engraver-machine-5w) with an approximately 380 × 385 mm standard frame, two limit switches in the package and M8 pump control. That does not establish installed switches, usable travel, firmware identity or protection.
- Use the exact reviewed GRBL 1.1 XY configuration. Check the profile, USB topology and settings separately. Device strings can be spoofed. They help detect substitutions but do not authenticate a board.
- Keep installation authorization in a small, root-owned file outside application data. Reject mismatched profiles and revisions, unknown fields, ambiguous inputs and service-writable records. Ordinary backups must never carry authorization between hosts.
- Loss of an enrolled input, dropped events or a polling gap over 250 ms invalidates the session. Direct browser control has no physical input listener. These are software detection limits. The host cannot guarantee any stop latency or safe state.

## Control methods

| Installation | Evidence | What it cannot establish |
| --- | --- | --- |
| Direct browser control on an isolated workshop network | A root-installed machine configuration, an authenticated local operator or administrator session owning the connection and a one-use request | Physical presence, identity of a particular tablet, operating mode, guards and emergency stop. No local input is observed. |
| Dedicated USB keyboard on the Pi | A new F8 press and release for a specific request, with the selected input device still present. Esc signals a software stop. | Guard, power switch, emergency stop or optical state. These remain unmeasured. |
| Independent hardware safety chain with isolated feedback | Protection, enable, source isolation, emission permission and a separate confirmation button, plus an optional XY datum signal | Safety integrity, correct wiring or the actual state of the beam. |

Use the [Linux input interface](https://docs.kernel.org/input/event-codes.html) for a dedicated keyboard. Select a physical USB path, filter to F8 and Esc in the kernel, ignore repeats and reject event loss. Never grant the service membership in the general input group. Read access is powerful. The event mask is a data-minimization measure and a compromised host can change it. Never use a keyboard that handles credentials.

Use [GPIO character-device v2](https://docs.kernel.org/userspace-api/gpio/chardev.html) only for professionally integrated feedback. All lines are inputs with external fail-low bias. Reject dropped or contradictory transitions. A qualified designer must isolate the electronics and provide the independent switching and shutdown functions. Direct connections between a laser controller and Pi pins are outside this design.

## Failure boundaries

[USB may keep the controller powered](https://docs.lightburnsoftware.com/latest/Troubleshooting/GRBLErrors/) while the motors have no supply. On keyboard and GPIO installations a reset, cable insertion, online status, user checkbox or network event cannot substitute for fresh local confirmation. A keypress must never trigger motion by itself. Each approval expires and is consumed at most once.

No control method replaces the [independent protection review](../hardware/validation.md#3-independent-protection-review). A stock on/off switch alone does not establish an emergency stop, enclosure or independent interlock. Respect all installed protective inputs. A failure of the computer, controller or serial link may leave the machine active. Follow the manufacturer's precautions and have the installation and emergency procedure reviewed locally.
