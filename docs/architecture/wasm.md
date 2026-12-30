---
type: architecture
title: WebAssembly target
namespace: WASM
codes: [MODULE, SOURCE, CONSUMER]
verified: ae9115bb
---

# WebAssembly target

## Overview

A dynamic component can be built for `wasm`: a small binary module that needs no browser and no JavaScript. A
program in C, a game for example, takes it from the bucket, verifies it and runs it, as a website does with a
component built for the web. The TypeScript adapter builds such modules, and a small game in C
shows what a consumer without a browser does (CONSUMER).

An author writes the body in TypeScript's syntax, in the strict subset that
[AssemblyScript](https://www.assemblyscript.org) compiles. The component gets its values, and returns bytes:

```ts
// the attributes `color` and `children`, and what the consumer passes
const sprite = new Uint8Array(16 * 16 * 4)
const frame = passthrough[0]
for (let i = 0; i < sprite.length; i += 4) sprite[i] = color == 'red' ? 255 : frame
return sprite
```

What the bytes mean is agreed between the component and the consumer: pixels, a text, a level of a game.

```mermaid
flowchart LR
  author[Author] -->|"a body for wasm"| publish[Publishing]
  subgraph target [WebAssembly target]
    source["AssemblyScript<br/>in the TypeScript adapter (SOURCE)"] --> module["The module<br/>and how it is called (MODULE)"]
  end
  publish -->|body, attributes, ceilings| source
  module -->|bytes, not platform-bound| publish
  publish -->|signed publication| site["Website: runWasm of the SDK"]
  publish -->|signed publication| native["Native program (CONSUMER)"]
  click publish "components/publication.md"
  click site "sdk.md"
  click source "contracts/language.md"
```

MODULE says nothing about AssemblyScript, so another language's adapter can build for `wasm` too.

Out of scope, and specified elsewhere: the targets of a component ([`components/`](components/README.md)
COMPONENTS.CODE-7), which component fits under which (COMPONENTS.COMPOSITION-25), what an adapter answers
([`contracts/language.md`](contracts/language.md)), and showing a module's bytes on a website ([`sdk.md`](sdk.md)
SDK.RENDER-4, SDK.RENDER-5).

### Use cases

```mermaid
flowchart LR
  author[Author]
  native[Native program]
  subgraph wasm [WebAssembly target]
    J-1([Write a component for wasm])
    J-2([Run a composition without a browser])
  end
  author --- J-1
  native --- J-2
```

| # | Use case | Actors | Ways it runs |
| :-- | :-- | :-- | :-- |
| J-1 | Write a component for wasm | Author | |
| J-2 | Run a composition without a browser | Native program | |

### Open findings

None.

## Specification

### The module

#### WASM.MODULE-1 · Calling a module

A build for the platform `wasm` is a WebAssembly module that imports nothing and exports:

| Export | Type | Meaning |
| :-- | :-- | :-- |
| `memory` | memory | where the values and the result are |
| `input` | `(size: i32) => i32` | makes room for `size` bytes, and answers their address |
| `run` | `() => i32` | runs the component on them, and answers the length of the result |
| `output` | `() => i32` | the address of the result |
| `exhausted` | global `i32` | why the module stopped itself (MODULE-3) |

```pseudo
address = input(length of values)
copy the values (MODULE-2) to memory at address
length = run()
result = copy of length bytes of memory at output()
```

Addresses and lengths are unsigned. Before each copy the consumer checks that it lies inside the memory, and refuses the module when it does not. It takes
the memory anew after `input` and `run`, because both can grow and move it. A result of length 0 has no address to read.

The consumer then does not call `output`.

Making the instance may run code of the body, for a static field. `output` holds until `input` or `run` is called again. An instance can be called any number of times. Equal values give a new instance an equal result. What a body
keeps in a static field, its next call in the same instance finds, and a consumer may take a new instance at any time.

- Test: `packages/language-adapter-ts/src/wasm/module.test.ts`
- Level: integration

#### WASM.MODULE-2 · How values are written

The values follow each other in `attributeOrder`, without padding, and `passthrough` comes last. Numbers are little-endian:

| Attribute type | In the module | Bytes |
| :-- | :-- | :-- |
| `boolean` | `bool` | one byte, 0 or 1 |
| `number` | `f64` | 8 bytes, IEEE 754 |
| `string`, `text`, `markdown` | `string` | length in bytes as `u32`, then UTF-8 |
| `link`, `storageResource` | `string[]` | count as `u32`, then each URL as a string |
| `documentReference` | `DocumentReference[]` | count as `u32`, then `collection` and `id` of each, as strings |
| `components` | `Uint8Array[]` | count as `u32`, then each child's result: its length as `u32`, then its bytes |
| `passthrough` | `Uint8Array` | length as `u32`, then the bytes, empty when the consumer passes nothing |

