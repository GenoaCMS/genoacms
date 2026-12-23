---
type: architecture
title: Conformance suites
codes: [CONF]
verified: 4010a2e2
---

# Conformance suites

Part of the [service contracts](README.md). Markers, IDs and test references as defined there.

## Design

### Role

`@genoacms/conformance` is the executable form of the service contracts: one suite per service, which
every adapter of that service runs against an instance it constructed, first-party and third-party
alike (`WORKFLOW.md` §6.5). An adapter passes a suite when the suite's tests pass against it. The
package is published, so its exports are an API that adapter authors depend on.

A suite checks only what its service's contract states. It does not test what is specific to one
service (preconditions on GCS generations, Firestore names): that belongs to the adapter's own tests
and contract tests. Today the suites cover storage and database. The storage contract is specified in
[`storage.md`](storage.md), the database contract in [`database.md`](database.md).

Who runs them, and at which level: the package's own tests run each suite against in-memory adapters
(`conformance`); `adapter-postgres` runs the database suite against a local Postgres
(`conformance`); `adapter-gcp` and `adapter-aws` run both against the real services (`contract`),
with credentials only (`docs/README.md`, test levels).

### Decisions

**CD4. A suite test checks only contract statements, and carries their IDs.** CONF-2 to CONF-6.
*Why:* a suite that asserts something no contract states makes adapters fail on behavior nobody
promised, and one whose tests carry no IDs cannot be traced to what it verifies. Today each adapter
wraps a whole suite in a `describe` carrying the adapter's own statement IDs (`STO-4`, `DB-3` to
`DB-7`, `OBJ-3`, `DDB-4` to `DDB-7`), so every suite test counts for every one of them, including
statements it does not check.
*Cost:* the storage and database suites carry IDs now that their contracts are specified; an adapter's
wrapping `describe` still names its own statements, which every suite test counts for.

**CD5. Each assertion of a suite is shown to fail against an adapter that violates it.** CF8.
*Why:* a suite runs inside other packages' test runs, so a check that cannot fail goes unnoticed
everywhere at once. The package's own tests therefore run each suite against the in-memory adapter
and against one mutant per assertion (a wrong body, an update that does nothing, an empty listing),
and expect the mutant to fail exactly that test. This is the falsification audit (`WORKFLOW.md`
§6.3) made permanent for the one package whose tests are other packages' evidence.
*Cost:* every new assertion needs its mutant, and the mutants encode the in-memory adapter's shape.

**CD6. A suite works on names unique to its run, and removes what it wrote.** CONF-2, CONF-3.
*Why:* the suites run against real buckets and databases, the production project's on GCP
(`adapter-gcp/README.md` GU6). A fixed name collides between concurrent runs, and a run that fails
midway leaves its object or document behind.
*Cost:* the cleanup runs even after a failed step, so it can mask the original failure in the log if
it fails too; the suite reports the first failure.

### Findings

