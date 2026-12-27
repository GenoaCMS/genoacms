---
type: architecture
title: Collections
namespace: COLLECTIONS
codes: [CATALOG, DOCUMENT, LIST, EDITOR, PICKER]
verified: ea57a18c
---

# Collections

## Overview

Collections are GenoaCMS's structured content: named sets of documents, each described by a JSON
Schema, stored by whichever database adapter the configuration routes the collection to. This
document covers what core does with them: where collection definitions come from, the
permission-checked document service, the collection listing with its selection and bulk deletion,
the document page and its schema-driven editor, and the pickers through which a document field
references storage objects or other documents.

```mermaid
flowchart LR
  config["genoa.config<br/>collections"] --> hostCollections[host.collections]
  hostCollections --> catalog["catalog (CATALOG)"]
  stored[("default bucket, signed:<br/>.genoacms/databases/&lt;db&gt;/collections/&lt;name&gt;")] --> catalog
  catalog --> service
  route[route] -->|AuthContext| service["document service (DOCUMENT)<br/>read: project fields<br/>write: merge fields<br/>create: drop fields"]
  service --> routing["host.databaseForCollection<br/>host.databaseNamed"]
  routing --> adapter[database adapter]
  click config "configuration.md"
  click hostCollections "host.md"
  click routing "host.md"
```

The screens:

```mermaid
flowchart LR
  index["/collections"] --> list["/collections/&lt;name&gt;<br/>(LIST)"]
  list --> editor["/collections/&lt;name&gt;/&lt;id&gt;<br/>(EDITOR)"]
  editor -->|"a reference field opens it<br/>in picker mode, ?selectionId"| list
  editor -->|"a file field opens it<br/>in picker mode"| browser[Storage browser]
  list & browser -.->|"what was picked, over a<br/>BroadcastChannel (PICKER)"| editor
  click browser "storage.md"
```

Out of scope, and specified elsewhere or not yet at all: the configuration format that declares
collections ([`configuration.md`](configuration.md)), how the host routes a collection to a
database provider ([`host.md`](host.md)), what each database adapter stores
([`adapter-gcp/`](adapter-gcp/README.md), [`adapter-aws/`](adapter-aws/README.md)), and the grant
model behind the permissions this document names ([`authorization.md`](authorization.md)). The storage browser, which
answers the file pickers of PICKER, is [`storage.md`](storage.md).

### Use cases

