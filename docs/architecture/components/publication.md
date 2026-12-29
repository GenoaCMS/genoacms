---
type: architecture
title: Component code and publication
codes: [CODE, HISTORY, PUBLICATION]
verified: a26a8985
---

# Component code and publication

## Overview

How a dynamic component's code is written, how changes of a header, a body or a composition are undone, and how a
component is **published**: its description, and its compiled code when it has some, signed as one document
that is written once.

```mermaid
flowchart LR
  editor[Code editor] -->|body, CODE| source[(source definition)]
  source & header[(header)] --> publish[Publish, PUBLICATION]
  publish -->|analyze, compile, PUBLICATION-3| language[Language adapter]
  publish -->|signed, written once, PUBLICATION-4| publication[(publication)]
  publish -->|rewritten, PUBLICATION-5| pointer[(pointer to the latest)]
  editor -->|each save is a step, HISTORY-1| history[(history)]
  click header "catalog.md"
```

### Open findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-21 | **A save may hand back a version it did not write (HISTORY-2).** Saving a body or a header writes conditionally on the version the editor holds, then reads the stored version in a second call, because the storage contract's `uploadObject` returns nothing (`contracts/storage.md`). A save by someone else that lands between the two is the version the editor receives, so the editor's next save overwrites that other save without a conflict. Found 2026-11-02 while making the save's reads parallel. Fixing it needs `uploadObject` to return the version it wrote. | open |
| F-23 | **The allocation guard charges only two shapes, so a component can allocate without bound inside its ceilings (PUBLICATION-3).** The TypeScript adapter charges the length passed to `Array`, a typed array or `ArrayBuffer`, and the right side of a `+=` inside a loop. A size passed to a standard-library call is not charged: `'x'.repeat(n)` and `Array.from({ length: n })` allocate `n` with nothing spent. A string doubled by `s = s + s` in a loop is not charged either, and spends one unit of fuel per iteration, so doubling `'ab'` 40 times asks for 2^41 characters with 40 fuel spent. No statement specifies the guards, so none is contradicted; PUBLICATION-3 says only that the ceilings are compiled in. Found 2026-11-13 by running `injectGuards` on these shapes. | open |
| F-55 | **A body for the web with a certain regular expression cannot be published, and the author does not see why.** Breaks CONTRACT.LANGUAGE-1, by which an adapter answers with a diagnostic and does not throw. With the flag `v` a class can stand in a class, as in `/[[/]a]/v`. TypeScript 5.9 reads the text up to the first slash after the inner class, so the adapter's own code does not fit in, and it throws instead of answering. Nothing uncounted runs. Older than RFC-0098. Found 2026-12-27 by its review. | open |
| F-56 | **Code of a component for the web can still reach the page around it, and run without any limit.** Breaks the purpose of the security rules (`SAST-01`, `SAST-02`, `SAST-05`), which no document lists yet. They refuse names one by one, such as `window` and `eval`, and miss others for the same things: `self`, `top`, `parent`, `frames`, `cookieStore`, `sessionStorage`, `location`. So `self['ev' + 'al']('…')` is published and runs. `WebAssembly` is missing too: a loop in its bytes spends nothing. It takes the permission to write components. Older than RFC-0098. Found 2026-12-27 by its second independent check. The author decided the same day: a list of the names a component may use replaces the lists of refused ones, in an RFC of its own after RFC-0100. | open |

## Specification

### Source

#### COMPONENTS.CODE-1 · A source definition

A definition is `{ uid, language, targets }`, where `targets` is CODE-7's. `uid` is the header's, and `language` selects the language adapter
configured for it. A component is created with the `language` of CODE-6, and for each chosen target an empty `body`, `publishedBody` and
`publishedSignature`. A stored definition that matches neither this nor CODE-8 fails the read with `Invalid component definition: <uid>`.

- Test: `packages/core/src/lib/script/components/catalog.test.ts`, `packages/core/src/lib/script/components/language.creation.test.ts`, `packages/core/src/lib/script/components/editor/editing.server.test.ts`
- Level: unit

#### COMPONENTS.CODE-2 · Opening a component's source

`/components/editor/<uid>` shows the target the address names (CODE-7), its body, its signature preview (CODE-3) and the history
depth, which is the component's and not the target's. A
reference with no header answers 404 `components/no-such-component: <uid> does not exist.`; a
prebuilt component answers 404 `components/no-such-component: <uid> is a prebuilt component. …`.