| # | Finding | State |
| :-- | :-- | :-- |
| CF6 | *History.* **The storage suite's read check could not fail its test.** `is getting uploaded object` asserts inside the stream's `end` handler and does not wait for it. Against an adapter that returns the wrong body, the test passes and the assertion surfaces as an unattributed unhandled error of the run. Shown 2026-10-02 with a mutant adapter. The read is now awaited; no test yet shows that the check fails a wrong body (CF8). | fixed, `f22136c` |
| CF7 | **The database suite uses the second document for every step, and checks neither the update nor the listing.** `documentData = testDocuments[1]` runs while vitest collects the tests, before any of them, so `createDocument` receives `testDocuments[1]` and the update writes what is already there. An update that does nothing passes, and so does a listing that returns no document: `lists collection` checks only that the result is an array. Shown 2026-10-02 with a mutant adapter. The contract-level verification of GCP DB-5 and DB-7 rests on this suite alone (GF31); AWS DDB-5 and DDB-7 also have their own contract tests. | fixed, RFC-0042 (`c648abcb`) |
| CF8 | *History.* **Nothing checks that a suite fails a non-conforming adapter.** The package's tests run each suite only against in-memory adapters that conform, which is how CF6 and CF7 went unnoticed, and why CF6's fix has no regression test. Every suite now has its mutant test (`packages/conformance/test/mutants/`); CF39 (the auth mutant test titled CONF-4) was fixed by RFC-0062. | fixed, RFC-0030, RFC-0037, RFC-0042, RFC-0051 (see CF39) |
| CF9 | *History.* **The storage suite writes a fixed name, `GenoaCMS/test.txt`, and cleans up only by its own delete step.** On GCP it runs in the production project's bucket (GU6). Two concurrent runs collide, and a run that fails before the delete leaves the object behind. `adapter-aws` avoids this by wrapping the adapter under a per-run prefix; `adapter-gcp` does not. | fixed, RFC-0037 |
| CF15 | *History.* **The authentication suite does not check the identity's email, nor when `disabled` may be reported.** Its identity checks accept any string as the email (`expect.any(String)`), so an adapter whose `authenticate` or `getIdentity` returns an empty or stale email passes; AUTHN-2 requires the identity the credentials belong to, and AUTHN-4 the current email. No test sends the disabled identity a wrong password, so an adapter that answers `disabled` before checking the password passes. That adapter tells an existing account from a missing one, which AUTHN-2 and CD3 forbid. The suite tries one wrong password, the right one with `-wrong` appended, so an adapter that accepts the empty password, or any prefix of the right one, passes too. Shown 2026-10-02 by CS1 (`authentication.md`). CONF-4, AUTHN-2, AUTHN-4. | fixed, RFC-0030 |
| CF20 | *History.* **The authentication suite tries few inputs, once each.** Each of these adapters passes. (1) A wrong password accepted when it differs from the right one only in case, in its first character, or in surrounding whitespace: the suite's three wrong passwords are fixed. (2) The disabled identity answering `disabled` to an empty or truncated password, which tells an existing account from a missing one: only `-wrong` appended is tried for it. (3) `getIdentity` returning an identity for the fixture's email, a case variant or a prefix of its subject, or `''`: the unknown subject is a random string. (4) An adapter that answers correctly only on the first call, or locks the account after a few wrong passwords: the suite calls each method once per input, in a fixed order. Shown 2026-10-02 by CS2 (`authentication.md`). CONF-4, AUTHN-2, AUTHN-4. | fixed, RFC-0030 |
| CF28 | *History.* **The authentication suite catches some faults only by chance, and others not at all.** Its enumerated near misses cover a few kinds of edit at three positions, so a fault in another place, or with another character such as `\n`, is caught only when the random property happens to generate it: in CS4's runs, between 1 and 7 of 8 times. Never caught: a `+tag` or a suffix after `#` ignored, dots ignored in an email's local part without dots, Unicode equivalence (the fixtures are ASCII). Shown 2026-10-02 by CS4 (`authentication.md`). CONF-4. | fixed, RFC-0062 (`4dcc3bbc`) |
| CF29 | *History.* **The authentication suite's tests outlast vitest's default timeout against a real provider.** A test sends about 80 calls one after another; at 100 ms each it exceeds 5 s, and `adapter-gcp`'s contract run sets no longer timeout. Found 2026-10-02 by CS4. | fixed, RFC-0030 |
| CF37 | *History.* **The authentication suite refuses a throttled `getIdentity`.** The test `getIdentity returns null for an unknown subject` runs a property that expects `null`, and does not accept an error whose message starts with `authentication/throttled`; CONF-4 accepts one anywhere in a property. A rate-limited lookup fails the suite. The properties over `authenticate`, and the sequence, accept it. Found 2026-10-08 by CS5 (`authentication.md`). CONF-4. || fixed, RFC-0033 |
| CF38 | *History.* **The authentication suite requires the same answer on every call.** The sequence property also compares each answer with the first answer to the same call, so a disabled identity answered `disabled` once and `credentials` later fails; CONF-4 allows either, "every time". Found 2026-10-08 by CS5 (`authentication.md`). CONF-4. | fixed, RFC-0062 (`4dcc3bbc`) |
| CF39 | *History.* **The mutant test is titled CONF-4, whose text does not state it.** `CONF-4: each assertion fails against its mutant` runs the suite against 20 mutants of the in-memory adapter and expects exactly their tests to fail, which is CD5 and CONF-6 (new) for the authentication suite; RFC-0030 planned it under CONF-4. Found 2026-10-08 by CS5 (`authentication.md`). CONF-4. | fixed, RFC-0062 (`4dcc3bbc`) |
| CF69 | **A logging adapter that stores a different `at` or `severity`, or rewrites escapes in text, has no mutant, and the mutant that cuts records does not pin the 64 KiB bound.** Breaks CONF-6: each assertion fails against a mutant. Cause: `packages/conformance/test/mutants/logging.js` has no mutant that alters `at`, `severity` or the escaping of text, and its record-cutting mutant cuts at 32 KiB, so a suite whose 64 KiB check stored 40 KiB would still kill it; cutting at 65,535 bytes pins the bound. `src/index.d.ts` is never type-checked, so CONF-1's signature of `runLoggingConformance` is checked by nothing. Found 2026-11-29 by the falsification audit of RFC-0051 (`contracts/logging.md` CS10). CONF-1, CONF-6, `logging.md` LOGS-2. | fixed, RFC-0051 (`065208d0`) |
| CF70 | **CONF-6 promises that exactly the test holding an assertion fails against its mutant, but the logging and database mutants each name the tests they fail, often several.** Breaks CONF-6 as written; the tests check something weaker and true. Cause: `logging.test.js` and `database.test.js` compare each mutant's failed tests with the list the mutant declares, and a mutant that breaks a shared step, such as reading back, fails every test that reads back. No test fails only `write resolves only once the record is stored`. Found 2026-11-29 implementing RFC-0051, and again by its audit (`logging.md` CS10). CONF-6. | fixed, RFC-0051 (CONF-6 amended) |
| CF71 | **The database suite's paging test misses the mutant that loses an inequality after the first page in about 1 run in 21, so the mutant test fails at random.** Breaks CONF-3: the suite has a test for DATA-10's paging with an inequality, and CONF-6: each assertion fails against its mutant. Cause: `DATA-10, CF66: paging holds with an inequality, a limit of 1 and a limit above the matches` in `packages/conformance/src/database.js` creates 7 documents with store-assigned IDs and gives the two that do not match `count` 0 and 1; when both sort before every matching one in the adapter's order, no page after the first reaches them, and the mutant `an inequality is lost from the second page on` passes. Found 2026-12-04 in CI run 47405412177 at `058dd6fd`; it passed in three local runs. CONF-3, CONF-6, DATA-10. | fixed, RFC-0042 (`6759026a`, `e29ff213`) |
| CF40 | *History.* **The mutant test can fail its run with an unhandled vitest timeout.** It runs 20 child Vitest runs with `spawnSync`, which blocks the worker for 30 s to 150 s. In 1 of 4 local runs, all 21 tests passed and the run exited 1 on an unhandled error from a vitest timer, after 147 s; CI fails the job on such an error. The full message was not captured. Found 2026-10-08 by CS5 (`authentication.md`). CONF-4. | fixed: each child run is asynchronous, so the worker no longer blocks, and runs only `authentication.mutant.js` |
| CF41 | *History.* **The package's behavior that no statement covers, and a stale README.** The authentication suite requires an exact `Identity`, so an adapter returning other fields fails (a reading CS4 left open); `fast-check` is a runtime dependency of the published package; the package's README describes only the storage and database suites. Found 2026-10-08 by CS5 (`authentication.md`). CONF-1, CONF-4. | fixed, RFC-0062 (`4dcc3bbc`) |
| CF43 | *History.* **The authentication suite ignores the answers to wrong passwords in its sequence, and tries no transforms** (CS6). An adapter that answers `disabled` to a wrong password after any `getIdentity`, one that accepts the reversed or doubled password, and one whose `getIdentity` matches an NFKC-equivalent or zero-width-prefixed subject all pass it. So does an adapter that throws `authentication/throttled` for every wrong input, a reading CS4 left open. Shown 2026-10-08 by CS6. CONF-4, AUTHN-2, AUTHN-4. | fixed, RFC-0062 (`4dcc3bbc`) |
| CF23 | *History.* **The authentication suite still samples few inputs.** Each of these adapters passes. (1) A password compared ignoring only leading or only trailing whitespace, the case of its first character, its last or a middle character, or everything but its length and ends. (2) An unknown email that signs in, answers `disabled`, or throws, for a password other than the fixture's: the unknown email is tried once. (3) The disabled identity's password signing the active identity in, and the disabled identity answering `disabled` to its password with a trailing space. (4) Answers that change from the third call on: each input is presented twice. (5) `getIdentity` accepting the subject with a suffix or surrounding whitespace, or answering the disabled identity's email. Shown 2026-10-02 by CS3 (`authentication.md`). CONF-4, AUTHN-2, AUTHN-4. | fixed, RFC-0030 |

