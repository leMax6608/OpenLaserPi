# Studio v1 exchange formats

Fetch the authenticated OpenAPI schema for exact request models. File names use the usual JSON extension. Documents are UTF-8. Unknown fields and non-finite numbers fail validation. IDs are local strings of up to 64 ASCII letters, digits, underscores or hyphens.

## Saving a project after alpha.1

The response envelope for one saved project includes `contentHash`, the SHA-256 digest of its stored JSON. Keep this value outside the design. To update that version send `PUT /api/projects/{id}?revision={revision}&base={contentHash}` with the project as the request body. Use the exact values from the same response. The optional `base` check lets clients detect a different document after a restore even if the revision number matches. A mismatch returns `409 conflict`. Studio keeps the local work detached and offers to create a copy on the next save. A fingerprint is not an editing permission.

## Drawing groups

POST `/api/studio/import?layers=true` with a file or GET `/api/studio/assets/{id}?layers=true`. For a supported drawing with several groups, the response adds optional `groups` metadata next to the ordinary normalized `paths`. A request for a saved design may also include `revision` from `GET /api/files`. A stale revision yields HTTP 409 and a removed source yields HTTP 404. The default response is unchanged. For example, `{"source":"svg","labels":["#24546A","#C14C32"],"indexes":[0,0,1]}` identifies the third path as the outline. Indexes refer to labels in first-seen order. A subpath appears once.

