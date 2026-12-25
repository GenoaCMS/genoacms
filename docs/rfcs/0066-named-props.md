---
type: rfc
number: 66
title: Named props
status: auditing
commits: [74cb4b8c, bd772155]
audit: []
depends: [64]
architecture: [architecture/components/README.md, architecture/agent-access.md, architecture/sdk.md]
changes: [COMPONENTS.CATALOG-15 added, COMPONENTS.CODE-3 breaking, COMPONENTS.PUBLICATION-1 compatible, COMPONENTS.CATALOG-2 editorial, COMPONENTS.CATALOG-3 compatible, COMPONENTS.CATALOG-5 breaking, COMPONENTS.CATALOG-8 breaking, COMPONENTS.PUBLICATION-4 breaking, AGENT.TOOL-2 compatible, AGENT.TOOL-4 breaking, AGENT.TOOL-6 compatible, SDK.PUBLICATION-2 breaking, SDK.RESOLVE-1 breaking, SDK.RESOLVE-2 compatible, SDK.RENDER-1 breaking]
commit-subject: "feat(internal,core,sdk,language-adapter-ts,demos,docs)!: named props (RFC-0066)"
---

# RFC-0066: Named props

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

Every component attribute of both kinds now carries a qualifying prop name in `attribute.name`,
and prebuilt components receive their attribute values as a single named-props object keyed by that
prop name instead of positional arguments. Reordering attributes in the CMS no longer silently
swaps props in consuming sites, and framework wrappers no longer repeat attribute order.

Implements `components/` COMPONENTS.U-19 (prop names) and `sdk.md` SDK.U-5 (named props) and SDK.D-8 (values arrive
by prop name). Dynamic components carry prop names under the same CMS rules while keeping
positional parameters at render time so a later RFC can switch them without migrating data.

The TypeScript language adapter names a dynamic component's parameters by prop name, no longer by a
name converted from the label (`components/` COMPONENTS.U-20). Existing signatures change, existing bodies
must be edited to match, and no backward compatibility is kept.

```ts
// Before: the parameter is converted from the label "Hero heading"
export default function component (HeroHeading: string, /* reserved arguments */) {
// After: the parameter is the prop name
export default function component (heading: string, /* reserved arguments */) {
```

Before and after in a consuming site:

```ts
// Before: positional values and a parallel props list that breaks silently on reorder
const bindings = { Hero: { component: Hero, props: ['title', 'image', 'body'] } }
const vanillaHero = (title: string, image: readonly string[], body: readonly Node[]) => ...

// After: values arrive under each attribute's signed prop name
const bindings = { Hero }
const vanillaHero = ({ title, image, body }: HeroProps) => ...
```

## Specification

This RFC adds COMPONENTS.CATALOG-15 (Prop names) and scenarios COMPONENTS.J-1d (setting prop names) and COMPONENTS.J-3d (publishing
refuses an unqualified prop name) to `components/`. It amends COMPONENTS.CATALOG-2 (A component header), COMPONENTS.CATALOG-3
(Attributes), COMPONENTS.CATALOG-5 (Attribute names), COMPONENTS.CATALOG-8 (Saving a header), COMPONENTS.CODE-3 (The signature preview), COMPONENTS.PUBLICATION-1
(Publishing), and COMPONENTS.PUBLICATION-4 (The publication) in `components/`. In `agent-access.md`, it amends AGENT.TOOL-2 (Reading components), AGENT.TOOL-4 (Describing a
component), and AGENT.TOOL-6 (Publishing a component). In `sdk.md`, it amends SDK.PUBLICATION-2 (A publication's
parameters), SDK.RESOLVE-1 (Resolving a page), SDK.RESOLVE-2 (The prebuilt components a page needs), SDK.RENDER-1
(Rendering a page), and SDK.J-1a (rendering a verified page).

### `components/`

#### COMPONENTS.CATALOG-2 · A component header (`components/`)

As now, updating the comment on `attributeOrder` to state its dual role:

```ts
type ComponentType = 'prebuilt' | 'dynamic'

interface ComponentHeader {
  uid: string                                 // a random UUID, given at creation
  type: ComponentType
  name: string                                // a label; not unique, not an identifier
  attributes: Record<string, Attribute>       // keyed by the attribute's uid (COMPONENTS.CATALOG-3)
  attributeOrder: string[]                    // attribute uids, in display order (and parameter order for dynamic components)
}
```

#### COMPONENTS.CATALOG-3 · Attributes (`components/`)

As now, replacing its opening sentences with the following distinction between `schema.title`,
`name`, and `uid`. An attribute is `{ uid, name, type, schema }`, where `schema` is a meta-schema of
its value, of the `Attribute` union of `@genoacms/internal/attributes`. Its label in the page editor
and its key in the published page tree (COMPONENTS.TREE-2) is `schema.title`. `name` is the prop name for every
attribute — COMPONENTS.CATALOG-15 (Prop names): for a prebuilt component it is the key the consuming site receives,
and for a dynamic component it names the parameter. `uid` keeps its role as identity.

#### COMPONENTS.CATALOG-5 · Attribute names (`components/`)

Before anything is read or written, saving a header — COMPONENTS.CATALOG-8 (Saving a header) — refuses one where
two attributes share a `schema.title`, compared trimmed and case-sensitive. That refusal starts with
`components/duplicate-attribute-name:` and quotes each shared name (an empty one as `an empty
name`). It refuses an attribute whose trimmed `schema.title` is `passthrough` with
`components/reserved-attribute-name:`. Before anything is read or written, saving a header of either
kind also enforces COMPONENTS.CATALOG-15 (Prop names) on every non-empty `attribute.name`.

#### COMPONENTS.CATALOG-8 · Saving a header (`components/`)

The remote command `updateComponent({ header, version })` validates the header against COMPONENTS.CATALOG-4 (A
valid header) and applies COMPONENTS.CATALOG-5 (Attribute names), including COMPONENTS.CATALOG-15 (Prop names) on every non-empty
`attribute.name`. A header whose `uid` names no stored component is refused with
`components/no-such-component: <uid> does not exist.` The header keeps its stored `type` and writes
conditionally on `version` — COMPONENTS.HISTORY-2 (Saves are conditional). Saving also records the history step —
COMPONENTS.HISTORY-1 (Undo and redo).

| Case | Answer |
| :-- | :-- |
| Valid save | `{ status: 'success', text: 'Component updated', historyLength, futureLength, version }` |
| Invalid argument or COMPONENTS.CATALOG-4 failure | `{ status: 'fail', text: 'Invalid data' }` |
| COMPONENTS.CATALOG-5, COMPONENTS.CATALOG-15, unknown component, or COMPONENTS.HISTORY-2 conflict | `{ status: 'fail', text }` with the error's message |
| Any other failure | Thrown |

The form actions `undo` and `redo` of `/components/registrar/<uid>` take the form field `version`
and step its history — COMPONENTS.HISTORY-1 (Undo and redo), COMPONENTS.HISTORY-2 (Saves are conditional).

#### COMPONENTS.CATALOG-15 · Prop names (`components/`)

Every attribute of both component kinds carries its prop name in `attribute.name`, including slots
(`components` attributes). `children` is not reserved, and a component MAY have several slots. A
prop name **qualifies** when all three hold:

- It matches `^[A-Za-z][A-Za-z0-9_]*$` (an ASCII letter followed by ASCII letters, digits, or `_`).
- It is unique within the component (case-sensitive).
- It is not one of the 11 reserved names: `key`, `ref`, `is`, `passthrough`, `constructor`,
  `hasOwnProperty`, `isPrototypeOf`, `propertyIsEnumerable`, `toLocaleString`, `toString`,
  `valueOf`. (The legacy `Object.prototype` names starting with `__` are already excluded by the
  leading ASCII letter rule.)

A stored header whose prop names do not qualify stays valid under COMPONENTS.CATALOG-4 (A valid header) and
readable under COMPONENTS.CATALOG-7 (Reading the catalog). On `/components/registrar/<uid>` for both component
kinds, each attribute shows a `Label:` input bound to `schema.title` and a `Prop name:` input bound
to `attribute.name`. Adding a new attribute to any component initializes `name` to `''`.

Saving a header of either kind — COMPONENTS.CATALOG-8 (Saving a header) — allows empty `name` (`''`) so drafts can
be saved before publishing. For every non-empty `attribute.name`, checked in `attributeOrder`,
saving refuses before anything is read or written on the first violation. The registrar shows the
refusal in its error toast.

