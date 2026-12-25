---
type: rfc
number: 64
title: Document reference attributes, and the SDK's initialization
status: auditing
commits: [1d785600, 87c78564, 031388aa, 0bf6d1d4, 7611f15f, 0402b88f]
audit: []
depends: [59]
architecture: [architecture/components.md, architecture/sdk.md, architecture/agent-access.md, architecture/collections.md]
changes: [CMP-13 added, CMP-14 added, PGE-14 added, PGE-15 added, PGE-16 added, PGE-17 added, TRE-5 added, INI-1 added, TRD-3 added, RSL-3 added, CMP-3 compatible, PGE-2 compatible, PGE-4 compatible, PGE-10 compatible, TRE-2 breaking, TRE-3 compatible, TOL-11 compatible, TOL-17 compatible, PCK-1 compatible, PCK-2 compatible, TRD-2 breaking, RSL-1 breaking, RSL-2 compatible]
commit-subject: "feat(core,sdk,internal,language-adapter-ts): document reference attributes and hoistGenoa (RFC-0064)"
---

# RFC-0064: Document reference attributes, and the SDK's initialization

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

Adds the `documentReference` component attribute type and the `hoistGenoa` SDK initialization entry point for GitHub issue #45, and attaches statement IDs to existing SDK tests so `sdk.md` (`ff73c4c6`) is verified.

Implements the architecture decisions committed at `16dc39e5`:

- `components.md` author decisions: NU13 (`documentReference` array type), NU14 (`{ collection, id }` shape and `enum`), NU15 (tree holds references only), NU16 (deletion warnings, read permission to add), and NU17 (node readers see documents whole).
- `components.md` design decisions: ND22 (reference names collection, no default), ND23 (tree carries references, not documents), ND24 (only added references are checked), ND25 (server reads referenced documents whole), and ND26 (page editor uses collection listing picker).
- `sdk.md` decisions: FU2 (per-collection resolvers), FU3 (`hoistGenoa` initialization phase), FD4 (site resolves documents per collection), FD5 (missing resolver refuses page, missing document left out), and FD6 (initialization fails on untrusted key manifest).

Consumer initialization and rendering with document resolvers:

```ts
const genoa = await hoistGenoa({
  rootPublicKey,
  storage,
  documents: { authors: (id) => db.getAuthor(id) }
})
const tree = await genoa.pageTree('home')
if (!tree.valid) throw new Error(tree.reason)
const rendered = await genoa.render(tree.value, { components })
```

Summary of changes:

1. **A new attribute type, `documentReference`.** Defined in CMP-13 (Document reference attributes) and CMP-14 (Choosing the accepted collections). Its value is `Array<{ collection, id }>`. Its schema MAY limit collections with `items.properties.collection.enum`, carries `minItems`, `maxItems`, `uniqueItems: true`, and has no `default`. The registrar offers every catalog collection under `Accepted collections`.
2. **Saving references.** Defined in PGE-14 (Saving document references). Only a changed value is checked. Only its new references are checked against `enum`, `db:collection:read`, and collection existence, in that order. The page screens in PGE-4 (Editing a node) and `set_values` in TOL-11 (Setting values) share this check.
3. **Showing and picking.** Defined in PGE-15 (Reading the referenced documents), PGE-16 (Picking documents), and PGE-17 (The referenced documents in the node editor). Opening a node reads its stored documents whole, without collection permissions, after the node answers. The editor picks one collection at a time via the listing and shows each document or warning.
4. **The published tree.** Defined in TRE-5 (Document references in the tree). A reference value stays in the tree as stored. Building reads no referenced document.
5. **The SDK.** Defined in INI-1 (Hoisting the SDK), TRD-3 (References in a tree), and RSL-3 (Resolving documents). `hoistGenoa` takes `storage` and per-collection document resolvers, verifies the key manifest before answering, and resolves and renders pages with those resolvers. Every document is resolved once and all at once. Existing entry points stay unchanged and refuse pages holding references.
6. **The TypeScript language adapter.** Types the parameter of a `documentReference` attribute as `readonly unknown[]`, the documents the SDK resolves.
7. **SDK test titles.** Every existing SDK test checking a statement of `sdk.md` carries its statement ID. Statements with no test receive one so `sdk.md` names its tests.

## Specification

The statements this RFC adds are those of `components.md` and `sdk.md` marked `new (no RFC yet)` at `16dc39e5`. Their text in those documents is normative as written and is not repeated here. This RFC changes their `State:` to `new (RFC-0064)`:

- `components.md` component and tree statements: CMP-13 (Document reference attributes), CMP-14 (Choosing the accepted collections), and TRE-5 (Document references in the tree).
- `components.md` page statements: PGE-14 (Saving document references), PGE-15 (Reading the referenced documents), PGE-16 (Picking documents), and PGE-17 (The referenced documents in the node editor).
- `sdk.md` statements: INI-1 (Hoisting the SDK), TRD-3 (References in a tree), and RSL-3 (Resolving documents).
- Scenarios: NJ1c (limit a document reference to some collections), NJ5d (reference documents on a page), and FJ1b (render a page that references documents).

The changed statements follow, each in full.

#### CMP-3 · Attributes (`components.md`)

As now, with this row added after `storageResource`:

| `type` | `schema.type` | Value on a page — PGE-1 (A page entry) | Constraints a schema MAY carry |
| :-- | :-- | :-- | :-- |
| `documentReference` | `array` of `{ collection, id }` — CMP-13 (Document reference attributes) | `Array<{ collection, id }>` | `items.properties.collection.enum` (accepted collection names; absent accepts any, never empty), `minItems`, `maxItems` |

#### PGE-2 · Creating a page (`components.md`)

As now, updating the new-node default value rule as follows. "A new node has a value for every attribute of the component's stored header: the schema's `default` when it is truthy, otherwise `false`, `0`, `''`, or `[]` for `link`, `storageResource`, `documentReference` and `components`."

#### PGE-4 · Editing a node (`components.md`)

As now, updating the non-slot value validation rule as follows. Each value of a non-slot attribute is checked as TOL-11 (Setting values) checks it, and a `documentReference` value as PGE-14 (Saving document references) says. A value that fails fails the action with 400 `{ reason: 'pages/invalid-value: <attribute uid>: <what does not match>' }`. A permission denial from PGE-14 (Saving document references) fails the action with 403.

#### PGE-10 · Page permissions (`components.md`)

As now, with two rows added to the table:

| Operation | Permission |
| :-- | :-- |
| adding a reference into a collection — PGE-14 (Saving document references) | `db:collection:read` on that collection, besides the edit's own |
| reading the documents a node references — PGE-15 (Reading the referenced documents) | `pages:read` alone |

#### TRE-2 · A node of the tree (`components.md`)

As now, with the value type:

```ts
type ReadableAttributeValue =
  boolean | number | string | string[] | ReadablePageNode[] | Array<{ collection: string, id: string }>
```

#### TRE-3 · Values in the tree (`components.md`)

As now, with this row added after `storageResource`:

