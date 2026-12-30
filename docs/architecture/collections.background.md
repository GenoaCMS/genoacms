---
type: background
---

# Collections: background

Why [`collections.md`](collections.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-1

**Permissions are checked by the document service, per collection (DOCUMENT-1).** Every operation
takes the principal's `AuthContext` and checks `db:collection:read`, `write` or `delete` on the
collection's name before reaching the adapter. A route cannot forget the check, because the service
cannot be called without the context.
*Why:* a check at each route is one check missed away from a hole; a check in the service is where
every caller already passes.
*Cost:* the service imports the authorization layer, so it cannot be tested without a context.

### D-2

**Field restrictions are applied after fetching and merged on write (DOCUMENT-2 to DOCUMENT-4).** A grant
MAY name the fields it covers. Reads drop the fields that are not readable after the adapter returns
them; updates by a restricted writer merge the submission into the stored record; creation drops
unwritable fields.
*Why:* not every adapter can select fields, so projecting in core gives every adapter the same
guarantee. A submission without a field the writer may not see must not erase it: the omission is
the absence of permission, not an instruction to clear the value.
*Cost:* restricted data passes through the CMS process, and a restricted update reads the record
before writing it.

### D-3

**The catalog lists every collection the principal holds any grant on (CATALOG-3).** Not only the
readable ones.
*Why:* a principal who may write a collection but not read it still needs to see where their writes
go, and navigation should not offer names that lead only to a denial.
*Cost:* a write-only principal sees a collection whose listing is then refused.

### D-4

**Controls a principal may not use are hidden, and the service refuses them regardless (LIST-2, EDITOR-1).** New document, Delete and Save are shown only to a principal holding the permission.
*Why:* the toolbar shows what the user can do; the service is the boundary.
*Cost:* none beyond the extra permission lookups when rendering.

### D-5

**Bulk deletion trusts nothing about the submitted ids but that they are ids (DOCUMENT-7).** Each id
becomes a reference on the collection named in the route, and each deletion makes the same check a
single deletion makes.
*Why:* a submitted id cannot address a document elsewhere, and selecting several is never a way to
act on what one at a time would be refused.
*Cost:* one permission check and one adapter call per document.

### D-6

**In the listing toolbar, Delete stands before Select all (LIST-2).** The toolbar is anchored to
the right, so a control that appears pushes the ones before it to the left.
*Why:* with Delete after it, Delete would appear exactly where Select all had just been clicked, and
a second click on the same spot would delete. The storage browser orders its toolbar the same way.
*Cost:* none.

### D-7

**One classification of a field's schema drives both its control and its layout (EDITOR-4, EDITOR-6).** The kind of a field (reference, uuid, text, markdown, enum, string, number, boolean,
references, files, file, list, object, const) is decided once, in a fixed order of precedence, and
both the input chosen and the label, hint and width read it.
*Why:* two separate chains of conditions, one for the input and one for the layout, come to disagree
about the same schema.
*Cost:* a new kind of field is added in one place, which every consumer must then handle.

### D-8

**Compact fields share a row; the others take the full width (EDITOR-6).** References, files,
numbers, booleans, choices, strings and UUIDs take half the width when the editor is at least 36rem
wide; text, markdown, lists, groups and multiple references or files take all of it. Fields keep the
schema's order.
*Why:* a full-width input for a two-digit number is most of what made the old editor hard to scan.
Keeping the schema's order keeps the tab order and the author's grouping.
*Cost:* a compact field followed by a wide one leaves half a row empty. The width is measured on the
editor, not the window, so the same rule holds in the New document dialog.

### D-9

**A list item that is an object is a collapsible card with a summary (EDITOR-11).** Its header
shows the position, the variant and the first non-empty text of the item.
*Why:* a list of open forms is unreadable past two items; a summary lets the author find an item
without opening each.
*Cost:* the summary is a guess at the most identifying field, and is raw text: a markdown field shows
its markup.

### D-10

**Leaving with unsaved changes uses the browser's own dialog (EDITOR-3).** The shared guard asks
with `window.confirm` for navigation inside the CMS and through `beforeunload` for leaving the page.
*Why:* the CMS's own confirmation resolves a promise, and navigation cannot wait for one. Cancelling
and re-issuing the navigation afterwards would work for links and break the back button.
*Cost:* the dialog does not look like the rest of the CMS.

### D-11

