---
type: rfc
number: 41
title: Agent tools for documents and objects, with documents validated by the service
status: auditing
commits: [4f67bbf9, 159aaffc]
depends: [39, 40, 42]
architecture: [architecture/agent-access.md, architecture/collections.md, architecture/storage.md]
changes: [AGENT.TOOL-18 added, AGENT.TOOL-19 added, AGENT.TOOL-20 added, AGENT.TOOL-21 added, AGENT.TOOL-22 added, AGENT.TOOL-23 added, AGENT.TOOL-24 added, AGENT.TOOL-25 added, AGENT.TOOL-26 added, AGENT.TOOL-27 added, AGENT.TOOL-28 added, AGENT.TOOL-29 added, COLLECTIONS.DOCUMENT-8 added, STORAGE.BUCKET-7 added, COLLECTIONS.DOCUMENT-3 compatible, COLLECTIONS.DOCUMENT-5 breaking, STORAGE.BUCKET-5 breaking, AGENT.TOOL-1 editorial]
commit-subject: "feat(core): agent tools for documents and objects, with documents validated by the service (RFC-0041)"
---

# RFC-0041: Agent tools for documents and objects, with documents validated by the service

## Summary

Agents build components and pages through MCP (RFC-0039). The author wants them to fill
collections and buckets too (`agent-access.md` AGENT.U-12 to AGENT.U-15). This RFC:

1. Moves schema validation from the editor's remote commands into the document service, and
   validates an update as it will be stored (COLLECTIONS.DOCUMENT-8; `collections.md` COLLECTIONS.D-15). The editor answers as
   before (COLLECTIONS.DOCUMENT-5), except that an update is now checked together with the fields it keeps.
2. Makes an update of a missing document fail with `documents/not-found` (COLLECTIONS.DOCUMENT-3).
3. Adds signing one object's URL to the storage user layer (STORAGE.BUCKET-7).
4. Adds 16 tools: seven over collections and documents (AGENT.TOOL-18 to AGENT.TOOL-23), listing documents a page
   at a time through the database contract of RFC-0042, and nine over buckets,
   directories and objects (AGENT.TOOL-24 to AGENT.TOOL-28), with their permissions (AGENT.TOOL-29).
5. Documents the tools on the documentation site.

Document saves stay unconditional (AGENT.U-13); uploads are inline and at most 4 MiB (AGENT.U-14).

