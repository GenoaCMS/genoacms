---
type: background
---

# AWS database: DynamoDB: background

Why [`database.md`](database.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-13

**A table per collection, prepared by the operator (U-2; DATABASE-2).** A collection is the DynamoDB table
of the same name, with a partition key named after the collection's `primaryKey.key`, of type string,
and no sort key. The operator creates it when defining the collection. The adapter never creates,
changes or deletes a table.
*Why:* no CMS user can create a collection (U-2), so a table exists before anything reads it, and the
runtime role needs no right over tables themselves.
*Cost:* a collection defined without its table fails on first use with DynamoDB's
`ResourceNotFoundException`. Each table is provisioned, and billed, separately. The operator must
use the key name the collection declares.

### D-3

**Only string keys (DATABASE-2, DATABASE-4).** A collection whose `primaryKey.schema.type` is not
`'string'` is refused.
*Why:* the contract's document IDs are strings, and the adapter generates them as UUIDs, which a
number key cannot hold (F-13).
*Cost:* an existing table with a number key cannot be served.

### D-14

**Reads are strongly consistent (DATABASE-5, DATABASE-6).** A document read right after its write returns
that write.
*Why:* an editor who saves and reloads must see the save. Firestore gives that by default.
*Cost:* a strongly consistent read costs twice an eventually consistent one.

### D-15

**Documents are plain JSON (DATABASE-3).** Strings, finite numbers, booleans, `null`, arrays and plain
objects. Numbers are read back as JavaScript numbers.
*Cost:* DynamoDB's sets and binary values are not supported, and a number stored by another tool with
more precision than a JavaScript number is rounded when read. An item holds at most 400 KB.

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-8 | **`getCollection` reads only the first page** (DATABASE-5). A single `Scan` returns at most 1 MB, and `LastEvaluatedKey` is ignored, so a larger collection is silently truncated. | fixed, RFC-0026 |
| F-9 | **`getDocument` of a missing document throws** `document-fetching-failed` (DATABASE-6), where the contract resolves `undefined`. | fixed, RFC-0026 |
| F-10 | **`updateDocument` replaces the whole item, and creates a missing one** (DATABASE-7). It sends `PutItem`, so fields not given are deleted, and updating a document that does not exist creates it. Firestore merges and fails on a missing document. | fixed, RFC-0026 |
| F-11 | **`createDocument` can overwrite a document** (DATABASE-4). The data is spread after the generated ID, so data carrying the key field replaces the ID, and `PutItem` has no condition, so it overwrites an existing document of that ID. | fixed, RFC-0026 |
| F-12 | **Snapshots disagree on the key attribute** (DATABASE-5, DATABASE-6). `getCollection` returns it inside `data`, `getDocument` removes it. | fixed, RFC-0026 |
| F-13 | **Numeric keys and non-JSON numbers fail late** (DATABASE-3, D-3). A number-key collection gets a UUID in its `N` key, which DynamoDB rejects, and `NaN` or `Infinity` become the string `"NaN"` or `"Infinity"` in an `N` value, which DynamoDB rejects. An `undefined` field throws `unsupported-type` instead of being omitted. | fixed, RFC-0026 |
| F-21 | **An update with no field to set succeeded on a missing document** (DATABASE-7, S-5). With empty data, or only `undefined` fields, no `UpdateItem` was sent, so the missing document went unreported. | fixed, RFC-0026 |
| F-22 | **A key field with an unsupported value failed a create** (DATABASE-4, S-5). The data was converted before the key was overridden, so `{ id: NaN }` threw `database/unsupported-value` although DATABASE-4 overrides the key field. | fixed, RFC-0026 |

## Verification

- The opt-in conformance suite (`test/conformance.test.js`, `GENOACMS_TEST_AWS=1`) runs `@genoacms/conformance`'s database cases against a real table named by `GENOACMS_TEST_AWS_TABLE`, with the key `id`.

## History

*History.* DynamoDB support dates from 2023-10. RFC-0007 moved the bodies into the runtime unchanged,
with one client per provider. RFC-0026 (2026-10-01) brought it to this Specification: paged consistent scans, conditional creates and merging updates, string keys only (F-8 to F-13, F-21, F-22).
RFC-0042 (`9b97ef12`) made it serve the database contract: filtered, paged scans, the key attribute kept in the data, typed errors; its amendment (`eeabe194`) added the empty value map, the strict tokens and the `undefined` key.
