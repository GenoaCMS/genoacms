# `@genoacms/conformance`

The suites every GenoaCMS storage, database, authentication and logging adapter must pass.

- `runStorageConformance(adapter, { bucket })`
- `runDatabaseConformance(adapter, { collection, prefix })`
- `runAuthenticationConformance(adapter, { identity, disabled?, secondFactor? }, { runs? })`
- `runLoggingConformance(adapter, { readBack, readTimeoutMs? })`

Each registers a vitest suite when called, so call it at the top level of a test file. They take a
**constructed instance**, not a configuration: an adapter tests exactly what its runtime's `create`
returns.

`vitest` is a peer dependency, `^3.0.0 || ^4.0.0`. `fast-check`, which generates the inputs of the
authentication suite, is a runtime dependency and needs no install of your own.

```js
import { runStorageConformance } from '@genoacms/conformance'
import runtime from '../src/runtime.js'

// Real credentials are opt-in: CI has none, so the suite skips without them.
if (process.env.GENOACMS_TEST_EXAMPLE === '1') {
  const bucket = process.env.GENOACMS_TEST_EXAMPLE_BUCKET
  const adapter = await runtime.create({ /* options */ }, { name: 'conformance', resources: [bucket] })
  runStorageConformance(adapter, { bucket })
}
```

`prefix` is a name unique to the run: every document the database suite creates carries it in the field `run`, and the suite deletes what it created, also after a failed test. A `collection` whose `schema.properties` lists its fields, such as a table, must list `run`, `batch` and `label` (and `v` to check comparisons); the suite leaves out every field the schema does not list.

The storage suite checks the storage contract: names and directories, the bucket check, reads and
versions, conditional writes, moves, deletes, the not-found error, one-level and paged listings, and
directory deletes and moves. It writes only under a directory `genoacms-conformance-<random>/` of the
bucket, and deletes it afterwards, also after a failed test. A bucket named
`<bucket>-unregistered` stands for one the provider was not given, so the adapter must not be given
it. Signed and public URLs are not fetched; test them against the real service.

## Authentication

The identities of the fixture, each `{ email, password, subject }`, must exist before the suite runs:
the contract cannot create them.

| Fixture | What it is | What is checked |
| :-- | :-- | :-- |
| `identity` | signs in | its credentials and subject return exactly `{ subject, email }`, with no other property |
| `disabled` | optional: a disabled user | the right password answers `disabled` or `credentials`; `getIdentity` answers `null` |
| `secondFactor` | optional: a user who must pass a second factor | the right password answers `second-factor-required` or `credentials`; a wrong one only `credentials` |

Every wrong password and unknown email must answer `{ rejected: 'credentials' }`. The suite tries
random ones, near misses and look-alikes, so an adapter or provider that trims, normalizes or ignores
part of an email or password fails it. A provider may throw `authentication/throttled` instead, but
each rejection test needs at least one of its wrong inputs answered with the rejection: run the suite
against accounts that are not already locked. `runs` sets how many cases each property generates, 50
by default; lower it against a real provider.

## Logging

`readBack(category)` resolves the stored record with that category, or `undefined` while there is none;
the suite asks again until `readTimeoutMs`, 60,000 by default. It checks that a written record reads
back member for member, up to the largest size the contract allows.
