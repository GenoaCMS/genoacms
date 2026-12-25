---
type: architecture
title: Database contract
codes: [DATABASE]
verified: 4010a2e2
---

# Database contract

Part of the [service contracts](README.md). Markers, IDs and test references as defined there.

## Overview

The database contract is what every database adapter implements and core consumes: five methods
over the documents of a collection, `createDocument`, `getDocument`, `getCollection`,
`updateDocument` and `deleteDocument`, and `textSearch`, which says how the adapter matches a
searched text (RFC-0077). A collection is a Firestore collection, a DynamoDB table or a
Postgres table; core routes each collection to its adapter ([`host.md`](../host.md)) and adds
permissions, field restrictions and validation on top ([`collections.md`](../collections.md) COLLECTIONS.DOCUMENT).

```mermaid
flowchart LR
  service[Core document service] -->|"getCollection(ref, { where, search, limit, pageToken })<br/>createDocument, getDocument,<br/>updateDocument, deleteDocument"| adapter[Adapter]
  adapter -.->|"getCollection answers<br/>{ documents, next }"| service
  adapter --> firestore[("Firestore<br/>adapter-gcp")]
  adapter --> dynamo[("DynamoDB<br/>adapter-aws")]
  adapter --> postgres[("Postgres<br/>adapter-postgres")]
  click firestore "../adapter-gcp/database.md"
  click dynamo "../adapter-aws/database.md"
```

Out of scope: defining or creating collections, which the operator does in each store; transactions
and conditional writes on documents (`agent-access.md` AGENT.U-13); ordering chosen by the caller; queries
on nested fields; composite keys.

### Open findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-58 | **The Postgres adapter has no Specification of its own.** Its conformance test runs in CI against Postgres 16, but checks only what the database suite checks (`conformance.md` F-7), so nothing states or tests what it does beyond that. Found 2026-10-28 by reading. | open; its conformance and unit tests now carry the DATABASE IDs (`9b97ef12`), its own Specification is not written |

## Specification

### Types

#### CONTRACT.DATABASE-1 · Collections, references and snapshots

```ts
interface CollectionReference {
  name: string
  primaryKey: { key: string, schema: JsonSchema }
  schema: JsonSchema
  uiSchema?: CollectionUiSchema
}
type CollectionUiSchema = Record<string, { showPreview?: boolean, searchable?: boolean }>
interface DocumentReference<C extends CollectionReference> { collection: C, id: string }
interface DocumentSnapshot<C> { reference: DocumentReference<C>, data: Document<C> }
interface CollectionPage<C> { documents: Array<DocumentSnapshot<C>>, next?: string }
```

`primaryKey.key` names the one field holding a document's ID, and `id` is a string. `uiSchema` is
keyed by field name and tells the CMS how to show a field and whether it can be searched
(`collections.md` COLLECTIONS.CATALOG-4); an adapter ignores it.

- Test: `packages/contracts/src/database/types.test-d.ts` (unverified: the types other than `CollectionReference`, checked by the compiler)
- Level: unit

#### CONTRACT.DATABASE-2 · Values

A document is a plain object whose values every store can hold (U-17): strings that are well-formed
Unicode without U+0000; finite numbers, `0` or of a magnitude from
1E-130 to 1E+126; booleans; `null`; arrays whose items are not arrays; and plain objects,
recursively. A field whose value is `undefined` is omitted. Any other value, `NaN`, `Infinity`, an
array directly inside an array, a sparse array, a circular reference, `undefined` in an array, a
`bigint`, a `Date` or another class instance among them, makes a write throw `database/unsupported-value: <path>` before any request,
where `<path>` is the field's dotted path, array indexes as numbers: for a sparse array the array's
own path (`tags`), for a circular object the path of the reference that repeats an object on its
way (`meta.self`). A value reads back equal to the
value written. A store with a fixed set of fields, such as a table, MAY read a field the document was
never given as `null`.

