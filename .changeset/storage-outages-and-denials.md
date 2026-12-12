---
'@genoacms/core': minor
---

A storage outage is no longer read as absence (RFC-0056). Authorization manifests, stored agents, the key registry, component headers and publication pointers treat only a missing object as absent; any other storage error propagates instead of creating empty manifests or minting new keys. During an outage, sign-in and grants fall back to the roles declared in the configuration and the strictest security policy. A permission denial answers 403 everywhere.

Breaking: `publishComponentRemote` now throws `PermissionDeniedError` for a principal without `components:modify` instead of answering a failed result (PUB-6).
