---
type: rfc
number: 58
title: Collection editor absent-key state, validation issues, x-reference, and selection scoping
status: auditing
commits: [16273916, 8f3747a9]
depends: []
architecture: [architecture/collections.md]
changes: [COL-5 breaking, DOC-5 compatible, DOC-8 compatible, LST-3 compatible, EDT-2 compatible, EDT-4 compatible, EDT-5 breaking, EDT-6 compatible, EDT-7 breaking, EDT-8 compatible, EDT-11 compatible]
commit-subject: "fix(core,contracts): preserve absent keys in collection editor, surface validation errors, and use x-reference (RFC-0058)"
---

# RFC-0058: Collection editor absent-key state, validation issues, x-reference, and selection scoping

## Summary

Fixes 11 open findings in `docs/architecture/collections.md` (`OF1`, `OF2`, `OF3`, `OF4`, `OF7`,
`OF10`, `OF11`, `OF13`, `OF14`, `OF18`, `OF21`) through three coordinated changes:

1. **Absent keys stay absent when opening existing documents; explicit defaults on create / add item
   (`OF2`, `OF3`, `OF11`, `OF14`, OU10, OD16).**
   - Remove the mount-time `untrack(() => if (value === undefined) onvalue(...))` / `$effect` default
     writes from `StringInput.svelte`, `TextInput.svelte`, `MarkdownInput.svelte`,
     `NumberInput.svelte`, `BooleanInput.svelte`, and `EnumInput.svelte`, and delete the now-empty
     `Const.svelte`.
   - A discriminated object variant sets its discriminator `const` only when the user creates a new
     item/document, explicitly selects/switches a variant in `ObjectInput.svelte`, or first edits a
     field inside an absent discriminated object (`M16`).
   - Add a pure `seedDocumentDefaults(schema)` / `seedItemValue(schema)` helper (`defaults.ts`)
     used by `NewDocument.svelte` (when opening the create-document dialog) and `ArrayInput.svelte`
     (when clicking `Add item`), so scalar list items (`string`, `number`, `boolean`) and schema
     `default` values initialize cleanly without mutating existing documents on mount (`M15`).
   - `Editor.svelte` and `ObjectInput.svelte` clone/update immutably without mutating props in place
     and `delete` a key when `propValue === undefined` (`OF2`, `OF3`).
   - `NumberInput.svelte` emits `undefined` when cleared (`element.value === ''`) instead of `0`
     (`OF11`).
   - `EnumInput.svelte` renders a clear control when a value is selected (emitting `undefined`) so
     optional choices can be unset (`OF14`).
2. **Schema controls, `x-reference` with cached `schemasafe` stripping, and validation issues
   (`OF4`, `OF7`, `OF10`, `OF21`, OU11, OD17).**
   - `@genoacms/contracts/schemas`: `reference({ type, format, collection })` emits
     `'x-reference': collection` instead of `description: collection` (`OF7`, `COL-5` breaking).
     Core's `fieldKind.ts`, `Reference.svelte`, and `References.svelte` read `schema['x-reference']`.
   - `validation.ts`: look up the `WeakMap<object, Validate>` cache by the **original** `schema`
     object first (`M18`), and on cache miss strip `'x-reference'` recursively via
     `stripReferenceAnnotations(schema)` before compiling `schemasafe` in default strict mode.
     Update `collections.test.ts` to validate through `validateDocument`.
   - `fieldKind.ts`: normalize nullable type lists (`['T', 'null']` / `['null', 'T']` → `'T'`) and
     map `type: 'integer'` to `'number'` (`OF4`), passing `step="1"` for integers and `step="any"`
     for numbers.
   - `create.remote.ts` and `update.remote.ts`: return `errors: error.errors` from
     `DocumentValidationError` instead of `errors: undefined` (`OF10`); `NewDocument.svelte` and
     `[documentId]/+page.svelte` format and display the failing paths/keywords via a shared
     `validationIssues.ts` helper in the toast.
   - Remove the dead `storageResource` string format from `database/validators.ts` (`OF21`).
