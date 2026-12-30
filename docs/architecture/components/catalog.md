---
type: architecture
title: Component catalog
codes: [CATALOG]
verified: 7584051c
---

# Component catalog

## Overview

A **component** is a named, typed description of the values it accepts, its **attributes**. The catalog
holds one **header** per component, of either kind: the code of a **prebuilt** one lives in the consuming
site, and that of a **dynamic** one is written in the CMS ([`publication.md`](publication.md)).

```mermaid
flowchart LR
  registrar[Registrar screens] & agent[Agent tools] --> catalog[Catalog: register, read, save, delete]
  catalog -->|one header per component, CATALOG-1| headers[(headers)]
  catalog -->|refuses to delete a component in use, CATALOG-10| compositions[Compositions]
  click compositions "compositions.md"
  click agent "../agent-access.md"
```

### Open findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-24 | **A node a dynamic component keeps reaches the page once it is placed.** The SDK's DOM facade builds a component's nodes in a document with no window, so while the component renders they lead nowhere. Placing the finished tree adopts the nodes into the page's document. A component that keeps a reference past its render, in an event listener or a callback, then reaches every element of the page through `parentElement` and restyles it. The way on to `window`, `ownerDocument.defaultView`, is refused when a component is published since RFC-0101, unless the name is put together at run time (COMPONENTS.D-52). No statement specifies the facade or the placement, so none is contradicted. Found 2026-11-17 by adopting a node built in `createHTMLDocument('')` into a jsdom page and reading both properties. | open |

## Specification

### Storage

#### COMPONENTS.CATALOG-1 · What is stored, and where

Every object is in the default bucket. *Flatted* is the serialization of the `flatted` package;
*JSON* is plain JSON.

| Object | Path | Form | Written |
| :-- | :-- | :-- | :-- |
| component header (CATALOG-2) | `.genoacms/components/headers/<uid>.json` | JSON | on create, save, undo, redo |
| header history (HISTORY-1) | `.genoacms/components/headers/<uid>.history` | Flatted | after a save that changed it, undo, redo |
| source definition (CODE-1) | `.genoacms/components/dynamic/<uid>/data.json` | Flatted | on create, save, undo, redo, publish |
| source history (HISTORY-1) | `.genoacms/components/dynamic/<uid>/history.json` | Flatted | after a save, undo, redo |
| publication (PUBLICATION-4) | `.genoacms/components/public/<uid>/<publicationId>.json` | JSON, signed | once |
| publication pointer (PUBLICATION-5) | `.genoacms/components/publications/<uid>.json` | Flatted | on every publication |
| composition entry (COMPOSITION-1) | `.genoacms/compositions/entries/<name>` | Flatted | on every composition edit |
| published composition tree (TREE-1) | `.genoacms/compositions/readables/<name>` | JSON, signed | on every build |
| build record (PREVIEW-5) | `.genoacms/compositions/builds/<name>` | JSON | removed, then written, on every build |

A file in `headers/` whose name ends in `.history` is not a component. The catalog's references are
the other file names, without `.json`.

- Test: `packages/core/src/lib/script/components/catalog.test.ts`, `packages/core/src/lib/script/components/componentHeader/io.server.test.ts`, `packages/core/src/lib/script/components/layout.test.ts`
- Level: unit

### Catalog

#### COMPONENTS.CATALOG-2 · A component header

```ts
type ComponentType = 'prebuilt' | 'dynamic'

interface ComponentHeader {
  uid: string                                 // a random UUID, given at creation
  type: ComponentType
  name: string                                // a label; not unique, not an identifier
  attributes: Record<string, Attribute>       // keyed by the attribute's uid (CATALOG-3)
  attributeOrder: string[]                    // attribute uids, in display order (and parameter order for dynamic components)
}
```

- Test: `packages/core/src/lib/script/components/catalog.test.ts`, `packages/core/src/lib/script/components/componentHeader/component/attributeInits.test.ts`, `packages/core/src/lib/script/components/layout.test.ts`
- Level: unit

#### COMPONENTS.CATALOG-3 · Attributes