**A picker is a second tab of the ordinary browser, talking over a BroadcastChannel (PICKER-1, PICKER-2).** The storage browser and the collection listing are the same screens whether or not they
were opened to pick something; a `selectionId` in the URL turns the picker controls on.
*Why:* the browsers already list, filter and navigate; a picker that reused none of it would be a
second, weaker browser. One protocol serves both kinds of picker.
*Cost:* the picker is a separate tab, and a picker opened from a closed editor has no one to answer
it.

### D-12

**A dynamic collection lives in the directory of its database, and only adds a collection (CATALOG-1, CATALOG-2, CATALOG-6).** Its definition is the file
`.genoacms/databases/<database>/collections/<name>` of the default bucket, for a database the
configuration has. A name the configuration declares is defined there and nowhere else, and a file
of that name is ignored.
*Why:* the bucket takes the shape the configuration already has, `databases.<key>.collections`, so
where a file lives says which database serves it, with no field to forget and no default to guess.
A collection defined in one place cannot have a schema in one and a database in the other.
*Cost:* a configured collection's schema cannot be adjusted without a deploy, and moving a dynamic
collection to another database means moving its file. Each database's directory is listed at
process start.

### D-13

**A dynamic definition is signed, and verified when it is opened (CATALOG-2, CATALOG-7).** The file
is an envelope signed by a subordinate key, whose payload names the database and carries the
definition with its name. A file that does not verify keeps its name in the catalog, and opening it
fails closed with `collection/unverifiable`.
*Why:* a definition decides which collection of which database the CMS exposes, and with which
schema: the authority the signed authorization manifests and composition tree carry. Write access to the
bucket should not grant it. Binding the database and the name stops a signed file from being moved
or renamed into another meaning. Verifying on open keeps startup to one listing.
*Cost:* only core can sign, so a definition is written through the CMS, not by hand; a revoked key
leaves its definitions unverifiable until re-signed; the catalog can show a name that cannot be
opened; each open verifies a signature. The signature binds the database and the name, not a
version, so whoever can write the bucket can put back an older definition that core once signed
under the same database and name.

### D-14

**The listing is for recognising a document, not reading it (LIST-1, LIST-7, LIST-8).** Every
row is one line high. Each cell shows a short form of its value, chosen by the field's kind, the
same classification the editor uses (D-7). The lead field, the first text-like one, comes first and
names the row.
*Why:* a row's job is to be found and told apart from its neighbours; reading a value in full is the
document page's job, one click away. A row as tall as its longest value pushes every other document
off the screen, and a raw value such as `[object Object]` tells nothing. Rows of one height let the
eye run down a column.
*Cost:* long values are cut short, and seeing one whole needs a hover or opening the document. The
summary of an object is a guess at what identifies it.

### D-15

**The document service validates what it stores against the schema (DOCUMENT-8).** (RFC-0041.) Validation moves from the editor's remote commands (DOCUMENT-5) into the service, and an
update is validated as it will be stored: the stored document with the submission's fields applied.
*Why:* a second caller, the MCP tools, reaches the service without the editor; a check at each
caller is one caller away from a hole, as D-1 says of permissions. An update that sends some fields
is valid or not only together with the fields it keeps.
*Cost:* every update reads the stored document first, also for a principal with every field
writable, where the service did not read before. A validation error can name a field the principal
may not read, though not its value.

### D-16

**Absent document fields stay absent in the editor (EDITOR-5, EDITOR-7, EDITOR-8, EDITOR-11).** Controls render an empty UI state when `value === undefined` and do not emit synthetic defaults (`''`, `0`, `false`) on mount; `Const` emits its constant only when its enclosing object already exists or is explicitly created/switched by the user, never on mount inside an absent optional object. Schema `default` values and list-item seed values are applied explicitly when creating a new document or clicking `Add item` in `ArrayInput`, never when opening an existing document. Clearing a number input or an optional enum choice deletes the key from the document object.
*Why:* F-2, F-3, F-11, F-14. Writing defaults on mount erased write-only fields hidden by DOCUMENT-2 and mutated untouched documents merely by opening them; this matches `components/` COMPONENTS.D-2's absent-key rule while keeping `Add item` valid for scalar lists.
*Cost:* a user creating a document with required string, number or boolean fields that carry no schema `default` must enter or toggle them explicitly.

### D-17