| Case | Condition | Outcome |
| :-- | :-- | :-- |
| Invalid syntax | Non-empty `name` fails `^[A-Za-z][A-Za-z0-9_]*$` | `components/invalid-prop-name: "<name>" is not a valid prop name. A prop name must start with an ASCII letter and contain only ASCII letters, digits, or underscores.` |
| Reserved name | `name` is in the 11 reserved names | `components/reserved-prop-name: "<name>" is a reserved prop name. Choose another prop name.` |
| Duplicate name | Two attributes carry the same non-empty `name` | `components/duplicate-prop-name: "<name>" is used by more than one attribute. Each attribute must have a unique prop name.` |

#### COMPONENTS.CODE-3 · The signature preview (`components/`)

The preview is the language adapter's `emitSignature` of the header's `attributes` and
`attributeOrder`: the declaration a body is wrapped in, as text, and the diagnostics that stop the
shape being emitted. It is returned, not raised, when it has diagnostics.

The `typescript` adapter declares one parameter per attribute, in `attributeOrder`, before the
reserved arguments (`sdk.md` SDK.RENDER-2). A parameter's name is the attribute's prop name,
`attribute.name`, unchanged (COMPONENTS.CATALOG-15). Neither `schema.title` nor `uid` names a parameter.

An attribute whose prop name cannot name a parameter gets none, and one `fatal` diagnostic. Its
`type` is `language-rule`, and the first matching row decides it:

| Prop name | `rule` | `message` |
| :-- | :-- | :-- |
| empty | `unnameable-attribute` | `One attribute has no prop name yet. Set one in the registrar, and it becomes a parameter.` |
| of invalid syntax (COMPONENTS.CATALOG-15) | `unnameable-attribute` | `The prop name "<name>" cannot be a parameter name. A prop name must start with an ASCII letter and contain only ASCII letters, digits, or underscores.` |
| reserved by COMPONENTS.CATALOG-15, or `bridge` or `dom` | `reserved-parameter-name` | `The prop name "<name>" is reserved and cannot name a parameter. Choose another prop name.` |
| a reserved word of TypeScript | `reserved-parameter-name` | `The prop name "<name>" is a reserved word in TypeScript and cannot name a parameter. Choose another prop name.` |
| taken by an earlier parameter | `colliding-attribute-names` | `More than one attribute has the prop name "<name>". Each attribute must have a unique prop name.` |

The reserved words of TypeScript are these:

```text
arguments await break case catch class const continue debugger default delete do else enum
eval export extends false finally for function if implements import in instanceof interface
let new null package private protected public return static super switch this throw true try
typeof var void while with yield
```

#### COMPONENTS.PUBLICATION-1 · Publishing (`components/`)

As now, with one step added to the order of publishing, between `apply COMPONENTS.PUBLICATION-2` and the
`publicationId`:

```pseudo
apply COMPONENTS.PUBLICATION-2
refuse an unqualified prop name (COMPONENTS.PUBLICATION-4)
publicationId = random UUID; publishedAt = now (ms since epoch)
```

#### COMPONENTS.PUBLICATION-4 · The publication (`components/`)

Payload shape as now (`genoacms.componentPublication.v1` is unchanged). Building a publication
refuses, before signing, when any of these holds:

| Case | Condition | Outcome |
| :-- | :-- | :-- |
| Blank identifier | `uid`, `publicationId`, `publisherId`, `name`, or `platform` is blank | Refused |
| Bad timestamp | `publishedAt` or `compiledAt` is not finite | Refused |
| Code/kind mismatch | Prebuilt carries `executables`, or dynamic carries none | Refused |
| Bad bundle | Empty `executableCode`, invalid ceilings, or duplicate `platform` | Refused |
| Missing prop name, titled | Any attribute `name` is `''` and `schema.title` is not empty | `components/missing-prop-name: attribute "<title>" (<uid>) has no prop name. Set a prop name on every attribute before publishing.` |
| Missing prop name, untitled | Any attribute `name` is `''` and `schema.title` is empty or absent | `components/missing-prop-name: attribute <uid> has no prop name. Set a prop name on every attribute before publishing.` |
| Invalid, reserved, or duplicate prop name | Any attribute `name` fails COMPONENTS.CATALOG-15 (Prop names) | Exact COMPONENTS.CATALOG-15 error message |

Prop names of both component kinds are checked in `attributeOrder` in the order missing, invalid
syntax, reserved, duplicate. Each attribute is checked for all four before the next, and the first violation is reported.
Publishing checks them before COMPONENTS.PUBLICATION-3's analysis, so both kinds are refused with these messages (COMPONENTS.PUBLICATION-1).
Changing an attribute's `name` changes the description digest in COMPONENTS.PUBLICATION-2
(No change, no publication), so republishing after naming props is allowed. A dynamic component's
publication has one executable.

### `agent-access.md`

#### AGENT.TOOL-2 · Reading components (`agent-access.md`)

`list_components()` returns `[{ uid, name, type, publication }]` for every component of the catalog
— COMPONENTS.CATALOG-7 (Reading the catalog) — where `publication` is `{ publicationId, publishedAt }` or `null`.
`get_component({ uid })` returns `{ uid, name, type, attributes, publication, version }`. Each item
of `attributes` carries `{ uid, name, type, schema }` in `attributeOrder` so a read can be saved
back through AGENT.TOOL-4 (Describing a component) without losing prop names. An unknown `uid` fails with
`components/no-such-component: <uid> does not exist.`

#### AGENT.TOOL-4 · Describing a component (`agent-access.md`)

`update_component({ uid, version, name, attributes })` takes `attributes` as an ordered list:

```ts
type AttributeInput = {
  uid?: string
  name: string         // prop name (components/ COMPONENTS.CATALOG-15); '' allowed on save
  type: AttributeType
  schema: MetaSchema   // components/ COMPONENTS.CATALOG-3
}
```

It saves a header holding each item under its `uid` (a new random UUID when omitted) with `name`
set to `item.name` and `attributeOrder` set to the list's order. Missing or non-string `name` is
refused as an invalid argument under AGENT.ENDPOINT-4 (Tool results) with `tools/invalid-arguments: <what does
not match>`. A `uid` the component does not have, or one given twice, fails with
`components/unknown-attribute: <uid>`. The component must exist, and its `type` is kept. COMPONENTS.CATALOG-4 (A
valid header), COMPONENTS.CATALOG-5 (Attribute names), and COMPONENTS.CATALOG-15 (Prop names) apply to both component kinds. An
attribute keeps its values on pages exactly when its `uid` is kept.

#### AGENT.TOOL-6 · Publishing a component (`agent-access.md`)

`publish_component({ uid, note })` publishes as COMPONENTS.PUBLICATION-1 (Publishing) does, with the agent as
publisher, and returns `{ publicationId, publishedAt, warnings }`. A refusal's message is COMPONENTS.PUBLICATION-2's
(No change, no publication), COMPONENTS.PUBLICATION-3's (Analysis and compilation, with line and column included), or
COMPONENTS.PUBLICATION-4's (The publication).

### `sdk.md`

#### SDK.PUBLICATION-2 · A publication's parameters (`sdk.md`)

Every publication binds each `uid` in `attributeOrder` to its page-data key `schema.title`. Reading
a publication's parameters refuses when `attributeOrder` names an undescribed attribute
(`publication-unknown-attribute: …`), an attribute lacks a `schema` object
(`publication-attribute-missing-schema: <uid>`) or string `title` (`publication-attribute-unnamed:
…`), or two trimmed titles match (`publication-duplicate-attribute-name: …`).

For a **dynamic** publication, `attributeNames(publication)` returns those `schema.title` keys in
`attributeOrder`. For a **prebuilt** publication, `attributeProps(publication)` returns
`Array<AttributeProp>`:

```ts
interface AttributeProp {
  name: string   // prop name (attribute.name)
  key: string    // key in page node data (attribute.schema.title)
}
```

`attributeProps` checks each attribute in `attributeOrder` against the rules above and refuses any
attribute whose `name` does not qualify — `components/` COMPONENTS.CATALOG-15 (Prop names) — in this order per
attribute:

| Case | Condition | Outcome |
| :-- | :-- | :-- |
| Missing prop name | `attribute.name` is not a non-empty string | `publication-attribute-missing-prop-name: <uid>` |
| Invalid prop name | `attribute.name` fails `^[A-Za-z][A-Za-z0-9_]*$` | `publication-attribute-invalid-prop-name: <uid>: "<name>"` |
| Reserved prop name | `attribute.name` is one of the 11 reserved names | `publication-attribute-reserved-prop-name: <uid>: "<name>"` |
| Duplicate prop name | Two attributes carry the same `attribute.name` | `publication-duplicate-prop-name: "<name>"` |