**Amended after its falsification audit** (`agent-access.md` AGENT.S-1; COLLECTIONS.U-7, COLLECTIONS.U-8, AGENT.U-16): the key neither
required nor validated on update and create (COLLECTIONS.F-30, COLLECTIONS.F-31); errors under hidden fields not described
(COLLECTIONS.F-32); creations validated as stored (COLLECTIONS.F-33); the contract's not-found answered as the service's
(COLLECTIONS.F-34); restricted updates writing only the writable fields (COLLECTIONS.F-35); the bare `.genoacms` protected
(STORAGE.F-13); moves refusing an existing destination unless told to replace it, and never into themselves
(AGENT.F-2); the root refused by `create_directory` (AGENT.F-3); base64 strictness stated (AGENT.F-4).

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/core/src/lib/script/database/errors.ts` | new: `DocumentValidationError`, `DocumentNotFoundError` |
| `packages/core/src/lib/script/database/validation.ts` | new: `validateDocument` |
| `packages/core/src/lib/script/database/user.server.ts` | COLLECTIONS.DOCUMENT-8 in `createUserDocument` and `updateUserDocument`; COLLECTIONS.DOCUMENT-3's not-found; AGENT.TOOL-19's unreadable fields in `getUserCollection` |
| `packages/core/src/lib/script/database/user.server.test.ts` | the COLLECTIONS.DOCUMENT-3 and COLLECTIONS.DOCUMENT-8 tests of §Tests; the format checks moved from `documents.remote.test.ts` (COLLECTIONS.DOCUMENT-5, COLLECTIONS.DOCUMENT-8); the existing COLLECTIONS.DOCUMENT-3 tests of an unrestricted update not reading first, and of an update with nothing stored, changed to the read-first and not-found behavior of COLLECTIONS.DOCUMENT-3 and COLLECTIONS.DOCUMENT-8; its article fixture given a collection with a schema, and the COLLECTIONS.DOCUMENT-1 write test expecting the read |
| `packages/core/src/routes/(admin)/collections/[collectionName]/create.remote.ts`, `[documentId]/update.remote.ts` | validation removed; `DocumentValidationError` answered as invalid data |
| `packages/core/src/routes/(admin)/collections/[collectionName]/documents.remote.test.ts` | the two "schema rejects" tests changed as §Tests says; its format checks move to `user.server.test.ts`, where the validation now is |
| `packages/core/evidence/permissionMatrix.ts`, `permissionMatrix.test.ts` | `getUserSignedURL` in the matrix of operations, its read roles and its mock; the document reference given a schema, now that an update validates |
| `packages/core/src/lib/script/storage/storage.server.ts` | exports `getSignedURL` of the providers, as it exports the other operations |
| `packages/core/src/lib/script/storage/user.server.ts` | `getUserSignedURL` |
| `packages/core/src/lib/script/storage/user.server.test.ts` | the STORAGE.BUCKET-7 tests |
| `packages/core/src/lib/script/mcp/tools/collections.server.ts` | new: AGENT.TOOL-18 to AGENT.TOOL-23 |
| `packages/core/src/lib/script/mcp/tools/storage.server.ts` | new: AGENT.TOOL-24 to AGENT.TOOL-28 |
| `packages/core/src/lib/script/mcp/tools/storageNames.ts` | new, pure: the object names and directory paths of the storage tools |
| `packages/core/src/lib/script/mcp/tools/registry.server.ts` | the 16 tools, after the 18 of RFC-0039 |
| `packages/core/src/lib/script/mcp/protocol.ts` | `DocumentValidationError`, `DocumentNotFoundError` among the refusal classes |
| `packages/core/src/lib/script/mcp/tools/collections.test.ts` | new: AGENT.TOOL-18 to AGENT.TOOL-23, AGENT.TOOL-29 |
| `packages/core/src/lib/script/mcp/tools/storage.test.ts` | new: AGENT.TOOL-24 to AGENT.TOOL-29 |
| `packages/core/src/lib/script/mcp/tools/storageNames.test.ts` | new: the names of the storage tools |
| `packages/core/src/lib/script/mcp/protocol.test.ts` | the expected tool list gains the 16 names |
| `packages/core/src/lib/script/testing/memoryDatabase.ts` | new: an in-memory database adapter for tests, to the database contract |
| `packages/docs/src/routes/reference/mcp/+page.md` | the 16 tools |
| `.changeset/agent-collections-storage.md` | new: `'@genoacms/core': minor` |
| `docs/architecture/agent-access.md`, `collections.md`, `storage.md`, `docs/README.md` | the statements current, after the code (§Steps) |

**Amended by the audit:** `database/user.server.ts`, `validation.ts`, `user.server.test.ts`, whose
three existing tests that change (§Existing tests that change);
`storage/user.server.ts`, `user.server.test.ts`; `mcp/tools/storage.server.ts`, `registry.server.ts`,
`storage.test.ts`; the MCP reference page (`overwrite` on the moves); `.changeset/agent-tools-audit.md`
(`@genoacms/core`, minor).

## Specification

### Added

The statements AGENT.TOOL-18 to AGENT.TOOL-29 of `agent-access.md`, COLLECTIONS.DOCUMENT-8 of `collections.md` and STORAGE.BUCKET-7 of
`storage.md`, as the architecture documents state them at the commit of this RFC.

### Changed

**COLLECTIONS.DOCUMENT-3** (compatible): its last sentence, *When no document is stored, only the writable fields of
the submission are stored.*, becomes:

> An update of a document that does not exist fails with `documents/not-found: <collection>/<id>`,
> and nothing is written.

Both adapters already failed such an update with a raw error (`adapter-gcp/database.md` GCP.DATABASE-7,
`adapter-aws/database.md` AWS.DATABASE-7); it is now typed and named.

**COLLECTIONS.DOCUMENT-5** (breaking): its first paragraph becomes:

> The editor creates a document with the remote command `createDoc({ collectionName, documentData })`
> and updates one with `updateDoc({ collectionName, documentId, documentData })`. Each calls the
> document service, which validates the document (COLLECTIONS.DOCUMENT-8). Each returns:

and the row *invalid data* reads *the service refuses the document as invalid (COLLECTIONS.DOCUMENT-8)*. The table is
otherwise unchanged. Breaking because an update is now validated with the stored fields it keeps: a
document stored with a field its schema refuses, such as one `additionalProperties: false` no longer
allows, can no longer be saved from the editor until the field is valid.

**AGENT.TOOL-1** (editorial): *Every read tool returns* becomes *Every read tool of components and pages
returns*, and *Every tool that changes one of them* is unchanged.

**STORAGE.BUCKET-5** (breaking, by the amendment): *when its name or its destination starts with `.genoacms/`*
becomes *when its name or its destination is `.genoacms` or starts with `.genoacms/`*.

**COLLECTIONS.DOCUMENT-3**, by the amendment: its second sentence becomes *Any other update reads the stored document
and writes only the writable fields of the submission, those it has, so every other field keeps the
value it holds when the write lands.*, and `documents/not-found` is also the answer when the document
disappears between the read and the write.

### Core

`packages/core/src/lib/script/database/errors.ts`:

```ts
class DocumentValidationError extends Error {
  readonly errors: Array<{ instancePath: string, keyword: string }>
  constructor (errors: Array<{ instancePath: string, keyword: string }>)
  // message: 'documents/invalid: ' + errors.map(e => `${e.instancePath || '/'} ${e.keyword}`).join('; ')
}
class DocumentNotFoundError extends Error {
  constructor (collection: string, id: string)
  // message: `documents/not-found: ${collection}/${id}`
}
export { DocumentValidationError, DocumentNotFoundError }
```

`schemasafe` reports `instanceLocation` as a JSON pointer prefixed with `#` (`#/name`); the
`instancePath` above is it without the `#`, and `/` when that leaves it empty.