3. **Collection listing & editor UI safety (`OF1`, `OF13`, `OF18`).**
   - Scope `DocumentSelection` per collection (replacing the module-level singleton in
     `packages/core/src/lib/script/database/SelectionRune.svelte.ts`) via a small
     `CollectionScope.svelte` context provider inside `{#key page.params.collectionName}` in
     `[collectionName]/+layout.svelte`, with proper `onDestroy` cleanup of `SelectActionRune`'s
     `ITC` channel (via `SelectAction.destroy()`) so picker windows clean up cleanly (`OF1`, `M17`).
   - Gate `saveOnShortcut` (`Ctrl+S` / `⌘+S`) in `[documentId]/+page.svelte` on
     `isPermitted(data.grants, { permission: 'db:collection:write', resource: document.reference.collection.name })`
     (`OF13`).
   - Add `aria-hidden="true"` to decorative `<i class="bi ...">` icons in collection cards, list
     item headers, and editor buttons (`OF18`).

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/contracts/src/schemas.js`, `packages/contracts/src/schemas.d.ts`, `packages/contracts/src/schemas.test.js` | `reference({ type, format, collection })` emits `'x-reference': collection` instead of `description: collection` (`OF7`, `COL-5`). |
| `packages/core/src/lib/script/database/validators.ts` | Remove the dead `storageResource` string format (`OF21`). |
| `packages/core/src/lib/script/database/validation.ts` | Key `validators` WeakMap by the original `schema`; on cache miss run `stripReferenceAnnotations(schema)` before calling `validator(...)` in strict default mode (`OD17`, `DOC-8`, `M18`). |
| `packages/core/src/lib/script/database/collections.test.ts` | Validate example collections through `validateDocument` instead of raw `schemasafe` (`OD17`). |
| `packages/core/src/lib/script/database/SelectionRune.svelte.ts` | Export `DocumentSelection` class and context helpers (and remove the module-level cross-collection singleton default export) (`OF1`). |
| `packages/core/src/lib/script/selection/SelectAction.svelte.ts`, `packages/core/src/lib/script/database/SelectActionRune.svelte.ts` | Expose `destroy()` on `SelectAction` to close its private `#itc` `BroadcastChannel`, and accept a `DocumentSelection` instance in `SelectActionRune` (`OF1`, `M17`). |
| `packages/core/src/routes/(admin)/collections/[collectionName]/CollectionScope.svelte` | **New:** context provider component mounted inside `{#key page.params.collectionName}` that creates a per-collection `DocumentSelection` and `SelectActionRune`, sets Svelte context, and calls `destroy()` on unmount (`OF1`, `M17`). |
| `packages/core/src/routes/(admin)/collections/[collectionName]/+layout.svelte`, `Selectable.svelte`, `SelectAll.svelte`, `Delete.svelte`, `ConfirmSelection.svelte` | Mount `CollectionScope` inside `{#key page.params.collectionName}` and read `DocumentSelection` from context (`OF1`). |
| `packages/core/src/routes/(admin)/collections/[collectionName]/create.remote.ts`, `packages/core/src/routes/(admin)/collections/[collectionName]/[documentId]/update.remote.ts` | Return `errors: error.errors` on `DocumentValidationError` instead of `errors: undefined` (`OF10`). |
| `packages/core/src/routes/(admin)/collections/[collectionName]/validationIssues.ts` | **New:** shared `failureMessage` helper formatting `result.errors` for create/update error toasts (`OF10`). |
| `packages/core/src/routes/(admin)/collections/[collectionName]/Editor/defaults.ts` | **New:** pure helpers `seedDocumentDefaults(schema)` (for `NewDocument.svelte`), `seedItemValue(schema)` (for `ArrayInput.svelte` `Add item`), and `withField`, applying schema `default`, discriminator `const`, and minimal scalar seeds (`''`, `0`, `false`) only on explicit creation (`OD16`, `M15`). |
| `packages/core/src/routes/(admin)/collections/[collectionName]/NewDocument.svelte` | Initialize new document with `seedDocumentDefaults(collectionReference.schema)`, format `result.errors` via `failureMessage`, and add `aria-hidden="true"` to decorative icons (`OF10`, `OF18`, `M15`). |
| `packages/core/src/routes/(admin)/collections/[collectionName]/[documentId]/+page.svelte` | Format `result.errors` via `failureMessage` (`OF10`); gate `saveOnShortcut` on `db:collection:write` via `isPermitted(data.grants, ...)` (`OF13`). |
| `packages/core/src/routes/(admin)/collections/[collectionName]/Editor/Editor.svelte`, `ObjectInput.svelte` | Avoid mutating props directly; delete keys when `propValue === undefined`; emit discriminator `const` in `ObjectInput` when the user selects/switches a variant or first edits a field of an absent discriminated object (`OF2`, `OF3`, `M16`). |
| `packages/core/src/routes/(admin)/collections/[collectionName]/Editor/ArrayInput.svelte` | Use `seedItemValue(items)` on `Add item` instead of `{ value: undefined }` and add `aria-hidden="true"` to decorative icons (`M15`, `OF18`). |
| `packages/core/src/routes/(admin)/collections/[collectionName]/Editor/fieldKind.ts`, `Input.svelte` | Normalize nullable type lists (`['T', 'null']` → `'T'`) and map `type: 'integer'` to `'number'` (`OF4`); read `schema['x-reference']` instead of `schema.description` (`OF7`); remove deleted `Const.svelte` branch. |
| `packages/core/src/routes/(admin)/collections/[collectionName]/Editor/StringInput.svelte`, `TextInput.svelte`, `MarkdownInput.svelte`, `BooleanInput.svelte`, `NumberInput.svelte`, `EnumInput.svelte`, `Const.svelte` (deleted) | Remove mount-time `untrack`/`$effect` default emissions and delete the empty `Const.svelte` (`OF2`, `OF3`, `M16`). `NumberInput`: empty input emits `undefined` (`OF11`), `step={integer ? '1' : 'any'}` (`OF4`). `EnumInput`: add clear control emitting `undefined` (`OF14`). |
| `packages/core/src/routes/(admin)/collections/[collectionName]/Editor/Reference/Reference.svelte`, `References.svelte` | Read `schema['x-reference']` instead of `schema.description` (`OF7`). |
| `packages/core/src/routes/(admin)/collections/[collectionName]/Editor/ArrayItem.svelte`, `packages/core/src/routes/(admin)/collections/[collectionName]/Editor/UUIDInput.svelte`, `packages/core/src/lib/components/editors/PickerButton.svelte`, `packages/core/src/routes/(admin)/collections/[collectionName]/[documentId]/Update.svelte` | Add `aria-hidden="true"` to decorative Bootstrap Icons (`OF18`; `CardLink.svelte` already hides its icon in `CardLinkContents`). |
| `packages/docs/src/routes/guide/config/services/+page.md` | Update `reference()` documentation from `description` to `x-reference` (`OF7`). |
| `packages/core/src/routes/(admin)/collections/[collectionName]/Editor/Editor.browser.test.ts`, `packages/core/src/routes/(admin)/collections/[collectionName]/Editor/pickers.browser.test.ts`, `packages/core/src/routes/(admin)/collections/[collectionName]/documents.remote.test.ts`, `packages/core/src/lib/script/database/user.server.test.ts`, `packages/core/e2e/collections.test.ts` | Update `x-reference` / absent-key fixtures and add regression tests for all 11 findings. |