- Test: `packages/core/src/lib/script/components/catalog.test.ts`, `packages/core/src/lib/script/components/editor/io.test.ts`, `packages/core/src/lib/script/components/editor/editing.server.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

#### COMPONENTS.CODE-3 · The signature preview

The preview is the language adapter's `emitSignature` of the header's `attributes` and
`attributeOrder` and the target's platform: the declaration a body is wrapped in, as text, and the diagnostics that stop the
shape being emitted. It is returned, not raised, when it has diagnostics.

The `typescript` adapter declares one parameter per attribute, in `attributeOrder`, before the
reserved arguments (`sdk.md` SDK.RENDER-2). A parameter's name is the attribute's prop name,
`attribute.name`, unchanged (CATALOG-15). Neither `schema.title` nor `uid` names a parameter.

An attribute whose prop name cannot name a parameter gets none, and one `fatal` diagnostic. Its
`type` is `language-rule`, and the first matching row decides it:

| Prop name | `rule` | `message` |
| :-- | :-- | :-- |
| empty | `unnameable-attribute` | `One attribute has no prop name yet. Set one in the registrar, and it becomes a parameter.` |
| of invalid syntax (CATALOG-15) | `unnameable-attribute` | `The prop name "<name>" cannot be a parameter name. A prop name must start with an ASCII letter and contain only ASCII letters, digits, or underscores.` |
| reserved by CATALOG-15, or `bridge` or `dom` | `reserved-parameter-name` | `The prop name "<name>" is reserved and cannot name a parameter. Choose another prop name.` |
| a reserved word of TypeScript | `reserved-parameter-name` | `The prop name "<name>" is a reserved word in TypeScript and cannot name a parameter. Choose another prop name.` |
| taken by an earlier parameter | `colliding-attribute-names` | `More than one attribute has the prop name "<name>". Each attribute must have a unique prop name.` |

The reserved words of TypeScript are these:

```text
arguments await break case catch class const continue debugger default delete do else enum
eval export extends false finally for function if implements import in instanceof interface
let new null package private protected public return static super switch this throw true try
typeof var void while with yield
```

- Test: `packages/core/src/lib/script/components/catalog.test.ts`, `packages/language-adapter-ts/src/emit.test.ts`, `packages/language-adapter-ts/src/sast/rules/declaredBounds.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

#### COMPONENTS.CODE-4 · Saving a body

The remote form `saveComponentRemote({ uid, target, body, version })` writes the body of that target and records the step (HISTORY-1). Two
commands change the targets, and record a step too. All three are conditional on `version` (HISTORY-2). Saving leaves `publishedBody` and `publishedSignature` as they are:

| Call | Answer on success |
| :-- | :-- |
| `saveComponentRemote`, for a target the component has | `{ status: 'success', text: 'Code saved', historyLength, futureLength, version }` |
| `addComponentTarget({ uid, target, version })` | `{ status: 'success', text: 'Target added', version }` |
| `removeComponentTarget({ uid, target, version })` | `{ status: 'success', text: 'Target removed', version }` |

| Case | Refusal, `{ status: 'fail', text }` |
| :-- | :-- |
| a `uid` that is no UUID, an empty `target`, a member missing or no string | `Invalid data` |
| saving or removing a target the component does not have | `components/unknown-target: <platform>` |
| adding a target it already has | `components/target-exists: <platform>`, and its body stays |
| any other error, such as those of CODE-7 | its message |

After adding a target the editor shows it, and after removing one the first that is left. Removing asks `Remove the target <platform> and its code?`
first. Both wait until the body shown is saved, as undo and redo do. None of this is shown while the component has one target and no other can be
added, and the only target left has no `Remove target`. The form actions `undo` and `redo` of `/components/editor/<uid>` take the form field `version` and
step its history.

