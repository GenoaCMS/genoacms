---
type: background
---

# WebAssembly target: background

Why [`wasm.md`](wasm.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-1

**WebAssembly is a target of the TypeScript adapter, compiled by AssemblyScript (SOURCE-1, SOURCE-2).**
*Why:* U-1. AssemblyScript is a package of plain JavaScript, so the CMS needs no compiler of another language in its container. An author
keeps the syntax and the editor they know. A language of our own would be a compiler to maintain.
*Cost:* it looks like TypeScript and is not: no closures, no unions, no `try`. The compiler's messages say so, one at a time.
AssemblyScript is below 1.0, so its version is pinned, and raising it changes the bytes of later builds.

### D-2

**A component returns bytes, and gets its children as bytes (MODULE-1, MODULE-2).**

```ts
children: Uint8Array[]   // what each child returned, in the order of the slot
```

*Why:* U-2. Nesting is what a composition is, so slots cannot wait. A module cannot hold a DOM node, and any richer type would have to fit
every program. Children run first on the web too (SDK.RENDER-1), so the rule is the same.
*Cost:* a parent has to know the format of its children, and the CMS cannot check that they agree. A child's result is copied into its
parent.

### D-3

**A module imports nothing (MODULE-4).**
*Why:* a consumer then has nothing to provide and nothing to get wrong, the module can reach nothing, and it runs the same everywhere. What it needs
to know comes in `passthrough`. The security rules ask for a language that is safe with memory. AssemblyScript has functions that are not, and the module is what
keeps them in: they reach its own memory, never the counters nor the consumer.
*Cost:* no `console.log`, not even for looking for a mistake. AssemblyScript turns `Math.random()` and `Date.now()` into imports, so both are refused
(S-1).

### D-4

**The limits are built into the module (MODULE-3).**
*Why:* they are signed with it, as for the web, and hold in a small runtime that cannot count instructions itself.
*Cost:* the count is of the author's loops and calls. A function of the standard library that runs long, such as sorting a large array, counts as nothing, so a
body that calls one in a loop can hold a consumer for minutes. A component for the web can do the same. Who may write code is trusted that far (U-5, S-2). A
program that cannot wait sets a time limit of its own.

### D-5

**How a module is called names no language (MODULE-1, MODULE-2).** The values are written as plain bytes, not as objects of AssemblyScript.
*Why:* a consumer copies bytes and needs to know nothing of the inside of AssemblyScript, which has changed between its versions. Another
adapter can build for `wasm` later.
*Cost:* the adapter adds the code that reads the values, about 5 KB with the memory management.

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-1 | 2026-12-27, issue #70: WebAssembly is a new target of the TypeScript adapter, compiled by AssemblyScript in Node.js. | D-1; SOURCE-1, SOURCE-2 |
| U-2 | 2026-12-27: components built for `wasm` return bytes and can be nested. Slots are part of the first version. | D-2; MODULE-1, MODULE-2 |
| U-3 | 2026-12-27: a document reference arrives as its collection and its `id`. A consumer that wants the document reads it itself. | MODULE-2 |
| U-4 | 2026-12-27, issue #70: a game in C shows that a program without a browser can use GenoaCMS. | CONSUMER-1, CONSUMER-2 |
| U-5 | 2026-12-27: what a function of the standard library does inside is not counted, as long as no security requirement is broken. None is: fuel is defined as turns of loops and calls, not as time, for the web too. | D-4; MODULE-3 |

## Verification

**S-1, 2026-12-27, a trial.** AssemblyScript 0.28.21, called from Node.js 24 with its files in memory, on a component with one attribute of each kind of value
in MODULE-2 and nested children:

| Question | Result |
| :-- | :-- |
| Size and time of a build | 12 to 13 KB with the default memory management, under 0.8 s |
| Imports | none, with `abort` handled inside the module |
| 100,000 calls of one instance | 0.3 s, and the memory did not grow |
| An endless loop, endless recursion, endless allocation | each stopped by the module, with `exhausted` 1, 2 and 0 |
| `Math.random()`, `Date.now()`, `console.log`, `process.exit` | each adds an import from `env` |
| The same body built twice | the same bytes |
| Messages | a line and a column in the source, from which the signature's lines are taken off |

The same module gave the same bytes in a program in C of 30 lines on [wasm3](https://github.com/wasm3/wasm3) (`28ecb9a`), 360 KB large with the
runtime. The counting calls were written by hand in the trial. Verifying a signature in C was not tried: OpenSSL 4.0.4 lists `ML-DSA-65`
and `SLH-DSA-SHA2-128s`, the algorithms of the documents and of the key manifest.

Of 41 prop names tried, among them `Math`, `i32`, `memory`, `load` and `DocumentReference`, only `of` did not work as a parameter.

**S-2, 2026-12-27, a measurement for U-5.** One loop that calls a function of the standard library on a large array, measured on a few turns and
multiplied to the default ceiling of 1,000,000:

| In the loop | For `wasm` | For the web |
| :-- | :-- | :-- |
| `reverse` of 4,000,000 bytes | 21 minutes | 19 minutes |
| `fill` of 4,000,000 bytes | 1.6 minutes | not measured |