| Attribute type | Value in the tree |
| :-- | :-- |
| `documentReference` | the references as stored, in order — TRE-5 (Document references in the tree) |

#### TOL-11 · Setting values (`agent-access.md`)

`set_values({ page, version, node, values })`, `values` mapping attribute uids to values, replaces those values of the node and returns `{ version }`. Each value must match its attribute's type in `components.md` CMP-3 (Attributes) and meta-schema, with a `documentReference` value checked under `components.md` PGE-14 (Saving document references). One that does not fails with `pages/invalid-value: <attribute uid>: <what does not match>`, a permission denial from PGE-14 (Saving document references) is thrown, and nothing is written. An attribute of type `components` fails with `pages/slot-not-a-value: <uid>`. Slots change through TOL-10 (Adding a node), TOL-12 (Moving a node), and TOL-13 (Removing a node).

#### TOL-17 · Tool permissions (`agent-access.md`)

As now, with the `set_values` row updated:

| Tool | Permissions |
| :-- | :-- |
| `set_values` | `pages:read`, `pages:content_edit`, and `db:collection:read` on each added reference's collection — `components.md` PGE-14 (Saving document references) |

#### PCK-1 · Opening a picker (`collections.md`)

A reference, references, file, or files field opens its picker in a new tab. Each `Choose from <collection>` button of a `documentReference` attribute on a page does the same — `components.md` PGE-16 (Picking documents). Files open `/storage?selectionId=<id>` and references open `/collections/<collection>?selectionId=<id>`, where `<id>` is a random UUID of that field or button, fixed while mounted.

#### PCK-2 · The picker protocol (`collections.md`)

As now, except its last paragraph, which becomes this table and the sentence after it:

| Kind | `maxItems` |
| :-- | :-- |
| reference, file | `1` |
| references | `0` (no limit) |
| files | the schema's `maxItems`, or `0` |
| `documentReference` attribute | what `components.md` PGE-16 (Picking documents) says |

The opener closes its channel when the field unmounts.

#### TRD-2 · Reading a page tree (`sdk.md`)

As now, updating the `data` value rule. Every value of `data` is a boolean, a number, a string, an array of strings, an array of references — TRD-3 (References in a tree) — or an array of nodes.

#### RSL-1 · Resolving a page (`sdk.md`)

As now, adding `readonly unknown[]` (a list of resolved documents — RSL-3 (Resolving documents)) to `ResolvedValue`:

```ts
type ResolvedValue =
  boolean | number | string | readonly string[] | readonly ResolvedNode[] | readonly unknown[]
```

#### RSL-2 · The prebuilt components a page needs (`sdk.md`)

As now, updating the `isChildren` rule as follows. `isChildren(value)` is true for an array whose members are all objects, as a slot's are, and for an empty array. It is never true for a list of documents resolution built — RSL-3 (Resolving documents) — empty or not, whatever the documents hold.

### Additional observable rules

#### Error messages and refusals

| Case | Condition | Outcome |
| :-- | :-- | :-- |
| Refused manifest | `hoistGenoa` reads a refused manifest — INI-1 (Hoisting the SDK) | Rejects with `new Error(<reason>)` |
| Missing resolvers | Tree references collections with no resolver — RSL-3 (Resolving documents) | Refuses with `document-resolver-missing: 'a', 'b'` |
| Non-list value | Changed `documentReference` value is not a list — PGE-14 (Saving document references) | Fails with `must be a list` |
| Malformed item | Changed value holds a bad entry — PGE-14 (Saving document references) | Fails with `must be a { collection, id } object` |
| Duplicate reference | Changed value repeats `{ collection, id }` — PGE-14 (Saving document references) | Fails with `<collection>/<id> is referenced twice` |
| Below minimum | Shrinking value breaks `minItems` — PGE-14 (Saving document references) | Fails with `must have at least <n> items` |
| Above maximum | Growing value breaks `maxItems` — PGE-14 (Saving document references) | Fails with `must have at most <n> items` |
| Wildcard collection | New reference targets `'*'` — PGE-14 (Saving document references) | Throws `PermissionDeniedError` naming resource `'*'` |

#### Item-count limits on save

In PGE-14 (Saving document references), a non-array stored value counts as length `0`. Comparing the sent list length against the stored list length:

| Case | Condition | Outcome |
| :-- | :-- | :-- |
| Shrinking value | Sent length is less than stored length | Checks `minItems` only; fails with `must have at least <n> items` when below it |
| Growing value | Sent length is greater than stored length | Checks `maxItems` only; fails with `must have at most <n> items` when above it |
| Same-length replacement | Sent length equals stored length | Checks neither limit; passes even if stored value already breaks a limit |

#### Validation stage order, deferred reads, and shared document values

- **Stage order across references.** Each check stage of PGE-14 (Saving document references) runs over every new reference before the next stage starts. One reference refused by `enum` fails before an unreadable collection; a permission denial on one collection fails before `no collection` on another.
- **Node-scoped deferred document reads.** Opening a node reads only the documents named by that node's stored values, all at once, after the node's own data is answered — PGE-15 (Reading the referenced documents).
- **Shared document values.** In RSL-3 (Resolving documents), resolution calls a resolver once per `collection` and `id`. Its returned value is placed unchanged and unfrozen into every list naming it, while the list itself is frozen.

### Target diagrams

`components.md` NJ5d (reference documents on a page) and `sdk.md` FJ1b (render a page that references documents), as committed in `16dc39e5`, are unchanged by this RFC.

## Non-goals

- Resolving documents when the page is built ("prebuild") — NU15 (tree holds references only).
- Moving prebuilt `components`, the other render options, the demos, or their framework wrappers onto `hoistGenoa`, or deprecating `Verifier`, `resolvePage`, and `renderPage` — FU3 (`hoistGenoa` initialization phase).
- Re-reading the key manifest — FF1 (long-lived verifier does not refresh key manifest), issue #48.
- Typing a document's fields in the TypeScript signature: it is `readonly unknown[]`.
- Checking on a save or a build that a referenced document exists — ND24 (only added references are checked).
- Adding a `default` for `documentReference` — ND22 (reference names collection, no default).

## Critique

**Pros**
- One new attribute type reuses existing pieces: the collection listing picker, listing cell rendering, and the database contract's `{ collection, id }` shape. It also reuses SDK resolution, which fetches all page dependencies at once.
- The saving rule is monotone and local. A stored value never blocks a save, a shrinking value breaks only `minItems`, a growing one breaks only `maxItems`, and a replacement breaks neither. Permissions are asked only of added references.
- `hoistGenoa` starts SDK initialization with the one option that needs it, under the names the refactor keeps (`storage`, `documents`). Sites adopting references now are not broken by that refactor.
- Existing SDK behavior becomes verified as a side effect, by retitling tests only.

**Cons & trade-offs**
- TRE-2 (A node of the tree) is `breaking`: an SDK before this RFC refuses a page holding references with `node-missing-component`. A site must upgrade the SDK before an author uses the type.
- Reading referenced documents whole for anyone with `pages:read` is the accepted exception of NU17 (node readers see documents whole). A role meant to see only pages sees these documents too.
- Opening a node reads one document per reference, with no cap when `maxItems` is unset.
- Two ways to render coexist for a while: `hoistGenoa` with references, and the old entry points without.

