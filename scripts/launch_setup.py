"""Launch the desktop utility from a development checkout."""

import sys

from package_server import ROOT, package

sys.path.insert(0, str(ROOT / "installer"))

from desktop.main import main  # noqa: E402

if __name__ == "__main__":
    package(ROOT / "artifacts")
    raise SystemExit(main())