A value is what the composition tree holds (COMPONENTS.TREE-3), so `markdown` arrives as HTML, and a reference as its collection and its `id`. The children run first, and their
results stand in the order of the slot.

- Test: `packages/language-adapter-ts/src/wasm/module.test.ts`
- Level: integration

#### WASM.MODULE-3 · Limits and faults

The ceilings of the security policy (`signing.md` SIGNING.POLICY-1) are built into the module, so they hold in every consumer:

| Ceiling | In the module | When it is reached |
| :-- | :-- | :-- |
| `maxFuel` | what MODULE-5 counts, anew for each `run` and for making the instance | the module stops, and `exhausted` is 1 |
| `maxDepth` | how deep the functions of the body may nest | the module stops, and `exhausted` is 2 |
| `maxAllocation` | the memory grows to at most `1 + ceil(maxAllocation / 65536)` pages of 64 KiB, 65536 at most | the module stops, and `exhausted` is 0 |

The counts are kept in globals of the module, so a body cannot reach them. To stop is to trap, as WebAssembly calls it, in `input` or in `run`. `run` sets `exhausted` to 0 when it begins. Any other fault, such as reading past the
end of an array, stops the module with `exhausted` 0 too. An instance that stopped is not called again: the consumer makes a new one. When making the instance stops, there is none, and no `exhausted` to read.

- Test: `packages/language-adapter-ts/src/wasm/limits.test.ts`, `packages/language-adapter-ts/src/wasm/source.test.ts`
- Level: integration

#### WASM.MODULE-4 · A module reaches nothing

A build that would import anything is refused with the fatal diagnostic `wasm-import`, which names the import. So a module has no
clock, no randomness, no output but its result, and no network. A build for `wasm` is therefore never platform-bound
(`contracts/language.md` CONTRACT.LANGUAGE-2).

- Test: `packages/language-adapter-ts/src/wasm/source.test.ts`
- Level: integration

#### WASM.MODULE-5 · What a module counts

Each turn of a loop in the body counts one, and so does each call of the body itself and of a function it writes, a method, an accessor and a constructor among them. A constructor counts also when it only gives the fields their first values. A call that leaves out an argument whose default has
to be computed may count two. Reading or writing a field counts nothing.

What a function of the standard library does inside is not counted, as for the web (D-4).

- Test: `packages/language-adapter-ts/src/wasm/limits.test.ts`, `packages/language-adapter-ts/src/wasm/source.test.ts`
- Level: integration

### The source

#### WASM.SOURCE-1 · The signature of a body

The TypeScript adapter lists `wasm` among its platforms, after `web-esmodule`. For `wasm` it wraps the body in this signature, one
parameter for each attribute, named by its prop name and typed as MODULE-2 says:

```ts
export default function component (
  color: string,
  related: DocumentReference[],   // { collection: string, id: string }
  children: Uint8Array[],
  passthrough: Uint8Array
): Uint8Array {
```

The comment is there for each attribute of that type. There is no `dom` and no `bridge`. A prop name is refused as COMPONENTS.CODE-3 says, with the same rules and messages. `of` is refused too, as a reserved word.

Functions, classes, enums, interfaces, types, and each `const` whose value is a number, a text or a boolean written out, belong to the whole module when they stand outside any block of the
body. So they can use each other in any order, and call themselves. They do not see the attributes, which have to be passed to them.

- Test: `packages/language-adapter-ts/src/descriptor.test.ts`, `packages/language-adapter-ts/src/wasm/source.test.ts`, `packages/language-adapter-ts/src/wasm/package.test.ts`, `packages/core/e2e/mcp.test.ts`
- Level: integration, e2e

#### WASM.SOURCE-2 · What a body may use

A body is AssemblyScript with its standard library. What the compiler refuses is a fatal diagnostic with the compiler's message, at
its line and column in the body:

| Not possible | The compiler says |
| :-- | :-- |
| `any`, union types | `Cannot find name 'any'.`, `Not implemented: union types` |
| a function that uses a variable around it | `Cannot find name '<variable>'.`, or `Not implemented: Closures` in a function written inside another |
| `for … of` | `Not implemented: Iterators` |
| memory by its address, such as `load`, `i32.store`, `memory`, `changetype` or `unchecked` | `Operation is unsafe.` |
| `try` and `catch` | `Not implemented: Exceptions` |

A message about the signature, such as `A function whose declared type is not 'void' must return a value.`, has no line. The security rules (`SAST`,
`components/publication.md` COMPONENTS.CODE-12) hold as for the web, and come first. The list of allowed names (COMPONENTS.CODE-11) is for the web alone: here the compiler refuses a name it does not know. The rules still refuse first `eval`, `Function`, the names of the network, `globalThis`, `window`, `global`, `process`, `localStorage`, `document`, `navigator` and `arguments`.