### History

*History.* The suites came from `@genoacms/cloudabstraction`'s test helpers, which read a config file
and `testDocuments` from its root. The 2026-09 redesign moved them into their own package, taking a
constructed instance and the fixture as arguments (RFC-0002, `configuration.md` History). On
2026-10-02 the package got this document; until then no document specified it.

### Verification

The suites' own tests are `packages/conformance/test/storage.test.js` and
`packages/conformance/test/database.test.js`, run at `conformance` against
`packages/conformance/test/memory.js`. The storage suite's tests carry the `STOR` IDs they check, and
`storage.test.js` runs the suite against one mutant of the in-memory adapter per test (CONF-2, CD5,
RFC-0037); the database suite's titles carry the `DATA` IDs they check, and `database.test.js` runs it against one mutant of the in-memory adapter per test (CONF-3, CD5, RFC-0042). The authentication suite's
own test, `packages/conformance/test/authentication.test.js`, runs it against the in-memory adapter
and against its mutants (CF39).

On 2026-10-02, CF6 and CF7 were shown by running both suites against mutants of the in-memory
adapters, in a test file removed afterwards: one whose `getObject` returns `WRONG CONTENT!!`, one whose
`updateDocument` does nothing and whose `getCollection` returns `[]`. All 12 tests passed; the run
reported one unhandled error, from CF6's assertion.