**Blindspots & missed edge cases**
- **A document is CMS editors' data, never a node.** An editor can write a document shaped like a resolved node with an `executable`. Checking shape alone would run unsigned code. RSL-2 (The prebuilt components a page needs) and RSL-3 (Resolving documents) exclude document lists by identity, and a test plants such a document.
- A renamed collection breaks every reference into it; only the warning in PGE-17 (The referenced documents in the node editor) shows it.
- Every node referencing one document shares one object. A dynamic component that mutates it changes what others receive, as with `passthrough`. Freezing the site's documents was judged too intrusive.
- When an attribute's `enum` names a collection no longer in the catalog, the node editor omits it from picker buttons and CMP-14 (Choosing the accepted collections) shows it as `(no longer exists)`.
- The registrar shows every collection name to anyone who edits a component (the author's decision), so collection names are not confidential from component editors.
- Agents read a page's references through `get_page` as stored. This RFC gives them no tool to read referenced documents beyond the collection tools, which keep their permissions.
- A replacement keeps a value that already breaks `maxItems` after a schema tightened. The item-count rule of PGE-14 (Saving document references) checks `maxItems` only when a value grows, so such a value shrinks only when a user removes references.
- `'*'` is no collection a reference can name. Referencing it causes a permission denial even for an administrator, rather than the 500 `permission-check-wildcard-resource` gives. The collection route `/collections/*` reaches `permission-check-wildcard-resource` still, outside this RFC.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

### Internal attribute types, schemas, and inits

In `packages/internal/src/components/attributes.d.ts`, add `DocumentReferenceAttributeType`, `DocumentReferenceValue`, `DocumentReferenceMetaSchema` (CMP-13), and `DocumentReferenceAttribute` to `AttributeType` and `Attribute`:

```ts
export type DocumentReferenceAttributeType = 'documentReference'
export interface DocumentReferenceValue { collection: string; id: string }
export type DocumentReferencesAttributeValue = DocumentReferenceValue[]
```

- `attribute/schemas.ts`: export `documentReferenceValueSchema`, the `items` object of CMP-13 without `enum`, as `linkValueSchema` is for links.
- `component/types.ts` and `attribute/types.ts`: re-export the new types and add `DocumentReferencesAttributeValue` to the value union.
- `component/schemas.ts`: add `documentReferenceMetaSchema` and `documentReferenceAttributeSchema` to the header schema's attribute union, with `additionalProperties: false` at every level. `items` uses `documentReferenceValueSchema`, where `collection` MAY carry `enum`:

```json
{ "type": "array", "items": { "type": "string", "minLength": 1 }, "minItems": 1, "uniqueItems": true }
```

This makes CMP-4 (A valid header) refuse an empty `enum`, duplicate names, empty names, `default`, or undeclared members.

- `component/attributeInits.ts`: add `documentReferenceSchemaInit` (`type: 'array'`, the fixed `items` of CMP-13, `uniqueItems: true`, `title`, `description`, `required: false`) to the registrar's inits.

### Page edits and server reference resolution

In `packages/core/src/lib/script/components/page/edits.ts`:

```ts
export interface AddedReference { attributeUid: string; collection: string; id: string }
export function referenceEdit (
  attributeUid: string,
  stored: unknown,
  sent: unknown,
  schema: DocumentReferenceMetaSchema
): { problem?: string; added: AddedReference[] }
```

- `defaultValueOf` returns `[]` for `documentReference` — PGE-2 (Creating a page).
- `referenceEdit` handles shape, item-count limits (wording matching `listProblem`), and `enum` acceptance of PGE-14 (Saving document references). A non-array `stored` counts as empty for length comparison.
- `applyValueEdit` and `setValues` keep unchanged `documentReference` values without checking (`sameValue`), check changed ones with `referenceEdit`, and return `addedReferences: AddedReference[]` (`[]` when none).

In `packages/core/src/lib/script/components/page/references.server.ts`:

```ts
export type ReferencedDocument =
  | { collection: string; id: string; state: 'found'; fields: Array<{ name: string; kind: FieldKind; value: unknown }> }
  | { collection: string; id: string; state: 'absent' }
  | { collection: string; id: string; state: 'no-collection' }
  | { collection: string; id: string; state: 'failed'; message: string }

export function requireCollectionRead (ctx: AuthContext, collection: string): void
export function requireReadableNewReferences (ctx: AuthContext, added: AddedReference[]): Promise<void>
export function readReferencedDocuments (node: ComponentNode): Promise<ReferencedDocument[]>
export function documentFields (reference: CollectionReference, data: Record<string, unknown>): Array<{ name: string; kind: FieldKind; value: unknown }>
```

- `requireCollectionRead`: throws `new PermissionDeniedError(ctx.subject, 'db:collection:read', '*')` for `'*'`, since no reference names every collection. Otherwise calls `requirePermission(ctx, 'db:collection:read', collection)`.
- `requireReadableNewReferences`: first calls `requireCollectionRead(ctx, collection)` for every distinct collection in `added`, in order. Only then calls `getCollectionReference(collection)` for each. Maps `collection/not-found` to `PageEditError('pages/invalid-value', 'pages/invalid-value: <attributeUid>: no collection <collection>')` using the first reference's `attributeUid`, and propagates other failures.
- `readReferencedDocuments`: reads every reference of `node`'s `documentReference` values in value order, all at once through `getCollectionReference` and `getDocument` of `database.server.ts`, never through the user layer.
- `documentFields(reference, data)`: builds `fields` from `collectionFields(reference)` of `database/fields.ts` (COL-4 order), omitting fields absent from `data`. Sets `kind` via `fieldKindOf(asSchemaObject(properties[name]) ?? {})` and keeps raw values. Shared with `pickedDocument`, whose `data` DOC-2 (Reads return only readable fields) projected.
- `page.server.ts`: `applyPageEdit`'s `authorize` may return a promise and is awaited before saving.
- `user.server.ts`: `editUserNode` and `setUserValues` authorize with `requireReadableNewReferences(ctx, result.addedReferences)` after page permissions.
- `tree/dependents.server.ts`: `walkTree` follows only members that are nodes (an object with `data`), so reference lists are not walked as nodes (CMP-10, TRE-5). Found while implementing: a built page holding a reference crashed the deletion check.

### Routes, UI controls, MCP, and test config

- Node route `+page.server.ts`: `load` takes `locals` and adds `referencedDocuments` (unawaited promise of `readReferencedDocuments(node)`) and `pickable: Record<string, string[]>`. Each `pickable[uid]` holds the attribute's `enum`, or all names of `getCollectionReferences()` when absent, kept only when in the catalog and `hasPermission(ctx, 'db:collection:read', name)`, in catalog order.
- `documents.remote.ts` validation and read: exports remote query `pickedDocument({ collection, id })` for unsaved picked references (PGE-17). Rejects non-objects or non-string/empty `collection` or `id` with `error(400, 'pages/invalid-reference')` before reading. Then calls `requireCollectionRead`, `getUserCollectionReference(ctx, collection)`, and `getUserDocument(ctx, { collection: reference, id })` from `database/user.server.ts` so DOC-1 and DOC-2 apply.
- `documents.remote.ts` results: returns `ReferencedDocument` (`no-collection` for `collection/not-found`, `absent` when missing, `failed` with message on other errors) and lets permission denials propagate.
- `Editor/types/DocumentReference.svelte`: takes `{ data, onvalue }` (like `StorageResource.svelte`) and reads `page.data.pickable[uid]`, `page.data.referencedDocuments`, and layout `page.data.grants` via `$app/state`. Renders one `Choose from <collection>` per pickable collection, each with its own `ITC` `selectionId`.
- `Editor/types/ReferencedDocument.svelte`: renders `Remove <collection>/<id>`, `Loading <collection>/<id>…`, fields via `Cell.svelte` and `cellOf` from `collections/[collectionName]/listing.ts`, and PGE-17 warnings. Shows `Open <id>` (`target="_blank"`) when `page.data.grants` holds `db:collection:read` on the collection.
- Registrar `Editor/DocumentReference.svelte`: takes `{ schema }` and reads `page.data.collections` (from `getCollectionReferences()`). Edits `Accepted collections` (CMP-14) and `minItems`/`maxItems` like `StorageResource.svelte`. Replaces `schema.items` with new objects on every change and never mutates in place because `AddAttribute.svelte` hands every new attribute the same init object.
- `mcp/tools/registry.server.ts` and `components/utils.ts`: add `documentReference` to `ATTRIBUTE_TYPES` and `{ icon: 'collection', color: 'amber-500' }` to the icon map.
- `testing/components.ts`: add `attribute.documentReference(uid, title, constraints)` like `attribute.storageResource`; `emptyValue` returns `[]`.
- `genoa.config/e2e.ts`: add role `PageEditor` (`components:read`, `pages:read`, `pages:content_edit` on `'*'`, and `db:collection:read` on `authors`) and assignment `'primary:e2e-erin': ['PageEditor']`.

### SDK internals

- `verify/pageTree.ts` and `verify/index.ts`: `readAttributeValue` reads reference arrays (TRD-3); `walkTree` and `pinnedPublications` skip references. `ReadableAttributeValue` adds `DocumentReference[]`; export `DocumentReference = { collection: string, id: string }` from `./verify` and the package root.
- `execute/resolve.ts` resolution: `isSlot` is true only for an array of nodes. Internal `resolvePageWith(verifier, tree, documents)` implements RSL-1 and RSL-3; `resolvePage(verifier, tree)` calls `resolvePageWith(verifier, tree, {})`. Look up resolvers with `Object.hasOwn(documents, collection)`, never via the prototype.
- `execute/resolve.ts` fetching and identity: attach `.catch(ignoreUntilAwaited)` to each document fetch started alongside publications. Freeze each resolved document list and track it in a module `WeakSet`; `isChildren` returns `false` for any array in it, empty or not (RSL-2, RSL-3).
- `execute/render.ts`: internal `renderPageWith(verifier, tree, documents, options)`; `renderPage` passes `{}`.
- `hoist.ts` and `index.ts`: export `hoistGenoa` and `Genoa` (INI-1) from the package root.

### Test harness wiring and existing SDK test retitling

- `user.server.test.ts` mocks `./references.server` because it now loads the database layer; `permissionMatrix.test.ts` awaits `authorize` in its `applyPageEdit` stub and passes `addedReferences: []`. No assertion changes.
- Unit tests reaching `references.server.ts` or `database.server.ts` mock `#lib/script/database/providers.server.js` with `memoryDatabaseProviders`, as `mcp/tools/collections.test.ts` does. Existing `nodeRoute.load` calls in `page/pages.test.ts` gain `locals: { auth: editor }` without changing assertions.
- `attributeInits.test.ts` looks up each type's meta-schema by `<type>AttributeSchema` instead of a fixed map, so its assertions hold unchanged.

Existing SDK tests gain statement-ID prefixes without changing assertions:

| File | `describe` blocks | Prefix |
| :-- | :-- | :-- |
| `packages/sdk/src/verify/pageTree.test.ts` | `reading a tree`, `refusing a tree a renderer would have to guess about` | `TRD-2: ` |
| `packages/sdk/src/verify/pageTree.test.ts` | `walking a tree` | `TRD-3: ` |
| `packages/sdk/src/verify/client.test.ts` | `fetching a page tree` | `TRD-2: ` |
| `packages/sdk/src/verify/client.test.ts` | `fetching a publication` | `PBL-1: ` |
| `packages/sdk/src/verify/client.test.ts` | `unreachable is neither answer` | `TRD-1: ` |
| `packages/sdk/src/verify/publication.test.ts` | `reading a publication`, `refusing a payload …`, `the two rules …`, `checking a publication against what the page pinned`, `choosing the bundle this runtime will run` | `PBL-1: ` |
| `packages/sdk/src/verify/publication.test.ts` | `the names a page stores its values under` | `PBL-2: ` |
| `packages/sdk/src/execute/resolve.test.ts` | every `it` except `telling a consumer what it has not supplied` and `telling a slot from a list of URLs` | `RSL-1: ` |
| `packages/sdk/src/execute/resolve.test.ts` | `telling a consumer what it has not supplied`, `telling a slot from a list of URLs` | `RSL-2: ` |
| `packages/sdk/src/execute/render.test.ts` | `rendering a node`, `passing values to parameters`, `slots`, `a fault in the documents fails the page` | `RND-1: ` |
| `packages/sdk/src/execute/render.test.ts` | `a fault in the code fails one node`, `a component stopped by its own guard`, `what the renderer hands back`, `resolving one publication once` | `RND-1: ` |
| `packages/sdk/src/execute/render.test.ts` | `what a dynamic component is handed in its slot`, `a dynamic component` | `RND-2: ` |
| `packages/sdk/src/execute/module.test.ts` | every `it` | `RND-2: ` |
| `packages/sdk/src/execute/dom.test.ts` | every `it` | `RND-2: ` |

### Audit amendment (NS4, FS1)

The audits NS4 and FS1 found NF35, FF2 and FF3, fixed as follows:

| Finding | Change |
| :-- | :-- |
| NF35 | `referencesOf` takes only array values, and from them only objects whose `collection` and `id` are strings. |
| FF2 | The test `INI-1: hoisting verifies the key manifest before it answers` carries FJ1b in its title. No assertion changes. |
| NF48 | `DocumentReference.svelte` reads a reference that is not among the stored documents of the node as the user, through `pickedDocument` (PGE-17). NS5 found it. |
| FF3 | The test `RSL-3: every document is resolved once and all at once, with the publications` carries FJ1b in its title. No assertion changes. |

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/internal/src/components/attributes.d.ts` | Add `DocumentReferenceAttributeType`, `DocumentReferenceValue`, `DocumentReferenceMetaSchema` (CMP-13), and `DocumentReferenceAttribute` to `AttributeType` and `Attribute`. |
| `packages/core/src/lib/script/components/componentHeader/attribute/schemas.ts` | Export `documentReferenceValueSchema` (CMP-13 `items` without `enum`), mirroring `linkValueSchema`. |
| `packages/core/src/lib/script/components/componentHeader/component/types.ts`, `component/schemas.ts`, `component/attributeInits.ts`, `attribute/types.ts` | Re-export types, add `documentReferenceMetaSchema`, `documentReferenceAttributeSchema`, `documentReferenceSchemaInit`, and `DocumentReferencesAttributeValue` (see Implementation). |
| `packages/core/src/lib/script/components/page/edits.ts` | Return `[]` in `defaultValueOf` (PGE-2); export `referenceEdit` and collect `addedReferences` in `applyValueEdit` and `setValues` (PGE-14). |
| `packages/core/src/lib/script/components/page/references.server.ts` | **New.** Export `requireCollectionRead`, `requireReadableNewReferences` (PGE-14), `readReferencedDocuments` (PGE-15), and `documentFields` (see Implementation). |
| `packages/core/src/lib/script/components/page/page.server.ts` | Allow `applyPageEdit`'s `authorize` callback to return a promise and await it before saving. |
| `packages/core/src/lib/script/components/page/user.server.ts` | Authorize `editUserNode` and `setUserValues` with `requireReadableNewReferences(ctx, result.addedReferences)` after page permissions (PGE-14). |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/+page.server.ts` | Take `locals` in `load`; return unawaited `referencedDocuments` (PGE-15) and catalog-ordered `pickable` collections per attribute (PGE-16). |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/documents.remote.ts` | **New.** Export remote query `pickedDocument({ collection, id })` validating input, enforcing `requireCollectionRead`, DOC-1, and DOC-2 (PGE-17). |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/DocumentReference.svelte`, `Editor/types/ReferencedDocument.svelte` | **New.** Node editor picker buttons, loading state, listing-cell document fields, `Open <id>` for readers, `Remove`, and warnings (PGE-16, PGE-17). |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/Attribute.svelte` | Add branch for `documentReference`. |
| `packages/core/src/routes/(admin)/components/registrar/[componentId]/+page.server.ts`, `Editor/Attribute.svelte`, `Editor/DocumentReference.svelte` | Return `collections` from `load`; add **new** `DocumentReference.svelte` editing `Accepted collections` (CMP-14) and `minItems`/`maxItems` without mutating `schema.items`. |
| `packages/core/src/lib/script/components/page/tree/index.ts`, `tree/types.ts` | Return `documentReference` values as stored in `attributeDataToNodeValue` (TRE-5); add `Array<DocumentReferenceValue>` to `ReadableAttributeValue` (TRE-2). |
| `packages/core/src/lib/script/mcp/tools/registry.server.ts`, `packages/core/src/lib/components/components/utils.ts` | Add `documentReference` to `ATTRIBUTE_TYPES` and `{ icon: 'collection', color: 'amber-500' }` icon entry. |
| `packages/core/src/lib/script/testing/components.ts` | Add `attribute.documentReference(uid, title, constraints)` and return `[]` in `emptyValue`. |
| `packages/core/genoa.config/e2e.ts` | Add `PageEditor` role (`db:collection:read` on `authors` only) and assign `'primary:e2e-erin': ['PageEditor']`. |
| `packages/language-adapter-ts/src/emit.ts` | Return `readonly unknown[]` in `runtimeType` for `documentReference`. |
| `packages/sdk/src/verify/pageTree.ts`, `verify/index.ts` | Read reference arrays in `readAttributeValue` (TRD-3); skip references in `walkTree`/`pinnedPublications`; export `DocumentReference` and extend `ReadableAttributeValue`. |
| `packages/sdk/src/execute/resolve.ts` | Add `resolvePageWith`, own-property resolver lookup, parallel fetches with `.catch(ignoreUntilAwaited)`, frozen document-list `WeakSet` for `isChildren`, and `readonly unknown[]` in `ResolvedValue`. |
| `packages/sdk/src/execute/render.ts` | Add internal `renderPageWith(verifier, tree, documents, options)`; delegate `renderPage` with `{}`. |
| `packages/sdk/src/hoist.ts`, `packages/sdk/src/index.ts` | **New** `hoistGenoa` and `Genoa` type (INI-1), exported from the package root. |
| `packages/docs/src/routes/reference/sdk/attributes/+page.md`, `reference/sdk/documents/+page.md`, `reference/mcp/+page.md`, `guide/consumer/+page.md` | Document `documentReference`, its tree value, `hoistGenoa`, and `documents` resolvers. |
| `packages/core/src/lib/script/components/page/tree/dependents.server.ts` | Guard `walkTree` to follow only node objects (carrying `data`) so reference lists do not crash deletion checks (CMP-10, TRE-5). |
| `packages/core/src/lib/script/components/page/user.server.test.ts`, `packages/core/evidence/permissionMatrix.test.ts` | Harness only: mock `./references.server`; await `authorize` and pass `addedReferences: []` in `applyPageEdit` stub. |
| Tests | As listed under Tests and Implementation (existing SDK test retitling). |
| `docs/architecture/components.md`, `sdk.md`, `agent-access.md`, `collections.md`, `docs/README.md`, `docs/MAP.md` | Updated to current after the code (Steps 6). |
| `packages/core/src/lib/script/components/page/references.server.ts`, `references.server.test.ts` | **Audit amendment.** A damaged stored value references nothing (NF35). |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/DocumentReference.svelte`, `DocumentReference.browser.test.ts` | **Audit amendment.** A reference not yet saved is read as the user after the node is shown again (NF48). |
| `packages/sdk/src/hoist.test.ts`, `packages/sdk/src/execute/resolve.test.ts` | **Audit amendment.** One title each gains FJ1b (FF2, FF3). |

## Tests

Written first, marked `it.fails`, by an agent that has not seen the implementation (Steps 2). The e2e files run on vitest, so they use `it.fails` too. Two tests hold before the code and are plain `it`: TRD-3's refusal (today's reader already reads those arrays as malformed nodes) and the new TRD-1 client test (checks existing behavior). Existing SDK tests also gain statement-ID prefixes without changing assertions (see Implementation).