## Specification

Full normative text of each statement this RFC changes:

#### COL-5 · Schema helpers for references and files (`docs/architecture/collections.md`)

`@genoacms/contracts/schemas` exports the schemas the editor recognizes for files and references:

```js
const storageResource = {
  type: 'object',
  title: 'storageResource',
  properties: { bucket: { type: 'string' }, name: { type: 'string' } }
}
const nullableStorageResource = {
  title: 'storageResource',
  oneOf: [storageResource, { type: 'null' }]
}
function reference ({ type = 'string', format, collection }) {
  // the referenced document's id, of `type`; the target collection is `x-reference`
  return { type, title: 'reference', 'x-reference': collection, ...(format ? { format } : {}) }
}
```

`description` is left untouched for schema documentation. A field `{ type: 'array', items: <one of
these> }` holds several.

#### DOC-5 · Creating and updating from the editor (`docs/architecture/collections.md`)

The editor creates a document with the remote command `createDoc({ collectionName, documentData })`
and updates one with `updateDoc({ collectionName, documentId, documentData })`. Each calls the
document service, which validates the document (DOC-8). Each returns:

| Case | Result |
| :-- | :-- |
| a missing argument | `{ status: 'fail', text: 'Invalid data format' }` |
| invalid data | `{ status: 'fail', text: 'Invalid document data', errors }`, where `errors` is `DocumentValidationError.errors` (`Array<{ instancePath, keyword }>`, with OU7 hidden-field masking) |
| created | `{ status: 'success', text: 'Document created', id }`, the new document's id |
| updated | `{ status: 'success', text: 'Document updated' }` |
| a permission denial | thrown, not returned |
| any other failure | `{ status: 'fail', text: 'Error creating document' }`, or `'Error updating document'` |

