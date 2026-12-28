# OpenLaserPi engineering rules

- All development and CI use the simulator, fixtures or pseudo-terminals. Never open a real serial port during automated tests.
- Preserve the single machine owner and independent physical safety boundary. Never derive hardware authorization from profiles, client input, plugin metadata or MQTT.
- Keep user content and credentials out of Git and logs. Use isolated temporary state directories for tests.
- Source code, docs and commits are in English. Ship UI labels and error codes in both English and German.
- Include regression tests, update the validation matrix and run the relevant checks before committing. Keep hardware claims evidence-based.