**Reference fields carry their target collection in `x-reference` (CATALOG-5, EDITOR-4, DOCUMENT-8).** `reference({ type, format, collection })` emits `{ type, title: 'reference', 'x-reference': collection }` and leaves `description` free for schema documentation. Core reads `schema['x-reference']` only, with no fallback to `description`, and strips `x-reference` recursively before compiling the schema with `@exodus/schemasafe` so strict keyword checking stays enabled.
*Why:* F-7. Overloading JSON Schema `description` broke every reference field an author documented; `@exodus/schemasafe` rejects custom keywords in its default strict mode (`Keyword not supported: "x-reference"`), and turning on `allowUnusedKeywords` globally would hide schema typos.
*Cost:* breaking change to `@genoacms/contracts/schemas` and existing collection schemas written by hand with `description` as the target collection; any caller compiling a collection schema with `schemasafe` directly must strip `x-reference` or go through `validateDocument`.

### D-18

**The collection listing appends pages with `Show more` rather than numbered pages (U-12; LIST-1, LIST-9; F-8).** (RFC-0076.) Initial load reads 50 documents (`limit: 50`) and returns
the adapter's opaque `next` token; while `next` is present, `Show more` fetches the next 50 via a
remote query and appends them to the loaded rows, matching the storage browser (`storage.md` STORAGE.U-5,
STORAGE.BROWSER-15).
*Why:* the database contract (`contracts/database.md` CONTRACT.DATABASE-8, CONTRACT.DATABASE-10) provides an opaque forward
`pageToken` and no total count, because counting costs a read per document or an aggregation on
some stores. Skeleton's `Pagination` component requires a total count and jumps to page N, and
numbered pages would hide earlier rows from the selection.
*Cost:* the listing shows `<n> documents loaded` instead of a total until the last page is reached,
and `Select all` applies only to the loaded rows.

### D-19

**The database searches the fields the developer marks, and the listing says how each one matches (U-13, U-14, U-15; CATALOG-4, DOCUMENT-9, LIST-7).** (RFC-0077.)

```ts
uiSchema: {
  title: { searchable: true },
  status: { searchable: true },
  body: { showPreview: false }
}
```

*Why:* since the listing pages (D-18), a filter over the loaded rows looks like a search of the
collection and silently misses the rest (F-36). Some stores need an index for a field, or for a
combination of fields, and only the developer can create it, so the developer chooses the fields.
One input per field shows what can be searched, where a single box for all would promise a search of
everything. Most searches are for a title or a name, so the first text field leads and the rarely used
inputs stand under `More` (U-15). Databases match text differently (`contracts/database.md` CONTRACT.D-20), so each input's name
says whether the field starts with the text or contains it. A search costs reads, so a text is searched
when it is submitted, and a choice when it is picked, which is one deliberate step. In the address it survives a reload and the back button, and can be shared. A missing
index is reported with a reference, because the store's error names the project and its fields, and
the person who can create the index can read the server log.
*Cost:* a field under `More` takes one more step, and the schema's order decides which text field leads.
Nothing narrows while typing, also in a collection that fits on one page. Until the developer
marks a field, only the document id can be searched. The searched text appears in the web server's
access log. The developer has to look up the reference in the log, on their own machine too. A
combination of fields that needs an index is found out by the first search that uses it.

### D-20

