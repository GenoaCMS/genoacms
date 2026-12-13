---
type: rfc
number: 64
title: Document reference attributes, and the SDK's initialization
status: draft
commits: []
audit: []
depends: [59]
architecture: [architecture/components.md, architecture/sdk.md, architecture/agent-access.md, architecture/collections.md]
changes: [CMP-13 added, CMP-14 added, PGE-14 added, PGE-15 added, PGE-16 added, PGE-17 added, TRE-5 added, INI-1 added, TRD-3 added, RSL-3 added, CMP-3 compatible, PGE-2 compatible, PGE-4 compatible, PGE-10 compatible, TRE-2 breaking, TRE-3 compatible, TOL-11 compatible, TOL-17 compatible, PCK-1 compatible, PCK-2 compatible, TRD-2 breaking, RSL-1 breaking, RSL-2 compatible]
commit-subject: "feat(core,sdk,internal,language-adapter-ts): document reference attributes and hoistGenoa (RFC-0064)"
---

# RFC-0064: Document reference attributes, and the SDK's initialization

## Summary

Implements GitHub issue #45 as the architecture change `16dc39e5` decided it (`components.md`
NU13 to NU17, ND22 to ND26; `sdk.md` FU2, FU3, FD4 to FD6), and makes the SDK's existing statements
of `sdk.md` (`ff73c4c6`) verified by giving their tests the IDs.

1. **A new attribute type, `documentReference` (CMP-13, CMP-14).** Its value is
   `Array<{ collection, id }>`; its schema MAY limit the collections with
   `items.properties.collection.enum`, and carries `minItems`, `maxItems`, `uniqueItems: true` and no
   `default`. The registrar offers every collection of the catalog as `Accepted collections`.
2. **Saving references (PGE-14).** Only a changed value is checked; only its new references are
   checked against `enum`, the user's `db:collection:read` and the collection's existence, in that
   order. The screens (PGE-4) and the agent tool `set_values` (TOL-11) share the check.
3. **Showing and picking (PGE-15, PGE-16, PGE-17).** Opening a node reads the documents its stored
   references name, whole and without the user's collection permissions, after the node answers.
   The node editor picks documents through the collection listing, one collection at a time, and
   shows each reference with its document or a warning.
4. **The tree (TRE-5).** A reference value is in the tree as stored; building reads no document.
5. **The SDK (INI-1, TRD-3, RSL-3).** `hoistGenoa` is the SDK's new initialization: it takes the
   storage and one document resolver per collection, verifies the key manifest before it answers,
   and resolves and renders pages with those resolvers, every document once and all at once. The
   existing entry points stay as they are and refuse a page with references.
6. **The TypeScript language adapter** types the parameter of a `documentReference` attribute as
   `readonly unknown[]`, the documents the SDK resolves.