### `packages/core/src/lib/script/components/componentHeader/component/attributeInits.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CMP-13: a document reference attribute starts with the fixed items, uniqueItems and no default` | Registrar init for `documentReference` | Schema is inspected | Matches CMP-13 with no `enum`, `minItems`, `maxItems`, or `default` |

### `packages/core/src/lib/script/components/layout.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CMP-3: every schema a new attribute starts with has title, description and required, and the schema.type of its attribute type` | Registrar attribute type list including `documentReference` | Each new attribute's init schema is checked | Every schema has `title`, `description`, `required`, and matching `schema.type` (`it.fails` until code) |
| `CMP-13, CMP-4: a document reference header is valid only as CMP-13 declares it` | Header with `enum: ['a']`, and one with `enum: ['a']`, `minItems: 1`, `maxItems: 2` | Validated | Both headers are valid |
| `CMP-13, CMP-4: a document reference header is valid only as CMP-13 declares it` | Headers with `enum: []`, `enum: ['a', 'a']`, or `enum: ['']` | Validated | Each header is invalid |
| `CMP-13, CMP-4: a document reference header is valid only as CMP-13 declares it` | Headers with `default: []`, extra member `x`, `items` without `additionalProperties`, `uniqueItems: false`, or no `uniqueItems` | Validated | Each header is invalid |