```mermaid
flowchart LR
  user[User]
  storage[Storage browser]
  subgraph core [GenoaCMS core]
    J-1([Find a document])
    J-2([Create a document])
    J-3([Edit a document])
    J-4([Delete documents])
    J-5([Reference documents or files])
  end
  user --- J-1 & J-2 & J-3 & J-4 & J-5
  J-5 --- storage
  J-3 -. includes .-> J-1
  J-5 -. extends .-> J-3
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| J-1 | Find a document | User | |
| J-2 | Create a document | User | |
| J-3 | Edit a document | User | |
| J-4 | Delete documents | User | |
| J-5 | Reference documents or files | User, Storage browser | |

### Open findings

Found on 2026-10-10 by reading the code at `2fc5670`, and not reproduced, unless the row says otherwise.

| # | Finding | State |
| :-- | :-- | :-- |
| F-5 | **`primaryKey` is declared but not used by core.** Documents are addressed by the id the adapter assigns (DOCUMENT-6). A property named like `primaryKey.key` is an ordinary editable field, although the end-to-end helper `tests/support/collections.ts`, removed by RFC-0045, said the primary key was not editable. | open |
| F-9 | **Dynamic collections are listed once, at process start (CATALOG-1).** A definition added to `.genoacms/collections/` while the CMS runs can be opened by its URL, because a definition is resolved on demand (CATALOG-2), but is missing from the catalog until a restart. A dynamic definition with the name of a configured collection replaces it on resolution, while the catalog lists the name twice. | open; the replacement and the repeated name fixed, RFC-0035 |
| F-19 | **A tall list item can hardly be dragged past its neighbour (EDITOR-11).** svelte-dnd-action places the dragged item by its centre, and while dragging it renders the item's placeholder as a new card, which is open even when the item was collapsed. An open card taller than the window must be carried past the centre of the next one, beyond the window's edge. Shown on 2026-10-10 in the built core in Chromium: a hero section 627 px tall moved only when the window was 2400 px tall. | open |
| F-20 | **Core does not exit on SIGTERM once it has used Firestore.** The Firestore client keeps the Node process alive after the server closes, so the end-to-end harness kills it after 5 s; a platform that sends SIGTERM before SIGKILL waits its whole grace period. Shown on 2026-10-10 by the end-to-end run. | open |
| F-25 | **Some definition files are not listed as files, depending on the adapter (CATALOG-1).** Every adapter hides an object whose name ends in `.folderPlaceholder`, so such a definition is never listed; the MinIO adapter lists an object named exactly `.../collections/`, the marker S3 tools create for a directory, as a file, which becomes a collection named `collections`. Found by the falsification audit of RFC-0035 on 2026-10-11 by reading the code. | open |
| F-26 | **Key order puts integer-like keys first (CATALOG-1, CATALOG-6).** Database keys are taken in JavaScript property order, so with `databases: { main, '2024' }`, `2024` is listed first and wins a name both directories hold, against the order the configuration declares them in. Found by the falsification audit of RFC-0035 on 2026-10-11 by reading the code. | open |

## Specification

### Catalog

#### COLLECTIONS.CATALOG-1 · Where collections come from

The catalog is the configured collections, in configuration order across every database
(`host.collections`), followed by the dynamic collections: one per file in the directory
`.genoacms/databases/<database>/collections/` of the default bucket, following every page of its
listing (`contracts/storage.md` CONTRACT.STORAGE-11), for each database of the configuration in key order, named by the file name, in the order the storage lists them, whether
or not its definition verifies. A name the configuration declares, or that an earlier directory
already gave, is left out. No other directory is listed, and none is created. The directories are
listed once, when the server process starts, all at once. Nothing is listed while SvelteKit
analyses the build.

- Test: `packages/core/e2e/collections.test.ts`, `packages/core/src/lib/script/database/database.server.test.ts`
- Level: unit, e2e

#### COLLECTIONS.CATALOG-2 · Resolving a definition

A configured collection's name resolves to the first configured definition of that name, and the
bucket is not read. A dynamic collection's name resolves to the definition in the file it was
listed from, read and verified each time it is resolved (CATALOG-7). When that file does not exist
(`contracts/storage.md` CONTRACT.STORAGE-16) or does not parse, or the name is neither configured nor dynamic,
resolution fails with the error `collection/not-found`; any other failure to read it propagates
unchanged. When the file parses but is not a verified definition of that database
and name, resolution fails with an error whose message starts with `collection/unverifiable`.
When the key registry cannot be read, its error propagates.

- Test: `packages/core/e2e/collections.test.ts`, `packages/core/src/lib/script/database/database.server.test.ts`
- Level: unit, e2e

#### COLLECTIONS.CATALOG-3 · The catalog a principal sees

`/collections` lists, as links to `/collections/<name>`, the names of the catalog on which the
principal holds any grant whose resource is that collection, whatever its permission.

- Test: `packages/core/src/lib/script/database/user.server.test.ts`, `packages/core/e2e/collections.test.ts`
- Level: unit, e2e

#### COLLECTIONS.CATALOG-4 · A collection definition

A definition is a `CollectionReference` of `@genoacms/contracts/database` (`contracts/database.md`
CONTRACT.DATABASE-1). Core reads `name`, `schema` and the optional `uiSchema`.

The fields of a collection are the keys of `schema.properties`, in their declared order. A schema
without `properties` has no fields.

A field is searchable when `uiSchema[<field>].searchable` is `true`. Its kind (EDITOR-4) says how:

| Kind | Searched by |
| :-- | :-- |
| `string`, `text`, `markdown` | text, as the adapter matches it (`contracts/database.md` CONTRACT.DATABASE-13) |
| `uuid`, `enum`, `number`, `boolean` | the equal value |
| any other kind, or a name that is no field of the schema | not searchable: the definition is refused |

The document id is always searchable, by the equal value, and marking the key field
(`primaryKey.key`) changes nothing. A refused definition fails with `collection/unsearchable-field:
<collection>.<field>`, naming the first such field in the order of `uiSchema`: a configured one fails `genoa build`, and
resolving any (CATALOG-2) fails with it.

- Test: `packages/core/src/lib/script/database/fields.test.ts`, `packages/core/src/lib/script/database/searchable.test.ts`, `packages/core/src/lib/script/database/database.server.test.ts`, `packages/core/src/routes/(admin)/collections/[collectionName]/utils.test.ts`
- Level: unit

#### COLLECTIONS.CATALOG-5 · Schema helpers for references and files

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

- Test: `packages/contracts/src/schemas.test.js`
- Level: unit

#### COLLECTIONS.CATALOG-6 · The database of a collection

A configured collection is read and written through the provider of the first database, in key
order, that declares it. A dynamic collection is read and written through the provider of the
database whose directory it was listed from. Any other name fails the operation with the host
error `database/not-found`, and no adapter is called.

- Test: `packages/core/src/lib/script/database/database.server.test.ts`, `packages/core/e2e/collections.test.ts`
- Level: unit, e2e

#### COLLECTIONS.CATALOG-7 · A signed dynamic definition

The file of a dynamic collection is a signed envelope of the type
`genoacms.collectionDefinition.v1`, signed by a subordinate key of the key registry, as the
authorization manifests are:

```ts
interface SignedCollectionDefinition {
  alg: string                 // the subordinate key's algorithm
  keyId: string
  type: 'genoacms.collectionDefinition.v1'
  payload: {
    database: string          // the key of the database whose directory holds the file
    definition: CollectionDefinition   // CATALOG-4; its name is the file name
  }
  signature: string           // over alg, keyId, type and payload
}
```

A definition verifies when the envelope's signature verifies against a key that the key manifest,
re-read at least every 60,000 ms and on unknown keys (`signing.md` SIGNING.VERIFY-1), lists and has not
revoked; the payload has exactly the fields `database` and `definition`; `payload.database` is the
database of the directory the file is in; and `payload.definition` is a JSON object whose `name` is
the file name. Of the definition itself only its searchable fields are checked when it is read
(CATALOG-4). Whoever signs it checks the rest.

- Test: `packages/core/src/lib/script/database/database.server.test.ts`, `packages/core/src/lib/script/signing/keyResolver.test.ts`, `packages/core/e2e/collections.test.ts`
- Level: unit, e2e

### Document service

#### COLLECTIONS.DOCUMENT-1 · Permission per operation

Each operation requires a permission on the collection's name, checked before the adapter is called,
and fails with a permission denial without calling it otherwise:

| Operation | Permission |
| :-- | :-- |
| resolving a definition, reading the collection, reading a document | `db:collection:read` |
| creating, updating a document | `db:collection:write` |
| deleting a document | `db:collection:delete` |

A grant on one collection does not satisfy a demand on another, and `write` does not imply `read`.

- Test: `packages/core/src/lib/script/database/user.server.test.ts`
- Level: unit

#### COLLECTIONS.DOCUMENT-2 · Reads return only readable fields

A document read, alone or as part of a collection, contains only the fields the principal may read:
every field when a satisfying grant names no fields or the wildcard, otherwise the union of the fields
named by every grant satisfying `db:collection:read` on the collection. A named field the document
does not have is absent.

- Test: `packages/core/src/lib/script/database/user.server.test.ts`
- Level: unit

#### COLLECTIONS.DOCUMENT-3 · Updates keep what the writer may not write

An update by a principal whose writable fields are every field stores the submission as given. Any
other update reads the stored document and writes only the writable fields of the submission, those
it has, so every other field keeps the value it holds when the write lands. An update of a document
that does not exist, or that disappears between the read and the write, fails with
`documents/not-found: <collection>/<id>`, and nothing is written.

- Test: `packages/core/src/lib/script/database/user.server.test.ts`
- Level: unit

#### COLLECTIONS.DOCUMENT-4 · Creation drops what the writer may not write

A created document contains only the fields of the submission the principal may write, or the whole
submission when every field is writable. An unwritable field is dropped, not refused.

- Test: `packages/core/src/lib/script/database/user.server.test.ts`
- Level: unit

#### COLLECTIONS.DOCUMENT-5 · Creating and updating from the editor

The editor creates a document with the remote command `createDoc({ collectionName, documentData })`
and updates one with `updateDoc({ collectionName, documentId, documentData })`. Each calls the
document service, which validates the document (DOCUMENT-8). Each returns:

| Case | Result |
| :-- | :-- |
| a missing argument | `{ status: 'fail', text: 'Invalid data format' }` |
| invalid data | `{ status: 'fail', text: 'Invalid document data', errors }`, where `errors` is `DocumentValidationError.errors` (`Array<{ instancePath, keyword }>`, with U-7 hidden-field masking) |
| created | `{ status: 'success', text: 'Document created', id }`, the new document's id |
| updated | `{ status: 'success', text: 'Document updated' }` |
| a permission denial | thrown, not returned |
| any other failure | `{ status: 'fail', text: 'Error creating document' }`, or `'Error updating document'` |

The custom string formats registered with `@exodus/schemasafe` are `reference`, `markdown`, and
`text`; the dead `storageResource` string format is removed because file fields are validated as
objects by CATALOG-5.

- Test: `packages/core/src/routes/(admin)/collections/[collectionName]/documents.remote.test.ts`, `packages/core/e2e/collections.test.ts`
- Level: unit, e2e

#### COLLECTIONS.DOCUMENT-6 · Deleting one document

The document page's form action `delete` deletes the document of the route, requiring `read` on the
collection and `delete`, and answers with a 307 redirect to the collection's listing.

- Test: `packages/core/e2e/collections.test.ts`
- Level: e2e

#### COLLECTIONS.DOCUMENT-7 · Deleting several documents

The listing's form action `delete` reads the form field `documents`, a JSON array of ids, strings or
numbers. Each id, as a string, is deleted from the collection of the route, with the check of DOCUMENT-6
for each. A missing field fails with status 400 and `{ reason: 'missing-documents' }`. The action does
not redirect.

- Test: `packages/core/src/routes/(admin)/collections/[collectionName]/page.server.test.ts`, `packages/core/e2e/collections.test.ts`
- Level: unit, e2e

#### COLLECTIONS.DOCUMENT-8 · Documents are validated against the schema

Creating and updating a document through the document service validates it against the collection's
schema with `@exodus/schemasafe`, with the formats of DOCUMENT-5, as it will be stored: a creation the
submission with only the fields the principal may write (DOCUMENT-4, U-8), an update the stored document
with each top-level field of the submission that the principal may write replacing the stored one,
of which only the writable fields are written (DOCUMENT-3). Before compiling a schema on a cache miss,
core strips the custom `x-reference` annotation keyword (`CATALOG-5`, D-17) recursively from a copy
while keeping `schemasafe` in its default strict mode and caching the compiled validator keyed by
the original schema object. Neither validates the key field, which the store assigns and owns
(`contracts/database.md` CONTRACT.DATABASE-3, CONTRACT.DATABASE-4): it is left out of the document validated and of the
schema's top-level `required`. An invalid document is not written, and the operation fails with
`documents/invalid: <errors>`, `<errors>` being `<instancePath> <keyword>` for each error, separated
by `; `, `instancePath` the JSON pointer of the failing value, `/` for the document itself. An error
under a top-level field the principal may not read is not described: all such errors are replaced by
one `hidden fields` (U-7). The permission check of DOCUMENT-1 comes first.

- Test: `packages/core/src/lib/script/database/user.server.test.ts`
- Level: unit

#### COLLECTIONS.DOCUMENT-9 · Queries name readable fields only

Reading a collection with a condition or a search term (`contracts/database.md` CONTRACT.DATABASE-8) on a field
the principal may not read (DOCUMENT-2) fails with `documents/unreadable-field: <field>`, naming the first
such field, conditions before search terms, and the adapter is not called. The key field is always
allowed, because every document read carries its id. A malformed query is refused first, as
`contracts/database.md` CONTRACT.DATABASE-8 says, whatever the principal may read.

- Test: `packages/core/src/lib/script/database/user.server.test.ts`
- Level: unit

### Listing

#### COLLECTIONS.LIST-1 · The listing

`/collections/<name>` shows the heading `Collection: <name>`, the count `<n> documents` (`1
document`) once everything is loaded or `<n> documents loaded` (`1 document loaded`) while there is
a next page (LIST-9), a header row of field names and one row per loaded document of the collection.
During a search (LIST-7) the rows and the count are of the documents that match it.
The initial load reads the first page with `limit: 50` (`contracts/database.md` CONTRACT.DATABASE-8, CONTRACT.DATABASE-10). A
field whose `uiSchema[<field>].showPreview` is `false` has no column. The lead field, the first
field with a column of kind `string`, `text` or `markdown` (EDITOR-4), has the first column, and the
other fields follow in the schema's order. A collection with no column shows a column `id` of each
document's id instead. Every row is one line high: a cell shows what LIST-8 says, cut short with an
ellipsis when it does not fit. The header and the rows share one grid, so each field name stands
over its column; a column of kind `boolean`, `number`, `list`, `references` or `files` is narrow, at
most `8rem`, and the listing scrolls sideways when the columns do not fit. While the listing
scrolls, its header row stays at the top, and each row's checkbox and first column stay at the
start. Each row links to `/collections/<name>/<id>`.

- Test: `packages/core/src/routes/(admin)/collections/[collectionName]/listing.test.ts`, `packages/core/src/routes/(admin)/collections/[collectionName]/page.server.test.ts`, `packages/core/e2e/collections.test.ts`
- Level: unit, e2e

#### COLLECTIONS.LIST-2 · The toolbar

From left to right: Confirm selection (LIST-5), Delete, Select all or Unselect all, New document.
Delete is shown only while the selection is not empty and only to a principal with `delete` on the
collection; New document only to one with `write`. Each is an icon button named by its label.

- Test: `packages/core/e2e/collections.test.ts`
- Level: e2e

#### COLLECTIONS.LIST-3 · Selecting documents

Each row has a checkbox named `Select <id>`, which toggles the document's id in the selection. A
selection with a cap (LIST-5) hides the checkboxes of unselected rows when full; a selected row can
always be deselected. Select all adds the id of every loaded row (LIST-9), and is shown while the
selection is empty; Unselect all clears it otherwise. Loading more pages (LIST-9), searching and
clearing a search (LIST-7) keep the current selection. The selection belongs to the open collection: navigating to another collection
creates a fresh empty selection and never carries ids across collections.

- Test: `packages/core/e2e/collections.test.ts`
- Level: e2e

#### COLLECTIONS.LIST-4 · Deleting the selection

Delete asks `Do you want to delete one document?`, or `Do you want to delete <n> documents?`, then
submits the selection to DOCUMENT-7 while showing `Deleting`. On success it clears the selection, reports
`Deleted` and reloads the listing; otherwise it reports `Deletion failed`.

- Test: `packages/core/e2e/collections.test.ts`
- Level: e2e

#### COLLECTIONS.LIST-5 · The listing as a picker

Opened with `?selectionId=<id>`, the listing joins the picker protocol of PICKER-2: it receives
`maxItems` as the selection's cap (`0` for none) and preselects the opener's current value. A
preselected document that has not been loaded yet (LIST-9), or that a search leaves out (LIST-7), stays selected and is included when
confirmed; Unselect all clears it. While the selection is not empty, Confirm selection sends it and
closes the tab.

- Test: `packages/core/e2e/collections.test.ts`
- Level: e2e

#### COLLECTIONS.LIST-6 · Creating a document

New document opens the dialog `New document` with the editor (EDITOR-4) for an empty document and a
`Create` button, which reads `Creating...` and is disabled while creating. On success the dialog
closes, the result's text is reported, and the page moves to the new document. On a failed result its
text is reported, or `Failed to create document`; when the request itself fails, the error's message,
or `An error occurred`.

- Test: `packages/core/e2e/collections.test.ts`
- Level: e2e

#### COLLECTIONS.LIST-7 · Searching the listing

Above the rows stands one input for each searchable field (CATALOG-4) the principal may read (DOCUMENT-2), and
one for the document id. They are arranged in this order, each place in the schema's order:

| Place | What it holds |
| :-- | :-- |
| the search box | the first text field, or the document id when no field is searched by text |
| a button for each choice | the `enum` and `boolean` fields |
| `More` | the other text fields, the `number` and `uuid` fields, then the document id unless it is in the search box. Without any of them there is no `More` |

| Searched by | the input and its name |
| :-- | :-- |
| text, `match: 'prefix'` | a text input `<field> starts with` |
| text, `match: 'contains'` | a text input `<field> contains` |
| text, `match: 'words'` | a text input `<field> has the words` |
| the equal value of an `enum` or a `boolean` | a button `<field>`, or `<field>: <option>` while the address searches it. It opens a menu of `Any` and the options, with the current one checked |
| the equal value of a `number` | a number input `<field> is`, which takes fractions |
| the equal value of a `uuid` | a text input `<field> is` |
| the document id | a text input `Document id` |

The options of an `enum` are `String(option)` for each option that is a non-empty string, a number or a
boolean, and of options with the same text only the first is offered. Those of a `boolean` are `true`
and `false`. The name of a text field that does not ignore case ends in `, case-sensitive`.
The match and the case are what the adapter's `textSearch` answers for the field
(`contracts/database.md` CONTRACT.DATABASE-13).

The search box shows its name without that ending, followed by `…`, while it is empty. While it has
the focus and searches a text field, a hint stands below it:

| Match | The hint |
| :-- | :-- |
| `prefix` | `Finds a <field> that starts with this text.` |
| `contains` | `Finds a <field> that contains this text.` |
| `words` | `Finds a <field> that has all these words.` |

`Capital letters matter.` follows when the field does not ignore case, then `Press Enter to search.`

`More` opens a panel with its labelled inputs and a `Search` button. It reads `More (<n>)` while the
address searches `<n>` of its fields.

The search is part of the address: `search.<field>=<value>` for each input filled in, the document id
under the name of the key field. The value of an input or a parameter is read so:

1. Of a repeated parameter only the first counts, also when it is empty.
2. Leading and trailing spaces are dropped, except from the value of an `enum` or a `boolean`.
3. A value that is then empty counts as absent: the input is not filled in, and the address holds no
   search on that field, whether the field can be searched or not.

The inputs show the search of the address.

| Case | Outcome |
| :-- | :-- |
| `Search` at the search box or in the panel, Enter in an input, or picking an option of a choice | the page moves to the address of all inputs filled in, wherever they stand, and the listing shows the first page of the documents that match all of them, scrolled to its top |
| that address is the current one | the first page is read again, and the browser's history gains no entry |
| `Clear <name>` in the search box, shown while it holds text | the box is emptied. When the address searches its field, the page also moves to the address of the other inputs |
| `Clear search`, shown while the address holds a search | the page moves to the address without a search, and the listing shows the whole collection |
| any of them | the address keeps its other parameters, such as `selectionId` (LIST-5), and the focus is not moved to the start of the page |
| no document matches | `No documents match this search` in place of the rows, and below it a line for each text searched |
| the address searches a field that is not searchable, that the principal may not read, or that does not exist | HTTP 400 `unsearchable-field: <field>`, the same for the three and whatever the value, and no document is read |
| a value is not what its field is searched by: no number, no offered option, or a text or number a document cannot hold (`contracts/database.md` CONTRACT.DATABASE-2) | HTTP 400 `invalid-search: <field>`, and no document is read |
| the store cannot serve the search (`contracts/database.md` CONTRACT.DATABASE-11) | the message below in place of the count and the rows; the inputs stay |

The line for a text is `<field> has to start with “<text>”`, `<field> has to contain “<text>”` or
`<field> has to have the words “<text>”`, by its match. When the field does not ignore case it goes on
with `, with the same capital letters`. It ends with a full stop.

```text
This search needs a database index
Ask a developer to create it, and give them this reference:
3f2a6c1e-…                                             [Copy reference]
```

`Copy reference` copies the reference and then reads `Copied`. When the browser refuses, the error
`Failed to copy the reference` is reported.

The reference is a new UUID, and the full error is logged under it as `shell.md` SHELL.PAGE-2 logs an
unexpected error. Nothing sent to the browser holds the store's reason.

- Test: `packages/core/src/routes/(admin)/collections/[collectionName]/search.test.ts`, `packages/core/src/routes/(admin)/collections/[collectionName]/SearchForm.browser.test.ts`, `packages/core/src/routes/(admin)/collections/[collectionName]/page.browser.test.ts`, `packages/core/src/routes/(admin)/collections/[collectionName]/page.server.test.ts`, `packages/core/src/routes/(admin)/collections/[collectionName]/listing.remote.test.ts`, `packages/core/src/lib/script/database/searchable.test.ts`, `packages/core/src/lib/script/database/user.server.test.ts`, `packages/core/e2e/collections.test.ts`
- Level: unit, e2e

#### COLLECTIONS.LIST-8 · What a cell shows

A cell shows its field's value by the field's kind (EDITOR-4):

| Kind | The cell shows |
| :-- | :-- |
| `string`, `text`, `enum`, `const` | the value as text |
| `uuid`, `reference` | the value as text, in a monospace font |
| `markdown` | the text the markdown reads as, without its syntax and with its entities decoded; its blocks, list items, table cells and line breaks separated by a space |
| `number` | the number, aligned to the end |
| `boolean` | a check mark for `true`, a muted `–` for `false` |
| `list`, `references`, `files` | the number of items, aligned to the end |
| `file` | the part of the file's `name` after its last `/` |
| `object` | `<field>: <value>` for each of its own fields that holds a string of more than spaces, a number or a boolean, in the value's order, joined by ` · ` |
| `unsupported` | a string, a number or a boolean as text |

A value that is absent, `null`, a string of nothing but spaces, of another shape than its kind
expects, or an object with nothing to show, shows a muted `—`. A cell's title is the text it shows; a count's is
`<n> item` or `<n> items`, a boolean's `true` or `false`, and an empty cell's `empty`.

- Test: `packages/core/src/routes/(admin)/collections/[collectionName]/listing.test.ts`, `packages/core/e2e/collections.test.ts`
- Level: unit, e2e

#### COLLECTIONS.LIST-9 · Showing more

While the listing has a next page (`next` from `getUserCollection`), a `Show more` button below the
rows loads the next page of the same search (LIST-7) with `limit: 50` and `pageToken: next`, and
appends its documents to those shown (D-18). A document whose id is already shown is not repeated. While loading, `Show more` is
disabled. When loading fails, the loaded rows stay, `Show more` is enabled again, and the error
`Failed to load more documents` is reported. A response that arrives after the collection was left,
the listing reloaded or another search shown is dropped. Reloading the listing (such as after a deletion, LIST-4) shows
the first page again. Reading a further page runs the same `db:collection:read` permission check
(DOCUMENT-1), field masking (DOCUMENT-2) and refusals of a search (LIST-7). A search that is not a list of
fields with text values answers HTTP 400 `invalid-search`. A permission denial answers HTTP 403 `permission-denied` and is
recorded as a denial (`activity.md` ACTIVITY.RECORD-4).

- Test: `packages/core/src/routes/(admin)/collections/[collectionName]/listing.test.ts`, `packages/core/src/routes/(admin)/collections/[collectionName]/listing.remote.test.ts`, `packages/core/src/routes/(admin)/collections/[collectionName]/search.test.ts`, `packages/core/src/routes/(admin)/collections/[collectionName]/page.browser.test.ts`, `packages/core/e2e/collections.test.ts`
- Level: unit, e2e

### Document page and editor

#### COLLECTIONS.EDITOR-1 · The document page

`/collections/<name>/<id>` has the heading `<name> / <id>`, where the name links to the listing. Its
toolbar holds Delete, for a principal with `delete`, and the save state with Save, for one with
`write`. Delete asks `This document will be deleted permanently.`, then submits DOCUMENT-6 and reports
`Document deleted`, or `Document deletion failed`. Opening the page records a `collections` activity
with the collection, the document id and the time.

- Test: `packages/core/e2e/collections.test.ts`
- Level: e2e

#### COLLECTIONS.EDITOR-2 · Saving

Save, and Ctrl+S or ⌘+S anywhere on the page when the principal holds `db:collection:write` on the
collection, submits the editor's document to `updateDoc` (DOCUMENT-5). Without `db:collection:write`,
Ctrl+S and ⌘+S do nothing. While saving runs, Save reads `Saving…` and is disabled. On success the
result's text is reported; on a failed result its text is reported (including formatted validation
`errors` when present), or `Failed to update document`; when the request itself fails, the error's
message, or `An error occurred`. The page shows `Unsaved changes` while the editor's document
differs from the saved one, compared as JSON, and `Saved` otherwise, and Save is emphasized while
there are unsaved changes. The saved document is the document loaded when the page opened, and again
after each successful save.

- Test: `packages/core/e2e/collections.test.ts`
- Level: e2e

#### COLLECTIONS.EDITOR-3 · Leaving with unsaved changes

While there are unsaved changes, navigating within the CMS asks
`You have unsaved changes. Leave this page and discard them?` and stays when declined, and leaving
the page (closing, reloading, an external link) triggers the browser's `beforeunload` prompt. After
the document is deleted, nothing is asked.

- Test: `packages/core/e2e/collections.test.ts`
- Level: e2e

#### COLLECTIONS.EDITOR-4 · The control for each field

Before matching rows, a nullable type list (`type: [T, 'null']` or `['null', T]`) is normalized to
its non-null type `T`. Each field of the schema gets the control of the first matching row:

| # | Schema | Kind | Control |
| :-- | :-- | :-- | :-- |
| 1 | `title: 'reference'` | reference | one document of `x-reference` (PCK) |
| 2 | `type: 'string'`, `format: 'uuid'` | uuid | text input and a `Generate UUID` button, which sets a random UUID |
| 3 | `type: 'string'`, `format: 'text'` | text | multi-line text area |
| 4 | `type: 'string'`, `format: 'markdown'` | markdown | code editor with a rendered preview |
| 5 | `enum` is an array | enum | searchable choice of the options (EDITOR-8) |
| 6 | `type: 'string'` | string | text input |
| 7 | `type: 'number'` or `type: 'integer'` | number | number input (EDITOR-7) |
| 8 | `type: 'boolean'` | boolean | checkbox |
| 9 | `type: 'array'`, `items.title: 'reference'` | references | documents of `items['x-reference']` (PCK) |
| 10 | `type: 'array'`, `items.title: 'storageResource'` | files | storage objects (PCK) |
| 11 | `title: 'storageResource'` | file | one storage object (PCK) |
| 12 | `type: 'array'` | list | items of `items` (EDITOR-11) |
| 13 | `type: 'object'` | object | its fields (EDITOR-12) |
| 14 | `const` is set | const | none (set only when creating, switching a variant, or first editing an absent discriminated object, EDITOR-5) |
| — | anything else | unsupported | none, and the value is left as it is |

- Test: `packages/core/src/routes/(admin)/collections/[collectionName]/Editor/Editor.browser.test.ts`, `packages/core/e2e/collections.test.ts`
- Level: unit, e2e

#### COLLECTIONS.EDITOR-5 · Defaults on mount

When opening an existing document, no control writes a value on mount: any field whose value is
`undefined` stays absent from the document object (including `const` inside an absent optional
object). Setting a field to `undefined` deletes its key from the document object. Schema `default`
values (and discriminator `const` for the initial variant) are seeded only when creating a new
document (`NewDocument`) or appending a new list item (`Add item`, EDITOR-11).

- Test: `packages/core/src/routes/(admin)/collections/[collectionName]/Editor/Editor.browser.test.ts`
- Level: unit

#### COLLECTIONS.EDITOR-6 · Labels and hints

Every field but const and unsupported is labelled with its name. A field with a single input (uuid,
text, string, number, boolean) is that input's label; any other is a group named by it. Beside the
label, a hint, whose noun is plural unless the number before it is 1 (reference hints read
`schema['x-reference']` and references read `items['x-reference']`):

| Kind | Hint |
| :-- | :-- |
| reference | `→ <collection>` |
| references | `<n> document(s) · <collection>`, or `<n> of <max> document(s) · <collection>` with `maxItems` |
| files | `<n> file(s)`, or `<n> of <max> file(s)` |
| file | `file` |
| list | `<n> item(s)`, or `<n> of <max> item(s)` |
| uuid, text, markdown, enum, number | `UUID`, `long text`, `markdown`, `choice`, `number` |
| string, boolean, object | none |

Decorative icons inside labels, list item headers, and catalog cards carry `aria-hidden="true"` so
accessible names exclude private-use icon glyphs. A nested object's fields are framed together under
its label.

- Test: `packages/core/e2e/collections.test.ts`
- Level: e2e

#### COLLECTIONS.EDITOR-7 · Numbers

A number field stores `Number` of its input when non-empty, and removes the key (`undefined`) when
cleared to `''`. `type: 'number'` uses `step="any"` (accepting decimals); `type: 'integer'` uses
`step="1"`.

- Test: `packages/core/src/routes/(admin)/collections/[collectionName]/Editor/Editor.browser.test.ts`
- Level: unit

#### COLLECTIONS.EDITOR-8 · Choices

An enum field offers `String(option)` for each option, stores the chosen option itself of its
original type (`2` for `2`, `false` for `false`), and offers a clear control while a value is set
that removes the key (`undefined`).

- Test: `packages/core/src/routes/(admin)/collections/[collectionName]/Editor/Editor.browser.test.ts`
- Level: unit

#### COLLECTIONS.EDITOR-9 · The editor's document

The editor starts from the stored document and replaces one field at a time; fields the schema does
not declare keep their stored values. Every change is reported as the whole document.

- Test: `packages/core/src/routes/(admin)/collections/[collectionName]/Editor/Editor.browser.test.ts`
- Level: unit

#### COLLECTIONS.EDITOR-10 · Markdown

A markdown field edits its source in a code editor and shows it rendered beside it, or below it when the editor is
narrower than 42rem, as soon as the page is interactive. The preview shows the HTML that COMPONENTS.TREE-3 (values in the tree)
makes of the source, and follows each change without losing its scroll position.

Nothing in the preview reaches the CMS around it. It is a frame named `Preview`:

```html
<iframe title="Preview" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox">
```

| In the preview | What happens |
| :-- | :-- |
| a style, also one that covers the screen | applies inside the frame only |
| a script, or a handler such as `onclick` | does not run |
| a form | cannot be sent |
| a link, also one in an SVG image, whatever its `target` and `rel` say | opens in a new tab, which cannot reach the frame or the CMS |
| a link in a formula (MathML) | does nothing |
| more text than fits | the frame scrolls. Beside the code editor, the frame and its label are as high as the editor, the frame at least 15rem. Below it, the frame is 15rem |

Once the page is interactive, it follows the light or dark mode of the CMS, its scrollbar included. Until then it is empty
and see-through.

- Test: `packages/core/src/lib/components/MarkdownViewer.browser.test.ts`, `packages/core/src/routes/(admin)/collections/[collectionName]/Editor/MarkdownInput.browser.test.ts`, `packages/core/e2e/collections.test.ts`
- Level: unit, e2e

#### COLLECTIONS.EDITOR-11 · Lists

A list shows its items in order, each with a drag handle named `Drag item <n> to reorder`, operable
by pointer and keyboard, and a remove button named `Remove item <n>`. Removing asks `Remove item
#<n>?`. `Add item` appends an item seeded by `seedItemValue(items)` (applying schema `default`,
discriminator `const`, or minimal empty value for scalar items `''`/`0`/`false`, `{}` for objects,
`[]` for arrays), and is disabled when the list holds `maxItems`. An empty list says `No items yet.`

