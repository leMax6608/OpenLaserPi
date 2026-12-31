# Camera setup and limits

A camera is a delayed convenience view. Maintain independent local safeguards and in-person supervision. Keep cameras disabled until the relevant people have consented to capture. Everyone with read access to this server can request frames and see stored captures.

Preview the built-in chart to learn the camera controls without creating a source. The example uses a fixed generated picture and never opens a device. Saving an enabled chart as a camera is a separate choice. Watch the elapsed image age during live use. A visible picture can be old when capture or the connection is interrupted.

Choose **Cameras → Add camera**. Name a source, set its size and rate, and explicitly enable it. Loading the camera page, an enabled Overview preview, a calibration view or the Studio overlay requests authenticated JPEG frames. The browser stops polling while its tab is hidden. Background recording requires a separate choice. No device opens merely because OpenLaserPi boots.

| Provider | Requirements | Validation |
| --- | --- | --- |
| Simulation chart | Built-in checkerboard, marked SIM, four colored points | Tested UI, calibration, snapshots, GIF and storage. Excluded from physical camera availability. |
| USB | Linux V4L2 device such as `/dev/video0` and [FFmpeg](https://ffmpeg.org/ffmpeg-devices.html#video4linux2_002c-v4l2) with MJPEG support | Experimental, command construction tested. No physical capture. |
| Raspberry Pi | [rpicam-still](https://www.raspberrypi.com/documentation/accessories/camera-software.html#rpicam-still) with a camera index from 0 to 3 | Experimental, command construction tested. No Pi capture. |
| Network | HTTP(S) JPEG snapshot or multipart MJPEG. Only direct private LAN IPs, simple paths and optional port. No credentials in URLs, DNS, redirects or query parameters. TLS uses host trust. | HTTP and TLS tested with local JPEG and MJPEG peers. No real network camera tested. |

On Debian a USB camera may require `sudo apt install ffmpeg`. On Raspberry Pi OS check `rpicam-still --list-cameras` and install the camera tools appropriate to that OS release. With the laser isolated and the service idle, inspect ownership of the specific video devices. Grant the service only the necessary group access, commonly `sudo usermod -aG video openlaserpi`, then restart the idle service. Containers require explicit device mappings, matching group access and the desired capture binary. The default container has no device access or camera binaries. Keep network cameras on an isolated network with access controls. Plain HTTP frames lack transport protection.

### Network snapshots and multipart streams

Each request reads one outer JPEG with a maximum of 2 MiB including the multipart preamble (up to 8 KiB). The reader tracks [JPEG marker segments](https://www.w3.org/Graphics/JPEG/itu-t81.pdf) and does not treat an embedded thumbnail as the end of the image. It accepts split boundaries and progressive scans. Pillow decodes the complete image and re-encodes the preview without original metadata. Unsupported, oversized or incomplete images produce an unavailable status.

Use HTTPS with a certificate whose subject alternative names include the exact IP. OpenLaserPi never forwards a session cookie or application password. Each capture has a socket inactivity timeout and a four-second deadline, including response headers. A slow camera can delay the next source sharing the capture worker. Local tests use a private loopback HTTP server, an ephemeral test certificate and simulated images. They include bad certificate identity, redirects, short bodies and recovery of the next capture.

## Calibration

1. Fix the mount and set the exact lens, camera rotation, resolution and material plane. The correction control applies a first-order radial model using a 16 × 16 resampling mesh. It is manual. Check straight reference lines after applying it.
2. Select the correct machine profile and revision. Click the four bed corners on the corrected view in order, starting at top left, then top right, bottom right and bottom left. Alternatively use the corner selector and percentage fields. On the chart, select the centers of the four colored points.
3. Save and inspect **Aligned view**. Calibration uses a projective transform for a flat surface. The projected coordinates are scaled to the bed in Studio, which accounts for the known work offset. This requires the same profile revision and a live position reference.
4. Use **Camera overlay** and opacity in Studio. Compare independent marks near all edges and the center. Repeat after any camera movement, lens or work height change. Never derive travel limits, work origins or interlock state from the image.

## Checking registration after alpha.1

A calibrated view relates one fixed camera to a flat plane. Use a known, stationary reference grid at the material height. Do not generate marks with the laser for this check. A camera moved by hand, a different object height, a changed zoom or a replaced camera with the same resolution can invalidate the result without changing any reported setting.

1. Choose **Check alignment** in the administrator's camera panel. The server returns one rectified still. Confirm its time, camera and active profile. A new still discards the selected points.
2. Select 3–12 independent reference marks. Measure X and Y in **millimeters from the lower left of the bed** with Y increasing upward. The application uses this physical reference convention even if the work origin changes. Keep points spread across the image. Include several positions around the perimeter and one near the center, avoiding the four calibration points.
3. For each mark select its center on the image or enter its percentages from the upper left. Use **Detail · 4×** and the arrow buttons or arrow keys there to move one rectified image pixel. On the chart, select the four dark crosses clockwise from top left. The reference distances for these simulated marks are prefilled. The measured positions always start empty.
4. Choose **Calculate deviations**. Compare the signed X and Y offsets, largest distance, RMS distance and the nominal millimeters per rectified pixel. Inspect the point map and the largest deviation. Download the JSON if you want to keep the observations. The report includes opaque camera and profile identifiers, revisions, dimensions, timestamp, inputs and results. It excludes camera and account names, image data, tickets and addresses. Review the identifiers before sharing it.

![Manual comparison with the built-in chart, selected reference points and a detail view in German](../screenshots/camera-check-de.png)

The [perspective transform](https://pillow.readthedocs.io/en/stable/reference/ImageTransform.html#PIL.ImageTransform.PerspectiveTransform) maps output coordinates back to the corrected source. Rectified fractional coordinates `(u, v)` start at the upper left, with fractions relative to full dimensions, consistent with [Pillow's pixel boundaries](https://pillow.readthedocs.io/en/stable/handbook/concepts.html#coordinate-system). For bed dimensions `W, H` the estimated point is `(uW, (1 − v)H)`. An error is that point minus its measured reference. RMS is the square root of the mean of squared Euclidean distances. A result of zero applies only to the entered sample. It cannot certify placement, detection, or safe operation. Use independent checks and repeat calibration if they disagree.

### HTTP contract

Use authenticated same-origin JSON requests as in the [API guide](../api/http.md). All review operations require an administrator session. They have no machine-control side effects.

- Pass `?revision=N` with `GET /api/cameras/{id}/frame` and `POST /api/cameras/{id}/snapshot`. The revision is optional for older clients. Add `&overlay=true` to request a rectified frame. The response headers `X-OpenLaserPi-Frame`, `X-OpenLaserPi-Age` and `X-OpenLaserPi-Revision` give Unix seconds, age in milliseconds at response time and camera revision, respectively.
- `POST /api/cameras/{id}/freeze` with `{instance,profile,profileRevision,revision,purpose}` uses the service instance, active profile ID, active profile revision, camera revision and `corners` or `alignment`. The no-store JPEG response includes a private `X-OpenLaserPi-Review` ticket. Keep it in memory. Up to 24 observations remain valid for ten minutes. The review registry retains metadata, separate from the rolling live frame cache. No snapshot file is created.
- `POST /api/cameras/{id}/calibrate` with `{ticket,corners}` uses four normalized image pairs (`[u,v]`) on the unrectified view in clockwise order. It records the actual source resolution with the calibration. A saved change consumes the ticket and advances the camera revision. Normal camera edits can keep an unchanged calibration or clear it. Older physical calibrations without source dimensions must be repeated.
- `POST /api/cameras/{id}/alignment` with `{ticket,marks}` accepts a list of `{x,y,u,v}`. The response includes `marks`, `maximum` and `rms`. Duplicate points, points within 1% normalized distance of corners, or a set with no triangle covering at least 0.5% of the normalized surface are rejected. The checks apply separately to input and observed positions.
- Submitting rechecks the same credential, camera, selected profile, revisions, ticket purpose, expiry, original and processed dimensions against a current frame. The session, source or profile changing can require a new observation. A resolution mismatch hides the overlay and keeps the original preview available. Studio drops its selection when a source is reconfigured or removed.

## Resources and storage

A single dedicated worker thread runs capture and Pillow processing away from the command scheduler. Camera tools use fixed argument lists, deadlines and bounded output. The live view pulls separate stills, not high-rate video. Up to four configurations share the worker. Requested rates range from 0.2 to 4 FPS, with no minimum delivered rate. Start at 640 × 480 and one frame per second. Repeated camera startup and network delay can reduce throughput. Images are marked unavailable after a failure or stale timeout. Performance on a Pi is unverified.

Manual snapshots and optional job captures are private JPEG files in the server's captures directory. A configured before image is requested after operator authorization and before a second approval check. An after image is requested on a terminal job event. Failure to capture is independent of machine state. Timelapse samples at most 60 intervals, every 5–600 seconds. When idle, download a GIF of up to the first 60 images for one camera and job. Identical frames may merge. All sources share a rolling cap of 300 captures or 64 MiB. Oldest images expire first. Removing a source keeps existing captures until retention or administrator deletion. No video is sent over MQTT.