## Specification

### The package

#### CONF-1 · Calling a suite registers it

`@genoacms/conformance` exports one function per suite (`runStorageConformance`,
`runDatabaseConformance`, `runAuthenticationConformance`, `runLoggingConformance`). Each takes a
constructed adapter instance and a fixture, never a configuration, and registers a vitest suite when
called, so it is called at the top level of a test file or inside a `describe`. `vitest` is a peer
dependency, `^3.0.0 || ^4.0.0`, and `fast-check` is a runtime dependency of the published package.

```ts
declare function runStorageConformance (adapter: StorageAdapter, fixture: { bucket: string }): void
declare function runDatabaseConformance (
  adapter: DatabaseAdapter,
  fixture: { collection: CollectionReference, testDocuments: [Document, Document] }
): void
declare function runLoggingConformance (
  adapter: LoggingAdapter,
  fixture: { readBack: (category: string) => Promise<LogRecord | undefined>, readTimeoutMs?: number }
): void
```

- Test: `packages/conformance/test/package.test.js`
- Level: conformance

### Storage

#### CONF-2 · The storage suite

```ts
declare function runStorageConformance (adapter: StorageAdapter, fixture: { bucket: string }): void
```

Against the fixture's bucket, under a directory `genoacms-conformance-<random>/` unique to the run,
the suite checks STOR-2 to STOR-8 and STOR-10 to STOR-16 by examples, one test per behavior, each
carrying the IDs it checks (CD4). It writes only under that directory and deletes it after the
last test, also when a test failed. A bucket named `<fixture bucket>-unregistered` stands for one
the provider was not given (STOR-4). The package's own tests run the suite against the in-memory
adapter, and against one mutant of it per test, and expect exactly that test to fail (CD5).