An item whose schema is an object is a collapsible card, open when shown, whose header shows `#<n>`,
the value of its discriminator when the schema has one, and the first field of the item, other than
the discriminator, whose value is a non-empty string, or `Untitled`. Any other item is its control in
a row.

- Test: `packages/core/src/routes/(admin)/collections/[collectionName]/Editor/Editor.browser.test.ts`, `packages/core/e2e/collections.test.ts`
- Level: unit, e2e

#### COLLECTIONS.EDITOR-12 · Objects and variants

An object field shows the fields of its schema (EDITOR-4). A schema with `discriminator.propertyName` and
`oneOf` shows the fields of one variant, chosen with a control listing each variant by the `const` of
its discriminator property, or by its index when it has none. The variant shown is the one whose
constant equals the value's discriminator, or the first. Choosing a variant removes from the value
every field the new variant does not declare and sets the discriminator to its constant.

- Test: `packages/core/src/routes/(admin)/collections/[collectionName]/Editor/Editor.browser.test.ts`, `packages/core/e2e/collections.test.ts`
- Level: unit, e2e

### Pickers

#### COLLECTIONS.PICKER-1 · Opening a picker

A reference, references, file, or files field opens its picker in a new tab. Each `Choose from <collection>` button of a `documentReference` attribute on a composition does the same — `components.md` COMPONENTS.COMPOSITION-16 (Picking documents). Files open `/storage?selectionId=<id>` and references open `/collections/<collection>?selectionId=<id>`, where `<id>` is a random UUID of that field or button, fixed while mounted.