`packages/core/src/lib/script/database/validation.ts`:

```ts
/** COLLECTIONS.DOCUMENT-8: throws DocumentValidationError when the document does not match the schema. */
function validateDocument (schema: JsonSchema, document: unknown): void
```

It builds the validator with `validator(schema, { formats, includeErrors: true, allErrors: true })`,
`formats` from `./validators`. Validators MAY be cached per schema object.

`packages/core/src/lib/script/database/user.server.ts`:

- `createUserDocument`: after `requireWrite`, `validateDocument(withoutRequiredKey(reference),
  withoutKey(document))`, where `withoutRequiredKey` returns the schema with `primaryKey.key` removed
  from its top-level `required`, and `withoutKey` the document without that field; then as today.
- `getUserCollection(ctx, reference, params)`: after `requireRead`, when `readable(ctx, name)` is not
  `'*'`, a condition of `params.where` on a field outside it throws
  `new Error('documents/unreadable-field: ' + field)` before the adapter is called.
- `updateUserDocument`: after `requireWrite`, read `current = await getDocument(reference)`; when it
  is `undefined`, throw `new DocumentNotFoundError(reference.collection.name, reference.id)`. The
  document to store is `{ ...current.data, ...document }` when every field is writable, otherwise
  `mergeDocument(current.data, document, fields)`; `validateDocument(withoutRequiredKey(collection),
  withoutKey(stored))`, since a read carries the key field (CONTRACT.DATABASE-3) and the store's IDs need not
  match the schema's format for it; then write: `updateDocument(reference, document)` when every field is writable (the
  adapter merges), `updateDocument(reference, stored)` otherwise, as today.

`create.remote.ts`, `update.remote.ts`: the `validator` import and the validation are removed. In
the `catch`, before the generic failure, `if (error instanceof DocumentValidationError) return {
status: 'fail', text: 'Invalid document data', errors: undefined }`. A `PermissionDeniedError` is
still thrown.

`packages/core/src/lib/script/storage/user.server.ts`:

```ts
/** STORAGE.BUCKET-7 */
const getUserSignedURL = async (ctx: AuthContext, reference: ObjectReference): Promise<{ url: string, expiresAt: Date }>
```

It requires `storage:bucket:read` on `reference.bucket` (as `listUserDirectory` does), then calls
`getSignedURL(reference, expiresAt)` of the storage service with `expiresAt = new Date(Date.now() +
3_600_000)`.

### MCP

`packages/core/src/lib/script/mcp/tools/storageNames.ts`, pure:

```ts
/** Throws StorageToolError('storage/invalid-name', `storage/invalid-name: ${name}`) unless name is an object name of AGENT.TOOL-24's group. */
function requireObjectName (name: string): void
/** The same for a directory path: '' or an object name followed by '/'. */
function requireDirectoryPath (path: string): void
/** The same, refusing '' too (AGENT.TOOL-28's move and delete). */
function requireSubdirectoryPath (path: string): void
class StorageToolError extends Error { constructor (code: string, message: string) }
```

An object name: non-empty, not ending with `/`, and `name.split('/')` has no `''`, `.` or `..`.

`packages/core/src/lib/script/mcp/tools/collections.server.ts`, each `(ctx: AuthContext, args:
Record<string, unknown>) => Promise<unknown>`, as `pages.server.ts`:

| Function | Does |
| :-- | :-- |
| `listCollections` | `getUserCollectionReferences(ctx).map(name => ({ name }))` |
| `getCollection` | `getUserCollectionReference(ctx, collection)`, through a helper `referenceOf(ctx, collection)` the other tools share; an `Error` whose message is exactly `collection/not-found` is rethrown as `new Error('collection/not-found: ' + collection)`; returns `{ name, primaryKey, schema }` |
| `listDocuments` | the reference as `getCollection`; `getUserCollection(ctx, reference, { where, limit: limit ?? 50, pageToken })`; returns `{ documents: page.documents.map(s => ({ id: s.reference.id, data: s.data })), next }`, `next` omitted when absent |
| `getDocument` | `getUserDocument(ctx, { collection: reference, id })`; `undefined` throws `DocumentNotFoundError`; returns `{ id, data }` |
| `createDocument` | `createUserDocument(ctx, reference, data)`; returns `{ id: snapshot.reference.id }` |
| `updateDocument` | `updateUserDocument(ctx, { collection: reference, id }, data)`; returns `{ id }` |
| `deleteDocument` | as COLLECTIONS.DOCUMENT-6: `getUserCollectionReference` (read), then `deleteUserDocument`; returns `{}` |

`packages/core/src/lib/script/mcp/tools/storage.server.ts`:

| Function | Does |
| :-- | :-- |
| `listBuckets` | `getUserBucketReferences(ctx).map(({ name }) => ({ name }))`, as STORAGE.BUCKET-1 |
| `listDirectory` | `requireDirectoryPath(path ?? '')`; `listUserDirectory(ctx, { bucket, name: path }, { pageToken, limit })`; returns `{ files: files.map(f => ({ name: f.name, size: f.size, lastModified: f.lastModified.toISOString() })), directories: directories.map(d => d.name), next }` with `next` omitted when absent |
| `getObject` | `requireObjectName`; `getUserSignedURL`; returns `{ url, expiresAt: expiresAt.toISOString() }` |
| `uploadObject` | `requireObjectName`; decode (below); `uploadUserObject(ctx, ref, bytes, overwrite === true ? {} : { ifAbsent: true })`; a `PreconditionFailedError` becomes `StorageToolError('storage/exists', 'storage/exists: <bucket>/<name>')`; returns `{ name }` |
| `moveObject` | `requireObjectName` on both; `moveUserObject(ctx, ref, destination)`; returns `{}` |
| `deleteObject` | `requireObjectName`; `deleteUserObject`; returns `{}` |
| `createDirectory` | `requireDirectoryPath`; `createUserDirectory`; returns `{}` |
| `moveDirectory` | `requireSubdirectoryPath` on `path`, `requireDirectoryPath` on `destination`; `moveUserDirectory`; returns `{}` |
| `deleteDirectory` | `requireSubdirectoryPath`; `deleteUserDirectory`; returns `{}` |

Decoding for `uploadObject`: `encoding` absent or `utf8` gives `Buffer.from(content, 'utf8')`.
`base64` requires `content` to match `/^[A-Za-z0-9+/]*={0,2}$/` with a length divisible by 4, else
`storage/invalid-content: <name> is not base64`, then `Buffer.from(content, 'base64')`. A buffer
longer than `4_194_304` fails with `storage/too-large: <length> bytes exceed 4194304`. Checks run in
this order: name, content, size; then the upload.

`registry.server.ts`, appended in this order, with these input schemas (`object(...)` as today;
`identifier` for every name except `path` and `destination` of directories, which are `text`, since
`''` is the root):

| Tool | Description | Properties (required in bold) |
| :-- | :-- | :-- |
| `list_collections` | Lists the collections you hold a grant on. | — |
| `get_collection` | Reads a collection's schema and primary key. | **collection** |
| `list_documents` | Lists one page of a collection's documents, filtered by conditions on top-level fields; pass next back as pageToken. | **collection**, where (array of `{ field, operator: ==, !=, <, <=, >, >=, value: string, number, boolean or null }`), limit (integer 1–200), pageToken |
| `get_document` | Reads a document. | **collection**, **id** |
| `create_document` | Creates a document, validated against the schema. | **collection**, **data** (object) |
| `update_document` | Sets the given top-level fields of a document; the later save wins. | **collection**, **id**, **data** (object) |
| `delete_document` | Deletes a document. | **collection**, **id** |
| `list_buckets` | Lists the buckets you hold a grant on. | — |
| `list_directory` | Lists one page of a directory. | **bucket**, path, pageToken, limit (integer ≥ 1) |
| `get_object` | Returns a signed URL to fetch an object's contents from, valid for an hour. | **bucket**, **name** |
| `upload_object` | Stores an object of at most 4 MiB, as UTF-8 text or base64; refuses to replace one unless overwrite is true. | **bucket**, **name**, **content** (string), encoding (`utf8`, `base64`), overwrite (boolean) |
| `move_object` | Moves an object within its bucket. | **bucket**, **name**, **destination** |
| `delete_object` | Deletes an object. | **bucket**, **name** |
| `create_directory` | Creates a directory. | **bucket**, **path** |
| `move_directory` | Moves everything under a directory. | **bucket**, **path**, **destination** |
| `delete_directory` | Deletes everything under a directory. | **bucket**, **path** |

The doc comment of `toolRegistry` becomes *The 34 tools of AGENT.TOOL-2 to AGENT.TOOL-15 and AGENT.TOOL-18 to AGENT.TOOL-28,
in that order.*

`protocol.ts`: `REFUSAL_CLASSES` gains `DocumentValidationError` and `DocumentNotFoundError`. The
other new errors have coded messages, which are refusals already.

`testing/memoryDatabase.ts`: a database `Adapter` to `contracts/database.md`, over a `Map` per
collection name, built on `checkQuery`, `checkValues` and `matches` of
`@genoacms/contracts/database/query` (RFC-0042), ordering by ID; with `memoryDatabase.clear()`,
`memoryDatabase.set(collection, id, data)` and `memoryDatabase.get(collection, id)`. Tests mock
`$lib/script/database/providers.server` so that `adapterForCollection` returns it.

### Amended by the audit

COLLECTIONS.DOCUMENT-8, AGENT.TOOL-26, AGENT.TOOL-27 and AGENT.TOOL-28 hold the text of the architecture documents at the commit of this
amendment (COLLECTIONS.U-7, COLLECTIONS.U-8, AGENT.U-16). The code:

- `validateDocument` takes a third argument, the readable fields, and builds COLLECTIONS.DOCUMENT-8's message,
  replacing the errors whose `instancePath` starts with `/<field>` for an unreadable `field` by one
  `hidden fields`. `withoutRequiredKey` and `withoutKey` apply to creations and updates alike.