An attribute is `{ uid, name, type, schema }`, where `schema` is a meta-schema of its value, of the
`Attribute` union of `@genoacms/internal/attributes`. Its label in the composition editor and its key in
the published composition tree (TREE-2) is `schema.title`. `name` is the prop name for every attribute
(CATALOG-15): for a prebuilt component it is the key under which the consuming site receives its value,
and for a dynamic component it names the parameter (CODE-3). `uid` keeps its role as identity.

| `type` | `schema.type` | Value on a composition (COMPOSITION-1) | Constraints a schema MAY carry |
| :-- | :-- | :-- | :-- |
| `boolean` | `boolean` | `boolean` | `default` |
| `number` | `number` | `number` | `minimum`, `maximum`, `multipleOf` (`> 0`), `decimalPlaces`, `default` |
| `string`, `text`, `markdown` | `string` | `string` | `minLength`, `maxLength`, `pattern`, `format`, `default` |
| `link` | `array` of link objects | `Array<{ isExternal: true, url } \| { isExternal: false, compositionName }>` | `minItems`, `maxItems`, `default` (array of link values) |
| `storageResource` | `array` of `{ bucket, name }` | `Array<{ bucket, name }>` | `minItems`, `maxItems`, `default` (array of `{ bucket, name }` values) |
| `documentReference` | `array` of `{ collection, id }` — CATALOG-13 (Document reference attributes) | `Array<{ collection, id }>` | `items.properties.collection.enum` (accepted collection names; absent accepts any, never empty), `minItems`, `maxItems` |
| `components` | `array` of `{ type: 'string', enum? }` | `Array<node uid>`, a slot | `items.enum` (accepted component names; absent or empty accepts any), `minItems`, `maxItems`, `default` |

Every schema has `title`, `description` and `required`. An unset constraint is an absent key: never
`null`, `undefined`, `''` or `[]`. Number attribute schema inputs (`default`, `minimum`, `maximum`,
`multipleOf`) and composition value inputs when `multipleOf` is unset accept decimals (`step="any"`), and
`minimum`/`maximum` of `0` are preserved.

- Test: `packages/core/src/lib/script/components/componentHeader/component/attributeInits.test.ts`, `packages/core/src/lib/script/components/componentHeader/component/constraints.test.ts`, `packages/core/src/lib/script/components/layout.test.ts`, `packages/core/src/routes/(admin)/components/registrar/[componentId]/Editor/Number.browser.test.ts`, `packages/core/src/routes/(admin)/components/compositions/[compositionName]/[nodeUid]/Editor/types/Components.browser.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

#### COMPONENTS.CATALOG-4 · A valid header

A stored header is valid when it matches CATALOG-2 with no other top-level field, every attribute
matches the meta-schema of its `type` with no field the meta-schema does not declare, every
`[key, attribute]` in `attributes` satisfies `attribute.uid === key`, and `attributeOrder` lists
every key of `attributes` exactly once with no duplicates or unknown uids. A stored header that is
not valid reads as absent.

- Test: `packages/core/src/lib/script/components/catalog.test.ts`, `packages/core/src/lib/script/components/componentHeader/component/attributeInits.test.ts`, `packages/core/src/lib/script/components/layout.test.ts`
- Level: unit

#### COMPONENTS.CATALOG-5 · Attribute names

Before anything is read or written, saving a header (CATALOG-8) refuses one where two attributes share
a `schema.title`, compared trimmed and case-sensitive, with an error whose message starts
with `components/duplicate-attribute-name:` and quotes each shared name (an empty one as
`an empty name`). It refuses one with an attribute whose trimmed `schema.title` is `passthrough`,
with an error whose message starts with `components/reserved-attribute-name:`. Before anything is
read or written, saving a header of either kind also enforces CATALOG-15 (Prop names) on every non-empty
`attribute.name`.

- Test: `packages/core/src/lib/script/components/componentHeader/component/attributeNames.test.ts`, `packages/core/src/lib/script/components/componentHeader/editing.server.test.ts`, `packages/core/src/lib/script/components/layout.test.ts`
- Level: unit

#### COMPONENTS.CATALOG-6 · Registering a component

The remote command `createComponent({ name, type, language, targets })` validates its argument: `name` a non-empty
string, `type` `prebuilt` or `dynamic`, `language` a non-empty string and `targets` a list of distinct non-empty strings, which only a
`dynamic` one may have, nothing else. It creates a header with a new random UUID, the given name and type, no attributes and an
empty `attributeOrder`. A dynamic component also gets a source definition in its language (CODE-1, CODE-6), with the given
`targets` (CODE-7), or without them the first platform its adapter declares. It answers:

| Case | Result |
| :-- | :-- |
| an invalid argument | `{ status: 'fail', text: 'Invalid data' }` |
| a language refused by CODE-6 | `{ status: 'fail', text }` with its message |
| `targets` that are empty, or hold a platform that is not declared | `{ status: 'fail', text }` with the message of CODE-7 |
| created | `{ status: 'success', text: 'Component created', uid }` |
| a permission denial | thrown |

The dialog asks `Targets` with checkboxes when the chosen language has several platforms, the first one checked. `Create` waits for at least one.

- Test: `packages/core/src/lib/script/components/catalog.test.ts`, `packages/core/src/lib/script/components/language.creation.test.ts`, `packages/core/src/lib/script/components/editor/targets.test.ts`, `packages/core/src/routes/(admin)/components/registrar/CreateComponentHeader.browser.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