- Test: `packages/core/e2e/collections.test.ts`
- Level: e2e

#### COLLECTIONS.PICKER-2 · The picker protocol

The two tabs exchange messages `{ eventName, data }` on the `BroadcastChannel` named by the
`selectionId`:

```pseudo
picker  → selectionInit
opener  → selectionInitData { parameters: { maxItems }, defaultValue: current value as an array }
picker  → selectionDone     chosen items, when the user confirms
opener  → selectionKill
picker closes its tab
```

| Kind | `maxItems` |
| :-- | :-- |
| reference, file | `1` |
| references | `0` (no limit) |
| files | the schema's `maxItems`, or `0` |
| `documentReference` attribute | what `components.md` COMPONENTS.COMPOSITION-16 (Picking documents) says |

The opener closes its channel when the field unmounts.

- Test: `packages/core/src/routes/(admin)/components/compositions/[compositionName]/[nodeUid]/Editor/types/DocumentReference.browser.test.ts`, `packages/core/e2e/collections.test.ts`
- Level: unit, e2e

#### COLLECTIONS.PICKER-3 · Applying a selection

A non-empty `selectionDone` replaces the field's value: with its first item for a reference or a file,
with the whole array otherwise. An empty one changes nothing.

- Test: `packages/core/src/routes/(admin)/collections/[collectionName]/Editor/pickers.browser.test.ts`
- Level: unit