- A creation validates `writableDocument(document, writable)`. A restricted update validates the
  merged document and calls `updateDocument(reference, writableDocument(document, fields))`; an
  unrestricted one sends the submission as before. A `DocumentNotFoundError` of the adapter
  (`isDocumentNotFound`) becomes the service's.
- `isInternalState` also holds for the name `.genoacms`.
- `move_object` and `move_directory` take `overwrite` (boolean). Without it, `move_object` looks for
  the destination in `listUserDirectory` of its parent and `move_directory` lists the destination with
  `limit: 1`; anything found refuses the move. `move_directory` refuses a `destination` starting with
  `path`; `create_directory` refuses `''` with `requireSubdirectoryPath`.

## Non-goals

- Uploads over 4 MiB, a signed upload URL, and content types (AGENT.U-14).
- Removing a field from a document; conditional document saves (AGENT.U-13).
- Creating or signing collection definitions.
- Caller-chosen order of documents (`contracts/database.md` CONTRACT.D-12).
- Agent-only rules for `.genoacms/` (STORAGE.U-7).
- End-to-end tests of the new tools.

## Tests

All at level `unit` (vitest, project `node`). The tests are written first, marked `it.fails`, by a
session that has not seen the implementation (WORKFLOW §8.2). Tools are called through
`useTool` / `callTool` of `testing/mcp.ts`; storage is the memory storage of
`testing/memoryStorage.ts`; the database is `testing/memoryDatabase.ts` with the collection `test`
of `genoa.config/collections.js`. `agent` is a principal with the permissions a case names.

`packages/core/src/lib/script/database/user.server.test.ts` (database service stubbed, as today):

| Title | Given / when / then |
| :-- | :-- |
| `COLLECTIONS.DOCUMENT-8: a creation the schema refuses is not written` | Given `test` and `{ id: 'not-a-uuid' }` (`format: uuid`); when created by a writer; then it fails with a message starting `documents/invalid: /id format` and `createDocument` was not called. |
| `COLLECTIONS.DOCUMENT-8: an update is validated with the stored fields it keeps` | Given a stored document `{ name: 'a', isA: 'yes' }` and the submission `{ name: 'b' }`; when updated by an unrestricted writer; then it fails with `documents/invalid: /isA type` and `updateDocument` was not called. |
| `COLLECTIONS.DOCUMENT-8: a restricted writer's update is validated as stored, without the fields it may not write` | Given a writer restricted to `name`, a stored valid document, and the submission `{ name: 'b', isA: 'yes' }`; when updated; then it succeeds and `updateDocument` received `{ name: 'b' }` alone (COLLECTIONS.F-35), the update having been validated on the stored document with `name: 'b'`. |
| `COLLECTIONS.DOCUMENT-8: the permission is checked before validation` | Given a principal without `db:collection:write` and an invalid submission; when created; then it fails with `PermissionDeniedError`. |
| `COLLECTIONS.DOCUMENT-3: an update of a missing document fails as not found and writes nothing` | Given no stored document `x`; when updated; then it fails with `documents/not-found: test/x` and `updateDocument` was not called. |

`packages/core/src/routes/(admin)/collections/[collectionName]/documents.remote.test.ts`: the two
tests `COLLECTIONS.DOCUMENT-5: data the schema rejects answers Invalid document data, without errors, and stores
nothing` keep their titles and assertions about the answer; their *given* becomes a service that
throws `DocumentValidationError` from `createUserDocument` / `updateUserDocument`.

`packages/core/src/lib/script/storage/user.server.test.ts`:

| Title | Given / when / then |
| :-- | :-- |
| `STORAGE.BUCKET-7: one object's URL is signed for an hour on read` | Given a principal with `storage:bucket:read` on `media` and the clock at T; when signing `media/a.png`; then the storage service's `getSignedURL` got that reference and T + 1 h, and the result is `{ url, expiresAt: T + 1 h }`. |
| `STORAGE.BUCKET-7: signing without read is denied and signs nothing` | Given a principal with only `storage:bucket:write`; when signing; then `PermissionDeniedError`, and `getSignedURL` was not called. |

`packages/core/src/lib/script/mcp/tools/collections.test.ts`:

