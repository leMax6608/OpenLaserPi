# Studio and materials

Use a simulator profile for this walkthrough. USB compilation in the development version requires a qualified, referenced controller and a separate review. The supplied examples illustrate the workflow on virtual stock. Their speeds and PWM percentages have no physical validation.

![Simulated coaster with separate line engraving and cut layers](../screenshots/studio.png)

For saved project links, table-driven signs, offcut estimates, observation journals and historical comparisons, see the [workshop workflow](workshop.md).

## Start on the overview

With an idle simulator and an empty library, select **Create practice project** for an editable zero-power compass. **New project** opens a separate blank drawing. **Continue editing** puts drafts from this tab above recently saved drawings. The same project appears only once if there are unsaved changes in this tab.

Under **Recent files**, choose a design to edit it or a program to see its preview. Under **Recent jobs**, choose **Review** for a queued program. To hide recent items, open **Customize overview** and clear **Recent projects, jobs and files**.

## Draw to size

Choose **Draw a path**. Click the bed or enter X and Y in the current drawing units. With the first point in place you can switch to offsets from the last point. For example, ΔX 20 and ΔY 0 in a millimeter drawing adds a horizontal segment 20 mm long. **Add point** commits the values. The strip below the bed shows segment length and angle. Hold Shift while placing a point for angles in 45° steps.

Undo and redo work on the points while you draw. Press Backspace outside a field to remove the last point. Enter finishes an open path. Shift+Enter joins the end to the first point. On a phone the bottom toolbar switches to path controls. When tab storage is available, a draft with points survives a reload. Finish the path before saving the drawing to the server.

## Save a drawing

Use **Ctrl+S** or **⌘S** even while editing the title, size or processing values. Correct any highlighted number first and finish an open path. **Save a copy** keeps your selection and history in the new project.

A **Save before reloading** label on the overview or in **Projects** means the latest drawing may exist only in memory. Open it in the same tab. If a temporary connection error prevents an already open drawing from refreshing, Studio can still use the unsaved work from this session. Saving still requires a server connection and a matching revision and content digest.

If your session expires while the only current copy is in memory, sign back into the same operator or administrator account in this tab. The sign-in page shows a reminder without identifying the project. Changing accounts, reloading or closing the tab discards that memory-only copy. Undo history, clipboard and machine approvals do not transfer.

If temporary storage fails, use **Save project** or **Download project** before leaving. The downloaded `.openlaserpi.json` opens through **Import**. If Studio cannot read a damaged tab draft, download its raw backup before discarding it. A raw backup can require manual repair.

For a local copy of an unsaved design, choose **Open project → Download project**. On a phone, use **More → Download project**. Finish an open path first. A local download does not mark the server copy as saved.

## Find a saved drawing

Choose the folder beside the project name in Studio or press **Ctrl+O** (**⌘O** on a Mac) outside an input. Pick a thumbnail to open that drawing. Type part of a name and press Enter for a single match. Press the down arrow to focus the first available result, or Escape to keep editing. **New project** starts another drawing. Only a **Save** creates a server copy of a new drawing.

The picker shows recent tab drafts separately. They remain local until saved. If the tab cannot keep your latest edits, save the current drawing on the server before switching. **Current profile only** limits the saved drawings to the active profile and version when other profiles are present. Opening a project never changes the active machine.

![Switching between a compass, a sign and two imported drawings](../screenshots/open-project-de.png)

Use **Manage projects** to sort, rename, copy, download or delete saved drawings. Copies take the next free number. A download contains the saved project, including its embedded assets. Preview images show visible saved artwork for identification. Review the actual toolpath and material settings again before preparing a job.

![Projects with thumbnail previews and individual actions](../screenshots/projects-de.png)

## Open a file

Choose **Overview → Open a file** or drop files on the overview when no job is active.

| Your selection | What opens | What is saved |
| --- | --- | --- |
| One SVG, DXF, PNG, JPEG or BMP | The drawing in Studio | Original in Files |
| Two to twelve drawings | Arrangement preview in a separate Studio drawing | Save the project after inserting the set |
| One PDF | Local page selection in Studio | Only the chosen raster when you save the project |
| One OpenLaserPi project (`.openlaserpi.json`) | Its own editor in Studio | A new project with a numbered name if needed |
| One G-code, NC or GC file | The program preview | Original in Files |

PDFs, programs and projects open individually. A mixed selection with one of those types is rejected as a whole. Use **Files** to store several independent originals. Uploading the same program or drawing to Files reuses an identical entry or numbers a name collision. Nothing starts automatically.

In Studio, drop a graphic onto the bed to add it to the current project. A dropped project opens separately, as does a compiled program. A project import never replaces the open drawing, changes the controller or restores a previous authorization.

Opening a small graphic in an empty drawing brings it into view. Zoom changes only the display scale. A library asset uses the same placement rules as a local import. A new photo layer uses the file name and goes before existing cuts. An explicitly prepared raster preset applies to the first image on that layer. The next image starts on its own layer at zero output. When drawing with a hidden layer selected, Studio adds a separate visible layer and leaves hidden work out of the program.

