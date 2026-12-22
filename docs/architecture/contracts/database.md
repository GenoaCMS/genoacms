---
type: architecture
title: Database contract
codes: [DATA]
verified: 4010a2e2
---

# Database contract

Part of the [service contracts](README.md). Markers, IDs and test references as defined there.

## Design

### Role

The database contract is what every database adapter implements and core consumes: five methods
over the documents of a collection, `createDocument`, `getDocument`, `getCollection`,
`updateDocument` and `deleteDocument`, and `textSearch`, which says how the adapter matches a
searched text (RFC-0077). A collection is a Firestore collection, a DynamoDB table or a
Postgres table; core routes each collection to its adapter ([`host.md`](../host.md)) and adds
permissions, field restrictions and validation on top ([`collections.md`](../collections.md) DOC).

```
core document service ──▶ Adapter ──▶ Firestore (adapter-gcp)
  getCollection(ref, { where, search, limit, pageToken }) ─▶ { documents, next }   DynamoDB (adapter-aws)
  createDocument · getDocument · updateDocument · deleteDocument            Postgres (adapter-postgres)
```

Out of scope: defining or creating collections, which the operator does in each store; transactions
and conditional writes on documents (`agent-access.md` TU13); ordering chosen by the caller; queries
on nested fields; composite keys.

### Decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| CU11 | 2026-10-28: a collection is listed in pages continued with an opaque cursor: `getCollection(ref, { where, limit, pageToken })` returns `{ documents, next }`. | CD12; DATA-8, DATA-10 |
| CU12 | 2026-10-28: a query filters with comparisons, `==`, `!=`, `<`, `<=`, `>`, `>=`, on top-level fields, combined with AND. A query the store cannot serve without configuration, such as a Firestore index, is refused with a typed error. | CD13; DATA-9, DATA-11 |
| CU13 | 2026-10-28: a document's ID always comes from the adapter or its store; a caller cannot choose it. | CD15; DATA-4 |
| CU14 | 2026-10-28: the primary key is a read-only part of a document's data: reads include it, equal to the ID, and writes never set it. | CD14; DATA-3 |
| CU15 | 2026-10-28: updating a document that does not exist fails with a typed error, `DocumentNotFoundError`, and writes nothing. | DATA-6, DATA-12 |
| CU16 | 2026-10-28: a document holds JSON values only; any other value is refused before any request. | DATA-2 |
| CU17 | 2026-10-28: a document holds only values every store can hold, so it can move between stores unchanged: no array directly inside an array, no number outside DynamoDB's range, no string that is not well-formed Unicode or holds U+0000, nothing circular or sparse (CF65). | DATA-2 |
| CU23 | 2026-12-21, RFC-0077: one search contract for every store. A query searches fields for text, and the adapter declares per field how strongly it matches, whole words included, so a weaker store offers a weaker search through the same contract. | CD20; DATA-8, DATA-13 |

**CD12. Pages in the store's own order, continued with an opaque cursor (DATA-8, DATA-10).** The
caller chooses neither the order nor an offset; `next` encodes where the store stopped.
*Why:* DynamoDB can only resume a scan from the last key it returned, in an order it chooses;
Firestore orders a query with an inequality by that field first; Postgres can order by anything. An
order every store can keep is the store's own, and a cursor of the last document returned is the
only way to continue it that each can implement without reading the skipped documents again.
*Cost:* no caller-chosen order, so a screen sorting by a field sorts one page. DynamoDB reads every
item it skips, so a query matching few items of a large table costs a full scan, and a page after a
full one may be empty. A document whose sort field changes between pages may appear twice or not at
all.

**CD13. A condition compares values of one JSON type, and strings by their UTF-8 bytes (DATA-9).** A
document whose field is missing, or holds another type, matches no condition on that field.
*Why:* it is the one semantics all three stores share: Firestore filters within a type, DynamoDB
compares a value of another type as false, and Postgres compares typed columns, with the `C`
collation giving byte order. Anything richer, such as case folding or locale order, would differ
between them.
*Cost:* `'10' < '9'`, and a number stored as a string is not found by a numeric condition. No
condition ignores case; a search term may (CD20).

**CD14. The key is in the data, and only the store writes it (DATA-3).** A read returns the key field
equal to `reference.id`; a create ignores it, an update refuses a different value.
*Why:* in SQL and DynamoDB the key is a column or an attribute of the row, and a later composite key
is several of them, so leaving it out of the data would hide part of every row. Letting callers write
it would let a Firestore document carry a key field that disagrees with its ID, as it can today.
*Cost:* Firestore stores the key field as a copy of the document's ID. A schema that lists the key as
required cannot validate a submission to create, which does not have it yet.

