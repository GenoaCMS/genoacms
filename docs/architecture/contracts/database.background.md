---
type: background
---

# Database contract: background

Why [`database.md`](database.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-12

**Pages in the store's own order, continued with an opaque cursor (DATABASE-8, DATABASE-10).** The
caller chooses neither the order nor an offset; `next` encodes where the store stopped.
*Why:* DynamoDB can only resume a scan from the last key it returned, in an order it chooses;
Firestore orders a query with an inequality by that field first; Postgres can order by anything. An
order every store can keep is the store's own, and a cursor of the last document returned is the
only way to continue it that each can implement without reading the skipped documents again.
*Cost:* no caller-chosen order, so a screen sorting by a field sorts one page. DynamoDB reads every
item it skips, so a query matching few items of a large table costs a full scan, and a page after a
full one may be empty. A document whose sort field changes between pages may appear twice or not at
all.

### D-13

**A condition compares values of one JSON type, and strings by their UTF-8 bytes (DATABASE-9).** A
document whose field is missing, or holds another type, matches no condition on that field.
*Why:* it is the one semantics all three stores share: Firestore filters within a type, DynamoDB
compares a value of another type as false, and Postgres compares typed columns, with the `C`
collation giving byte order. Anything richer, such as case folding or locale order, would differ
between them.
*Cost:* `'10' < '9'`, and a number stored as a string is not found by a numeric condition. No
condition ignores case; a search term may (D-20).

### D-14

**The key is in the data, and only the store writes it (DATABASE-3).** A read returns the key field
equal to `reference.id`; a create ignores it, an update refuses a different value.
*Why:* in SQL and DynamoDB the key is a column or an attribute of the row, and a later composite key
is several of them, so leaving it out of the data would hide part of every row. Letting callers write
it would let a Firestore document carry a key field that disagrees with its ID, as it can today.
*Cost:* Firestore stores the key field as a copy of the document's ID. A schema that lists the key as
required cannot validate a submission to create, which does not have it yet.

### D-15

**The store assigns IDs (DATABASE-4).**
*Why:* Firestore generates an ID when none is given, DynamoDB has none to generate and the adapter
draws a UUID, and a Postgres table may have a default; in each the store or its adapter knows how
to make a unique one, and a caller-chosen ID would need a conditional create in each.
*Cost:* no natural keys: a slug is a field, not the ID.

### D-20

**A search term is matched as strongly as the store can, and the adapter says how (DATABASE-13).**
(RFC-0077.) `search` stands beside `where`, and `textSearch(reference, field)` declares the
match, `prefix`, `contains` or `words`, and whether it ignores case. The adapters of this repository
declare:

| Adapter | Match | Ignores case | How | What it reads |
| :-- | :-- | :-- | :-- | :-- |
| `adapter-gcp` | `prefix` | no | a range on the field (GCP.DATABASE-5) | the matches only |
| `adapter-aws` | `contains` | no | `contains()` in the scan's filter (AWS.DATABASE-5) | the table, until the page is full |
| `adapter-postgres` | `contains` | yes | `ILIKE` | the table, unless the field has a `pg_trgm` index |

*Why:* Firestore's core operations can only match the start of a text, case included. Holding every
store to that would waste what the others do without any preparation, and leaving search out of the
contract would give each store its own. A condition cannot carry it, because D-13 fixes one meaning
of a condition for every store. The strength is declared for a field, not for the adapter, because a
project can prepare one field for a stronger search: Firestore projects keep the words of a text in
an array and query it with `array-contains`, and its Enterprise edition has a text index, in preview
(Google's documentation, read 2026-12-21). Both match whole words, hence `words`, which no adapter
here declares yet.
*Cost:* the same search finds different documents on different stores, and a project that moves to a
weaker one loses matches without an error. The caller has to show the user how a field matches.
`textSearch` is required, so an adapter written elsewhere must add it.

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-11 | 2026-10-28: a collection is listed in pages continued with an opaque cursor: `getCollection(ref, { where, limit, pageToken })` returns `{ documents, next }`. | D-12; DATABASE-8, DATABASE-10 |
| U-12 | 2026-10-28: a query filters with comparisons, `==`, `!=`, `<`, `<=`, `>`, `>=`, on top-level fields, combined with AND. A query the store cannot serve without configuration, such as a Firestore index, is refused with a typed error. | D-13; DATABASE-9, DATABASE-11 |
| U-13 | 2026-10-28: a document's ID always comes from the adapter or its store; a caller cannot choose it. | D-15; DATABASE-4 |
| U-14 | 2026-10-28: the primary key is a read-only part of a document's data: reads include it, equal to the ID, and writes never set it. | D-14; DATABASE-3 |
| U-15 | 2026-10-28: updating a document that does not exist fails with a typed error, `DocumentNotFoundError`, and writes nothing. | DATABASE-6, DATABASE-12 |
| U-16 | 2026-10-28: a document holds JSON values only; any other value is refused before any request. | DATABASE-2 |
| U-17 | 2026-10-28: a document holds only values every store can hold, so it can move between stores unchanged: no array directly inside an array, no number outside DynamoDB's range, no string that is not well-formed Unicode or holds U+0000, nothing circular or sparse (F-65). | DATABASE-2 |
| U-23 | 2026-12-21, RFC-0077: one search contract for every store. A query searches fields for text, and the adapter declares per field how strongly it matches, whole words included, so a weaker store offers a weaker search through the same contract. | D-20; DATABASE-8, DATABASE-13 |

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-51 | **No adapter honours `QueryParams` (DATABASE-8).** Firestore reads every document (`adapter-gcp/database.md` GCP.F-9), DynamoDB scans every item, Postgres selects every row; `limit`, `startAfter` and `conditions` are ignored. Found 2026-10-28 by reading the three adapters at `6b81d4b`. | fixed, RFC-0042 (`9b97ef12`) |
| F-52 | **`QueryParams` cannot be implemented as typed (DATABASE-8).** Every value is a string, `conditions` is a tuple of one, and `startAfter: { field, value }` resumes from a field value, which a DynamoDB scan cannot. Found 2026-10-28 by reading `packages/contracts/src/database/types.d.ts`. | fixed, RFC-0042 (`9b97ef12`) |
| F-53 | **Who chooses an ID differs (DATABASE-4).** Firestore and DynamoDB generate one; Postgres takes the key field of `data`, and returns an `undefined` ID when it is absent. Found 2026-10-28 by reading. | fixed, RFC-0042 (`9b97ef12`) |
| F-54 | **The key field in data differs (DATABASE-3).** DynamoDB strips it from what it reads and overrides it on create; Firestore stores a key field as an ordinary field, which may disagree with the ID; Postgres reads and writes it as a column. Found 2026-10-28 by reading. | fixed, RFC-0042 (`9b97ef12`) |
| F-55 | **Updating a missing document differs (DATABASE-6).** Firestore throws its `NOT_FOUND`, DynamoDB its `ConditionalCheckFailedException`, and Postgres updates no row and succeeds. Found 2026-10-28 by reading. | fixed, RFC-0042 (`9b97ef12`) |
| F-56 | **Postgres reads a missing document as `{ reference, data: undefined }` (DATABASE-5),** not `undefined`. Found 2026-10-28 by reading. | fixed, RFC-0042 (`9b97ef12`) |
| F-57 | **Firestore accepts values that are not JSON (DATABASE-2),** such as a `Date`, which reads back as a Firestore `Timestamp`. Found 2026-10-28 by reading. | fixed, RFC-0042 (`9b97ef12`) |
| F-59 | **DynamoDB sends an empty `ExpressionAttributeValues` (DATABASE-9, AWS.DATABASE-5).** A condition that can never match, `< null`, `!= null` or `< false`, builds a filter with no values and `ExpressionAttributeValues: {}`, which DynamoDB rejects; a query that must answer an empty page throws. Found 2026-10-28 by the falsification audit of RFC-0042, with the stores' clients stubbed and the generated queries read. | fixed, RFC-0042 (`eeabe194`) |
| F-60 | **Firestore throws on a key condition its IDs cannot hold (DATABASE-9, DATABASE-5, DATABASE-7).** `id == 'a/b'`, `id < 'a/b'` and `id == ''` throw the SDK's errors, as do `getDocument` and `deleteDocument` of `''` or `'a/b'`; Postgres throws on `''` too. Found 2026-10-28 by the falsification audit of RFC-0042, with the stores' clients stubbed and the generated queries read. | fixed, RFC-0042 (`eeabe194`) |
| F-61 | **Postgres does not take a field name literally (DATABASE-8, DATABASE-9).** A field `a.b` becomes `"a"."b"` and `*` stays `*`; a field with no column fails with Postgres' `42703` rather than matching nothing, a case the "fixed set of fields" of DATABASE-2 does not state. Found 2026-10-28 by the falsification audit of RFC-0042, with the stores' clients stubbed and the generated queries read. | fixed, RFC-0042 (`eeabe194`) |
| F-62 | **The key field given to a create is checked on two adapters (DATABASE-2, DATABASE-3).** `create(ref, { id: NaN })` succeeds on DynamoDB, which drops the key first, and throws `unsupported-value: id` on Firestore and Postgres, which check every value first. Found 2026-10-28 by the falsification audit of RFC-0042, with the stores' clients stubbed and the generated queries read. | fixed, RFC-0042 (`eeabe194`) |
| F-63 | **An `undefined` key field in an update throws (DATABASE-2, DATABASE-3).** `update(ref, { id: undefined, a: 1 })` throws `database/key-immutable` on all three, though DATABASE-2 omits an `undefined` field. Found 2026-10-28 by the falsification audit of RFC-0042, with the stores' clients stubbed and the generated queries read. | fixed, RFC-0042 (`eeabe194`) |
| F-64 | **DATABASE-8 is partly enforced.** `params` of `null` throws a raw `TypeError`; a string, unknown keys and the old `conditions` and `startAfter` are ignored, returning everything; a sparse `where` throws raw; `limit: 1e21` passes and fails in the store; well-formed forged tokens are accepted, and one that does not fit the query fails raw on Firestore and Postgres. "A `pageToken` this adapter did not issue" cannot be checked for an unsigned token. Found 2026-10-28 by the falsification audit of RFC-0042, with the stores' clients stubbed and the generated queries read. | fixed, RFC-0042 (`eeabe194`) |
| F-65 | **Values DATABASE-2 permits fail in a store.** DynamoDB holds numbers of at most 38 digits between about 1E-130 and 1E+126, so `1e200` and `5e-324` are refused by the store; Firestore refuses an array directly inside an array, which the conformance document contains; Postgres refuses U+0000; a lone surrogate is compared as U+FFFD; circular input overflows the stack, and sparse arrays pass the check. Found 2026-10-28 by the falsification audit of RFC-0042, with the stores' clients stubbed and the generated queries read. | fixed, RFC-0042 (`eeabe194`) |
| F-66 | **The suite leaves orderings and paging paths unpinned (DATABASE-9, DATABASE-10).** No condition compares non-ASCII strings, negative numbers or `-0` in the suite, so a mutant comparing UTF-16 code units passes; paging is tested with equality conditions and 7 documents at `limit: 3` only, never with `limit: 1`, a limit at or above the matches, or an inequality, the paths of Firestore's in-process filter and DynamoDB's resume inside a scan page. Found 2026-10-28 by the falsification audit of RFC-0042, with the stores' clients stubbed and the generated queries read. | fixed, RFC-0042 (tests `1ca2c2eb`) |

## Verification

The statements are checked from three sides:

- **`unit`:** each adapter's runtime against its mocked client, `@genoacms/contracts`' errors, and
  `query.js` (`checkValues`, `checkQuery`, `matches`, the tokens).
- **`conformance`:** the suite of `contracts/conformance.md` CONFORMANCE-2 for databases, against the in-memory
  adapter and one mutant of it per test (D-5). It passes.
- **`contract`:** the same suite against Firestore, DynamoDB and Postgres. **Not run** for this
  version: the adapters' blocks are skipped without `GENOACMS_TEST_GCP`, `GENOACMS_TEST_AWS` and
  `GENOACMS_TEST_POSTGRES`, so every statement whose Level names `contract` says so in its Test line.

The second falsification audit of the amendment (workflow 3.3, §8.2) has not run; RFC-0042 is
`auditing` until it does.

**S-8.** 2026-10-28, falsification audit of DATABASE-1 to DATABASE-12, GCP.DATABASE-4 to GCP.DATABASE-7 and AWS.DATABASE-4 to AWS.DATABASE-7, by an
agent that wrote none of the code, with the stores' clients stubbed, Firestore queries built offline
and SQL generated with knex; nothing ran against a store. The shared matching, DynamoDB's booleans and
resume key, Postgres' typed comparisons and keyset paging, Firestore's page loop and the refusal of
tokens across adapters held. Counterexamples: F-59 to F-66.

## History

The contract was written on 2026-10-28 from the types of `packages/contracts/src/database/`, the
Specifications of the GCP and AWS adapters, and a reading of the three adapters at `6b81d4b`. RFC-0042
implemented it in `9b97ef12` (tests `c648abcb`). Its falsification audit (S-8) found F-59 to F-66; the
amendment of the same RFC fixed them in `eeabe194` (tests `1ca2c2eb`), and U-17 and DATABASE-2 to DATABASE-10
were amended with it. The digit limit of DynamoDB was left out of DATABASE-2, since a JavaScript number
never reaches it.
