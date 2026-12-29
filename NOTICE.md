# Third-party notices and scope of the MIT license

The [MIT license](LICENSE) applies to original OpenLaserPi code, documentation and artwork. Third-party components retain their existing copyright and terms. Packages include their own notices. Dependency and tool versions are recorded in [uv.lock](uv.lock), [deployment/requirements.txt](deployment/requirements.txt) and [frontend/pnpm-lock.yaml](frontend/pnpm-lock.yaml).

## Web and server distribution

- Inter font software (the browser variable font and the Studio outline font) is supplied under the SIL Open Font License 1.1. See [the full notice](backend/openlaserpi/projects/fonts/OFL.txt).
- React, React DOM and Scheduler are MIT licensed. Lucide icons are distributed under their ISC and MIT notices. The static server serves [these notices](frontend/public/third-party.txt) at /third-party.txt.
- uqr 0.1.3 (MIT) generates QR codes in the browser. See the [packaged notice](frontend/public/third-party.txt). jsQR 1.4.0 (Apache-2.0) is used only to test decoding.
- PDF.js (Copyright 2024 Mozilla Foundation) is Apache-2.0 licensed. The browser loads the unmodified library and worker on demand. See the [packaged license](frontend/public/third-party.txt).
- Server wheels are installed with the native installer or inside the container. Their license files remain in the distribution metadata. Runtime review for the initial alpha follows.

| Terms used or declared | Dependencies |
| --- | --- |
| MIT and MIT-0 | annotated-doc, annotated-types, anyio, cffi, FastAPI, fontTools, h11, pydantic, pydantic-core, typing-inspection |
| BSD variants | click, idna, psutil, pycparser, pyserial, Starlette, Uvicorn, websockets |
| Apache 2.0 | opentelemetry-api, python-multipart |
| Apache 2.0 or BSD-3-Clause | cryptography |
| EPL 2.0 or BSD-3-Clause | paho-mqtt |
| Python Software Foundation licenses | defusedxml, typing-extensions |
| MIT-CMU | Pillow |

Optional dependency packs contain upstream wheels with their package notices. The armhf build compiles cffi, Pillow and psutil using the corresponding sources pinned in [uv.lock](uv.lock), retaining their upstream licenses. These packs do not contain the Debian host filesystem, cross-build VM or a copy of Raspberry Pi OS. The optional [image recipe](docs/installation/image.md) downloads Raspberry Pi OS separately for local use.

The application uses no LightBurn binaries, project formats, assets or implementation code. GRBL is an external protocol target. The server distributes no controller firmware.

The optional CI guest test compiles the [Raspberry Pi Imager 2.1.0 customization generator](https://github.com/raspberrypi/rpi-imager/blob/59702384339f6096b9b84c98935384564a705fd1/src/customization_generator.cpp) and its dependencies from a hash-checked source archive. The test uses the upstream code only in a temporary build container. No part of the test executable or its output is in the image kit or Setup distribution.

## Desktop distribution

The setup utility includes Python and shared libraries with separate notices and corresponding source instructions. See [desktop licensing](installer/licenses/README.md). Development and CI tools are independently licensed and do not change the license of the original project. This inventory documents the reviewed versions. Recheck terms before redistributing a changed build.

## Optional test dependencies

The optional [protocol tests](docs/development/firmware.md) fetch [GRBL](https://github.com/gnea/grbl/blob/master/COPYING) and [simavr](https://github.com/buserror/simavr/blob/v1.8/COPYING) under their respective GPL terms. The fixture builds an emulator locally for the test. The upstream files, temporary executable and firmware are excluded from release archives.
