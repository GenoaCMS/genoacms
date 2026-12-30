---
type: rfc
number: 59
title: Component and page schema integrity, draft dependency checks, and decimal number inputs
status: auditing
commits: [dcf00bcd, 8f3747a9]
depends: [56]
architecture: [architecture/components/README.md]
changes: [COMPONENTS.CATALOG-3 breaking, COMPONENTS.CATALOG-4 breaking, COMPONENTS.CATALOG-9 breaking, COMPONENTS.CATALOG-10 compatible, COMPONENTS.CATALOG-11 compatible, COMPONENTS.COMPOSITION-8 breaking, COMPONENTS.TREE-1 breaking, COMPONENTS.TREE-3 breaking]
commit-subject: "fix(core,internal,language-adapter-ts): remove richText, enforce header/slot/delete invariants, and allow decimal number inputs (RFC-0059)"
---

# RFC-0059: Component and page schema integrity, draft dependency checks, and decimal number inputs

## Summary

Closes 6 open findings in `docs/architecture/components/` (`COMPONENTS.F-3`, `COMPONENTS.F-9`, `COMPONENTS.F-10`, `COMPONENTS.F-18`, `COMPONENTS.F-25`,
`COMPONENTS.F-28`) plus GitHub issue **#1** (Number attribute editor rejects decimals):

1. **Remove `richText` (`COMPONENTS.F-10`, COMPONENTS.D-16 — breaking).**
   `richText` has no page editor control and always builds to `''`. Remove `richText` completely
   across `@genoacms/internal/components/attributes`, `@genoacms/language-adapter-ts`,
   `@genoacms/core` (schemas, inits, page edits, tree builder, MCP `ATTRIBUTE_TYPES`, registrar
   `RichText.svelte` deleted), and reference docs.
2. **Fix `link` and `storageResource` `default` meta-schemas (`COMPONENTS.F-28`).**
   Point `linksMetaSchema.properties.default` and `storageResourcesMetaSchema.properties.default` at
   value schemas (`LinkAttributeValue` and `{ bucket, name }`) instead of item meta-schemas, and
   remove the two `it.fails` markers in `layout.test.ts`.
3. **Header structural consistency (`COMPONENTS.F-3`).**
   Enforce `isHeaderConsistent(header)` (`attributes[k].uid === k` for every key `k`, and
   `attributeOrder` contains each key of `attributes` exactly once) at every header validation site:
   `componentHeader/io.server.ts`, `registrar/[componentId]/update.remote.ts`, and
   `mcp/tools/components.server.ts`.
4. **Enforce slot `minItems` at page build (`COMPONENTS.F-25`, COMPONENTS.D-17).**
   Keep node creation starting with empty slots so drafts can be populated incrementally, and verify
   every node's `components` slots against `schema.minItems` during `pageEntryToReadableTree`
   (`COMPONENTS.TREE-1`), refusing with `PageEditError('pages/slot-under-minimum', ...)` (also mapped cleanly by
   MCP `build_page`).
5. **Check `components:register` before reading the header on registrar delete (`COMPONENTS.F-18`).**
   Add `requirePermission(ctx, 'components:register')` at the top of `deleteUserComponentByReference`
   in `registration.server.ts`, before calling `getComponentHeader(reference)`.
6. **Check current draft pages and internal links on component/page deletion (`COMPONENTS.F-9`, COMPONENTS.D-18).**
   - Component deletion (`COMPONENTS.CATALOG-9`, `COMPONENTS.CATALOG-10`) scans both `.genoacms/pages/readables/` (published trees)
     and `.genoacms/pages/entries/` (raw stored draft entries, inspecting current `entry.contents.nodes`
     only — not `history`/`future`). Unreadable draft entries are reported under `unreadable` without
     blocking deletion (matching `COMPONENTS.D-12`).
   - Page deletion (`COMPONENTS.COMPOSITION-8`) scans `.genoacms/pages/entries/` and refuses with
     `pages/in-use: linked by <pages>` if any other draft page entry outside the current deletion
     batch holds an internal link (`isExternal: false`, `pageName === <name>`) in its current
     `entry.contents.nodes` (self-links and batch siblings in `deleteSelected` do not block;
     unreadable entries do not block).
