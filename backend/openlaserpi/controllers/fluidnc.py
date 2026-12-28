from openlaserpi.controllers.grbl import Grbl


class FluidNC(Grbl):
    """Read-only serial subset. Does not read network configuration."""

    family = "fluidnc"
    max_axes = 6
    queries = (b"$I\n", b"$G\n")

    def identify(self, lines: list[str]) -> bool:
        return any("FluidNC" in s and s.startswith(("[VER:", "[MSG:", "[FIRMWARE:")) for s in lines)