#### SDK.RESOLVE-1 · Resolving a page (`sdk.md`)

`resolvePage(verifier, tree)` answers `{ ok: true, value }`, the root as a `ResolvedNode`, or
`{ ok: false, reason }`:

```ts
interface ResolvedNodeBase {
  component: string                 // what the page calls it
  name: string                      // what the publication calls it
  publication: ComponentPublication
}

interface ResolvedPrebuiltNode extends ResolvedNodeBase {
  type: 'prebuilt'
  values: Record<string, ResolvedValue>   // keyed by prop name (SDK.PUBLICATION-2)
  executable?: never
}

interface ResolvedDynamicNode extends ResolvedNodeBase {
  type: 'dynamic'
  values: ResolvedValue[]                 // in parameter order (SDK.PUBLICATION-2)
  executable: PublishedExecutable
}

type ResolvedNode = ResolvedPrebuiltNode | ResolvedDynamicNode

type ResolvedValue =
  boolean | number | string | readonly string[] | readonly ResolvedNode[] | readonly unknown[]
```

For a prebuilt node, each attribute's value is read from `node.data` as an own property under its
`schema.title` key and placed in `values` under its prop `name` — SDK.PUBLICATION-2 (A publication's
parameters). For a dynamic node, each value is read under `schema.title` and placed in `values` in
`attributeOrder`. Every publication the tree pins is requested before any node is resolved, and each
`uid` and `publicationId` is fetched and verified once. A slot's value becomes its nodes resolved,
in order. Refusal order and rejection behavior stay unchanged.

#### SDK.RESOLVE-2 · The prebuilt components a page needs (`sdk.md`)

`componentsUsed(root)` lists the publication names of a resolved tree, each once, in the order first
met. It traverses both named `values` records on prebuilt nodes and positional `values` arrays on
dynamic nodes. `missingComponents(root, supplied)` lists those of prebuilt nodes that `supplied`
lacks. `isChildren(value)` stays unchanged: true for an array of objects or an empty array, and
never true for a document list built by SDK.RESOLVE-3 (Resolving documents).

#### SDK.RENDER-1 · Rendering a page (`sdk.md`)

Public types for prebuilt components:

```ts
type ComponentFunction = (props: never) => unknown
type PrebuiltComponents = Record<string, ComponentFunction>
```

`renderPage(verifier, tree, options)` resolves the page — SDK.RESOLVE-1 (Resolving a page) — and renders it.
`renderResolved(root, options)` renders a resolved tree. `options.components` (`PrebuiltComponents`)
maps each published name to a prebuilt function. Up-front checks for missing or non-function
components stay unchanged.

| Node kind | Call convention |
| :-- | :-- |
| `prebuilt` | Called with one props object (`Record<string, unknown>`) keyed by prop name, `{}` when it has no attributes, each slot prop holding its rendered children (`Node[]`) |
| `dynamic` | Called positionally with its values in parameter order, followed by the reserved arguments — SDK.RENDER-2 (Running a dynamic component) |

Fault containment, `failures`, and root failure behavior stay unchanged.

### Target diagrams

New scenario **COMPONENTS.J-1d** in `components/`:

```mermaid
sequenceDiagram
  actor U as User
  participant R as Registrar
  participant S as Default bucket
  rect rgba(26,127,55,0.15)
    U->>R: add attribute to a component (COMPONENTS.CATALOG-15)
    R-->>U: card with Label and empty Prop name (COMPONENTS.CATALOG-15)
    alt user enters a non-qualifying prop name and submits
      U->>R: updateComponent with invalid, reserved, or duplicate prop name (COMPONENTS.CATALOG-8)
      R-->>U: visible error toast, nothing written (COMPONENTS.CATALOG-15, COMPONENTS.CATALOG-8)
    else user leaves prop name empty or enters a qualifying prop name and submits
      U->>R: updateComponent with version (COMPONENTS.CATALOG-8)
      R->>S: write the header if its version still matches (COMPONENTS.HISTORY-2)
      R-->>U: Component updated, new version (COMPONENTS.CATALOG-8)
    end
  end
```

New scenario **COMPONENTS.J-3d** in `components/`:

```mermaid
sequenceDiagram
  actor U as User
  participant R as Registrar
  participant P as Publishing
  participant S as Default bucket
  rect rgba(26,127,55,0.15)
    U->>P: publishComponentRemote on a component with an empty or unqualified prop name (COMPONENTS.PUBLICATION-1)
    P->>S: read header and pointer (COMPONENTS.PUBLICATION-1)
    P->>P: check every attribute's prop name before analysis and signing (COMPONENTS.PUBLICATION-1, COMPONENTS.PUBLICATION-4, COMPONENTS.CATALOG-15)
    P-->>U: visible error toast naming the refusal, nothing written (COMPONENTS.PUBLICATION-4, COMPONENTS.PUBLICATION-6)
    U->>R: fill a qualifying Prop name and save (COMPONENTS.CATALOG-15, COMPONENTS.CATALOG-8)
    U->>P: publishComponentRemote again (COMPONENTS.PUBLICATION-1)
    P->>S: write signed publication and pointer (COMPONENTS.PUBLICATION-2, COMPONENTS.PUBLICATION-4, COMPONENTS.PUBLICATION-5)
    P-->>U: Component published (COMPONENTS.PUBLICATION-6)
  end
```

Updated scenario **SDK.J-1a** in `sdk.md`:

```mermaid
sequenceDiagram
  participant C as Consuming site
  participant E as SDK
  participant S as Default bucket
  C->>E: verifier.pageTree(name) (SDK.READ-1)
  E->>S: read the tree, verify it, read its nodes (SDK.READ-2)
  C->>E: renderPage(verifier, tree, { components }) (SDK.RENDER-1)
  E->>S: every pinned publication at once, each once (SDK.RESOLVE-1)
  rect rgba(154,103,0,0.15)
    E->>E: verify each against its pin, bind props or parameters (SDK.PUBLICATION-1, SDK.PUBLICATION-2, SDK.RESOLVE-1)
  end
  E->>E: render children first, then their parents (SDK.RENDER-1, SDK.RENDER-2)
  E-->>C: the rendered page, and the nodes left out (SDK.RENDER-1)
```

## Non-goals

- Calling dynamic components with named props: they keep positional parameters at render time.
- The Rust language adapter's parameter names: follows later.
- Rewriting existing dynamic bodies to the new parameter names.
- Bumping the publication document type `genoacms.componentPublication.v1`.
- Changing page tree storage keys (`node.data` remains keyed by `schema.title`).
- Plain-data pages, `genoa.page`, moving prebuilt components or grants onto `hoistGenoa`, or
  removing `resolvePage` and `renderPage` — `sdk.md` SDK.U-4 (single hoist configuration) and SDK.U-8
  (plain-data pages) belong to the next RFC.
- Framework integration packages (`@genoacms/svelte`, `@genoacms/react`, `@genoacms/vue`) — `sdk.md`
  SDK.U-6 (framework packages).
- Changing `isChildren` or the `WeakSet` used to distinguish document lists from slots — `sdk.md`
  SDK.RESOLVE-2 (The prebuilt components a page needs) and SDK.RESOLVE-3 (Resolving documents).

## Critique

**Pros**
- Reordering attributes in the registrar can no longer swap values across props in a consuming site.
- Enforcing the same prop-name rules on both component kinds keeps the registrar and agent API
  uniform and lets a later RFC switch dynamic components to named props without migrating data.
- Changing a label no longer renames a dynamic component's parameter or breaks its body.
- Framework wrappers drop every parallel `props: [...]` list and spread `node.values` directly,
  cutting boilerplate and eliminating silent drift.
- Keeping `ComponentFunction = (props: never) => unknown` lets consumers pass typed destructured
  functions without casts while catching old multi-argument positional functions at compile time.
- Allowing empty `name` on save and refusing it at publish keeps draft authoring smooth while
  guaranteeing every signed publication carries qualifying prop names.

**Cons & trade-offs**
- Breaking change with no backward compatibility or migration: existing components of either kind
  whose attribute names are UUIDs are refused on save until renamed, and old prebuilt publications
  are refused by the SDK until republished.
- Every existing dynamic body written against label-derived names must be edited by hand.
- COMPONENTS.CATALOG-15 accepts words TypeScript reserves, such as `class`. A dynamic component saves such a prop
  name, and its preview and publication refuse it.