- Test: `packages/adapter-aws/test/conformance.test.ts`, `packages/adapter-gcp/test/conformance.test.ts`, `packages/adapter-postgres/test/conformance.test.js`, `packages/conformance/src/database.js`, `packages/contracts/src/database/query.test.js` (unverified: the contract level, against Firestore, DynamoDB and Postgres, has not run)
- Level: unit, conformance, contract

#### CONTRACT.DATABASE-3 · The key

Every document read, by `getDocument`, `getCollection` or as returned by `createDocument`, has the
field `primaryKey.key` in its `data`, equal to `reference.id`. `createDocument` ignores that field in
the data it is given, before any check of DATABASE-2. `updateDocument` ignores it when it is `undefined`
or equals `reference.id`, and otherwise throws `database/key-immutable: <key>` before any request.

- Test: `packages/adapter-aws/src/database/runtime.test.ts`, `packages/adapter-aws/test/conformance.test.ts`, `packages/adapter-gcp/src/database/runtime.test.ts`, `packages/adapter-gcp/test/conformance.test.ts`, `packages/adapter-postgres/test/conformance.test.js`, `packages/conformance/src/database.js` (unverified: the contract level, against Firestore, DynamoDB and Postgres, has not run)
- Level: unit, conformance, contract

### Documents

#### CONTRACT.DATABASE-4 · Creating a document

`createDocument(ref, data)` stores a new document under an ID the adapter or its store assigns,
unique in the collection, and returns `{ reference: { collection: ref, id }, data }`, `data` being
the input with the key field set to `id` (DATABASE-3).

- Test: `packages/adapter-aws/src/database/runtime.test.ts`, `packages/adapter-aws/test/conformance.test.ts`, `packages/adapter-gcp/src/database/runtime.test.ts`, `packages/adapter-gcp/test/conformance.test.ts`, `packages/adapter-postgres/test/conformance.test.js`, `packages/conformance/src/database.js` (unverified: the contract level, against Firestore, DynamoDB and Postgres, has not run)
- Level: unit, conformance, contract

#### CONTRACT.DATABASE-5 · Reading a document

`getDocument({ collection, id })` returns `{ reference, data }`, or `undefined` when no document has
that ID. An ID the store cannot hold, such as `''`, or one with `/` on Firestore, reads as
`undefined`.

- Test: `packages/adapter-aws/test/conformance.test.ts`, `packages/adapter-gcp/test/conformance.test.ts`, `packages/adapter-postgres/src/runtime.test.js`, `packages/adapter-postgres/test/conformance.test.js`, `packages/conformance/src/database.js` (unverified: the contract level, against Firestore, DynamoDB and Postgres, has not run)
- Level: unit, conformance, contract

#### CONTRACT.DATABASE-6 · Updating a document

`updateDocument(ref, data)` sets each top-level field of `data` on the stored document, replacing its
value whole, and keeps every other field. It returns `{ reference: ref, data }` with the input
`data`. When no document has that ID it throws `DocumentNotFoundError` (DATABASE-12) and writes nothing.

- Test: `packages/adapter-aws/src/database/runtime.test.ts`, `packages/adapter-aws/test/conformance.test.ts`, `packages/adapter-gcp/src/database/runtime.test.ts`, `packages/adapter-gcp/test/conformance.test.ts`, `packages/adapter-postgres/src/runtime.test.js`, `packages/adapter-postgres/test/conformance.test.js`, `packages/conformance/src/database.js` (unverified: the contract level, against Firestore, DynamoDB and Postgres, has not run)
- Level: unit, conformance, contract

#### CONTRACT.DATABASE-7 · Deleting a document

`deleteDocument(ref)` deletes the document. Deleting a document that does not exist is not an error,
and deleting by an ID the store cannot hold sends no request.

- Test: `packages/adapter-gcp/src/database/runtime.test.ts`, `packages/adapter-postgres/src/runtime.test.js`, `packages/adapter-aws/test/conformance.test.ts`, `packages/adapter-gcp/test/conformance.test.ts`, `packages/adapter-postgres/test/conformance.test.js`, `packages/conformance/src/database.js` (unverified: the contract level, against Firestore, DynamoDB and Postgres, has not run)
- Level: unit, conformance, contract