#### COMPONENTS.CATALOG-7 · Reading the catalog

`/components/registrar` lists every valid header, of both kinds. `/components/registrar/<uid>` shows
one, with its history depth (HISTORY-1) and the time of its last publication, and answers 404
`No such component` for a reference with no valid header (`ObjectNotFoundError`, invalid JSON, or
JSON failing CATALOG-4). Any other storage failure reading a header propagates.

- Test: `packages/core/src/lib/script/components/catalog.test.ts`, `packages/core/src/lib/script/components/componentHeader/io.server.test.ts`, `packages/core/src/lib/script/components/layout.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

#### COMPONENTS.CATALOG-8 · Saving a header

The remote command `updateComponent({ header, version })` validates the header against CATALOG-4 and
applies CATALOG-5 (including CATALOG-15 on every non-empty `attribute.name`). A header whose `uid` names no
stored component is refused with `components/no-such-component: <uid> does not exist.` The header is
stored with the stored `type`, whatever `type` it carries, conditionally on `version` (HISTORY-2), and
the step is recorded (HISTORY-1).

| Case | Answer |
| :-- | :-- |
| Valid save | `{ status: 'success', text: 'Component updated', historyLength, futureLength, version }` |
| Invalid argument or CATALOG-4 failure | `{ status: 'fail', text: 'Invalid data' }` |
| CATALOG-5, CATALOG-15, unknown component, or HISTORY-2 conflict | `{ status: 'fail', text }` with the error's message |
| Any other failure | Thrown |

The form actions `undo` and `redo` of `/components/registrar/<uid>` take the form field `version`
and step its history (HISTORY-1, HISTORY-2).

- Test: `packages/core/src/lib/script/components/componentHeader/user.server.test.ts`, `packages/core/src/lib/script/components/componentHeader/editing.server.test.ts`, `packages/core/src/lib/script/components/layout.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

#### COMPONENTS.CATALOG-9 · Deleting a component

Deleting reads the stored header. A dynamic component loses its header, its header history, its
source directory `.genoacms/components/dynamic/<uid>/`, its publications directory and its pointer.
A prebuilt one loses its header, its header history, its publications directory and its pointer; a
reference with no stored header is refused with `components/no-such-component: <uid> does not exist.`,
and a reference whose stored header is dynamic is refused with an error whose message starts with
`components/not-prebuilt:`. Before anything is removed, deletion is refused while any published composition
tree or current draft composition entry references the component's `uid` (CATALOG-10), with an error whose
message starts with `components/in-use:` and names the compositions. Removing an object that is already
absent is not a failure.

