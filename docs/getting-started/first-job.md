# Run your first simulation

[Documentation](../README.md) / Getting started

Start with the included compass design. It uses two layers at 0% power. You can try the complete workflow without a Raspberry Pi, laser or external design program.

## Set up the simulator

1. [Start the server](../../README.md#getting-started) and open its web interface. Keep physical equipment disconnected.
2. Choose **English** and enter a local administrator name. Use a long, unique password or [pair a private browser](../configuration/accounts.md). Select **Continue**.
3. Keep **Simulation** selected. Check the administrator name, virtual machine and safety notice, then confirm and finish setup. Camera and MQTT are optional. If you selected password-free sign-in, save your recovery key privately before continuing.

![Language and administrator settings in the two-step setup on the development branch](../screenshots/welcome.png)

## Prepare the compass

1. Open **Help → Create practice project**. This creates a separate copy of the [sample design](../../examples/compass.openlaserpi.json).
2. In **Studio**, inspect the two layers and their settings. Leave the power at 0% for this exercise. Save any edits.
3. Select **Generate G-code**. Check travel, processing paths, bounds and estimated time. In the development build, **Prepare job** saves the G-code, queues it once and opens the preflight result. In alpha.1, save the G-code and add it to the queue.

## Follow the job

If the check is missing or expired, open **Jobs**, choose the queued file and select **Preflight**. Check the active simulator, work origin, starting position and file. Review the confirmation before selecting **Start simulation**. Each approval covers one run. If you move the virtual head or change the origin, repeat preflight.

![Simulated compass job on the Overview page](../screenshots/overview.png)

Use **Pause** and **Resume** to follow a normal pause. **Stop** cancels the software job. It is not a safety-rated emergency stop. The server keeps running a simulation if you close the browser. Reopen **Jobs** to see how it ended. The next queued file always waits for you.

**Sent** counts blocks passed to the controller. **Accepted** counts acknowledgments. **Executed** records completed work reported by the simulator. The job ends only after execution is confirmed.

## Practice positioning

Choose **Machine** while using the simulator. The arrows surround the distance for a single step. Select **0.1**, **1**, **5** or **10 mm**, or use the step menu for other distances. Only a direction button requests a jog. **Home axes** is separate and uses the machine reference. Changing units converts the speed and distance. Switching profiles or reconnecting resets the step to 1 mm.

In the simulator, open **Machine → Position & frame**. Clicking the bed changes the preview. With the map focused, use the arrows to nudge the target by the selected jog step. Enter centers it. You can also enter signed coordinates relative to the current work zero. With **Rectangle**, enter its lower left, width and height. Compare the dashed approach and the perimeter with the available work range before choosing **Simulate movement**. **Set work zero** changes the offset. It does not move the head.

For job-specific framing, use the preflight on that job. Drawing your own rectangle cannot validate the imported toolpath.

## Try your own design

- [Make the Summit coaster](studio.md#make-the-summit-coaster) from an SVG. Keep the outline and artwork on separate layers.
- [Create material presets](studio.md#material-workflow) for a thickness such as 4 mm. Choose the speed, power and passes for each process yourself. Simulation cannot predict whether a physical workpiece will cut through.
- For an existing file, open **Files** and upload [outline.gcode](../../examples/outline.gcode). Preview the file and add it to the queue. Imported G-code retains its original commands. See the [LightBurn guide](../integrations/lightburn.md) for compatible exports.