The custom string formats registered with `@exodus/schemasafe` are `reference`, `markdown`, and
`text`; the dead `storageResource` string format is removed because file fields are validated as
objects by COL-5.

#### DOC-8 · Documents are validated against the schema (`docs/architecture/collections.md`)

Creating and updating a document through the document service validates it against the collection's
schema with `@exodus/schemasafe`, with the formats of DOC-5, as it will be stored: a creation the
submission with only the fields the principal may write (DOC-4, OU8), an update the stored document
with each top-level field of the submission that the principal may write replacing the stored one,
of which only the writable fields are written (DOC-3). Before compiling a schema on a cache miss,
core strips the custom `x-reference` annotation keyword (`COL-5`, OD17) recursively from a copy
while keeping `schemasafe` in its default strict mode and caching the compiled validator keyed by
the original schema object. Neither validates the key field, which the store assigns and owns
(`contracts/database.md` DATA-3, DATA-4): it is left out of the document validated and of the
schema's top-level `required`. An invalid document is not written, and the operation fails with
`documents/invalid: <errors>`, `<errors>` being `<instancePath> <keyword>` for each error, separated
by `; `, `instancePath` the JSON pointer of the failing value, `/` for the document itself. An error
under a top-level field the principal may not read is not described: all such errors are replaced by
one `hidden fields` (OU7). The permission check of DOC-1 comes first.

#### LST-3 · Selecting documents (`docs/architecture/collections.md`)

Each row has a checkbox named `Select <id>`, which toggles the document's id in the selection. A
selection with a cap (LST-5) hides the checkboxes of unselected rows when full; a selected row can
always be deselected. Select all adds the id of every row shown (LST-7), and is shown while the
selection is empty; Unselect all clears it otherwise. The selection belongs to the open collection:
navigating to another collection creates a fresh empty selection and never carries ids across
collections.

#### EDT-2 · Saving (`docs/architecture/collections.md`)

Save, and Ctrl+S or ⌘+S anywhere on the page when the principal holds `db:collection:write` on the
collection, submits the editor's document to `updateDoc` (DOC-5). Without `db:collection:write`,
Ctrl+S and ⌘+S do nothing. While saving runs, Save reads `Saving…` and is disabled. On success the
result's text is reported; on a failed result its text is reported (including formatted validation
`errors` when present), or `Failed to update document`; when the request itself fails, the error's
message, or `An error occurred`. The page shows `Unsaved changes` while the editor's document
differs from the saved one, compared as JSON, and `Saved` otherwise, and Save is emphasized while
there are unsaved changes. The saved document is the document loaded when the page opened, and again
after each successful save.