| Title | Given / when / then |
| :-- | :-- |
| `AGENT.TOOL-18: collections are listed from the catalog, and one is read with its schema` | Given an agent with `db:collection:read` on `test`; when `list_collections` and `get_collection({ collection: 'test' })`; then `[{ name: 'test' }]` and the definition's `name`, `primaryKey`, `schema`. |
| `AGENT.TOOL-18: an unknown collection fails as not found` | When `get_collection({ collection: 'absent' })` by an agent with `*` on collections; then `isError` with `collection/not-found: absent`. |
| `AGENT.TOOL-19: documents are listed a page at a time, filtered by conditions` | Given 120 documents, 30 of them with `isA: true`; when `list_documents` with no parameters, then with `next` as `pageToken` until absent, and with `where: [{ field: 'isA', operator: '==', value: true }]` and `limit: 20`; then pages of 50, 50 and 20 holding every document once, `next` absent on the last; then the 30 matching ones in pages of 20 and 10. |
| `AGENT.TOOL-19: a limit outside 1 to 200 is refused` | When `limit: 0` and `limit: 201`; then `tools/invalid-arguments`. |
| `AGENT.TOOL-19: a condition on a field the agent may not read is refused` | Given a reader restricted to `name`; when `list_documents` with a condition on `isA`; then `documents/unreadable-field: isA`, and the adapter's `getCollection` was not called. |
| `AGENT.TOOL-19, AGENT.TOOL-20: only readable fields are returned` | Given a reader restricted to `name`; when listing and reading; then each `data` has only `name`. |
| `AGENT.TOOL-20: a missing document fails as not found` | When `get_document({ collection: 'test', id: 'x' })`; then `documents/not-found: test/x`. |
| `AGENT.TOOL-21: a document is created, validated, and its id returned` | When `create_document` with a valid document, then with `{ isA: 'yes' }`; then `{ id }` of a stored document, then `documents/invalid: /isA type` and nothing more stored. |
| `AGENT.TOOL-22: an update sets only the given fields and the later save wins` | Given a stored `{ name: 'a', isA: true }`; when `update_document` with `{ name: 'b' }`, then with `{ name: 'c' }`; then `{ id }` each time and the stored `{ name: 'c', isA: true }`. |
| `AGENT.TOOL-22: an update of a missing document fails and writes nothing` | When `update_document({ collection: 'test', id: 'x', data: { name: 'b' } })`; then `documents/not-found: test/x` and no document `x` exists. |
| `AGENT.TOOL-23: a document is deleted, and a missing one is not an error` | Given a stored `d`; when `delete_document` of `d`, then of `d` again; then `{}` both times and `d` is gone. |
| `AGENT.TOOL-29: each collection tool demands its permission` | For each tool of AGENT.TOOL-29's collection rows, an agent lacking one listed permission gets `isError` starting `permission-denied:` and the database is unchanged; `list_collections` of an agent with no grant answers `[]`. |

`packages/core/src/lib/script/mcp/tools/storage.test.ts`:

| Title | Given / when / then |
| :-- | :-- |
| `AGENT.TOOL-24: buckets are listed, and a directory is listed one page at a time without URLs` | Given objects `a/1.txt`, `a/2.txt`, `a/b/3.txt` in the default bucket; when `list_buckets` and `list_directory({ bucket, path: 'a/' })`; then the bucket is listed, `files` are the two objects with `name`, `size` and an ISO `lastModified` and no `signedURL`, and `directories` is `['a/b/']`. |
| `AGENT.TOOL-25: an object is read through a signed URL that expires in an hour` | When `get_object({ bucket, name: 'a/1.txt' })` at T; then `url` is the memory storage's signed URL of it and `expiresAt` is T + 1 h as ISO 8601. |
| `AGENT.TOOL-26: text and base64 contents are stored as bytes` | (The memory storage keeps text, so the bytes are asserted on what its `uploadObject` received.) When `upload_object` with `content: 'Návod 😀'`, then with the base64 of bytes `00 ff`; then the stored objects are those UTF-8 bytes and those two bytes. |
| `AGENT.TOOL-26: an existing object is replaced only with overwrite` | Given `a/1.txt`; when uploaded without `overwrite`, then with `overwrite: true`; then `storage/exists: <bucket>/a/1.txt` and the old contents, then the new contents. |
| `AGENT.TOOL-26: oversized and malformed contents are refused and nothing is written` | When `upload_object` with 4,194,305 bytes of `utf8` text, then with `encoding: 'base64'` and `content: 'no t'`; then `storage/too-large: 4194305 bytes exceed 4194304`, then `storage/invalid-content: <name> is not base64`, and no object exists. |
| `AGENT.TOOL-27: an object is moved and deleted, and a missing one fails as not found` | Given `a/1.txt`; when moved to `c/1.txt`, then deleted, then deleted again; then `{}`, `{}`, and `storage/not-found: <bucket>/c/1.txt`. |
| `AGENT.TOOL-28: directories are created, moved and deleted recursively` | Given `a/1.txt` and `a/b/3.txt`; when `create_directory('d/')`, `move_directory('a/', 'e/')`, `delete_directory('e/')`; then `{}` each time and nothing remains under `a/` or `e/`. |
| `AGENT.TOOL-28: the root cannot be moved or deleted` | When `move_directory` or `delete_directory` with `path: ''`; then `storage/invalid-name: ` and nothing changed. |
| `AGENT.TOOL-24 to AGENT.TOOL-28: changes under .genoacms are refused as STORAGE.BUCKET-5 says` | Given an agent with every storage permission on the default bucket; when `upload_object` of `.genoacms/x` and `delete_directory('.genoacms/')`; then `storage/internal-read-only: .genoacms/x` and the same for the directory, and nothing changed. |
| `AGENT.TOOL-29: each storage tool demands its permission` | As the collection case, for AGENT.TOOL-29's storage rows; `list_buckets` of an agent with no grant answers `[]`. |

`packages/core/src/lib/script/mcp/tools/storageNames.test.ts`:

| Title | Given / when / then |
| :-- | :-- |
| `AGENT.TOOL-24: object names and directory paths are checked by level` | `a`, `a/b.txt`, `a b/ć.txt` pass as names; `''`, `a/`, `/a`, `a//b`, `./a`, `a/../b` fail with `storage/invalid-name: <name>`. `''` and `a/b/` pass as paths; `a`, `a//`, `../` fail. `''` fails as a subdirectory path. |

`packages/core/src/lib/script/mcp/protocol.test.ts`: the expected `tools/list` names gain the 16
tools, in the order of §MCP; the test's title and other assertions are unchanged.

### Existing tests that change

Named for the implementation step (§Steps), which changes them and no other. In
`core/src/lib/script/database/user.server.test.ts`, the amended COLLECTIONS.DOCUMENT-3 (COLLECTIONS.F-35) makes `updateDocument`
receive the writable fields of the submission alone, while validation still runs on the merged
document:

| Title | `updateDocument` received, before | now |
| :-- | :-- | :-- |
| `COLLECTIONS.DOCUMENT-3: a restricted update keeps the stored value of every field it may not write` | the merged stored document | `{ title: 'New' }` |
| `COLLECTIONS.DOCUMENT-3: a writable field the submission lacks keeps its stored value` | the merged stored document | `{ title: 'New' }` |
| `COLLECTIONS.DOCUMENT-8: a restricted writer's update is validated as stored, without the fields it may not write` | the stored document with `name: 'b'` | `{ name: 'b' }` |

Found by the implementation. In `core/evidence/permissionMatrix.test.ts`, the same COLLECTIONS.F-35 change applies:

| Title | `updateDocument` received, before | now |
| :-- | :-- | :-- |
| `field-level masking > keeps an unwritable field when the submission omits it` | `{ title: 'Ships', body: 'new', internal_cost: 12 }` | `{ body: 'new' }`; the store keeps the other fields |
| `field-level masking > ignores an unwritable field the submission does set` | `internal_cost` was `12` | `internal_cost` is not sent |

In `user.server.test.ts`, two tests of §Tests change their given, not their assertion's meaning. The key is no longer validated (COLLECTIONS.F-30, COLLECTIONS.F-31), so `COLLECTIONS.DOCUMENT-8: a creation the schema refuses is not written` creates `{ name: 5 }` and expects a message starting `documents/invalid: /name type`. Errors under fields the principal may not read are not described (COLLECTIONS.F-32), and the writer of that describe block held no read grant, so every error read `hidden fields`; its `testWriter` now also holds `db:collection:read` on `test`, which `COLLECTIONS.DOCUMENT-8: an update is validated with the stored fields it keeps` needs to see `/isA type`.

Found by the first end-to-end run in CI (PR 25): `core/e2e/mcp.test.ts` `AGENT.ENDPOINT-1, AGENT.ENDPOINT-2: an agent initializes and lists the tools with its token; without it, 401` lists the tools the server offers, and gains the 16 names of this RFC, as `protocol.test.ts` did.

### Amendment tests

Written first, marked `it.fails` where they fail, each title carrying the statement and the finding.

| File | Title | Asserts |
| :-- | :-- | :-- |
| `core/src/lib/script/database/user.server.test.ts` | `COLLECTIONS.DOCUMENT-8, COLLECTIONS.F-30, COLLECTIONS.F-31: the key is neither required nor validated, on create and update` | with `required: ['id', 'name']` and `id` of `format: uuid`, an update of `name` and a creation with `id: 'bad'` succeed |
| same | `COLLECTIONS.DOCUMENT-8, COLLECTIONS.F-32: errors under hidden fields are not described` | the audit's `oneOf` over a hidden `isA`: the message is `documents/invalid:` with `hidden fields` and without `/isA` |
| same | `COLLECTIONS.DOCUMENT-8, COLLECTIONS.F-33: a restricted creation is validated as stored` | a principal reading and writing `name` alone, `isA` required: creating `{ name, isA }` fails with `documents/invalid: / required` and nothing is created |
| same | `COLLECTIONS.DOCUMENT-3, COLLECTIONS.F-35: a restricted update writes only the writable fields` | `updateDocument` receives `{ name }` alone |
| same | `COLLECTIONS.DOCUMENT-3, COLLECTIONS.F-34: a document gone before the write is not found` | the adapter throws a `DocumentNotFoundError`; the service throws `documents/not-found: <collection>/<id>` |
| `core/src/lib/script/storage/user.server.test.ts` | `STORAGE.BUCKET-5, STORAGE.F-13: the bare .genoacms is the CMS's state` | an upload of, and a move to, `.genoacms` in the default bucket fail with `storage/internal-read-only: .genoacms` |
| `core/src/lib/script/mcp/tools/storage.test.ts` | `AGENT.TOOL-27, AGENT.F-2: a move onto an existing object needs overwrite` | `move_object a → b` with `b` present fails with `storage/exists: <bucket>/b`, both unchanged; with `overwrite: true` it moves |
| same | `AGENT.TOOL-28, AGENT.F-2, AGENT.F-3: a directory move needs overwrite, never goes into itself, and the root is not created` | `move_directory d/ → e/` with `e/x` present fails, and with `overwrite: true` moves; `p/ → p/r/` fails with `storage/invalid-name: p/r/`; `create_directory('')` fails with `storage/invalid-name: ` |
| same | `AGENT.TOOL-26, AGENT.F-4: wrapped and URL-safe base64 are refused` | `'QUJD\nREVG'` and `'-_8='` with `encoding: 'base64'` fail with `storage/invalid-content:`. Not an expected failure: the current pattern already refuses both, so this test passes today and carries no `it.fails` |