- Test: `packages/conformance/test/storage.test.js`
- Level: conformance

### Database

#### CONF-3 · The database suite

`runDatabaseConformance(adapter, { collection, prefix })` takes a collection reference and a prefix. Every
document it creates carries `run: prefix`, it works only on those, and it deletes what it created, also
when a test fails. It has one test for each of DATA-2 to DATA-10, DATA-12 and DATA-13 and for each finding that
amended them (CF60 to CF66): values read back as written and values no store can hold refused; the key
ignored on create and update and a different one refused; an ID the store cannot hold read as absent;
an update merging, and failing as not found; strict parameters and tokens; each operator by type and
value; an equal key beside a comparison of another field; the orders of strings by UTF-8 bytes and of numbers by value; paging with and without a limit,
with an inequality, with a limit of 1 and above the matches; malformed search terms refused; and a search
matching exactly as strongly as the adapter's own `textSearch` declares, no weaker and no stronger,
together with conditions and across pages. Its titles carry those IDs.

- Test: `packages/conformance/test/database.test.js`
- Level: conformance

### Authentication

#### CONF-4 · The authentication suite

**New** (RFC-0079): the fixture describes sign-ins as steps (`authentication.md` CU24).

```ts
interface FixtureStep {
  option: string
  values: Record<string, string> | (() => Promise<Record<string, string>>)   // a function for a code that changes
}
interface FixtureIdentity { subject: string, email: string, steps: [FixtureStep, ...FixtureStep[]] }

declare function runAuthenticationConformance (
  adapter: AuthenticationAdapter,
  fixture: {
    identity: FixtureIdentity          // in one step or more
    disabled?: FixtureIdentity
    severalSteps?: FixtureIdentity     // a second identity, in two steps or more
  },
  options?: { runs?: number }
): void
```

The suite checks AUTHN-2 and AUTHN-4 by examples and by properties over generated inputs, each
property with `runs` generated cases (default 50). It signs in by giving `respond` the steps of an
identity in order, each with the `state` of the challenge before it. A **password** below is the value of
a field of type `password`, and an **email** that of a field of type `email` or `username`, both on the
first step. The checks about passwords are skipped for a first step without one.

- `signIn` holds at least one option, follows AUTHN-2, and offers the first step of every identity of the
  fixture.
- For an identity with more than one step, every step but the last returns a `Challenge` that follows
  AUTHN-2 and offers the next step. No `state` contains a value the suite enters into a `password` or
  `code` field, on that step or a later one.
  A wrong value of a `code` field, and an empty one, return `{ rejected: 'credentials' }`, with or without
  `retry`, and without it on the first screen. The
  right last step is given once in the whole run, because a service may accept a code only once.
- When the first step has no password, an unknown email is answered as the fixture's is: with the same
  reason, or with a `Challenge` that offers the same options.
- The last step of `identity`, and of `severalSteps`, returns an exact `{ subject, email }` `Identity` (no
  extra own properties), and `getIdentity` returns that exact `Identity` for its subject.