- Test: `packages/core/src/lib/script/components/catalog.test.ts`, `packages/core/src/lib/script/components/editor/editing.server.test.ts`, `packages/core/src/lib/script/activity/denials.server.test.ts`, `packages/core/src/routes/(admin)/components/editor/[componentId]/TargetBar.browser.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

#### COMPONENTS.CODE-5 · Leaving with unsaved changes

While the body in the editor differs from the body last loaded or saved, navigating within the CMS
asks `You have unsaved changes. Leave this page and discard them?` and, when declined, stays on the
page with the body unchanged, and leaving the page (closing, reloading, an external link) triggers
the browser's `beforeunload` prompt. The guard is the one COLLECTIONS.EDITOR-3 describes (`collections.md` COLLECTIONS.D-10).

- Test: `packages/core/e2e/components.test.ts`
- Level: e2e

#### COMPONENTS.CODE-6 · A component's language

Registering a dynamic component (CATALOG-6) takes its `language`, one of the languages the host has configured
(`host.md` HOST.SERVICE-10). Nothing changes it afterwards. `createComponent({ name, type, language })` and the agent
tool `create_component` (`agent-access.md` AGENT.TOOL-3) take it alike:

| `type` | `language` | Outcome |
| :-- | :-- | :-- |
| `dynamic` | a configured one | the definition is created with it (CODE-1) |
| `dynamic` | absent, and one is configured | that one |
| `dynamic` | absent, and none is configured | refused with `language/not-configured: No language adapters are configured at all.` |
| `dynamic` | absent, and several are configured | refused with `components/language-required: choose one of <names, comma-separated>.` |
| `dynamic` | one that is not configured | refused with the message of `language/not-configured` (HOST.SERVICE-5) |
| `dynamic` | the empty text | refused as an invalid argument |
| `prebuilt` | any | refused as an invalid argument |

Checking it constructs no adapter. A refusal writes nothing, and to an agent it is a refusal, not an unexpected failure
(`agent-access.md` AGENT.ENDPOINT-4). The dialog that creates a dynamic component offers the languages to choose from when several
are configured, with none chosen beforehand, and does not ask when there is one. The code editor shows the component's language.

- Test: `packages/core/src/lib/script/components/editor/languageChoice.test.ts`, `packages/core/src/lib/script/components/language.creation.test.ts`, `packages/core/src/lib/script/mcp/tools/components.test.ts`, `packages/core/src/routes/(admin)/components/registrar/CreateComponentHeader.browser.test.ts`, `packages/core/src/routes/(admin)/components/editor/[componentId]/ComponentBodyEditor.browser.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

#### COMPONENTS.CODE-7 · A component's targets

A dynamic component has one or more **targets**: platforms its language's adapter declares (`contracts/adapter-model.md`
CONTRACT.ADAPTER-1). Each has a body of its own, and all share the header's attributes:

```ts
interface ComponentDefinition {
  uid: string
  language: string
  targets: Record<string, {              // keyed by platform, at least one
    body: string
    publishedBody: string
    publishedSignature: string
  }>
}
```

| Action | Outcome |
| :-- | :-- |
| creating a component in a language with one platform | it gets that target, and nobody is asked |
| creating one in a language with several | the targets are chosen, the first declared one already marked |
| adding a target | it starts with an empty body |
| removing a target | its body goes too, and undo brings both back (HISTORY-1) |
| removing the last target, or creating a component with none | refused with `components/target-required: a dynamic component needs at least one target.` |
| a platform the adapter does not declare | refused with `components/unknown-target: <platform>` |

Targets stand in the order of the declared platforms. One the adapter has ceased to declare stands last, can be removed, and shows that
refusal in place of its signature.

Changing targets needs `components:code`, conditional on the version (HISTORY-2). The code editor shows the target its address
names, `/components/editor/<uid>?target=<platform>`, or else the first, with its signature (CODE-3) and its body. Choosing another
one is a navigation (CODE-5). Saving a body (CODE-4) names its `target`. What is published stays until the next publication.