### `packages/core/src/lib/script/components/page/edits.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PGE-2: a new node holds an empty list for a document reference` | Header with a `documentReference` attribute | `newNode` runs | Attribute value is `[]` |
| `PGE-14: an unchanged value is kept without a check` | Stored value `[{collection:'gone',id:'1'}]` breaking current `enum` and `minItems: 2` | Node edited with same value and changed string via `applyNodeEdit` and `setValues` | Both succeed and `addedReferences` is empty |
| `PGE-14: a changed value must be references, each once` | Changed values `'x'`, `[{collection:'a'}]`, `[{collection:'a',id:''}]`, `[{collection:'a',id:'1',extra:1}]`, duplicate `a/1` | Node edited | Each fails with `pages/invalid-value: <uid>: …` and nothing is applied |
| `PGE-14: minItems is checked only when the value shrinks, maxItems only when it grows` | `minItems: 2` and 3 stored | Two removed via `applyNodeEdit` and `setValues` | Fails with `must have at least 2 items` |
| `PGE-14: minItems is checked only when the value shrinks, maxItems only when it grows` | `minItems: 2` and none stored | One added via `applyNodeEdit` and `setValues` | Succeeds |
| `PGE-14: minItems is checked only when the value shrinks, maxItems only when it grows` | `maxItems: 3` and 3 stored | One added via `applyNodeEdit` and `setValues` | Fails with `must have at most 3 items` |
| `PGE-14: minItems is checked only when the value shrinks, maxItems only when it grows` | `maxItems: 3` and 5 stored | One removed via `applyNodeEdit` and `setValues` | Succeeds |
| `PGE-14: minItems is checked only when the value shrinks, maxItems only when it grows` | `maxItems: 3` and 5 stored | One replaced by a new reference via `applyNodeEdit` and `setValues` | Succeeds with the new reference in `addedReferences` |
| `PGE-14: only a new reference must be accepted, and each carries its attribute` | `enum: ['a']` on `r1` and stored reference into `b` | Reference `a/2` added via `applyNodeEdit` and `setValues` | Succeeds with `addedReferences` `[{ attributeUid: 'r1', collection: 'a', id: '2' }]` |
| `PGE-14: only a new reference must be accepted, and each carries its attribute` | `enum: ['a']` on `r1` and stored reference into `b` | Reference into `c` added via `applyNodeEdit` and `setValues` | Fails with `pages/invalid-value: r1: c is not accepted` |

