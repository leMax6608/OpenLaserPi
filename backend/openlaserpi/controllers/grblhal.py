from openlaserpi.controllers.grbl import Grbl


class GrblHAL(Grbl):
    """Require the explicit family record in the extended read-only build report."""

    family = "grblhal"
    max_axes = 8
    queries = (b"$I+\n", b"$G\n")

    def identify(self, lines: list[str]) -> bool:
        return "[FIRMWARE:grblHAL]" in lines
