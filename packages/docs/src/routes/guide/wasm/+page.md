---
title: Components for WebAssembly
---

A component in TypeScript can be built for `wasm`: a small module that any program can run, without a
browser. It gets the values of its attributes and returns bytes. What the bytes mean is agreed between
the component and the program that runs it: pixels, a text, a level of a game.

The body is written in TypeScript's syntax and compiled by [AssemblyScript](https://www.assemblyscript.org)
0.28.21, a strict subset of TypeScript with a standard library of its own. Its documentation describes the
newest version, which may differ.

A website does not show such a component yet. Until the SDK can run it, a site refuses its composition with
`publication-unsupported-platform`.

## Adding the target

Register a component, choose **Code it here** and `typescript`, and check `wasm` among the targets. A
component can have `web-esmodule` and `wasm`, with a body for each. In the code editor you can also add the
target later. An agent names it in `save_component_source`.

A component fits under a component only if it has a build for every platform the one above it is built for.

## The signature

The editor shows the declaration your body is wrapped in. Each attribute is a parameter, named by its prop
name, and `passthrough` comes last:

```text
export default function component (
  color: string,
  related: DocumentReference[],   // { collection: string, id: string }
  children: Uint8Array[],
  passthrough: Uint8Array
): Uint8Array {
```

| Attribute type | Type in the body |
| :--- | :--- |
| Boolean | `bool` |
| Number | `f64` |
| String, Text, Markdown | `string`. Markdown arrives as HTML |
| Link, Storage resource | `string[]`, the URLs |
| Document reference | `DocumentReference[]`, the collection and the `id` of each |
| Components | `Uint8Array[]`, what each child returned, in the order of the slot |

`passthrough` holds the bytes the program passes in, empty when it passes none. There is no `dom` and no
`bridge`. A prop name cannot be `of`, nor any name that is refused for the web.

## A body

This is a skin of 16 by 16 pixels. It takes its colour from the attribute `color`, and the number of the
frame from the first byte of `passthrough`:

```ts
const SIZE = 16

function shade (frame: i32): u8 { return <u8>(128 + frame % 64) }

const frame: i32 = passthrough.length > 0 ? <i32>passthrough[0] : 0
const sprite = new Uint8Array(SIZE * SIZE * 4)
for (let i = 0; i < sprite.length; i += 4) {
  sprite[i] = color == 'red' ? 255 : shade(frame)
  sprite[i + 3] = 255
}
return sprite
```

The body must return a `Uint8Array`.

### Functions and classes

Functions, classes, enums, interfaces, types and each `const` whose value is a number, a text or a boolean
written out, belong to the whole module when they stand outside any block of the body. So they can use each
other in any order, and call themselves. They do not see the attributes: pass to them what they need.

```ts
function even (n: i32): bool { return n == 0 ? true : odd(n - 1) }
function odd (n: i32): bool { return n == 0 ? false : even(n - 1) }

const out = new Uint8Array(1)
out[0] = even(passthrough.length) ? 1 : 0
return out
```

### Writing numbers into bytes

A number that takes more than one byte is written with a `DataView`. The last argument, `true`, puts the
least significant byte first. This returns a width and a height, each in 4 bytes, and then the pixels:

```ts
const width: u32 = 8
const height: u32 = 8
const picture = new Uint8Array(8 + width * height * 4)
const view = new DataView(picture.buffer)
view.setUint32(0, width, true)
view.setUint32(4, height, true)
for (let i = 8; i < picture.length; i++) picture[i] = 255
return picture
```

To return a text, encode it as UTF-8:

```ts
return Uint8Array.wrap(String.UTF8.encode('Hello'))
```

## What is not possible

The compiler's message is shown when you publish, with the line and column in your body:

| Not possible | Message |
| :--- | :--- |
| `any`, union types | `Cannot find name 'any'.`, `Not implemented: union types` |
| A function that uses a variable around it | `Cannot find name '<variable>'.` or `Not implemented: Closures` |
| `for … of` | `Not implemented: Iterators` |
| Memory by its address: `load`, `store`, `memory`, `changetype`, `unchecked` | `Operation is unsafe.` |
| `try` and `catch` | `Not implemented: Exceptions` |
| A name that starts with `__` | `A body cannot use the name "<name>".` |
| A decorator, such as `@inline`; only `@operator` is possible | `A body cannot use the decorator "@inline".` |
| Closing the function with `}` | `A body cannot close the function it stands in. Remove this }.` |
| Code that AssemblyScript reads otherwise than TypeScript, such as `/[/; while (true) {} /]/` | `The compiler reads this code otherwise than TypeScript does. Write it another way.` |

A module imports nothing, so it has no clock, no randomness, no network and no output but its result.
`Math.random()`, `Date.now()`, `console.log`, `trace` and a declared external function are refused with
`A component cannot import.` Pass in what the component needs through `passthrough`.

`document`, `window`, `eval` and `import` are refused as for the web. A function that nothing calls is not
compiled, so a mistake in it is not reported.

If the compiler takes over 20 seconds, or cannot finish a body, publishing fails with
`The compiler was stopped`. A body that makes the compiler work without end, such as a generic function that
calls itself with a larger type each time, does this.

## Limits

The ceilings of your [security configuration](/guide/config/services/#Authorization-and-security) are
built into the module, so they hold in every program that runs it.

| Ceiling | What it counts | When it is reached |
| :--- | :--- | :--- |
| `maxFuel` | each turn of a loop, and each call of the component and of a function you write, constructors and accessors among them | the module stops, `exhausted` is 1 |
| `maxDepth` | how deep those calls nest | the module stops, `exhausted` is 2 |
| `maxAllocation` | the memory, in pages of 64 KiB | the module stops, `exhausted` is 0 |

Reading or writing a field counts nothing. What a function of the standard library does inside is not
counted either, so sorting a large array counts as nothing. A call that leaves out an argument whose default
has to be computed may count two.

A module keeps what a body puts into a static field until its instance is thrown away. So two programs can
show different things.