### `packages/core/src/lib/script/components/page/references.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PGE-14: every collection's read is checked before any collection is resolved` | User reading `gone` but not `secret`, catalog without `gone` | `requireReadableNewReferences` receives references into `gone` then `secret` | Permission denial on `secret` is thrown and catalog is not read |
| `PGE-14: a collection that is not found is refused, any other failure propagates` | Read grant on `gone`, resolution fails with `collection/not-found` | `requireReadableNewReferences` runs for reference on `r1` | Fails with `pages/invalid-value: r1: no collection gone` |
| `PGE-14: a collection that is not found is refused, any other failure propagates` | Read grant on `broken`, resolution fails with storage error | `requireReadableNewReferences` runs | Rejects with the storage error |
| `PGE-14: a reference into '*' is a permission denial` | Administrator holding every permission on `'*'` | Reference into `'*'` is checked | Throws `PermissionDeniedError`, not `permission-check-wildcard-resource` |
| `PGE-15: the documents of a node are read whole, without the user's permissions` | Stored reference into a collection with a field no grant names | `readReferencedDocuments` runs | Every field of the document is in `fields`, in COL-4 order, with its kind |
| `PGE-15: each reference answers found, absent, no collection, or the failure` | Four references: found, missing document, `collection/not-found`, read throwing `boom` | `readReferencedDocuments` runs | States are `found`, `absent`, `no-collection`, and `failed` with `boom` |
| `PGE-15: only the stored references of the node are read` | Target node and a second node of the page with other references | `readReferencedDocuments` runs for the first node | Only the first node's documents are requested |
| `PGE-15: a damaged stored value references nothing` | A node whose `documentReference` values are `null`, `'corrupted'`, and `[null, 'x', { collection: 1, id: 'a' }, { collection: 'authors', id: '1' }]` | The node's documents are read | Only `authors/1` is read, and nothing rejects |

### `packages/core/src/lib/script/components/page/pages.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PGE-14, TOL-11: a node edit refuses a new reference the user cannot read, and writes nothing` | Page and user with `pages:content_edit` and no grant on `articles` | `editUserNode` adds a reference into `articles` | Throws permission denial and stored entry is unchanged |
| `PGE-14: the checks run row by row, enum before permission` | `enum: ['authors', 'test']` and user reading `authors` only | One edit adds references into `test` and `articles` | Fails with `pages/invalid-value: <uid>: articles is not accepted`, not permission denial |
| `PGE-13, PGE-15: opening a page does not wait for the referenced documents` | Document read that never settles | Node route `load` runs | Answers with `referencedDocuments` still pending |
| `PGE-15, PGE-10: a reader with pages:read alone sees the referenced documents whole` | Stored reference into `test` and user holding only `pages:read` and `components:read` | Node route `load` runs and `referencedDocuments` is awaited | Document is `found` with every field it holds |
| `PGE-16: pickable holds the accepted collections the user can read, in the catalog's order` | Catalog `test`, `authors`, `articles`, attributes with `enum: ['authors', 'gone', 'test']` and no `enum`, and user reading `authors` and `test` | Node route `load` runs | `pickable` is `['test', 'authors']` for both attributes |

### `packages/core/src/lib/script/components/page/tree/dependents.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CMP-10, TRE-5: does not mistake a list of document references for nested nodes` | Tree whose root holds a list of references beside a slot (regression test) | Pages pinning a component are listed | Root and slot's node are counted and nothing throws |

### `packages/core/src/lib/script/components/page/tree/index.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `TRE-5, TRE-3: references are in the tree as stored, and no document is read` | Node with two references and a database throwing on any read | Tree is built | Value in tree is the two references in order |

### `packages/core/src/lib/script/mcp/tools/pages.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `TOL-17, PGE-14: set_values needs read on the collection of a reference it adds` | Agent with `pages:read`, `pages:content_edit`, and no grant on `articles` | `set_values` adds a reference into `articles` | Fails with permission denial and stored entry is unchanged |
| `TOL-17, PGE-14: set_values needs read on the collection of a reference it adds` | Agent with `pages:read`, `pages:content_edit`, and read grant on `articles` | `set_values` adds a reference into `articles` | Succeeds |

