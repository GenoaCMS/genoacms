---
type: architecture
title: Conformance suites
codes: [CONFORMANCE]
verified: af084cf7
---

# Conformance suites

Part of the [service contracts](README.md). Markers, IDs and test references as defined there.

## Overview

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

### Open findings

None.

## Specification

### The package

#### CONTRACT.CONFORMANCE-1 · Calling a suite registers it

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

#### CONTRACT.CONFORMANCE-2 · The storage suite

```ts
declare function runStorageConformance (adapter: StorageAdapter, fixture: { bucket: string }): void
```

Against the fixture's bucket, under a directory `genoacms-conformance-<random>/` unique to the run,
the suite checks STORAGE-2 to STORAGE-8 and STORAGE-10 to STORAGE-16 by examples, one test per behavior, each
carrying the IDs it checks (D-4). It writes only under that directory and deletes it after the
last test, also when a test failed. A bucket named `<fixture bucket>-unregistered` stands for one
the provider was not given (STORAGE-4). The package's own tests run the suite against the in-memory
adapter, and against one mutant of it per test, and expect exactly that test to fail (D-5).

- Test: `packages/conformance/test/storage.test.js`
- Level: conformance

### Database

#### CONTRACT.CONFORMANCE-3 · The database suite

`runDatabaseConformance(adapter, { collection, prefix })` takes a collection reference and a prefix. Every
document it creates carries `run: prefix`, it works only on those, and it deletes what it created, also
when a test fails. It has one test for each of DATABASE-2 to DATABASE-10, DATABASE-12 and DATABASE-13 and for each finding that
amended them (F-60 to F-66): values read back as written and values no store can hold refused; the key
ignored on create and update and a different one refused; an ID the store cannot hold read as absent;
an update merging, and failing as not found; strict parameters and tokens; each operator by type and
value; an equal key beside a comparison of another field; the orders of strings by UTF-8 bytes and of numbers by value; paging with and without a limit,
with an inequality, with a limit of 1 and above the matches; malformed search terms refused; and a search
matching exactly as strongly as the adapter's own `textSearch` declares, no weaker and no stronger,
together with conditions and across pages. Its titles carry those IDs.

- Test: `packages/conformance/test/database.test.js`
- Level: conformance

### Authentication

#### CONTRACT.CONFORMANCE-4 · The authentication suite

The fixture describes sign-ins as steps (`authentication.md` U-24).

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

The suite checks SIGNIN-2 and SIGNIN-4 by examples and by properties over generated inputs, each
property with `runs` generated cases (default 50). It signs in by giving `respond` the steps of an
identity in order, each with the `state` of the challenge before it. A **password** below is the value of
a field of type `password`, and an **email** that of a field of type `email` or `username`, both on the
first step. The checks about passwords are skipped for a first step without one.

- `signIn` holds at least one option, follows SIGNIN-2, and offers the first step of every identity of the
  fixture.
- For an identity with more than one step, every step but the last returns a `Challenge` that follows
  SIGNIN-2 and offers the next step. No `state` contains a value the suite enters into a `password` or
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
IDs it checks (D-4). The fixture's identities exist before the suite runs; the suite creates none,
because the contract cannot.

- Test: `packages/conformance/test/authentication.test.js`, `packages/authentication-adapter-array/test/conformance.test.js`, `packages/adapter-gcp/test/contract/authentication.test.ts`
- Level: conformance

#### CONTRACT.CONFORMANCE-5 · The identity-store suite

```ts
declare function runIdentityStoreConformance (
  adapter: AuthenticationAdapter,
  fixture: { write (record: IdentityRecord): Promise<void>, clear (): Promise<void> }
): void
```

For self-owned stores ([`identities.md`](../identities.md)). The suite writes identity records through
`write`, which puts them into the store in its own layout, and checks IDENTITY.PASSWORD-1 to IDENTITY.PASSWORD-6 and IDENTITY.STORE-1 to
IDENTITY.STORE-6 through `respond` and `getIdentity`: the test vectors, normalization, rejections and their
reasons, the rehash, and the lookup. `clear` removes every record the suite wrote, after each test.
Each test carries the IDs it checks (D-4).

- Test: none yet
- Level: conformance
- State: new (no RFC yet)

### Every suite

#### CONTRACT.CONFORMANCE-6 · Each assertion fails against a mutant

The package's own tests run each suite (storage, database, authentication, logging) against adapters
that each violate one of its assertions, every assertion violated by at least one of them, and
expect exactly the tests the adapter names to fail, the test holding that assertion among them
(D-5). (`packages/conformance/test/authentication.test.js` carries `CONFORMANCE-6` on its mutant test.)

- Test: `packages/conformance/test/storage.test.js`, `packages/conformance/test/database.test.js`, `packages/conformance/test/authentication.test.js`, `packages/conformance/test/logging.test.js`
- Level: conformance

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-4 | A suite test checks only contract statements, and carries their IDs | CONFORMANCE-2, CONFORMANCE-3, CONFORMANCE-4, CONFORMANCE-5, CONFORMANCE-6 | [why](conformance.background.md#d-4) |
| D-5 | Each assertion of a suite is shown to fail against an adapter that violates it |  | [why](conformance.background.md#d-5) |
| D-6 | A suite works on names unique to its run, and removes what it wrote | CONFORMANCE-2, CONFORMANCE-3 | [why](conformance.background.md#d-6) |