7. **Accept decimals in number attribute inputs & forbid `multipleOf: 0` (GitHub issue #1, `M22`).**
   - Add `exclusiveMinimum: 0` to `numberMetaSchema.properties.multipleOf` so `multipleOf: 0`
     cannot be saved and crash `schemasafe` page validation.
   - Add `step="any"` to all four `ConstraintInput` fields in
     `registrar/[componentId]/Editor/Number.svelte`.
   - In `pages/[pageName]/[nodeUid]/Editor/types/Number.svelte`, fix `step`, `min`, and `max`:
     `step={data.schema.multipleOf && data.schema.multipleOf > 0 ? data.schema.multipleOf : 'any'}`,
     `min={data.schema.minimum ?? undefined}`, `max={data.schema.maximum ?? undefined}` (so `0` is
     no longer dropped by `||`).

## Files

**Modify, create, or delete only:**

| File | Change |
| :-- | :-- |
| `packages/internal/src/components/attributes.d.ts` | Remove `'richText'` from `AttributeType` and attribute unions (`COMPONENTS.F-10`). |
| `packages/language-adapter-ts/src/emit.ts`, `packages/language-adapter-ts/src/emit.test.ts` | Remove `'richText'` branch and test fixture (`COMPONENTS.F-10`). |
| `packages/core/src/lib/script/components/componentHeader/component/types.ts`, `schemas.ts`, `attributeInits.ts`, `attribute/schemas.ts`, `attribute/types.ts` | Remove `richText` (`COMPONENTS.F-10`). Fix `linksMetaSchema.properties.default` and `storageResourcesMetaSchema.properties.default` to validate value shapes (`COMPONENTS.F-28`). Add `exclusiveMinimum: 0` to `numberMetaSchema.properties.multipleOf` (`#1`). Export `isHeaderConsistent(header)` (`COMPONENTS.F-3`). |
| `packages/core/src/lib/script/components/componentHeader/io.server.ts`, `packages/core/src/routes/(admin)/components/registrar/[componentId]/update.remote.ts`, `packages/core/src/lib/script/mcp/tools/components.server.ts` | Enforce `isHeaderConsistent` alongside `componentHeaderSchema` validation (`COMPONENTS.F-3`). |
| `packages/core/src/lib/script/components/registration.server.ts` | Call `requirePermission(ctx, 'components:register')` at entry of `deleteUserComponentByReference` before reading the header (`COMPONENTS.F-18`). |
| `packages/core/src/lib/script/components/page/tree/dependents.server.ts` | Scan raw draft entries in `.genoacms/pages/entries/` (`entry.contents.nodes` only, reporting unreadable entries under `unreadable`) alongside published trees in `listPagesPinning` / `requireNoPublishedDependents`, and export `requireNoLinkingPages(pageName, excludingBatch?: ReadonlySet<string>)` (`COMPONENTS.F-9`, `COMPONENTS.D-18`). |
| `packages/core/src/lib/script/components/page/page.server.ts`, `packages/core/src/lib/script/components/page/user.server.ts` | Call `requireNoLinkingPages(name, batch)` before deleting a page entry, passing the selected page set in `deleteUserPages` (`COMPONENTS.F-9`). |
| `packages/core/src/lib/script/components/page/edits.ts`, `packages/core/src/lib/script/components/page/tree/index.ts` | Remove `richText` cases (`COMPONENTS.F-10`). In `pageEntryToReadableTree`, check every slot's child count against `schema.minItems` and throw `PageEditError('pages/slot-under-minimum', ...)` if under minimum (`COMPONENTS.F-25`). |
| `packages/core/src/lib/script/mcp/tools/registry.server.ts`, `packages/core/src/lib/components/components/utils.ts`, `packages/core/src/lib/components/components/PagesPinningComponent.svelte` | Remove `richText` from `ATTRIBUTE_TYPES` and icon switch (`COMPONENTS.F-10`); align delete-dialog wording with draft+published page dependency checks (`COMPONENTS.F-9`). |
| `packages/core/src/routes/(admin)/components/registrar/[componentId]/Editor/RichText.svelte` | **Delete** (`COMPONENTS.F-10`). |
| `packages/core/src/routes/(admin)/components/registrar/[componentId]/Editor/Attribute.svelte`, `Number.svelte` | Remove `richText` branch (`COMPONENTS.F-10`). Add `step="any"` to all four `ConstraintInput` fields (`#1`). |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/+page.server.ts`, `Editor/Attribute.svelte`, `Editor/types/Number.svelte` | Map `pages/slot-under-minimum` to 400 in `updateAndGenerateTree` (`COMPONENTS.F-25`); remove commented `richText` branch (`COMPONENTS.F-10`); use `step={data.schema.multipleOf && data.schema.multipleOf > 0 ? data.schema.multipleOf : 'any'}`, `min={data.schema.minimum ?? undefined}`, `max={data.schema.maximum ?? undefined}` (`#1`). |
| `packages/docs/src/routes/reference/sdk/attributes/+page.md`, `packages/docs/src/routes/reference/mcp/+page.md` | Remove `richText` from attribute tables (`COMPONENTS.F-10`). |
| `packages/core/src/routes/(admin)/components/registrar/[componentId]/Editor/Number.browser.test.ts` | **New:** browser unit tests for decimal `step` and `min`/`max` = `0` handling (`#1`). |
| `packages/core/src/lib/script/components/layout.test.ts`, `catalog.test.ts`, `componentHeader/component/attributeInits.test.ts`, `registration.server.test.ts`, `page/edits.test.ts`, `page/pages.test.ts`, `page/tree/dependents.server.test.ts`, `page/tree/index.test.ts`, `packages/core/src/lib/script/mcp/tools/pages.test.ts`, `packages/core/e2e/pages.test.ts` | Remove `richText` expectations, remove `it.fails` on COMPONENTS.F-28 tests in `layout.test.ts`, and add regression tests listed below (including MCP tool error mapping). |

## Specification

Full normative text of each statement this RFC changes:

#### COMPONENTS.CATALOG-3 · Attributes (`docs/architecture/components/`)

An attribute is `{ uid, name, type, schema }`, where `schema` is a meta-schema of its value, of the
`Attribute` union of `@genoacms/internal/attributes`. Its name, as pages and the published tree use
it, is `schema.title`.

| `type` | `schema.type` | Value on a page (COMPONENTS.COMPOSITION-1) | Constraints a schema MAY carry |
| :-- | :-- | :-- | :-- |
| `boolean` | `boolean` | `boolean` | `default` |
| `number` | `number` | `number` | `minimum`, `maximum`, `multipleOf` (`> 0`), `decimalPlaces`, `default` |
| `string`, `text`, `markdown` | `string` | `string` | `minLength`, `maxLength`, `pattern`, `format`, `default` |
| `link` | `array` of link objects | `Array<{ isExternal: true, url } \| { isExternal: false, pageName }>` | `minItems`, `maxItems`, `default` (array of link values) |
| `storageResource` | `array` of `{ bucket, name }` | `Array<{ bucket, name }>` | `minItems`, `maxItems`, `default` (array of `{ bucket, name }` values) |
| `components` | `array` of `{ type: 'string', enum? }` | `Array<node uid>`, a slot | `items.enum` (accepted component names; absent or empty accepts any), `minItems`, `maxItems`, `default` |

Every schema has `title`, `description` and `required`. An unset constraint is an absent key: never
`null`, `undefined`, `''` or `[]`. Number attribute schema inputs (`default`, `minimum`, `maximum`,
`multipleOf`) and page value inputs when `multipleOf` is unset accept decimals (`step="any"`), and
`minimum`/`maximum` of `0` are preserved.

#### COMPONENTS.CATALOG-4 · A valid header (`docs/architecture/components/`)

A stored header is valid when it matches COMPONENTS.CATALOG-2 with no other top-level field, every attribute
matches the meta-schema of its `type` with no field the meta-schema does not declare, every
`[key, attribute]` in `attributes` satisfies `attribute.uid === key`, and `attributeOrder` lists
every key of `attributes` exactly once with no duplicates or unknown uids. A stored header that is
not valid reads as absent.

#### COMPONENTS.CATALOG-9 · Deleting a component (`docs/architecture/components/`)

Deleting reads the stored header. A dynamic component loses its header, its header history, its
source directory `.genoacms/components/dynamic/<uid>/`, its publications directory and its pointer.
A prebuilt one loses its header, its header history, its publications directory and its pointer; a
reference with no stored header is refused with `components/no-such-component: <uid> does not exist.`,
and a reference whose stored header is dynamic is refused with `components/not-prebuilt:`. Before
anything is removed, deletion is refused while any published page tree or current draft page entry
references the component's `uid` (COMPONENTS.CATALOG-10), with an error whose message starts with
`components/in-use:` and names the pages. Removing an object that is already absent is not a failure.
(Surface table unchanged.)

#### COMPONENTS.CATALOG-10 · The pages that pin a component (`docs/architecture/components/`)

The pages depending on a component are those whose published tree (`.genoacms/pages/readables/`,
read verified) or current draft page entry (`.genoacms/pages/entries/`, read raw, inspecting
`entry.contents.nodes` and ignoring `history`/`future`) has a node whose component `uid` matches.
Each is reported with its node count (deduplicated per page name using the larger of the published
and draft node counts). A tree or draft entry that cannot be read or verified is reported as
unreadable and does not refuse a deletion (COMPONENTS.D-12, COMPONENTS.D-18). The remote query `pagesPinningComponent(uid)`
answers `{ status: 'success', pages: [{ name, nodes }], unreadable }`, or `{ status: 'fail', text,
pages: [], unreadable: [] }`.

#### COMPONENTS.CATALOG-11 · Component permissions (`docs/architecture/components/`)

Each operation requires, before anything is read or written:

| Operation | Permission |
| :-- | :-- |
| listing the catalog or the dynamic components, reading a header or its history depth, a publication's status, the composable components | `components:read` |
| registering (COMPONENTS.CATALOG-6), deleting (COMPONENTS.CATALOG-9), listing the pages that pin a component (COMPONENTS.CATALOG-10) | `components:register` |
| saving a header, stepping its history | `components:modify` |
| reading a source definition, its signature preview or its history depth, saving a body, stepping its history | `components:code` |
| publishing (COMPONENTS.PUBLICATION-1) | `components:modify`, and `components:code` when the stored kind is `dynamic` |

No permission implies another. Every operation checks its permission before reading any header or
storage object (except `components:code` on publishing, which is checked after `components:modify`
and reading the stored kind).

#### COMPONENTS.COMPOSITION-8 · Deleting pages (`docs/architecture/components/`)

Before deleting a page entry, deletion scans `.genoacms/pages/entries/` (current `entry.contents.nodes`,
skipping unreadable entries) and is refused with `pages/in-use: linked by <pages>` while any other
page entry outside the current deletion batch contains an internal link (`isExternal: false`,
`pageName === <name>`) pointing to it. A page linking to itself does not block its own deletion.
Deleting a page removes its entry, and then its published tree. A failure to remove the entry
propagates. A failure to remove the tree is logged as a warning `[genoacms:pages] deleted the entry
for <name> but not its readable tree: <message>. …`, and the deletion succeeds. The form action
`deleteSelected` of `/components/pages` deletes by name, passing the whole selected batch as the
sibling set, with the input, refusals and answers of COMPONENTS.CATALOG-9's `deleteSelected`.

#### COMPONENTS.TREE-1 · Building a page (`docs/architecture/components/`)

Building validates every node's `components` slots against their header's `minItems` first: if any
slot holds fewer children than `minItems`, building fails with `pages/slot-under-minimum: <node uid>:
<slot uid> needs at least <minItems> items` and writes nothing. Otherwise building turns the stored
entry into a tree (COMPONENTS.TREE-2) from its root node, signs it as an envelope of the type
`genoacms.pageTree.v1` with the current subordinate key, as COLLECTIONS.CATALOG-7 describes the envelope, and writes
it to `.genoacms/pages/readables/<name>`, replacing any tree there. The tree records neither who
built it nor when. Reading a tree back verifies it; one that does not verify fails with an error
whose message starts with `pages/tree-unverifiable:`, and an absent one is none.

#### COMPONENTS.TREE-3 · Values in the tree (`docs/architecture/components/`)

| Attribute type | Value in the tree |
| :-- | :-- |
| `boolean`, `number`, `string`, `text` | the value as stored |
| `markdown` | the HTML of `marked`, sanitized by DOMPurify |
| `link` | one URL per link, in order: an external link's `url`, or `''`; an internal link's target page entry's `previewURL`, or `''` without a `pageName` |
| `storageResource` | one URL per object, in order: its public URL from the storage adapter, or `''` when that fails |
| `components` | the nodes of the slot, in order (COMPONENTS.TREE-2) |

An internal link to a page with no entry fails the build.

## Non-goals

- Removing `richTextSection` from `packages/core/genoa.config/collections.js` (a collection document
  discriminator value unrelated to component `AttributeType`).
- Enforcing slot `minItems` during draft editing (`COMPONENTS.COMPOSITION-4`, `COMPONENTS.COMPOSITION-5`) — checked at build time (`COMPONENTS.D-17`).
- Scanning `history`/`future` undo stacks, published trees, or header `link` defaults when checking
  page-link references on delete (`COMPONENTS.D-18`).

## Tests

| File | Level | Title | Assertion (given / when / then) |
| :-- | :-- | :-- | :-- |
| `packages/core/src/lib/script/components/layout.test.ts` | unit | `COMPONENTS.CATALOG-3: link and storageResource default meta-schemas accept value items` | Existing COMPONENTS.F-28 tests pass with `it.fails` removed: valid link arrays and `{ bucket, name }` arrays pass `componentHeaderSchema`, while schema objects fail. |
| `packages/core/src/lib/script/components/layout.test.ts` | unit | `COMPONENTS.CATALOG-3, COMPONENTS.TREE-3: richText is rejected as an attribute type and multipleOf <= 0 is rejected` | Given headers with `type: 'richText'` or `multipleOf: 0`, when validated against `componentHeaderSchema`, then both fail. |
| `packages/core/src/lib/script/components/catalog.test.ts` | unit | `COMPONENTS.CATALOG-4: header validation rejects mismatched attribute uid keys and inconsistent attributeOrder` | Given headers where `attributes['a'].uid !== 'a'`, `attributeOrder` omits a key, duplicates a key, or names an unknown key, when saving via `updateComponent`, MCP tools, or reading via `getComponentHeader`, then saves fail and reads return `null`. |
| `packages/core/src/lib/script/components/registration.server.test.ts` | unit | `COMPONENTS.CATALOG-11: deleteUserComponentByReference checks components:register before reading the header` | Given a principal without `components:register` and a spy on `getComponentHeader`, when `deleteUserComponentByReference` runs, then it rejects with `PermissionDeniedError` and `getComponentHeader` is called 0 times. |
| `packages/core/src/lib/script/components/page/tree/dependents.server.test.ts` | unit | `COMPONENTS.CATALOG-9, COMPONENTS.CATALOG-10: deleting a component referenced only by a current draft page is refused while unreadable drafts report under unreadable without blocking` | Given a draft entry referencing `c1` (no published tree) and a second unreadable draft entry, when deleting `c1`, then it fails with `components/in-use:` naming the draft; when deleting an unused `c2`, then deletion succeeds and `listPagesPinning` reports the unreadable draft under `unreadable`. |
| `packages/core/src/lib/script/components/page/pages.test.ts` | unit | `COMPONENTS.COMPOSITION-8: deleting a linked page is refused while self-links and same-batch siblings are allowed` | Given `home` linking to `about` and `about` linking to `home`, when deleting `about` alone, then it rejects with `pages/in-use: linked by home`; when deleting `[home, about]` together in one batch or deleting a self-linked page, then deletion succeeds. |
| `packages/core/src/lib/script/components/page/tree/index.test.ts` | unit | `COMPONENTS.TREE-1: building a page fails when a slot has fewer children than minItems` | Given a component slot with `minItems: 2` and a page node with 1 child, when `pageEntryToReadableTree` runs, then it rejects with `pages/slot-under-minimum:`; with 2 children it succeeds. |
| `packages/core/src/routes/(admin)/components/registrar/[componentId]/Editor/Number.browser.test.ts` | unit | `COMPONENTS.CATALOG-3: number attribute schema and page value inputs accept decimals and preserve 0 bounds` | Given registrar Number editor and page value Number input with `minimum: 0`, `maximum: 0`, unset `multipleOf`, and `multipleOf: 0.5`, when rendered, then all schema inputs have `step="any"`, value input uses `step="any"` (unset) or `step="0.5"`, and `min="0"`/`max="0"` are preserved. |

## Steps

1. Write expected-failure tests listed in `## Tests`.
2. Remove `richText` across `packages/internal/src/components/attributes.{d.ts,js}`,
   `packages/language-adapter-ts/src/emit.{ts,test.ts}`, `packages/core`, delete `RichText.svelte`,
   and update reference docs (`COMPONENTS.F-10`).
3. Fix `linksMetaSchema`/`storageResourcesMetaSchema` `default` schemas (`COMPONENTS.F-28`), add
   `exclusiveMinimum: 0` on `multipleOf` (`#1`), and add `isHeaderConsistent` across all 3 header
   validation sites (`COMPONENTS.F-3`).
4. Move `requirePermission(ctx, 'components:register')` to the top of
   `deleteUserComponentByReference` (`COMPONENTS.F-18`).
5. Extend `dependents.server.ts`, `page.server.ts`, and `user.server.ts` for current-draft component
   references and internal page links with batch-sibling exclusion (`COMPONENTS.F-9`, `COMPONENTS.D-18`).
6. Add slot `minItems` check in `pageEntryToReadableTree` (`COMPONENTS.F-25`, `COMPONENTS.D-17`).
7. Fix `step="any"`, positive-`multipleOf` guard, and `?? undefined` on `min`/`max` in both
   `Number.svelte` editors (`#1`).
8. Remove expected-failure markers, verify internal, language-adapter-ts, and core tests/check/build/
   docs, and update architecture documents to current.

## Verification

```sh
pnpm --filter @genoacms/internal test
pnpm --filter @genoacms/language-adapter-ts test
pnpm --filter @genoacms/core test:unit
pnpm --filter @genoacms/core check
pnpm --filter @genoacms/core build
node docs/tools/check-docs.mjs docs
```

## Critique

**Pros**
- Closes every remaining schema, delete-integrity, and permission-ordering gap in `components/`
  plus GitHub issue #1 cleanly across all affected packages (`internal`, `language-adapter-ts`,
  `core`, `docs`).
- Unblocks the two expected-failure `COMPONENTS.F-28` tests in `layout.test.ts`.
- Enforcing `exclusiveMinimum: 0` on `multipleOf` prevents a latent `schemasafe` compilation crash
  on `multipleOf: 0` in addition to fixing decimal input.

**Cons & trade-offs**
- Breaking removal of `richText` (`COMPONENTS.F-10`), stricter header consistency (`COMPONENTS.F-3`), and new build/delete
  refusals (`COMPONENTS.F-9`, `COMPONENTS.F-25`).
- Scanning `.genoacms/pages/entries/` on component and page delete adds O(N) raw entry reads.

**Blindspots & missed edge cases**
- Verify MCP `build_page` and `delete_page` tools (`agent-access.md` AGENT.TOOL-15) surface
  `pages/slot-under-minimum:` and `pages/in-use:` as tool errors cleanly without crashing the MCP
  transport (both inherit `Error` / `PageEditError`).
- Because `COMPONENTS.D-18` excludes `history`/`future` from delete checks, undoing a page past a deletion
  could restore a node whose component was deleted; opening such a page already surfaces a missing
  component cleanly under `COMPONENTS.COMPOSITION-3`.
