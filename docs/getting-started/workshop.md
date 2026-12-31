# Workshop workflow

Start with the [simulated compass job](first-job.md) and save a drawing before trying these steps. The simulator lets you check the records and previews without a connected machine. See [Studio and materials](studio.md) for all drawing and process controls.

## Set up the workstation

Use the overview layout control to choose a start page for this browser. The overview, machine page or, with the appropriate role, Studio can open when there is no direct link. A shortcut to a project or job still takes precedence. Selecting a page never starts a connection or a job.

The account layout can show just coordinates in place of the empty grid while idle. The oldest waiting job is accessible even when recent activity is hidden. Compare the host drive and the [content quota](../installation/recovery.md#content-storage) if storage is running low. Backups and camera images also need space on the host.

On the machine page, check the selected axis, step and feed units together. The destination estimate is based on the latest reported position. Homing establishes a machine reference. Setting work zero changes the origin for the workpiece. When the live connection drops, the last update time describes an old observation. Inspect the machine and wait for fresh status. Reconnection never repeats an earlier command.

## Keep a drawing and its outputs together

1. Check the draft indicator in Studio. A tab copy is local to this tab. If a browser cannot back it up, download the draft before leaving. Saving to the server records the editable version. Save a copy to keep a separate variant.
2. In Projects, pin frequently used drawings and tag them by customer or series. Labels are shared on the installation. Changing them preserves both geometry and drawing revision. Filter by tag or pinned status.
3. Save before generating a program if you want to follow a link back to that specific project revision. A drawing changed later can differ from the source archived with a program. Use the archive to inspect what was actually used. Identical names alone never establish a link.
4. In Files, view the originating project and jobs that used a program. File revisions distinguish renames and moves. Select multiple entries to move them, review proposed names and resolve collisions or skip individual entries. An intervening edit requires a new review. A move leaves historical job content intact.

Use the machine program upload for prepared G-code, including [exports from LightBurn](../integrations/lightburn.md). Open artwork in Studio to edit it. [PDF page conversion](studio.md#local-pdf-conversion) runs in the browser.

## Make labels from a table

In the [name tag tool](studio.md#make-name-tags), choose **Use a CSV table**. Paste data or open a UTF-8 CSV or TSV file up to 32 KiB. Use a single header with up to 32 distinct names, followed by 1–12 data rows. The separator may be a comma, a semicolon or a tab. Use double quotes around a cell containing a separator and two double quotes for an embedded quote. Each sign occupies one physical line.

```csv
Name,Number,QR
Aster,001,PART-001
"Birch, small",002,PART-002
```

Choose the name column. Map the number and QR columns separately, or skip either. Keep numbers as text to preserve leading zeroes. A name and number share the label limit of 120 characters per line and 480 across the series. A mapped field needs a value on every row. Review line errors before inserting anything. QR data becomes part of the drawing. Keep private information out of shared projects.

Check the text, code size, blank area around the code, holes and outline. The code uses a separate raster layer. Verify each layer and the order in preview. At zero power no marks are planned. Use **Travel only** as a cue to check output settings and visible layers.

## Estimate remaining stock

Set measured sheet dimensions and the margin. The offcut summary reserves visible object bounding boxes inside that margin and accounts for half the series gap on each side when a gap is shown. It counts overlapping reserves once. It takes the largest remaining rectangle first, then repeats on the leftover space for up to three suggestions. The result can miss better combinations and does not model cut width, holes, clamps, defects or part movement. Measure before reusing stock.

Group selection controls by task. Review how many objects a process change applies to and whether values differ. Undo reverts the entire selection edit. In the cutting order preview, select a step or play and pause the sequence. Numbered steps follow the compiled path. Playback never controls the machine.

## Compare presets and document a test

Create a preset for a single operation, or create a material with separate cutting and engraving settings. Examples and simulation entries are marked separately. Compare two compatible presets using the common feed unit of mm/min. Check passes, power and other process values independently.

Open **Test results** on the desired preset. Record a grid cell (A1–J10 or 1–100), an observation or a saved camera photo. Link a completed job only if it corresponds to the observation. The journal stores the preset and selected profile revisions at entry time. Entries follow the preset's visibility. A photo remains in the camera library and is subject to its retention rules. Removing a journal entry leaves its photo in place.

A note records an observation. Editing process values or changing the preset test status requires a separate action. A changed preset or profile invalidates an open entry form. Reopen it and check which revision was used.

## Review and compare jobs

**Details** opens an existing record. **Start preflight** requests a new calculation against current machine state. The compact route shows overall travel. For a sampled route, inspect the detailed preview and original line numbers as well. If the record shows a controller incident, open the reported line at the incident. The last line sent can differ from the cause of an alarm.

A return to the queue can show that a job was checked in this view. This indicator cannot authorize a start. Inspect the current state again before proceeding. Check the elapsed time separately from the estimate. The median uses only positive, completed runs matching the same program, profile revision, material and simulation conditions. The current record and interrupted work are excluded. [Comparison details](../api/http.md#searching-jobs-after-alpha1) describe the filters.

Search by creation date, including today in the browser's local time zone, or by the recorded profile. A repeated job links back to its predecessor. Inspect changed settings, starting position and work zero before a fresh review. Missing coordinates remain unknown.

Before editing a profile, check its port observation, setup stage and the related jobs and presets visible to you. Device presence does not establish a control session. After saving or restoring a profile, review affected records against the new revision. See the [USB setup guide](../hardware/usb-control.md) for operating limits.