| Surface | Input | Refusal | Success |
| :-- | :-- | :-- | :-- |
| form action `delete` of `/components/registrar/<uid>` | the route | `components/in-use` as 409 `{ reason }`; permission denial as 403; others thrown | 307 to `.` |
| form actions `deleteSelected` of `/components/registrar` and `/components/editor` | `ids`, `names`: JSON arrays of strings; `confirmation`: the names joined by `, ` | 400 `{ reason }`: `selection/malformed`, `selection/empty`, `selection/mismatched`, `selection/not-confirmed`; 403 on denial; a failure at the n-th as 409 `{ reason: 'selection/partial: removed <n> of <total>; <message>' }` | `{ success: true }` |
| remote form `deleteComponentRemote({ uid, name })` (dynamic only) | `name` must equal the component's | `{ status: 'fail', text: 'Confirmation phase "<name>" doesn\'t match "<actual>"' }`, or the in-use message | `{ status: 'success', text: 'Component deleted' }` |

Comparing confirmations ignores spaces around the commas. The editor's `deleteSelected` refuses a
prebuilt component as CODE-2 does. The registrar's `Delete component` dialog asks `To confirm
deletion, type "<name>":`, and its `Yes, delete <name>` stays disabled until the text typed equals
the component's name.

- Test: `packages/core/src/lib/script/components/catalog.test.ts`, `packages/core/src/lib/script/components/componentHeader/io.server.test.ts`, `packages/core/src/lib/script/components/componentHeader/user.server.test.ts`, `packages/core/src/lib/script/components/composition/tree/dependents.server.test.ts`, `packages/core/src/lib/script/components/registration.server.test.ts`, `packages/core/e2e/components.test.ts`, `packages/core/e2e/compositions.test.ts`
- Level: unit, e2e

#### COMPONENTS.CATALOG-10 · The compositions that pin a component

The compositions depending on a component are those whose published tree (`.genoacms/compositions/readables/`,
read verified) or current draft composition entry (`.genoacms/compositions/entries/`, read raw, inspecting
`entry.contents.nodes` and ignoring `history`/`future`) has a node whose component `uid` matches.
Each is reported with its node count (deduplicated per composition name using the larger of the published
and draft node counts). A tree or draft entry that cannot be read or verified is reported as
unreadable and does not refuse a deletion (D-12, D-18). The remote query `compositionsPinningComponent(uid)`
answers `{ status: 'success', compositions: [{ name, nodes }], unreadable }`, or `{ status: 'fail', text,
compositions: [], unreadable: [] }`.

- Test: `packages/core/src/lib/script/components/catalog.test.ts`, `packages/core/src/lib/script/components/composition/tree/dependents.server.test.ts`, `packages/core/e2e/compositions.test.ts`
- Level: unit, e2e

#### COMPONENTS.CATALOG-11 · Component permissions

Each operation requires, before anything is read or written:

| Operation | Permission |
| :-- | :-- |
| listing the catalog or the dynamic components, reading a header or its history depth, a publication's status, the composable components | `components:read` |
| registering (CATALOG-6), deleting (CATALOG-9), listing the compositions that pin a component (CATALOG-10) | `components:register` |
| saving a header, stepping its history | `components:modify` |
| reading a source definition, its signature preview or its history depth, saving a body, stepping its history | `components:code` |
| publishing (PUBLICATION-1) | `components:modify`, and `components:code` when the stored kind is `dynamic` |

No permission implies another. Every operation checks its permission before reading any header or
storage object (except `components:code` on publishing, which is checked after `components:modify`
and reading the stored kind).

- Test: `packages/core/src/lib/script/components/catalog.test.ts`, `packages/core/src/lib/script/components/componentHeader/user.server.test.ts`, `packages/core/src/lib/script/components/editor/user.server.test.ts`, `packages/core/src/lib/script/components/permissions.test.ts`, `packages/core/src/lib/script/components/publication/user.server.test.ts`, `packages/core/src/lib/script/components/registration.server.test.ts`
- Level: unit

#### COMPONENTS.CATALOG-16 · A component identifier is one name

A component or publication identifier counts only when it consists of ASCII letters, digits, `-` and `_`,
whether it comes in a request, from an agent or from a stored object. The identifiers core makes are such
(CATALOG-2, PUBLICATION-4).

Any other names something that does not exist. Each operation answers as it does for one, and core reads,
writes and deletes no object for it.

- Test: `packages/core/src/lib/script/components/identifiers.server.test.ts`
- Level: unit

#### COMPONENTS.CATALOG-13 · Document reference attributes

An attribute of the type `documentReference` references documents of collections. Its schema is:

```ts
interface DocumentReferenceMetaSchema {
  type: 'array'
  title: string
  description: string
  required: boolean
  items: {
    type: 'object'
    properties: {
      collection: { type: 'string', minLength: 1, enum?: string[] }   // the accepted collections
      id: { type: 'string', minLength: 1 }
    }
    required: ['collection', 'id']
    additionalProperties: false
  }
  uniqueItems: true
  minItems?: number
  maxItems?: number
}
```

Its value on a composition (COMPOSITION-1) is `Array<{ collection: string, id: string }>`: a document `id` of the
collection named `collection`, as the database stores it, in the order the user picked them.
`enum`, when present, lists one or more collection names, each once; absent, every collection
accepts. The schema carries no `default`, and a header whose `documentReference` attribute carries
a member the interface does not declare is not valid (CATALOG-4).

- Test: `packages/core/src/lib/script/components/componentHeader/component/attributeInits.test.ts`, `packages/core/src/lib/script/components/layout.test.ts`
- Level: unit

#### COMPONENTS.CATALOG-14 · Choosing the accepted collections

On `/components/registrar/<uid>`, a `documentReference` attribute offers the names of every
collection of the catalog (`collections.md` COLLECTIONS.CATALOG-1), whatever the user's grants, under `Accepted
collections`. Choosing none leaves `enum` absent, and the attribute shows `Any collection`.
Choosing any sets `enum` to the chosen names, in the catalog's order. A name in the stored `enum`
that the catalog no longer has is shown as `<name> (no longer exists)` and stays until it is
unchosen. `minItems` and `maxItems` are edited as for `storageResource`.

- Test: `packages/core/src/routes/(admin)/components/registrar/[componentId]/Editor/DocumentReference.browser.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