- Test: `packages/core/src/lib/script/components/editor/targets.test.ts`, `packages/core/src/lib/script/components/editor/editing.server.test.ts`, `packages/core/src/lib/script/components/language.creation.test.ts`, `packages/core/src/lib/script/components/publication/targets.test.ts`, `packages/core/src/routes/(admin)/components/editor/[componentId]/TargetBar.browser.test.ts`, `packages/core/src/routes/(admin)/components/registrar/CreateComponentHeader.browser.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

#### COMPONENTS.CODE-8 · Components from before targets

A definition stored before targets existed holds one `body`, `publishedBody` and `publishedSignature`. It is read as one target, the
first platform of its language's adapter, with an empty history: the steps recorded before are never applied. The next save or publication writes `targets`.

A dynamic component whose pointer has no `builds` (PUBLICATION-8) was published before targets existed. That publication is not read any
more. The component can be published again though nothing changed (PUBLICATION-2).

- Test: `packages/core/src/lib/script/components/editor/editing.server.test.ts`, `packages/core/src/lib/script/components/publication/targets.test.ts`
- Level: unit

#### COMPONENTS.CODE-9 · A body stays inside its function

The body of a component in TypeScript is what stands inside the function the adapter declares around it (CODE-3, `wasm.md` WASM.SOURCE-1). A body whose `}` closes that function
is refused by the analysis and by the compilation, for every platform, with a `fatal` diagnostic of the rule `body-closed` at that `}`:
`A body cannot close the function it stands in. Remove this }.` So the limits, which are put into that function, hold for all of the body.

- Test: `packages/language-adapter-ts/src/sast/closed.test.ts`
- Level: unit

#### COMPONENTS.CODE-10 · What the limits count

In a component in TypeScript built for `web-esmodule`, each of these spends one of `maxFuel`:

- a turn of a loop
- a call of a function the body writes: a function, an arrow, a method, a getter, a setter or a constructor
- a default of a parameter, also one inside a pattern, or the first value of a field, when it is computed. A literal is not, and neither is a function written there

`maxDepth` is how deep those calls may nest. A computed default or first value counts as a call there too. What a function of the browser or of the language does inside is not counted. For `wasm` see `wasm.md` WASM.MODULE-3, and for allocation F-23.

- Test: `packages/language-adapter-ts/src/guards/inject.test.ts`
- Level: unit

#### COMPONENTS.CODE-11 · Names a component for the web may use

A body in TypeScript for `web-esmodule` uses the parameters of its signature (CODE-3), what it declares itself, and these names:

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

Any other name is refused with a `fatal` diagnostic where it stands, once for each use. The first matching row decides it:

| Name | `rule` | `message` |
| :-- | :-- | :-- |
| `eval`, `Function` | `SAST-01` | `"<name>" turns text into code, so what runs is not what was signed. It is not available to a component.` |
| `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `Worker`, `SharedWorker`, `Image`, `importScripts` | `SAST-05` | `"<name>" reaches the network directly. Use the data bridge, which checks a request against the origins this instance allows.` |
| `require`, called | `SAST-04` and `SAST-06` | those of `import()`, with its argument as written |
| any other | `SAST-02` | `"<name>" is not declared here, and is not a name a component may use. A component gets everything else as a parameter.` |

In a message the name stands between backticks. A name in a type is not counted, since nothing of a type runs. A declaration that leaves nothing in the build,
such as `declare const self: any` or a function without a body, declares nothing. In `HTML…Element` the middle is ASCII letters, the first of them a capital.

- Test: none yet
- Level: unit
- State: new (RFC-0101)

#### COMPONENTS.CODE-12 · What a component may not reach or change

In a body in TypeScript, for every platform, each of these is a `fatal` diagnostic:

| What the body does | `rule` |
| :-- | :-- |
| reads `constructor` or `__proto__` | `SAST-03` |
| reads `ownerDocument` or `defaultView`, which lead from a node to the page | `SAST-02` |
| changes a member of a parameter of the signature, at any depth, or calls an array-changing method on one | `SAST-11` |
| changes a name CODE-11 allows, or a member of it the same way: `Array.prototype.map = other` | `SAST-03` |
| gives one of those two to `Object.assign`, `Object.defineProperty` or `Object.defineProperties` as the object to change | the rule of its row |
| reads `setPrototypeOf` of `Object` | `SAST-03` |

A member is **read** as `a.b`, as `a['b']` with the name written out, or in a pattern, `const { b } = a`. It is **changed** by an assignment of any kind, also one
through a pattern or the head of a `for`, by `++` and `--`, and by `delete`. Comparing it changes nothing. The body's own functions may change what they are given.

These rules see what is written where it stands, and follow no value (D-52). So `a['constr' + 'uctor']` is not refused, though it reaches the page. Nor is a change to a parameter through another variable,
or to what `Object.getPrototypeOf` answers.

- Test: none yet
- Level: unit
- State: new (RFC-0101)

### History

#### COMPONENTS.HISTORY-1 · Undo and redo

A history is `{ history: Step[], future: Step[] }`, where a step is the list of `deep-diff`
differences between two states. Saving computes the step from the state storage held before to the
state saved; when there is a difference it is appended to `history` and `future` is emptied, and
otherwise the history is unchanged. The first save of a header records nothing. Undo reverts the
last step of `history` on the stored state and moves it to the end of `future`; redo applies the
last step of `future` and moves it back. Undo with an empty `history` and redo with an empty
`future` change nothing. For a header and a body they then write nothing; a composition entry is written
anyway (COMPOSITION-7). The state is written before its history. An absent history is empty, and one whose
`history` or `future` is not an array is replaced by an empty one, with a console warning.

- Test: `packages/core/src/lib/script/components/componentHeader/editing.server.test.ts`, `packages/core/src/lib/script/components/componentHeader/io.server.test.ts`, `packages/core/src/lib/script/components/editor/editing.server.test.ts`, `packages/core/src/lib/script/components/layout.test.ts`, `packages/core/src/lib/script/components/composition/entry/history.test.ts`, `packages/core/src/lib/script/undoRedo/index.test.ts`, `packages/core/e2e/components.test.ts`, `packages/core/e2e/compositions.test.ts`
- Level: unit, e2e

