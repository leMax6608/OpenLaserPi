# Test the serial adapter with GRBL firmware

Run `make firmware-check` after [developer setup](../../CONTRIBUTING.md#build-and-test) on macOS or Linux. Use a normal account, Python 3.12, curl and a C compiler. The test accepts no port name or device configuration. No connected hardware is needed.

The [fixture](https://github.com/leMax6608/OpenLaserPi/tree/main/tests/firmware) downloads two public inputs on demand. It checks lengths and SHA-256 digests before using either. The temporary directory and the locally linked test executable are discarded when the test ends. No controller is flashed. Neither upstream program ships in OpenLaserPi.

| Input | SHA-256 |
| --- | --- |
| [GRBL 1.1h, 2019-08-25](https://github.com/gnea/grbl/releases/tag/v1.1h.20190825), `grbl_v1.1h.20190825.hex` | `1198b33233d0d89e5798916b1d3125d16dd520bf10cfaa44caaee6074673165d` |
| [simavr 1.8](https://github.com/buserror/simavr/tree/f44723e8c42431136d5b4de81f789ded56d7e8fa), GitHub source archive at `f44723e` | `0e968df73535618eef7ebda38d33e3e0392efba46a1743871f8854f94551cda6` |

## What the tests cover

The emulator runs a 16 MHz ATmega328P model. Each test opens a new private pseudo-terminal and starts a fresh process. Only the emulator receives the master descriptor. PySerial operates the other side at 115200 baud. The peer checks every complete request against the expected sequence before delivering it to the emulated UART. All response bytes come from the firmware. The peer counts virtual step and PWM transitions on the [default pin map](https://github.com/gnea/grbl/blob/master/grbl/cpu_map.h). Each test rejects any Y or Z step. The final test expects virtual PWM during its single marked segment. All other tests reject any PWM rising edge.

1. With empty virtual EEPROM the cold firmware reports an error. The adapter rejects it. For subsequent scenarios the firmware initializes its own temporary EEPROM before a virtual reboot.
2. The diagnostic adapter reads status, build, settings and parser modes, then monitors two additional reports. This particular build reports `$32=0`. Its defaults do not describe an S30.
3. An unsupported test instruction produces a controller error, never a successful acknowledgment.
4. simavr 1.8 stalls on the initial Timer1 comparison. GRBL accepts a line and reports `Run`, but no steps occur. The host times out waiting for the dwell. After a reset, the firmware can return a late `ok` **after** `ALARM:3`. The host must reject it and discard the old connection. It must never answer a request to unlock.
5. In a separate case the peer supplies **one synthetic Timer1 compare interrupt** when GRBL first enables the interrupt in CTC mode with OCR1A at zero. See the [timer documentation](https://onlinedocs.microchip.com/oxy/GUID-74F8229E-4C43-4FA0-BE7D-1AA303C6F8A4-en-US-6/GUID-7C1B7365-526C-4958-811C-4D504621972A.html). The firmware bytes remain unchanged. The test checks an early acknowledgment, dwell, fresh idle status, program end, decelerating hold, stationary hold, explicit virtual resume and reset during motion. It checks for 250 virtual X steps at 1 mm and 1,500 at 6 mm before starting the interrupted segment.
6. The same 16 parsed blocks used by the Studio mixed cut and engraving test go through GRBL [check mode](https://github.com/gnea/grbl/wiki/Grbl-v1.1-Commands#c---check-gcode-mode) in an isolated emulator. The C peer checks each command byte against its fixed trace. The firmware remains in `Check` with the same position throughout the run. There are no virtual step or PWM edges. This verifies syntax only.
7. For a full circle with center offsets but no axis words, the firmware returns `error:26`. An explicit matching XY endpoint succeeds. OpenLaserPi rejects the ambiguous form on import. The mode switch is confined to this private test peer.

8. The control channel reads identification, startup blocks, settings, modes and offsets between two status reports. The stock milling defaults fail laser qualification. The host sends no corrections.
9. A disposable CPU initializes [laser mode](https://github.com/gnea/grbl/wiki/Grbl-v1.1-Laser-Mode) inside its private emulated EEPROM before the host exchange. The test uses the same one-interrupt timer model as case 5, a synthetic fixture datum, the production qualification and program checks, the serial command channel and the planner barrier. Travel to 1 mm must produce 250 X steps with the PWM pin low. The next millimetre must produce virtual PWM edges and end at 500 X steps. The pin must be low after `M5` and there can be no further rising edges. The host checks a fresh idle position, modes and offsets. No server API or serial transport writes firmware settings.

10. The isolated rectangle scenario feeds the production motion-only planner's output to the same virtual GRBL build. It verifies all four sides plus the approach at 300 mm/min, then checks the result at the planner barrier and again after a temporary work-zero request. The fixture requires exactly 300 X steps, 240 Y steps, zero Z steps and zero rising PWM edges throughout. It also checks the PWM pin is low before and after the origin change.

## Limits

The simulated clock advances in controlled increments between requests. The timer input and the emulated peripherals limit the conclusions to protocol behavior. This test cannot establish USB timing, motion accuracy, the state of a real output pin, optical power or interlock performance. The private test executable has no connection to the deployed control path. See the [hardware validation checklist](../hardware/validation.md).
