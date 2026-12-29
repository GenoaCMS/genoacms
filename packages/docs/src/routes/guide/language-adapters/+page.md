---
title: Adding a language
---

Components written in the CMS are authored in some language, checked against that language's safety
rules, and compiled into something a consumer can run. All three are language-specific, and none of
them is a cloud service — so they plug in through a **`LanguageAdapter`** rather than through
`@genoacms/contracts`.

An adapter is registered in `genoa.config` like any other, and a component records which language it
is written in, so the CMS resolves the adapter **from the component** rather than from a global
setting. Two languages can coexist in one instance.

Two adapters ship: `@genoacms/language-adapter-ts` for TypeScript, and
`@genoacms/language-adapter-liquid` for [Liquid templates](/guide/liquid/).

The TypeScript adapter builds for two platforms: `web-esmodule`, a JavaScript module for a browser, and
`wasm`, a [WebAssembly module](/guide/wasm/) that any program can run. The Liquid adapter builds for
`web-esmodule` alone.

## What an author writes, and what the adapter does

An author writes a component's **body**. Everything around it — the entry function, its parameters,
their types and their order — is emitted from the component's header, which is authored in the
registrar.

So an adapter is handed two things and assembles them itself:

```ts
interface SourceRequest {
  body: string           // what the author wrote. Not a whole module.
  shape: ComponentShape  // the parameters, in the order a consumer calls them
}

interface ComponentShape {
  attributes: ComponentHeaderAttributes
  attributeOrder: AttributeReference[]
}
```

**The order is the contract.** A consumer calls a component positionally, so an adapter that emitted
parameters in any other order would produce a component that runs and is wrong — every value landing
in the wrong parameter, with nothing failing to say so.

## The three methods

```ts
interface LanguageAdapter {
  readonly language: string

  analyze: (request: SourceRequest & { platform: string, fetchOrigins: readonly string[] }) => Promise<AnalysisResult> | AnalysisResult
  emitSignature: (request: { shape: ComponentShape, platform: string }) => Promise<SignaturePreview> | SignaturePreview
  compileBundle: (request: CompilationRequest) => Promise<CompilationResult> | CompilationResult
}
```

Each method is given one **platform**, such as `web-esmodule`, and answers for that one alone. The adapter's
descriptor declares which platforms there are. A name or a construct the platform cannot have is a
`fatal` diagnostic, not an exception.

### `analyze`

Checks what the author wrote against the language's safety rules. Runs when a component is
published, behind a human action, and **must not reach the network or the file system** — everything
it needs is in the request.

```ts
interface AnalysisResult {
  diagnostics: Diagnostic[]
}
```

A `fatal` diagnostic stops the publication; a `warning` is reported and does not.

:::caution[`analyze` does not report what a component accepts]
An earlier contract had it **derive** a component's attributes by reading the source. That is gone. A
component's shape is authored in the registrar — identically for a component whose code lives in the
consuming application and one written here — so there is nothing to discover, and an adapter
reporting attributes would be reporting back what it had just been handed.

What went with it was a live hazard, not merely redundant work: re-derivation produced fresh
attributes on every publication, which had to be rematched to the stored ones **by parameter name**
to preserve each attribute's uid. A composition node holds that uid, so a match that failed detached every
composition using the attribute — silently.
:::

### `emitSignature`

Writes out the declaration a body will be wrapped in, so an author can read it.

The editor shows a body and nothing else. Without this, an author writes against parameters that
nothing on screen names.

Each parameter is named by the attribute's **prop name**, `attribute.name`, unchanged — never by its
title or uid. A prop name the language cannot declare is refused with a `fatal` diagnostic, not
altered.

It comes from the adapter rather than the CMS for the same reason assembly does: the syntax, the type
each attribute becomes, and the name each is given are facts about the target language. **A preview
the CMS composed would be a second implementation of the emitter**, free to drift from the one that
actually compiles — exactly the defect emitting the signature exists to remove.

It must produce exactly what `analyze` and `compileBundle` assemble around, or it is a lie an author
writes code against.

### `compileBundle`

Assembles the body into an entry function and compiles it for one platform.

```ts
interface CompilationResult {
  executableCode?: string | Uint8Array   // text or bytes; absent only with a fatal diagnostic
  platformBound: boolean                 // whether the build needs something only its platform has
  diagnostics: Diagnostic[]
}
```

`platformBound` is `true` for a build that runs only where its platform is, as a module that makes DOM
nodes does. It is `false` for a build that any program can run. An adapter answers it in every case,
also with a fatal diagnostic.

Called only after an analysis with no fatal diagnostic. **Producing no `executableCode` is a failure
and must carry a diagnostic saying why** — an empty result with nothing to explain it reads as
"nothing to do", and would publish an empty artifact.

For `web-esmodule`, the compiled bundle's entry point is a **default export**, which is what the SDK calls.

## Diagnostics are in the author's coordinates

```ts
interface Diagnostic {
  severity: 'fatal' | 'warning'
  rule: string      // stable identifier, so it can be cited and suppressed
  message: string   // what is wrong, in the author's terms
  line?: number     // 1-based, as editors count and people read
  column?: number
}
```

