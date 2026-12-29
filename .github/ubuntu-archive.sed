# Only the Ubuntu Azure mirror in a deb822 URIs field. Keep suites and signing keys.
s|^(URIs:[[:space:]]+)https?://azure\.archive\.ubuntu\.com/ubuntu/?([[:space:]]*)$|\1https://archive.ubuntu.com/ubuntu\2|
