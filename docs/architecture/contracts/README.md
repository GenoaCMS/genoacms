---
type: architecture-index
title: Service contracts
prefix: C
codes: []
verified: 7174f7f
---

# Service contracts

## Design

### Overview

`@genoacms/contracts` holds what every adapter implements and core consumes: the adapter model
(descriptors, runtimes, the references that fill credential options, the registries that type each
provider entry) and one contract per service. An adapter depends on this package alone, so a
third-party adapter needs nothing else to be written (CU18).

These documents follow the Spec Workflow ([`docs/WORKFLOW.md`](../../WORKFLOW.md)). The ID prefix is
`C`.

```mermaid
flowchart LR
  core[GenoaCMS core] -->|consumes| authentication & storage & database & logging
  adapters[Adapters] -->|implement| authentication & storage & database & logging
  adapters -->|follow| model
  subgraph contracts ["@genoacms/contracts"]
    model[Adapter model]
    authentication[Authentication]
    storage[Storage]
    database[Database]
    logging[Logging]
  end
  conformance["@genoacms/conformance"] -->|runs against| adapters
  conformance -.->|checks| storage & database & authentication & logging
  click model "adapter-model.md"
  click authentication "authentication.md"
  click storage "storage.md"
  click database "database.md"
  click logging "logging.md"
  click conformance "conformance.md"
```

### Documents

| Document | Codes | Covers | State |
| :-- | :-- | :-- | :-- |
| [`adapter-model.md`](adapter-model.md) | MOD | descriptors and runtimes, references, registries, packages and their dependency direction | conforming since 2026-11-26; current (RFC-0062) |
| [`authentication.md`](authentication.md) | AUTHN | signing in step by step, `getIdentity`, and what core does with them: the login page, sign-in and its limits, session revalidation | conforming |
| [`storage.md`](storage.md) | STOR | the ten storage methods, names and directories, conditional writes and versions, failures | conforming; every statement `unverified` |
| [`conformance.md`](conformance.md) | CONF | `@genoacms/conformance`: the suites every adapter of a service runs | conforming |
| [`database.md`](database.md) | DATA | the five database methods, values and the key, queries and pages, failures | conforming; current (RFC-0042), contract level not run |
| [`logging.md`](logging.md) | LOGS | writing durable structured log records, retention | current, RFC-0051 |
| secrets, language, deployment | — | not specified yet: `packages/contracts/src/<service>/` and `packages/internal` (language) are the only description | none |

### Decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| CU1 | 2026-10-02: a method enters a service contract only when every adapter of that service can implement it, the services a first-party adapter targets included. A method only some can implement waits, or becomes an optional capability (CD1). | CD1; [`authentication.md`](authentication.md) |

**CD1. What only some adapters can do is an optional capability, offered whole or not at all.** No
capability exists yet.
*Why:* a mandatory method that some service cannot implement (a write on the array adapter's
read-only secret, a password reset on a store that sends no email) would be implemented by throwing,
and core could not tell an unsupported method from a failure. A capability is a property of the
adapter's instance, present or absent, so core decides what to offer from the provider itself.
*Cost:* core has to handle every combination of providers with and without a capability, and each
capability needs its own conformance suite.

### History

*History.* The contracts lived in `@genoacms/cloudabstraction`, beside a config loader and a build tool,
until the 2026-09 redesign moved them into `@genoacms/contracts` with their signatures unchanged
(RFC-0001, [`configuration.md`](../configuration.md) History). On 2026-10-02 the adapter model moved
out of `configuration.md` into this directory, and the authentication contract and the conformance suites got a Specification. On 2026-10-18 the storage contract got one, written from the types and the adapters.

### Register

Every `C` ID, where it lives, and its state.