#### COMPONENTS.CATALOG-15 · Prop names

Every attribute of both component kinds carries its prop name in `attribute.name`, including slots
(`components` attributes). `children` is not reserved, and a component MAY have several slots. A
prop name **qualifies** when all three hold:

- it matches `^[A-Za-z][A-Za-z0-9_]*$` (an ASCII letter followed by ASCII letters, digits, or `_`);
- it is unique within the component (case-sensitive);
- it is not one of the 11 reserved names: `key`, `ref`, `is`, `passthrough`, `constructor`,
  `hasOwnProperty`, `isPrototypeOf`, `propertyIsEnumerable`, `toLocaleString`, `toString`,
  `valueOf` (the legacy `Object.prototype` names starting with `__` are already excluded by the
  leading ASCII letter rule).

A stored header whose prop names do not qualify stays valid under CATALOG-4 and readable under CATALOG-7.
On `/components/registrar/<uid>` for both component kinds, each attribute shows a `Label:` input
bound to `schema.title` and a `Prop name:` input bound to `attribute.name`. Adding a new attribute
to any component initializes `name` to `''`.

Saving a header of either kind (CATALOG-8) allows empty `name` (`''`) so drafts can be saved before
publishing. For every non-empty `attribute.name`, checked in `attributeOrder`, saving refuses
before anything is read or written on the first violation, and the registrar shows the error text:

| Case | Condition | Error message |
| :-- | :-- | :-- |
| Invalid syntax | Non-empty `name` fails `^[A-Za-z][A-Za-z0-9_]*$` | `components/invalid-prop-name: "<name>" is not a valid prop name. A prop name must start with an ASCII letter and contain only ASCII letters, digits, or underscores.` |
| Reserved name | `name` is in the 11 reserved names | `components/reserved-prop-name: "<name>" is a reserved prop name. Choose another prop name.` |
| Duplicate name | Two attributes carry the same non-empty `name` | `components/duplicate-prop-name: "<name>" is used by more than one attribute. Each attribute must have a unique prop name.` |