- Plain SVG uses the [inherited stroke or, if absent, fill](https://www.w3.org/TR/SVG2/painting.html). The importer handles common named colors, [three or six hexadecimal digits](https://www.w3.org/TR/css-color-4/#hex-notation) and comma-separated integer RGB. Grouping does not simulate a CSS renderer. It does not expand strokes, decide whether to fill a shape, or infer processing settings.
- ASCII DXF uses [entity layer code 8](https://help.autodesk.com/cloudhelp/2024/ENU/AutoCAD-DXF/files/GUID-3610039E-27D1-4E23-B6D3-7E60B22BB5BD.htm). Omitted layers use `0`. Simple labels start with an ASCII letter or digit and permit up to 47 further letters, digits, spaces, periods, underscores, parentheses, plus and minus signs.
- Unsupported paint and label values use the empty label. Check the contours under **Other**. The client never renders the source document. The existing external-reference, script and style checks still apply.
- At most 32 distinct labels are mapped. A `limit: true` result offers one object. The editor rejects drawings over 5,000 subpaths and checks the total project budget. Files opened as a batch keep the per-file workflow.
- Mapping lives only in the import dialog. Studio persists ordinary groups, layers, paths and copied material settings. A saved source asset stays unchanged. No file in this workflow is executable.

## Project

The optional `sheet` object stores the measured material rectangle in **millimetres**, even if `unit` is `in`. Example `{"width":260,"height":130,"margin":5}`. Width and height must be positive and at most 5,000. The non-negative margin defaults to zero and must be less than half of either dimension. The lower-left corner is at work zero. Omit the field for projects that use the full bed.

An unfinished design may be saved outside the sheet. The compiler checks the sheet against the current machine envelope and the visible paths against its usable interior, including rounded coordinates and all image corners. The initial approach may begin outside the sheet with output disabled. Sheet changes invalidate the design review. Generated library files and archived jobs retain the extra sheet constraint. Preflight checks it again with the live offset, including on repeats. Standalone G-code does not carry this project field. No software check can sense the physical stock, clamps or available clearance.

A project includes a version, name, machineId, unit, grid in mm, snap flag, guides, notes, layers and objects. The unit is a display preference. Project coordinates are always mm. Every object references one layer. Layers have separate cut and engrave processes and a selector called process. IDs must be unique within each list. The service accepts up to 64 layers, 1,000 objects, 80 guides, 80,000 vector points and 2,400,000 base64 characters across images per document, subject to the 5 MiB JSON body cap.

```json
{
  "version": 1,
  "name": "Frame",
  "machineId": "simulator",
  "layers": [{
    "id": "l1", "name": "Outline", "process": "cut",
    "cut": {"operation":"cut","speed":600,"power":0},
    "engrave": {"operation":"line","speed":1200,"power":0}
  }],
  "objects": [{
    "id": "s1", "name": "Border", "kind": "rect", "layer":"l1",
    "x":10, "y":12, "width":50, "height":30
  }]
}
```

Local point pairs use the unit square, Y up. Mirror about local axes before scaling and rotating around the center. Add the center of the unrotated box (x + width/2, y + height/2). Angles are degrees counterclockwise. Paths and outlined text store point arrays in paths. A closed contour repeats its first vertex. Image objects have cols, rows and base64 pixels in their image property. Grayscale bytes run left to right, top to bottom. The dark end of the range maps to the requested maximum PWM. Width and height divided by interval round up to the number of columns and rows. The processed size is capped at 220,000 pixels. Group IDs affect linked editing only.

GET and POST `/api/projects` list summaries or store a document. GET and PUT `/api/projects/{id}` read an entry or replace its data. PUT and DELETE require the current revision as a query parameter. Delete via `/api/studio/projects/{id}`. The entry wrapper supplies owner, revision and update time outside the portable document. A project can be stored while incompatible with the active machine.

### Project gallery

Use the authenticated `GET /api/projects` listing for IDs, revisions, names, timestamps, profile binding and layer and object counts. The server reads a consistent SQLite snapshot in a worker and keeps only the encoded summaries of up to 500 projects in memory. Creation, replacement, deletion and restoration invalidate this list. An edit during an existing request can still return the earlier snapshot to that caller. Clients refresh on catalog changes.

`GET /api/projects/{id}/thumbnail?revision={revision}` requires read access. Expect a private, non-cacheable 216 × 144 RGB PNG for a matching revision. A stale revision yields HTTP 409, a deleted project 404 and no drawable art 204. The server checks authorization and revision again after rendering. One preview runs at a time. No thumbnail is saved to disk. The browser requests images lazily for at most 12 visible records per page.

The drawing fits the transformed bounding boxes of visible objects. Rectangles, polylines, text outlines and approximated ellipses use engraving or cutting colors. Embedded images use their grayscale pixels, mirrored and rotated as in Studio. An upper bound of eight million expanded raster samples prevents excessive repeated tiles. An over-budget preview also returns 204. This representation omits travel, process passes, the material sheet and machine position. Use `POST /api/studio/preview` to review the toolpath.

### QR artwork

Studio saves a QR code as an ordinary version 1 `image` shape. The `source` marker `OpenLaserPi QR v1` and plain `text` allow the editor to rebuild it. Trimmed content is limited to 120 UTF-8 bytes. Treat these fields as untrusted project data. The compiler always uses the stored grayscale raster. It never follows links or interprets the text as commands.

The editor selects error correction M and includes four blank modules on each side. It samples to `ceil(side_mm / line_interval_mm)` square pixels with a minimum of two samples per module and at most 469 samples per side. Inversion and a zero threshold in threshold mode prevent insertion. The normal image, geometry, process and preflight checks apply. Later changes to the raster settings, scaling or reflection can reduce readability. Reopening the QR tool and applying the change rebuilds a square, unmirrored raster at the current center and rotation.

### Lettering for a set of signs

`POST /api/studio/labels` requires an operator session or equivalent scope. Send `{"lines":["Mara","Jörg","Éva","Lina"]}`. The response is an ordered JSON array, one object per name with `paths` in the same normalized local coordinates as a project text object and a positive width-to-height `ratio`. No font files, external references or executable content are accepted. The server uses the same local font as `/studio/text`. There is no project, file or job write.

The batch accepts 1–12 nonblank strings, up to 120 characters each and 480 in total. The complete result has a budget of 80,000 vector points. Unsupported glyphs report `font` with a one-based line number. No partial result is returned. The browser maps each name to an editable text object and groups it with the frame and any circular holes. It places all lettering on a new engraving layer before existing cuts, then appends one cut layer with `insideFirst` enabled. No sign-specific metadata is needed to read the project.

### Editable contours

A path stores one or more polylines. Each point is a fraction of the unrotated width and height in local XY. A closing point repeats the first pair exactly. The editor displays those two entries as one point and updates them together. For work-plane edits it reverses the rotation and mirror transform, changes the selected point and fits the box to the new local extents. It transforms the new center using the previous transform before normalizing the coordinates of **all** contours. This preserves untouched vertices without storing an additional pivot. A collinear path retains a nonzero frame and its vertices remain collinear. Editing individual points does not change processing settings or the source asset.

### Nested cut order

Set `insideFirst: true` on a layer using `process: "cut"` to complete all passes of the deepest contours first. The default is false. This setting is dormant when engraving. Each visible participating object must resolve to a vector cut with closed, simple paths. The server checks transformed centerlines after rounding to the four decimal places used in the program. Touching, collapsed, overlapping, intersecting or self-crossing edges invalidate automatic ordering. No kerf, clearance or stock support is inferred. Other layers keep their explicit order.

Contours at equal nesting depth follow object and path order unless the layer requests travel optimization. That option chooses the nearest start point only within a depth. The starting vertex and assigned direction are preserved. The compiler allows at most 2,000 sorted contours per program and 80,000 vertices per sorted layer. A shared limit of 2,000,000 comparison units bounds expensive requests.

`POST /api/studio/preview` includes an ordered `cutSequence` array for participating contours. Each entry has `layer` and `object` IDs, the one-based source `contour`, zero-based `depth`, effective `passes` and the inclusive one-based executable block range `first` through `last`. Comments do not count as blocks. The range includes the approach and all passes. Use the complete program when a sampled preview skips a path. Changing this option requires a new review. Existing jobs and imported G-code are unchanged.

### Machine binding in alpha.2

In a new design, copy `machineId` from `machine.profileId` and set `machineBinding` to the pair `{"revision": machine.revision, "profileDigest": machine.profileDigest}` from the same authenticated status snapshot. The binding is optional for storage. Old unbound simulator designs can still run in simulation. Compiling a USB design requires a current binding. The compiler checks the ID, revision and complete profile digest, including when a restored profile happens to reuse a revision. The binding is public comparison data and conveys no permissions.

**Adapt a copy** uses a new project ID. The editor rebuilds both processes of every layer, even hidden layers, and keeps object overrides distinct. Replacements are copies of explicitly chosen, compatible preset revisions. Each replacement must have the original operation type. Unassigned processes start at zero requested PWM, air off and one pass. A copied test pattern cannot reproduce a calibration series. Generate a fresh test on the target profile.

New supervised programs carry `; OLP-TARGET v1` followed by a digest of the local setup binding. When the USB export header is present, missing, duplicate or incompatible target markers veto preflight, including on re-upload. Comments never grant permission, cannot prevent file editing and are never forwarded to the controller. Inputs from other G-code tools still require their own full preflight. The program may be reviewed for a new work offset on the same setup. Changing that offset invalidates prior approvals. Changing the setup or machine profile requires regenerating the program.

## Recipes

See the [example collection](../../profiles/materials/examples.json). Each recipe stores version 1, name, category, thickness in mm and settings. Variant, description, supplier, notes, source, status and favorite are metadata. An operation is cut, line, fill or raster. Speed uses mm/min by default or mm/s (multiplied by 60). Power uses 0–100 percent, rounded half up to the simulated controller's maximum. PWM represents a command. No optical output is inferred. Additional fields include passes (1–20), air, interval in mm, direction, optimize, mode, threshold, invert and optional profileId, protocol and module constraints.

GET/POST `/api/materials`, PUT `/api/materials/{id}` and DELETE `/api/studio/materials/{id}` use the same revision rules as projects. POST `/api/materials/import` accepts a collection with version 1 and 1–100 presets. The server holds up to 500 material presets in total. The same atomic collection endpoint saves a material pair. The library stores separate rows for each process. Filtering a stock uses category, variant, numeric thickness and supplier. Multiple presets can have the same display name.

A preset with `personal: true` is visible and mutable through the library only by its owner. Legacy v1 records that omit this field remain shared. API clients should set this boolean explicitly when creating a record. Editing visibility in place returns `materialScope`. POST a copy instead. Exported JSON preserves all recipe fields, including notes, the visibility flag and the current account's star.

`POST /api/materials/inspect` takes the same collection as the import endpoint. It checks every entry against known profile limits, returns personal copies with external test claims reset and saves nothing. After review, submit the selection with the chosen scope to `POST /api/materials/import`. The server validates the batch again. The import operation honors each explicit scope. The browser always offers personal as the initial destination.

`PUT /api/materials/{id}/favorite` accepts `{"favorite": true}` or `{"favorite": false}`. This operator action only changes the current user's star. It preserves the revision, update time and test status. Omit `favorite` on normal edits to leave that account's star unchanged. Migration 6 copies each old star to existing accounts once. New accounts start without stars.

A project process may contain `stock` with the source preset `id` and `revision`, `category`, `variant`, `thickness` and `supplier`. The project keeps its original copied values. These labels support traceability only. The compiler never dereferences a material ID for settings. Saving a new library preset strips this optional reference. Library recipes cannot contain a nested project stock record. Untested drafts for profiles with missing limits are allowed subject to all known constraints. Compiling still requires known feed and power ceilings and the normal machine policy.

### Material versions after alpha.1

The operator role is required for history and restoration. Workshop versions are visible to operators and administrators. Only the owner can access a personal record through this API, including its previous versions. A missing or hidden entry returns HTTP 404. Removing a record also removes its retained versions. Existing project and job snapshots remain independent.

- `GET /api/materials/{id}/history` returns `current`, the visible record including the caller's star, and `previous`, up to ten prior `{revision,updated,data}` values, newest first. Historical entries have `favorite:false`. Stars are per-account metadata, excluded from editing history.
- `POST /api/materials/{id}/restore` accepts for example `{"revision":3,"source":1,"confirm":true}`. This operation validates the stored digest and recipe, current visibility, profile revision and parameter limits. The selected values are saved as **untested**, under the same ID at a new revision. Ownership, visibility, everyone's stars and existing projects stay unchanged. Another edit or machine profile change can invalidate this request. Reload and review after a conflict.
- To keep the current record, create a new entry from prior values instead. The editor defaults these copies to personal, untested and unstarred. Rebind the machine explicitly if the earlier profile changed. Exports contain the selected recipe in collection format, with notes and supplier details. Review them before sharing.

Migration 008 preserves previously stored profile revisions and adds the first material snapshot on the next edit. Before this migration, changes cannot be reconstructed. Treat notes as retained until their versions expire or the record is deleted. Older backups may contain them.

### Profile version checks after alpha.1

The optional `profileRevision` field in a process is a positive integer associated with a specific `profileId`. A generic process has neither a target ID nor a revision. The library stores the reviewed revision. Equipment-specific records from older clients without a revision are treated as targeting version 1. Readers on alpha.1 predate this optional field. Upgrade before importing newer collections or projects.

An edit or restore of a custom profile advances its revision, even if its values later match an older configuration. A stale preset can still be inspected and exported. Selection, import and compilation against the newer revision require a fresh review. Check the current module, scale, feed limit and capabilities before explicitly updating the binding. Enforced limitations still apply after confirmation. Every visible object is checked, including local overrides. Use a new preview and output after changing a binding. Existing G-code remains byte-for-byte unchanged. New Studio output records both profile ID and revision. Re-queueing old output against an identical copy or restored revision fails instead of silently adopting the other profile.

The editor and compiler use decimal half-up rounding of `percent × controller maximum / 100`. For raster engraving, the reported setting is an upper bound. Always use the backend-generated preview for approval. Changing a user interface label, storing test notes or confirming a revision cannot authorize equipment.

## Preparation

POST a multipart file to `/api/studio/import`, optionally with unit (mm or in) for unitless DXF. POST a project to `/api/studio/preview` and an object containing `project`, the resulting `review` and optional `material` to `/api/studio/generate`. USB generation requires the current review. The latter stores the design and machine profile as source metadata next to a new content-addressed program. Neither endpoint enqueues or starts it. POST `/api/studio/pattern` returns a project and preview. It uses the same compiler and envelope validation. The editor uses `/api/studio/text` for outlines and `/api/studio/pixels` for authenticated PNG previews.

To prepare an unchanged drawing again, send `reuse: true` with the current review to `/api/studio/generate`. The server compiles the design again. It can return an unmodified, first-revision program of the same operator if the compiled bytes, original design, folder and source metadata match. Both stored hashes are verified. Renaming or moving that file excludes it. The default is a separate file.

The material test response lists project objects by increasing work Y, then X. The first object is A1 at the lower left. Lettered columns change power or pass count. Numbered rows change speed in the submitted unit. Each object's override contains its actual process. The review is read-only. Creating a preset, saving a project, generating a program and queueing a job are independent requests. The browser builds the cell CSV with numeric fields, generated coordinates and identifiers, and fixed enum values. It includes no operator-supplied free text.

## Archived designs

Each generated program references an immutable, complete project including layer overrides and assets. The active machine profile is captured with it. Files with the same design share a SHA-256 reference. Editable project saves are independent. Changing a preset, deleting the project or removing the original program cannot alter the design retained by a queued or historical job.

- `GET /api/jobs/{id}?includeDesign=false` omits embedded design data. `design_hash` identifies a snapshot, or is null for uploaded G-code. The full response still includes `metadata.source.design` for Studio jobs.
- `GET /api/jobs/{id}/design` returns the exact archived JSON bytes as an attachment after checking their SHA-256 against `design_hash`. Hash the raw response bytes before parsing. Reserializing may change whitespace and escaping.
- Use **Jobs → Original design** to export the snapshot. **Edit a copy** creates a new project with this source. Saving new G-code creates a separate file and requires a fresh review and job preflight. Existing machine instructions stay immutable.

### Process summary after alpha.1

`GET /api/jobs/{id}/processes?offset=0&limit=6` requires read access and validates the archived design hash. It returns `items`, `total`, `offset`, `limit` and the archived controller power `ceiling`. Offset is 0–1,000. Page size is 1–20. Each item reports `layer`, `object` (null for inherited settings), object `count`, the copied `settings` and rounded target `pwm` on that scale. Object overrides appear separately. Hidden and empty layers are omitted. Rows summarize preparation choices independently of path order, emitted pixel values or execution progress. A missing design returns 404. Preset deletion or edits cannot change the response. The job metadata field `simulationRate` records the virtual clock multiplier at start for new simulated runs.

## Consistent previews

Studio sends the complete `review` object from the preview response when saving G-code. It includes `instance` for the running service, the machine `epoch`, a SHA-256 of the normalized `design` and the expected `program` digest. A material label can be supplied separately. A modified design or different program returns HTTP 409. A changed origin, profile, pose or server invalidates the review even when the program would have the same bytes. Discard the old preview and calculate it again. The server rechecks state after compilation and again at file commit.

Programmatic clients may submit a project directly to `/api/studio/generate` without a prior review. The server still recompiles and validates every project and returns a fresh preview with the saved file. To enqueue the displayed version, send `preview` in the job request with `instance`, `epoch` and the saved file's `revision`. These are consistency checks only. Every job needs independent preflight and operator authorization at execution time.