7. **SDK test titles.** Every existing SDK test that checks a statement of `sdk.md` carries its ID,
   and the statements with no test get one, so `sdk.md` names its tests.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/internal/src/components/attributes.d.ts` | Add `DocumentReferenceAttributeType = 'documentReference'`, `DocumentReferenceValue { collection: string, id: string }`, `DocumentReferenceMetaSchema` (CMP-13) and `DocumentReferenceAttribute` to `AttributeType` and the `Attribute` union. |
| `packages/core/src/lib/script/components/componentHeader/attribute/schemas.ts` | Add and export `documentReferenceValueSchema`, the `items` object of CMP-13 without `enum`, as `linkValueSchema` is for links. |
| `packages/core/src/lib/script/components/componentHeader/component/types.ts`, `component/schemas.ts`, `component/attributeInits.ts`, `attribute/types.ts` | Re-export the new types. Add `documentReferenceMetaSchema` and `documentReferenceAttributeSchema` to the attribute union of the header schema: `items` is `documentReferenceValueSchema` whose `collection` MAY carry `enum: { type: 'array', items: { type: 'string', minLength: 1 }, minItems: 1, uniqueItems: true }`, with `additionalProperties: false` at every level, so CMP-4 refuses an empty `enum`, a name twice, an empty name, a `default`, or an undeclared member. Add `documentReferenceSchemaInit` (`type: 'array'`, the fixed `items` of CMP-13, `uniqueItems: true`, `title`, `description`, `required: false`) to the registrar's inits. Add `DocumentReferencesAttributeValue = DocumentReferenceValue[]` and its branch of the value type. |
| `packages/core/src/lib/script/components/page/edits.ts` | `defaultValueOf` answers `[]` for `documentReference` (PGE-2). Export `referenceEdit(attributeUid: string, stored: unknown, sent: unknown, schema): { problem?: string, added: AddedReference[] }` for PGE-14's first three rows, where `AddedReference = { attributeUid: string, collection: string, id: string }`; the second row compares the lengths of `sent` and `stored` (a stored value that is not an array counts as empty). `applyValueEdit` and `setValues` keep an unchanged `documentReference` value without a check (`sameValue`), check a changed one with `referenceEdit`, and collect the `added` of every changed one on their result as `addedReferences: AddedReference[]`, empty when there is none. |
| `packages/core/src/lib/script/components/page/references.server.ts` | **New.** `requireReadableNewReferences(ctx, added: AddedReference[])` (PGE-14): first `requireCollectionRead(ctx, collection)` for every distinct collection of `added`, in order; only then `getCollectionReference(collection)` for each, mapping `collection/not-found` to `PageEditError('pages/invalid-value', 'pages/invalid-value: <attributeUid>: no collection <collection>')`, with the `attributeUid` of the first reference into that collection, and propagating any other failure. `requireCollectionRead(ctx, collection)`: for `'*'`, throws `new PermissionDeniedError(ctx.subject, 'db:collection:read', '*')`, since no reference names every collection; otherwise `requirePermission(ctx, 'db:collection:read', collection)`. `readReferencedDocuments(node: ComponentNode): Promise<ReferencedDocument[]>` (PGE-15): every reference of the node's `documentReference` values, in the order of the node's values, each `{ collection, id, state: 'found', fields: Array<{ name, kind, value }> } \| { …, state: 'absent' } \| { …, state: 'no-collection' } \| { …, state: 'failed', message }`, read all at once through `getCollectionReference` and `getDocument` of `database.server.ts`, never through the user layer. `fields` is `collectionFields(reference)` of `database/fields.ts` (COL-4 order), each with `kind` `fieldKindOf(asSchemaObject(properties[name]) ?? {})` and the stored value raw. `documentFields(reference, data)` builds `fields`: each name of `collectionFields(reference)` that `data` holds, in that order, a field it lacks left out; it is shared with `pickedDocument`, whose data DOC-2 has projected. |
| `packages/core/src/lib/script/components/page/page.server.ts` | `applyPageEdit`'s `authorize` may return a promise, and is awaited before the save. |
| `packages/core/src/lib/script/components/page/user.server.ts` | `editUserNode` and `setUserValues` authorize with `requireReadableNewReferences(ctx, result.addedReferences)` after their page permissions (PGE-14). |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/+page.server.ts` | `load` takes `locals` and returns, besides what it returns now, `referencedDocuments`, the unawaited promise of `readReferencedDocuments(node)` (PGE-15), and `pickable: Record<attribute uid, string[]>` for each `documentReference` attribute: its `enum`, or every name of `getCollectionReferences()` when absent, kept only when the catalog holds it and `hasPermission(ctx, 'db:collection:read', name)`, in the catalog's order (PGE-16). |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/documents.remote.ts` | **New.** Remote query `pickedDocument({ collection, id })` (PGE-17, a reference not yet saved): an argument that is not an object with `collection` and `id` non-empty strings is refused with `error(400, 'pages/invalid-reference')` before anything is read; then `requireCollectionRead`, then `getUserCollectionReference(ctx, collection)` and `getUserDocument(ctx, { collection: reference, id })` of `database/user.server.ts`, so DOC-1 and DOC-2 apply; it answers the `ReferencedDocument` shape, `no-collection` for `collection/not-found`, `absent` for no document, `failed` with the message of any other failure, and lets a permission denial propagate. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/DocumentReference.svelte`, `Editor/types/ReferencedDocument.svelte` | **New.** `DocumentReference.svelte` takes the props `{ data, onvalue }`, as `StorageResource.svelte` does, and reads `page.data.pickable[uid]`, `page.data.referencedDocuments` and the layout's `page.data.grants` through `$app/state`; `Open <id>` shows when those grants hold `db:collection:read` on the reference's collection. The control of PGE-16 and PGE-17: one `Choose from <collection>` per pickable collection, each with its own `ITC` `selectionId`; the references, each with `Remove <collection>/<id>`, `Loading <collection>/<id>…`, its fields as `Cell.svelte` shows them with `cellOf` of `collections/[collectionName]/listing.ts`, `Open <id>` with `target="_blank"` when the user can read the collection, and the warnings. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/Attribute.svelte` | Branch for `documentReference`. |
| `packages/core/src/routes/(admin)/components/registrar/[componentId]/+page.server.ts`, `Editor/Attribute.svelte`, `Editor/DocumentReference.svelte` | `load` returns `collections: getCollectionReferences()` names. **New** `DocumentReference.svelte`, with the prop `{ schema }` and `page.data.collections`: `Accepted collections` (CMP-14) and `minItems`/`maxItems` as `StorageResource.svelte` edits them. It replaces `schema.items` with new objects on every change and never mutates them: `AddAttribute.svelte` hands every new attribute the same init object. |
| `packages/core/src/lib/script/components/page/tree/index.ts`, `tree/types.ts` | `attributeDataToNodeValue` answers a `documentReference` value as stored (TRE-5); `ReadableAttributeValue` adds `Array<DocumentReferenceValue>` (TRE-2). |
| `packages/core/src/lib/script/mcp/tools/registry.server.ts`, `packages/core/src/lib/components/components/utils.ts` | Add `documentReference` to `ATTRIBUTE_TYPES`, and the icon `{ icon: 'collection', color: 'amber-500' }`. |
| `packages/core/src/lib/script/testing/components.ts` | `attribute.documentReference(uid, title, constraints)`, as `attribute.storageResource` builds its attribute; `emptyValue` answers `[]` for it. |
| `packages/core/genoa.config/e2e.ts` | Role `PageEditor`: `components:read`, `pages:read` and `pages:content_edit` on `'*'`, and `db:collection:read` on the collection `authors`; assignment `'primary:e2e-erin': ['PageEditor']`. The e2e user with page edit rights and no grant on `articles`. |
| `packages/language-adapter-ts/src/emit.ts` | `runtimeType` answers `readonly unknown[]` for `documentReference`. |
| `packages/sdk/src/verify/pageTree.ts`, `verify/index.ts` | `readAttributeValue` reads an array of references (TRD-3); `walkTree` and `pinnedPublications` skip references. `ReadableAttributeValue` adds `DocumentReference[]`; `DocumentReference = { collection: string, id: string }` is exported from `./verify` and so from the root. |
| `packages/sdk/src/execute/resolve.ts` | `isSlot` is true only for an array of nodes. `resolvePageWith(verifier, tree, documents)` (not exported from the package) does RSL-1 and RSL-3; `resolvePage(verifier, tree)` is `resolvePageWith(verifier, tree, {})`. A resolver is looked up with `Object.hasOwn(documents, collection)`, never through the prototype. Each document request started with the publications gets `.catch(ignoreUntilAwaited)`, as a publication's does. A list of documents is a frozen array kept in a module `WeakSet`; `isChildren` is false for any array in it, empty or not (RSL-2, RSL-3). `ResolvedValue` adds `readonly unknown[]`. |
| `packages/sdk/src/execute/render.ts` | `renderPageWith(verifier, tree, documents, options)` (not exported); `renderPage` passes `{}`. |
| `packages/sdk/src/hoist.ts`, `packages/sdk/src/index.ts` | **New** `hoistGenoa` and the `Genoa` type (INI-1), exported from the package root. |
| `packages/docs/src/routes/reference/sdk/attributes/+page.md`, `reference/sdk/documents/+page.md`, `reference/mcp/+page.md`, `guide/consumer/+page.md` | The new attribute type and its tree value; `hoistGenoa` and `documents` in the consumer guide. |
| `packages/core/src/lib/script/components/page/tree/dependents.server.ts` | `walkTree` follows only members that are nodes (an object with `data`), so a list of references is not walked as nodes (CMP-10, TRE-5). Found while implementing: a built page holding a reference crashed the deletion check. |
| `packages/core/src/lib/script/components/page/user.server.test.ts`, `packages/core/evidence/permissionMatrix.test.ts` | Harness only: the first mocks `./references.server` (it now loads the database layer); the second's `applyPageEdit` stub awaits `authorize` and hands it `addedReferences: []`. No assertion changes. |
| Tests | As listed under Tests. |
| `docs/architecture/components.md`, `sdk.md`, `agent-access.md`, `collections.md`, `docs/README.md`, `docs/MAP.md` | Updated to current after the code (Steps 6). |

