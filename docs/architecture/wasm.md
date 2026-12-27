---
type: architecture
title: WebAssembly target
namespace: WASM
codes: [MODULE, SOURCE, CONSUMER]
verified: 106b7de0
---

# WebAssembly target

## Overview

A dynamic component can be built for `wasm`: a small binary module that needs no browser and no JavaScript. A
program in C, a game for example, takes it from the bucket, verifies it and runs it, as a website does with a
component built for the web. Everything here is decided and not built (issue #70).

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

`output` holds until `input` or `run` is called again. An instance can be called any number of times, and equal
values give an equal result, unless a body reads memory it did not write.

- Test: none yet
- Level: unit, integration
- State: new (no RFC yet)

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

- Test: none yet
- Level: unit, integration
- State: new (no RFC yet)

#### WASM.MODULE-3 · Limits and faults

The ceilings of the security policy (`signing.md` SIGNING.POLICY-1) are built into the module, so they hold in every consumer:

| Ceiling | In the module | When it is reached |
| :-- | :-- | :-- |
| `maxFuel` | each turn of a loop and each call of a function in the body counts one, anew for each `run` | the module stops, and `exhausted` is 1 |
| `maxDepth` | how deep the functions of the body may nest | the module stops, and `exhausted` is 2 |
| `maxAllocation` | the memory grows to at most `1 + ceil(maxAllocation / 65536)` pages of 64 KiB, 65536 at most | the module stops, and `exhausted` is 0 |

The counts are kept in globals of the module, not in its memory, so a body cannot reach them. To stop is to trap, as WebAssembly calls it, in `input` or in `run`. `run` sets `exhausted` to 0 when it begins. Any other fault, such as reading past the
end of an array, stops the module with `exhausted` 0 too. An instance that stopped is not called again: the consumer makes a new one.

What a function of the standard library does inside is not counted, as for the web (D-4).

- Test: none yet
- Level: unit, integration
- State: new (no RFC yet)

#### WASM.MODULE-4 · A module reaches nothing

A build that would import anything is refused with the fatal diagnostic `wasm-import`, which names the import. So a module has no
clock, no randomness, no output but its result, and no network. A build for `wasm` is therefore never platform-bound
(`contracts/language.md` CONTRACT.LANGUAGE-2).

- Test: none yet
- Level: unit
- State: new (no RFC yet)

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

There is no `dom` and no `bridge`. A prop name is refused as COMPONENTS.CODE-3 says, with the same rules and messages. `of` is refused too, as a reserved word.

- Test: none yet
- Level: unit
- State: new (no RFC yet)

#### WASM.SOURCE-2 · What a body may use

A body is AssemblyScript with its standard library. What the compiler refuses is a fatal diagnostic with the compiler's message, at
its line and column in the body:

| Not possible | The compiler says |
| :-- | :-- |
| `any`, union types | `Cannot find name 'any'.`, `Not implemented: union types` |
| a function that uses a variable around it | `Not implemented: Closures` |
| `try` and `catch` | `Not implemented: Exceptions` |
| `document`, `window` and everything else of a browser | `Cannot find name 'document'.` |

A body also declares no import and uses no name starting with `__`. It may read and write its module's memory: it can spoil only its own result, since the consumer
checks what it copies (MODULE-1). The security rules (`SAST`) that are about a browser, evaluation or requests have
nothing to find here. Those about loops, recursion and allocation hold as for the web.

- Test: none yet
- Level: unit
- State: new (no RFC yet)

### A consumer without a browser

#### WASM.CONSUMER-1 · Running a composition natively

A native program does what the SDK does, with the same documents:

1. It holds the root public key, and verifies the key manifest and every document (`signing.md` SIGNING.VERIFY-1).
2. It reads the composition tree and each publication the tree pins, as `sdk.md` SDK.READ-2, SDK.PUBLICATION-1 and SDK.PUBLICATION-2 say.
3. For a dynamic node it takes the build for `wasm`, and refuses the composition when there is none.
4. For a prebuilt node it calls a function of its own, registered under the component's name, with the node's values. Under a component built for `wasm`, that function returns bytes.
5. It runs the children of a node before the node (MODULE-1).

A composition with a document that does not verify is not run at all.

- Test: none yet
- Level: e2e
- State: new (no RFC yet)

#### WASM.CONSUMER-2 · The game

`packages/demo-c` is a small Pac-Man written in C. It shows CONSUMER-1 with nothing of GenoaCMS linked in:

| Part | Where it comes from |
| :-- | :-- |
| the rules, the maze and the drawing | the program |
| `pacmanGame`, the root | a prebuilt component, with the slots `player` and `ghosts` |
| the look of the player and of each ghost | dynamic components built for `wasm`, their colour and other values edited in the CMS |

The program passes a skin the frame number and the direction as `passthrough`: two `u32`, little-endian. It gets the width and the height back, as two `u32`,
and then the pixels as RGBA. Changing a colour in the CMS and building the composition changes the game at its next start. A skin that stops
or returns too few bytes is drawn as a plain square, and the reason is printed.

- Test: none yet
- Level: e2e
- State: new (no RFC yet)

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-1 | WebAssembly is a target of the TypeScript adapter, compiled by AssemblyScript | SOURCE-1, SOURCE-2 | [why](wasm.background.md#d-1) |
| D-2 | A component returns bytes, and gets its children as bytes | MODULE-1, MODULE-2 | [why](wasm.background.md#d-2) |
| D-3 | A module imports nothing | MODULE-4 | [why](wasm.background.md#d-3) |
| D-4 | The limits are built into the module | MODULE-3 | [why](wasm.background.md#d-4) |
| D-5 | How a module is called names no language | MODULE-1, MODULE-2 | [why](wasm.background.md#d-5) |

## Scenarios

### WASM.J-1a · An author writes a skin

SOURCE-1, SOURCE-2, MODULE-4. The body is one of the component's bodies, COMPONENTS.CODE-7.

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
    L-->>A: its message, with the line in the body (SOURCE-2)
  else it compiles
    L-->>P: a module without imports (MODULE-4)
    P-->>A: published
  end
```

### WASM.J-2a · A game shows a composition

CONSUMER-1, CONSUMER-2, MODULE-1, MODULE-2.

```mermaid
sequenceDiagram
  participant G as Game in C
  participant B as Default bucket
  participant M as Skin, a module
  G->>B: the key manifest, the tree, its publications
  G->>G: verify each, or stop (CONSUMER-1)
  loop each frame
    G->>M: input, the values, the frame and the direction (MODULE-1, MODULE-2)
    G->>M: run (MODULE-1)
    M-->>G: width, height, pixels (CONSUMER-2)
  end
```

### WASM.J-2b · A skin that never ends

MODULE-3, CONSUMER-2. The module stops itself with `exhausted` 1. The game draws a plain square, and goes on.