**The markdown preview is a sandboxed frame (EDITOR-10).** RFC-0091.
*Why:* F-38. Whatever a document holds stays inside the frame, so its styles need not be taken away, and it still holds if the
sanitizer misses something. The CMS writes into the frame instead of loading it again on each change, which would flicker and
lose the scroll position. In a trial in Chromium on 2026-12-25, unsanitized markdown with styles, handlers and a form
reached nothing outside, except through links: one with `rel="opener"` gave its tab the CMS's window, and one in an SVG image loaded
in the frame. So the preview sets `target` and `rel` of every link itself, and takes the links of formulas away, where those two mean nothing.
*Cost:* the preview scrolls in a box of its own. The frame has the CMS's origin, so it must never be allowed to run scripts.

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-1 | 2026-10-10: collections get an architecture document of their own, written from the code as it is after the editor redesign (`d6bf7aa`, `2fc5670`). | this document |
| U-2 | 2026-10-10: the document editor is redesigned: labelled fields with a type hint, compact fields sharing a row, list items as collapsible cards, labelled pickers, a save state on the document page, and a warning before leaving unsaved changes. | D-7 to D-10; EDITOR-1 to EDITOR-12, PICKER-4 |
| U-3 | 2026-10-11: dynamic collections mirror the configuration's `databases.<key>.collections`: a definition lives in a directory of the database that serves it, and dynamic collections only add collections; a configured collection cannot be redefined. They reach collections that already exist in a database, and are not a way to create them. | D-12; CATALOG-1, CATALOG-2, CATALOG-6 |
| U-4 | 2026-10-11: a dynamic definition is signed by core with a subordinate key, bound to its database and name, as the authorization manifests are; one that does not verify is listed and refused when opened. Core signs definitions through an administration screen that a later RFC adds. Core lists the collections directories and does not create them. | D-13; CATALOG-1, CATALOG-2, CATALOG-7 |
| U-5 | 2026-10-11: the listing is redesigned for recognising documents: one line per row, the lead field first, each cell shown by its field's kind, and a filter over the documents loaded. | D-14; LIST-1, LIST-3, LIST-7, LIST-8 |
| U-6 | 2026-10-28: agents read and change documents through MCP tools (`agent-access.md` AGENT.U-12), through the document service. Their saves are last write wins, as a person's on the editor are. | D-15; DOCUMENT-8 |
| U-7 | 2026-10-28: a validation error under a field the principal may not read is not described: the message names no hidden path or keyword, only that hidden fields failed. That an update fails because of them still shows (F-32). | DOCUMENT-8 |
| U-8 | 2026-10-28: a creation is validated as it will be stored, after DOCUMENT-4 drops the fields the writer may not write, as an update is (F-33). | DOCUMENT-8 |
| U-9 | 2026-11-01: `uiSchema` is part of the contract's `CollectionReference`, so a config author's types offer it (F-6). | CATALOG-4; `contracts/database.md` CONTRACT.DATABASE-1 |
| U-10 | 2026-12-11, RFC-0058. Missing fields stay absent when the document editor mounts instead of auto-filling defaults (F-2, F-3), clearing a number or choice removes the key (F-11, F-14), `createDoc` and `updateDoc` surface validation issues (F-10), `SelectionRune` is scoped per collection (F-1), `Ctrl+S` obeys write permission (F-13), decorative Bootstrap Icons carry `aria-hidden="true"` (F-18), `integer` and nullable type unions render controls (F-4), and the dead `storageResource` string format is removed (F-21). | D-16; DOCUMENT-5, LIST-3, EDITOR-2, EDITOR-4, EDITOR-5, EDITOR-7, EDITOR-8 |
| U-11 | 2026-12-11, RFC-0058. A reference field stores its target collection in `x-reference` rather than JSON Schema `description`, as a breaking schema change in `@genoacms/contracts/schemas` (F-7). | D-17; CATALOG-5, EDITOR-4, EDITOR-6 |
| U-12 | 2026-12-21, RFC-0076. The collection listing reads 50 documents per page and appends further pages through a `Show more` button matching the storage browser (F-8; issue #42). | D-18; LIST-1, LIST-3, LIST-5, LIST-7, LIST-9 |
| U-13 | 2026-12-21, RFC-0077: the listing's filter is replaced by a search the database runs. The developer marks the searchable fields in the collection's definition, the listing shows one input for each, and the search is kept in the address. | D-19; CATALOG-4, DOCUMENT-9, LIST-7; `contracts/database.md` CONTRACT.U-23 |
| U-15 | 2026-12-22, RFC-0077: the search form leads with one search box for the first text field, a choice is a button that searches as soon as an option is picked, and the other inputs stand under `More`. A search without a match and a missing index explain themselves. The first form, all inputs side by side, was not user friendly: on a phone it took half the screen. | D-19; LIST-7 |
| U-16 | 2026-12-25: the preview of markdown is a sandboxed frame, so that authors keep their styles and nothing reaches the CMS. | D-20; EDITOR-10 |
| U-14 | 2026-12-22, RFC-0077: when the database lacks an index a search needs, the listing shows a message of its own and a reference, and the store's error stays in the server log, as `storage.md` STORAGE.D-9 and `shell.md` SHELL.D-2 decide for other failures. Agents get the same (`agent-access.md` AGENT.U-20). | D-19; LIST-7 |

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-1 | *History.* **The document selection outlives the collection it was made in.** It is one module-level instance (`database/SelectionRune.svelte.ts`) shared by every listing and never cleared on navigation. Selecting documents in one collection and opening another keeps them selected: the second listing shows Delete, and confirming it posts the first collection's ids to the second collection's delete action (DOCUMENT-7), which deletes any documents there with the same ids. | fixed, RFC-0058 (`16273916`) |
| F-2 | *History.* **A principal who may write a field but not read it erases it by saving.** The field is projected away on read (DOCUMENT-2), the editor fills the missing value with its default (EDITOR-5), and the update writes that default over the stored value, because the field is writable (DOCUMENT-3). | fixed, RFC-0058 (`16273916`) |
| F-3 | *History.* **The editor writes defaults into every document it opens (EDITOR-5).** A field missing from a stored document gets `''`, `0` or `false`, and a missing object an object of those, as soon as the editor mounts, and the next save stores it. A document saved once can no longer be told apart from one whose author entered those values. | fixed, RFC-0058 (`16273916`) |
| F-4 | *History.* **Some schemas render no control.** `type: 'integer'`, a type list such as `['string', 'null']`, and any schema matching no kind of EDITOR-4 render nothing, not even their label, and their value is kept unchanged. | fixed, RFC-0058 (`16273916`) |
| F-6 | *History.* **`uiSchema` is read but not declared.** The listing hides columns marked `uiSchema[<field>].showPreview === false` (LIST-1), but `CollectionReference` has no `uiSchema`, so the option is invisible to a config author's types and is a type error in core. | fixed, RFC-0044 (`260cf681`) |
| F-7 | *History.* **A reference field keeps its target collection in the JSON Schema `description`** (CATALOG-5). An author who documents the field with a description changes what it references. | fixed, RFC-0058 (`16273916`) |
| F-8 | *History.* **The listing reads the whole collection.** No query parameters reach the adapter (LIST-1). The select-all control's comment says the listing is paginated; it is not. | fixed, RFC-0076 (`045df46b`) |
| F-10 | *History.* **A failed validation tells nobody which field failed.** Although `validation.ts` now compiles schemasafe with `includeErrors: true` (RFC-0041), `create.remote.ts` and `update.remote.ts` still discard `error.issues` and return `errors: undefined` (DOCUMENT-5), so the page shows only "Invalid document data" and logs nothing useful. | fixed, RFC-0058 (`16273916`) |
| F-11 | *History.* **Clearing a number field stores `0` (EDITOR-7).** An empty input is read as `Number('')`. | fixed, RFC-0058 (`16273916`) |
| F-12 | *History.* **The collections page title is not a heading.** It was written as an `<hi>` element, so it had no heading role. Now `<h1>` in `routes/(admin)/collections/+page.svelte`. | fixed (`78f678ad`) |
| F-13 | *History.* **The save shortcut ignores the write permission.** Ctrl+S or ⌘+S submits an update (EDITOR-2) on a page whose Save button is hidden from the principal; the service refuses it (DOCUMENT-1), and the page reports the refusal as a failed save. | fixed, RFC-0058 (`16273916`) |
| F-14 | *History.* **A choice cannot be unset.** Once an option of an enum field is chosen, choosing it again, clearing the text or typing something else keeps it (EDITOR-8), so an optional choice cannot be returned to no value. Shown on 2026-10-10 in Chromium. | fixed, RFC-0058 (`16273916`) |
| F-15 | **A collection that exists only as a dynamic definition cannot hold documents.** The host routes a collection to a database by the names its configuration declares, so every document operation on a dynamic-only collection fails with `database/not-found`, although its definition resolves (CATALOG-2). Only a dynamic definition that shares the name of a configured collection works, by replacing its schema. Found by reading `config/src/host/routing.ts` on 2026-10-10. | fixed, RFC-0035 |
| F-16 | **The markdown preview is empty until the field is edited (EDITOR-10).** The preview is rendered on the server without DOMPurify, which needs a browser, so the server sends an empty preview, and Svelte does not repair `{@html}` content when it hydrates. Shown on 2026-10-10 in the built core in Chromium. | fixed, RFC-0035 |
| F-17 | **Dynamic collections are never listed with the GCP adapter (CATALOG-1).** Core lists the directory `.genoacms/collections` without a trailing `/`; Cloud Storage, listing with the delimiter `/`, then answers with that directory as one prefix rather than the files in it. Shown on 2026-10-10 against a real bucket. | fixed, RFC-0035 |
| F-18 | *History.* **Icons are part of accessible names.** Bootstrap Icons draw their glyph with CSS `::before`, and Chromium includes it in the accessible name, so a list item's header is announced as a private-use character followed by `#1 …`, and a catalog card as one followed by its name. Shown on 2026-10-10 in Chromium. | fixed, RFC-0058 (`16273916`) |
| F-21 | *History.* **The `storageResource` format checks nothing a storage field holds (DOCUMENT-5).** schemasafe applies formats to strings only, so the format refuses every string and accepts any object, including one without `name`; the schemas of CATALOG-5 do not use the format at all. Shown on 2026-10-10 with schemasafe. | fixed, RFC-0058 (`16273916`) |
| F-22 | **A dynamic definition can name another collection than its file (CATALOG-1, CATALOG-2).** The catalog and the route use the file name, but resolution returns the definition as stored, and every document operation, its permission check included, uses the `name` inside it. A file `foo` whose definition is named `articles` is listed as `foo` and reads and writes `articles`, configured or not, with the schema of `foo`, for a principal holding grants on both. Found by reading `database/database.server.ts` and `database/user.server.ts` on 2026-10-11. | fixed, RFC-0035 |
| F-23 | *History.* **A missing directory is created with a double slash (CATALOG-1).** `listOrCreateDirectory` hands `createDirectory` the name it listed, which ends in `/`, and the GCP and AWS adapters append `/.folderPlaceholder` to it, so `.genoacms/databases/<database>/collections//.folderPlaceholder` is written: a subdirectory with an empty name that the storage browser shows. The next listing then finds that subdirectory, so the directory counts as existing. Publications create their directories the same way. Shown on 2026-10-11 by the falsification audit of RFC-0035 with a mocked GCS bucket. | fixed, RFC-0037 |
| F-24 | *History.* **Only the first page of a directory is listed (CATALOG-1).** Neither the storage contract nor the GCP and AWS adapters page a listing, and Cloud Storage and S3 answer at most 1000 entries, so a database directory of more than 1000 definitions loses the rest from the catalog. `genoa database` lists the same way (CLI.COMMAND-10). Found by the falsification audit of RFC-0035 on 2026-10-11 by reading the code. | fixed, RFC-0037 |
| F-27 | *History.* **A key revoked by another process keeps verifying until a restart (CATALOG-7).** The key cache re-reads the registry only for a key id it does not know, or after its own process revokes a key, so a revocation published by another instance is not seen by a running one, and definitions signed with that key keep resolving there. The same holds for every signed document. Shown on 2026-10-11 by the second falsification audit of RFC-0035 with a probe of `signing/keyResolver.ts`. | fixed, RFC-0056 (`08a98222`) |
| F-28 | *History.* **A key the registry lists can be refused (CATALOG-2, CATALOG-7).** The key cache answers an unknown key id without reading the registry once its refresh budget (20 in 10 s) is spent, or for 60 s after it found the id absent; envelopes naming random key ids, which anyone who can write the bucket can place, spend the budget, and a definition signed by a key just rotated in elsewhere then fails as `collection/unverifiable`. Shown on 2026-10-11 by the second falsification audit of RFC-0035 with a probe of `signing/keyResolver.ts`. | fixed, RFC-0056 (`08a98222`) |
| F-29 | *History.* **A storage outage reads as a missing definition (CATALOG-2).** Any failure to read a dynamic definition becomes `collection/not-found`, a transient outage included, while a registry that cannot be read propagates its error. Telling the two apart needs the storage contract to distinguish a missing object. Found by the second falsification audit of RFC-0035 on 2026-10-11 by reading the code. | fixed, RFC-0037 |
| F-30 | **An update validates the key as required (DOCUMENT-8).** `updateUserDocument` leaves the key field out of the document it validates, but not out of the schema's `required`: with `required: ['id', 'name']`, every update fails with `documents/invalid: /id required`. The tests' schemas have no `required`. Found 2026-10-28 by the falsification audit of RFC-0041, with probes through the tool registry and the memory adapters. | fixed, RFC-0041 (`159aaffc`) |
| F-31 | **A creation validates a key field it is given (DOCUMENT-8).** `createUserDocument` drops the key from `required` but not from the document: `{ id: 'bad', name: 'n' }` on a schema with `id` of `format: uuid` fails with `documents/invalid: /id format`, though the store ignores the field. Found 2026-10-28 by the falsification audit of RFC-0041, with probes through the tool registry and the memory adapters. | fixed, RFC-0041 (`159aaffc`) |
| F-32 | **Validation tells a restricted writer about fields it may not read (DOCUMENT-2, DOCUMENT-8).** An update is validated with the stored hidden fields, and the error names their paths: with a `oneOf` over a hidden `isA`, an update of `name` fails or succeeds by `isA`'s value, and the message lists `/isA const`; a hidden field already invalid is named too. Found 2026-10-28 by the falsification audit of RFC-0041, with probes through the tool registry and the memory adapters. | fixed, RFC-0041 (`159aaffc`) |
| F-33 | **A restricted creation can store a document its schema refuses (DOCUMENT-4, DOCUMENT-8).** The submission is validated before DOCUMENT-4 drops the fields the writer may not write, so `{ name, isA }` by a writer of `name` alone, with `isA` required, stores `{ name }`; that writer's later updates then fail as invalid. Found 2026-10-28 by the falsification audit of RFC-0041, with probes through the tool registry and the memory adapters. | fixed, RFC-0041 (`159aaffc`) |
| F-34 | **A document deleted between an update's read and its write fails with the contract's message (DOCUMENT-3).** The adapter's `database/not-found: …` reaches the caller, not `documents/not-found: …`. Found 2026-10-28 by the falsification audit of RFC-0041, with probes through the tool registry and the memory adapters. | fixed, RFC-0041 (`159aaffc`) |
| F-35 | **A restricted update writes back every stored field (DOCUMENT-3).** It stores the whole merged record, so a hidden field changed by someone else between the read and the write is set back to the value read. The contract merges top-level fields (`contracts/database.md` CONTRACT.DATABASE-6), so sending only the writable fields would not. Found 2026-10-28 by the falsification audit of RFC-0041, with probes through the tool registry and the memory adapters. | fixed, RFC-0041 (`159aaffc`) |
| F-36 | *History.* **The filter misses documents that are not loaded.** Since the listing pages, `Filter documents` looks only at the loaded rows (LIST-7), so a document on a later page is not found, and nothing but the word `loaded` in the count says so. Found 2026-12-21 while reviewing RFC-0076. | fixed, RFC-0077 (`4010a2e2`) |
| F-37 | *History.* **A query on the document id is refused to a principal limited to some fields (DOCUMENT-9).** The document service refuses a condition on any field the principal may not read, the key field included, although every document read carries its id. Only `agent-access.md` AGENT.TOOL-19 stated the refusal, so nothing covered it for the listing. Found 2026-12-22 by reading `database/user.server.ts` for RFC-0077. | fixed, RFC-0077 (`4010a2e2`) |
| F-38 | *History.* **Whoever opens a document can find the CMS hidden, covered or restyled by its markdown, or be asked for a password by it.** Breaks nothing stated: EDITOR-10 does not say what the preview may do. The preview stands in the CMS's own page. DOMPurify's default settings keep `<style>`, `<form>` and inline styles such as `position: fixed`, and the preview is shown as soon as the document is open. No script runs. Found 2026-12-25 by reading the code and running its sanitizer. | fixed, RFC-0091 (`8c07fd36`) |

## Verification

All 38 statements name tests, each verified in full.

- **`unit`, in Node.** DOCUMENT-1 to DOCUMENT-4 are tested through the document service with only the adapter
  stubbed, DOCUMENT-5 through `createDoc` and `updateDoc` with the service stubbed and validation real,
  DOCUMENT-7 through the listing's action, CATALOG-3 and CATALOG-4 on the functions core reads definitions with,
  CATALOG-5 on `@genoacms/contracts/schemas`. CATALOG-1, CATALOG-2, CATALOG-6 and CATALOG-7 are tested on the database
  service with the storage, the key resolution and the host stubbed, and real ML-DSA-65 signatures.
  LIST-1, LIST-7 and LIST-8 on the listing's pure functions: columns, cells, filtering and the count.
- **`unit`, in Chromium.** EDITOR-4, EDITOR-5, EDITOR-7 to EDITOR-9, EDITOR-12 and PICKER-3 are tested on the mounted
  editor through Vitest browser mode, with real input events and, for PICKER-3, a real
  `BroadcastChannel` on which the test plays the picker tab.
- **`e2e`.** `packages/core/e2e/collections.test.ts` builds core with `genoa.config/e2e.ts`, serves it
  with an administrator and a principal who may only read `test`, and drives it in Chromium through
  Playwright. Fixtures are written to Firestore through the GCP adapter, not through the CMS, and
  removed afterwards, and two files are written to the root of the bucket for the files picker;
  failures are injected by answering the remote commands and form actions in the browser, never by
  breaking the server. Dynamic definitions are written to the bucket around a first start of the
  server, which creates the instance's keys: under a configured name and under a database the
  configuration lacks before it, then one signed with the instance's current subordinate key, read
  from the build's secrets file, and one unsigned; the server is then started again. It needs GCP: `GENOACMS_TEST_GCP=1`, Application Default Credentials (or
  `GOOGLE_APPLICATION_CREDENTIALS`), `GENOACMS_TEST_GCP_PROJECT` and `GENOACMS_TEST_GCP_BUCKET`,
  defaulting to `genoacms` and `genoacms-tests`; run it with
  `pnpm --filter @genoacms/core exec vitest run --mode e2e e2e`. It was first run on 2026-10-10,
  locally, against `genoacms-tests`.