#### COMPONENTS.HISTORY-2 · Saves are conditional

Every read of a header, a source definition or a composition entry for editing returns its storage
version (`contracts/storage.md` CONTRACT.STORAGE-6), and every save of it, undo and redo included, writes on
condition that the object still has that version. An undo or redo with nothing to step writes
nothing, but still compares the version, after a read. When the version does not match, nothing is
written, no step is recorded, and the save fails with an error whose message is
`conflict/modified-since: <object> has changed since version <version>; read it again.`, where
`<object>` is `component <uid>`, `component source <uid>` or `composition <name>`. An object read without a
version cannot be saved: the save fails with an error whose message starts with
`storage/unversioned:`. A successful save returns the new version.

| Surface | Carries the version | On a conflict |
| :-- | :-- | :-- |
| `updateComponent` (CATALOG-8), `saveComponentRemote`, `addComponentTarget` and `removeComponentTarget` (CODE-4) | an argument `version`; the result carries the new one | `{ status: 'fail', text }` with the message; the screen shows `Changed elsewhere. Reload to see the latest version.` |
| the composition commands `saveComposition`, `buildComposition`, `undoComposition`, `redoComposition`, `setPreviewURL` and `setWebhookURLs` (COMPOSITION-4, COMPOSITION-6, COMPOSITION-7, COMPOSITION-18) | the member `version`; the answer carries the new one | `{ ok: false, status: 409, reason }` with the message; the screen shows the same text |
| the undo and redo actions of the registrar and the editor | the form field `version` | 409 `{ reason }` with the message |

- Test: `packages/core/src/lib/script/components/conflict.test.ts`, `packages/core/src/lib/script/components/editor/editing.server.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

### Publication

#### COMPONENTS.PUBLICATION-1 · Publishing

The remote form `publishComponentRemote({ componentId, note })`, where `componentId` is a UUID and
`note` a string, publishes in this order, and writes nothing before the last step:

```pseudo
check permissions (CATALOG-11)
read the header            — none: components/no-such-component: <uid> does not exist.
read the definition (dynamic) and the pointer
apply PUBLICATION-2
refuse an unqualified prop name (PUBLICATION-4)
publicationId = random UUID; publishedAt = now (ms since epoch)
dynamic: read the security policy once; analyze (PUBLICATION-3); compile (PUBLICATION-3); emit the signature
sign the publication (PUBLICATION-4) with the current subordinate key
write the publication once, then the pointer and, for a dynamic component, the definition (PUBLICATION-5)
```

The publisher is the principal's subject, never a value of the request.

- Test: `packages/core/src/lib/script/components/publication/index.test.ts`, `packages/core/src/lib/script/components/publication/publishing.test.ts`, `packages/core/src/lib/script/components/publication/user.server.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

#### COMPONENTS.PUBLICATION-2 · No change, no publication

A component may be published when it has no pointer, or when the pointer's `headerDigest` differs
from the description's digest, or when the publication envelope named by the pointer is absent,
unparseable, or signed by a key that no longer resolves in the key manifest (`signing.md` SIGNING.VERIFY-1),
or, for a dynamic component, when the pointer has no `builds`, the platforms of `builds` are not those of its targets, or a
target's `body` differs from its `publishedBody`, or the text of its emitted signature from its `publishedSignature`. Otherwise publishing is refused with `Nothing has changed
since the last publication: neither the component's description nor, where it has one, its code.`
The description's digest is the lowercase hex of SHA-256 over the RFC 8785 form of `{ type, name,
attributes, attributeOrder }`.

- Test: `packages/core/src/lib/script/components/publication/index.test.ts`, `packages/core/src/lib/script/components/publication/payload.test.ts`, `packages/core/src/lib/script/components/publication/publishing.test.ts`, `packages/core/src/lib/script/components/publication/targets.test.ts`
- Level: unit

#### COMPONENTS.PUBLICATION-3 · Analysis and compilation

For each target, the language adapter of the definition's `language` analyzes `{ body, shape, platform, fetchOrigins }` and
compiles `{ body, shape, platform, ceilings, fetchOrigins }`, where `shape` is the header's
`attributes` and `attributeOrder`, `platform` the target's, and `ceilings` and
`fetchOrigins` come from the one reading of the security policy. The first `fatal` diagnostic of
either refuses the publication with its message, followed by ` (line <l>)` or
` (line <l>, column <c>)` when it has them. A compilation with no code and
no fatal diagnostic refuses with `The adapter for '<language>' returned no code and gave no reason`. The
analysis's warnings are returned to the publisher (PUBLICATION-6).

- Test: `packages/core/src/lib/script/components/publication/index.test.ts`, `packages/core/src/lib/script/components/publication/publishing.test.ts`, `packages/language-adapter-ts/src/sast/rules/declaredBounds.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

