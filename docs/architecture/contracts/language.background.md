---
type: background
---

# The language contract: background

Why [`language.md`](language.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-27

**The adapter says whether a build is bound to its platform (LANGUAGE-2).**

```ts
{ executableCode, platformBound: false, diagnostics: [] }
```

*Why:* U-28. Core has to know that a DOM component cannot stand in a composition a game shows (COMPONENTS.COMPOSITION-25). A list of platforms in core
would know the web and `wasm`, and be wrong about the next one. The adapter made the build, so it knows.
*Cost:* core believes the adapter. One that says `false` of a build that needs a browser is found out by the consumer.

### D-28

**Everything an adapter answers is for one platform (LANGUAGE-1).**
*Why:* a body for `wasm` has another signature than one for the web, and other mistakes. Asked without the platform, the adapter would show the author a
`dom` that is not there.
*Cost:* every language adapter changes, one of another author too.

### D-29

**The descriptor declares the platforms (LANGUAGE-1).**

```ts
export default defineLanguageAdapter({ language: 'typescript', platforms: ['web-esmodule'], runtime, validate })
```

*Why:* creating a component asks for its targets, and constructing an adapter to answer that loads its compiler, which takes seconds in a
new container. The language stands in the descriptor for the same reason (CONFIG.D-28).
*Cost:* the descriptor and the runtime can disagree. Publishing then fails with what the runtime says about that platform.

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-28 | 2026-12-27, issue #70: a build carries a flag, set by the adapter, that says whether it is bound to its platform, so that nothing in core is about the web. | D-27; LANGUAGE-2 |