## Steps

1. Commit the architecture changes (AGENT.TOOL-18 to AGENT.TOOL-29, COLLECTIONS.DOCUMENT-8, STORAGE.BUCKET-7 **New**), then this RFC,
   separately.
2. Once RFC-0042 is implemented, a session that has not seen the implementation writes §Tests, including
   `testing/memoryDatabase.ts`, marked `it.fails` where they fail today; `pnpm --filter
   @genoacms/core exec vitest run --project node` passes. Commit: `test(core): tests for the agent
   tools for documents and objects (RFC-0041)`.
3. Another session implements §Core and §MCP, removes the `it.fails` markers without changing an
   assertion, documents the tools on the site, and adds the changeset. A contradiction with reality
   is corrected in this RFC first (WORKFLOW §8.2). Commit with the `commit-subject`.
4. (After step 6.) Update the architecture documents: the statements current with their test files; COLLECTIONS.DOCUMENT-3, COLLECTIONS.DOCUMENT-5,
   COLLECTIONS.DOCUMENT-8 and AGENT.TOOL-1 to §Specification's text; the History of each document; `docs/README.md`; this
   RFC `implemented` with its commits. Commit: `docs: agent tools for documents and objects current
   (RFC-0041)`.
5. A falsification audit of every statement this RFC adds or changes, by an agent that wrote none of
   it, recorded as a Verification entry in `agent-access.md`; each counterexample a finding (done:
   AGENT.S-1).
6. The amendment, after RFC-0042's: its tests written first (`test(core): the agent tools' audit
   findings (RFC-0041)`), then its code (`fix(core): the agent tools' audit findings (RFC-0041)`).
7. Step 4 for the whole RFC, the amendment's findings fixed, COLLECTIONS.U-7, COLLECTIONS.U-8 and AGENT.U-16 current, and this RFC
   `implemented` with the commits of steps 3 and 6.

## Verification

```bash
pnpm --filter @genoacms/core run adapters
pnpm --filter @genoacms/core exec vitest run --project node
# all pass
pnpm --filter @genoacms/core exec eslint src/lib/script/mcp src/lib/script/database src/lib/script/storage "src/routes/(admin)/collections"
# no error on a changed line (the baseline has `no-explicit-any` and Svelte errors elsewhere)
pnpm --filter @genoacms/core run check
# no error in a file of §Files (the baseline has 39 elsewhere)
pnpm --filter @genoacms/docs run build
# builds
node docs/tools/check-docs.mjs docs
# 0 error(s)
```

## Critique

**Pros**
- Agents fill collections and buckets through the services the screens use, so every permission,
  field restriction and `.genoacms/` rule holds for them without a rule of their own.
- Validation moves to where every caller passes; the editor and the tools refuse the same
  documents, and a partial update is checked as it will be stored.
- An update of a missing document is a named failure rather than an adapter's raw error.
- No contract changes: the tools sit on operations every adapter already has.

**Cons & trade-offs**
- COLLECTIONS.DOCUMENT-5 is breaking: a stored document that its schema refuses can no longer be saved from the
  editor until it is fixed, so core rises to 0.4.0, not 0.3.1.
- Every update now reads the stored document first, one more database read per save.
- `list_documents` waits for RFC-0042: its pages and conditions are the database contract's, with
  its costs (`contracts/database.md` CONTRACT.D-12, CONTRACT.D-13), DynamoDB scanning a whole table for a selective
  query among them.
- Saves are last write wins (AGENT.U-13), and a field cannot be removed (AGENT.D-7).
- Uploads stop at 4 MiB and carry no content type, so the store serves them as its default type.

- By the amendment: that an update fails because of hidden fields still shows (COLLECTIONS.U-7), and the move
  check reads before moving, so two movers can still both replace (AGENT.U-16).

**Blindspots & missed edge cases**
- A validation error names the path of a field the principal may not read (a restricted writer's
  stored field), though not its value.
- A creation is validated before COLLECTIONS.DOCUMENT-4 drops unwritable fields, so a restricted creator can still
  store a document missing a required field, as today.
- `get_object` signs a URL for an object that does not exist; the agent learns it only from the
  store's 404.
- `upload_object` with `overwrite: true` is unconditional: an agent and a person replacing one file
  at once lose one of the two.
- `delete_directory` on a large prefix runs inside one request and can time out part-way, leaving
  part deleted.
- An agent can read every user's email and roles from `.genoacms/` when it may read the default
  bucket (STORAGE.U-7), and can be steered to by content it processes.
- No end-to-end test runs a tool against a real database or bucket.