A falsification audit, by an agent that did not write the code, of LIST-1, LIST-3, LIST-7 and LIST-8 for
RFC-0036, on 2026-10-11: markdown cells showed HTML entities, dropped tables and merged words across
list items and line breaks, and the filter folded case only as far as `toLowerCase`; suspected, the
filter outliving its collection, rows without columns, an unlabelled check mark and unbounded narrow
columns. Each was fixed before the code was committed. That a selection outlives the filter, and
that `true` or `item` match every row with a boolean or a count, conform and are named in the RFC's
critique.

Falsification audits, by an agent that did not write the code, of CATALOG-1, CATALOG-2, CATALOG-6, CATALOG-7,
CLI.COMMAND-10 and EDITOR-10 for RFC-0035, on 2026-10-11, twice: before signing, a definition that was not a
JSON object resolved and a missing directory was created with a double slash; after signing, a
payload with other fields verified. Each was fixed before the code was committed. Envelopes of
another type, tampered, re-typed or re-keyed envelopes, and definitions replayed under another name
or database were all refused, and no route reaches the document service for an unverifiable
definition. What remains is recorded as F-23 to F-29, and `cli.md` CLI.F-17 and CLI.F-18.

Self-checks, by the agent that wrote the tests, not falsification audits: on 2026-10-10, mutants of
the service that skip the projection, the merge or the dropping of fields (DOCUMENT-2 to DOCUMENT-4), and
mutants of the reference, file and editor components (PICKER-3, EDITOR-9), each failed a test.