- Test: `packages/language-adapter-ts/src/wasm/source.test.ts`, `packages/core/e2e/components.test.ts`
- Level: integration, e2e

#### WASM.SOURCE-3 · What the adapter refuses itself

Five more diagnostics are fatal:

| `rule` | When | `message` |
| :-- | :-- | :-- |
| `refused-name` | the body uses or declares a name that starts with `__`, which are the module's own | `A body cannot use the name "<name>".` |
| `refused-decorator` | the body uses a decorator of AssemblyScript, such as `@inline`; only `@operator`, `@operator.binary`, `@operator.prefix` and `@operator.postfix` are allowed | `A body cannot use the decorator "@<name>".` |
| `wasm-import` | MODULE-4 | `A component cannot import. "<module>.<name>" would have to come from the program that runs it.` |
| `compiler-stopped` | the compiler takes over 20 seconds, or ends without an answer, for want of memory for example | `The compiler was stopped: <it took over 20 seconds \| it could not finish this body>.` |
| `compilation-failed` | the compiler reads a part of the body otherwise than TypeScript does, and finds a loop, a name of the module, a decorator or an import there that TypeScript does not see | `The compiler reads this code otherwise than TypeScript does. Write it another way.` |

A body also declares no import, as for the web.

- Test: `packages/language-adapter-ts/src/wasm/source.test.ts`
- Level: integration

### A consumer without a browser

#### WASM.CONSUMER-1 · Running a composition natively

A native program does what the SDK does, with the same documents:

1. It holds the root public key, and verifies the key manifest and every document (`signing.md` SIGNING.VERIFY-1, SIGNING.VERIFY-3).
2. It reads the composition tree and each publication the tree pins, by every rule of `sdk.md` SDK.READ-2, SDK.READ-3, SDK.PUBLICATION-1 and SDK.PUBLICATION-2. A node without a publication, or without a value for an attribute, is refused as SDK.RESOLVE-1 says.
3. For a dynamic node it takes the build for `wasm`, and refuses the composition when there is none.
4. For a prebuilt node it calls a function of its own, registered under the component's name, with the node's values. It refuses the composition when none is registered. Under a component built for `wasm`, that function returns bytes.
5. It runs the children of a node before the node (MODULE-1). A child that fails is left out of its slot.

Nothing runs before every document has verified. The program asks only for the paths of `demos.md` DEMOS.ARTIFACT-1.

It MAY make the canonical form (SIGNING.ENVELOPE-2) from the document's text, keeping strings and numbers as written. A document that writes them in another way than the CMS is then refused.

- Test: `packages/demo-c/e2e/game.test.ts`, `packages/demo-c/e2e/documents.test.ts`
- Level: e2e

#### WASM.CONSUMER-2 · The game

`packages/demo-c` is a small Pac-Man written in C, drawn in a terminal. It shows CONSUMER-1 with nothing of GenoaCMS linked in. DEMOS.CONTENT-3 publishes its composition.

| Part | Where it comes from |
| :-- | :-- |
| the rules and the maze | the program |
| `pacmanGame`, the root | a prebuilt component. The first node of `player` is the player's skin, and each of the first four of `ghosts` is a ghost |
| the look of the player and of each ghost, a skin | dynamic components built for `wasm`, their colour and other values edited in the CMS |
| `pacmanCrown`, which a skin can wear | a prebuilt component, whose function returns a picture |

`passthrough` is two `u32`, little-endian: the number of the frame, and the direction, 0 to 3 for right, down, left and up. A picture is its width and its height, each a `u32` from 1 to 16, and then exactly
`width * height * 4` bytes, RGBA from the top left. It is drawn centred on its figure.

A change built in the CMS shows at the next start. A figure without a skin is a plain square of 8 by 8. So is one
whose skin stops or returns no picture. It is not run again, and its reason is printed once (CONSUMER-3).

- Test: `packages/demo-c/e2e/game.test.ts`, `packages/core/e2e/game.test.ts`
- Level: e2e

#### WASM.CONSUMER-3 · Starting the game

```sh
pacman --from <directory or URL> --root-key <base64> [--composition <name>] [--minimum-sequence <n>] [--frame <n>]
```

`--from` holds the documents under their paths in the bucket. It is an address when it starts with `http://` or `https://`. `--composition` is `pacman` by default. `--minimum-sequence` is the mark of SIGNING.VERIFY-2. The arrow keys steer, and `q` ends the
game. With `--frame` nothing is played: the program writes that frame of a game nobody steers, counted from 0, to its output as a PPM picture of 152 by 88 pixels.

