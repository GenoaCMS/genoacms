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
AssemblyScript cannot call a function declared inside another by its name, nor declare a class there, so the declarations of a body move to the module (S-3).
The compiler and its optimizer are 106 MB as they are published. Our package carries what it needs of them, about 3.5 MB (S-5, U-6). A process of its own takes about 230 MB of memory for each build, and gives it back.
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
keeps them in. They are refused in a body all the same: one that wrote over the lists of its own memory management could leave it turning in a circle, which nothing counts (S-3).
*Cost:* no `console.log`, not even for looking for a mistake. AssemblyScript turns `Math.random()` and `Date.now()` into imports, so both are refused
(S-1).

### D-4

**The limits are built into the module (MODULE-3, MODULE-5).**
*Why:* they are signed with it, as for the web, and hold in a small runtime that cannot count instructions itself.
*Cost:* the count is of the author's loops and calls. A function of the standard library that runs long, such as sorting a large array, counts as nothing, so a
body that calls one in a loop can hold a consumer for minutes. A component for the web can do the same. Who may write code is trusted that far (U-5, S-2). A
program that cannot wait sets a time limit of its own.

Loops are found by TypeScript's parser and compiled by AssemblyScript's, and the two do not agree everywhere. So a loop could stand where only the compiler sees it, and run without end (S-6). The
adapter therefore looks at what AssemblyScript has read, before it compiles, and refuses a loop that got no counting call (SOURCE-3).
`@inline` puts a function into its caller before calls are counted, so nothing would be counted (S-6). The other decorators change how a declaration is compiled too, and no body needs them. Only those that give a class an operator stay, and a call of an operator is counted.

### D-5

**How a module is called names no language (MODULE-1, MODULE-2).** The values are written as plain bytes, not as objects of AssemblyScript.
*Why:* a consumer copies bytes and needs to know nothing of the inside of AssemblyScript, which has changed between its versions. Another
adapter can build for `wasm` later.
*Cost:* the adapter adds the code that reads the values, about 5 KB with the memory management.

### D-6

**The native example is one plain program in C, drawn in a terminal (CONSUMER-1, CONSUMER-2, CONSUMER-3).**
*Why:* U-4. It needs a C compiler, OpenSSL and the runtime that lies beside it, so a reader sees what a consumer has to do and nothing else. A window would need a library
for graphics, and a test could not look at it as easily as at a picture in a file.
*Cost:* a picture is made of the halves of characters, so a player needs a large terminal with full colour. The program is an example, not a library: another
native program copies from it.