- One fault reads differently in two places: the preview shows COMPONENTS.CODE-3's diagnostic, and publishing
  shows COMPONENTS.PUBLICATION-4's message.
- Requiring `name` on every attribute in `update_component` breaks callers that omit it, in return
  for explicit prop names with no accidental coupling to `schema.title`.
- Renaming the registrar's `Name:` input to `Label:` beside `Prop name:` clarifies both fields for
  both kinds, at the cost of updating existing browser tests and seeders.
- The SDK checks prop names only on prebuilt publications (`attributeProps`) because dynamic
  components still resolve and render positionally.

**Blindspots & missed edge cases**
- **Own-property lookup on `node.data`:** a prebuilt attribute may have `schema.title` equal to an
  `Object.prototype` property such as `"toString"` while its prop `name` is `"label"`. Checking
  `Object.hasOwn(node.data, key)` instead of `key in node.data` prevents a missing attribute from
  silently resolving to `Object.prototype.toString`.
- **Single-argument positional functions in TypeScript:** `ComponentFunction = (props: never) =>
  unknown` rejects functions with two or more positional parameters at compile time. A legacy
  single-argument function like `(heading: string) => Node` still compiles until converted to
  destructured props.
- **Dynamic publications in the SDK:** `attributeNames` does not check `attribute.name`, because
  dynamic components still render positionally. A pre-RFC dynamic publication with UUID names
  continues to render until republished, while the CMS refuses to save or republish it.
- **Existing prebuilt components with zero attributes:** they have no attributes to fail prop-name
  checks, so their existing publications remain accepted by the SDK without republishing.
- **The declared-bound rule reads parameter names:** `SAST-07` finds numeric parameters by name. If
  only the emitter changes, an unbounded loop passes analysis with no diagnostic.
- **A prop name can shadow a global:** an attribute named `Math` hides `Math` inside the body, as a
  label converted to that word did before.
- **Existing test fixtures:** existing unit and end-to-end suites build attributes with hyphenated
  names, fill `Name:` in the registrar, or omit `name` in `update_component`. Those fixtures must be
  updated with the code.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

RFC-0066 is implemented first of the three. In `sdk.md`, SDK.RESOLVE-1, SDK.RESOLVE-2 and SDK.RENDER-1 already carry
RFC-0067's text: they stay at `State: new (RFC-0067)` with `Test: none yet`. This RFC implements its
own `## Specification` of them and leaves those markers.

### Shared prop-name vocabulary (`@genoacms/internal/attributes`)

In `packages/internal/src/components/attributes.js` and `attributes.d.ts`, export the canonical
prop-name rules shared by core and the SDK:

```ts
export const PROP_NAME_PATTERN: RegExp // /^[A-Za-z][A-Za-z0-9_]*$/
export const RESERVED_PROP_NAMES: ReadonlySet<string>
// 'key', 'ref', 'is', 'passthrough',
// 'constructor', 'hasOwnProperty', 'isPrototypeOf',
// 'propertyIsEnumerable', 'toLocaleString', 'toString', 'valueOf'

export type PropNameIssue = 'missing' | 'invalid' | 'reserved'
export function propNameIssue (name: unknown): PropNameIssue | undefined
```

`propNameIssue(name)` returns `'missing'` when `typeof name !== 'string' || name === ''`,
`'invalid'` when `!PROP_NAME_PATTERN.test(name)`, `'reserved'` when
`RESERVED_PROP_NAMES.has(name)`, and `undefined` otherwise. Update `AttributeBase.name` doc comment
in `attributes.d.ts` to document its role as the prop name (prebuilt prop key; dynamic parameter
name).

### Core prop-name enforcement (`COMPONENTS.CATALOG-5`, `COMPONENTS.CATALOG-8`, `COMPONENTS.CATALOG-15`, `COMPONENTS.PUBLICATION-4`)

In `packages/core/src/lib/script/components/componentHeader/component/attributeNames.ts`:

```ts
export type PropNameProblemKind = 'missing' | 'invalid' | 'reserved' | 'duplicate'

export class PropNameError extends Error {
  constructor (readonly kind: PropNameProblemKind, message: string)
}

export function isPropNameError (error: unknown): boolean // by error.name === 'PropNameError'
export function propNameViolation (
  header: ComponentHeader,
  options?: { allowEmpty?: boolean }
): { kind: PropNameProblemKind, message: string } | undefined
export function requireValidPropNames (
  header: ComponentHeader,
  options?: { allowEmpty?: boolean }
): void
```

- `propNameViolation` iterates `header.attributeOrder ?? Object.keys(header.attributes)` (falling
  back to `Object.keys` for minimal test stubs lacking `attributeOrder`).
- For each `uid`, look up `attribute = header.attributes[uid]`; skip if absent.
- Check `attribute.name`:
  - If `attribute.name === ''` (or not a string): when `allowEmpty` is true, skip; otherwise return
    `kind: 'missing'` with message:
    - when `(attribute.schema?.title ?? '') !== ''`:
      `components/missing-prop-name: attribute "${attribute.schema.title}" (${uid}) has no prop name. Set a prop name on every attribute before publishing.`
    - otherwise:
      `components/missing-prop-name: attribute ${uid} has no prop name. Set a prop name on every attribute before publishing.`
  - Else check `propNameIssue(attribute.name)`:
    - `'invalid'` -> `kind: 'invalid'`, message:
      `components/invalid-prop-name: "${attribute.name}" is not a valid prop name. A prop name must start with an ASCII letter and contain only ASCII letters, digits, or underscores.`
    - `'reserved'` -> `kind: 'reserved'`, message:
      `components/reserved-prop-name: "${attribute.name}" is a reserved prop name. Choose another prop name.`
  - Else if `seen.has(attribute.name)` -> `kind: 'duplicate'`, message:
    `components/duplicate-prop-name: "${attribute.name}" is used by more than one attribute. Each attribute must have a unique prop name.`
  - Else `seen.add(attribute.name)`.
- `requireValidPropNames` throws `new PropNameError(violation.kind, violation.message)` when
  `propNameViolation` returns one.
- In `packages/core/src/lib/script/components/componentHeader/editing.server.ts`: right after
  `requireUnreservedAttributeNames(entry)` (before reading or writing storage), call
  `requireValidPropNames(entry, { allowEmpty: true })` unconditionally for both component kinds.
- In `packages/core/src/routes/(admin)/components/registrar/[componentId]/update.remote.ts`: catch
  `isPropNameError(error)` alongside `isDuplicateAttributeName(error)` and
  `isReservedAttributeName(error)`, returning `{ status: 'fail' as const, text: (error as Error).message }`.
- In `packages/core/src/lib/script/components/publication/payload.ts`: in
  `buildComponentPublication`, check `const violation = propNameViolation(header, { allowEmpty: false })`
  unconditionally for both component kinds before returning the payload, and throw
  `new PublicationPayloadError('attributes', violation.message)` when present.

- In `payload.ts`, put that check in an exported function, which `buildComponentPublication` calls:

```ts
function requirePublishablePropNames (header: ComponentHeader): void
```

- In `packages/core/src/lib/script/components/publication/index.ts`, `publishComponent` calls it with
  `subject.header` right after `requireSomethingToPublish` (COMPONENTS.PUBLICATION-1). Without this, a dynamic component
  is refused by the adapter's analysis with COMPONENTS.CODE-3's message instead of COMPONENTS.PUBLICATION-4's.

### TypeScript language adapter (`COMPONENTS.CODE-3`)

In `packages/language-adapter-ts/src/emit.ts`:

- A parameter is declared as `attribute.name`. Delete `identifierFor` and `nameOf`; `schema.title` is
  not read. Keep the `RESERVED` set of TypeScript's words, and suffix none of them.
- Judge each attribute in this order and push at most one `language-rule`, `fatal` diagnostic, with
  COMPONENTS.CODE-3's `rule` and exact `message`:

| Order | Test | `rule` |
| :-- | :-- | :-- |
| 1 | `propNameIssue(name) === 'missing'` | `unnameable-attribute` |
| 2 | `propNameIssue(name) === 'invalid'` | `unnameable-attribute` |
| 3 | `propNameIssue(name) === 'reserved'`, or `name` is `BRIDGE` or `DOM` | `reserved-parameter-name` |
| 4 | `RESERVED.has(name)` | `reserved-parameter-name` |
| 5 | `name` already declared | `colliding-attribute-names` |

- `propNameIssue` comes from `@genoacms/internal/attributes`.
- Replace the doc comments that explain title-derived names with a reference: `// COMPONENTS.CODE-3, COMPONENTS.D-30`.