#### EDT-4 · The control for each field (`docs/architecture/collections.md`)

Before matching rows, a nullable type list (`type: [T, 'null']` or `['null', T]`) is normalized to
its non-null type `T`. Each field of the schema gets the control of the first matching row:

| # | Schema | Kind | Control |
| :-- | :-- | :-- | :-- |
| 1 | `title: 'reference'` | reference | one document of `x-reference` (PCK) |
| 2 | `type: 'string'`, `format: 'uuid'` | uuid | text input and a `Generate UUID` button, which sets a random UUID |
| 3 | `type: 'string'`, `format: 'text'` | text | multi-line text area |
| 4 | `type: 'string'`, `format: 'markdown'` | markdown | code editor with a rendered preview |
| 5 | `enum` is an array | enum | searchable choice of the options (EDT-8) |
| 6 | `type: 'string'` | string | text input |
| 7 | `type: 'number'` or `type: 'integer'` | number | number input (EDT-7) |
| 8 | `type: 'boolean'` | boolean | checkbox |
| 9 | `type: 'array'`, `items.title: 'reference'` | references | documents of `items['x-reference']` (PCK) |
| 10 | `type: 'array'`, `items.title: 'storageResource'` | files | storage objects (PCK) |
| 11 | `title: 'storageResource'` | file | one storage object (PCK) |
| 12 | `type: 'array'` | list | items of `items` (EDT-11) |
| 13 | `type: 'object'` | object | its fields (EDT-12) |
| 14 | `const` is set | const | none (set only when creating or switching a variant, EDT-5) |
| — | anything else | unsupported | none, and the value is left as it is |

#### EDT-5 · Defaults on mount (`docs/architecture/collections.md`)

When opening an existing document, no control writes a value on mount: any field whose value is
`undefined` stays absent from the document object (including `const` inside an absent optional
object). Setting a field to `undefined` deletes its key from the document object. Schema `default`
values (and discriminator `const` for the initial variant) are seeded only when creating a new
document (`NewDocument`) or appending a new list item (`Add item`, EDT-11).

#### EDT-6 · Labels and hints (`docs/architecture/collections.md`)

Every field but const and unsupported is labelled with its name. A field with a single input (uuid,
text, string, number, boolean) is that input's label; any other is a group named by it. Beside the
label, a hint, whose noun is plural unless the number before it is 1 (reference hints read
`schema['x-reference']` and references read `items['x-reference']`; all other rows unchanged).
Decorative icons inside labels, list item headers, and catalog cards carry `aria-hidden="true"` so
accessible names exclude private-use icon glyphs. A nested object's fields are framed together under
its label.

#### EDT-7 · Numbers (`docs/architecture/collections.md`)

A number field stores `Number` of its input when non-empty, and removes the key (`undefined`) when
cleared to `''`. `type: 'number'` uses `step="any"` (accepting decimals); `type: 'integer'` uses
`step="1"`.

#### EDT-8 · Choices (`docs/architecture/collections.md`)

An enum field offers `String(option)` for each option, stores the chosen option itself of its
original type (`2` for `2`, `false` for `false`), and offers a clear control while a value is set
that removes the key (`undefined`).

#### EDT-11 · Lists (`docs/architecture/collections.md`)

A list shows its items in order, each with a drag handle named `Drag item <n> to reorder`, operable
by pointer and keyboard, and a remove button named `Remove item <n>`. Removing asks `Remove item
#<n>?`. `Add item` appends an item seeded by `seedItemValue(items)` (applying schema `default`,
discriminator `const`, or minimal empty value for scalar items `''`/`0`/`false`, `{}` for objects,
`[]` for arrays), and is disabled when the list holds `maxItems`. An empty list says `No items yet.`
An item whose schema is an object is a collapsible card, open when shown, whose header shows `#<n>`,
the value of its discriminator when the schema has one, and the first field of the item, other than
the discriminator, whose value is a non-empty string, or `Untitled`. Any other item is its control
in a row.