#### COMPONENTS.PUBLICATION-4 · The publication

A publication is a signed envelope of the type `genoacms.componentPublication.v1`, signed by the
current subordinate key, as COLLECTIONS.CATALOG-7 describes the envelope:

```ts
interface ComponentPublication {
  uid: string
  publicationId: string
  publisherId: string          // AuthContext.subject of the publisher
  publishedAt: number          // ms since epoch
  note: string                 // may be empty
  type: 'prebuilt' | 'dynamic'
  name: string
  attributes: Record<string, Attribute>
  attributeOrder: string[]
  executables?: PublishedExecutable[]   // PUBLICATION-8, one for each target; absent, never empty, for a prebuilt component
}
```

Building it refuses, before signing, when any of these holds:

| Case | Outcome |
| :-- | :-- |
| Blank `uid`, `publicationId`, `publisherId`, `name`, or `platform` | Refused |
| Timestamp that is not a finite number | Refused |
| Prebuilt component with `executables`, or dynamic component with none | Refused |
| Empty `executableCode`, non-positive/non-integer ceilings, or duplicate platform | Refused |
| An `encoding` other than `text` and `base64`, or a `platformBound` that is no boolean | Refused |
| Attribute with a `schema.title` whose `name` is empty (`''`) | Refused with `components/missing-prop-name: attribute "<title>" (<uid>) has no prop name. Set a prop name on every attribute before publishing.` |
| Attribute whose `name` is empty and `schema.title` empty or absent | Refused with `components/missing-prop-name: attribute <uid> has no prop name. Set a prop name on every attribute before publishing.` |
| Attribute whose `name` is invalid, reserved, or duplicated (CATALOG-15) | Refused with the exact CATALOG-15 message (`components/invalid-prop-name:`, `components/reserved-prop-name:`, or `components/duplicate-prop-name:`) |

Prop names of both component kinds are checked in `attributeOrder` in the order missing, invalid
syntax, reserved, duplicate. Each attribute is checked for all four before the next, and the first violation is reported. Publishing checks them before PUBLICATION-3's analysis, so both kinds are refused with these messages (PUBLICATION-1).

- Test: `packages/core/src/lib/script/components/publication/index.test.ts`, `packages/core/src/lib/script/components/publication/payload.test.ts`, `packages/core/src/lib/script/components/publication/publishing.test.ts`, `packages/core/src/lib/script/mcp/tools/components.test.ts`, `packages/core/e2e/components.test.ts`, `packages/core/e2e/compositions.test.ts`
- Level: unit, e2e

#### COMPONENTS.PUBLICATION-5 · Writing a publication

The publication is written at the path its own `uid` and `publicationId` name, only if no object is
there; one that is fails with an error whose message starts with `components/publication-exists:`.
Then, in either order, the pointer is written, and for a dynamic component the definition. Each target that was published and that it
still has gets `publishedBody`, the body that was compiled, and `publishedSignature`, the signature it was compiled around:

```ts
interface PublishedComponent {   // the pointer
  uid: string
  publicationId: string          // the latest publication
  publisherId: string
  publishedAt: number
  note: string
  headerDigest: string           // PUBLICATION-2
  builds?: Array<{ platform: string, platformBound: boolean }>   // PUBLICATION-8; absent for a prebuilt component
}
```

The definition is read again for this and written on its version (HISTORY-2), so a body or a target saved while the component was being
published stays. When it keeps changing, those two members are left as they were: the publication stands, and the component can be
published once more though nothing changed.

A pointer read failing with `ObjectNotFoundError` is no pointer; any other storage failure
propagates. A stored pointer that is not valid flatted or does not match fails the read with
`Invalid publication record for component <uid>`.

- Test: `packages/core/src/lib/script/components/publication/index.test.ts`, `packages/core/src/lib/script/components/publication/publishing.test.ts`, `packages/core/src/lib/script/components/publication/targets.test.ts`, `packages/core/e2e/components.test.ts`, `packages/core/e2e/compositions.test.ts`
- Level: unit, e2e

#### COMPONENTS.PUBLICATION-6 · What publishing answers

