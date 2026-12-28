"""Run in the offline workshop container without access to any camera device."""

from unittest.mock import patch

from openlaserpi.cameras import imaging
from openlaserpi.cameras.schema import Calibration, Camera


def run() -> None:
    config = Camera(
        name="Synthetic",
        provider="usb",
        source="/dev/video999",
        width=320,
        height=240,
        rotation=90,
        lens=0.1,
        enabled=True,
        calibration=Calibration(
            corners=((0.1, 0.1), (0.85, 0.08), (0.96, 0.95), (0.02, 0.91)), inputSize=(320, 240)
        ),
    )
    args = imaging.command(config)
    assert args[:5] == ["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error"]
    assert args[5:11] == ["-f", "video4linux2", "-video_size", "320x240", "-i", "/dev/video999"]
    # Deliberately replace every source argument. Only the shipped output options
    # and subprocess reader run unchanged. No file, device or network input.
    argv = args[:5] + ["-f", "lavfi", "-i", "testsrc2=size=320x240:rate=1"] + args[11:]
    assert argv[-1] == "pipe:1" and not any("/dev/" in word for word in argv)
    with patch.object(imaging, "command", return_value=argv):
        frame = imaging.capture(config)
    assert frame.input_size == (320, 240)
    assert frame.rectified and frame.rectified != frame.jpeg
    for data in [frame.jpeg, frame.rectified]:
        image = imaging.image(data)
        assert (
            image.size == (240, 320) and len(set(image.resize((20, 20)).get_flattened_data())) > 24
        )
    print(
        "Verified offline FFmpeg generated source, JPEG pipe, rotation, lens correction and overlay.",
        flush=True,
    )


if __name__ == "__main__":
    run()