### Upload multiple files

In **Files**, select the destination folder and choose up to 250 individual files at a time. **Stop after this file** finishes the current transfer. **Continue upload** sends only the pending files to the original folder. Review individual errors before choosing **Retry failed files**. Confirmed uploads stay in the library. You can see the final names of files renamed to avoid collisions. Pending browser files are released when you leave this page, dismiss the report or start a new selection.

### Reuse artwork

To copy part of a design, select the objects and choose **Copy selection**. Use **Open project** to switch drawings in this tab, then press **Paste**. Keyboard users can press Ctrl/⌘ C, Ctrl/⌘ O and Ctrl/⌘ V outside text fields. One undo removes the insertion.

- The open editor keeps its own layers. **Duplicate** places a copy in free space. Paste uses a small grid offset when it fits. The first paste after cutting with Ctrl/⌘ X restores the original position when possible.
- After opening a project, pasted geometry gets independent layers at 0% power, even if the source layer names match. Objects keep their physical dimensions, grouping and operation types. Choose settings for the destination material and machine. Hidden geometry and sheet margins count when finding space. If no opening is found, make space and paste again.
- **Clear Studio clipboard** discards this selection. It also clears on sign-out or reload. Copying in Studio never writes to the operating system clipboard.

Select the picture icon **Insert from Files** beside **Import**. Pick a thumbnail to insert one drawing, or tick several and arrange them together. The selection follows you across folders and pages. This reads the selected revision from the server. It does not duplicate the original file. If the file changed during selection, open the picker again.

You can also paste an image file directly into the drawing. Click outside text fields first. While the Studio clipboard is visible, Ctrl/⌘ V pastes its objects. Use Ctrl/⌘ Shift V to let the browser supply an image where supported. Pasting never imports a text snippet, a remote address or G-code. A pasted image goes through the same local server checks as an upload. Save the project to keep the image.

A fresh unnamed project takes its first design file's name. Later imports keep the name and look for free space around existing objects. If no separate space fits, inspect the overlap warning and move, resize or undo the addition. A hidden layer stays hidden and the drawing goes on a new visible layer at zero power.

### Assign colors or layers

Open [harbor.svg](../../examples/harbor.svg) alone in Studio or from Files. This example has artwork, an outline and a rectangular guide. A single-color drawing still opens directly.

1. Leave `#24546A` on **Engrave**. Select **Cut** for `#C14C32` and **Skip** for `#6D62CF`. Use the button next to a color or layer name to highlight just those paths. Dashed lines stay out of the design. **One object** instead includes every path, in source order.
2. Check the resulting size of 108 × 60 mm. If space is tight, confirm the proposed reduction or cancel. The placement check reserves existing objects and 1 mm clearance.
3. Choose your own **Saved material** if desired. Check both operations. New layers start at zero power without a preset. Colors and layer names never configure power. Check open paths before applying a fill recipe.
4. Choose **Insert 2 layers**. Both objects move together. The Layers panel keeps their settings separate. One undo removes the insertion. The source file stays unchanged.