OpenSSL knows both algorithms from version 3.5 on, which Ubuntu 26.04 has. The runtime is [wasm3](https://github.com/wasm3/wasm3), small enough to lie in the repository. It
has had faults with modules made to break it. The game runs only modules an instance has signed, and that is what keeps such modules out.

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-1 | 2026-12-27, issue #70: WebAssembly is a new target of the TypeScript adapter, compiled by AssemblyScript in Node.js. | D-1; SOURCE-1, SOURCE-2 |
| U-2 | 2026-12-27: components built for `wasm` return bytes and can be nested. Slots are part of the first version. | D-2; MODULE-1, MODULE-2 |
| U-3 | 2026-12-27: a document reference arrives as its collection and its `id`. A consumer that wants the document reads it itself. | MODULE-2 |
| U-4 | 2026-12-27, issue #70: a game in C shows that a program without a browser can use GenoaCMS. | CONSUMER-1, CONSUMER-2 |
| U-5 | 2026-12-27: what a function of the standard library does inside is not counted, as long as no security requirement is broken. None is: fuel is defined as turns of loops and calls, not as time, for the web too. | D-4; MODULE-3, MODULE-5 |
| U-6 | 2026-12-27: the package stays small. The compiler is bundled into it instead of installed beside it. | D-1 |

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
runtime. The counting calls were written by hand in the trial. Verifying a signature in C was tried later (S-4).

Of 41 prop names tried, among them `Math`, `i32`, `memory`, `load` and `DocumentReference`, only `of` did not work as a parameter.

**S-2, 2026-12-27, a measurement for U-5.** One loop that calls a function of the standard library on a large array, measured on a few turns and
multiplied to the default ceiling of 1,000,000:

| In the loop | For `wasm` | For the web |
| :-- | :-- | :-- |
| `reverse` of 4,000,000 bytes | 21 minutes | 19 minutes |
| `fill` of 4,000,000 bytes | 1.6 minutes | not measured |

**S-3, 2026-12-27, a second trial, before RFC-0098.** The counting was put in by a program this time: a call at the start of each loop, and a function around each function of
the body, added to the module before it is optimized.

| Question | Result |
| :-- | :-- |
| Size and time of a small build | 4 KB, about 0.1 s, and 0.6 s for the first one |
| Loops, callbacks, methods, a component calling itself, a function in a static field calling itself | all counted, each stopped with `exhausted` 1 or 2 |
| A limit of 5 for 4 turns and one call | enough; 4 is not |
| Functions declared in the body calling each other or themselves | not possible inside the entry function: `Cannot find name`, `Closures`. Moved to the module, they work |
| Positions of messages | the line and column of the body, also in a loop that got a call, and in a declaration that moved |
| `begin()`, `exhausted` and `__spend()` written in a body | with plain names in the module's own code a body could reset its count. All of them start with `__` now |
| The option `noUnsafe` | refuses `load`, `store`, `heap`, `unchecked`, `dataStart`, `call_indirect`; allows `DataView` and typed arrays. It also allows `changetype`, which makes an object of any address, and `i32.load(8)`. All that touches memory is marked unsafe in the compiler before it builds, and is then refused as `load` is |
| Refusing names, by whether the body declares them | not enough: AssemblyScript takes the built-in `memory` in a line above `let memory` |
| Generic functions that never end, compiled in a worker with 256 MB | the worker is stopped after 2 to 4 seconds, and the process goes on. Without a worker the compiler ends the process |
| `memory.data(2000000000)` | compiles, at 1.1 GB of memory, so it is refused before the compiler sees it |
| 20,000 calls of 1024 turns of one instance | 75 ms, and the memory did not grow |

The module also ran in the program in C of S-1, with the same result. It is not promised to be the smallest: an optimizer may leave the functions around the functions in it.

**S-4, 2026-12-27, a third trial, before RFC-0100.** A program in C of 50 lines made the canonical form of a document and checked its signature with OpenSSL 4.0.4. The
SDK's own libraries had signed it.

| Question | Result |
| :-- | :-- |
| The canonical form made from the text, by ordering members and leaving out whitespace | the same digest as the SDK's, with `1.5e-7`, `1e21`, control characters, and letters outside ASCII |
| Members ordered by their bytes | wrong for `😀` and `ﬁ`: RFC 8785 orders by UTF-16 units |
| Signatures of `ML-DSA-65` and `SLH-DSA-SHA2-128s` | both verified |
| An endless loop, recursion of depth 10,000, endless allocation, on wasm3 | each stopped by the module within 14 ms, start of the program included |

**S-5, 2026-12-27, making it small, for U-6.** Another model searched for the smallest form, and its prototype was then tried again here.

| Question | Result |
| :-- | :-- |
| Where 106 MB come from | 81 MB are nine command-line programs of `binaryen`, each with its own copy of the optimizer. Another copy is written as text in the 13.6 MB file that is needed |
| The compiler and one copy of the optimizer in one bundle, the optimizer compressed | 3.0 to 3.5 MB installed, about 1.9 MB to download; the same bytes for the same body as before |
| The optimizer as a native program | 25 MB, and AssemblyScript needs the other one all the same |
| Less optimizing, or a simpler memory management | a module 42 % larger; or one whose memory grows with each call |
| A worker thread for each build | the CMS keeps 185 to 280 MB after the builds |
| A process for each build | 215 MB while it runs, nothing after; 0.7 seconds instead of 0.1 |
| Several builds in one process | the second build got the ceilings of the first: `asc` keeps the files of `--lib` |
| A body that breaks the compiler, or a heap that is too small | the process ends with 1 or `SIGABRT`, and the CMS goes on |

**S-6, 2026-12-27, trying to get past the limits, during the review of RFC-0098's code.**

| Question | Result |
| :-- | :-- |
| A regular expression with a slash inside brackets: `if (false) /[/; while (true) {} if (false) /]/;` | AssemblyScript ends it at the second slash. The loop was compiled without a counting call and ran without end, and `__spend()` could be called there. Both are refused now |
| An arrow written as the value of a static field, calling itself | it was not counted, since AssemblyScript names it otherwise than other functions. It is counted now |
| `@inline` on functions, methods and getters | 256 calls, nine deep, ran with limits of 2. Decorators are refused now, but for `@operator` |
| `exhausted` after a run that stopped, and one that then fails for another reason | 0, as MODULE-3 says; no test looked at it before |
| For the web: a default inside a pattern, `function f({ a = f({}) })` | neither fuel nor depth was spent. Both are now |
| For the web: a default, or the first value of a field, that calls its own function or makes its own class | fuel was spent, and depth was not, so the browser's stack overflowed. Depth is spent now |
| The same kind of trick for the web: 17 bodies that TypeScript and esbuild might read differently | each loop that was compiled is counted, and the others are refused |
