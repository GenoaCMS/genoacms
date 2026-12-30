---
type: background
---

# Service contracts: background

Why [`README.md`](README.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-1

**What only some adapters can do is an optional capability, offered whole or not at all.** No
capability exists yet.
*Why:* a mandatory method that some service cannot implement (a write on the array adapter's
read-only secret, a password reset on a store that sends no email) would be implemented by throwing,
and core could not tell an unsupported method from a failure. A capability is a property of the
adapter's instance, present or absent, so core decides what to offer from the provider itself.
*Cost:* core has to handle every combination of providers with and without a capability, and each
capability needs its own conformance suite.

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-1 | 2026-10-02: a method enters a service contract only when every adapter of that service can implement it, the services a first-party adapter targets included. A method only some can implement waits, or becomes an optional capability (D-1). | D-1; [`authentication.md`](authentication.md) |

## History

*History.* The contracts lived in `@genoacms/cloudabstraction`, beside a config loader and a build tool,
until the 2026-09 redesign moved them into `@genoacms/contracts` with their signatures unchanged
(RFC-0001, [`configuration.md`](../configuration.md) History). On 2026-10-02 the adapter model moved
out of `configuration.md` into this directory, and the authentication contract and the conformance suites got a Specification. On 2026-10-18 the storage contract got one, written from the types and the adapters.

## Register

Every `C` ID, where it lives, and its state.

| ID | Summary | State | Document |
| :-- | :-- | :-- | :-- |
| U-1 | A method enters a contract only when every adapter can implement it | decided | README |
| U-2 | Credentials are user credentials; `GENOACMS_CREDENTIALS`, `users` | current | [`authentication.md`](authentication.md) |
| U-3 | `getIdentity`, and rejections that carry a reason | decided | [`authentication.md`](authentication.md) |
| U-4 | Providers one at a time; core limits failed sign-ins (5 per pair, 50 per address, 15 min) | decided; the trial of providers ended with U-25, RFC-0079 | [`authentication.md`](authentication.md) |
| U-5 | A missing object is `ObjectNotFoundError`, `storage/not-found` | current | [`storage.md`](storage.md) |
| U-8 | Deleting a missing object fails with `storage/not-found` | current | [`storage.md`](storage.md) |
| U-6 | The MinIO adapter is brought to the storage contract by an RFC | current | [`storage.md`](storage.md) |
| U-7 | `gzip` is removed from `UploadOptions` | current | [`storage.md`](storage.md) |
| U-9 | A directory's name is `''` or ends in `/`; other names are refused | current | [`storage.md`](storage.md) |
| U-10 | A listing is continued with an opaque page token | current | [`storage.md`](storage.md) |
| D-1 | What only some adapters can do is an optional capability | decided, none yet | README |
| D-2 | Sessions are revalidated with `getIdentity` at each refresh | new | [`authentication.md`](authentication.md) |
| D-3 | A rejection carries its reason; users see one message for a wrong password and a disabled account | new | [`authentication.md`](authentication.md) |
| D-7 | Core limits failed sign-ins per email and address, and per address | decided | [`authentication.md`](authentication.md) |
| D-4 | A suite test checks only contract statements, and carries their IDs | new | [`conformance.md`](conformance.md) |
| D-5 | Each suite assertion is shown to fail against a mutant | current | [`conformance.md`](conformance.md) |
| D-6 | Suites use per-run names and clean up | new | [`conformance.md`](conformance.md) |
| D-8 | A conditional write on one object is the only concurrency primitive | current | [`storage.md`](storage.md) |
| D-9 | A version is an opaque token | current | [`storage.md`](storage.md) |
| D-10 | A directory is a prefix ending in `/`; how an empty one is kept is the adapter's | current | [`storage.md`](storage.md) |
| D-11 | A refused conditional write is recognized by the error's name | current | [`storage.md`](storage.md) |
| F-1 | Nothing limits failed sign-ins | fixed, RFC-0031 (`a0d23228`) | [`authentication.md`](authentication.md) |
| F-2 | The array adapter compares plain-text passwords, not in constant time | open | [`authentication.md`](authentication.md) |
| F-3 | Every password is sent to every provider | fixed, RFC-0079 | [`authentication.md`](authentication.md) |
| F-4 | A provider failure reads as a wrong password | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| F-5 | A disabled user keeps an open session until its family expires | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| F-6 | The storage suite's read check could not fail its test | fixed, `f22136c` | [`conformance.md`](conformance.md) |
| F-7 | The database suite never checks the update or the listing | fixed, RFC-0042 (`c648abcb`) | [`conformance.md`](conformance.md) |
| F-8 | Nothing checks that a suite fails a non-conforming adapter | fixed, RFC-0030, RFC-0037, RFC-0042, RFC-0051 | [`conformance.md`](conformance.md) |
| F-9 | The storage suite writes a fixed name and may leave it behind | fixed, RFC-0037 | [`conformance.md`](conformance.md) |
| F-10 | A refresh can skip revalidation and every test still passes | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| F-11 | The recorded provider is tested only at sign-in, and against the conventional key | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| U-11 | A collection is listed in pages continued with an opaque cursor | decided | [`database.md`](database.md) |
| U-12 | A query filters with comparisons on top-level fields, combined with AND | decided | [`database.md`](database.md) |
| U-13 | A document ID comes from the adapter or its store | decided | [`database.md`](database.md) |
| U-14 | The key is a read-only part of a document's data | decided | [`database.md`](database.md) |
| U-15 | Updating a missing document throws `DocumentNotFoundError` | decided | [`database.md`](database.md) |
| U-16 | A document holds JSON values only | decided | [`database.md`](database.md) |
| U-17 | A document holds only values every store can hold | decided | [`database.md`](database.md) |
| U-18 | The packages are `@genoacms/contracts` and `@genoacms/config` | decided | [`adapter-model.md`](adapter-model.md) |
| D-12 | Pages in the store's own order, continued with an opaque cursor | new | [`database.md`](database.md) |
| D-13 | A condition compares values of one JSON type, strings by UTF-8 bytes | new | [`database.md`](database.md) |
| D-14 | The key is in the data, and only the store writes it | new | [`database.md`](database.md) |
| D-15 | The store assigns IDs | new | [`database.md`](database.md) |
| D-16 | Adapters are a descriptor and a runtime | current | [`adapter-model.md`](adapter-model.md) |
| D-17 | Adapter runtimes are loaded by bare specifier, not bundled | current | [`adapter-model.md`](adapter-model.md) |
| U-19 | The logging contract is write-only (`write` only) | current, RFC-0051 | [`logging.md`](logging.md) |
| U-20 | A logging adapter's retention option applies only where the provider has none | current, RFC-0051 | [`logging.md`](logging.md) |
| U-21 | A storage service permission denial is `StorageAccessDeniedError`, `storage/access-denied` | current, RFC-0060 | [`storage.md`](storage.md) |
| U-22 | Contracts, conformance and authentication hygiene (type tests, `isRejection`, array adapter, suite gaps) | decided, RFC-0062 | [`authentication.md`](authentication.md) |
| D-18 | A log record carries `at`, `severity`, `category` and optional `labels` beside an opaque JSON `payload` | current, RFC-0051 | [`logging.md`](logging.md) |
| D-19 | Records are written one at a time, bounded to 64 KiB | current, RFC-0051 | [`logging.md`](logging.md) |
| U-23 | One search contract, its strength declared per field by the adapter | decided, RFC-0077 | [`database.md`](database.md) |
| D-20 | A search term is matched as strongly as the store can, and the adapter says how | decided, RFC-0077 | [`database.md`](database.md) |
| U-24 | Signing in is a series of steps the adapter declares | decided, RFC-0079 | [`authentication.md`](authentication.md) |
| U-25 | The user chooses the provider | decided, RFC-0079 | [`authentication.md`](authentication.md) |
| U-26 | A second factor is the service's concern; the CMS never does a service's work | decided, RFC-0079 | [`authentication.md`](authentication.md) |
| U-27 | Passkeys: keys in core, set up through a setup link | decided, RFC-0085 to RFC-0087 | [`authentication.md`](authentication.md), [`passkeys.md`](../passkeys.md) |
| U-28 | A build says whether it is bound to its platform | decided 2026-12-27 | [`language.md`](language.md) |
| D-21 | A step says what the user does, not which factor it is | current, RFC-0079 | [`authentication.md`](authentication.md) |
| D-22 | The user picks the provider, and only that one is asked | current, RFC-0079 | [`authentication.md`](authentication.md) |
| D-23 | A sign-in under way is kept in the default bucket, signed | current, RFC-0079 | [`authentication.md`](authentication.md) |
| D-24 | Wrong codes are limited per account | current, RFC-0079 | [`authentication.md`](authentication.md) |
| D-25 | Passkeys are a provider of core's own, behind the same contract | new | [`authentication.md`](authentication.md), [`passkeys.md`](../passkeys.md) |
| D-26 | One JSON rule, stated once | current | [`adapter-model.md`](adapter-model.md) |
| D-27 | The adapter says whether a build is bound to its platform | new | [`language.md`](language.md) |
| D-28 | Everything a language adapter answers is for one platform | new | [`language.md`](language.md) |
| D-29 | The descriptor of a language adapter declares its platforms | new | [`language.md`](language.md) |
| F-51 | No adapter honours `QueryParams` | fixed, RFC-0042 (`9b97ef12`) | [`database.md`](database.md) |
| F-52 | `QueryParams` cannot be implemented as typed | fixed, RFC-0042 (`9b97ef12`) | [`database.md`](database.md) |
| F-53 | Who chooses an ID differs | fixed, RFC-0042 (`9b97ef12`) | [`database.md`](database.md) |
| F-54 | The key field in data differs | fixed, RFC-0042 (`9b97ef12`) | [`database.md`](database.md) |
| F-55 | Updating a missing document differs | fixed, RFC-0042 (`9b97ef12`) | [`database.md`](database.md) |
| F-56 | Postgres reads a missing document as `data: undefined` | fixed, RFC-0042 (`9b97ef12`) | [`database.md`](database.md) |
| F-57 | Firestore accepts values that are not JSON | fixed, RFC-0042 (`9b97ef12`) | [`database.md`](database.md) |
| F-58 | The Postgres adapter has no Specification of its own | open; RFC-0042 | [`database.md`](database.md) |
| F-59 | DynamoDB sends an empty `ExpressionAttributeValues` | fixed, RFC-0042 (`eeabe194`) | [`database.md`](database.md) |
| F-60 | Firestore throws on a key condition its IDs cannot hold | fixed, RFC-0042 (`eeabe194`) | [`database.md`](database.md) |
| F-61 | Postgres does not take a field name literally | fixed, RFC-0042 (`eeabe194`) | [`database.md`](database.md) |
| F-62 | The key field given to a create is checked on two adapters | fixed, RFC-0042 (`eeabe194`) | [`database.md`](database.md) |
| F-63 | An `undefined` key field in an update throws | fixed, RFC-0042 (`eeabe194`) | [`database.md`](database.md) |
| F-64 | DATABASE-8 is partly enforced | fixed, RFC-0042 (`eeabe194`) | [`database.md`](database.md) |
| F-65 | Values DATABASE-2 permits fail in a store | fixed, RFC-0042 (`eeabe194`) | [`database.md`](database.md) |
| F-66 | The suite leaves orderings and paging paths unpinned | fixed, RFC-0042 (tests `1ca2c2eb`) | [`database.md`](database.md) |
| F-67 | No release proves the adapter model's types | fixed, RFC-0062 (`4dcc3bbc`) | [`adapter-model.md`](adapter-model.md) |
| F-68 | No test pins the logging types or that `defineLoggingAdapter` leaves its argument alone | fixed, RFC-0051 | [`logging.md`](logging.md) |
| F-69 | The logging mutants miss `at`, `severity` and escaping, and do not pin 64 KiB | fixed, RFC-0051 | [`conformance.md`](conformance.md) |
| F-70 | CONFORMANCE-6 promises one failing test per mutant; mutants name several | fixed, RFC-0051 | [`conformance.md`](conformance.md) |
| F-71 | The paging test misses its inequality mutant at random | fixed, RFC-0042 (`e29ff213`) | [`conformance.md`](conformance.md) |
| F-72 | A form whose body is damaged is answered with a server error | open | [`authentication.md`](authentication.md) |
| F-73 | An unreadable account store reads as wrong details at sign-in | fixed, RFC-0081 (`2f6b9b22`) | [`authentication.md`](authentication.md) |
| F-74 | A short storage outage signs people out for good | fixed, RFC-0082 (`1e76a5a0`) | [`authentication.md`](authentication.md) |
| F-75 | Anyone can delete JSON files of the default bucket, without signing in | fixed, RFC-0083 (`806f54b6`) | [`authentication.md`](authentication.md) |
| F-76 | Right details end in an error page, while sessions cannot be stored | fixed, RFC-0079 (`eb06e2c1`) | [`authentication.md`](authentication.md) |
| S-8 | Falsification audit of the database contract | current | [`database.md`](database.md) |
| S-9 | The adapter model's Specification from the types | current | [`adapter-model.md`](adapter-model.md) |
| S-10 | Falsification audit of RFC-0051's statements | run 2026-11-29 at `6626c366`; F-68 to F-70 and findings in five other documents | [`logging.md`](logging.md) |
| S-11 | Falsification audit of RFC-0031 and RFC-0062 | run 2026-12-12 at `a0d23228` and `4dcc3bbc`; test gaps closed in `a3d92c4f` | [`authentication.md`](authentication.md) |
| F-12 | Parts of the sign-in trial that no test checks | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| F-13 | Revalidation of a family without a provider is checked with no failure | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| F-14 | The array adapter's `getIdentity` is tested only with its own subject and an unknown one | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| F-15 | The authentication suite checks neither the email nor when `disabled` may be reported | fixed, RFC-0030 | [`conformance.md`](conformance.md) |
| F-16 | Parts of the sign-in trial that S-2 found untested | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| F-17 | `login`'s joins to authorization and to the session are tested with one scenario each | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| F-18 | Parts of revalidation that S-2 found untested | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| F-19 | Host test 13 cannot see late construction or a cut list | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| F-20 | The authentication suite tries few inputs, once each | fixed, RFC-0030 | [`conformance.md`](conformance.md) |
| F-21 | A gone identity's family can stay in storage | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| F-22 | Parts of sign-in and revalidation that S-3 found untested | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| F-23 | The authentication suite still samples few inputs | fixed, RFC-0030 | [`conformance.md`](conformance.md) |
| F-24 | A refresh that loses its write race carries the old email | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| F-25 | A provider that answers `null` to `authenticate` crashes the sign-in | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| F-26 | A malformed rejection stopped the trial | fixed, RFC-0030 | [`authentication.md`](authentication.md) |
| F-27 | Parts of the third amendment that S-4 found untested | fixed, RFC-0062 (`4dcc3bbc`) | [`authentication.md`](authentication.md) |
| F-28 | The authentication suite catches some faults only by chance, and others not at all | fixed, RFC-0062 (`4dcc3bbc`) | [`conformance.md`](conformance.md) |
| F-29 | The authentication suite's tests outlast vitest's default timeout against a real provider | fixed, RFC-0030 | [`conformance.md`](conformance.md) |
| F-30 | A user with a second factor enrolled cannot sign in with Identity Platform | fixed for a code from an app, RFC-0079, RFC-0080; SMS left out, GCP.U-17 | [`authentication.md`](authentication.md) |
| F-31 | The array adapter's construction errors carry no `authentication/` prefix, and one names emails | fixed, RFC-0033 | [`authentication.md`](authentication.md) |
| F-32 | The array adapter's `getIdentity` finds an entry that cannot sign in | fixed, RFC-0033 | [`authentication.md`](authentication.md) |
| F-33 | `@genoacms/contracts`' tests and type checks do not run in CI | fixed, RFC-0033 | [`authentication.md`](authentication.md) |
| F-34 | `isRejection` is exported, unspecified, and accepts any `rejected` value | fixed, RFC-0062 (`4dcc3bbc`) | [`authentication.md`](authentication.md) |
| F-35 | No test checks that `second-factor-required` is reported only for the right password | fixed, RFC-0062 (`4dcc3bbc`) | [`authentication.md`](authentication.md) |
| F-36 | The array adapter's behavior that no statement covers | fixed, RFC-0062 (`4dcc3bbc`) | [`authentication.md`](authentication.md) |
| F-37 | The authentication suite refuses a throttled `getIdentity` | fixed, RFC-0033 | [`conformance.md`](conformance.md) |
| F-38 | The authentication suite requires the same answer on every call | fixed, RFC-0062 (`4dcc3bbc`) | [`conformance.md`](conformance.md) |
| F-39 | The mutant test is titled CONFORMANCE-4, whose text does not state it | fixed, RFC-0062 (`4dcc3bbc`) | [`conformance.md`](conformance.md) |
| F-40 | The mutant test can fail its run with an unhandled vitest timeout | fixed | [`conformance.md`](conformance.md) |
| F-41 | The conformance package's behavior that no statement covers, and a stale README | fixed, RFC-0062 (`4dcc3bbc`) | [`conformance.md`](conformance.md) |
| F-42 | Parts of sign-in and revalidation that S-6 found untested | fixed, RFC-0033 | [`authentication.md`](authentication.md) |
| F-43 | The authentication suite ignores the answers to wrong passwords in its sequence, and tries no transforms | fixed, RFC-0062 (`4dcc3bbc`) | [`conformance.md`](conformance.md) |
| F-44 | A missing object is not told apart from a failure, and adapters differ | fixed, RFC-0037 | [`storage.md`](storage.md) |
| F-45 | Deleting a missing object succeeds on AWS and fails on GCP | fixed, RFC-0037 | [`storage.md`](storage.md) |
| F-46 | A listing cannot be continued | fixed, RFC-0037 | [`storage.md`](storage.md) |
| F-47 | `gzip` is honored by the GCP adapter only | fixed, RFC-0037 | [`storage.md`](storage.md) |
| F-48 | The contract does not say whether a directory's name ends in `/` | fixed, RFC-0037 | [`storage.md`](storage.md) |
| F-49 | `@genoacms/adapter-minio` does not conform | fixed, RFC-0037 | [`storage.md`](storage.md) |
| F-50 | The storage suite checks 5 of 15 statements; its in-memory adapter does not conform | fixed, RFC-0037 | [`storage.md`](storage.md) |
| S-1 | Falsification audit of SIGNIN-2 to SIGNIN-7 and CONFORMANCE-4 at `5dcc69f` | recorded | [`authentication.md`](authentication.md) |
| S-2 | Falsification audit of SIGNIN-5 to SIGNIN-7 and CONFORMANCE-4 as amended, at `f7294c4` | recorded | [`authentication.md`](authentication.md) |
| S-3 | Falsification audit of SIGNIN-5, SIGNIN-7 and CONFORMANCE-4 as amended again, at `eea34d9` | recorded | [`authentication.md`](authentication.md) |
| S-4 | Falsification audit of the third amendment's clauses, at `0c20ed9` | recorded | [`authentication.md`](authentication.md) |
| S-5 | Drift audit of SIGNIN-1 to SIGNIN-7, CONFORMANCE-1 and CONFORMANCE-4 at `9f43931` | recorded | [`authentication.md`](authentication.md) |
| S-6 | Falsification audit of SIGNIN-2 to SIGNIN-7 and CONFORMANCE-4 at `9f43931` | recorded | [`authentication.md`](authentication.md) |
| S-7 | Review and falsification audit of SIGNIN-3, SIGNIN-4 and CONFORMANCE-4 as changed by RFC-0033 | recorded | [`authentication.md`](authentication.md) |
| Q-1 | Where are failed sign-ins limited? | answered by U-4, D-7 | [`authentication.md`](authentication.md) |
| Q-2 | How are users created and changed from the CMS? | recommendation: an optional capability | [`authentication.md`](authentication.md) |
| J-1 | Sign in | current | [`authentication.md`](authentication.md) |
| J-2 | Stay signed in | current | [`authentication.md`](authentication.md) |
| J-3 | Reach the admin area | current | [`authentication.md`](authentication.md) |
