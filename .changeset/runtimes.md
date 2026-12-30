---
'@genoacms/sdk': minor
'@genoacms/svelte': minor
'@genoacms/react': minor
'@genoacms/vue': minor
---

A site can show components that were built for another platform than the browser's own. It says how with `runtimes`: a function beside a record of components, or a component of its framework, as in `svelte(components, { runtimes: { wasm: PixelCanvas } })`. `runWasm`, from `@genoacms/sdk/wasm`, runs a `wasm` build and everything below it, and answers its bytes. A site that registers no runtime behaves as before.

A node gets the build for the same platform as the component above it, and a verifier takes the build for the first of its `platforms` that a publication has, no longer the first in the publication's own order.