In `packages/language-adapter-ts/src/sast/rules/declaredBounds.ts`, `numericParameters` keys each
numeric attribute by `attribute.name`, and drops the `identifierFor` import. Its message still quotes
`schema.title` as the attribute's name.

### Core registrar UI and MCP (`COMPONENTS.CATALOG-15`, `AGENT.TOOL-2`, `AGENT.TOOL-4`)

- `packages/core/src/routes/(admin)/components/registrar/[componentId]/AddAttribute.svelte`:
  initialize `name: ''` on every newly added attribute (both component kinds).
- `packages/core/src/routes/(admin)/components/registrar/[componentId]/Editor/Attribute.svelte`:
  rename the `Name:` label bound to `value.schema.title` to `Label:`, and render a `<Label>`
  labeled `Prop name:` with `<Input bind:value={value.name} />` beside it for both component kinds.
- `packages/core/src/lib/script/mcp/tools/registry.server.ts`: add required
  `name: { type: 'string', description: 'Prop name (COMPONENTS.CATALOG-15); empty string allowed on save.' }`
  to `attributeInput` (`required: ['name', 'type', 'schema']`).
- `packages/core/src/lib/script/mcp/tools/components.server.ts`:
  - Add required `name: string` to `AttributeInput`.
  - `attributeInputOf`: return `{ uid, name, type, schema }`.
  - `attributeOf`: set `name: input.name`.

### SDK (`SDK.PUBLICATION-2`, `SDK.RESOLVE-1`, `SDK.RESOLVE-2`, `SDK.RENDER-1`)

- `packages/sdk/src/verify/publication.ts` and `verify/index.ts`:
  - Export `interface AttributeProp { name: string, key: string }` and
    `attributeProps(publication: ComponentPublication): Read<AttributeProp[]>`.
  - `attributeProps` walks `publication.attributeOrder`, running the same `attribute` object,
    `schema` object, `schema.title` string, and trimmed-title uniqueness checks as `attributeNames`,
    and then checks `propNameIssue(attribute.name)`:
    - `'missing'` -> `failed(\`publication-attribute-missing-prop-name: ${reference}\`)`
    - `'invalid'` -> `failed(\`publication-attribute-invalid-prop-name: ${reference}: "${attribute.name}"\`)`
    - `'reserved'` -> `failed(\`publication-attribute-reserved-prop-name: ${reference}: "${attribute.name}"\`)`
    - duplicate `attribute.name` -> `failed(\`publication-duplicate-prop-name: "${attribute.name}"\`)`
  - Keep `attributeNames` unchanged for dynamic components and conformance vectors.
- `packages/sdk/src/execute/resolve.ts` and `src/index.ts`:
  - Export `ResolvedNodeBase`, `ResolvedPrebuiltNode`, `ResolvedDynamicNode`, and
    `type ResolvedNode = ResolvedPrebuiltNode | ResolvedDynamicNode`.
  - Add internal helper `nodeValues(node: ResolvedNode): readonly ResolvedValue[]` returning
    `node.type === 'prebuilt' ? Object.values(node.values) : node.values`; use it in
    `componentsUsed` and `missingComponents`.
  - In `resolveNode`, split value resolution by `publication.type`:
    - `'prebuilt'`: call `attributeProps(publication)`, look up each `key` with
      `Object.hasOwn(node.data, key)` (refusing with `node-missing-attribute` when absent), resolve
      references/children identically, and return `{ component, name, type: 'prebuilt', publication, values: record }`.
    - `'dynamic'`: call `attributeNames(publication)`, look up each `key` with
      `Object.hasOwn(node.data, key)`, and return `{ component, name, type: 'dynamic', publication, values: array, executable }`.
  - Keep `documentLists` `WeakSet` and `isChildren` untouched.
- `packages/sdk/src/execute/render.ts`:
  - Set `type ComponentFunction = (props: never) => unknown` and
    `type PrebuiltComponents = Record<string, ComponentFunction>`.
  - Keep an internal `type DynamicFunction = (...args: never[]) => unknown` for `modules` and
    `dynamicComponent`.
  - In `renderNode`:
    - For `node.type === 'prebuilt'`: build `props: Record<string, unknown>` by resolving each
      `[prop, value]` of `Object.entries(node.values)` (rendering `isChildren(value)` slots to
      `Node[]`), and call `(component as (props: Record<string, unknown>) => unknown)(props)`.
    - For `node.type === 'dynamic'`: keep existing positional call
      `[...values, net, undefined, facade(), passthrough]`.

### Demos, seeders, docs site, and existing test fixtures

- `packages/demo-svelte`: simplify `Bindings` to `Record<string, Component<Record<string, unknown>>>`
  in `context.ts`, remove `props` arrays from `bindings.ts`, and render `<Component {...node.values} />`
  in `GenoaComponent.svelte` when `node.type === 'prebuilt'`.
- `packages/demo-react`: simplify `Bindings` to `Record<string, ComponentType<Record<string, unknown>>>`,
  remove `props` arrays from `components/index.tsx`, and map `Object.entries(node.values)` in
  `GenoaComponent.tsx`.
- `packages/demo-vue`: simplify `Bindings` to `Record<string, Component>`, remove `props` arrays from
  `components/index.ts`, and map `Object.entries(node.values)` in `GenoaComponent.ts`.
- `packages/demo-vanilla`: convert all functions in `components/index.ts` and `components/site.ts`
  to accept a single destructured props object matching the demo prop names, removing casts in
  `components`.
- `packages/core/demo/demo.ts`: in `createComponent`, switch `page.getByLabel('Name:').last()` to
  `page.getByLabel('Label:').last()` and fill `page.getByLabel('Prop name:').last()` with
  `attribute.name`.
- `packages/core/demo/site.ts`: in `describe`, pass `name: each.name` on every attribute in
  `update_component` (both prebuilt and dynamic components).
- `packages/core/e2e/pages.test.ts`: in `addAttribute`, switch `page.getByLabel('Name:').last()`
  to `page.getByLabel('Label:').last()` and fill `page.getByLabel('Prop name:').last()` with `name`.
- `packages/core/e2e/components.test.ts`: in the existing `COMPONENTS.CODE-3, COMPONENTS.CATALOG-3` test, switch
  `page.getByLabel('Name:').last()` to `page.getByLabel('Label:').last()` and fill its `Prop name:`.
- `packages/core/e2e/mcp.test.ts`: add `name: title` to `stringAttribute` and `slotAttribute`
  helpers so every `update_component` call supplies required `name`.
- `packages/core/src/lib/script/testing/components.ts`: keep `attribute.*` setting `name: title`
  (already qualifies in tests where `title` is an identifier); add optional `propName` parameter if
  needed by tests.
