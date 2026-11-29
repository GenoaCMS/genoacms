---
'@genoacms/core': minor
---

Core records who changed what, each sign-in and sign-out, and each denied operation as a signed activity entry through the configured logging provider. Recording never blocks the operation: when the provider fails or takes longer than 3 s, the entry is left unrecorded and the reason is written to stderr.