## Non-goals

- Paginated collection listings (`OF8`) or live-reloading dynamic collection catalogs (`OF9`).
- Reworking drag-and-drop for tall collapsed cards (`OF19`).
- Backward-compatible fallback reading `schema.description` for references (explicitly decided as a
  clean breaking switch to `x-reference`).

## Tests

| File | Level | Title | Assertion (given / when / then) |
| :-- | :-- | :-- | :-- |
| `packages/contracts/src/schemas.test.js` | unit | `COL-5: reference emits x-reference and leaves description unset` | When `reference({ collection: 'authors' })` runs, then the schema has `'x-reference': 'authors'` and no `description` property. |
| `packages/core/src/lib/script/database/user.server.test.ts` | unit | `DOC-8, COL-5: validateDocument accepts schemas with x-reference, caches by original schema, and still rejects unknown typo keywords` | Given a schema using `reference({ collection: 'authors' })`, when `validateDocument` runs twice, then both succeed and the WeakMap reuses the compiled validator; given a schema with `maxLen: 5`, then `validateDocument` throws a schemasafe keyword error. |
| `packages/core/src/routes/(admin)/collections/[collectionName]/Editor/Editor.browser.test.ts` | unit | `EDT-5: mounting Editor on a partial document does not write defaults or optional object consts` | Given a schema with `string`, `number`, `boolean`, `enum`, and an optional discriminated `object` (`const`) and `{}` as `value`, when `Editor` mounts, then `onvalue` is not called and `{}` stays unmodified. |
| `packages/core/src/routes/(admin)/collections/[collectionName]/Editor/Editor.browser.test.ts` | unit | `EDT-11: adding an item to a scalar or discriminated-object list seeds a valid initial item` | Given a `string[]` list and a discriminated object list, when clicking `Add item`, then `string[]` appends `''` and the object list appends `{ [discriminator]: firstConst }` (plus any schema `default`s). |
| `packages/core/src/routes/(admin)/collections/[collectionName]/Editor/Editor.browser.test.ts` | unit | `EDT-7: clearing a number field removes the key instead of storing 0` | Given `{ count: 5 }`, when the number input is cleared to `''`, then `onvalue` emits an object without `'count'`. |
| `packages/core/src/routes/(admin)/collections/[collectionName]/Editor/Editor.browser.test.ts` | unit | `EDT-8: clearing a chosen enum removes the key` | Given an enum field set to `'draft'`, when clicking the clear control, then `onvalue` emits an object without that key. |
| `packages/core/src/routes/(admin)/collections/[collectionName]/Editor/Editor.browser.test.ts` | unit | `EDT-4: integer and nullable type lists render editable controls and reference reads x-reference` | Given `{ age: { type: 'integer' }, bio: { type: ['string', 'null'] }, author: { type: 'string', title: 'reference', 'x-reference': 'authors', description: 'Post author' } }`, when `Editor` renders, then `age` has `step="1"`, `bio` renders a text input, and `author` hints `→ authors`. |
| `packages/core/src/routes/(admin)/collections/[collectionName]/documents.remote.test.ts` | unit | `DOC-5: createDoc and updateDoc return validation issues on DocumentValidationError` | Given `createUserDocument`/`updateUserDocument` throwing `DocumentValidationError([{ instancePath: '/title', keyword: 'required' }])`, when `createDoc`/`updateDoc` runs, then `result.errors` equals `[{ instancePath: '/title', keyword: 'required' }]`. |
| `packages/core/e2e/collections.test.ts` | e2e | `LST-3: selecting documents in one collection does not carry selection to another collection` | Given documents selected in collection A, when navigating to collection B, then selection is empty and Delete is hidden. |
| `packages/core/e2e/collections.test.ts` | e2e | `EDT-2: Ctrl+S does not submit when the principal lacks db:collection:write` | Given a read-only principal on `/collections/test/<id>`, when pressing `Control+s`, then no update request is sent and no error toast appears. |
| `packages/core/e2e/collections.test.ts` | e2e | `EDT-6: icons carry aria-hidden so catalog cards and list headers have clean accessible names` | When inspecting the accessible name of catalog cards and list item headers, then no private-use glyph prefix appears. |