- Test: `packages/internal/src/components/attributes.test.js`, `packages/core/src/lib/script/components/componentHeader/component/attributeNames.test.ts`, `packages/core/src/lib/script/components/componentHeader/editing.server.test.ts`, `packages/core/src/lib/script/components/layout.test.ts`, `packages/core/src/routes/(admin)/components/registrar/[componentId]/Editor/Attribute.browser.test.ts`, `packages/core/src/lib/script/components/publication/payload.test.ts`, `packages/core/src/lib/script/components/publication/index.test.ts`, `packages/core/src/lib/script/mcp/tools/components.test.ts`, `packages/language-adapter-ts/src/emit.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-1 | One catalog holds both kinds, and the stored kind decides what is stored | CATALOG-2, CATALOG-6 | [why](catalog.background.md#d-1) |
| D-2 | An attribute is a JSON Schema of its value, and an unset constraint is an absent key | CATALOG-3 | [why](catalog.background.md#d-2) |
| D-3 | Permissions follow the intent of an operation, and hold for the whole instance | CATALOG-11, COMPOSITION-10 | [why](catalog.background.md#d-3) |
| D-12 | A component pinned by a published composition cannot be deleted | CATALOG-9, CATALOG-10 | [why](catalog.background.md#d-12) |
| D-16 | `richText` is removed rather than implemented | CATALOG-3, TREE-3 | [why](catalog.background.md#d-16) |
| D-18 | Deleting also checks draft compositions and internal links, not only published trees | CATALOG-9, CATALOG-10, COMPOSITION-8 | [why](catalog.background.md#d-18) |
| D-22 | A document reference names its collection, and has no default | CATALOG-13 | [why](catalog.background.md#d-22) |
| D-29 | Prop names are checked on save and publish, never when a stored header is read | CATALOG-15, PUBLICATION-4 | [why](catalog.background.md#d-29) |

## Scenarios

### COMPONENTS.J-1a · A user registers a component and gives it attributes

CATALOG-6, CODE-6, CATALOG-7, CATALOG-3, CATALOG-8.

```mermaid
sequenceDiagram
  actor U as User
  participant R as Registrar
  participant S as Default bucket
  U->>R: createComponent name, type, and a language when there are several (CATALOG-6, CODE-6)
  R->>S: write the header, and a source definition when dynamic (CATALOG-1, CODE-1)
  R-->>U: Component created, uid
  U->>R: /components/registrar
  R-->>U: every valid header (CATALOG-7)
  U->>R: add an attribute, rename, updateComponent with version (CATALOG-3, CATALOG-8)
  R->>S: write the header if its version still matches (HISTORY-2)
  R-->>U: Component updated, the history depth, the new version (CATALOG-8)
```

### COMPONENTS.J-1b · A user undoes and redoes a change of the header

HISTORY-1, CATALOG-8. Undo is enabled as soon as
the save answers; undo and redo step the stored header without leaving the page, and a component
just created has nothing to step.

### COMPONENTS.J-1c · A user limits a document reference to some collections

CATALOG-14, CATALOG-13, CATALOG-8. The
attribute offers every collection of the catalog; choosing none accepts any.

### COMPONENTS.J-1d · A user sets prop names on a component

CATALOG-15, CATALOG-8.

```mermaid
sequenceDiagram
  actor U as User
  participant R as Registrar
  participant S as Default bucket
  U->>R: add attribute to a component (CATALOG-15)
  R-->>U: card with Label and empty Prop name (CATALOG-15)
  alt user enters a non-qualifying prop name and submits
    U->>R: updateComponent with invalid, reserved, or duplicate prop name (CATALOG-8)
    R-->>U: visible error toast, nothing written (CATALOG-15, CATALOG-8)
  else user leaves prop name empty or enters a qualifying prop name and submits
    U->>R: updateComponent with version (CATALOG-8)
    R->>S: write the header if its version still matches (HISTORY-2)
    R-->>U: Component updated, new version (CATALOG-8)
  end
```

### COMPONENTS.J-4a · A user deletes a component

CATALOG-9. `Yes, delete` stays disabled until the component's
name is typed in full; the header, its history, the source directory, the publications and the
pointer are removed, and the component leaves the catalog.

### COMPONENTS.J-4b · A published composition pins the component

CATALOG-10, CATALOG-9.

```mermaid
sequenceDiagram
  actor U as User
  participant R as Registrar
  participant S as Default bucket
  U->>R: Delete
  R->>S: list .genoacms/compositions/readables/, read each tree verified (CATALOG-10)
  R-->>U: the compositions pinning it, with their node counts (CATALOG-10)
  U->>R: Yes, delete
  R-->>U: components/in-use: <compositions>, and nothing is removed (CATALOG-9)
```

### COMPONENTS.J-4c · A user deletes several components at once

CATALOG-9. `deleteSelected` removes each named in
the confirmation, and a confirmation that does not name everything selected is refused.