An adapter emits a prologue of its own choosing, so a fault the author sees on line 3 of their body
is somewhere else entirely in what was compiled. **The adapter is the only thing that knows the
difference**, so it maps positions back before returning — and drops anything falling inside its own
prologue, which is code the author did not write and cannot fix.

The CMS never sees the assembled source and never computes a position in it.

`line` and `column` are optional in the type and not in practice: a diagnostic an author cannot
locate is a refusal without a reason, and the commit it blocks is then a guess.

## Registering one

```ts
// genoa.config/languages.ts
import { languageProvider } from '@genoacms/config'
import type {} from '@genoacms/language-adapter-ts'

export const languages = {
  providers: [
    languageProvider('@genoacms/language-adapter-ts', { target: 'es2020' })
  ]
}
```

`languages.providers` is a list. You do not name the language there: the adapter declares it. A second
language is a second entry in the list. Two adapters for one language are refused with
`config/duplicate-language`.

The adapter declares its language and its platforms in its descriptor, beside its runtime:

```ts
export default defineLanguageAdapter<TypeScriptLanguageOptions>({
  language: 'typescript',
  platforms: ['web-esmodule', 'wasm'],   // at least one; the first is offered first
  runtime: '@genoacms/language-adapter-ts/runtime',
  validate
})
```

The instance that the runtime creates reports the same `language`. A component records this name.

## How a component gets its language

A component's language is chosen when it is registered, and nothing changes it afterwards. With one
language configured, nobody is asked: the component gets that one.

With several, the dialog that registers a component offers them, with none chosen beforehand. The
agent tool `create_component` takes a `language` argument, and refuses a call without one, listing
the configured names. The code editor shows the component's language beside its name.

A component whose language is taken out of the config stays where it is. It cannot be edited or
published until the language is configured again.

## Targets

A component is written for one or more of its language's platforms, its **targets**, with a body for
each. All are published together. With one platform nobody is asked. With several, the dialog that
registers a component offers them, the first one checked, and the code editor adds and removes them.
An agent names the target in `save_component_source`.

## Names a component may use

A component in TypeScript for `web-esmodule` uses its parameters, what it declares itself, and these
names:

| Group | Names |
| :-- | :-- |
| values | `undefined`, `NaN`, `Infinity` |
| basics | `Object`, `Array`, `String`, `Number`, `Boolean`, `Symbol`, `BigInt`, `Math`, `JSON`, `Date`, `Intl`, `RegExp`, `Map`, `Set`, `WeakMap`, `WeakSet`, `Promise` |
| errors | `Error`, `TypeError`, `RangeError` |
| bytes | `ArrayBuffer`, `DataView`, `Int8Array`, `Uint8Array`, `Uint8ClampedArray`, `Int16Array`, `Uint16Array`, `Int32Array`, `Uint32Array`, `Float32Array`, `Float64Array`, `BigInt64Array`, `BigUint64Array` |
| functions | `parseInt`, `parseFloat`, `isNaN`, `isFinite`, `encodeURI`, `decodeURI`, `encodeURIComponent`, `decodeURIComponent`, `structuredClone`, `atob`, `btoa` |
| text, addresses | `URL`, `URLSearchParams`, `TextEncoder`, `TextDecoder` |
| time | `setTimeout`, `clearTimeout`, `setInterval`, `clearInterval`, `requestAnimationFrame`, `cancelAnimationFrame`, `queueMicrotask`, `performance` |
| page | `Node`, `Element`, `HTMLElement`, `SVGElement`, each name of the form `HTML…Element` or `SVG…Element`, `Event`, `CustomEvent`, `IntersectionObserver`, `ResizeObserver`, `matchMedia` |
| drawing | `Path2D`, `ImageData` |
| data | `FormData`, `Blob`, `AbortController` |
| other | `console`, `crypto` |

```ts
return String(window.location.href)   // refused
return String(self.location.href)     // refused
return String(Math.max(size, 1))      // Math is on the list
```

Any other name is refused when the component is published, also a misspelled one. So are `eval` and
`Function`, which make code from text, the names of the network such as `fetch` (use
`bridge.fetch`), and a call of `require`. A name in a type is not counted.

A component also may not:

- read `constructor`, `__proto__`, `ownerDocument`, `defaultView`, or `Object.setPrototypeOf`;
- change a parameter it was given, or a built-in such as `Array` or `Array.prototype.map`.

Its own values it changes as it likes. A published component keeps running: the rules are asked when
it is published the next time.

For `wasm` there is no list. A module imports nothing, and its compiler refuses a name it does not
know.

## How much work this is

Adding a language is **not a shim**. An adapter emits that language's syntax for a component's
parameters, applies a safety ruleset to the result, and compiles it — a parser, the rules, and a
compiler.

That is a different order of work from porting the **verifier**, which contains no analysis at all
and is what
[the verification specification](/reference/sdk/documents/) describes. A second-language *consumer*
is a weekend; a second-language *adapter* is not.