- Existing test fixtures to adapt for the breaking contract (no behavior dropped):
  - `packages/language-adapter-ts/src/emit.test.ts`: delete the `turning an attribute name into a
    parameter name` block, which tests `identifierFor`. Replace the refusals of `heading text` with
    `heading-text` and of `???`, and the `HeadingText` preview case, with the COMPONENTS.CODE-3 tests below.
  - `emit.test.ts` and `index.test.ts` of the adapter: a collision is one prop name on two
    attributes. Fixtures of other tests give `name` and `schema.title` the same identifier.
  - `packages/core/e2e/components.test.ts`, the `COMPONENTS.CODE-3, COMPONENTS.CATALOG-3` test: retitle it, fill `Label:` with
    `Heading text` and `Prop name:` with `heading`, and expect `heading: string`.
  - `packages/core/demo/site.ts`: the four dynamic bodies need no edit, since each attribute's prop
    name equals the parameter name the body already uses.
  - `packages/core/src/lib/script/components/publication/payload.test.ts` and `index.test.ts`: change
    fixture `name: 'attr-1'` and `'attr-2'` to qualifying prop names (`'heading'`, `'body'`) on all
    valid prebuilt and dynamic fixtures.
  - `packages/core/src/lib/script/mcp/tools/components.test.ts`: include `name` in the `get_component`
    round-trip assertion on `card` and on every attribute passed to `update_component` (`AGENT.TOOL-4` and
    `AGENT.TOOL-16`).
  - `packages/sdk/src/execute/resolve.test.ts`, `render.test.ts`, `attacks.test.ts`, and
    `packages/sdk/src/hoist.test.ts`:
    include `name` on prebuilt fixture attributes and update prebuilt assertions/callbacks from
    positional arrays to named props objects.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/internal/src/components/attributes.js`, `attributes.d.ts` | Export `PROP_NAME_PATTERN`, `RESERVED_PROP_NAMES`, `PropNameIssue`, and `propNameIssue`; document `AttributeBase.name`. |
| `packages/core/src/lib/script/components/componentHeader/component/attributeNames.ts` | Export `PropNameError`, `isPropNameError`, `propNameViolation`, and `requireValidPropNames` (COMPONENTS.CATALOG-15, COMPONENTS.PUBLICATION-4). |
| `packages/core/src/lib/script/components/componentHeader/editing.server.ts` | Call `requireValidPropNames(entry, { allowEmpty: true })` for both kinds before reading or writing (COMPONENTS.CATALOG-5, COMPONENTS.CATALOG-8, COMPONENTS.CATALOG-15). |
| `packages/core/src/routes/(admin)/components/registrar/[componentId]/update.remote.ts` | Catch `isPropNameError(error)` and return `{ status: 'fail', text: error.message }` (COMPONENTS.CATALOG-8, COMPONENTS.CATALOG-15). |
| `packages/core/src/lib/script/components/publication/payload.ts` | Enforce `propNameViolation(header, { allowEmpty: false })` for both kinds in `buildComponentPublication` (COMPONENTS.PUBLICATION-4). |
| `packages/core/src/routes/(admin)/components/registrar/[componentId]/AddAttribute.svelte`, `Editor/Attribute.svelte` | Initialize new attributes with `name: ''`; rename `Name:` to `Label:` and render `Prop name:` on both kinds (COMPONENTS.CATALOG-15). |
| `packages/core/src/lib/script/mcp/tools/registry.server.ts`, `components.server.ts` | Require `name` on `attributeInput`; return `name` from `get_component` (AGENT.TOOL-2); store `input.name` in `update_component` (AGENT.TOOL-4). |
| `packages/core/src/lib/script/components/publication/index.ts` | Refuse unqualified prop names before the policy read and analysis (COMPONENTS.PUBLICATION-1). |
| `packages/language-adapter-ts/src/emit.ts` | Name parameters by `attribute.name`, refuse what cannot be declared, delete `identifierFor` (COMPONENTS.CODE-3). |
| `packages/language-adapter-ts/src/sast/rules/declaredBounds.ts` | Key numeric parameters by `attribute.name` (COMPONENTS.CODE-3, COMPONENTS.PUBLICATION-3). |
| `packages/sdk/src/verify/publication.ts`, `verify/index.ts` | Export `AttributeProp` and `attributeProps(publication)` enforcing COMPONENTS.CATALOG-15 prop-name rules (SDK.PUBLICATION-2). |
| `packages/sdk/src/execute/resolve.ts`, `src/index.ts` | Discriminate `ResolvedNode` on `type`; resolve prebuilt nodes via `attributeProps` into `Record<string, ResolvedValue>` (SDK.RESOLVE-1, SDK.RESOLVE-2). |
| `packages/sdk/src/execute/render.ts` | Type `ComponentFunction = (props: never) => unknown`; invoke prebuilt components with one props object (SDK.RENDER-1). |
| `packages/demo-svelte/src/genoa/context.ts`, `GenoaComponent.svelte`, `src/components/bindings.ts`, `packages/demo-svelte/README.md` | Drop `Binding.props`; spread `node.values` directly into Svelte prebuilt components; update README contract. |
| `packages/demo-react/src/genoa/GenoaComponent.tsx`, `src/components/index.tsx`, `packages/demo-react/README.md` | Drop `Binding.props`; map `Object.entries(node.values)` in React wrapper; update README contract. |
| `packages/demo-vue/src/genoa/GenoaComponent.ts`, `src/components/index.ts`, `packages/demo-vue/README.md` | Drop `Binding.props`; map `Object.entries(node.values)` in Vue wrapper; update README contract. |
| `packages/demo-vanilla/src/components/index.ts`, `src/components/site.ts`, `packages/demo-vanilla/README.md` | Accept single destructured props object in every prebuilt vanilla component; update README contract. |
| `.changeset/named-props.md` | Release changeset for breaking pre-1.0 minor bumps on `@genoacms/core`, `@genoacms/internal`, `@genoacms/language-adapter-ts`, and `@genoacms/sdk`. |
| `packages/core/demo/demo.ts`, `packages/core/demo/site.ts` | Switch `Name:` to `Label:` and fill `Prop name:` in browser seeder; send `name` in MCP seeder. |
| `packages/docs/src/routes/guide/consumer/+page.md`, `reference/sdk/attributes/+page.md`, `reference/sdk/documents/+page.md`, `reference/mcp/+page.md`, `guide/language-adapters/+page.md`, `packages/sdk/WRAPPERS.md` | Document named props, `ResolvedNode` union, `attributeProps`, `ComponentFunction`, required MCP `name`, and parameters named by prop name. |
| `packages/core/e2e/pages.test.ts`, `packages/core/e2e/mcp.test.ts` | Switch `Name:` to `Label:` and fill `Prop name:` in `addAttribute`; pass `name` in MCP e2e helpers. |
| Tests | Unit, browser, and e2e test files listed under Tests (plus fixture updates noted in Implementation). |
| `docs/architecture/components/`, `agent-access.md`, `sdk.md`, `docs/README.md`, `docs/MAP.md` | Updated to current after code lands (Steps 4). |

## Tests

### `packages/internal/src/components/attributes.test.js` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.CATALOG-15: propNameIssue accepts ASCII identifiers and rejects empty strings` | Valid names (`a`, `title`, `ctaLink`, `item_1`, `Key`, `Passthrough`, `children`) and empty `''` | `propNameIssue` runs on each | Valid names return `undefined`; `''` returns `'missing'` |
| `COMPONENTS.CATALOG-15: propNameIssue rejects invalid syntax and all 11 reserved names` | Invalid names (`1a`, `_a`, `a-b`, `a b`, `název`, `__proto__`) and all 11 reserved names | `propNameIssue` runs on each | Invalid names return `'invalid'`; all 11 reserved names return `'reserved'` |

### `packages/core/src/lib/script/components/componentHeader/component/attributeNames.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.CATALOG-15: requireValidPropNames accepts qualifying names, slots, and empty names when allowed` | Prebuilt header with `title`, `children`, `start`, `end`, and `''` | `requireValidPropNames(header, { allowEmpty: true })` runs | Does not throw |
| `COMPONENTS.CATALOG-15: requireValidPropNames refuses invalid syntax, all 11 reserved names, and duplicates` | Prebuilt headers with `'1bad'`, `'a-b'`, `' head'`, each of the 11 reserved names, and duplicate `'title'` | `requireValidPropNames(header, { allowEmpty: true })` runs | Throws `PropNameError` with exact `components/invalid-prop-name:`, `components/reserved-prop-name:`, or `components/duplicate-prop-name:` message |
| `COMPONENTS.CATALOG-15: requireValidPropNames refuses empty prop names when allowEmpty is false` | Prebuilt header with `name: ''` (with and without `schema.title`) | `requireValidPropNames(header, { allowEmpty: false })` runs | Throws `PropNameError` with COMPONENTS.PUBLICATION-4's titled message, or its untitled one without a title |
| `COMPONENTS.CATALOG-15: the refusal names the first violation in attributeOrder` | Keys `a` (`name: '1bad'`) then `b` (`name: 'key'`), with `attributeOrder` `['b', 'a']` | `requireValidPropNames` runs | Throws the `components/reserved-prop-name: "key" …` message |

### `packages/core/src/lib/script/components/componentHeader/editing.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.CATALOG-5, COMPONENTS.CATALOG-8, COMPONENTS.CATALOG-15: saving a header of either kind refuses non-empty invalid prop names before reading or writing` | Prebuilt and dynamic headers with attribute `name: 'bad-name'` | `saveComponentHeader` runs | Rejects with `components/invalid-prop-name:` without reading or writing storage or history |
| `COMPONENTS.CATALOG-5, COMPONENTS.CATALOG-8, COMPONENTS.CATALOG-15: saving a header of either kind allows empty prop names and refuses reserved or duplicate ones` | Stored prebuilt and dynamic headers | Saved with `name: ''`, then `name: 'key'`, then duplicate `'title'` | Empty succeeds; reserved and duplicate reject without writing |

