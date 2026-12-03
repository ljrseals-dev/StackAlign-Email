# Cryptography package boundary

OpenPGP.js is included as a dependency, but key lifecycle, MIME integration,
S/MIME certificate validation, WKD/HKP discovery, and secure worker isolation
are not yet implemented. Do not treat the presence of the dependency as a
completed encryption feature.