### Queries

#### CONTRACT.DATABASE-8 · Query parameters

```ts
type Comparable = string | number | boolean | null
interface Condition { field: string, operator: '==' | '!=' | '<' | '<=' | '>' | '>=', value: Comparable }
interface SearchTerm { field: string, text: string }
interface QueryParams {
  where?: Condition[]                 // all must hold
  search?: SearchTerm[]               // all must hold, together with where (DATABASE-13)
  limit?: number                      // an integer from 1 to 1000
  pageToken?: string                  // the `next` of the page before, with the same where, search and limit
}
type getCollection = <C>(reference: C, params?: QueryParams) => Promise<CollectionPage<C>>
```

`params` is `undefined` or a plain object with no keys but these; `where` and `search` are dense arrays; `field`
is a top-level field's name, taken literally, the key field included. A parameter outside these, or a
`pageToken` that is malformed, whose decoded payload is not of the store's token shape, or does not
fit the query and collection it is given with where the store's token holds enough to tell (a store
whose token is only an ID cannot), throws `database/invalid-query: <reason>` before any request. A well-formed token of the same query moves
only where the page starts. The reasons for `search`:

| Case | Reason |
| :-- | :-- |
| `search` is not a dense array | `search is not a dense array` |
| a term is not an object with a string `field` and a string `text` | `search[<i>] is not a search term` |
| `text` is `''`, is not well-formed Unicode or holds U+0000 | `search[<i>].text is not a searchable text` |
| `field` is the key field | `search[<i>].field is the key` |

- Test: `packages/adapter-aws/src/database/runtime.test.ts`, `packages/adapter-aws/test/conformance.test.ts`, `packages/adapter-gcp/src/database/runtime.test.ts`, `packages/adapter-gcp/test/conformance.test.ts`, `packages/adapter-postgres/src/runtime.test.js`, `packages/adapter-postgres/test/conformance.test.js`, `packages/conformance/src/database.js`, `packages/contracts/src/database/query.test.js`, `packages/core/src/lib/script/database/user.server.test.ts`
- Level: unit, conformance

#### CONTRACT.DATABASE-9 · Which documents match

A document matches when it matches every condition and every search term (DATABASE-13). It matches a condition when its field holds a
value of the condition value's JSON type, and the comparison holds: numbers by value, strings by
their UTF-8 bytes, `false` before `true`; `null` is only equal to `null`, so `<`, `<=`, `>` and `>=`
with `null` match nothing. A document whose field is missing, or holds another type, an array or an
object, matches no condition on that field, `!=` included; a field that a store with a fixed set of
fields reads as `null` (DATABASE-2) holds `null`, and so matches `== null`. A condition on the key field
compares the ID, one whose value is an ID the store cannot hold compares as that string. A field a
store with a fixed set of fields has no column for is missing from every document.

- Test: `packages/adapter-aws/src/database/runtime.test.ts`, `packages/adapter-aws/test/conformance.test.ts`, `packages/adapter-gcp/src/database/runtime.test.ts`, `packages/adapter-gcp/test/conformance.test.ts`, `packages/adapter-postgres/src/runtime.test.js`, `packages/adapter-postgres/test/conformance.test.js`, `packages/conformance/src/database.js`, `packages/contracts/src/database/query.test.js` (unverified: the contract level, against Firestore, DynamoDB and Postgres, has not run)
- Level: unit, conformance, contract

#### CONTRACT.DATABASE-10 · Pages

Without `limit`, the page holds every matching document and has no `next`. With it, a page holds at
most `limit` documents, exactly `limit` unless it is the last, and has `next` unless it is the last.
The page after a full one may be empty. The order of documents is the adapter's, the same for every
page of one query. Across the pages of one query, a document that matches and is not changed while
they are read appears exactly once; a document created, deleted or changed meanwhile may appear or
not.