Studio puts new engraving layers before the first existing cut and appends the new cut layers. Review the order of multiple cutting layers and inner contours before generating a job. **Skip** removes a group from the import. Reopen the original to recover it. The [format notes](../api/studio.md#drawing-groups) cover supported labels and limits.

### Arrange several files together

Select two to twelve SVG, DXF, PNG, JPEG or BMP files in **Import design** or drop them together on the canvas. Studio reads one file at a time. Choose units for each DXF without metadata. If a file fails, correct it and select the set again. Existing objects stay in place. PDF pages and compiled programs open individually.

- Check **Gap (mm)** and **Columns**. **Show work area** shows the layout relative to other objects. The gray areas reserve the bounds of existing objects, including hidden ones. **Zoom to files** shows the proposed sizes. Raster images show decoded source pixels here. Confirm final image processing in the main editor.
- The arrangement uses one rectangular region within the work area or material inset. It never rotates your files. If the original dimensions do not fit, review the proposed reduction. Scaling changes every size together and leaves the gap in millimeters. The bounded search may miss an opening on a crowded sheet. Try fewer files or another column count.
- New artwork starts at 0% power. To reuse an existing vector layer and its settings, choose that option explicitly. Each image gets a separate zero-power engraving layer before existing cuts. Check layer order, dimensions, material and cutting clearance before reviewing a job.
- **Insert** adds all the designs in one undo step. The set is limited to 32 MiB in total, the server's individual file limit and the usual project complexity limits. Save your project to keep the converted geometry. Insertion never queues or runs a job.

![Arranging a rectangle, triangle and bitmap next to an existing drawing](../screenshots/batch-de.png)

## Leave Studio and return

**Studio** returns to the last editor in this signed-in session. From a newly prepared Studio job, **Back to design** returns to the same selection and undo history. This does not change the queued instructions. Returning to the queue requires another preflight. Use **Edit a copy** on an older job to retrieve its archived design instead.

**Projects → New project** starts a separate draft. Unsaved drafts appear under **Projects → Drafts in this tab** if the browser allows tab storage. Discarding a draft requires confirmation. Closing the tab or clearing browser data can remove drafts. Save on the server for durable storage. Local drafts are scoped by account in the UI and are not encrypted browser storage. Use a private device and close the tab on a shared device.

When the saved project has changed or disappeared, Studio keeps local edits separate. A further explicit save creates another project. A profile change still requires a reviewed transfer. Recovery never carries a job authorization.

## Review a drawing

Use **G-code** to inspect the drawing without adding a job. If another window moves the work zero, or a request fails temporarily, choose **Recalculate preview**. This requests a new calculation for the same drawing and profile. It keeps the material label and clears the previous frame confirmation. Earlier programs remain in Files. A profile change requires returning to Studio.

Choose **Review job** or press **Ctrl+Enter** (**⌘+Enter** on macOS) outside a text field. Alpha 2 compiles the current drawing, queues the resulting file and opens preflight. Saving a project separately is optional. Verify the complete path, material, size, speed, passes and PWM before requesting any operation.

Use **Back to design** to adjust the drawing. An unchanged review reuses your matching file and queue entry and checks it again. A change to the material or drawing preserves the earlier job. To save a separate file or inspect and download the output first, choose **G-code**. Leaving the page during preparation can leave a saved file or a queued job. Nothing starts from a review.

## Studio on a phone

In the development build the bottom bar stays in reach. Use **Drawing** to return to the bed, **Process** for material, speed and power, **Size** for positioning and dimensions, **G-code** for the export preview and **Review** for job preflight. The examples below show a virtual controller. The first save keeps the selection, zoom and undo history.

![Studio drawing on a phone](../screenshots/studio-phone-en.png) ![Studio selection on a phone](../screenshots/studio-settings-en.png)

## Engrave a QR code

1. On an empty bed select **QR code**. On a drawing use the QR tool. To center the code on a part, select a rectangle or ellipse first.
2. Enter a short label or link and set the side length in millimeters, including the clear border. The browser builds the code locally. Anyone with the project or a scanner can read the content. Keep credentials out.
3. Choose your own **Image engraving preset**, or leave power at zero and set the values on the new raster layer. Check line interval, contrast and the space around the code. Select **Insert code**.
4. Double-click the image or use the pencil in **Objects** to change the text or size. **Review job** checks the resulting drawing and program as usual.

Keep the [four-module margin](https://www.qrcode.com/en/howto/code.html) free on every side. Line spacing, spot size, surface and contrast affect the result. Check the actual mark with your scanner. The automated test reads pixels reconstructed from simulated G-code. It cannot verify a physical engraving.

## Make name tags

1. Open **Studio → Sign with cut outline** (the tag icon). If you are already in **Add text** with no blank selected, use the same command to keep what you typed.
2. Enter one name per line or paste a spreadsheet column. Choose the size in millimeters, rectangle or ellipse, padding and any mounting holes. Set a gap and optionally choose the number of columns.
3. Choose your own **Saved material**. Check the two power and speed values. If a library has several suitable cuts or engravings, select the exact preset for that process. Unassigned paths stay at 0 %. Personal and workshop libraries remain separate.
4. Check **Show work area**, then insert the whole set. Each tag moves as a group. Double-click its lettering or choose the pencil beside the name in **Objects** to correct one label. Leave the fit option selected to stay inside the original lettering box.
5. Choose **Review job**. Check the paths, settings and all clearances. The program engraves first, cuts the mounting holes and then cuts the exterior outlines. Starting still requires separate approval.

The longest name limits the shared lettering height. Up to 12 names fit in one set. The layout reserves existing artwork, including hidden objects, and respects a valid sheet margin. It never shrinks the specified tag dimensions. If the machine or work zero changes, use **Recalculate layout** to keep your entries and check the new positions. The gap is a design distance. It cannot account for physical clamps, cut width or material movement.

![Four tags using two personal presets in the simulator, with two holes per tag](../screenshots/signs-de.png)

## Letter a sign

1. Draw and select a rectangle or an ellipse. Set its size, rotation and the process for the outline.
2. Choose **Add text**. Enter the label and check the outline preview. **Engrave** is selected for new text. The fit option centers it inside the selected shape and follows the shape's rotation. Turn it off to place text independently.
3. Check the displayed speed, power, pass count and layer order. **Apply** creates editable outlines with the bundled font. A fitted engraving has its own layer before the selected outline. Editing one layer leaves the other intact.
4. Review the real toolpath using **G-code**, including the order of every layer. The layout preview shows geometry only. It cannot estimate stroke width, kerf or material suitability.

For existing artwork sharing one layer, select a subset and use **Engrave selection only** or **Cut selection only**. This creates a layer and copies the two sets of process values. **Undo** restores the original arrangement. Select an entire group first. Images and individual process overrides keep their own settings.

## Make the Summit coaster

1. Open **Projects → New project**. Name the project and the first layer.
2. Select **Engrave**, then **Virtual stock · Engrave**. Import [summit.svg](../../examples/summit.svg). Geometry is normalized to its own bounding box. Set X to 165 and Y to 174 mm.
3. Choose **Layers → Add layer → Cut**. Pick the virtual cut example. Change the power locally. Switch back to **Engrave** to see its separate speed, power and passes.
4. Insert an ellipse. Set width and height to 100 mm, then X and Y to 150 mm. Use **Fit design**. The first layer engraves the mountain, the second cuts the circle. The processing order follows the layer list from top to bottom. Hidden layers are omitted.
5. Save, reopen and inspect. Use **G-code** to review actual compiled paths. Enable direction arrows or isolate one layer. Move the pointer near a segment to read its programmed feed and power. Compare the effective per-object settings and bounds.
6. Select **Prepare job** to save the generated file, queue it and open the checked job. **Save G-code** keeps a separate file for download. If the check fails, retry **Preflight** on the existing job. Confirm only after reviewing the selected file, position, profile and safety requirements. Each run needs a new approval.

Studio keeps a temporary draft per user and project in this tab's session storage. Browser storage may be unavailable, limited or cleared. Use Save for durable server storage. Edits use revision checks. Save a copy if another editor saved first. Use a private browser profile on shared machines and close the tab after signing out.

### Check or repeat a job

In **Jobs**, choose **Review** on a queued item to go straight to its preflight. For a completed item choose **Prepare again**. This creates a separate copy of the archived program and checks it against the current position. It never inherits permission or resumes part of a previous run. A relative program may move to a different location. Inspect the new preview, work offset and travel before authorizing any action. Pinned placements still have to match.

To plan for later, open a finished job and select **Queue again**. A failed preflight leaves one queued copy. Correct the problem and choose **Preflight** on that copy.

### Inspect individual moves

Choose **Inspect moves** below the preview in Studio, a compiled file or a job review. Use the slider, arrow keys or a tap on a path. The blue circle marks the planned endpoint. Use **Center selected move** to inspect a small detail. Coordinates below the slider are relative to work zero. Axis rulers use bed coordinates. An arc may span several display segments on the same line.

![Inspecting one planned move in a simulated program](../screenshots/path-steps.png)

The slider follows only visible paths. It skips any moves omitted by sampling. It does not move the head or change job progress. Time, effective PWM and air requests are planned values. The controller may adjust output with speed. The inspector is hidden on an active job.

### Read the original program

Use **View G-code** in a file, saved Studio export or archived job. From a selected move or an error with a source line, open the matching line directly. Search for a literal word or command, move between matches or enter a line number. Comments and blank lines count. The viewer preserves the stored program even when preflight rejects a command.

![Read-only source inspection for the selected move](../screenshots/source-browser.png)

## Position on the bed or on material

**Design only** is available while a custom laser profile with known dimensions is disconnected and the server is online. Studio uses the profile size and assumes a lower-left drawing origin. Place parts, save the sheet and edit layer settings without connecting. The camera overlay, G-code review and framing still require a live reference. Connecting never moves the drawing. Verify the actual work origin and placement before generating any program.

Choose **Material size** before drawing to start with a measured sheet. Studio shows the outer edge and the inner margin. Click the dimensions below the canvas to adjust them, or **Fit material to view** to zoom. New shapes start at the center of the sheet. Save the project to keep the size and margin. Material thickness, feed and power are set separately in the process preset.

If a part extends over the margin, choose **Reposition drawing** to move the visible parts together. You can save the project while working on it. Bring the design inside the material before generating a job. Applying a position on the full machine bed removes the stored outline.

Use **Position** to move the selection or all visible objects as a single unit. Choose the machine bed or enter the material width and height in your project units. For material, the lower-left corner is at work zero. Nine anchors place the design along an edge, at a corner or in the center. Set a minimum margin on all four sides. The material itself must fit on the bed.

**Apply position** is a single undoable design edit. The preview uses the actual transformed contours, with the full image rectangle for a bitmap. It shows the lower-left work coordinates and object dimensions. Verify the generated toolpath before use. Placement does not move the head, account for clamps or compensate for kerf. A change to the work zero while the dialog is open requires a fresh preview.

### Align to the current head position

Try this in simulation. The crosshair marks the reported work position.

1. Select the objects together or leave the selection empty for all visible objects. Choose **Head** next to the zoom buttons. Check the step and speed, then use an arrow for a simulated move. Dragging the canvas pans the view. **Center view on head** only changes what you see.
2. Choose **Place design at head**. If the head is already in position, use **Position → Head** directly. Select a corner, an edge midpoint or the center of the selected bounds. The red crosshair shows where this point will sit. A saved material margin still applies.
3. Choose **Apply position**. Only the design moves. Undo restores the previous geometry. Setting work zero is a separate machine action and cannot be undone by editing the drawing. A new position or changed work zero invalidates an open alignment preview.
4. Check the generated bounds and the approach path before a [frame](#frame-the-workpiece).

**Back to design** or Escape leaves the controls. Opening the panel, changing the step, panning and choosing an alignment send no machine commands. The experimental USB path requires the session that owns the connection, a known reference, the normal local safety checks and separate confirmation for motion. Never use a preview to infer the state of a real machine.

### Fit a large design

Studio keeps the original size on import. Select an oversized drawing and choose **Shrink to fit material** or **Shrink to fit bed** under Objects. Check the original and new dimensions, preview and scale. Alternatively, open **Position**, enter the material size and margin and turn on **Shrink proportionally**. Apply with **Shrink and place**.

This scales the selection as one unit. Aspect ratios and process settings are preserved. Review the new dimensions of holes, lettering and clearances before use. Raster spacing and cutter compensation do not scale automatically. Fit one piece first, then arrange copies. **Undo** and **Redo** restore the selection, active layer and tool panel for each edit.

### Arrange copies

Use **Arrange copies** beside Duplicate in the object inspector, or choose **Position → Arrange copies**. Set the total number of pieces, including the original, and the gap. Leave **Columns** empty to fit each row automatically. Enter the width, height and margin under **Material** to work on a smaller sheet. **Fill area** chooses the largest supported count for this rectangular layout. A partial row follows the selected edge or center.

The preview uses actual transformed contour bounds, with the full rectangle for raster images. The project size limits also restrict the count. Check cut width, spacing, other visible objects and physical obstacles. The layout does not attempt irregular nesting or identify fixtures. Applying it makes one undoable edit. Each copy keeps the source layers, process overrides and its own group links. Inspect the newly generated path before any job.

## Frame the workpiece

Choose **Frame** next to **G-code**. The dashed outline and machine coordinates show the rectangle. Check the entire approach as well as the edges. Check the dimensions and stock, then confirm your presence. The server saves a queued job and checks it before any movement. Physical framing still requires the separate local approval. The job stays queued.

Keep the job page open. Once the controller confirms the frame is complete and idle, the browser requests a fresh check for this job. Review the outline size, peak commanded PWM, estimated time and preview, then confirm your presence again. The timer shows how long this check remains valid. No start is sent automatically.

A relative path may shift with the head. For a program that depends on the start position or a pinned placement, check that position and choose **Preflight** yourself. After a reload, disconnect, interruption or error, inspect the machine locally before requesting a fresh check.

The rectangle uses powered paths. When all output is zero, M4 feed paths define the outline without the rapid approach. Programs without either fall back to all travel. The full motion envelope remains subject to validation. **Settings → Frame workpiece** changes only the preview stroke brightness in this browser. Every machine frame uses zero laser output.

Use **Focus canvas** to hide the inspector and **Show properties** to bring it back. The top bar toggles sidebar labels on larger screens.

## Move a design to another profile

Open the project after selecting the new machine. Choose **Adapt a copy**. Check the target area, module, controller scale and feed ceiling. Choose a layer and assign replacements for its cut, engraving and object-specific settings. For USB the list only offers compatible presets explicitly saved for this profile. If the list is empty, create a personal preset in Materials first, or keep the zero-output defaults.

Review all layers before saving. The copy keeps the original geometry. A separate override stays separate even when its layer has a new preset. Unassigned settings reset to 0% power, one pass and air off. Recheck interval, travel, orientation and origin in Studio. The original project and any previously generated programs remain independent. Recreate material test grids on the new machine. Changing a file name does not convert an exported simulation program into a USB job.

## Objects and layers

**Move to layer → New layer at 0% power** puts selected images or vectors on an independent engraving layer. This option is available for a single type of artwork without individual process overrides. The editor keeps positions and groups. Pick the appropriate material or switch the vector layer to Cut.

For an older project with a mixed layer, choose **Separate images and paths**. Studio keeps the current operation on the original layer and moves only incompatible objects to a new layer with zero output. Objects with individual settings stay in place. Check layer order, effective values and preview before proceeding.

Grab a rectangle, ellipse or polygon inside the shape, even when it has no fill. Visible outlines and images have priority. If shapes are nested, tap the smaller one or use the object list. To draw a selection box starting inside a blank, hold Shift or turn on **Select multiple objects** first.

With the magnet on, drag until dashed lines mark matching edges or centers. The guide uses the visible geometry of a group and the measured sheet inset or the work area. The readout shows the change in X and Y in the current units. Release to place the design. **Undo** reverses the move. Check the clearance and the actual toolpath before making a job.

![Centering a circle on a rectangular blank by dragging in Studio](../screenshots/alignment-de.png)

Hold **Alt** or **Option** to move freely. For grid and manual guides only, clear **View and grid → Align edges and centers while dragging**. This preference stays in your browser and leaves the saved project unchanged.

- Drag an object to move it. Drag a corner to scale proportionally, or drag an edge to change a single dimension when the aspect lock is off. The opposite edge stays fixed. Drag the circular handle to rotate about the center. Hold Shift to step by 15°. The inspector also accepts numeric coordinates, dimensions, angles and mirror operations. The ellipse tool makes a circle at equal width and height.
- Click to place path nodes and finish or close the path. Text is outlined using the bundled font. Re-edit text to replace the outlines, or explicitly convert it to a path to edit individual points.
- Drag on empty space to enclose objects. Shift-click or enable **Select multiple objects** to add and remove items. Use the object list to select overlapping shapes. The hand tool and the middle mouse button pan. On touchscreens use two fingers to zoom and pan. **Fit selection** brings the handles back into view.
- A group moves, scales, rotates and mirrors as one unit. Selecting any member selects the visible members. Hidden layers are excluded. For multiple objects X and Y refer to the lower left of the visible selection, the size changes proportionally and the angle is a relative rotation. Use alignment buttons or distribute at least three independent items with equal gaps. Ungroup for individual edits.
- Layer and object arrows set manual order. Travel optimization may change order within a layer and within contours.
- Use Ctrl or Command with S, D, G or Z for save, duplicate, group or undo. Shift-G ungroups and Shift-Z redoes with the same modifier. Arrow keys nudge by 1 mm and Shift uses the grid step. Delete removes selection. Use Ctrl or Command with C, X and V to [copy, cut and paste](#reuse-artwork). Copies get new group identifiers. Hold Alt to drag without snapping. Escape cancels a drawn path or active drag. Each completed drag is a single undo step. History stores up to 40 edits in memory.
- Set units, grid, snap guides and project notes in **View and grid**. Guides take priority near a snap position. Changing the display to inches preserves physical dimensions.
- The work area uses work coordinates. The final validation adds the current work offset to test the machine envelope. The preview shows machine coordinates. Changing the origin invalidates approvals.

### Edit an outline

Select one vector and choose **Edit nodes**. For a primitive or text choose **Convert to path** first. This freezes the current outline as line segments, using the same ellipse subdivision as the compiler. Undo restores the original shape. Save a copy first if you need to keep editable text.

![Moving a point of a rotated and mirrored cut outline](../screenshots/nodes.png)

- Drag a point, type its work X and Y in the current units or choose **Relative coordinates** for percentages inside the local object box. Moving beyond an edge changes the box while keeping the other points in their original work positions. The square marks the stored start. The highlighted outgoing segment leads to the next point.
- Use the point arrows or enter a contour and point number. Arrow keys move the selected point, Shift uses the grid spacing and Alt uses 0.1 mm. Hold Alt while dragging to bypass snapping. Use the focus button below the canvas to zoom in. Only a subset of large contours' handles is drawn at once.
- Insert a midpoint on the outgoing segment, reverse the stored order or make the selected point the start of a closed contour. Delete keeps at least two points for an open path or three for a closed path. Opening a contour removes its final closing segment. Fill engraving requires closed contours.
- **Separate contour** creates a second object on the same layer and carries over its process settings. Check the fill preview again. A contour that previously defined a hole can now engrave independently. Undo reverses the separation.
- Choose **Done** to return to regular selection. Review processing direction, path order, material and the generated G-code before enqueuing a new job. These edits never rewrite an existing job.

### Cut openings before the outside edge

For a panel with openings, place the closed outlines on the same cut layer. Keep markings on an earlier engraving layer. Enable **Cut inner contours first** and generate the preview. Use **Cut order** to highlight the first opening, step through all contours and check the number of passes. Studio finishes every pass of an opening before its surrounding cut. Travel optimization may reorder contours of the same depth.

Check the highlighted paths for adequate clearance and consider how loose pieces will be supported. Studio compares centerlines at output precision. It cannot predict kerf or how a part will move. If two contours touch or cross, correct the drawing before sorting it. To plan open paths or mixed operations, put them on separate layers and review layer order manually.

### Work zero and bed limits

The Studio editor stores a design in work coordinates. The preview and backend validate machine positions. For a virtual 400 × 400 mm bed with work zero at machine X 80 and Y 50, you can draw from X −80 to 320 and Y −50 to 350 mm. The small triangle identifies the machine corner. The axis marker is the work origin. The rulers, guides, grid limits and optional calibrated camera share the same offset. A dashed planning grid means that current limits are unavailable.

![A shifted work zero with a simulated camera chart behind a centered rectangle](../screenshots/bed-offset.png)

Changing work zero keeps the design coordinates. Review the placement again. **Objects → Center on bed** moves the selected design objects together, without motion commands. Undo reverses this edit. Oversized selections require a resize before centering. The placement aid computes the bounds of the transformed geometry and uses the full image rectangle for a bitmap. The compiler checks the actual transformed paths, including travel. A frame warning alone cannot determine whether a job will pass. Changing the origin after a successful review invalidates it.

## Material workflow

Drag the layer power slider to preview a percentage and its requested PWM value. Release to apply, then use a single undo to return to the previous setting. Type in the percentage field for finer increments. Expand **Path options** for direction and travel optimization where supported.

### Start with a preset

1. Open **Materials** and search for a material such as `wood 4 mm`. Use the star to mark personal favorites. On a phone, use **Filters** for thickness, library, operation or machine compatibility. **Clear filters** restores the whole library.
2. Select **New drawing** next to a compatible, non-example preset. The new tab-local draft takes the preset name and a copy of the selected operation. The other process starts at zero PWM. Find previous drafts in **Projects**.
3. Draw a shape or import an asset. A prepared, empty raster layer receives the first image only. Each subsequent image starts on a separate layer with zero PWM. Check the effective settings and choose **Review job**. Save the project separately to keep it after closing the tab.

### Start with a drawing

In the development build, select a shape and choose **Cut** or **Engrave**. **Choose material → New material** creates a personal preset without leaving Studio. Enter a material, thickness and your process values. If you enable both processes, choose the active one before **Save and apply**. Switching processes recalls their independent settings.

### Keep the settings you already entered

1. Select the object. Set speed, power, passes and supported Air Assist directly in the selection panel. On a phone, open **Process**. Switch between **Cut** and **Engrave** to set each one separately.
2. Choose **Save preset**. Enter the material and thickness once. Leave the current operation selected or include both. Check the values and units for each operation. Mark **Favorite** for quick access.
3. **Save and apply** creates new library entries. Later changes on the layer leave those entries intact. Each new copy starts untested.

On a new drawing, a single matching favorite shows its values and an **Apply** button. If several fit, pick one from the list. Only your chosen operation changes. Machine compatibility, profile revision and artwork type restrict the choices. No favorite is applied automatically.

The selection panel shows how many objects inherit the layer settings. Edits there change the project copy. Open **Layer settings** for advanced options. Use **Object settings** for an individual exception. Images use raster engraving. For a border cut, draw a separate outline on a vector layer.

Adjusting a process only changes the working copy. To update a linked personal preset, choose **Update my preset**, compare the old and new values and confirm. The new revision starts untested. Earlier jobs and saved projects retain their copies. A preset from another revision, an example or a workshop preset cannot be updated here.

For a matched pair, use **Materials → New material**. Enter the material, thickness in millimeters, optional grade and supplier once. For example, enter *Wood* and *4 mm*. Activate Cut, Engrave or both. Supply independent speeds, units, powers, pass counts and optional Air Assist. There are no power or speed defaults in this form. Saving both produces two independent entries or neither if validation fails. A category and thickness alone do not describe the composition or qualify a process.

New entries default to **Personal** in the app. Only your account sees those library records. Choose **Workshop** to share with all accounts. Operators can edit and delete shared presets. Use **Duplicate** to share a copy and review its notes first. The star belongs to your account and never changes the preset revision. Filters and the layer picker distinguish personal and workshop copies of the same stock.

Personal records are stored on this server. Administrators with database or backup access can read them. Shared projects and jobs include the copied settings, preset name, material, grade, thickness, supplier and reference. Preset notes stay in the library. Exported collections include notes. Review the file before sharing it.

Use **Choose material** on a Studio layer to find the pair. Searching `wood 4mm` matches the specific thickness. Search and thickness filters work together. **Load both presets** starts checked on an untouched layer. With existing settings, **Apply cut** and **Apply engraving** change just the chosen process unless you check that box. Neither option combines two operations on the same pass. If your search finds no match, use **Create from search**. A query such as **Oak 4 mm cut** fills the material, thickness and process. Enter your own speed and power. For cutting after engraving use separate layers ordered accordingly. Stock identification, copied values and the library revision stay in the project. Changing or deleting a preset in the local library cannot silently change a saved project. Use **Reapply saved values** to pick up a newer recipe. With a single stock on visible objects, the review fills in the material label. Multiple stocks are flagged for operator review.

Use **New preset** for the full single-process form. Choose vector cut, line, fill or raster engraving. Record the machine/profile, protocol and module constraints. Use favorites, text search and process filters. Export saves the visible collection in groups of up to 100. With **Import**, review the selected entries and choose a destination. The app defaults to Personal, offers to keep favorites and resets incoming test claims. A conflicting batch is rejected as a whole. A locally tested status requires notes. This label is a user record.

Picking a preset copies its values to a layer. Use **Object settings** for an explicit exception, or return to layer settings. A local override takes precedence over future layer changes. **Save as preset** creates a personal entry. The compiler verifies every effective process against the current profile. A preset can never edit imported G-code.

### Compare a preset with earlier settings

After alpha.1, **Materials → Preset history** appears after editing a preset. Select a version to see the differences in units, process values, profile and notes. You can open a personal copy to try a variation or confirm a restore into the original entry. Both paths start untested. The version picker retains the last ten changes on this server. Workshop operators can read prior workshop notes. The application preserves your own stars, saved projects and job records.

Use either a single comma or a decimal point in the Studio process editor. For example, `4,2` and `4.2` both mean 4.2. Omit thousands separators. When an entry is invalid, follow the message to that field. Correct it or press **Esc** there to discard the unfinished input. Studio blocks saving and generating G-code until the visible values are valid.

### Check a changed machine

After alpha.1, a preset for a specific machine stores its profile version. **Profile changed · review settings** means the recipe needs a comparison against the current machine. Open **Edit**, check the module, power range, Air Assist and limits. Confirm the new version only when you have reviewed all values. The edited recipe starts untested. For existing projects, check each layer and object override. Generate a new file to use the current profile. A saved program never inherits a new power scale.

### Reuse a process from history

On the development branch after alpha.1, open a Studio job in **Jobs**. Under the preview, **Studio settings for this job** groups objects that inherited their layer settings. Objects with a local override have a separate row. Open **Save as new preset** on the desired row, choose a name and confirm the machine, stock and process. This creates a separate personal, untested recipe by default. A stored revision describes the source at the time of copying. Local overrides can differ from it. The original process, archived project and generated program stay unchanged.

The readout shows the requested speed, power, pass count and the configured PWM target. Raster settings give a ceiling. Pixel processing can command lower levels. The preview also reports the peak feed across all moves, including travel. A simulation rate next to wall time explains why an accelerated run can be shorter than its program estimate. No material recipe is inferred from imported machine code.

### Compare values and keep a new preset

Use the flask next to a compatible cut, line or fill preset in simulation. This copies the material, units and starting values into **Material test**. For a blank comparison use the button above the library. Set the cell size, spacing and starting position in mm.

- In speed and power mode, columns range from the starting power to the final power. In **Cutting passes**, each column adds one pass, up to 20. Both use rows for speed from bottom to top, in the chosen unit. A single column or row uses its starting value.
- Use **Review grid** to check the calculated values and bounds. A1 is at the lower left. Click a cell or use the arrow keys. **Download cell values** gives a CSV of all cells. Changes to the origin or machine invalidate the review.
- Select **Save cell as new preset** to name and save an independent, initially untested copy. A simulation cannot establish a material's physical suitability or the result of a cut.
- Use **Create test project** to open the full design in Studio with a separate override on each cell. Review the project before compiling and use the same preflight as any other program. The generator never starts a job.

## File support and boundaries

| Input | Treatment |
| --- | --- |
| Plain SVG | Shapes, planar paths, transforms and viewBox scaling. Convert text to outlines. No scripts, stylesheet attributes, external references, nested SVG, masks, rounded rects or linked objects. Review dimensions after import. |
| ASCII DXF | XY LINE, straight LWPOLYLINE, CIRCLE, ARC. Explicit drawing units for unitless files. No blocks, bulge segments or extrusions. |
| Single-frame PNG, JPEG, BMP | Bounded monochrome source with white transparency background, at most 900 × 900 stored pixels. Grayscale, threshold, Floyd–Steinberg dithering and inversion. The dedicated raster layer supports rotation, mirroring and scan direction. |
| OpenLaserPi JSON | Versioned projects with embedded geometry and pixel data, or collections of material presets. Use the corresponding library's Import action. |
| G-code, NC, GC | Immutable compiled programs. Use Files for preview and queueing. |
| PDF page (experimental) | Studio → Import design on a local file only. Choose the page and preview resolution, check the print appearance, dimensions and line spacing, then add a separate raster layer at zero power. |
| Application-native project files | Unsupported. Export simple SVG or vetted G-code first. |

Imported colors and stroke widths do not select a process. Every vector contour is a centerline. Curves are approximated as polylines. Fill uses even–odd intersections on closed contours. Visually inspect paths, units and feature sizes before approving even a simulation.

### Local PDF conversion

The browser loads [Mozilla PDF.js](https://mozilla.github.io/pdf.js/) from the installed application on demand. The original PDF stays in the browser. Saving or processing the project sends the selected grayscale image, dimensions and source name to OpenLaserPi. The Files library and the server import endpoint refuse PDFs. A selected page cannot be used as editable vectors or executable code.

Use simple, flat PDF artwork with outlined text. Maximum input is 4 MiB and 80 pages. The longest output edge is 256, 512, 768 or 1,000 pixels. Studio initially sets line spacing to at least 0.25 mm, increasing it for large pages to keep the longest output dimension at most 400 scan samples. The original page size remains unchanged. Document forms, reported actions and attachments, password prompts and annotated pages are rejected. The converter uses print intent. Fonts, optional layers, large images, color spaces and transparency may be missing or different. Always compare against the original. If anything is missing or conversion fails, export a compatible PNG yourself.