## Specification

The statements this RFC adds are those of `components.md` and `sdk.md` marked `new (no RFC yet)` at
`16dc39e5`: CMP-13, CMP-14, PGE-14, PGE-15, PGE-16, PGE-17, TRE-5, INI-1, TRD-3 and RSL-3, with
their scenarios NJ1c, NJ5d and FJ1b. Their text is normative as written there and is not repeated
here; this RFC changes their `State:` to `new (RFC-0064)`. The changed statements follow, each in
full.

#### CMP-3 · Attributes (`components.md`)

As now, with this row added after `storageResource`:

| `type` | `schema.type` | Value on a page (PGE-1) | Constraints a schema MAY carry |
| :-- | :-- | :-- | :-- |
| `documentReference` | `array` of `{ collection, id }` (CMP-13) | `Array<{ collection, id }>` | `items.properties.collection.enum` (accepted collection names; absent accepts any, never empty), `minItems`, `maxItems` |

#### PGE-2 · Creating a page (`components.md`)

As now, except its last sentence: "A new node has a value for every attribute of the component's
stored header: the schema's `default` when it is truthy, otherwise `false`, `0`, `''`, or `[]` for
`link`, `storageResource`, `documentReference` and `components`."

#### PGE-4 · Editing a node (`components.md`)

As now, except its third sentence: "Each value of a non-slot attribute is checked as TOL-11 checks
it, and a value of a `documentReference` attribute as PGE-14 says; one that fails fails the action
with 400 `{ reason: 'pages/invalid-value: <attribute uid>: <what does not match>' }`, and a
permission denial PGE-14 meets with 403."

#### PGE-10 · Page permissions (`components.md`)

As now, with two rows added to the table:

| Operation | Permission |
| :-- | :-- |
| adding a reference into a collection (PGE-14) | `db:collection:read` on that collection, besides the edit's own |
| reading the documents a node references (PGE-15) | `pages:read` alone |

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
| `documentReference` | the references as stored, in order (TRE-5) |

#### TOL-11 · Setting values (`agent-access.md`)

`set_values({ page, version, node, values })`, `values` mapping attribute uids to values, replaces
those values of the node and returns `{ version }`. Each value must match its attribute's type
(`components.md` CMP-3) and meta-schema, and a value of a `documentReference` attribute is checked
as `components.md` PGE-14 says; one that does not fails with
`pages/invalid-value: <attribute uid>: <what does not match>`, a permission denial PGE-14 meets is
thrown, and nothing is written. An attribute of type `components` fails with
`pages/slot-not-a-value: <uid>`: slots change through TOL-10, TOL-12 and TOL-13.

