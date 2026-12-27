---
'@genoacms/language-adapter-ts': patch
---

A component that compares something it was given, as in `passthrough.count !== 1`, can be published. The rule against writing to such a value (`SAST-11`) took every operator that ends in `=` for a write.