### `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/documents.remote.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PGE-17, DOC-1, DOC-2: a picked document is read as the user` | User reading `authors` with grant naming only field `name` | `pickedDocument` reads an `authors` document | `fields` holds `name` alone |
| `PGE-17, DOC-1, DOC-2: a picked document is read as the user` | User not reading `articles` | `pickedDocument` reads an `articles` document | Rejects with permission denial |
| `PGE-17, DOC-1, DOC-2: a picked document is read as the user` | Any user | `pickedDocument` reads from `'*'` | Rejects with permission denial |
| `PGE-17: a malformed reference is refused with 400` | Arguments `null`, `{}`, empty `collection`, numeric `id`, empty `id` (regression test) | `pickedDocument` runs for each | Each throws 400 `pages/invalid-reference` |
| `PGE-17: a picked document answers absent, no collection, or the failure` | Missing document, `collection/not-found`, and read throwing `boom` | `pickedDocument` runs for each | States are `absent`, `no-collection`, and `failed` with `boom` |

### `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/DocumentReference.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PGE-16: one Choose button per accepted collection the user can read, none when it is full` | `pickable: ['a', 'b']`, `maxItems: 2`, values `[]` | Control renders | Shows `Choose from a` and `Choose from b` |
| `PGE-16: one Choose button per accepted collection the user can read, none when it is full` | `pickable: ['a', 'b']`, `maxItems: 2`, values `[a/1, a/2]` | Control renders | Shows `Choose from a` only |
| `PGE-16: one Choose button per accepted collection the user can read, none when it is full` | `pickable: ['a', 'b']`, `maxItems: 2`, two references into `c` | Control renders | Shows no Choose buttons |
| `PGE-16: the picker gets the room left and that collection's ids; the selection replaces that collection's references` | `maxItems: 3`, references `a/1`, `b/2`, `a/3` | `Choose from a` handles `selectionInit`, then `selectionDone` `['4']`, awaiting `selectionKill` | Sends `maxItems: 2` and `['1', '3']`; value becomes `[b/2, a/4]`, calls `pickedDocument({ collection: 'a', id: '4' })`, and shows fields |
| `PGE-16: the picker gets the room left and that collection's ids; the selection replaces that collection's references` | `maxItems: 3`, references `a/1`, `b/2`, `a/3` | Picker sends empty `selectionDone` and awaits `selectionKill` | Value is unchanged |
| `PGE-16: the picker gets the room left and that collection's ids; the selection replaces that collection's references` | No `maxItems` set | Picker sends `selectionInit` and awaits `selectionKill` | Answered with `maxItems: 0` |
| `PGE-16, PCK-2: a picker opened before its collection lost its room is closed, never given a limit` | `maxItems: 2`, `pickable: ['a', 'b']`, tab for `b` opened (regression test) | `a` fills with two references, then `b`'s tab sends `selectionInit` | Receives `selectionKill` alone, never `selectionInitData` with `maxItems: 0` |
| `PGE-16: each button has its own selectionId` | Two Choose buttons | Their `href` attributes are compared | Their `selectionId` query values differ |
| `PGE-17: a reference shows loading, then its document, or a warning` | Pending `referencedDocuments` promise | Before settling | Shows `Loading a/1…` |
| `PGE-17: a reference shows loading, then its document, or a warning` | Four `ReferencedDocument` states settled | After settling | Shows `cellOf` fields (list as count), monospace `id`, `Document 2 not found in a`, `Collection c no longer exists`, `Could not load a/4: boom` |
| `PGE-17: a reference picked before the node was shown again shows its document, though it is not saved` | References `a/1`, saved, and `a/2`, picked, with only `a/1` among the stored documents | Control renders | Both documents show, and `pickedDocument` is called for `a/2` alone |
| `PGE-17: Open opens a new tab, for a reader only; an unaccepted collection is marked` | Reference into `b`, `enum: ['a']`, user reads `b` only | Control renders | `Open <id>` has `target="_blank"` and warning `b is no longer accepted by this attribute` shows |
| `PGE-17: Open opens a new tab, for a reader only; an unaccepted collection is marked` | Reference into `a`, user does not read `a` | Control renders | Shows no `Open` link |
| `PGE-17: Remove takes one reference out` | References `a/1`, `b/2`, `a/3` | `Remove a/1` is pressed | Value becomes `[b/2, a/3]` |

### `packages/core/src/routes/(admin)/components/registrar/[componentId]/Editor/DocumentReference.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CMP-14: every collection of the catalog is offered, and a vanished one is marked` | `$state` schema, catalog `authors`, `articles`, `enum: ['authors', 'gone']` | Control renders | Offers `authors`, `articles`, `gone (no longer exists)` in order, with `authors` and `gone` checked |
| `CMP-14: every collection of the catalog is offered, and a vanished one is marked` | Same control | `gone` is unchecked | `enum` becomes `['authors']` |
| `CMP-14: every collection of the catalog is offered, and a vanished one is marked` | Same control | `authors` is unchecked too | `enum` is absent and `Any collection` shows without a remount |
| `CMP-14: chosen names are kept in the catalog's order, and the item limits are edited` | No `enum` | `articles` then `authors` are checked | `enum` is `['authors', 'articles']` |
| `CMP-14: chosen names are kept in the catalog's order, and the item limits are edited` | Same control | `minItems` 1 and `maxItems` 3 are entered | Schema holds `minItems: 1` and `maxItems: 3` |
| `CMP-14: a change replaces items and never mutates the schema it was given` | Initial schema object | `authors` is checked | Original object's `items` is unchanged |

### `packages/core/e2e/components.test.ts` (e2e)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `NJ1c, CMP-14: a document reference is limited to the collections chosen` | Component in registrar | `documentReference` attribute added and `authors` chosen | Saved header's `enum` is `['authors']` |
| `NJ1c, CMP-14: a document reference is limited to the collections chosen` | Same attribute | `authors` is unchosen | `Any collection` shows and `enum` is absent |

### `packages/core/e2e/pages.test.ts` (e2e)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `NJ5d, PGE-16, PGE-14, PGE-17, TRE-5: a user picks documents, saves, and builds` | Page of published component accepting `authors` and `articles`, with one document each | User picks `authors` document in second tab | Its fields show before saving, read as the user |
| `NJ5d, PGE-16, PGE-14, PGE-17, TRE-5: a user picks documents, saves, and builds` | Same page after saving `authors` pick | User picks `articles` document, saves, and builds | Node shows both documents' fields; tree value holds both references in order |
| `PGE-14: a new reference the user cannot read is refused with 403` | `e2e-erin` (`PageEditor`: read on `authors` only) and own page with no `articles` reference | Form action adds a reference into `articles` | Answers 403 and entry is unchanged |
| `PGE-17: a deleted document shows a warning` | Saved reference whose document is then deleted | Node opens | Shows `Document <id> not found in authors` |