#### TOL-17 · Tool permissions (`agent-access.md`)

As now, with the `set_values` row: `pages:read`, `pages:content_edit`, and `db:collection:read` on
the collection of each reference it adds (`components.md` PGE-14).

#### PCK-1 · Opening a picker (`collections.md`)

A reference, references, file or files field opens its picker in a new tab, and so does each
`Choose from <collection>` of a document reference attribute on a page (`components.md` PGE-16):
`/storage?selectionId=<id>` for files, `/collections/<collection>?selectionId=<id>` for
references, where `<id>` is a random UUID of that field, or of that button, fixed while it is
mounted.

#### PCK-2 · The picker protocol (`collections.md`)

As now, except its last paragraph: "`maxItems` is `1` for a reference and a file, `0` (no limit)
for references, the schema's `maxItems`, or `0`, for files, and what `components.md` PGE-16 says
for a document reference attribute. The opener closes its channel when the field unmounts."

#### TRD-2 · Reading a page tree (`sdk.md`)

As now, with the last row of the table: "every value of `data` is a boolean, a number, a string, an
array of strings, an array of references (TRD-3), or an array of nodes".

#### RSL-1 · Resolving a page (`sdk.md`)

As now, with `type ResolvedValue = boolean | number | string | readonly string[] | readonly
ResolvedNode[] | readonly unknown[]`, the last being a list of documents (RSL-3).

#### RSL-2 · The prebuilt components a page needs (`sdk.md`)

As now, except its last sentence: "`isChildren(value)` is true for an array whose members are all
objects, as a slot's are, and for an empty array, but never for a list of documents resolution built (RSL-3), empty
or not, whatever the documents hold."

### What the code must also do

- **Errors.** `hoistGenoa`'s refused manifest rejects with `new Error(<reason>)`. The missing
  resolvers: `document-resolver-missing: 'a', 'b'`. A changed value whose shape fails:
  `must be a list`, `must be a { collection, id } object`, or `<collection>/<id> is referenced
  twice`; the second row: `must have at least <n> items` or `must have at most <n> items`, the
  wording of `listProblem`. A reference into `'*'`: a `PermissionDeniedError` naming the resource `'*'`.
- **PGE-14's second row, exactly.** With `s` the stored value's length and `v` the sent one's:
  `v < s` and `v < minItems` fails; `v > s` and `v > maxItems` fails; `v = s` checks neither, so a
  reference replaced by another passes even when the stored value already breaks a limit.
- **The order across references.** Every check of a row runs over every new reference before the
  next row starts: a value with one reference refused by `enum` and another into a collection the user
  cannot read fails by `enum`; a permission denial on one collection comes before `no collection`
  on another.
- **`readReferencedDocuments`** reads the documents of one node only, those its stored values name,
  all at once, after the node's own data is answered (the route returns the promise unawaited).
- **The documents' shared value (RSL-3).** One resolver call per `collection` and `id`; the value it
  answers is placed, unchanged and unfrozen, in every list that names it. The list itself is frozen.

### Target diagrams

`components.md` NJ5d and `sdk.md` FJ1b, as committed in `16dc39e5`, unchanged by this RFC.

## Non-goals

- Resolving documents when the page is built ("prebuild", NU15).
- Moving prebuilt `components`, the other render options, the demos or their framework wrappers
  onto `hoistGenoa`, and deprecating `Verifier`, `resolvePage` and `renderPage` (FU3).