- Test: `packages/adapter-aws/src/database/runtime.test.ts`, `packages/adapter-aws/test/conformance.test.ts`, `packages/adapter-gcp/test/conformance.test.ts`, `packages/adapter-postgres/test/conformance.test.js`, `packages/conformance/src/database.js`, `packages/contracts/src/database/query.test.js` (unverified: the contract level, against Firestore, DynamoDB and Postgres, has not run)
- Level: unit, conformance, contract

#### CONTRACT.DATABASE-11 · A query the store cannot serve

When the store refuses a query until it is configured for it, such as a Firestore query that needs a
composite index, `getCollection` throws `UnsupportedQueryError` (DATABASE-12), whose message is
`database/unsupported-query: <the store's reason>`, the reason carrying what to configure when the
store says.

- Test: `packages/adapter-gcp/src/database/runtime.test.ts`
- Level: unit

#### CONTRACT.DATABASE-13 · Searching text

```ts
interface TextSearch { match: 'prefix' | 'contains' | 'words', ignoresCase: boolean }
type textSearch = (reference: CollectionReference, field: string) => TextSearch
```

Every adapter has the member `textSearch`. It returns how a search term on `field` is matched, sends
no request, and answers the same for the adapter's lifetime.

| Case | Outcome |
| :-- | :-- |
| `match: 'prefix'` | a document matches a term when its field holds a string that starts with `text` |
| `match: 'contains'` | a document matches a term when its field holds a string that contains `text` |
| `match: 'words'` | a document matches a term when its field holds each word of `text` as a whole word, words being divided as the store or the project divides them; a `text` without a word matches nothing |
| `ignoresCase: false` | characters are equal only when they are the same |
| `ignoresCase: true` | `A` to `Z` equal `a` to `z`; other letters are folded as the store folds them |
| the field is missing, or holds no string | the document matches no term on it |
| `text` holds a character the store treats as a pattern, such as `%`, `_` or `\` | it is matched as itself |

- Test: `packages/adapter-aws/src/database/runtime.test.ts`, `packages/adapter-aws/test/conformance.test.ts`, `packages/adapter-gcp/src/database/runtime.test.ts`, `packages/adapter-gcp/test/conformance.test.ts`, `packages/adapter-postgres/src/runtime.test.js`, `packages/adapter-postgres/test/conformance.test.js`, `packages/conformance/src/database.js`, `packages/contracts/src/database/query.test.js` (unverified: the contract level against DynamoDB has not run)
- Level: unit, conformance, contract

### Failures

#### CONTRACT.DATABASE-12 · Errors

`@genoacms/contracts/database` exports two error classes, recognized by their `name` (as
`contracts/storage.md` D-11 recognizes storage errors), and a guard for the first:

| Class | `name` | Message |
| :-- | :-- | :-- |
| `DocumentNotFoundError(reference)` | `DocumentNotFoundError` | `database/not-found: <collection>/<id>` |
| `UnsupportedQueryError(reason)` | `UnsupportedQueryError` | `database/unsupported-query: <reason>` |

`isDocumentNotFound(error)` is `true` for an error named `DocumentNotFoundError`. The other errors of
this contract are `Error`s with the coded messages of DATABASE-2, DATABASE-3 and DATABASE-8; a store's failure
otherwise propagates unchanged.

- Test: `packages/adapter-aws/test/conformance.test.ts`, `packages/adapter-gcp/test/conformance.test.ts`, `packages/adapter-postgres/test/conformance.test.js`, `packages/conformance/src/database.js`, `packages/contracts/src/database/errors.test.js`
- Level: unit

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-12 | Pages in the store's own order, continued with an opaque cursor | DATABASE-8, DATABASE-10 | [why](database.background.md#d-12) |
| D-13 | A condition compares values of one JSON type, and strings by their UTF-8 bytes | DATABASE-9 | [why](database.background.md#d-13) |
| D-14 | The key is in the data, and only the store writes it | DATABASE-3 | [why](database.background.md#d-14) |
| D-15 | The store assigns IDs | DATABASE-4 | [why](database.background.md#d-15) |
| D-20 | A search term is matched as strongly as the store can, and the adapter says how | DATABASE-13 | [why](database.background.md#d-20) |