### `packages/language-adapter-ts/src/emit.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SRC-3: a document reference parameter is a read-only list of documents` | Header with a `documentReference` attribute | Signature is emitted | Emitted parameter type is `readonly unknown[]` |

### `packages/sdk/src/verify/pageTree.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `TRD-3: reads a list of references` | Tree attribute value `[{collection:'a',id:'1'}]` | Tree is read and walked | Read as references; `walkTree` yields no node for it |
| `TRD-3: refuses a reference with an empty member, or an array mixing kinds` | Values `[{collection:'',id:'1'}]`, `[{collection:'a',id:'1',x:1}]`, `[{collection:'a',id:'1'}, '<url>']` | Tree is read (plain `it`) | Each is refused with a reason ending ` (at '<name>')` |

### `packages/sdk/src/verify/client.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `TRD-1: httpSource answers undefined for 404, throws fetch-failed for another error, and the verifier throws not-json` | Fetch answering 404 (plain `it`) | `httpSource.read` runs | Answers `undefined` |
| `TRD-1: httpSource answers undefined for 404, throws fetch-failed for another error, and the verifier throws not-json` | Fetch answering 500 (plain `it`) | `httpSource.read` runs | Throws `UnreachableError('fetch-failed', '<path>: HTTP 500')` |
| `TRD-1: httpSource answers undefined for 404, throws fetch-failed for another error, and the verifier throws not-json` | Fetch answering `{` (plain `it`) | Verifier reads document | Throws `UnreachableError('not-json', '<path> is not JSON')` |

### `packages/sdk/src/execute/resolve.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `RSL-3: a reference without a resolver refuses the page before anything is fetched` | Tree referencing `a` and `b`, resolvers for neither | Resolution runs | Refuses `document-resolver-missing: 'a', 'b'`; no publication or resolver requested |
| `RSL-3: a reference without a resolver refuses the page before anything is fetched` | Tree referencing `constructor`, resolvers `{}` | Resolution runs | Refuses `document-resolver-missing: 'constructor'` |
| `RSL-3, FJ1b: every document is resolved once and all at once, with the publications` | Two nodes referencing `a/1` and one `a/2`, resolvers and publications gated | Resolution starts, then releases | `a/1` and `a/2` requested once before release; both nodes hold same (`===`) `a/1` |
| `RSL-3: documents arrive in reference order, an undefined answer left out` | References `a/1`, `a/2`, `a/3`, where `a/2` answers `undefined` and `a/3` settles before `a/1` | Resolution finishes | Value is `[doc1, doc3]`; list is frozen and `doc1` is not |
| `RSL-3, RSL-2: a list of documents is never children, whatever it holds` | Document shaped as `ResolvedNode` with `executable` | Resolved and rendered | `isChildren` is false; component receives list as is, evaluating no bundle |
| `RSL-3, RSL-2: a list of documents is never children, whatever it holds` | Resolver answering `undefined` for the only reference | Resolved | `isChildren` is false for the empty list too |
| `RSL-3: a rejecting resolver rejects, after a refusal earlier in the page` | Unpublished root and rejecting resolver in child | Resolution runs | Refuses `node-unpublished`, with no unhandled rejection reported |
| `RSL-3: a rejecting resolver rejects, after a refusal earlier in the page` | Only a rejecting resolver | Resolution runs | Resolution rejects with the resolver's error |
| `RSL-3: resolvePage and renderPage called directly refuse a page with references` | — | `resolvePage` or `renderPage` called directly on page referencing `a` | Refuses `document-resolver-missing: 'a'` |

### `packages/sdk/src/hoist.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `INI-1, FJ1b: hoisting verifies the key manifest before it answers` | Source counting reads | `hoistGenoa` (imported from package root) resolves | Manifest read and verified, no tree read, `genoa.verifier` uses given `platforms` |
| `INI-1: hoisting rejects an absent, unreachable or refused manifest` | Source with absent manifest | `hoistGenoa` runs | Rejects with `UnreachableError('registry-absent')` |
| `INI-1: hoisting rejects an absent, unreachable or refused manifest` | Unreachable source | `hoistGenoa` runs | Rejects with the source's error |
| `INI-1: hoisting rejects an absent, unreachable or refused manifest` | Source with refused manifest | `hoistGenoa` runs | Rejects with `Error('registry-rollback: …')` |
| `INI-1, FJ1b, RSL-3: a hoisted SDK renders a page with its documents` | Hoisted SDK with resolvers for `a` | `genoa.pageTree(name)`, `genoa.resolve(tree)`, and `genoa.render(tree, { components })` | Resolved value and prebuilt component parameter hold the documents |

## Steps

1. **Baseline.** `pnpm -r test` and `node docs/tools/check-docs.mjs docs`; record the counts.
2. **Tests first**, by an agent that has not seen the implementation. Write the tests above with `it.fails` and apply the SDK retitling (changing no assertion). Commit `test(core,sdk,language-adapter-ts): RFC-0064's tests`. Set the added statements' `State:` to `new (RFC-0064)` in `components.md` and `sdk.md`, committed with this RFC.
3. **internal, core schemas and edits**: types, meta-schemas, inits, `edits.ts`, `references.server.ts`, `page.server.ts`, `user.server.ts`, and MCP registry.
4. **core screens**: the node route's `load` and `documents.remote.ts`, the two new controls, the registrar control, and `load`.
5. **language adapter and SDK**: `emit.ts`, `pageTree.ts`, `resolve.ts`, `render.ts`, `hoist.ts`, `index.ts`, and the docs site pages. Remove every `it.fails` of this RFC and change no assertion. Commit with the subject above.
6. **Documents to current.** Apply the changed statement text, remove `State:` from added statements, and name their test files alongside `sdk.md`'s existing statements. Remove **New** from NJ1c, NJ5d, FJ1b, and the ND/FD entries. Update `verified`, README rows, and `MAP.md`, and set `status: auditing` with `commits`.
7. **Audit**: a falsification audit of every statement above, and a scenario audit of NJ1c, NJ5d, and FJ1b, by an agent that wrote none of the code. Findings amend this RFC.
8. **Audit amendment.** Retitle the two tests of FF2 and FF3, and write the test of NF35 as an expected failure. Commit them alone. Then apply §Implementation's audit amendment, remove the marker, and commit the code alone.

## Verification

```bash
node docs/tools/check-docs.mjs docs
# 0 error(s), 0 warning(s)
pnpm --filter @genoacms/internal --filter @genoacms/language-adapter-ts --filter @genoacms/sdk test
# all pass; no it.fails left of RFC-0064
pnpm --filter @genoacms/core run test:unit
# all pass
node scripts/test-level.mjs e2e --target gcp
# in CI on main, or locally with the e2e credentials: all pass, NJ1c and NJ5d covered
pnpm -r build
# no errors
```

Run a falsification audit on each statement this RFC adds or changes, and a scenario audit on NJ1c, NJ5d, and FJ1b (WORKFLOW §6.3), by an agent that did not write the code. Record the audits as Verification entries (NS, FS) and name them in `audit`.