### `packages/core/src/lib/script/components/layout.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.CATALOG-4, COMPONENTS.CATALOG-7, COMPONENTS.CATALOG-15: a stored header of either kind with UUID prop names stays valid and readable` | Prebuilt and dynamic headers with UUID `attribute.name` | Validated by `componentHeaderSchema` and read via catalog | Valid under COMPONENTS.CATALOG-4 and readable under COMPONENTS.CATALOG-7 |
| `COMPONENTS.CATALOG-8, COMPONENTS.CATALOG-15: updateComponent returns fail with prop-name error message and writes nothing` | Stored prebuilt and dynamic components | `updateComponent` called with `name: 'constructor'` | Returns `{ status: 'fail', text }` starting with `components/reserved-prop-name:` and storage is unchanged |

### `packages/core/src/routes/(admin)/components/registrar/[componentId]/Editor/Attribute.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.CATALOG-15: registrar shows Label and Prop name inputs for attributes` | Attribute with `schema.title: 'Hero heading'` and `name: ''` | Mounted in `Attribute.svelte` | Renders `Label:` bound to `schema.title` and `Prop name:` bound to `attribute.name`; no `Name:` label |

### `packages/core/src/lib/script/components/publication/payload.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.PUBLICATION-4, COMPONENTS.CATALOG-15: building a publication of either kind refuses empty, invalid, reserved, or duplicate prop names` | Prebuilt and dynamic headers with `''`, `'attr-1'`, `'ref'`, and duplicate `'title'` | `buildComponentPublication` runs | Throws `PublicationPayloadError` with exact `components/missing-prop-name:`, `invalid`, `reserved`, or `duplicate` message |
| `COMPONENTS.PUBLICATION-4, COMPONENTS.CATALOG-15: an empty prop name is refused with the titled or the untitled message` | `name: ''` with `schema.title` `'Hero heading'`, then with `''` | `buildComponentPublication` runs | COMPONENTS.PUBLICATION-4's titled message, then its untitled one, each filled in exactly |
| `COMPONENTS.PUBLICATION-4: publishing refuses the first violation in attributeOrder` | Keys `a` (`name: ''`) then `b` (`name: 'key'`), with `attributeOrder` `['b', 'a']` | `buildComponentPublication` runs | Throws the `components/reserved-prop-name:` message of `b` |
| `COMPONENTS.PUBLICATION-2: changing an attribute's prop name changes describingDigest` | Header before and after renaming `attribute.name` from UUID to `'heading'` | `describingDigest` computed on both | Digests differ |

### `packages/core/src/lib/script/components/publication/publishing.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.PUBLICATION-1, COMPONENTS.PUBLICATION-4: an unqualified prop name is refused before the policy is read and anything is analyzed` | Dynamic component on a fake adapter, with an attribute whose `name` is `''` | `publishComponent` runs | Rejects with `components/missing-prop-name:`; no policy read, no adapter call, no publication |

### `packages/language-adapter-ts/src/emit.test.ts` (unit)

Each fixture here gives `name` and `schema.title` different values, so reading either field is told
apart. Refusals are compared with COMPONENTS.CODE-3's exact messages.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.CODE-3: a parameter is named by the prop name, not the label or the uid` | uid `u-1`, `name: 'heading'`, title `Hero heading` | `signatureOf` runs | No diagnostics; declares `heading: string`, neither `HeroHeading` nor `u-1` |
| `COMPONENTS.CODE-3: an empty prop name is refused as unnameable and declares no parameter` | `name: ''`, title `Hero heading` | `signatureOf` runs | One `unnameable-attribute` diagnostic; no parameter from the title |
| `COMPONENTS.CODE-3: a prop name of invalid syntax is refused, not converted` | Names `Heading text`, `heading-text`, `1st`, `_a`, `název`, one at a time | `signatureOf` runs on each | `unnameable-attribute` quoting the name; no attribute parameter |
| `COMPONENTS.CODE-3: a prop name reserved by COMPONENTS.CATALOG-15 or by the adapter is refused` | The 11 reserved names, `bridge` and `dom`, then `key` on two attributes | `signatureOf` runs on each | `reserved-parameter-name` once per attribute |
| `COMPONENTS.CODE-3: a prop name that TypeScript reserves is refused, not suffixed` | Names `class`, `default`, `await`, `arguments` | `signatureOf` runs on each | `reserved-parameter-name`; no suffixed parameter |
| `COMPONENTS.CODE-3: a prop name two attributes carry declares one parameter and refuses the second` | Two attributes named `heading`, with different titles | `signatureOf` runs | One `colliding-attribute-names` diagnostic; `heading` declared once |
| `COMPONENTS.CODE-3: prop names differing only in case are different parameters` | Names `heading` and `Heading` | `signatureOf` runs | No diagnostics; both declared |
| `COMPONENTS.CODE-3: the preview names every parameter by its prop name, in attributeOrder` | `heading` then `bordered`, with `attributeOrder` reversed | `signatureOf` runs | `bordered: boolean` precedes `heading: string` |

### `packages/language-adapter-ts/src/sast/rules/declaredBounds.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.CODE-3, COMPONENTS.PUBLICATION-3: the declared-bound rule reads a numeric parameter by its prop name` | Number attribute `name: 'rows'`, title `Row count`, no maximum | A body loops up to `rows` | One `SAST-07` naming `rows` and `Row count` |

### `packages/core/src/lib/script/components/publication/index.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.PUBLICATION-4, COMPONENTS.PUBLICATION-6, COMPONENTS.CATALOG-15: publishComponent refuses a header of either kind with an unqualified prop name and writes nothing` | Stored prebuilt and dynamic headers with `name: ''` or UUID `name` | `publishComponent` runs | Rejects with `components/missing-prop-name:` or `components/invalid-prop-name:` and writes nothing |
| `COMPONENTS.PUBLICATION-2, COMPONENTS.PUBLICATION-4: naming props on a previously published component allows republishing` | Component published with old digest, header updated with qualifying prop names | `publishComponent` runs | Writes new publication and pointer |

### `packages/core/src/lib/script/mcp/tools/components.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGENT.TOOL-2, AGENT.TOOL-4: get_component returns each attribute's name and round-trips through update_component` | Component with `schema.title: 'Hero heading'` and `name: 'heading'` | `get_component`, then `update_component` with returned `attributes` | `get_component` returns `name: 'heading'`; `update_component` keeps `name: 'heading'` |
| `AGENT.TOOL-4, AGENT.ENDPOINT-4: update_component refuses attributes missing name as invalid arguments` | Prebuilt and dynamic components | `update_component` called with an attribute omitting `name` | Returns `isError: true` with `tools/invalid-arguments:` |
| `AGENT.TOOL-4, COMPONENTS.CATALOG-15: update_component stores explicit or empty name and refuses invalid or reserved names on both kinds` | Prebuilt and dynamic components | Called with `name: 'heading'`, `name: ''`, `name: 'bad-name'`, and `name: 'key'` | First two succeed; last two fail with `components/invalid-prop-name:` and `components/reserved-prop-name:` |
| `AGENT.TOOL-6, COMPONENTS.PUBLICATION-4: publish_component surfaces COMPONENTS.PUBLICATION-4 prop-name refusal` | Prebuilt and dynamic components with attribute `name: ''` | `publish_component` runs | Returns `isError: true` with `components/missing-prop-name:` |

### `packages/core/e2e/components.test.ts` (e2e)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.J-1d, COMPONENTS.CATALOG-15, COMPONENTS.CATALOG-8: registrar shows Label and empty Prop name and refuses invalid or reserved names` | Registered prebuilt and dynamic components with an added attribute | User checks `Label:` and empty `Prop name:`, submits `'1bad'`, then `'key'` | Both saves fail with visible error toasts naming `components/invalid-prop-name:` and `components/reserved-prop-name:` |
| `COMPONENTS.J-1d, COMPONENTS.CATALOG-15, COMPONENTS.CATALOG-8: registrar saves qualifying Prop name on both prebuilt and dynamic components` | Registered prebuilt and dynamic components | User sets `Label:` and `Prop name:` to `'heading'` on each, saves, and reloads | `'heading'` persists across reload on both kinds |
| `COMPONENTS.J-1d, COMPONENTS.CATALOG-15, COMPONENTS.CATALOG-8: registrar refuses one prop name on two attributes and writes nothing` | Registered prebuilt and dynamic components, each with two added attributes labelled `First` and `Second` | User sets both `Prop name:` to `heading` and submits | Error toast naming `components/duplicate-prop-name:`; the stored header has no attribute |
| `COMPONENTS.J-1d, COMPONENTS.CATALOG-15, COMPONENTS.CATALOG-8, COMPONENTS.PUBLICATION-4: a dynamic component saves an empty prop name, and publishing it is refused` | Registered dynamic component with an added attribute whose `Prop name:` is empty | User submits, then publishes | `Component updated`; publishing shows `components/missing-prop-name:` and writes nothing |
| `COMPONENTS.CODE-3, COMPONENTS.CATALOG-3: the signature names a parameter after the attribute's prop name, not after its label or uid` | Registered dynamic component with a string attribute, label `Heading text`, prop name `heading` | User saves and opens the code editor | The signature shows `heading: string` |
| `COMPONENTS.J-3d, COMPONENTS.PUBLICATION-4, COMPONENTS.PUBLICATION-6, COMPONENTS.CATALOG-15: publishing refuses a component with an empty prop name and succeeds once named` | Prebuilt component saved with an attribute whose `Prop name:` is empty | User publishes, then fills `'heading'`, saves, and publishes again | First publish shows `components/missing-prop-name:` and writes nothing; second publish succeeds |

