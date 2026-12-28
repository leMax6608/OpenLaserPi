from openlaserpi.controllers.grbl import Grbl


class GrblHAL(Grbl):
    """GRBL-compatible diagnostic subset. Extensions stay disabled."""

    family = "grblhal"
    max_axes = 8

    def identify(self, lines: list[str]) -> bool:
        return any(s.startswith("[FIRMWARE:grblHAL") for s in lines)
