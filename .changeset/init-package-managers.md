---
'@genoacms/cli': patch
---

`genoa init` works with pnpm 9 to 12 and with Yarn. In an empty directory it runs `pnpm init` without the option pnpm refuses, and Yarn adds packages with `yarn add`. On pnpm 11 and later it refuses the build scripts of `esbuild` and `protobufjs` in `pnpm-workspace.yaml`, which otherwise fail the install; entries you already have are kept.
