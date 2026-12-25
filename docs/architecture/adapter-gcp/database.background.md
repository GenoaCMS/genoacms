---
type: background
---

# GCP database: Firestore: background

Why [`database.md`](database.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-19

**Names pass through unchanged (DATABASE-3).** A GenoaCMS collection is the Firestore collection of the same
name. So any collection name reaches Firestore. The Firestore identity store
([`authentication-firestore.md`](authentication-firestore.md) D-10) therefore lives in a separate Firestore database that no
`databases` entry names, not in a reserved collection, because the operator, who defines every collection in the config
and in `.genoacms/collections`, could name one after it by mistake (F-28). CMS users define none.
*Cost:* Firestore reserves names matching `__.*__`. A collection the operator gives such a name fails at
its first write, with Firestore's error rather than a GenoaCMS one.

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-9 | **`getCollection` reads a whole collection** (DATABASE-5): every document in one call, with no paging and no limit. Cost and latency grow with the collection, and a large one can exceed the function's memory. The contract offers no paging, so the fix belongs to the contract first. | fixed, RFC-0042 (`9b97ef12`) |
| F-13 | *History.* **The runtime's methods were untested by unit tests.** Only construction (DATABASE-2) was. DATABASE-3 to DATABASE-7 relied on the opt-in conformance suite alone. | fixed, RFC-0024 |
| F-31 | **DATABASE-5 and DATABASE-7 are effectively unverified at `contract`.** Their only contract-level test is `packages/adapter-gcp/test/conformance.test.ts`, the database conformance suite, which passes a listing that misses the document and an update that changes nothing ([`contracts/conformance.md`](../contracts/conformance.md) CONTRACT.F-7). The unit tests still check both against the mocked SDK. Found 2026-10-02. | fixed, RFC-0042 (`c648abcb`): the suite now checks both; its contract run is pending |
| F-28 | **The reason for DATABASE-3's decision assumes that CMS users define collections.** They cannot: core only reads definitions from `.genoacms/collections`, which the operator writes (author, 2026-09-30). A reserved collection name is therefore at risk only from an operator's mistake. | fixed: the reason corrected |

| F-47 | *History.* **A condition that the key equals an ID fails beside an inequality on another field.** Breaks CONTRACT.DATABASE-9: `getCollection` throws Firestore's `INVALID_ARGUMENT`, "Equality on key is not allowed if there are other inequality fields", and no index helps. An MCP agent's `list_documents` meets it today. Cause: the adapter sends both to Firestore, and the conformance suite never combines them. Found 2026-12-22 by a read-only query against the project `genoacms` for RFC-0077. | fixed, RFC-0077 (`708a6793`) |

## Verification

The opt-in conformance suite (`test/conformance.test.ts`, `GENOACMS_TEST_GCP=1`) runs
`@genoacms/conformance`'s database cases against real Firestore with the operator's ADC.

## History

*History.* Firestore support predates the monorepo. RFC-0007 moved the bodies into the runtime
unchanged, with one client per provider, so two databases or two projects can be served at once.
RFC-0042 (`9b97ef12`) made it serve the database contract: paged and filtered queries, the key field in the data, typed errors; its amendment (`eeabe194`) added the IDs Firestore cannot hold, the strict tokens and the `undefined` key.