| ID | Summary | State | Document |
| :-- | :-- | :-- | :-- |
| CU1 | A method enters a contract only when every adapter can implement it | decided | README |
| CU2 | Credentials are user credentials; `GENOACMS_CREDENTIALS`, `users` | current | [`authentication.md`](authentication.md) |
| CU3 | `getIdentity`, and rejections that carry a reason | decided | [`authentication.md`](authentication.md) |
| CU4 | Providers one at a time; core limits failed sign-ins (5 per pair, 50 per address, 15 min) | decided; the trial of providers ended with CU25, RFC-0079 | [`authentication.md`](authentication.md) |
| CU5 | A missing object is `ObjectNotFoundError`, `storage/not-found` | current | [`storage.md`](storage.md) |
| CU8 | Deleting a missing object fails with `storage/not-found` | current | [`storage.md`](storage.md) |
| CU6 | The MinIO adapter is brought to the storage contract by an RFC | current | [`storage.md`](storage.md) |
| CU7 | `gzip` is removed from `UploadOptions` | current | [`storage.md`](storage.md) |
| CU9 | A directory's name is `''` or ends in `/`; other names are refused | current | [`storage.md`](storage.md) |
| CU10 | A listing is continued with an opaque page token | current | [`storage.md`](storage.md) |
| CD1 | What only some adapters can do is an optional capability | decided, none yet | README |
| CD2 | Sessions are revalidated with `getIdentity` at each refresh | new | [`authentication.md`](authentication.md) |
| CD3 | A rejection carries its reason; users see one message for a wrong password and a disabled account | new | [`authentication.md`](authentication.md) |
| CD7 | Core limits failed sign-ins per email and address, and per address | decided | [`authentication.md`](authentication.md) |
| CD4 | A suite test checks only contract statements, and carries their IDs | new | [`conformance.md`](conformance.md) |
| CD5 | Each suite assertion is shown to fail against a mutant | current | [`conformance.md`](conformance.md) |
| CD6 | Suites use per-run names and clean up | new | [`conformance.md`](conformance.md) |
| CD8 | A conditional write on one object is the only concurrency primitive | current | [`storage.md`](storage.md) |
| CD9 | A version is an opaque token | current | [`storage.md`](storage.md) |
| CD10 | A directory is a prefix ending in `/`; how an empty one is kept is the adapter's | current | [`storage.md`](storage.md) |
| CD11 | A refused conditional write is recognized by the error's name | current | [`storage.md`](storage.md) |
| CF1 | Nothing limits failed sign-ins | fixed, RFC-0031 (`a0d23228`) | [`authentication.md`](authentication.md) |
| CF2 | The array adapter compares plain-text passwords, not in constant time | open | [`authentication.md`](authentication.md) |
| CF3 | Every password is sent to every provider | fixed, RFC-0079 | [`authentication.md`](authentication.md) |
| CF4 | A provider failure reads as a wrong password | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| CF5 | A disabled user keeps an open session until its family expires | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| CF6 | The storage suite's read check could not fail its test | fixed, `f22136c` | [`conformance.md`](conformance.md) |
| CF7 | The database suite never checks the update or the listing | fixed, RFC-0042 (`c648abcb`) | [`conformance.md`](conformance.md) |
| CF8 | Nothing checks that a suite fails a non-conforming adapter | fixed, RFC-0030, RFC-0037, RFC-0042, RFC-0051 | [`conformance.md`](conformance.md) |
| CF9 | The storage suite writes a fixed name and may leave it behind | fixed, RFC-0037 | [`conformance.md`](conformance.md) |
| CF10 | A refresh can skip revalidation and every test still passes | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| CF11 | The recorded provider is tested only at sign-in, and against the conventional key | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| CU11 | A collection is listed in pages continued with an opaque cursor | decided | [`database.md`](database.md) |
| CU12 | A query filters with comparisons on top-level fields, combined with AND | decided | [`database.md`](database.md) |
| CU13 | A document ID comes from the adapter or its store | decided | [`database.md`](database.md) |
| CU14 | The key is a read-only part of a document's data | decided | [`database.md`](database.md) |
| CU15 | Updating a missing document throws `DocumentNotFoundError` | decided | [`database.md`](database.md) |
| CU16 | A document holds JSON values only | decided | [`database.md`](database.md) |
| CU17 | A document holds only values every store can hold | decided | [`database.md`](database.md) |
| CU18 | The packages are `@genoacms/contracts` and `@genoacms/config` | decided | [`adapter-model.md`](adapter-model.md) |
| CD12 | Pages in the store's own order, continued with an opaque cursor | new | [`database.md`](database.md) |
| CD13 | A condition compares values of one JSON type, strings by UTF-8 bytes | new | [`database.md`](database.md) |
| CD14 | The key is in the data, and only the store writes it | new | [`database.md`](database.md) |
| CD15 | The store assigns IDs | new | [`database.md`](database.md) |
| CD16 | Adapters are a descriptor and a runtime | current | [`adapter-model.md`](adapter-model.md) |
| CD17 | Adapter runtimes are loaded by bare specifier, not bundled | current | [`adapter-model.md`](adapter-model.md) |
| CU19 | The logging contract is write-only (`write` only) | current, RFC-0051 | [`logging.md`](logging.md) |
| CU20 | A logging adapter's retention option applies only where the provider has none | current, RFC-0051 | [`logging.md`](logging.md) |
| CU21 | A storage service permission denial is `StorageAccessDeniedError`, `storage/access-denied` | current, RFC-0060 | [`storage.md`](storage.md) |
| CU22 | Contracts, conformance and authentication hygiene (type tests, `isRejection`, array adapter, suite gaps) | decided, RFC-0062 | [`authentication.md`](authentication.md) |
| CD18 | A log record carries `at`, `severity`, `category` and optional `labels` beside an opaque JSON `payload` | current, RFC-0051 | [`logging.md`](logging.md) |
| CD19 | Records are written one at a time, bounded to 64 KiB | current, RFC-0051 | [`logging.md`](logging.md) |
| CU23 | One search contract, its strength declared per field by the adapter | decided, RFC-0077 | [`database.md`](database.md) |
| CD20 | A search term is matched as strongly as the store can, and the adapter says how | decided, RFC-0077 | [`database.md`](database.md) |
| CU24 | Signing in is a series of steps the adapter declares | decided, RFC-0079 | [`authentication.md`](authentication.md) |
| CU25 | The user chooses the provider | decided, RFC-0079 | [`authentication.md`](authentication.md) |
| CU26 | A second factor is the service's concern; the CMS never does a service's work | decided, RFC-0079 | [`authentication.md`](authentication.md) |
| CU27 | Passkeys: keys in core, set up through a setup link | decided, RFC-0085 to RFC-0087 | [`authentication.md`](authentication.md), [`passkeys.md`](../passkeys.md) |
| CD21 | A step says what the user does, not which factor it is | current, RFC-0079 | [`authentication.md`](authentication.md) |
| CD22 | The user picks the provider, and only that one is asked | current, RFC-0079 | [`authentication.md`](authentication.md) |
| CD23 | A sign-in under way is kept in the default bucket, signed | current, RFC-0079 | [`authentication.md`](authentication.md) |
| CD24 | Wrong codes are limited per account | current, RFC-0079 | [`authentication.md`](authentication.md) |
| CD25 | Passkeys are a provider of core's own, behind the same contract | new | [`authentication.md`](authentication.md), [`passkeys.md`](../passkeys.md) |
| CF51 | No adapter honours `QueryParams` | fixed, RFC-0042 (`9b97ef12`) | [`database.md`](database.md) |
| CF52 | `QueryParams` cannot be implemented as typed | fixed, RFC-0042 (`9b97ef12`) | [`database.md`](database.md) |
| CF53 | Who chooses an ID differs | fixed, RFC-0042 (`9b97ef12`) | [`database.md`](database.md) |
| CF54 | The key field in data differs | fixed, RFC-0042 (`9b97ef12`) | [`database.md`](database.md) |
| CF55 | Updating a missing document differs | fixed, RFC-0042 (`9b97ef12`) | [`database.md`](database.md) |
| CF56 | Postgres reads a missing document as `data: undefined` | fixed, RFC-0042 (`9b97ef12`) | [`database.md`](database.md) |
| CF57 | Firestore accepts values that are not JSON | fixed, RFC-0042 (`9b97ef12`) | [`database.md`](database.md) |
| CF58 | The Postgres adapter has no Specification of its own | open; RFC-0042 | [`database.md`](database.md) |
| CF59 | DynamoDB sends an empty `ExpressionAttributeValues` | fixed, RFC-0042 (`eeabe194`) | [`database.md`](database.md) |
| CF60 | Firestore throws on a key condition its IDs cannot hold | fixed, RFC-0042 (`eeabe194`) | [`database.md`](database.md) |
| CF61 | Postgres does not take a field name literally | fixed, RFC-0042 (`eeabe194`) | [`database.md`](database.md) |
| CF62 | The key field given to a create is checked on two adapters | fixed, RFC-0042 (`eeabe194`) | [`database.md`](database.md) |
| CF63 | An `undefined` key field in an update throws | fixed, RFC-0042 (`eeabe194`) | [`database.md`](database.md) |
| CF64 | DATA-8 is partly enforced | fixed, RFC-0042 (`eeabe194`) | [`database.md`](database.md) |
| CF65 | Values DATA-2 permits fail in a store | fixed, RFC-0042 (`eeabe194`) | [`database.md`](database.md) |
| CF66 | The suite leaves orderings and paging paths unpinned | fixed, RFC-0042 (tests `1ca2c2eb`) | [`database.md`](database.md) |
| CF67 | No release proves the adapter model's types | fixed, RFC-0062 (`4dcc3bbc`) | [`adapter-model.md`](adapter-model.md) |
| CF68 | No test pins the logging types or that `defineLoggingAdapter` leaves its argument alone | fixed, RFC-0051 | [`logging.md`](logging.md) |
| CF69 | The logging mutants miss `at`, `severity` and escaping, and do not pin 64 KiB | fixed, RFC-0051 | [`conformance.md`](conformance.md) |
| CF70 | CONF-6 promises one failing test per mutant; mutants name several | fixed, RFC-0051 | [`conformance.md`](conformance.md) |
| CF71 | The paging test misses its inequality mutant at random | fixed, RFC-0042 (`e29ff213`) | [`conformance.md`](conformance.md) |
| CF72 | A form whose body is damaged is answered with a server error | open | [`authentication.md`](authentication.md) |
| CF73 | An unreadable account store reads as wrong details at sign-in | fixed, RFC-0081 (`2f6b9b22`) | [`authentication.md`](authentication.md) |
| CF74 | A short storage outage signs people out for good | fixed, RFC-0082 (`1e76a5a0`) | [`authentication.md`](authentication.md) |
| CF75 | Anyone can delete JSON files of the default bucket, without signing in | fixed, RFC-0083 (`806f54b6`) | [`authentication.md`](authentication.md) |
| CF76 | Right details end in an error page, while sessions cannot be stored | fixed, RFC-0079 (`eb06e2c1`) | [`authentication.md`](authentication.md) |
| CS8 | Falsification audit of the database contract | current | [`database.md`](database.md) |
| CS9 | The adapter model's Specification from the types | current | [`adapter-model.md`](adapter-model.md) |
| CS10 | Falsification audit of RFC-0051's statements | run 2026-11-29 at `6626c366`; CF68 to CF70 and findings in five other documents | [`logging.md`](logging.md) |
| CS11 | Falsification audit of RFC-0031 and RFC-0062 | run 2026-12-12 at `a0d23228` and `4dcc3bbc`; test gaps closed in `a3d92c4f` | [`authentication.md`](authentication.md) |
| CF12 | Parts of the sign-in trial that no test checks | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| CF13 | Revalidation of a family without a provider is checked with no failure | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| CF14 | The array adapter's `getIdentity` is tested only with its own subject and an unknown one | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| CF15 | The authentication suite checks neither the email nor when `disabled` may be reported | fixed, RFC-0030 | [`conformance.md`](conformance.md) |
| CF16 | Parts of the sign-in trial that CS2 found untested | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| CF17 | `login`'s joins to authorization and to the session are tested with one scenario each | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| CF18 | Parts of revalidation that CS2 found untested | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| CF19 | Host test 13 cannot see late construction or a cut list | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| CF20 | The authentication suite tries few inputs, once each | fixed, RFC-0030 | [`conformance.md`](conformance.md) |
| CF21 | A gone identity's family can stay in storage | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| CF22 | Parts of sign-in and revalidation that CS3 found untested | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| CF23 | The authentication suite still samples few inputs | fixed, RFC-0030 | [`conformance.md`](conformance.md) |
| CF24 | A refresh that loses its write race carries the old email | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| CF25 | A provider that answers `null` to `authenticate` crashes the sign-in | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| CF26 | A malformed rejection stopped the trial | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| CF27 | Parts of the third amendment that CS4 found untested | fixed, RFC-0062 (`4dcc3bbc`) | [`authentication.md`](authentication.md) |
| CF28 | The authentication suite catches some faults only by chance, and others not at all | fixed, RFC-0062 (`4dcc3bbc`) | [`conformance.md`](conformance.md) |
| CF29 | The authentication suite's tests outlast vitest's default timeout against a real provider | fixed, RFC-0030 | [`conformance.md`](conformance.md) |
| CF30 | A user with a second factor enrolled cannot sign in with Identity Platform | fixed for a code from an app, RFC-0079, RFC-0080; SMS left out, GU17 | [`authentication.md`](authentication.md) |
| CF31 | The array adapter's construction errors carry no `authentication/` prefix, and one names emails | fixed, RFC-0033 | [`authentication.md`](authentication.md) |
| CF32 | The array adapter's `getIdentity` finds an entry that cannot sign in | fixed, RFC-0033 | [`authentication.md`](authentication.md) |
| CF33 | `@genoacms/contracts`' tests and type checks do not run in CI | fixed, RFC-0033 | [`authentication.md`](authentication.md) |
| CF34 | `isRejection` is exported, unspecified, and accepts any `rejected` value | fixed, RFC-0062 (`4dcc3bbc`) | [`authentication.md`](authentication.md) |
| CF35 | No test checks that `second-factor-required` is reported only for the right password | fixed, RFC-0062 (`4dcc3bbc`) | [`authentication.md`](authentication.md) |
| CF36 | The array adapter's behavior that no statement covers | fixed, RFC-0062 (`4dcc3bbc`) | [`authentication.md`](authentication.md) |
| CF37 | The authentication suite refuses a throttled `getIdentity` | fixed, RFC-0033 | [`conformance.md`](conformance.md) |
| CF38 | The authentication suite requires the same answer on every call | fixed, RFC-0062 (`4dcc3bbc`) | [`conformance.md`](conformance.md) |
| CF39 | The mutant test is titled CONF-4, whose text does not state it | fixed, RFC-0062 (`4dcc3bbc`) | [`conformance.md`](conformance.md) |
| CF40 | The mutant test can fail its run with an unhandled vitest timeout | fixed | [`conformance.md`](conformance.md) |
| CF41 | The conformance package's behavior that no statement covers, and a stale README | fixed, RFC-0062 (`4dcc3bbc`) | [`conformance.md`](conformance.md) |
| CF42 | Parts of sign-in and revalidation that CS6 found untested | fixed, RFC-0033 | [`authentication.md`](authentication.md) |
| CF43 | The authentication suite ignores the answers to wrong passwords in its sequence, and tries no transforms | fixed, RFC-0062 (`4dcc3bbc`) | [`conformance.md`](conformance.md) |
| CF44 | A missing object is not told apart from a failure, and adapters differ | fixed, RFC-0037 | [`storage.md`](storage.md) |
| CF45 | Deleting a missing object succeeds on AWS and fails on GCP | fixed, RFC-0037 | [`storage.md`](storage.md) |
| CF46 | A listing cannot be continued | fixed, RFC-0037 | [`storage.md`](storage.md) |
| CF47 | `gzip` is honored by the GCP adapter only | fixed, RFC-0037 | [`storage.md`](storage.md) |
| CF48 | The contract does not say whether a directory's name ends in `/` | fixed, RFC-0037 | [`storage.md`](storage.md) |
| CF49 | `@genoacms/adapter-minio` does not conform | fixed, RFC-0037 | [`storage.md`](storage.md) |
| CF50 | The storage suite checks 5 of 15 statements; its in-memory adapter does not conform | fixed, RFC-0037 | [`storage.md`](storage.md) |
| CS1 | Falsification audit of AUTHN-2 to AUTHN-7 and CONF-4 at `5dcc69f` | recorded | [`authentication.md`](authentication.md) |
| CS2 | Falsification audit of AUTHN-5 to AUTHN-7 and CONF-4 as amended, at `f7294c4` | recorded | [`authentication.md`](authentication.md) |
| CS3 | Falsification audit of AUTHN-5, AUTHN-7 and CONF-4 as amended again, at `eea34d9` | recorded | [`authentication.md`](authentication.md) |
| CS4 | Falsification audit of the third amendment's clauses, at `0c20ed9` | recorded | [`authentication.md`](authentication.md) |
| CS5 | Drift audit of AUTHN-1 to AUTHN-7, CONF-1 and CONF-4 at `9f43931` | recorded | [`authentication.md`](authentication.md) |
| CS6 | Falsification audit of AUTHN-2 to AUTHN-7 and CONF-4 at `9f43931` | recorded | [`authentication.md`](authentication.md) |
| CS7 | Review and falsification audit of AUTHN-3, AUTHN-4 and CONF-4 as changed by RFC-0033 | recorded | [`authentication.md`](authentication.md) |
| CQ1 | Where are failed sign-ins limited? | answered by CU4, CD7 | [`authentication.md`](authentication.md) |
| CQ2 | How are users created and changed from the CMS? | recommendation: an optional capability | [`authentication.md`](authentication.md) |
| CJ1 | Sign in | current | [`authentication.md`](authentication.md) |
| CJ2 | Stay signed in | current | [`authentication.md`](authentication.md) |
| CJ3 | Reach the admin area | current | [`authentication.md`](authentication.md) |

## Specification

None.
