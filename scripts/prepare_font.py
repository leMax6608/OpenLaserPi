"""Produce a local, fixed-weight outline font from the pinned frontend package.

Run with uv run --with brotli scripts/prepare_font.py after pnpm install.
No user uploaded or system font is ever loaded.
"""

from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parents[1]
src = ROOT / "frontend/node_modules/@fontsource-variable/inter"
dest = ROOT / "backend/openlaserpi/projects/fonts"
dest.mkdir(exist_ok=True, parents=True)
font = TTFont(src / "files/inter-latin-wght-normal.woff2", recalcTimestamp=False)
instance = instantiateVariableFont(font, {"wght": 500}, inplace=True)
instance.flavor = None
for record in instance["name"].names:
    names = {
        1: "OLP Outline",
        2: "Regular",
        3: "OLP Outline 1.0",
        4: "OLP Outline Regular",
        6: "OLPOutline-Regular",
        16: "OLP Outline",
        17: "Regular",
    }
    if record.nameID in names:
        record.string = names[record.nameID].encode(record.getEncoding())
instance.save(dest / "outline.ttf")
(dest / "OFL.txt").write_text(
    "\n".join(line.rstrip() for line in (src / "LICENSE").read_text().splitlines()).strip() + "\n"
)
