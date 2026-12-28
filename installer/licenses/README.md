# OpenLaserPi Setup · redistribution information

Original application code is MIT. OpenLaserPi Setup uses Qt, PySide6 Essentials and Shiboken6 6.12.1 under GNU LGPL version 3. Paramiko and python-zeroconf use LGPL 2.1 terms. The setup utility includes unmodified upstream libraries. Qt is loaded dynamically. The application does not restrict debugging, replacement, modification or reverse engineering as permitted by the applicable library licenses. The software is supplied without warranty.

See LGPL-3.0-only.txt and GPL-3.0-only.txt in this directory. The corresponding LGPL 2.1 texts and the Python runtime and package notices are included in the desktop build. PyInstaller's bootloader is used under its published distribution exception. See the included PyInstaller terms.

The exact library sources and SHA-256 values are in sources.json. The matching OpenLaserPi Setup third-party source archive is distributed alongside the desktop files on the [release page](https://github.com/leMax6608/OpenLaserPi/releases). Build the same archive with `python scripts/setup_sources.py` from the release source. Additional library notices are embedded in their upstream source distributions. See [Qt source](https://download.qt.io/official_releases/qt/6.12/6.12.1/submodules/) and [PySide source](https://download.qt.io/official_releases/QtForPython/pyside6/PySide6-6.12.1-src/).

## Rebuilding or replacing a library

Use the repository's [desktop build instructions](https://github.com/leMax6608/OpenLaserPi/blob/main/docs/installation/setup.md) for your platform. You may run the source directly using a compatible Python environment, substitute a modified ABI-compatible library and rebuild the package. Update the environment or local wheel references in pyproject.toml and regenerate uv.lock for modified components. Use the same architecture as the installed runtime. On Windows the PyInstaller directory contains _internal/PySide6. On macOS inspect OpenLaserPi Setup.app/Contents/Frameworks. macOS may require re-signing a modified application locally. No developer identity is required to run the Python source. Keep all notices and provide corresponding source when you redistribute.
