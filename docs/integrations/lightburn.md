# Exchanging files with LightBurn

OpenLaserPi runs independently of LightBurn. Only use exported files that you are authorized to process. The supported workflow is an explicit handoff through Files. There is no dependency on a proprietary project format.

1. In LightBurn, use a GRBL device that corresponds to the target of your export. Check the origin, job units and the documented [S-value Max device setting](https://docs.lightburnsoftware.com/latest/Reference/DeviceSettings/BasicSettings/#s-value-max). Match the selected simulated profile for tests. A mismatch changes the meaning of the power commands. Never change real firmware just to match a file.
2. Use planar XY geometry, G54, an explicit initial distance mode and units. Avoid clustering, macros, Z operations, controller setup commands, coordinate writes and custom device extensions. Follow the [supported modal subset](../configuration/gcode.md). Review start and end commands.
3. Choose [Save GCode in the Laser window](https://docs.lightburnsoftware.com/2.2/Reference/LaserWindow/). Use an ASCII `.gc`, `.nc` or `.gcode` file. Stop here in LightBurn. Keep it disconnected from the controller while OpenLaserPi is its owner.
4. In OpenLaserPi, upload the unchanged file. Inspect the preview, programmed speeds, PWM, direction, expected bounds and origin. Reject unexpected results. If validation fails, re-export from the original project with supported settings. Do not remove safety commands to make validation pass.
5. For a compatible export, queue it, run preflight and authorize a simulator job. The original bytes and SHA-256 remain attached to its history. To redesign a file, export plain SVG or supported 2D DXF and edit a separate project in Studio.

[LightBurn documents GRBL network connections](https://docs.lightburnsoftware.com/2.2/Guides/GRBLNetworkConnection/). Its [device list](https://docs.lightburnsoftware.com/latest/Reference/DeviceTypes/) identifies LightBurn Bridge with Ruida. A transparent serial tunnel could create a second writer, bypass ownership and lose the relationship between approval and streamed commands. OpenLaserPi provides neither a raw tunnel nor a direct LightBurn adapter.

## Comparing a compiled file after alpha.1

Choose **Files → Preview → Program details**. An export with a recognized LightBurn version comment opens **Review export**. Inspect both the header's untrusted bounds and the computed marking coordinates. The file report contains the digest, virtual limits, start, offset, observed motion modes, estimates and program statistics. It omits free-form names, file paths, geometry segments, machine identifiers, material notes and credentials.

- A layer comment of the form `; Layer C03` labels subsequent paths for filtering. Header and layer comments can be wrong or forged. They have no effect on motion validation. Conflicting header declarations suppress identification.
- A G91 move before both axes have been established by absolute coordinates, or a potentially powered path starting before both axes are established, can depend on the starting position. A G90 command can still depend on the current work offset. Always review the actual location. Header differences greater than 0.01 in any of the four bounds values trigger a reminder. This display threshold is unrelated to positioning accuracy or permitted travel.
- **Compare with material preset** lists compatible personal and shared entries. Compare programmed marking feed and S ranges to a selected entry in its units. Percentages use the selected profile scale and represent commands. The comparison never infers passes or changes the program. **Use material name** explicitly copies the stock designation to the shared job. Preset notes remain private.
- Enter the optional **Export S-value Max** from your authoring tool's settings to require the same controller scale. A peak of S200 in a file cannot tell you whether the device maximum was 255 or 1000. A mismatched declaration blocks queueing. It never rescales instructions.
- **Lock start position and work offset** pins the previewed placement and profile revision as additional checks for that job. A changed position, offset or profile prevents preflight and repeat. To choose another placement, use a fresh preview and a separate job. The software never positions the head to satisfy this lock.

![Comparing an original simulation-only program and an untested 4 mm wood reference in German](../screenshots/export-reference-de.png)

### Reproducing a local check

From a source checkout with the development dependencies installed, give the checker a local file that you have permission to use. It reads a regular file up to 8 MiB. It uses a fresh in-process server with a temporary database and the built-in virtual profile at zero, no listening socket and serial diagnostics off. A preview is the default. Add `--simulate` to queue, preflight and run one virtual job with a 90-second test deadline. The script compares the original download byte for byte. Omit `--s-value-max` if the original setting is unknown.

```sh
uv run --locked python -I scripts/check_export.py examples/outline.gcode
uv run --locked python -I scripts/check_export.py --simulate --s-value-max 1000 examples/outline.gcode
```

### Posted program texts tested on 2026-12-28

The integration checks below used complete program texts copied from public forum posts for local testing, from their version comments through the first terminating M2. Each block was separated from its presentation formatting, with forum indentation removed, LF line endings and a single final LF. The table identifies these exact test inputs. No command was rewritten. We did not receive the original on-disk files or run the authoring application. The claimed versions come from their comments. These are individual examples, without a compatibility claim for a whole version, device or LightBurn 2.x.

| Posted version and source | Bytes | Simulator outcome | SHA-256 of normalized text |
| --- | ---: | --- | --- |
| [0.9.14](https://forum.lightburnsoftware.com/t/export-nc-file-for-a-cnc2-5040-with-a-grbl1-1-2-axis-control-board/17913) | 259 | absolute · 15 blocks · completed | `007b0e1d91e7420eee6f78777f9af763e7a2a80c9251ecbe1bcdfd601d818c04` |
| [1.2.00](https://forum.lightburnsoftware.com/t/pierce-delay-m5/66802) | 394 | Rejected at line 12 · `stationaryPower` | `ee1a14391707c060413856e9eb9e9b3bfe1f8a986bf76c4b599ccca6e9a4dee7` |
| [1.2.01](https://forum.lightburnsoftware.com/t/two-diode-lasers-will-not-fire-when-clinking-start/72074) | 174 | Rejected at line 13 · `noMotion` | `2415eeb381d791eb4a60a30ff30995dd256164ad447c7200ca7be53a4f4747a8` |
| [1.3.01](https://forum.lightburnsoftware.com/t/laser-is-not-moving/86346) | 283 | mixed · 17 blocks · completed | `ba6314af2a755dcf4afcb0b459d978250271183c0c241723b07a5ad082b3ed5d` |
| [1.4.00](https://forum.lightburnsoftware.com/t/mks-dlc32-error-20/105846) | 302 | relative · 16 blocks · completed | `065c509cdcf771bbc52094caacc59780a125b9f9489edcc3c6f4fb109addde0c` |

For the three completed examples the preview and preflight agreed, sent, accepted and executed block counts matched, and history returned identical bytes. In the 1.3.01 example, apparent design bounds started at X27 Y34.5. The computed marks began at X0 Y0 on this virtual bed. The design dimensions agreed at 82 × 63 mm. Never use comment coordinates as a substitute for interpreting a program. The 1.2.00 example requested stationary constant-power behavior. The 1.2.01 text did not produce movement. The checker rejected both before queueing.

The committed regression suite uses original synthetic fixtures. A live application-to-application export, current vendor releases, network bridge or controller still needs separate evidence. Compatibility depends on the actual emitted program. Marlin has its own [firmware identification command](https://marlinfw.org/docs/gcode/M115.html) and build-dependent features. Without a verified laser-specific configuration the GRBL diagnostic adapter must not be used for it.
