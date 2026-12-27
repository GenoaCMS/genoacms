---
'@genoacms/language-adapter-ts': minor
'@genoacms/core': patch
---

A component in TypeScript can also be built for `wasm`: a WebAssembly module that imports nothing and returns bytes, which any program can run. The compiler is bundled into the package.

For the web, getters, setters, constructors, computed defaults and field values now spend the limits of a component, and a body that closes the function it stands in is refused. Such a component cannot be published again until it is corrected.
