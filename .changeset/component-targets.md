---
'@genoacms/internal': minor
'@genoacms/contracts': minor
'@genoacms/config': minor
'@genoacms/core': minor
'@genoacms/sdk': minor
'@genoacms/language-adapter-ts': minor
'@genoacms/language-adapter-liquid': minor
---

A dynamic component has targets: one body for each platform it is written for, all published together.

Breaking: publish every dynamic component again and build every composition again, because the SDK refuses a publication made before. A language adapter declares `platforms` in its descriptor, takes a `platform` in every method and answers `platformBound`. The agent tool `save_component_source` takes `target`. A body saved while its component is being published is no longer lost.
