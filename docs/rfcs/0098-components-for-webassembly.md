---
type: rfc
number: 98
title: Components for WebAssembly
status: auditing
commits: [1910b84b, a26a8985]
audit: []
depends: [96, 97]
architecture: [architecture/wasm.md, architecture/components/publication.md, architecture/contracts/language.md]
changes: [WASM.MODULE-1 added, WASM.MODULE-2 added, WASM.MODULE-3 added, WASM.MODULE-4 added, WASM.MODULE-5 added, WASM.SOURCE-1 added, WASM.SOURCE-2 added, WASM.SOURCE-3 added, COMPONENTS.CODE-9 added, COMPONENTS.CODE-10 added]
written-against: 060d1d44
commit-subject: "feat!: a component can be built for WebAssembly (RFC-0098)"
---

# RFC-0098: Components for WebAssembly

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

A component in TypeScript can also be built for `wasm`: a small module that any program can run, without a browser (issue #70). It is the first language with two platforms,
so the targets of RFC-0096 and the rule of RFC-0097 become visible. It also closes COMPONENTS.F-53 and COMPONENTS.F-54, by which code of a component could run without any limit, in a browser too.

```text
Component: Ghost skin   typescript
[ web-esmodule ]  [ wasm ]
```

```ts
// the body for wasm
const SIZE = 16

function shade (frame: i32): u8 { return (128 + frame % 64) as u8 }

const sprite = new Uint8Array(SIZE * SIZE * 4)
for (let i = 0; i < sprite.length; i += 4) sprite[i] = color == 'red' ? 255 : shade(passthrough[0])
return sprite
```

## Specification

The statements are new, and their full text is in the architecture documents:

| Statement | About |
| :-- | :-- |
| WASM.MODULE-1, WASM.MODULE-2 | How a program calls the module, and how the values are written |
| WASM.MODULE-3, WASM.MODULE-5, WASM.MODULE-4 | The limits built into it, what they count, and that it imports nothing |
| WASM.SOURCE-1, WASM.SOURCE-2 | The signature of a body, and what the compiler does not accept |
| WASM.SOURCE-3 | The names a body cannot use, imports, and a compiler that does not end |
| COMPONENTS.CODE-9, COMPONENTS.CODE-10 | A body stays inside its function, for every platform, and what the limits count in one for the web |

### What an author meets

| The author | Answer |
| :-- | :-- |
| registers a component in TypeScript | is asked for its targets, `web-esmodule` checked (COMPONENTS.CATALOG-6) |
| adds the target `wasm` | an empty body under the signature for `wasm` |
| makes a mistake | the compiler's message when publishing, with the line and column of the body |
| puts it into a composition | it fits under any component, and only components with a build for `wasm` or prebuilt ones fit under it (COMPONENTS.COMPOSITION-25) |

A website shows such a component only once the SDK can run it, which is the next RFC. Until then a site refuses its composition with `publication-unsupported-platform: …`.

### Decisions

The decisions of the WebAssembly document hold the main ones, with their reasons and the trials behind them. These are about this part.

| Decision | Reason | Cost |
| :-- | :-- | :-- |
| Functions and classes of a body belong to the module | AssemblyScript cannot call a function declared inside another by its name, so helpers could not use each other | They do not see the attributes |
| Memory by its address is refused | A body could spoil the module's own lists and leave it turning in a circle that nothing counts | No `unchecked`, so each access to an array is checked |
| What the compiler has read is checked once more, before it compiles | It and TypeScript's parser differ on some regular expressions, so a loop could hide from the counting (WASM.S-6) | An odd regular expression is refused, though none can be used for `wasm` anyway |
| No decorators but `@operator` | `@inline` takes a function out of the counting | An author cannot ask for inlining; the optimizer does it by itself, after the counting |
| Each build runs in a process of its own, one at a time | The compiler ends its process when it fails, keeps memory, and keeps the limits of the build before | A build takes about 0.7 seconds instead of 0.1 |
| The compiler is bundled into our package | Installed as it is published, it takes 106 MB, most of it copies nothing uses | Our build takes it apart, and a new version can need a look there |
| The version of AssemblyScript is fixed | Another version makes other bytes | Raising it is a change of ours, not of whoever installs it |

## Non-goals

- Showing a module on a website, and running it in a program in C: the next two RFCs.
- Another language for `wasm`, or another module format.
- Checking a body before publishing: the editor shows the signature, as for the web.
- A function of the standard library counting what it does inside (WASM.D-4).
- Making one body serve both platforms.

## Critique

**Pros**
- Core changes nowhere: the adapter declares a second platform, and everything else is there.
- What reads the values and counts is one short piece of code, tried in a browser's engine and in a small interpreter in C.
- The two holes in the limits, COMPONENTS.F-53 and COMPONENTS.F-54, are closed for the web at the same time.

**Cons & trade-offs**
- An installation of the CMS grows by about 3.5 MB.
- A build takes about 230 MB of memory beside the CMS while it runs, and none after. 512 MB were enough for both in a trial, and with 320 MB the system ended the CMS.
- AssemblyScript is below 1.0. Its messages are short and sometimes about its own words.
- A published component whose body closes its function cannot be published again until it is corrected.
- A component for the web with many getters or constructors spends more of its limit once it is published again. The default of 1,000,000 leaves room.

**Blindspots & missed edge cases**
- A function that nothing calls is not compiled, so a mistake in it stays unseen.
- What the body keeps in a static field stays in one instance. Two programs can so show different things.
- The count depends on how the author writes: a loop inside `fill` counts as nothing.
- The documentation of AssemblyScript describes its newest version, not the fixed one.
- The limit of 96 MB holds for the compiler. Its optimizer keeps memory of its own beside that, which nothing limits but the 20 seconds.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

All of it is in `packages/language-adapter-ts`. `package.json` gets `"assemblyscript": "0.28.21"`, without a caret, and `binaryen` in the version that one asks for, both as `devDependencies`: whoever installs the package gets the bundle.

**Platforms.** The descriptor declares `['web-esmodule', 'wasm']`. `index.ts` chooses by `platform` in each method, through one table of two entries:

```ts
interface PlatformCompiler {
  signatureOf: (shape: ComponentShape) => Signature
  refusalsOf: (assembly: Assembled) => Diagnostic[]   // what `analyze` refuses for this platform alone
  compile: (request: CompilationRequest, assembly: Assembled, target: string) => Promise<Build>
  platformBound: boolean
}
```

What both share stays shared: `parametersOf` in `emit.ts` takes the platform's types and reserved words, and the scans of `sast/` run on the body inside the signature of its platform, before `wasm/` moves anything.

**A closed body (COMPONENTS.CODE-9).** `sast/closed.ts` parses the signature, the body and the closing brace, and looks where the entry function ends. When it ends at a `}` before the one the adapter wrote, the body is refused at that `}`. A comment or a text left open swallows the adapter's brace, and is not this mistake. It runs before
the scans, in `analyze` and in `compileBundle`, for both platforms.

**Counting for the web (COMPONENTS.CODE-10).** `FUNCTIONS` in `guards/instrument.ts` gets accessors and constructors. The value of a parameter's default, also inside a pattern, and of a field, static ones too, becomes `(() => { ${guards}.tick(); return (<value>) })()` when it is no literal and no function. Two insertions do it, as
`wrapExpression` makes them. The pass for the depth comes after and finds that arrow, so the value is one level deep. They are looked for in the body of the entry function only: its own defaults, `bridge` and `passthrough`, are computed before the guards exist.

**The folder `wasm/`:**

| File | What it does |
| :-- | :-- |
| `signature.ts` | the types of WASM.MODULE-2 and the signature of WASM.SOURCE-1 |
| `assembly.ts` | the source: the entry function, then a copy of the body in which everything but the declarations of WASM.SOURCE-1 is blank. In the first copy they are blank. Both copies keep every line and column |
| `counting.ts` | `__spend();` at the start of each loop, with `loopsIn` and `wrapBody` of `guards/instrument.ts`, and the way back from an offset in the counted source to one in the body |
| `library.ts` | the module's own code, with the ceilings written in: reading the values, `input`, `output`, the counters |
| `names.ts` | the rule `refused-name`, for each identifier of the body, used, declared or a property. `refused-decorator`, for each decorator but the operators. It refuses `memory.data` too, which the compiler would reserve first |
| `parsed.ts` | the transform that compares what AssemblyScript read with what was counted |
| `unsafe.ts` | the transform that marks what touches memory as unsafe |
| `calls.ts` | the transform that counts calls |
| `compiler.worker.ts` | the program of the process: one message with files as texts, one answer. It imports only `assemblyscript/asc` and `binaryen`, and types |
| `compiler.ts` | one build at a time, each in a process of its own |
| `compile.ts` | puts these together, and answers a `CompilationResult` |

**The module's own code** is a library file of AssemblyScript, so `noUnsafe` does not hold for it and its exports are global. Every name in it starts with `__`, but for
`DocumentReference`. The module file exports `__input as input`, `__output as output`, `__exhausted as exhausted` and `run`.

- `__fuel` starts at the ceiling, for what runs while the instance is made. `run` sets it anew, with `__depth` and `__exhausted` at 0.
- `__spend` stops at 0 and then takes one off. `__enter` spends one, stops when `__depth` is the ceiling, and then adds one. `__exit` takes it off.
- Each read checks that the bytes are inside what `input` made room for. Lengths, counts and their loops are `u32`. Lists grow as their items are read, so a wrong count cannot ask for memory.
- `input` and `run` let go of the result before.

**The compiler** is called with these options, and an `abort` of the library that only stops:

```text
-O2 --runtime incremental --noUnsafe --lib lib --use abort=~lib/genoa/__abort
--maximumMemory <1 + ceil(allocation / 65536), 65536 at most>
```

**What touches memory.** A transform with `afterInitialize` goes through `program.elementsByName`. It sets the flag `Unsafe` on what touches memory: `changetype`, the functions of `memory`, `atomic` and `table`, and each `load…`, `store…` and `atomic…` of a type.
`noUnsafe` then refuses them in a body and allows them in libraries.

**What the compiler read.** A transform with `afterParse` walks AssemblyScript's syntax tree of the body. It ends the build at a loop whose first statement is not `__spend()`, at any other name that starts with `__`, at `memory.data`, at a decorator other than the operators, and at an import.
The answer is the last diagnostic of WASM.SOURCE-3, with its place.

**Counting calls.** A transform with `afterCompile` changes the module before it is optimized. Each function whose name starts with `component/`, `start:component/` or `start:component~` becomes `<name>|body`, and a new
one takes its name: `__enter`, the call, `__exit`, the result. It leaves out names that end with `@override` or `~visit`, which hold no code of the body, and `#get:` and `#set:` of a field. A field is one that `program.elementsByName` holds as a field of the class, its type arguments taken off, so `constructor (public v: T)` makes one too. What is not found there is counted. `__enter` and `__exit`
are exported by the module file so that they are compiled, and the transform removes the two exports.

**The process** is made by `fork` for each build, from `../../dist/wasm/compiler.worker.js`, a path that is right from `src/wasm/` and from `dist/wasm/`:

```ts
fork(worker, [], {
  env: {},   // none of the CMS's secrets
  execArgv: ['--max-old-space-size=96', '--optimize-for-size', '--no-wasm-tier-up'],
  serialization: 'advanced',
  stdio: ['ignore', 'ignore', 'pipe', 'ipc']
})
```

- It is ended with `SIGKILL` after its answer, and after 20 seconds without one. Any other end is `it could not finish this body`, and the last 2,000 characters of its error output go to the log of the CMS.
- So is the event `error`, when the process cannot be started or the message not sent. The next build in the queue then begins.
- When the CMS exits, it ends a running process. One that waits ends itself on `disconnect`. If the CMS is killed, a build runs to its own end.

**The bundle.** `scripts/bundleCompiler.mjs` runs after `tsc` in `build`, with the `esbuild` the package has, and writes over what `tsc` made of the worker. It removes nothing else of `dist/wasm/`. It takes about two seconds.

- `binaryen/index.js` holds its WebAssembly as one text. The script cuts it out, checks its first bytes, and writes `binaryen.wasm.br`, with Brotli at quality 9. The bundle reads that file instead.
- It fails when that text is not found, when it is found twice, or when the bundle does not compile a first component.
- The licences of `assemblyscript`, `binaryen` and `long`, the `NOTICE` of the first, and a note of this change go to `dist/wasm/licenses/`. Apache-2.0 asks for them. `long` is found from the directory of `assemblyscript`, since pnpm links it nowhere else.
- The tests run the bundle too. Vitest's `globalSetup` makes it, after `tsc`, so that a change in the worker is tested. `package.test.ts` packs with `--ignore-scripts`, because `prepare` would empty `dist/` under the other tests.

**Diagnostics.** `reportDiagnostic` gives a message and an offset. An offset in the entry function's signature, on its closing brace, in the module file or in the library gives no line. The same message at the same place
is reported once. `rule` is `compilation-failed`. The imports are read with `WebAssembly.Module.imports`.

**Around it.** The conformance corpus and the SDK do not change. `packages/docs` gets the page `guide/wasm`, for authors: the signature, the types, what is not possible, the limits, and how
to write numbers into bytes with `DataView`. `guide/language-adapters` names the second platform.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/language-adapter-ts/src/wasm/**` | New, as above |
| `packages/language-adapter-ts/src/sast/closed.ts` | New: a body that closes its function |
| `packages/language-adapter-ts/src/guards/instrument.ts`, `fuel.ts`, `depth.ts` | What was not counted |
| `packages/language-adapter-ts/testing/runModule.ts`, `build.ts`, `bundle.ts` | New: the helpers of the tests, and the set-up that makes the bundle |
| `scripts/test-level.mjs` | The tests of `src/wasm/` are of the level `integration` |
| `packages/language-adapter-ts/scripts/bundleCompiler.mjs`, `vitest.config.ts` | The bundle is new, and the tests make it |
| `packages/language-adapter-ts/src/index.ts`, `descriptor.ts`, `emit.ts`, `compile.ts` | The table of platforms, and what they share |
| `packages/language-adapter-ts/package.json`, `pnpm-lock.yaml`, `README.md` | The two dependencies and `@types/node`, and what the package can build |
| `packages/core/e2e/components.test.ts`, `packages/core/e2e/mcp.test.ts` | The new tests, and the target that registering now asks for |
| `packages/docs/src/routes/guide/wasm/+page.md`, `guide/language-adapters/+page.md`, and the list of pages | The guide |
| The test files below, and existing tests that count the platforms of the TypeScript adapter | The tests |
| `.changeset/components-for-webassembly.md` | A minor for `language-adapter-ts`, a patch for `core` |

## Tests

A helper `packages/language-adapter-ts/testing/runModule.ts` writes values as WASM.MODULE-2 says and calls a module as WASM.MODULE-1 says. It is written from those statements, not from
`library.ts`.

### `packages/language-adapter-ts/src/wasm/module.test.ts` (integration)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `WASM.MODULE-1: a module exports what a program calls, and imports nothing` | A body that returns `passthrough` | It is built | Exactly the five exports with their kinds, and no import |
| `WASM.MODULE-1: a result of any length is read back: $length` | 0, 1, 65,536 and 300,000 bytes | `run` | The same bytes |
| `WASM.MODULE-1: an instance is called many times` | A body that makes arrays | 10,000 calls | Each result right, and the memory as large as after the first 100 |
| `WASM.MODULE-1: equal values give a new instance an equal result` | A body with a static counter | Two instances, two calls each | The first results are equal, the second ones are, and a second differs from a first |
| `WASM.MODULE-2: $type arrives as it was written` | Each attribute type, with empty, ordinary and extreme values: `NaN`, `-0`, text outside the basic plane, no item, many items | The body writes it back as text or bytes | Equal to what was written |
| `WASM.MODULE-2: the values stand in the attribute order, passthrough last` | Two orders of the same attributes | `run` | Each parameter has its own value |
| `WASM.MODULE-2: values that end too early stop the module: $name` | Nothing, half a length, a length beyond the end, a count of 2^32 - 1 | `run` | It stops, `exhausted` is 0, and the memory did not grow |
| `WASM.MODULE-2: a component in a component` | A parent that joins its children, three levels | The children run first | The joined bytes, in the order of the slot |

A property test runs beside them, `WASM.MODULE-2: any values arrive as they were written`, over random shapes and values.

### `packages/language-adapter-ts/src/wasm/limits.test.ts` (integration)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `WASM.MODULE-5, WASM.MODULE-3: each turn and each call counts one: $name` | `for`, `while`, `do`, a loop without a block, a callback, a method, an accessor, one of a generic class, a constructor, a constant default | A ceiling of exactly the count, then of one less | A result, then a stop with `exhausted` 1 |
| `WASM.MODULE-5: reading and writing a field counts nothing` | A field of a number, one of an object, one made by `constructor (public v: T)` in a generic class, each read and written ten times | A ceiling of the constructor and the entry | A result |
| `WASM.MODULE-5: tidying up counts nothing` | Many objects that hold each other, with a ceiling of exactly the count | 1,000 calls of one instance | A result each time |
| `WASM.MODULE-3: endless code stops: $name` | A loop; the component itself, two functions, a method, one overridden, an arrow put into a static field or as its value, a default, a field that makes its class, a generic accessor, an operator | `run` | It stops with `exhausted` 1, or 2 |
| `WASM.MODULE-3: how deep calls nest: $name` | Calls that nest as deep as the ceiling, then one deeper; siblings one after the other | `run` | A result, a stop with 2, a result |
| `WASM.MODULE-3: memory grows to its ceiling` | A body that asks for more and more | `run` | It stops with `exhausted` 0, at no more pages than the ceiling gives |
| `WASM.MODULE-3: what runs while the instance is made is limited too: $name` | A static field whose value comes from an endless loop, one from endless calls | The instance is made | It fails |
| `WASM.MODULE-3: the count is anew for each run` | A ceiling that one run nearly spends | Three runs | Three results |
| `WASM.MODULE-3: a run forgets why the one before it stopped` | A body that loops for ever or faults, by `passthrough` | It loops, then it faults | `exhausted` is 1, then 0 |
| `WASM.MODULE-3: a fault stops with exhausted 0` | Reading past the end of an array | `run` | It stops, and `exhausted` is 0 |

### `packages/language-adapter-ts/src/wasm/source.test.ts` (integration)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `WASM.SOURCE-1: the signature of a body for wasm` | One attribute of each type | `emitSignature` | The exact text |
| `WASM.SOURCE-1, COMPONENTS.CODE-3: a prop name that cannot be a parameter: $name` | Each row of COMPONENTS.CODE-3, and `of` | `emitSignature` for `wasm`, and `of` for the web | The exact diagnostics, and none for `of` on the web |
| `WASM.SOURCE-1: declarations of the body belong to the module: $name` | Two functions that use each other before they stand, a class, an enum, a type, a generic function, each kind of `const` | A build and `run` | The result |
| `WASM.SOURCE-1: a declaration does not see an attribute` | A function that names one | A build | `Cannot find name '<attribute>'.`, at its place |
| `WASM.SOURCE-2: what the compiler refuses is shown at its place: $name` | Each row of the table, on line 3 of a body | A build | The exact message is among them, line 3 and its column |
| `WASM.SOURCE-2: the place is right in a counted loop and in a moved declaration: $name` | A mistake after the brace of a loop on one line, one in a function below | A build | Its line and column in the body |
| `WASM.SOURCE-2: a body without a return is refused without a line` | `let a = 1` | A build | The message, no `line` |
| `WASM.SOURCE-3: a name a body cannot use: $name` | `__spend()`, a function `__spend` with `@inline`, `__x` as a variable, a method `__get` | `analyze`, and a build | `refused-name` with the exact message, in both |
| `WASM.SOURCE-2: nothing reaches memory by its address: $name` | `i32.load(8)`, `i32.store`, `memory.copy`, `memory` above a `let memory`, `changetype` in a function below a `let changetype`, `memory.data(2000000000)` | A build | `Operation is unsafe.`, at its place |
| `WASM.SOURCE-2: each built-in function is known` | The built-in functions of the installed AssemblyScript | Each is looked up in a list of allowed and refused ones | None is missing, so a new version has to be looked at |
| `WASM.SOURCE-2, WASM.SOURCE-1: the security rules hold: $name` | `document`, `eval`, an `import`, on line 3 and in a function below | `analyze` | The rule of the web, and the line of the body |
| `WASM.SOURCE-3, WASM.MODULE-5: code that only the compiler sees is refused: $name` | A loop, `__spend()` and `memory.data(8)`, each behind `/[/` | A build | `compilation-failed` with the exact message, at its place, and no code |
| `WASM.SOURCE-3: what only the compiler sees outside the function is refused: $name` | An import and `@inline`, behind `/[/; }` | A build | The same message, at its place, and no code |
| `WASM.SOURCE-3: a decorator a body cannot use: $name, column $column` | `@inline` on a function and on a getter, `@operator.other`, `@unsafe`, `@lazy`, on line 2 | `analyze`, and a build | `refused-decorator` alone, at its place, and no code |
| `WASM.SOURCE-3: an attribute can be named memory` | A `string` attribute `memory` | A build and `run` | Its value |
| `WASM.SOURCE-3: a compiler that does not end is stopped` | A generic function that calls itself with a larger type | A build, and another one beside it | `compiler-stopped`, `it could not finish this body`, and the other one succeeds |
| `WASM.SOURCE-3: a compiler that fails, or takes too long: $name` | A default that calls its own function without its argument, a heap that is too small, and the 20 seconds passed on a clock of the test | A build | The exact message of each |
| `WASM.MODULE-4, WASM.SOURCE-3: a body that would import is refused: $name` | `Math.random()`, `Date.now()`, `console.log`, `trace`, a declared external function | A build | `wasm-import` naming the import, and no code |
| `WASM.MODULE-4, CONTRACT.LANGUAGE-2: a build for wasm is bound to nothing` | A body, and one with a mistake | A build | `platformBound` is `false` in both |
| `WASM.MODULE-3: a build has its own ceilings` | One body, two ceilings, one build after the other | Both run | Each stops at its own |
| `WASM.SOURCE-3: nothing of the CMS reaches the compiler` | A secret in the environment of the CMS | A build | The process was started with an empty environment, and is gone after the answer |
| `WASM.SOURCE-2: the same body gives the same bytes` | One body | Two builds | Equal bytes |

### `packages/language-adapter-ts/src/sast/closed.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.CODE-9: a body that closes its function is refused: $platform, $name` | A function after it, a loop after it, a block, only a comment, nothing at all, for each platform | `analyze`, and a build | `body-closed` at the `}`, in both, and no code |
| `COMPONENTS.CODE-9: braces inside the body are its own: $name` | A `}` in a text, a template, a comment, a regular expression, nested functions; a comment and a template left open | `analyze` for the web | No such diagnostic |
| `COMPONENTS.CODE-9: code of a body cannot run uncounted` | The body of COMPONENTS.F-53 | A build for the web | No code |

### `packages/language-adapter-ts/src/guards/inject.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.CODE-10: each spends one: $name` | A getter, a setter, a constructor, a field, a static field, a default, one in an object pattern and in a nested array pattern, and what was counted before | The built code runs, with a ceiling of the count, then of one less | A result, then `guard-exhausted: fuel` |
| `COMPONENTS.CODE-10: calls nest to the ceiling: $name` | A getter, a setter, a constructor, a default, one in a pattern and a field that call themselves | The built code runs | `guard-exhausted: depth` |
| `COMPONENTS.CODE-10: a getter that reads itself twice is stopped` | The body of COMPONENTS.F-54 | The built code runs | `guard-exhausted: fuel`, within a second |
| `COMPONENTS.CODE-10: counting changes no value: $name` | A body that only returns a node, `super()` in a constructor, a field of `this`, defaults that use an earlier parameter, `this`, `arguments`, names of functions as defaults | The built code runs | What the body says |

### `packages/language-adapter-ts/src/descriptor.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `WASM.SOURCE-1: the TypeScript adapter builds for the web first, and for wasm` | The descriptor | Its `platforms` are read | `['web-esmodule', 'wasm']`, and neither AssemblyScript nor its optimizer was loaded |

### `packages/language-adapter-ts/src/wasm/package.test.ts` (integration)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `WASM.SOURCE-1: the packed package builds without AssemblyScript installed` | The packed package in an empty directory, its dependencies linked, and no `NODE_PATH` | A build | A module, and no `assemblyscript` or `binaryen` to be found |
| `WASM.SOURCE-1: the compiler stays small` | The packed package | `dist/wasm/` is measured | Under 5 MB, with each licence in it |

### `packages/core/e2e/components.test.ts` (e2e)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.J-2d, COMPONENTS.CODE-7, COMPONENTS.PUBLICATION-8: an author adds a target` | A component coded for the web | The target `wasm` is added, written, saved, and all is published | A publication with two builds, and the one for `wasm` runs and returns its bytes |
| `WASM.J-1a, WASM.SOURCE-2: an author writes a skin, first with a mistake` | A component for `wasm` alone | It is published with a mistake, then without | The message with its line, then `Component published` |

### `packages/core/e2e/mcp.test.ts` (e2e)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGENT.TOOL-31, WASM.SOURCE-1: an agent writes a component for wasm` | A dynamic component | `save_component_source` with `target: 'wasm'`, then `publish_component` | The signature for `wasm`, then a publication with both builds |

## Steps

1. Baseline: the tests of `language-adapter-ts`, its build, and `node docs/tools/check-docs.mjs docs`. RFC-0096 and RFC-0097 are committed.
2. Tests: the tests above and the helper, marked as expected failures, by another agent than the implementer.
3. Code, in this order: the closed body and the counting for the web, the table of platforms, the signature and the assembly, the library, the counting, the bundle and the process, the diagnostics. The markers go, and no assertion changes.
4. The guide, and the README of the package.
5. Documents: the statements in `changes` become current with their tests, COMPONENTS.F-53 and COMPONENTS.F-54 are closed, and this RFC is `auditing`.

## Verification

```bash
pnpm --filter @genoacms/language-adapter-ts run test
pnpm --filter @genoacms/language-adapter-ts run build
pnpm --filter @genoacms/core run test:unit
GENOA_CONFIG=$PWD/packages/core/genoa.config/test.ts pnpm --filter @genoacms/core run check
node docs/tools/check-docs.mjs docs       # 0 error(s)
node docs/tools/check-diagrams.mjs docs   # 0 error(s)
```

The built package was also tried from an artifact of `genoa build`, on 2026-12-27. The server ran in a container, and an agent published a component with both targets five times. The bundle was found each time.

| Memory of the container | Result | Peak of both together | A publication |
| :-- | :-- | :-- | :-- |
| 1 GB | published | 449 MB: the CMS at most 293 MB, the compiler 237 MB | 1.0 to 1.2 seconds |
| 512 MB | published | 401 MB | 1.6 to 1.8 seconds |
| 384 MB | published | 392 MB, which leaves nothing | 1.5 to 1.8 seconds |
| 320 MB | the system ended the CMS | | |

The end-to-end files `components`, `compositions` and `mcp` run against a bucket, so they run once, when the code of RFC-0096 to RFC-0100 is ready.

A falsification audit of the statements, and a scenario audit of WASM.J-1a, are due (WORKFLOW §6.3). They are deferred with the others.