| Case | On the error output | Exit code |
| :-- | :-- | :-- |
| The game ended, or the frame is written | `skipped: <component>: <reason>` for each node left out, with SDK.RENDER-5's reasons, or `not-a-picture` | 0 |
| A document is missing, whichever it is | `absent: <path>` | 1 |
| A document does not verify or breaks a rule | `refused: <path>: <reason>`, with the path of the document that names the key, the node or the value. The reason is the one `signing.md` or `sdk.md` gives, and MAY end before its colon | 1 |
| The composition verifies, and the program cannot run it | `refused: <component>: <reason>`: `not-the-game`, `component-not-supplied` or `publication-unsupported-platform` | 1 |
| An option is missing, unknown or malformed, such as a key that is not 32 bytes, or a name that is no segment of a path (DEMOS.ARTIFACT-1) | the line above, after `usage: ` | 2 |
| Without `--frame`, no terminal of 152 columns and 45 rows | `terminal-too-small: 152 columns and 45 rows are needed` | 2 |
| A document cannot be read | `unreachable: <path>: <cause>` | 3 |

Three reasons after `refused: <path>` are the program's own:

| Reason | When |
| :-- | :-- |
| `not-json` | the text is not one JSON value, names a member twice, or holds a number that no 64-bit float can hold. For the SDK a text that is not JSON is unreachable |
| `not-an-envelope` | the tree or a publication is JSON, and no envelope. The key manifest gets the reason of SIGNING.ENVELOPE-1 |
| `node-pin-not-a-segment` | the tree pins a `uid` or a `publicationId` that is no segment of a path (DEMOS.ARTIFACT-1) |

When the memory runs out, the program prints `out-of-memory` and ends with 1. What a document holds is printed with `?` for every control character, U+0000 to U+001F and U+007F to U+009F, so that a name cannot steer the terminal.

- Test: `packages/demo-c/e2e/game.test.ts`, `packages/demo-c/e2e/documents.test.ts`
- Level: e2e

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-1 | WebAssembly is a target of the TypeScript adapter, compiled by AssemblyScript | SOURCE-1, SOURCE-2, SOURCE-3 | [why](wasm.background.md#d-1) |
| D-2 | A component returns bytes, and gets its children as bytes | MODULE-1, MODULE-2 | [why](wasm.background.md#d-2) |
| D-3 | A module imports nothing | MODULE-4 | [why](wasm.background.md#d-3) |
| D-4 | The limits are built into the module | MODULE-3, MODULE-5 | [why](wasm.background.md#d-4) |
| D-5 | How a module is called names no language | MODULE-1, MODULE-2 | [why](wasm.background.md#d-5) |
| D-6 | The native example is one plain program in C, drawn in a terminal | CONSUMER-1, CONSUMER-2, CONSUMER-3 | [why](wasm.background.md#d-6) |

## Scenarios

### WASM.J-1a · An author writes a skin

SOURCE-1, SOURCE-2, SOURCE-3, MODULE-3, MODULE-4. The body is one of the component's bodies, COMPONENTS.CODE-7.

```mermaid
sequenceDiagram
  actor A as Author
  participant E as Code editor
  participant L as TypeScript adapter
  participant P as Publishing
  A->>E: adds the target wasm (COMPONENTS.CODE-7)
  E->>L: the signature for wasm (SOURCE-1)
  E-->>A: an empty body under that signature
  A->>P: publish
  P->>L: analyze and compile for wasm (SOURCE-2)
  alt the compiler refuses the body
    L-->>A: its message, with the line in the body (SOURCE-2, SOURCE-3)
  else it compiles
    L-->>P: a module without imports (MODULE-4), its limits built in (MODULE-3)
    P-->>A: published
  end
```

### WASM.J-2a · A game shows a composition

CONSUMER-1, CONSUMER-2, CONSUMER-3, MODULE-1, MODULE-2.

```mermaid
sequenceDiagram
  actor P as Player
  participant G as Game in C
  participant B as Default bucket
  participant M as Skin, a module
  P->>G: the root public key, where the documents are (CONSUMER-3)
  G->>B: the key manifest, the tree, its publications
  G->>G: verify each (CONSUMER-1)
  alt one is missing, refused or cannot be read
    G-->>P: which one, and why (CONSUMER-3)
  else all verify
    loop each frame
      G->>M: input, the values, the frame and the direction (MODULE-1, MODULE-2)
      G->>M: run (MODULE-1)
      M-->>G: width, height, pixels (CONSUMER-2)
      G-->>P: the maze, and each figure in its skin (CONSUMER-2)
    end
  end
```

### WASM.J-2b · A skin that never ends

MODULE-3, CONSUMER-2, CONSUMER-3. The module stops itself with `exhausted` 1. The game draws a plain square, goes on, and names the skin and the limit when it ends.