**CD15. The store assigns IDs (DATA-4).**
*Why:* Firestore generates an ID when none is given, DynamoDB has none to generate and the adapter
draws a UUID, and a Postgres table may have a default; in each the store or its adapter knows how
to make a unique one, and a caller-chosen ID would need a conditional create in each.
*Cost:* no natural keys: a slug is a field, not the ID.

**CD20. A search term is matched as strongly as the store can, and the adapter says how (DATA-13).**
(RFC-0077.) `search` stands beside `where`, and `textSearch(reference, field)` declares the
match, `prefix`, `contains` or `words`, and whether it ignores case. The adapters of this repository
declare:

| Adapter | Match | Ignores case | How | What it reads |
| :-- | :-- | :-- | :-- | :-- |
| `adapter-gcp` | `prefix` | no | a range on the field (DB-5) | the matches only |
| `adapter-aws` | `contains` | no | `contains()` in the scan's filter (DDB-5) | the table, until the page is full |
| `adapter-postgres` | `contains` | yes | `ILIKE` | the table, unless the field has a `pg_trgm` index |

*Why:* Firestore's core operations can only match the start of a text, case included. Holding every
store to that would waste what the others do without any preparation, and leaving search out of the
contract would give each store its own. A condition cannot carry it, because CD13 fixes one meaning
of a condition for every store. The strength is declared for a field, not for the adapter, because a
project can prepare one field for a stronger search: Firestore projects keep the words of a text in
an array and query it with `array-contains`, and its Enterprise edition has a text index, in preview
(Google's documentation, read 2026-12-21). Both match whole words, hence `words`, which no adapter
here declares yet.
*Cost:* the same search finds different documents on different stores, and a project that moves to a
weaker one loses matches without an error. The caller has to show the user how a field matches.
`textSearch` is required, so an adapter written elsewhere must add it.

### Findings

| # | Finding | State |
| :-- | :-- | :-- |
| CF51 | **No adapter honours `QueryParams` (DATA-8).** Firestore reads every document (`adapter-gcp/database.md` GF9), DynamoDB scans every item, Postgres selects every row; `limit`, `startAfter` and `conditions` are ignored. Found 2026-10-28 by reading the three adapters at `6b81d4b`. | fixed, RFC-0042 (`9b97ef12`) |
| CF52 | **`QueryParams` cannot be implemented as typed (DATA-8).** Every value is a string, `conditions` is a tuple of one, and `startAfter: { field, value }` resumes from a field value, which a DynamoDB scan cannot. Found 2026-10-28 by reading `packages/contracts/src/database/types.d.ts`. | fixed, RFC-0042 (`9b97ef12`) |
| CF53 | **Who chooses an ID differs (DATA-4).** Firestore and DynamoDB generate one; Postgres takes the key field of `data`, and returns an `undefined` ID when it is absent. Found 2026-10-28 by reading. | fixed, RFC-0042 (`9b97ef12`) |
| CF54 | **The key field in data differs (DATA-3).** DynamoDB strips it from what it reads and overrides it on create; Firestore stores a key field as an ordinary field, which may disagree with the ID; Postgres reads and writes it as a column. Found 2026-10-28 by reading. | fixed, RFC-0042 (`9b97ef12`) |
| CF55 | **Updating a missing document differs (DATA-6).** Firestore throws its `NOT_FOUND`, DynamoDB its `ConditionalCheckFailedException`, and Postgres updates no row and succeeds. Found 2026-10-28 by reading. | fixed, RFC-0042 (`9b97ef12`) |
| CF56 | **Postgres reads a missing document as `{ reference, data: undefined }` (DATA-5),** not `undefined`. Found 2026-10-28 by reading. | fixed, RFC-0042 (`9b97ef12`) |
| CF57 | **Firestore accepts values that are not JSON (DATA-2),** such as a `Date`, which reads back as a Firestore `Timestamp`. Found 2026-10-28 by reading. | fixed, RFC-0042 (`9b97ef12`) |
| CF58 | **The Postgres adapter has no Specification of its own.** Its conformance test runs in CI against Postgres 16, but checks only what the database suite checks (`conformance.md` CF7), so nothing states or tests what it does beyond that. Found 2026-10-28 by reading. | open; its conformance and unit tests now carry the DATA IDs (`9b97ef12`), its own Specification is not written |
| CF59 | **DynamoDB sends an empty `ExpressionAttributeValues` (DATA-9, DDB-5).** A condition that can never match, `< null`, `!= null` or `< false`, builds a filter with no values and `ExpressionAttributeValues: {}`, which DynamoDB rejects; a query that must answer an empty page throws. Found 2026-10-28 by the falsification audit of RFC-0042, with the stores' clients stubbed and the generated queries read. | fixed, RFC-0042 (`eeabe194`) |
| CF60 | **Firestore throws on a key condition its IDs cannot hold (DATA-9, DATA-5, DATA-7).** `id == 'a/b'`, `id < 'a/b'` and `id == ''` throw the SDK's errors, as do `getDocument` and `deleteDocument` of `''` or `'a/b'`; Postgres throws on `''` too. Found 2026-10-28 by the falsification audit of RFC-0042, with the stores' clients stubbed and the generated queries read. | fixed, RFC-0042 (`eeabe194`) |
| CF61 | **Postgres does not take a field name literally (DATA-8, DATA-9).** A field `a.b` becomes `"a"."b"` and `*` stays `*`; a field with no column fails with Postgres' `42703` rather than matching nothing, a case the "fixed set of fields" of DATA-2 does not state. Found 2026-10-28 by the falsification audit of RFC-0042, with the stores' clients stubbed and the generated queries read. | fixed, RFC-0042 (`eeabe194`) |
| CF62 | **The key field given to a create is checked on two adapters (DATA-2, DATA-3).** `create(ref, { id: NaN })` succeeds on DynamoDB, which drops the key first, and throws `unsupported-value: id` on Firestore and Postgres, which check every value first. Found 2026-10-28 by the falsification audit of RFC-0042, with the stores' clients stubbed and the generated queries read. | fixed, RFC-0042 (`eeabe194`) |
| CF63 | **An `undefined` key field in an update throws (DATA-2, DATA-3).** `update(ref, { id: undefined, a: 1 })` throws `database/key-immutable` on all three, though DATA-2 omits an `undefined` field. Found 2026-10-28 by the falsification audit of RFC-0042, with the stores' clients stubbed and the generated queries read. | fixed, RFC-0042 (`eeabe194`) |
| CF64 | **DATA-8 is partly enforced.** `params` of `null` throws a raw `TypeError`; a string, unknown keys and the old `conditions` and `startAfter` are ignored, returning everything; a sparse `where` throws raw; `limit: 1e21` passes and fails in the store; well-formed forged tokens are accepted, and one that does not fit the query fails raw on Firestore and Postgres. "A `pageToken` this adapter did not issue" cannot be checked for an unsigned token. Found 2026-10-28 by the falsification audit of RFC-0042, with the stores' clients stubbed and the generated queries read. | fixed, RFC-0042 (`eeabe194`) |
| CF65 | **Values DATA-2 permits fail in a store.** DynamoDB holds numbers of at most 38 digits between about 1E-130 and 1E+126, so `1e200` and `5e-324` are refused by the store; Firestore refuses an array directly inside an array, which the conformance document contains; Postgres refuses U+0000; a lone surrogate is compared as U+FFFD; circular input overflows the stack, and sparse arrays pass the check. Found 2026-10-28 by the falsification audit of RFC-0042, with the stores' clients stubbed and the generated queries read. | fixed, RFC-0042 (`eeabe194`) |
| CF66 | **The suite leaves orderings and paging paths unpinned (DATA-9, DATA-10).** No condition compares non-ASCII strings, negative numbers or `-0` in the suite, so a mutant comparing UTF-16 code units passes; paging is tested with equality conditions and 7 documents at `limit: 3` only, never with `limit: 1`, a limit at or above the matches, or an inequality, the paths of Firestore's in-process filter and DynamoDB's resume inside a scan page. Found 2026-10-28 by the falsification audit of RFC-0042, with the stores' clients stubbed and the generated queries read. | fixed, RFC-0042 (tests `1ca2c2eb`) |

### History

The contract was written on 2026-10-28 from the types of `packages/contracts/src/database/`, the
Specifications of the GCP and AWS adapters, and a reading of the three adapters at `6b81d4b`. RFC-0042
implemented it in `9b97ef12` (tests `c648abcb`). Its falsification audit (CS8) found CF59 to CF66; the
amendment of the same RFC fixed them in `eeabe194` (tests `1ca2c2eb`), and CU17 and DATA-2 to DATA-10
were amended with it. The digit limit of DynamoDB was left out of DATA-2, since a JavaScript number
never reaches it.

### Verification

The statements are checked from three sides:

- **`unit`:** each adapter's runtime against its mocked client, `@genoacms/contracts`' errors, and
  `query.js` (`checkValues`, `checkQuery`, `matches`, the tokens).
- **`conformance`:** the suite of `contracts/conformance.md` CONF-2 for databases, against the in-memory
  adapter and one mutant of it per test (CD5). It passes.
- **`contract`:** the same suite against Firestore, DynamoDB and Postgres. **Not run** for this
  version: the adapters' blocks are skipped without `GENOACMS_TEST_GCP`, `GENOACMS_TEST_AWS` and
  `GENOACMS_TEST_POSTGRES`, so every statement whose Level names `contract` says so in its Test line.

The second falsification audit of the amendment (workflow 3.3, §8.2) has not run; RFC-0042 is
`auditing` until it does.

**CS8.** 2026-10-28, falsification audit of DATA-1 to DATA-12, DB-4 to DB-7 and DDB-4 to DDB-7, by an
agent that wrote none of the code, with the stores' clients stubbed, Firestore queries built offline
and SQL generated with knex; nothing ran against a store. The shared matching, DynamoDB's booleans and
resume key, Postgres' typed comparisons and keyset paging, Firestore's page loop and the refusal of
tokens across adapters held. Counterexamples: CF59 to CF66.

## Specification

### Types

#### DATA-1 · Collections, references and snapshots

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
(`collections.md` COL-4); an adapter ignores it.

- Test: `packages/contracts/src/database/types.test-d.ts` (unverified: the types other than `CollectionReference`, checked by the compiler)
- Level: unit

#### DATA-2 · Values

A document is a plain object whose values every store can hold (CU17): strings that are well-formed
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

#### DATA-3 · The key

Every document read, by `getDocument`, `getCollection` or as returned by `createDocument`, has the
field `primaryKey.key` in its `data`, equal to `reference.id`. `createDocument` ignores that field in
the data it is given, before any check of DATA-2. `updateDocument` ignores it when it is `undefined`
or equals `reference.id`, and otherwise throws `database/key-immutable: <key>` before any request.

- Test: `packages/adapter-aws/src/database/runtime.test.ts`, `packages/adapter-aws/test/conformance.test.ts`, `packages/adapter-gcp/src/database/runtime.test.ts`, `packages/adapter-gcp/test/conformance.test.ts`, `packages/adapter-postgres/test/conformance.test.js`, `packages/conformance/src/database.js` (unverified: the contract level, against Firestore, DynamoDB and Postgres, has not run)
- Level: unit, conformance, contract

### Documents

#### DATA-4 · Creating a document

`createDocument(ref, data)` stores a new document under an ID the adapter or its store assigns,
unique in the collection, and returns `{ reference: { collection: ref, id }, data }`, `data` being
the input with the key field set to `id` (DATA-3).

- Test: `packages/adapter-aws/src/database/runtime.test.ts`, `packages/adapter-aws/test/conformance.test.ts`, `packages/adapter-gcp/src/database/runtime.test.ts`, `packages/adapter-gcp/test/conformance.test.ts`, `packages/adapter-postgres/test/conformance.test.js`, `packages/conformance/src/database.js` (unverified: the contract level, against Firestore, DynamoDB and Postgres, has not run)
- Level: unit, conformance, contract

#### DATA-5 · Reading a document

`getDocument({ collection, id })` returns `{ reference, data }`, or `undefined` when no document has
that ID. An ID the store cannot hold, such as `''`, or one with `/` on Firestore, reads as
`undefined`.

- Test: `packages/adapter-aws/test/conformance.test.ts`, `packages/adapter-gcp/test/conformance.test.ts`, `packages/adapter-postgres/src/runtime.test.js`, `packages/adapter-postgres/test/conformance.test.js`, `packages/conformance/src/database.js` (unverified: the contract level, against Firestore, DynamoDB and Postgres, has not run)
- Level: unit, conformance, contract

#### DATA-6 · Updating a document

`updateDocument(ref, data)` sets each top-level field of `data` on the stored document, replacing its
value whole, and keeps every other field. It returns `{ reference: ref, data }` with the input
`data`. When no document has that ID it throws `DocumentNotFoundError` (DATA-12) and writes nothing.

- Test: `packages/adapter-aws/src/database/runtime.test.ts`, `packages/adapter-aws/test/conformance.test.ts`, `packages/adapter-gcp/src/database/runtime.test.ts`, `packages/adapter-gcp/test/conformance.test.ts`, `packages/adapter-postgres/src/runtime.test.js`, `packages/adapter-postgres/test/conformance.test.js`, `packages/conformance/src/database.js` (unverified: the contract level, against Firestore, DynamoDB and Postgres, has not run)
- Level: unit, conformance, contract

#### DATA-7 · Deleting a document

`deleteDocument(ref)` deletes the document. Deleting a document that does not exist is not an error,
and deleting by an ID the store cannot hold sends no request.

- Test: `packages/adapter-gcp/src/database/runtime.test.ts`, `packages/adapter-postgres/src/runtime.test.js`, `packages/adapter-aws/test/conformance.test.ts`, `packages/adapter-gcp/test/conformance.test.ts`, `packages/adapter-postgres/test/conformance.test.js`, `packages/conformance/src/database.js` (unverified: the contract level, against Firestore, DynamoDB and Postgres, has not run)
- Level: unit, conformance, contract

### Queries

#### DATA-8 · Query parameters

```ts
type Comparable = string | number | boolean | null
interface Condition { field: string, operator: '==' | '!=' | '<' | '<=' | '>' | '>=', value: Comparable }
interface SearchTerm { field: string, text: string }
interface QueryParams {
  where?: Condition[]                 // all must hold
  search?: SearchTerm[]               // all must hold, together with where (DATA-13)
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

#### DATA-9 · Which documents match

A document matches when it matches every condition and every search term (DATA-13). It matches a condition when its field holds a
value of the condition value's JSON type, and the comparison holds: numbers by value, strings by
their UTF-8 bytes, `false` before `true`; `null` is only equal to `null`, so `<`, `<=`, `>` and `>=`
with `null` match nothing. A document whose field is missing, or holds another type, an array or an
object, matches no condition on that field, `!=` included; a field that a store with a fixed set of
fields reads as `null` (DATA-2) holds `null`, and so matches `== null`. A condition on the key field
compares the ID, one whose value is an ID the store cannot hold compares as that string. A field a
store with a fixed set of fields has no column for is missing from every document.

- Test: `packages/adapter-aws/src/database/runtime.test.ts`, `packages/adapter-aws/test/conformance.test.ts`, `packages/adapter-gcp/src/database/runtime.test.ts`, `packages/adapter-gcp/test/conformance.test.ts`, `packages/adapter-postgres/src/runtime.test.js`, `packages/adapter-postgres/test/conformance.test.js`, `packages/conformance/src/database.js`, `packages/contracts/src/database/query.test.js` (unverified: the contract level, against Firestore, DynamoDB and Postgres, has not run)
- Level: unit, conformance, contract

#### DATA-10 · Pages

Without `limit`, the page holds every matching document and has no `next`. With it, a page holds at
most `limit` documents, exactly `limit` unless it is the last, and has `next` unless it is the last.
The page after a full one may be empty. The order of documents is the adapter's, the same for every
page of one query. Across the pages of one query, a document that matches and is not changed while
they are read appears exactly once; a document created, deleted or changed meanwhile may appear or
not.

- Test: `packages/adapter-aws/src/database/runtime.test.ts`, `packages/adapter-aws/test/conformance.test.ts`, `packages/adapter-gcp/test/conformance.test.ts`, `packages/adapter-postgres/test/conformance.test.js`, `packages/conformance/src/database.js`, `packages/contracts/src/database/query.test.js` (unverified: the contract level, against Firestore, DynamoDB and Postgres, has not run)
- Level: unit, conformance, contract

#### DATA-11 · A query the store cannot serve

When the store refuses a query until it is configured for it, such as a Firestore query that needs a
composite index, `getCollection` throws `UnsupportedQueryError` (DATA-12), whose message is
`database/unsupported-query: <the store's reason>`, the reason carrying what to configure when the
store says.

- Test: `packages/adapter-gcp/src/database/runtime.test.ts`
- Level: unit

#### DATA-13 · Searching text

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

#### DATA-12 · Errors

`@genoacms/contracts/database` exports two error classes, recognized by their `name` (as
`contracts/storage.md` CD11 recognizes storage errors), and a guard for the first:

| Class | `name` | Message |
| :-- | :-- | :-- |
| `DocumentNotFoundError(reference)` | `DocumentNotFoundError` | `database/not-found: <collection>/<id>` |
| `UnsupportedQueryError(reason)` | `UnsupportedQueryError` | `database/unsupported-query: <reason>` |

`isDocumentNotFound(error)` is `true` for an error named `DocumentNotFoundError`. The other errors of
this contract are `Error`s with the coded messages of DATA-2, DATA-3 and DATA-8; a store's failure
otherwise propagates unchanged.

- Test: `packages/adapter-aws/test/conformance.test.ts`, `packages/adapter-gcp/test/conformance.test.ts`, `packages/adapter-postgres/test/conformance.test.js`, `packages/conformance/src/database.js`, `packages/contracts/src/database/errors.test.js`
- Level: unit