#### COLLECTIONS.PICKER-4 · Picked values

Each picked value is shown with a remove button named `Remove <title>`: a file by its name, with its
bucket and an icon of its type; a document by its id, with its collection and a link named
`Open <id>` to its page in a new tab. The picker button reads:

| Field | Empty | Not empty |
| :-- | :-- | :-- |
| files | `Choose files from storage` | `Edit selection`, and `Clear all` beside it |
| file | `Choose a file from storage` | none |
| references | `Choose from <collection>` | `Edit selection` |
| reference | `Choose from <collection>` | none |

- Test: `packages/core/e2e/collections.test.ts`
- Level: e2e

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-1 | Permissions are checked by the document service, per collection | DOCUMENT-1 | [why](collections.background.md#d-1) |
| D-2 | Field restrictions are applied after fetching and merged on write | DOCUMENT-2, DOCUMENT-3, DOCUMENT-4 | [why](collections.background.md#d-2) |
| D-3 | The catalog lists every collection the principal holds any grant on | CATALOG-3 | [why](collections.background.md#d-3) |
| D-4 | Controls a principal may not use are hidden, and the service refuses them regardless | LIST-2, EDITOR-1 | [why](collections.background.md#d-4) |
| D-5 | Bulk deletion trusts nothing about the submitted ids but that they are ids | DOCUMENT-7 | [why](collections.background.md#d-5) |
| D-6 | In the listing toolbar, Delete stands before Select all | LIST-2 | [why](collections.background.md#d-6) |
| D-7 | One classification of a field's schema drives both its control and its layout | EDITOR-4, EDITOR-6 | [why](collections.background.md#d-7) |
| D-8 | Compact fields share a row; the others take the full width | EDITOR-6 | [why](collections.background.md#d-8) |
| D-9 | A list item that is an object is a collapsible card with a summary | EDITOR-11 | [why](collections.background.md#d-9) |
| D-10 | Leaving with unsaved changes uses the browser's own dialog | EDITOR-3 | [why](collections.background.md#d-10) |
| D-11 | A picker is a second tab of the ordinary browser, talking over a BroadcastChannel | PICKER-1, PICKER-2 | [why](collections.background.md#d-11) |
| D-12 | A dynamic collection lives in the directory of its database, and only adds a collection | CATALOG-1, CATALOG-2, CATALOG-6 | [why](collections.background.md#d-12) |
| D-13 | A dynamic definition is signed, and verified when it is opened | CATALOG-2, CATALOG-7 | [why](collections.background.md#d-13) |
| D-14 | The listing is for recognising a document, not reading it | LIST-1, LIST-7, LIST-8 | [why](collections.background.md#d-14) |
| D-15 | The document service validates what it stores against the schema | DOCUMENT-8, DOCUMENT-5 | [why](collections.background.md#d-15) |
| D-16 | Absent document fields stay absent in the editor | EDITOR-5, EDITOR-7, EDITOR-8, EDITOR-11 | [why](collections.background.md#d-16) |
| D-17 | Reference fields carry their target collection in `x-reference` | CATALOG-5, EDITOR-4, DOCUMENT-8 | [why](collections.background.md#d-17) |
| D-18 | The collection listing appends pages with `Show more` rather than numbered pages | LIST-1, LIST-9, STORAGE.BROWSER-15 | [why](collections.background.md#d-18) |
| D-19 | The database searches the fields the developer marks, and the listing says how each one matches | CATALOG-4, DOCUMENT-9, LIST-7 | [why](collections.background.md#d-19) |
| D-20 | The markdown preview is a sandboxed frame | EDITOR-10 | [why](collections.background.md#d-20) |

## Scenarios

### COLLECTIONS.J-1a · A user opens a configured collection

CATALOG-1, CATALOG-3, LIST-1, LIST-8.

```mermaid
sequenceDiagram
  actor U as User
  participant P as Collection pages
  participant D as Document service
  participant A as Database adapter
  U->>P: /collections
  P-->>U: the catalog's names the principal holds a grant on (CATALOG-1, CATALOG-3)
  U->>P: /collections/<name>
  P->>D: read the collection, db:collection:read (DOCUMENT-1)
  D->>A: read through the collection's database (CATALOG-6)
  A-->>D: the documents
  D-->>P: only the readable fields (DOCUMENT-2)
  P-->>U: Collection: <name>, the count, one line per document (LIST-1, LIST-8)
```

### COLLECTIONS.J-1b · A user searches a collection

LIST-7, LIST-1, LIST-9.

```mermaid
sequenceDiagram
  actor U as User
  participant L as Listing
  participant D as Document service
  participant A as Database adapter
  L->>A: how each searchable text field is matched (CONTRACT.DATABASE-13)
  L-->>U: a search box, a button per choice, More, each saying what it searches (LIST-7)
  U->>L: title "Hel" and Enter, or an option picked
  L->>D: the first page with search.title=Hel in the address (LIST-7)
  D->>D: refuse a field the principal may not read (DOCUMENT-9)
  D->>A: getCollection(collection, { search, where, limit: 50 }) (CONTRACT.DATABASE-13)
  A-->>D: matching documents, next
  D-->>L: projected documents (DOCUMENT-2)
  L-->>U: the matches, Show more while there are others (LIST-1, LIST-9)
```

### COLLECTIONS.J-1f · A search needs an index the database lacks

LIST-7. The store refuses the query, the
listing says that an index is missing and gives a reference to copy, the search inputs stay usable, and the
server log holds the store's own error under that reference.

### COLLECTIONS.J-1e · A user pages through a long collection

LIST-1, LIST-9.

```mermaid
sequenceDiagram
  actor U as User
  participant L as Listing
  participant Q as Remote query
  participant D as Document service
  participant A as Database adapter
  U->>L: /collections/<name>
  L->>D: read first page, limit 50 (LIST-1, DOCUMENT-1)
  D->>A: getCollection(collection, { limit: 50 })
  A-->>D: 50 documents, next token
  D-->>L: projected documents, next (DOCUMENT-2)
  L-->>U: 50 documents loaded, Show more (LIST-1, LIST-9)
  U->>L: Show more
  L->>Q: nextPage({ collectionName, pageToken: next }) (LIST-9)
  Q->>D: getUserCollection with limit 50 and pageToken (DOCUMENT-1, DOCUMENT-2)
  D->>A: getCollection(collection, { limit: 50, pageToken })
  A-->>D: remaining documents, no next
  D-->>Q: projected documents
  Q-->>L: appended without duplicates (LIST-9)
  L-->>U: <n> documents, Show more hidden (LIST-1, LIST-9)
```

### COLLECTIONS.J-1c · A signed dynamic collection opens

CATALOG-1, CATALOG-2, CATALOG-6, CATALOG-7.

```mermaid
sequenceDiagram
  participant C as Catalog
  participant S as Default bucket
  participant K as Key registry
  participant A as Database adapter
  C->>S: list .genoacms/databases/<db>/collections/, at start (CATALOG-1)
  S-->>C: one file per dynamic collection
  Note over C: a user opens one
  C->>S: read the file (CATALOG-2)
  C->>K: verify its envelope (CATALOG-7)
  K-->>C: a key listed and not revoked
  C->>A: read through the database of its directory (CATALOG-6)
```

### COLLECTIONS.J-1d · A definition does not resolve

CATALOG-2, CATALOG-7. An unsigned file fails with
`collection/unverifiable`, and a name neither configured nor dynamic with `collection/not-found`.

### COLLECTIONS.J-2a · A user creates a document

LIST-2, LIST-6, DOCUMENT-5.

```mermaid
sequenceDiagram
  actor U as User
  participant L as Listing
  participant D as Document service
  U->>L: New document, shown with db:collection:write (LIST-2)
  L-->>U: the dialog New document with the editor (LIST-6)
  U->>L: Create
  L->>D: createDoc (DOCUMENT-5)
  D->>D: drop unwritable fields, validate (DOCUMENT-4, DOCUMENT-8)
  D-->>L: success, Document created, id (DOCUMENT-5)
  L-->>U: the dialog closes, the page moves to the new document (LIST-6)
```

### COLLECTIONS.J-2b · Creating fails

LIST-6. A failed result reports its text, or `Failed to create document`,
and a failed request the error's message, or `An error occurred`.

### COLLECTIONS.J-3a · A user edits and saves a document

EDITOR-1, EDITOR-4, EDITOR-6, EDITOR-10, EDITOR-2, DOCUMENT-5.

```mermaid
sequenceDiagram
  actor U as User
  participant E as Document page
  participant D as Document service
  U->>E: /collections/<name>/<id>
  E-->>U: <name> / <id>, Delete and Save as the grants allow, the visit recorded (EDITOR-1)
  E-->>U: a labelled control per field, markdown rendered (EDITOR-4, EDITOR-6, EDITOR-10)
  U->>E: change a field
  E-->>U: Unsaved changes (EDITOR-2)
  U->>E: Ctrl+S
  E->>D: updateDoc (DOCUMENT-5)
  D->>D: merge the writable fields, validate (DOCUMENT-3, DOCUMENT-8)
  D-->>E: success, Document updated (DOCUMENT-5)
  E-->>U: Saved (EDITOR-2)
```

### COLLECTIONS.J-3b · A user leaves with unsaved changes

EDITOR-3. A navigation within the CMS asks first and
stays when declined; leaving the page triggers the browser's `beforeunload` prompt.

### COLLECTIONS.J-3c · A user edits a list of variants

EDITOR-11, EDITOR-12. Items are cards of position, variant and
summary, reordered by their handles; choosing another variant keeps only its fields and sets the
discriminator.

### COLLECTIONS.J-3d · Saving fails

EDITOR-2. A failed result reports its text, or `Failed to update document`, and
a failed request the error's message, or `An error occurred`.

### COLLECTIONS.J-4a · A user deletes the selection from the listing

LIST-2, LIST-3, LIST-4, DOCUMENT-7.

```mermaid
sequenceDiagram
  actor U as User
  participant L as Listing
  participant D as Document service
  U->>L: select rows (LIST-3)
  L-->>U: Delete, with db:collection:delete (LIST-2)
  U->>L: Delete
  L-->>U: Do you want to delete 2 documents? (LIST-4)
  U->>L: confirm
  L->>D: action delete, documents (DOCUMENT-7)
  D-->>L: each deleted
  L-->>U: Deleted, the selection cleared, the listing reloaded (LIST-4)
```

### COLLECTIONS.J-4b · A user deletes the document open

EDITOR-1, DOCUMENT-6, EDITOR-3. After the confirmation, the page's
action deletes it and redirects, 307, to the listing, and nothing asks about unsaved changes.

### COLLECTIONS.J-4c · A deletion fails

LIST-4, EDITOR-1. The listing reports `Deletion failed`, the document page
`Document deletion failed`, and the documents stay.

### COLLECTIONS.J-5a · A user picks references in a second tab

PICKER-1, PICKER-2, LIST-5, PICKER-3, PICKER-4.

```mermaid
sequenceDiagram
  actor U as User
  participant F as References field
  participant L as Listing as a picker
  U->>F: Choose from <collection> (PICKER-4)
  F->>L: open /collections/<collection>?selectionId=<id> (PICKER-1)
  L->>F: selectionInit (PICKER-2)
  F-->>L: selectionInitData, maxItems and the current value (PICKER-2)
  L-->>U: the current value preselected (LIST-5)
  U->>L: select, Confirm selection
  L->>F: selectionDone (PICKER-2)
  F-->>L: selectionKill, and the tab closes (PICKER-2)
  F-->>U: the field holds the selection, each with Remove and Open (PICKER-3, PICKER-4)
```

### COLLECTIONS.J-5b · A user picks files

PICKER-1, PICKER-2, PICKER-4. The field opens `/storage?selectionId=<id>`,
which answers as `storage.md` STORAGE.J-3a says; the files picked show by name and bucket, with `Edit
selection` and `Clear all`.

### COLLECTIONS.J-5c · The field is gone before the picker confirms

PICKER-2. The opener's channel is closed, so
`selectionDone` is not answered, and the picker stays open.