Older tests that check statements without carrying their IDs:

- `packages/core/src/lib/script/authorization/fields.test.ts` (unit): the field rules behind DOCUMENT-2 to
  DOCUMENT-4, as pure functions; the statements are verified through the service instead.
- `packages/core/src/lib/script/database/collections.test.ts` (unit): schemasafe with core's formats
  against the example collections.
- *History.* `packages/core/tests/collections.spec.ts` and `tests/selection.spec.ts`, a Playwright
  suite of creating, reopening, saving, deleting and bulk-deleting documents, ran in no CI job
  (`build.md` BUILD.F-32). RFC-0045 removed them: `e2e/collections.test.ts` checks the same flows under
  LIST-1 to LIST-6, DOCUMENT-5 to DOCUMENT-7 and EDITOR-2, and `e2e/storage.test.ts` the selection of objects under
  STORAGE.BROWSER-5, STORAGE.BROWSER-10, STORAGE.BROWSER-12 and STORAGE.BROWSER-14.

The editor redesign was checked on 2026-10-10 in a throwaway Vite page rendering the editor with a
mock schema: rendering of every kind, collapsing, adding and removing items, reordering by
step-wise mouse events, the item summary, the save state, and a phone-width layout.

**S-1.** 2026-12-12, falsification audit of CATALOG-5, DOCUMENT-5, DOCUMENT-8, LIST-3, EDITOR-2, EDITOR-4 to EDITOR-8,
and EDITOR-11 as RFC-0058 changed them (`5aff13e1`), by an agent that wrote none of the code (part of
the 59-mutation RFC-0058/0059 pass: 38 killed, 5 equivalent/unreachable, 16 gaps). Found one schema
stripping defect in `stripXReference`: `dependentSchemas`, `dependencies`, and `dependentRequired`
were not treated as schema-map / data-keyword boundaries, so a user property named `x-reference`
inside them was stripped (`CATALOG-5`). Fixed in `8f3747a9` and closed the surviving unit and browser
test gaps (`user.server.test.ts`, `validationIssues.test.ts`, `Editor.browser.test.ts`).

## History

*History.* Until 2026-10-10 (`d6bf7aa`, `2fc5670`) the editor stacked every field at full width under
a `name:` label, rendered every object, nested or not, with a drag handle and a Delete menu, showed
pickers as icon-only buttons with a bare `n / ∞` counter, and the document page was titled
"Update <id> of <collection>" with an icon-only save. Dragging a list item started only when the
press landed on the grip glyph: svelte-dnd-action ignores a press whose target has a `value`, which
a `<button>` handle does.