- Any password other than the right one returns `{ rejected: 'credentials' }`, for the fixture and,
  when given, for `disabled` and `severalSteps`. The passwords are generated at random, and as near
  misses of the right one: a character inserted, removed or replaced, the case of one character
  changed, or whitespace (`' '`, `'\t'`, `'\n'`) before, after or around it. Transforms of the right
  one are tried as examples: reversed, doubled, cut by one character at either end, and followed by
  `\0` or by another fixture identity's password. Every near miss of these kinds at the first,
  middle and last position is also tried, as an example, and so is every other fixture identity's
  password.
- When the first step has a password, any email that is neither the fixture's nor `disabled`'s nor `severalSteps`'s, ignoring case,
  returns `{ rejected: 'credentials' }` with any password, the right ones included. The emails are
  generated at random, as near misses of the fixture's, and as deterministic email variants: `+tag`
  inserted before `@`, `#suffix` appended, a dot inserted into (or dots removed from) the local
  part, and Unicode lookalikes of the local part (zero-width space prefix, combining acute accent,
  fullwidth ASCII letter).
- `getIdentity` returns `null` for any non-empty string other than the fixture's or `severalSteps`'s
  subject: generated at random, as near misses of the fixture's subject, and every fixture identity's
  email. As examples, it also returns `null` for the subject with a zero-width space before it, with
  a combining mark after its first character, and with its first ASCII letter, if any, in its
  fullwidth form.
- With `disabled`, its steps are given once. One of them returns `{ rejected: 'disabled' }` or
  `{ rejected: 'credentials' }`, and none returns an `Identity`. It returns `disabled` only once a step had a
  `password`, `code` or `text` field, because the user has proved nothing before. `getIdentity` returns `null`
  for its subject.
- In any generated sequence of first steps, right and wrong, and of `getIdentity` calls, every call returns one of its
  allowed answers above (a `disabled` identity may return its specific reason or
  `credentials` on each call independently), and every wrong password returns
  `{ rejected: 'credentials' }`.

For a wrong password, an unknown email, or an unknown subject, and anywhere in a property, an error
whose message starts with `authentication/throttled` is also an accepted answer, except that at least
one wrong-password call and at least one unknown-email call in each rejection test must return
`{ rejected: 'credentials' }` rather than throttling every wrong input. Each test allows two
minutes, because a real provider answers each of its calls over the network. Each test carries the
IDs it checks (CD4). The fixture's identities exist before the suite runs; the suite creates none,
because the contract cannot.

- Test: `packages/conformance/test/authentication.test.js`, `packages/authentication-adapter-array/test/conformance.test.js`, `packages/adapter-gcp/test/contract/authentication.test.ts`
- Level: conformance

#### CONF-5 · The identity-store suite

```ts
declare function runIdentityStoreConformance (
  adapter: AuthenticationAdapter,
  fixture: { write (record: IdentityRecord): Promise<void>, clear (): Promise<void> }
): void
```

For self-owned stores ([`identities.md`](../identities.md)). The suite writes identity records through
`write`, which puts them into the store in its own layout, and checks PWH-1 to PWH-6 and IDS-1 to
IDS-6 through `respond` and `getIdentity`: the test vectors, normalization, rejections and their
reasons, the rehash, and the lookup. `clear` removes every record the suite wrote, after each test.
Each test carries the IDs it checks (CD4).

- Test: none yet
- Level: conformance
- State: new (no RFC yet)

### Every suite

#### CONF-6 · Each assertion fails against a mutant

The package's own tests run each suite (storage, database, authentication, logging) against adapters
that each violate one of its assertions, every assertion violated by at least one of them, and
expect exactly the tests the adapter names to fail, the test holding that assertion among them
(CD5). (`packages/conformance/test/authentication.test.js` carries `CONF-6` on its mutant test.)

- Test: `packages/conformance/test/storage.test.js`, `packages/conformance/test/database.test.js`, `packages/conformance/test/authentication.test.js`, `packages/conformance/test/logging.test.js`
- Level: conformance
