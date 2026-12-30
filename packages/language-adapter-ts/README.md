# `@genoacms/language-adapter-ts`

The TypeScript implementation of GenoaCMS's `LanguageAdapter`: it wraps a component's body in an
entry function emitted from the component's header, checks the result, and compiles it into
something a consumer can run.

It is registered in `genoa.config` like any other adapter, and a component records the language it
is written in, so the CMS resolves this adapter from the component rather than from a global
setting.

## What it can build

| Platform | Build | Bound to its platform |
| :-- | :-- | :-- |
| `web-esmodule` | a JavaScript module that makes DOM nodes | yes |
| `wasm` | a WebAssembly module that imports nothing and returns bytes | no |

The body for `wasm` is compiled by AssemblyScript 0.28.21, see
[components for WebAssembly](https://github.com/GenoaCMS/genoacms/blob/main/packages/docs/src/routes/guide/wasm/%2Bpage.md).
The compiler is bundled into this package, so nothing of it has to be installed. Each build runs in a
process of its own, which takes about 230 MB of memory while it runs.

## What it does, and does not

It is handed the author's **body** and the component's **shape** — the parameters and the order a
consumer calls them in — and assembles the two itself. `assemble` is the one function behind all
three methods, so the signature an author reads, the source that is analyzed, and the source that is
compiled cannot drift apart.

`analyze` returns **diagnostics and nothing else**. It does not report what a component accepts: the
shape is authored in the registrar and passed in, so there is nothing to discover, and reporting
attributes would be reporting back what it had just been handed.

The diagnostics it returns today are those of assembly and compilation. The safety ruleset that will
fill this in arrives later; the seam exists so that it has somewhere to land.

:::note
An earlier version of this adapter **derived** attributes by reading parameter type annotations.
That is gone, and the removal fixed a live hazard rather than merely redundant work: re-derivation
produced fresh attributes on every publication, which had to be rematched to the stored ones by
parameter name to preserve each attribute's uid — and a composition node holds that uid, so a match that
failed detached every composition using the attribute, silently.
:::

## It is one of two implementations

The `LanguageAdapter` contract is also implemented by
[`@genoacms/language-adapter-liquid`](../language-adapter-liquid/README.md), for components written
as Liquid templates. An instance can have both, and each component records its language.

Adding a language is not a shim: an adapter is a complete static analyzer for that language — a
parser, the safety ruleset, and a compiler.