`publishComponentRemote` answers `{ status: 'success', text: 'Component published', publicationId,
publishedAt, warnings }`, where each warning is `{ platform?, rule, message, line? }`. `platform` is the target it is about, present when the
component has several, and the screen then shows it before the message. It answers
`{ status: 'fail', text: 'Invalid data' }` for an invalid argument, throws `PermissionDeniedError`
when denied (matching `collections.md` COLLECTIONS.DOCUMENT-5 and CATALOG-6), and answers `{ status: 'fail', text }` with
the error's message for every other refusal.

- Test: `packages/core/src/lib/script/components/publication/publishing.test.ts`, `packages/core/src/lib/script/components/publication/index.test.ts`, `packages/core/src/lib/script/components/publication/targets.test.ts`, `packages/core/src/routes/(admin)/components/registrar/[componentId]/PublishComponent.browser.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

#### COMPONENTS.PUBLICATION-7 · Composable components

The components a composition may be composed from are the valid headers whose component has a pointer, in
the catalog's order, of either kind. The composition screens offer only these, filtered for a slot by its
`items.enum` when that is a non-empty list. The composition editor renders without waiting for the
composable components. Until they arrive, the slot picker shows `Loading components...`; when they
cannot be read, it shows `Could not load components: <message>`, where `<message>` is the error
message that reaches the browser (`Internal Error` in production through `handleError`).

Each dynamic component comes with the `builds` of its pointer (PUBLICATION-8). One whose pointer cannot be read stays in the list, and the
editor does not judge it. The slot picker leaves out the components that `compositions/does-not-fit` (COMPOSITION-25) would refuse there. When
none is left of those the slot accepts, it shows `None of the components this slot accepts can run under <component above>.`

- Test: `packages/core/src/lib/script/components/publication/composition.test.ts`, `packages/core/src/lib/script/components/composition/compositions.test.ts`, `packages/core/src/routes/(admin)/components/compositions/ComposableComponentsState.browser.test.ts`, `packages/core/src/routes/(admin)/components/compositions/CreateComposition.browser.test.ts`, `packages/core/src/routes/(admin)/components/compositions/[compositionName]/[nodeUid]/Editor/types/Components.browser.test.ts`, `packages/core/src/routes/(admin)/components/compositions/[compositionName]/CompositionTree.browser.test.ts`, `packages/core/e2e/compositions.test.ts` (unverified: e2e fault injection for the loading and failure states)
- Level: unit, e2e

#### COMPONENTS.PUBLICATION-8 · Publishing every target

Publishing analyzes and compiles each target of the component with its own body (PUBLICATION-3), and writes one publication that holds a
build of each (PUBLICATION-4):

```ts
interface PublishedExecutable {
  platform: string
  executableCode: string                 // text, or base64 with padding (RFC 4648, section 4)
  encoding: 'text' | 'base64'            // base64 when the adapter answered bytes
  platformBound: boolean                 // contracts/language.md CONTRACT.LANGUAGE-2
  compiledAt: number
  ceilings: { maxFuel: number, maxDepth: number, maxAllocation: number }
}
```

Targets are analyzed and compiled in their order (CODE-7). A fatal diagnostic of any target refuses the whole publication, with `<platform>: ` before its message
when the component has several, and a warning (PUBLICATION-6) then carries its `platform`. There is something to publish when the
set of targets, or any target's body or signature, differs from what was published (PUBLICATION-2). The pointer (PUBLICATION-5) also holds
`builds: Array<{ platform, platformBound }>`, in the same order, so that COMPOSITION-25 is decided without reading publications.

- Test: `packages/core/src/lib/script/components/publication/targets.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-4 | A description and its history are separate objects, and the description is written first | CATALOG-1, HISTORY-1 | [why](publication.background.md#d-4) |
| D-5 | A step is recorded against what storage holds, never against what the client says | HISTORY-1 | [why](publication.background.md#d-5) |
| D-6 | A dynamic component has one draft and no commits | CODE-1 | [why](publication.background.md#d-6) |
| D-7 | A release is one signed document, written once | PUBLICATION-4, PUBLICATION-5 | [why](publication.background.md#d-7) |
| D-8 | No change, no publication | PUBLICATION-2 | [why](publication.background.md#d-8) |
| D-9 | The language adapter assembles and compiles; core never sees assembled source | PUBLICATION-3, CODE-3 | [why](publication.background.md#d-9) |
| D-30 | A dynamic component's parameter is its prop name, or nothing | CODE-3, PUBLICATION-1 | [why](publication.background.md#d-30) |
| D-46 | A dynamic component's language is chosen when it is created, and never changes | CODE-6 | [why](publication.background.md#d-46) |
| D-49 | A component is built for several targets, each from a body of its own | CODE-7, CODE-8, PUBLICATION-8 | [why](publication.background.md#d-49) |
| D-52 | The rules for TypeScript stop mistakes and direct use. Whoever needs more uses Liquid | CODE-11, CODE-12 | [why](publication.background.md#d-52) |

## Scenarios

### COMPONENTS.J-2a · A user codes a dynamic component

CODE-2, CODE-3, CODE-4, HISTORY-1.

```mermaid
sequenceDiagram
  actor U as User
  participant R as Registrar
  participant E as Code editor
  participant L as Language adapter
  participant S as Default bucket
  U->>R: the component's code link (CODE-2)
  R->>E: /components/editor/<uid>
  E->>L: emitSignature of the attributes (CODE-3)
  E-->>U: the body, the signature it is wrapped in, the history depth (CODE-2, CODE-3)
  U->>E: saveComponentRemote body, version (CODE-4)
  E->>S: write the body if its version still matches, record the step (HISTORY-1, HISTORY-2)
  E-->>U: Code saved
  U->>E: undo, then redo (HISTORY-1)
```

### COMPONENTS.J-2b · A user leaves the code editor with unsaved changes

CODE-5. A navigation within the CMS
asks first, and declining keeps the body.

### COMPONENTS.J-2c · Two editors save the same body

HISTORY-2. The save from the editor opened before the other
save fails with `conflict/modified-since: …`, and the other save is kept.

### COMPONENTS.J-2d · An author adds a target

CODE-7, CODE-3, PUBLICATION-8.

```mermaid
sequenceDiagram
  actor A as Author
  participant E as Code editor
  participant L as Language adapter
  participant S as Default bucket
  A->>E: add the target wasm to a component built for the web (CODE-7)
  E->>S: write the definition, with an empty body for wasm, if its version still matches (CODE-7)
  E->>L: emitSignature for wasm (CODE-3)
  E-->>A: an empty body under the signature for wasm
  A->>E: write it, save, publish
  E->>L: analyze and compile both targets (PUBLICATION-8)
  E->>S: one publication with two builds (PUBLICATION-8)
```

### COMPONENTS.J-3a · A user publishes a dynamic component

PUBLICATION-1, PUBLICATION-3, PUBLICATION-4, PUBLICATION-5, PUBLICATION-6.

```mermaid
sequenceDiagram
  actor U as User
  participant P as Publishing
  participant L as Language adapter
  participant K as Current subordinate key
  participant S as Default bucket
  U->>P: publishComponentRemote componentId, note (PUBLICATION-1)
  P->>S: read the header, the definition and the pointer (PUBLICATION-1)
  P->>P: something changed since the last publication (PUBLICATION-2)
  P->>S: read the security policy once (PUBLICATION-3)
  P->>L: analyze, then compile with the ceilings and origins (PUBLICATION-3)
  L-->>P: the code, and warnings
  P->>K: sign the publication (PUBLICATION-4)
  P->>S: write it once, at its own uid and publicationId (PUBLICATION-5)
  P->>S: write the pointer and the definition (PUBLICATION-5)
  P-->>U: Component published, publicationId, publishedAt, warnings (PUBLICATION-6)
```

### COMPONENTS.J-3b · The language adapter refuses the body

PUBLICATION-3, PUBLICATION-6. The first fatal diagnostic is
reported with its line, and nothing is written.

### COMPONENTS.J-3c · A user publishes a prebuilt component

PUBLICATION-1, PUBLICATION-4, PUBLICATION-5, PUBLICATION-6. The publication carries the
signed header and no executable, and the registrar's dialog passes the note typed into it.

### COMPONENTS.J-3d · Publishing refuses a component with an unqualified prop name

PUBLICATION-4, PUBLICATION-6, CATALOG-15.

```mermaid
sequenceDiagram
  actor U as User
  participant R as Registrar
  participant P as Publishing
  participant S as Default bucket
  U->>P: publishComponentRemote on a component with an empty or unqualified prop name (PUBLICATION-1)
  P->>S: read header and pointer (PUBLICATION-1)
  P->>P: check every attribute's prop name before analysis and signing (PUBLICATION-1, PUBLICATION-4, CATALOG-15)
  P-->>U: visible error toast naming the refusal, nothing written (PUBLICATION-4, PUBLICATION-6)
  U->>R: fill a qualifying Prop name and save (CATALOG-15, CATALOG-8)
  U->>P: publishComponentRemote again (PUBLICATION-1)
  P->>S: write signed publication and pointer (PUBLICATION-2, PUBLICATION-4, PUBLICATION-5)
  P-->>U: Component published (PUBLICATION-6)
```