- Re-reading the key manifest (FF1, issue #48).
- Types of a document's fields in the TypeScript signature: it is `readonly unknown[]`.
- Checking, on a save or a build, that a referenced document exists (ND24).
- A `default` for `documentReference` (ND22).

## Tests

Written first, marked `it.fails`, by an agent that has not seen the implementation (Steps 2); the e2e files run on vitest, so they use `it.fails` too. Two tests hold before the code and are plain `it`: TRD-3's refusal, since today's reader already reads those arrays as malformed nodes, as TRD-3 says, and the new TRD-1 client test, which checks existing behavior.

One existing test changes its assertion, because CMP-3 changes: `layout.test.ts` › `CMP-3: every schema a new attribute starts with…`, which lists the types, gains `documentReference` and is `it.fails` until the code. `componentHeader/component/attributeInits.test.ts` looks each type's meta-schema up by name (`<type>AttributeSchema`) instead of a fixed map, so its assertions hold for the new type unchanged.

**core, unit** (`packages/core/src/lib/script/components/`):

- `componentHeader/component/attributeInits.test.ts` › `CMP-13: a document reference attribute starts with the fixed items, uniqueItems and no default`: given the registrar's init for `documentReference`, then its schema is CMP-13's with no `enum`, `minItems`, `maxItems` or `default`.
- `layout.test.ts` › `CMP-13, CMP-4: a document reference header is valid only as CMP-13 declares it`: given headers whose `documentReference` attribute carries, in turn, `enum: ['a']`, `enum: []`, `enum: ['a','a']`, `enum: ['']`, `default: []`, an extra member `x`, and `items` without `additionalProperties`, `uniqueItems: false`, and no `uniqueItems`, when validated, then only the first is valid; with `enum: ['a']`, `minItems: 1` and `maxItems: 2` it is valid too.
- `page/edits.test.ts` › `PGE-2: a new node holds an empty list for a document reference`: given a header with one, when `newNode`, then its value is `[]`.
- `page/edits.test.ts` › `PGE-14: an unchanged value is kept without a check`: given a stored value `[{collection:'gone',id:'1'}]` that breaks the current `enum` and `minItems: 2`, when the node is edited with the same value and a changed string attribute, through `applyNodeEdit` and through `setValues`, then each succeeds and `addedReferences` is empty.
- `page/edits.test.ts` › `PGE-14: a changed value must be references, each once`: given changed values `'x'`, `[{collection:'a'}]`, `[{collection:'a',id:''}]`, `[{collection:'a',id:'1',extra:1}]` and `[{collection:'a',id:'1'},{collection:'a',id:'1'}]`, then each fails with `pages/invalid-value: <uid>: …` and nothing is applied.
- `page/edits.test.ts` › `PGE-14: minItems is checked only when the value shrinks, maxItems only when it grows`: given `minItems: 2` and 3 stored, when two are removed then it fails `must have at least 2 items`; given `minItems: 2` and none stored, when one is added then it succeeds; given `maxItems: 3` and 3 stored, when one is added then it fails `must have at most 3 items`; given `maxItems: 3` and 5 stored, when one is removed then it succeeds, and when one is replaced by a new reference then it succeeds with that reference in `addedReferences`; each case through `applyNodeEdit` and through `setValues`.
- `page/edits.test.ts` › `PGE-14: only a new reference must be accepted, and each carries its attribute`: given `enum: ['a']` on attribute `r1` and a stored reference into `b`, when a reference `a/2` is added then it succeeds with `addedReferences` `[{ attributeUid: 'r1', collection: 'a', id: '2' }]`; when one into `c` is added then it fails `pages/invalid-value: r1: c is not accepted`; each through `applyNodeEdit` and through `setValues`.
- `page/references.server.test.ts` (new) › `PGE-14: every collection's read is checked before any collection is resolved`: given a user reading `gone` but not `secret`, a catalog without `gone`, when `requireReadableNewReferences` gets references into `gone` then `secret`, then a permission denial on `secret` is thrown and the catalog is not read.
- `page/references.server.test.ts` › `PGE-14: a collection that is not found is refused, any other failure propagates`: given read on `gone` and `broken`, resolution failing with `collection/not-found` and with a storage error respectively, then the first is `pages/invalid-value: r1: no collection gone` for the `attributeUid` `r1` of its reference, and the second rejects with the storage error.
- `page/references.server.test.ts` › `PGE-14: a reference into '*' is a permission denial`: given an administrator holding every permission on `'*'`, when a reference into `'*'` is added, then a `PermissionDeniedError` is thrown, not `permission-check-wildcard-resource`.
- `page/references.server.test.ts` › `PGE-15: the documents of a node are read whole, without the user's permissions`: given a stored reference into a collection with a field no grant names, when `readReferencedDocuments` runs, then the document's every field is in `fields`, in COL-4 order, each with its kind.
- `page/references.server.test.ts` › `PGE-15: each reference answers found, absent, no collection, or the failure`: given four references, the second's document missing, the third's collection `collection/not-found`, the fourth's read throwing `boom`, then the states are `found`, `absent`, `no-collection`, `failed` with `boom`.
- `page/references.server.test.ts` › `PGE-15: only the stored references of the node are read`: given a node and a second node of the page with other references, then only the first node's documents are requested.
- `page/pages.test.ts` › `PGE-14, TOL-11: a node edit refuses a new reference the user cannot read, and writes nothing`: given a page and a user with `pages:content_edit` and no grant on `articles`, when `editUserNode` adds a reference into `articles`, then it throws a permission denial and the stored entry is unchanged.
- `page/pages.test.ts` › `PGE-14: the checks run row by row, enum before permission`: given `enum: ['authors','test']`, a user reading `authors` only, when one edit adds a reference into `test` and one into `articles`, then it fails `pages/invalid-value: <uid>: articles is not accepted`, not a permission denial.
- `page/pages.test.ts` › `PGE-13, PGE-15: opening a page does not wait for the referenced documents`: given a document read that never settles, when the node's `load` runs, then it answers with `referencedDocuments` pending.
- `page/pages.test.ts` › `PGE-15, PGE-10: a reader with pages:read alone sees the referenced documents whole`: given a stored reference into `test` and a user holding only `pages:read` and `components:read`, when the node's `load` runs and `referencedDocuments` is awaited, then the document is `found` with every field it holds.
- `page/pages.test.ts` › `PGE-16: pickable holds the accepted collections the user can read, in the catalog's order`: given a catalog `test`, `authors`, `articles`, an attribute with `enum: ['authors','gone','test']`, another with no `enum`, and a user reading `authors` and `test`, when the node's `load` runs, then `pickable` is `['test','authors']` for both.
- `page/tree/dependents.server.test.ts` › `CMP-10, TRE-5: does not mistake a list of document references for nested nodes` (a regression test, added during implementation): given a tree whose root holds a list of references beside a slot, when the pages pinning a component are listed, then the root and the slot's node are counted and nothing throws.
- `page/tree/index.test.ts` › `TRE-5, TRE-3: references are in the tree as stored, and no document is read`: given a node with two references, when the tree is built with a database that throws on any read, then the value is the two references in order.
- `packages/core/src/lib/script/mcp/tools/pages.test.ts` › `TOL-17, PGE-14: set_values needs read on the collection of a reference it adds`: given an agent with `pages:read`, `pages:content_edit` and no grant on `articles`, when `set_values` adds a reference into `articles`, then the tool fails with a permission denial and the stored entry is unchanged; with read on `articles` it succeeds.
- `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/documents.remote.test.ts` (new) › `PGE-17, DOC-1, DOC-2: a picked document is read as the user`: given a user reading `authors` with a grant naming only the field `name`, when `pickedDocument` reads a document of it, then `fields` holds `name` alone; given a user not reading `articles`, then it rejects with a permission denial; given `'*'`, a permission denial.
- same file › `PGE-17: a malformed reference is refused with 400` (a regression test, added during the code review): given `null`, `{}`, an empty `collection`, a numeric `id` and an empty `id`, then each throws 400 `pages/invalid-reference`.
- same file › `PGE-17: a picked document answers absent, no collection, or the failure`: given a missing document, a collection failing `collection/not-found`, and a read throwing `boom`, then the states are `absent`, `no-collection`, `failed` with `boom`.

The tests reaching `references.server.ts` or `database.server.ts` mock `#lib/script/database/providers.server.js` with `memoryDatabaseProviders`, as `mcp/tools/collections.test.ts` does. The existing calls of `nodeRoute.load` in `page/pages.test.ts` gain `locals: { auth: editor }`; no assertion changes.

**core, browser unit** (`packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/DocumentReference.browser.test.ts`, new):

- `PGE-16: one Choose button per accepted collection the user can read, none when it is full`: given `pickable` `['a','b']` and `maxItems: 2` with values `[]`, then `Choose from a` and `Choose from b`; with `[a/1, a/2]`, then `Choose from a` only; with two references into `c`, then none.
- `PGE-16: the picker gets the room left and that collection's ids; the selection replaces that collection's references`: given `maxItems: 3`, references `a/1`, `b/2`, `a/3`, when `Choose from a` answers `selectionInit`, then it sends `maxItems: 2` and `['1','3']`; when `selectionDone` sends `['4']`, then the value is `[b/2, a/4]`, `pickedDocument({ collection: 'a', id: '4' })` is called and the fields it answers show; an empty `selectionDone` changes nothing; without `maxItems`, `selectionInit` is answered with `maxItems: 0`. Each pick awaits the picker's `selectionKill`.
- `PGE-16, PCK-2: a picker opened before its collection lost its room is closed, never given a limit` (a regression test, added during the code review): given `maxItems: 2`, `pickable ['a','b']` and the tab of `b` opened, when `a` is filled with two references and then `b`'s tab sends `selectionInit`, then it gets `selectionKill` alone, never `selectionInitData` with `maxItems: 0`.
- `PGE-16: each button has its own selectionId`: given two buttons, then their `href`s differ in `selectionId`.
- `PGE-17: a reference shows loading, then its document, or a warning`: given four `ReferencedDocument`s of each state, then `Loading a/1…` before they settle, then the fields of the first by `cellOf`, including a field `cellOf` transforms (a list shown as its count), the `id` in a monospace font, `Document 2 not found in a`, `Collection c no longer exists`, `Could not load a/4: boom`.
- `PGE-17: Open opens a new tab, for a reader only; an unaccepted collection is marked`: given a reference into `b` with `enum: ['a']` and the user reading `b` but not `a`, then `Open <id>` has `target="_blank"` and the warning `b is no longer accepted by this attribute` shows; a reference into `a` shows no `Open`.
- `PGE-17: Remove takes one reference out`: given references `a/1`, `b/2`, `a/3`, when `Remove a/1` is pressed, then the value is `[b/2, a/3]`.

**core, browser unit** (`packages/core/src/routes/(admin)/components/registrar/[componentId]/Editor/DocumentReference.browser.test.ts`, new):

- `CMP-14: every collection of the catalog is offered, and a vanished one is marked`: given a `$state` schema, the catalog `authors`, `articles` and an `enum` of `['authors','gone']`, then exactly `authors`, `articles` and `gone (no longer exists)` are offered in that order, `authors` and `gone` checked; when `gone` is unchecked, then `enum` is `['authors']`; when `authors` is unchecked too, then `enum` is absent and `Any collection` shows without a remount.
- `CMP-14: chosen names are kept in the catalog's order, and the item limits are edited`: given no `enum`, when `articles` then `authors` are checked, then `enum` is `['authors','articles']`; when `minItems` 1 and `maxItems` 3 are entered, then the schema holds them.
- `CMP-14: a change replaces items and never mutates the schema it was given`: given a schema object, when `authors` is checked, then the original object's `items` is unchanged.

**core, e2e**:

- `packages/core/e2e/components.test.ts` › `NJ1c, CMP-14: a document reference is limited to the collections chosen`: given a component, when a `documentReference` attribute is added and `authors` chosen, then the saved header's `enum` is `['authors']`; when it is unchosen, then `Any collection` shows and `enum` is absent.
- `packages/core/e2e/pages.test.ts` › `NJ5d, PGE-16, PGE-14, PGE-17, TRE-5: a user picks documents, saves, and builds`: given a page of a published component with a `documentReference` attribute accepting `authors` and `articles`, and a document in each, when the user picks the `authors` document in the second tab, its fields show before saving (read as the user); the user saves, picks the `articles` one, saves and builds, then the node shows both documents' fields, and the tree's value is the two references in that order.
- `packages/core/e2e/pages.test.ts` › `PGE-14: a new reference the user cannot read is refused with 403`: given `e2e-erin` (`PageEditor`: `pages:content_edit`, read on `authors` only) and a page of its own whose stored value holds no `articles` reference, when the form action adds a reference into `articles`, then 403 and the entry is unchanged.
- `packages/core/e2e/pages.test.ts` › `PGE-17: a deleted document shows a warning`: given a saved reference whose document is then deleted, when the node opens, then `Document <id> not found in authors`.

**language adapter, unit** (`packages/language-adapter-ts/src/emit.test.ts`):

- `SRC-3: a document reference parameter is a read-only list of documents`: given a header with a `documentReference` attribute, then the emitted parameter's type is `readonly unknown[]`.

**SDK, unit** (`packages/sdk/src/`):

- `verify/pageTree.test.ts` › `TRD-3: reads a list of references`: given `[{collection:'a',id:'1'}]`, then it is read as references, and `walkTree` yields no node for it.
- `verify/pageTree.test.ts` › `TRD-3: refuses a reference with an empty member, or an array mixing kinds`: given `[{collection:'',id:'1'}]`, `[{collection:'a',id:'1',x:1}]` and `[{collection:'a',id:'1'}, '<url>']`, then each is refused with a reason ending ` (at '<name>')`.
- `execute/resolve.test.ts` › `RSL-3: a reference without a resolver refuses the page before anything is fetched`: given a tree with references into `a` and `b` and resolvers for neither, then `document-resolver-missing: 'a', 'b'`, and no publication and no resolver was requested; given a reference into `constructor` and resolvers `{}`, then `document-resolver-missing: 'constructor'`.
- `execute/resolve.test.ts` › `RSL-3: every document is resolved once and all at once, with the publications`: given two nodes referencing `a/1` and one `a/2`, with resolvers and publications that answer only when released, then `a/1` and `a/2` are each requested once before anything is released; once released, both nodes hold the same (`===`) document for `a/1`.
- `execute/resolve.test.ts` › `RSL-3: documents arrive in reference order, an undefined answer left out`: given `a/1`, `a/2`, `a/3` with `a/2` answering `undefined` and `a/3` settling before `a/1`, then the value is `[doc1, doc3]`, the list is frozen, and `doc1` is not.
- `execute/resolve.test.ts` › `RSL-3, RSL-2: a list of documents is never children, whatever it holds`: given a document shaped as a `ResolvedNode`, with `executable`, then `isChildren` is false for the list, and rendering calls the component with the list as is, evaluating no bundle; given a resolver answering `undefined` for the only reference, then `isChildren` is false for the empty list too.
- `execute/resolve.test.ts` › `RSL-3: a rejecting resolver rejects, after a refusal earlier in the page`: given an unpublished root and a rejecting resolver in its child, then `node-unpublished`, and no unhandled rejection is reported; given only the rejecting resolver, then the resolution rejects with its error.
- `execute/resolve.test.ts` › `RSL-3: resolvePage and renderPage called directly refuse a page with references`: then `document-resolver-missing: 'a'`.
- `hoist.test.ts` (new) › `INI-1: hoisting verifies the key manifest before it answers`: given a source counting reads, when `hoistGenoa`, imported from the package root, resolves, then the manifest was read and verified, no tree was read, and `genoa.verifier` uses the `platforms` given.
- `hoist.test.ts` › `INI-1: hoisting rejects an absent, unreachable or refused manifest`: given each, then it rejects with `UnreachableError('registry-absent')`, the source's error, and `Error('registry-rollback: …')`.
- `hoist.test.ts` › `INI-1, FJ1b, RSL-3: a hoisted SDK renders a page with its documents`: given resolvers for `a`, when `genoa.pageTree(name)` then `genoa.resolve(tree)` and `genoa.render(tree, { components })`, then the resolved value and the prebuilt component's parameter hold the documents.

**SDK, the existing statements** (titles change, assertions do not):

- Every `it` of `verify/pageTree.test.ts` › `reading a tree` and `refusing a tree a renderer would have to guess about`: prefix `TRD-2: `; of `walking a tree`: prefix `TRD-3: `.
- `verify/client.test.ts` › `fetching a page tree`: `TRD-2: `; `fetching a publication`: `PBL-1: `; `unreachable is neither answer`: `TRD-1: `.
- New in `verify/client.test.ts` › `TRD-1: httpSource answers undefined for 404, throws fetch-failed for another error, and the verifier throws not-json`: given a fetch answering 404, 500, and `{`, then `undefined`, `UnreachableError('fetch-failed', '<path>: HTTP 500')`, `UnreachableError('not-json', '<path> is not JSON')`.
- `verify/publication.test.ts`: every `it` under `reading a publication`, `refusing a payload …`, `the two rules …`, `checking a publication against what the page pinned` and `choosing the bundle this runtime will run`: `PBL-1: `; under `the names a page stores its values under`: `PBL-2: `.
- `execute/resolve.test.ts`: every `it` except under `telling a consumer what it has not supplied` and `telling a slot from a list of URLs`: `RSL-1: `; those two: `RSL-2: `.
- `execute/render.test.ts`: every `it` under `rendering a node`, `passing values to parameters`, `slots`, `a fault in the documents fails the page`, `a fault in the code fails one node`, `a component stopped by its own guard`, `what the renderer hands back`, `resolving one publication once`: `RND-1: `; under `what a dynamic component is handed in its slot` and `a dynamic component`: `RND-2: `.
- `execute/module.test.ts` and `execute/dom.test.ts`: every `it`: `RND-2: `.

## Steps

1. **Baseline.** `pnpm -r test` and `node docs/tools/check-docs.mjs docs`; record the counts.
2. **Tests first**, by an agent that has not seen the implementation: the tests above, `it.fails`,
   and the SDK retitling (which changes no assertion). Commit `test(core,sdk,language-adapter-ts): RFC-0064's tests`.
   `components.md`, `sdk.md`: the added statements' `State:` becomes `new (RFC-0064)`, committed
   with this RFC.
3. **internal, core schemas and edits**: types, meta-schemas, inits, `edits.ts`, `references.server.ts`,
   `page.server.ts`, `user.server.ts`; MCP registry.
4. **core screens**: the node route's `load` and `documents.remote.ts`, the two new controls, the
   registrar control and `load`.
5. **language adapter and SDK**: `emit.ts`; `pageTree.ts`, `resolve.ts`, `render.ts`, `hoist.ts`,
   `index.ts`; the docs site pages. Remove every `it.fails` of this RFC; change no assertion.
   Commit with the subject above.
6. **Documents to current**: the changed statements' text as above; the added statements lose
   `State:` and name their test files; `sdk.md`'s existing statements name theirs; NJ1c, NJ5d, FJ1b
   and the ND/FD entries lose **New**; `verified` updated; README rows; `MAP.md` regenerated; this RFC
   `status: auditing` with `commits`.
7. **Audit**: a falsification audit of every statement above, and a scenario audit of NJ1c, NJ5d
   and FJ1b, by an agent that wrote none of the code; findings amend this RFC.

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

A falsification audit of each statement this RFC adds or changes, and a scenario audit of NJ1c,
NJ5d and FJ1b (WORKFLOW §6.3), by an agent that did not write the code, recorded as Verification
entries (NS, FS) and named in `audit`.

## Critique

**Pros**
- One new attribute type reuses what exists: the collection listing as picker, the listing's cell
  rendering, the `{ collection, id }` shape the database contract already uses, and the SDK's
  existing resolution, which already fetches everything a page needs at once.
- The saving rule is monotone and local: a stored value never blocks a save, a shrinking value can
  break only `minItems`, a growing one only `maxItems`, a replacement neither, and permissions are asked only of what a user adds.
- `hoistGenoa` starts the SDK's initialization with the one option that needs it, under the names
  the refactor will keep (`storage`, `documents`), so sites adopting references now are not broken
  by the refactor.
- The SDK's existing behavior becomes verified as a side effect, by retitling tests only.

**Cons & trade-offs**
- TRE-2 is `breaking`: an SDK before this RFC refuses a page holding references with
  `node-missing-component`. A site has to upgrade the SDK before an author uses the type.
- Reading referenced documents whole for anyone with `pages:read` is the accepted exception of
  NU17; a role meant to see only pages sees these documents too.
- Opening a node reads one document per reference, with no cap when `maxItems` is unset.
- Two ways to render for a while: `hoistGenoa` with references, and the old entry points without.

**Blindspots & missed edge cases**
- **A document is the CMS editors' data, so it must never be read as a node.** A collection editor
  can write a document shaped like a resolved node with an `executable`; if `isChildren` looked at
  shape alone, the renderer would run that code unsigned. RSL-2 and RSL-3 therefore make the list
  of documents never children, by identity, and a test plants such a document.
- A renamed collection breaks every reference into it; only PGE-17's warning shows it.
- Every node referencing one document shares one object; a dynamic component that mutates it
  changes what the others receive, as with `passthrough`. Freezing the site's documents was judged
  too intrusive.
- An attribute whose `enum` names a collection the catalog no longer has: `pickable` drops it, and
  CMP-14 shows it as `(no longer exists)`.
- The registrar shows every collection name to anyone who edits a component (the author's
  decision), so collection names are not confidential from component editors.
- Agents read a page's references through `get_page` as stored; this RFC gives them no tool to read
  the referenced documents beyond the collection tools, which keep their permissions.
- A replacement keeps a value that already breaks `maxItems` (the schema tightened after the save)
  at its length: the second row checks only a value that grows, so such a value shrinks only when a
  user removes references.
- `'*'` is no collection a reference can name: a reference into it is a permission denial, even for
  an administrator, rather than the 500 that `permission-check-wildcard-resource` would give. The
  collection route `/collections/*` reaches `permission-check-wildcard-resource` still, outside this RFC.