## Steps

1. Write expected-failure tests listed in `## Tests`.
2. Update `packages/contracts/src/schemas.{js,d.ts}` (`COL-5`, `OF7`).
3. Update `validators.ts`, `validation.ts` (caching by original schema before stripping
   `'x-reference'`), `collections.test.ts`, `create.remote.ts`, `update.remote.ts`,
   `NewDocument.svelte`, and `[documentId]/+page.svelte` (`OF10`, `OF13`, `OF21`).
4. Add `CollectionScope.svelte` and update `SelectionRune.svelte.ts`, `SelectActionRune.svelte.ts`,
   `[collectionName]/+layout.svelte`, `Selectable.svelte`, `SelectAll.svelte`, `Delete.svelte`, and
   `ConfirmSelection.svelte` (`OF1`).
5. Add `Editor/defaults.ts` and update `fieldKind.ts`, `Input.svelte`, `Editor.svelte`,
   `ObjectInput.svelte`, `ArrayInput.svelte`, `StringInput.svelte`, `TextInput.svelte`,
   `BooleanInput.svelte`, `NumberInput.svelte`, `EnumInput.svelte`, `Const.svelte`,
   `Reference.svelte`, `References.svelte`, `ArrayItem.svelte`, `CardLink.svelte`, `Update.svelte`,
   and `packages/docs/src/routes/guide/config/services/+page.md` (`OF2`–`OF4`, `OF7`, `OF11`,
   `OF14`, `OF18`).
6. Remove expected-failure markers, verify contracts & core unit/browser/check/build/docs, and
   update architecture documents to current.

## Verification

```sh
pnpm --filter @genoacms/contracts test
pnpm --filter @genoacms/core test:unit
pnpm --filter @genoacms/core check
pnpm --filter @genoacms/core build
node docs/tools/check-docs.mjs docs
```

## Critique

**Pros**
- Eliminating mount-time default writes (`OD16`) while seeding explicitly in `NewDocument` and
  `ArrayInput` closes `OF2`, `OF3`, `OF11`, `OF14`, and `M16` without breaking `Add item` on scalar
  lists (`M15`).
- Keying `validatorOf`'s WeakMap by the original schema before stripping `'x-reference'` preserves
  O(1) compiled validator caching and strict schemasafe typo checking.
- Scoping `DocumentSelection` and `SelectActionRune` via `CollectionScope.svelte` with `destroy()`
  cleanup eliminates cross-collection deletes (`OF1`) and `BroadcastChannel` leaks (`M17`).

**Cons & trade-offs**
- Breaking change to `@genoacms/contracts/schemas`: custom schemas written by hand with
  `title: 'reference', description: '<col>'` must switch `description` to `'x-reference'`.
- Existing `Editor.browser.test.ts` and `collections.test.ts` tests asserting mount-time defaults or
  `description`-based references must be updated.

**Blindspots & missed edge cases**
- `BooleanInput.svelte` when `value === undefined`: an unchecked checkbox looks identical to `false`;
  toggling an absent checkbox sets `true` (and toggling back sets `false`), while leaving an absent
  boolean untouched leaves the key absent.
- Picker windows opened with `?selectionId=<id>` only ever show one collection, so destroying and
  recreating `SelectActionRune` inside `{#key data.collectionName}` stays clean even if the user
  navigates away from the picker collection.