### `packages/sdk/src/verify/publication.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.PUBLICATION-2: attributeProps returns prop names paired with schema.title keys in attributeOrder` | Prebuilt publication with `a1` (`name: 'heading'`, `title: 'Hero heading'`) and `a2` (`name: 'body'`, `title: 'Main body'`) | `attributeProps` runs | Returns `{ ok: true, value: [{ name: 'heading', key: 'Hero heading' }, { name: 'body', key: 'Main body' }] }` |
| `SDK.PUBLICATION-2: attributeProps refuses missing, invalid, reserved, and duplicate prop names` | Prebuilt publications with missing/`''`, `'550e8400-e29b'`, `'1a'`, each of 11 reserved names, and duplicate `'title'` | `attributeProps` runs on each | Refuses with `publication-attribute-missing-prop-name:`, `invalid-prop-name:`, `reserved-prop-name:`, or `duplicate-prop-name:` |
| `SDK.PUBLICATION-2: attributeProps allows children and multiple slots` | Prebuilt publication with `children`, `start`, `end` | `attributeProps` runs | Returns `{ ok: true, value: [...] }` |
| `SDK.PUBLICATION-2: attributeProps refuses the first violation in attributeOrder` | Keys `a` (`name: '1a'`) then `b` (`name: 'key'`), with `attributeOrder` `['b', 'a']` | `attributeProps` runs | `publication-attribute-reserved-prop-name: b: "key"` |

### `packages/sdk/src/execute/resolve.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.RESOLVE-1: resolves a prebuilt node into a named values record regardless of attributeOrder` | Prebuilt publication (`heading`/`Hero heading`, `body`/`Main body`) with reversed `attributeOrder` | `resolvePage` runs | `node.type === 'prebuilt'`, `node.values` equals `{ heading: 'first', body: 'second' }`, no `executable` key |
| `SDK.RESOLVE-1: looks up prebuilt node.data by own property so missing Object.prototype titles refuse` | Prebuilt publication with `schema.title: 'toString'`, `name: 'label'`, and empty `node.data` | `resolvePage` runs | Refuses with `node-missing-attribute:` |
| `SDK.RESOLVE-1: refuses a prebuilt publication whose prop names do not qualify` | Prebuilt publication with UUID `name` | `resolvePage` runs | Refuses with `publication-attribute-invalid-prop-name:` |
| `SDK.RESOLVE-1: keeps dynamic node values as a positional array` | Dynamic publication with two attributes | `resolvePage` runs | `node.type === 'dynamic'`, `Array.isArray(node.values)` is true in `attributeOrder` |
| `SDK.RESOLVE-2: componentsUsed and missingComponents traverse named slots on prebuilt nodes and positional slots on dynamic nodes` | Mixed prebuilt (with two slots `start`, `end`) and dynamic resolved tree | `componentsUsed` and `missingComponents` run | Lists all used names once in traversal order and reports missing prebuilt names only |

### `packages/sdk/src/execute/render.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.RENDER-1: calls a prebuilt component with one named props object, including multiple slots` | Prebuilt component with `heading` and two slots `start` and `end` | `renderPage` runs | Component receives one argument `{ heading, start: [node1], end: [node2] }` and `{}` when it has no attributes |
| `SDK.RENDER-1: calls a dynamic component positionally with its values and reserved arguments` | Dynamic component with two attributes | `renderPage` runs | Default export receives positional values followed by `net`, `undefined`, `dom`, `passthrough` |

## Steps

1. **Baseline:** run `node docs/tools/check-docs.mjs docs`, `pnpm --filter @genoacms/internal --filter @genoacms/sdk --filter @genoacms/language-adapter-ts test`, and `pnpm --filter @genoacms/core run test:unit`; record counts.
2. **Tests first:** write the new tests under `## Tests` with `it.fails` (by an agent that has not seen the implementation) and commit them on their own. The
   fixture changes of the adapter's tests listed above belong to the same commit.
3. **Implementation:**
   - Add shared prop-name helpers to `@genoacms/internal/attributes`.
   - Implement core validation (`attributeNames.ts`, `editing.server.ts`, `update.remote.ts`, `publication/payload.ts`, `publication/index.ts`), registrar UI (`AddAttribute.svelte`, `Editor/Attribute.svelte`), and MCP tools (`registry.server.ts`, `components.server.ts`).
   - Change the TypeScript adapter (`emit.ts`, `sast/rules/declaredBounds.ts`).
   - Implement SDK changes (`verify/publication.ts`, `verify/index.ts`, `execute/resolve.ts`, `execute/render.ts`, `src/index.ts`).
   - Update all four demos (`demo-svelte`, `demo-react`, `demo-vue`, `demo-vanilla`), demo seeders (`demo.ts`, `site.ts`), `e2e/pages.test.ts`, `e2e/components.test.ts`, `e2e/mcp.test.ts`, existing test fixtures, `WRAPPERS.md`, and `packages/docs`.
   - Remove every `it.fails` marker without changing assertions, and commit with `commit-subject`.
4. **Documents to current:** remove `State: new (RFC-0066)` and `**New** (RFC-0066)` markers from `components/`, `agent-access.md`, and `sdk.md`, fill their `- Test:` lines, update `verified`, `docs/README.md`, and regenerate `docs/MAP.md`; set `status: auditing` with `commits`. SDK.RESOLVE-1, SDK.RESOLVE-2 and SDK.RENDER-1 of `sdk.md` stay at `State: new (RFC-0067)` with `Test: none yet`.
5. **Audit:** run falsification audits on every added or changed statement and scenario audits on COMPONENTS.J-1d and COMPONENTS.J-3d by an agent that wrote none of the code. Amend this RFC for any open finding, then set `status: implemented` with `audit`.

## Verification

```bash
node docs/tools/check-docs.mjs docs
# 0 error(s)
pnpm --filter @genoacms/internal --filter @genoacms/language-adapter-ts --filter @genoacms/sdk test
# all tests pass; no it.fails left for RFC-0066
pnpm --filter @genoacms/core run test:unit
# all unit and browser tests pass
pnpm -r build
# all packages including demo-svelte, demo-react, demo-vue, demo-vanilla, and docs build with 0 errors
node scripts/test-level.mjs e2e --target packages/core:e2e/components.test.ts
node scripts/test-level.mjs e2e --target packages/core:e2e/pages.test.ts
node scripts/test-level.mjs e2e --target packages/core:e2e/mcp.test.ts
# in CI on main or locally with e2e credentials: all pass, COMPONENTS.J-1d and COMPONENTS.J-3d covered
```

Run a falsification audit on every statement this RFC adds or changes (COMPONENTS.CATALOG-2, COMPONENTS.CATALOG-3, COMPONENTS.CATALOG-5, COMPONENTS.CATALOG-8,
COMPONENTS.CATALOG-15, COMPONENTS.CODE-3, COMPONENTS.PUBLICATION-1, COMPONENTS.PUBLICATION-4, AGENT.TOOL-2, AGENT.TOOL-4, AGENT.TOOL-6, SDK.PUBLICATION-2, SDK.RESOLVE-1, SDK.RESOLVE-2, SDK.RENDER-1). Audit SDK.RESOLVE-1, SDK.RESOLVE-2 and SDK.RENDER-1
against this RFC's `## Specification`, since `sdk.md` holds RFC-0067's text of them. Also run a
scenario audit on COMPONENTS.J-1d and COMPONENTS.J-3d (WORKFLOW §6.3), by an agent that did not write the code. SDK.J-1a is
audited under RFC-0067. Record the audits as Verification entries and name them in `audit`. Until no finding is open, this RFC stays `auditing`
and findings are fixed by amending it (WORKFLOW §8.2).
