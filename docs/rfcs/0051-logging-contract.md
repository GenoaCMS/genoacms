---
type: rfc
number: 51
title: The logging contract, its config, and the Cloud Logging and CloudWatch Logs adapters
status: auditing
commits: [cc57858d, ab0f3821, f4c991db, 065208d0]
audit: []
depends: []
architecture: [architecture/contracts/logging.md, architecture/activity.md, architecture/adapter-gcp/logging.md, architecture/adapter-aws/logging.md, architecture/host.md, architecture/configuration.md, architecture/contracts/adapter-model.md, architecture/contracts/conformance.md]
changes: [CONTRACT.LOGGING-1 added, CONTRACT.LOGGING-2 added, CONTRACT.LOGGING-3 added, CONTRACT.LOGGING-4 added, ACTIVITY.LOG-4 added, HOST.SERVICE-9 added, GCP.LOGGING-1 added, GCP.LOGGING-2 added, GCP.LOGGING-3 added, GCP.LOGGING-4 added, AWS.LOGGING-1 added, AWS.LOGGING-2 added, AWS.LOGGING-3 added, AWS.LOGGING-4 added, AWS.LOGGING-5 added, CONFIG.FILE-3 compatible, CONFIG.FILE-4 compatible, CONFIG.LOADER-16 compatible, CONFIG.LOADER-17 compatible, CONTRACT.ADAPTER-4 compatible, CONTRACT.ADAPTER-5 compatible, CONTRACT.CONFORMANCE-1 compatible, CONTRACT.CONFORMANCE-6 added]
commit-subject: "feat(contracts): the logging contract, its config, and the Cloud Logging and CloudWatch Logs adapters (RFC-0051)"
---

# RFC-0051: The logging contract, its config, and the Cloud Logging and CloudWatch Logs adapters

## Summary

The activity record (`activity.md`, issue #32) needs an external logging service to keep its entries.
The author decided on 2026-11-27 and 2026-11-28 (`activity.md` ACTIVITY.U-2, ACTIVITY.U-9, ACTIVITY.U-11, ACTIVITY.U-13;
`contracts/logging.md` CONTRACT.U-19, CONTRACT.U-20, CONTRACT.D-18, CONTRACT.D-19; `adapter-gcp/logging.md` GCP.D-12 to GCP.D-14;
`adapter-aws/logging.md` AWS.D-9 to AWS.D-11) to model this as a general write-only **`logging`** service
kind—matching `storage`, `database`, `authentication` and `secrets`—with Google Cloud Logging and
AWS CloudWatch Logs as its first adapters. Core keeps signing inside core and passes signed activity
envelopes as `record.payload`. This RFC delivers everything up to the logging adapter. Core does not
record activity yet: that is RFC-0052.

1. `@genoacms/contracts/logging`: the types of the write-only contract (CONTRACT.LOGGING-1),
   `defineLoggingAdapter`, and the registry `LoggingAdapters` (CONTRACT.ADAPTER-4, CONTRACT.ADAPTER-5).
2. `@genoacms/config`: the optional stanza `logging: { providers }`, `loggingProvider`, exactly one
   provider of the kind `logging` (ACTIVITY.LOG-4, CONFIG.FILE-3, CONFIG.FILE-4, CONFIG.LOADER-16, CONFIG.LOADER-17), and `host.logging()`
   (HOST.SERVICE-9).
3. `@genoacms/conformance`: `runLoggingConformance`, which checks CONTRACT.LOGGING-2 against any logging adapter
   given a way to read a record back.
4. `@genoacms/adapter-gcp/logging`: one Cloud Logging entry per record, `record.payload` directly in
   `jsonPayload`, one awaited `entries.write` without `partialSuccess` (GCP.LOGGING-1 to GCP.LOGGING-4). No `retentionDays`: a Cloud Logging
   bucket always has a retention (GCP.D-13).
5. `@genoacms/adapter-aws/logging`: one CloudWatch Logs event per record, one stream per process
   with deduplicated cold-start initialization, `retentionDays` applied only to a log group without
   retention (AWS.LOGGING-1 to AWS.LOGGING-5).

**Amended after its falsification audit** (`contracts/logging.md` CONTRACT.S-10):
- CONTRACT.CONFORMANCE-6 states what the mutant tests check: each mutant fails exactly the tests it names, the test
  holding its assertion among them (CONTRACT.F-70), and the logging mutants cover `at`, `severity`,
  escaping and the 64 KiB bound (CONTRACT.F-69);
- GCP.LOGGING-3 and AWS.LOGGING-2 stop claiming a verification no test of theirs runs; that a signed entry verifies
  is `activity.md` ACTIVITY.LOG-2's, checked end to end (GCP.F-42, AWS.F-31);
- tests for what no test checked: the logging types and `defineLoggingAdapter`'s argument (CONTRACT.F-68),
  `logging: null` and the manifest's `logging` (ACTIVITY.F-1), `host.logging()` failing, closed and
  misconfigured (HOST.F-1), every severity and the options of the GCP adapter (GCP.F-41), and the order of
  the AWS adapter's calls, a failed `PutRetentionPolicy`, omitted labels and its options (AWS.F-30).
  No code changes.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| the test files of §Tests by the amendment; `packages/conformance/vitest.config.js`, `tsconfig.test-d.json`, and `typescript` added to its `devDependencies` with `pnpm-lock.yaml`, by the amendment | the type test of CONTRACT.CONFORMANCE-1 and the tests of CONTRACT.S-10's findings |
| `packages/contracts/src/logging/index.d.ts` | new: `LogSeverity`, `LogRecord`, `Adapter`, `MAX_RECORD_BYTES`, `recordBytes` |
| `packages/contracts/src/logging/index.js` | new: `MAX_RECORD_BYTES = 65_536`, `recordBytes(record)` |
| `packages/contracts/src/logging/types.test-d.ts` | new, by §Tests |
| `packages/contracts/src/logging.test.js` | new, by §Tests |
| `packages/contracts/src/index.js`, `packages/contracts/src/index.d.ts` | `defineLoggingAdapter = stamp('logging')`; export the type `LoggingAdapter` |
| `packages/contracts/src/registry.d.ts` | `interface LoggingAdapters {}`, exported |
| `packages/contracts/src/define.test.js` | the CONTRACT.ADAPTER-5 test covers `defineLoggingAdapter` |
| `packages/contracts/package.json` | export `./logging` (`types`, `import`), as `./storage` |
| `packages/config/src/config.ts` | `logging?: { providers: Providers }` on `Config`, doc comment naming `activity.md` ACTIVITY.LOG-4 |
| `packages/config/src/providers.ts`, `packages/config/src/index.ts` | `loggingProvider` helper typed by `LoggingAdapters` (CONFIG.FILE-4) |
| `packages/config/src/manifest.ts` | `AdapterKind` gains `'logging'` |
| `packages/config/src/load/descriptors.ts` | `SERVICES` gains `{ stanza: 'logging', collection: 'providers', kind: 'logging' }`, after `secrets` |
| `packages/config/src/load/rules.ts` | `loggingProviderCount`, after `secretsProviderCount` in `RULES`, comment `// ACTIVITY.LOG-4` |
| `packages/config/src/host/index.ts` | `Host.logging: () => Promise<LoggingAdapter \| undefined>`, by HOST.SERVICE-9, comment `// HOST.SERVICE-9` |
| `packages/config/test/types/config.test.ts` | the `logging` stanza and `loggingProvider` type-check; `logging: { providers: 1 }` is a type error |
| `packages/config/src/load/loader.test.ts`, `packages/config/src/host/host.test.ts` | by §Tests |
| `packages/conformance/src/logging.js` | new: `runLoggingConformance(adapter, fixture)` |
| `packages/conformance/src/index.js`, `packages/conformance/src/index.d.ts` | export `runLoggingConformance` |
| `packages/conformance/test/memory.js` | `memoryLogging()`, returning `{ adapter, readBack }` over one store |
| `packages/conformance/test/logging.test.js` | new: the suite against `memoryLogging()`, and against each mutant |
| `packages/conformance/test/package.test.js`, `packages/conformance/test/registration/suites.registration.js` | the CONTRACT.CONFORMANCE-1 tests cover `runLoggingConformance` |
| `packages/conformance/test/mutants/logging.js`, `packages/conformance/test/mutants/logging.mutant.js` | new, as `storage.js` and `storage.mutant.js` |
| `packages/adapter-gcp/src/logging/descriptor.ts` | new, by GCP.LOGGING-1 |
| `packages/adapter-gcp/src/logging/runtime.ts` | new, by GCP.LOGGING-2 to GCP.LOGGING-4 |
| `packages/adapter-gcp/src/logging/descriptor.test.ts`, `packages/adapter-gcp/src/logging/runtime.test.ts` | new, by §Tests |
| `packages/adapter-gcp/test/contract/logging.test.ts` | new, by §Tests |
| `packages/adapter-gcp/test/conformance.test.ts` | runs `runLoggingConformance` against the runtime |
| `packages/adapter-gcp/test/contract/loggingReadBack.ts` | new: `cloudLoggingReadBack(projectId, logName)`, the read-back of the contract and conformance tests |
| `packages/adapter-gcp/test/contract/gcp.ts` | `export const loggingLog = \`genoacms-contract-${runId}\`` |
| `packages/adapter-gcp/package.json` | exports `./logging`, `./logging/runtime`; dependency `@google-cloud/logging` `^11` |
| `packages/adapter-aws/src/logging/descriptor.ts` | new, by AWS.LOGGING-1 |
| `packages/adapter-aws/src/logging/runtime.ts` | new, by AWS.LOGGING-2 to AWS.LOGGING-5 |
| `packages/adapter-aws/src/logging/descriptor.test.ts`, `packages/adapter-aws/src/logging/runtime.test.ts` | new, by §Tests |
| `packages/adapter-aws/test/contract/logging.test.ts` | new, by §Tests |
| `packages/adapter-aws/test/conformance.test.ts` | runs `runLoggingConformance` against the runtime |
| `packages/adapter-aws/test/contract/loggingReadBack.ts` | new: `cloudWatchReadEvent(region, logGroup)` and `cloudWatchReadBack(region, logGroup)`, by `FilterLogEvents` |
| `packages/adapter-aws/test/contract/aws.ts` | `export const loggingLogGroup = \`genoacms-contract-${runId}\``; `createRunLogGroup()`, `deleteRunLogGroup()` |
| `packages/adapter-aws/package.json` | exports `./logging`, `./logging/runtime`; dependency `@aws-sdk/client-cloudwatch-logs`, the version of the other `@aws-sdk` clients |
| `packages/docs/src/routes/guide/config/services/+page.md` | a section `## Logging`: the stanza, `loggingProvider`, exactly one provider, nothing recorded without it, the two adapters with their options and IAM |
| `packages/docs/src/routes/guide/config/providers/+page.md` | the helpers table gains `loggingProvider` |
| `pnpm-lock.yaml` | updated lockfile for `@google-cloud/logging` and `@aws-sdk/client-cloudwatch-logs` |
| `.changeset/logging-contract.md` | `'@genoacms/contracts': minor`, `'@genoacms/config': minor`, `'@genoacms/conformance': minor`, `'@genoacms/adapter-gcp': minor`, `'@genoacms/adapter-aws': minor`; one paragraph each |

```ts
// packages/contracts/src/logging/index.d.ts
type LogSeverity = 'debug' | 'info' | 'notice' | 'warning' | 'error'

interface LogRecord {
  readonly at: number
  readonly severity: LogSeverity
  readonly category: string
  readonly labels?: Record<string, string>
  readonly payload: Record<string, unknown>
}

interface Adapter {
  readonly write: (record: LogRecord) => Promise<void>
}

declare const MAX_RECORD_BYTES: 65536
/** The UTF-8 length of `JSON.stringify(record)`. */
declare function recordBytes (record: LogRecord): number

export { MAX_RECORD_BYTES, recordBytes }
export type { LogSeverity, LogRecord, Adapter }

// packages/conformance/src/index.d.ts
declare function runLoggingConformance (
  adapter: LoggingAdapter,
  fixture: {
    /** Resolves the stored record whose `category` is `category`, or `undefined` when none is stored yet. */
    readBack: (category: string) => Promise<LogRecord | undefined>
    /** How long to keep asking `readBack`; default 60_000 ms. */
    readTimeoutMs?: number
  }
): void
```

## Specification

The added statements are as `contracts/logging.md` (CONTRACT.LOGGING-1 to CONTRACT.LOGGING-4), `activity.md` (ACTIVITY.LOG-4),
`host.md` (HOST.SERVICE-9), `adapter-gcp/logging.md` (GCP.LOGGING-1 to GCP.LOGGING-4) and `adapter-aws/logging.md` (AWS.LOGGING-1 to
AWS.LOGGING-5) give them at this RFC's commit; their state becomes `new (RFC-0051)`. ACTIVITY.LOG-4's sentence "When
it is absent, nothing is recorded" is met in this RFC by the absence of any recording; RFC-0052
makes core record.

The changed statements, with the inserted text marked:

### `architecture/configuration.md`

#### CONFIG.FILE-3 · The config's shape (changed, compatible)

In the `Config` interface, after `secrets`:

```ts
  secrets: { providers: XP, prefix?: string }   // exactly one provider; prefix by SECRETS.REFERENCE-9
  logging?: { providers: Providers }            // exactly one provider when present (activity.md ACTIVITY.LOG-4)
```

The rest of CONFIG.FILE-3 is unchanged.

#### CONFIG.FILE-4 · Authoring helpers (changed, compatible)

`defineConfig(config)` returns its argument. `storageProvider`, `databaseProvider`,
`authenticationProvider`, `secretsProvider`, <ins>`loggingProvider`, </ins>`languageProvider` and
`deploymentTarget` each take an adapter specifier and its options and return `{ adapter, options }`.
The rest of CONFIG.FILE-4 is unchanged.

#### CONFIG.LOADER-16 · Descriptors load from the project (changed, compatible)

`… a reason being <ins>`kind <kind as JSON> is not a service kind`, the service kinds being
`storage`, `database`, `authentication`, `secrets`, `logging`, `language` and `deployment`</ins>, …`
The rest of CONFIG.LOADER-16 is unchanged.

#### CONFIG.LOADER-17 · The manifest (changed, compatible)

`readonly kind: 'storage' | 'database' | 'authentication' | 'secrets' | <ins>'logging' | </ins>'language' | 'deployment'`.
The rest of CONFIG.LOADER-17 is unchanged.

### `architecture/contracts/adapter-model.md`

#### CONTRACT.ADAPTER-4 · Registries (changed, compatible)

`StorageAdapters`, `DatabaseAdapters`, `AuthenticationAdapters`, `SecretsAdapters`,
<ins>`LoggingAdapters`, </ins>`LanguageAdapters` and `DeploymentTargets` are interfaces an adapter
augments, … (unchanged).

#### CONTRACT.ADAPTER-5 · Stamping the kind (changed, compatible)

`defineStorageAdapter`, `defineDatabaseAdapter`, `defineAuthenticationAdapter`,
`defineSecretsAdapter`, <ins>`defineLoggingAdapter`, </ins>`defineLanguageAdapter` and
`defineDeploymentTarget` return a frozen copy of the descriptor they are given with `kind` set to
`storage`, `database`, `authentication`, `secrets`, <ins>`logging`, </ins>`language` or
`deployment`, … (unchanged).

### `architecture/contracts/conformance.md`

#### CONTRACT.CONFORMANCE-1 · Calling a suite registers it (changed, compatible)

```ts
declare function runStorageConformance (adapter: StorageAdapter, fixture: { bucket: string }): void
declare function runDatabaseConformance (
  adapter: DatabaseAdapter,
  fixture: { collection: CollectionReference, testDocuments: [Document, Document] }
): void
<ins>declare function runLoggingConformance (
  adapter: LoggingAdapter,
  fixture: { readBack: (category: string) => Promise<LogRecord | undefined>, readTimeoutMs?: number }
): void</ins>
```

The rest of CONTRACT.CONFORMANCE-1 is unchanged.

### Amended by the audit

**CONTRACT.CONFORMANCE-6**, `added` (it was new with no RFC; this RFC's mutant tests carry it). It becomes:

> The package's own tests run each suite against adapters that each violate one of its assertions,
> every assertion violated by at least one of them, and expect exactly the tests the adapter names
> to fail, the test holding that assertion among them (CONTRACT.D-5).

**GCP.LOGGING-3**, by the amendment. The sentence `Read back, a jsonPayload holding a signed envelope
verifies as core signed it (signing.md SIGNING.VERIFY-1).` is removed; `jsonPayload` kept member for member
is what the adapter promises, and `activity.md` ACTIVITY.LOG-2 verifies what core signed.

**AWS.LOGGING-2**, by the amendment. The sentence `Parsed back, a payload holding a signed envelope verifies
as core signed it (signing.md SIGNING.VERIFY-1).` is removed, for the same reason.

### Details for the implementer

- **`recordBytes`** is `Buffer.byteLength(JSON.stringify(record), 'utf8')`. It is in the contract so
  that RFC-0052's bounding (`activity.md` ACTIVITY.LOG-1) and the conformance suite measure alike. CONTRACT.LOGGING-2's
  bound is the caller's: an adapter does not refuse a larger record, and the suite never sends one.
- **`loggingProviderCount`** returns nothing when `logging` is absent (`!Object.hasOwn(ctx.config,
  'logging')`). When `logging` is present and either `logging` or `logging.providers` is not a plain
  object (for instance `logging: {}` or `logging: { providers: null }`), it reports
  `config/logging-provider-count` at `logging.providers` reading `exactly one provider is allowed,
  found 0`, avoiding the `CONFIG.F-29` gap where `CONFIG.LOADER-1` skips optional stanzas; otherwise it reports that
  issue whenever the number of keys is not 1.
- **`host.logging()`** checks the count before constructing (treating a missing or non-object
  `providers` as 0 so a hand-built manifest never throws a raw `TypeError`), as `secrets()` does,
  using `constructions.getOrCreate('logging', …)` and `instantiate(entry,
  'logging.providers.<name>', name, [], deps)`. `deps` is the ordinary one: a logging adapter's
  `credentials` may use `secret()`.
- **GCP runtime.** `const logging = new Logging({ projectId, ...credentials })`; the request is
  `{ logName: formatLogName(projectId, logName ?? 'genoacms'), resource: { type: 'global' } }`.
  `write(record)` builds `labels` from `genoacms_${key}: value` for each own entry of
  `record.labels` and then sets `genoacms_category: record.category` last (so a label named
  `category` cannot shadow it), and awaits
  `logging.loggingService.writeLogEntries({ ...request, entries: [new Entry({ timestamp: { seconds, nanos }, severity: record.severity.toUpperCase(), labels }, record.payload).toJSON()] })`,
  the timestamp exact to the millisecond of `record.at`. Never `LogSync`, never `Log.write`, which
  adds a diagnostic entry and sets `partialSuccess` (GCP.D-14). `formatLogName` percent-encodes the log
  name (GCP.LOGGING-3).
- **AWS runtime.** State per instance: `stream: string | undefined`, `initPromise: Promise<string> | undefined`.
  `ensureReady()`: if `stream` is set, return it; if `initPromise` is set, await it; otherwise set
  `initPromise` to run (1) when `retentionDays` is set, AWS.LOGGING-4, then (2) `CreateLogStream` with a new
  name by AWS.LOGGING-3, then set `stream = name` and return `name`, clearing `initPromise` on rejection so
  the next call retries from scratch (AWS.D-9, AWS.LOGGING-3, AWS.LOGGING-4). `write(record)` awaits `ensureReady()`,
  sends `PutLogEvents({ logGroupName, logStreamName, logEvents: [{ timestamp: record.at, message:
  JSON.stringify(record) }] })`, and rejects with `logging/rejected: ${JSON.stringify(info)}` when
  the response carries `rejectedLogEventsInfo` (AWS.LOGGING-5).
- **Conformance suite** (`runLoggingConformance`), in a `describe('logging conformance')`:
  each case builds a record whose `category` is `conformance.<random UUID>`, whose `severity` is
  `'notice'`, whose `labels` is `{ action: 'conformance.test', subject: 'agent:conformance' }`, and
  whose `payload` holds a signed-envelope-shaped object `{ alg: 'ML-DSA-65', keyId: 'conformance',
  type: 'genoacms.activityEntry.v1', payload: { at, … }, signature: <base64 of 3309 random bytes> }`.
  It reads back by asking `fixture.readBack(category)` every second until it resolves a record or
  `readTimeoutMs` passes.

## Non-goals

- By the amendment: verifying a signed envelope in an adapter's own tests. It needs core's keys,
  which only the e2e tests have.

- Recording activity, the `Actor`, the signed entry, the timeout, fail-open handling (`activity.md`
  ACTIVITY.RECORD-1 to ACTIVITY.RECORD-6, ACTIVITY.LOG-1 to ACTIVITY.LOG-3): RFC-0052.
- The signing key cache (`activity.md` ACTIVITY.D-5, `signing.md` SIGNING.POLICY-1): RFC-0053.
- A reader capability (`contracts/logging.md` CONTRACT.U-19), a file or bucket adapter, a queue adapter.
- Routing `console.warn` / stderr process logs through `host.logging()`.
- Creating the GCP log bucket, the log router sink or the CloudWatch log group: the operator's. The
  guide page says how; no code does it.
- `retentionDays` on the GCP adapter (GCP.D-13).
- Validating `logging` stanza members other than `providers`: there are none.

## Tests

- `packages/contracts/src/logging/types.test-d.ts` (unit) › `CONTRACT.LOGGING-1: the logging adapter and record types`:
  given the types, when an object with `write(record: LogRecord): Promise<void>` is assigned to
  `Adapter`, then it compiles; and a record without `payload`, with an unknown `severity`, or with a
  numeric `category`, does not.
- `packages/contracts/src/logging.test.js` (unit) › `CONTRACT.LOGGING-2: recordBytes is the UTF-8 length of the record as JSON`:
  given a record whose `category` holds `é` and `€`, when `recordBytes` measures it, then it equals
  `Buffer.byteLength(JSON.stringify(record))`, and `MAX_RECORD_BYTES` is 65 536.
- `packages/contracts/src/define.test.js` (unit) › the existing CONTRACT.ADAPTER-5 test, extended: `defineLoggingAdapter`
  returns a frozen copy with `kind: 'logging'`, replacing a `kind` it was given.
- `packages/config/src/load/loader.test.ts` (unit):
  - `ACTIVITY.LOG-4: a config without the logging stanza loads`: given a valid config with no `logging`, when
    it loads, then there is no issue and the manifest's config has no `logging`.
  - `ACTIVITY.LOG-4: exactly one logging provider`: given `logging: {}`, `logging: { providers: null }`,
    `logging.providers` with zero, then two providers, when each loads, then each gives one issue
    `config/logging-provider-count` at `logging.providers` reading `exactly one provider is allowed,
    found 0` (for the first three) and `… found 2`.
  - `ACTIVITY.LOG-4, CONFIG.LOADER-3: a logging provider must be a logging adapter`: given `logging.providers.log` naming
    a storage descriptor, when it loads, then the issue is `config/kind-mismatch` at
    `logging.providers.log.adapter`, `<specifier> is a storage adapter, configured under logging`.
  - `CONFIG.LOADER-16: logging is a service kind`: given a descriptor with `kind: 'logging'`, when it loads
    under `logging.providers`, then there is no `config/descriptor-invalid` issue; given one with
    `kind: 'logger'`, then the reason is `kind "logger" is not a service kind`.
  - `CONFIG.LOADER-17: the manifest records a logging adapter`: given a logging provider, when the config
    loads, then `manifest.adapters[<specifier>].kind` is `logging` and `runtime` is the
    descriptor's.
- `packages/config/src/host/host.test.ts` (unit):
  - `HOST.SERVICE-9: logging() is undefined without the stanza`: given a manifest with no `logging`, when
    `logging()` is awaited, then it is `undefined` and `load` was never called.
  - `HOST.SERVICE-9: logging() constructs the one adapter once`: given one logging provider, when `logging()`
    is called twice at once, then `create` ran once, with `resources` `[]` and the provider's name,
    and both calls got the same adapter.
  - `HOST.SERVICE-9: logging() refuses a provider count other than one`: given two logging providers in the
    manifest, when `logging()` is awaited, then it rejects with a `HostError` whose message is
    `logging/provider-count: exactly one logging provider is allowed, found 2`.
  - `HOST.SERVICE-9: a logging stanza or providers that is not an object counts as no provider`: given
    `logging` set to `null`, a string, or `{ providers }` with `providers` `null`, a string or an
    array, when `logging()` is awaited, then it rejects with a `HostError` whose message is
    `logging/provider-count: exactly one logging provider is allowed, found 0`, and nothing loads.
  - `HOST.SERVICE-9: a logging provider's credentials resolve through the secrets store`: given a logging
    provider whose `credentials` is `secret('LOG_KEY')` and a store holding it, when `logging()` is
    awaited, then `create` received the stored value, decoded as the descriptor declares.
- `packages/config/test/types/config.test.ts` (unit, unverified: `tsc`) › `logging` with
  `loggingProvider(...)` compiles; `logging: { providers: 1 }` is a type error.
- `packages/conformance/test/logging.test.js` (conformance):
  - the suite against `memoryLogging()` passes;
  - `CONTRACT.CONFORMANCE-6: each logging assertion fails against its mutant`: given each mutant of
    `test/mutants/logging.js`, when the suite runs against it in a child Vitest, then the tests the
    mutant names fail and no other.
- The suite's own cases, `packages/conformance/src/logging.js` (conformance, contract):
  - `CONTRACT.LOGGING-2: a written record reads back member for member`: given a record, when `write` resolves
    and the record is read back, then it deep-equals the record sent.
  - `CONTRACT.LOGGING-2: write resolves only once the record is stored`: given a record, when `write` resolves,
    then the record reads back within `readTimeoutMs`. (Mutant: an adapter that resolves before
    storing and stores nothing.)
  - `CONTRACT.LOGGING-2: a record of 64 KiB is stored whole`: given a record padded through `payload` until
    `recordBytes` is exactly 65 536, when written and read back, then it deep-equals the record
    sent.
  - `CONTRACT.LOGGING-2: the payload is kept intact`: given a record whose `payload` holds a nested object, an
    empty object, an integer of 13 digits and a string with `"`, `\` and a line break, when written
    and read back, then `payload` deep-equals the one sent. (Mutant: an adapter that drops empty
    objects, and one that re-serializes numbers as strings.)
- `packages/adapter-gcp/src/logging/descriptor.test.ts` (unit):
  - `GCP.LOGGING-1: the logging descriptor`: given the descriptor, then its kind is `logging`, its runtime
    `@genoacms/adapter-gcp/logging/runtime`, and `secretOptions` `{ credentials: 'json' }`.
  - `GCP.LOGGING-1, GCP.SHARED-2, GCP.SHARED-3: logging options are validated`: given options with an unknown key, then
    `unknown option '<key>'`; without `projectId`, then `projectId is required and must be a non-empty
    string`; given `retentionDays: 30`, then `unknown option 'retentionDays'`.
  - `GCP.LOGGING-1: logName is checked`: given `logName` `''`, `'a b'`, and 513 `a`s, then each gives
    `logName must be 1 to 512 characters of letters, digits, '_', '-', '.' and '/'`; given
    `'genoacms/audit.prod-1_x'`, then no reason.
- `packages/adapter-gcp/src/logging/runtime.test.ts` (unit, `@google-cloud/logging` mocked):
  - `GCP.LOGGING-2, GCP.SHARED-4: one client per provider, ADC without credentials`: given two constructions, one
    with `credentials`, then two `Logging` clients were created, the first with `{ projectId }` only,
    the second with `{ projectId, credentials }`.
  - `GCP.LOGGING-1: the default log name`: given no `logName`, when a record is written, then it was written
    to the log `genoacms`; given `logName: 'audit/x'`, then to `audit/x`.
  - `GCP.LOGGING-3: a record becomes one log entry`: given a record with `severity: 'notice'`, `category:
    'activity'`, `labels: { action: 'page.build', subject: 'u1' }` and `payload`, when written, then
    the one written entry has resource `{ type: 'global' }`, timestamp `new Date(record.at)`,
    severity `NOTICE`, labels `{ genoacms_category: 'activity', genoacms_action: 'page.build',
    genoacms_subject: 'u1' }` and data deep-equal to `record.payload`; given a record without
    `labels`, then `labels` holds only `{ genoacms_category }`.
  - `GCP.LOGGING-3: a time before 1970 keeps its nanoseconds within a second`: given `at: -1`, when
    written, then the timestamp is `{ seconds: -1, nanos: 999_000_000 }`.
  - `GCP.LOGGING-4: one write per call, awaited`: given a `write` that resolves after a delay, when
    `write(record)` is called, then it resolves only after `writeLogEntries` did, and `writeLogEntries` was
    called once with one entry and no `partialSuccess`.
  - `GCP.LOGGING-4, CONTRACT.LOGGING-3: a failed write rejects with its error`: given `writeLogEntries` rejecting with an error,
    when written, then `write` rejects with that same error object.
- `packages/adapter-gcp/test/contract/logging.test.ts` (contract, `GENOACMS_TEST_GCP=1`):
  - `GCP.LOGGING-3, GCP.LOGGING-4: a record is written to Cloud Logging and reads back`: given the runtime on log
    `loggingLog`, when a record is written, then within 60 s `entries.list` with
    `logName="projects/<project>/logs/<loggingLog>" AND labels.genoacms_category="<category>"` finds
    one entry whose `jsonPayload` deep-equals `record.payload`, whose severity matches
    `record.severity.toUpperCase()`, and whose `labels` carry `genoacms_category` and each
    `genoacms_<key>`.
- `packages/adapter-gcp/test/conformance.test.ts` (contract, `GENOACMS_TEST_GCP=1`): the suite runs
  against the runtime on `loggingLog`, reading back with `entries.list` filtered by
  `labels.genoacms_category` and reconstructing the `LogRecord` from entry metadata + `jsonPayload`.
- `packages/adapter-aws/src/logging/descriptor.test.ts` (unit):
  - `AWS.LOGGING-1: the logging descriptor`: kind `logging`, runtime `@genoacms/adapter-aws/logging/runtime`,
    `secretOptions` `{ credentials: 'json' }`.
  - `AWS.LOGGING-1, AWS.SHARED-2, AWS.SHARED-3: logging options are validated`: an unknown key, a missing `region`, a
    missing `logGroup` each give their reason.
  - `AWS.LOGGING-1: logGroup is checked`: given `'a b'` and 513 `a`s, then the `logGroup must be …` reason;
    given `'/genoacms/logging#1'`, then none.
  - `AWS.LOGGING-1, CONTRACT.LOGGING-4: retentionDays is one of the periods CloudWatch accepts`: given each of the 22 periods,
    then no reason; given 0, 2, 36500, 30.5 and `'30'`, then each gives the `retentionDays must be one
    of …` reason.
- `packages/adapter-aws/src/logging/runtime.test.ts` (unit, the client's `send` mocked):
  - `AWS.LOGGING-2: a record becomes one log event`: given a record, when written, then `PutLogEvents` got one
    event whose `timestamp` is `record.at` and whose `message` parses to the record.
  - `AWS.LOGGING-3: one stream per instance, deduplicated across concurrent first writes`: given an instance
    and a clock at 2026-11-28T23:59:59Z, when two records are written concurrently, then
    `CreateLogStream` ran once, with a name matching
    `^2026/11/28/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`, and both
    `PutLogEvents` calls named it; a second instance created a different stream.
  - `AWS.LOGGING-3: a failed stream creation is retried with a new name`: given `CreateLogStream` failing
    once, when two records are written, then the first write rejects with that error and the second
    creates a stream with another name and writes to it.
  - `AWS.LOGGING-4, CONTRACT.LOGGING-4: retention is set only on a group without one`: given `retentionDays: 30` and a group
    without `retentionInDays`, when two records are written, then `DescribeLogGroups` ran once and
    `PutRetentionPolicy` once, with 30; given a group with `retentionInDays: 7`, then no
    `PutRetentionPolicy`; given no `retentionDays`, then neither call.
  - `AWS.LOGGING-4: the group is matched by its exact name`: given `DescribeLogGroups` answering `/a` and
    `/a/b` for the prefix `/a`, where `/a` has retention and `/a/b` has none, then no
    `PutRetentionPolicy`.
  - `AWS.LOGGING-4: a failed retention step rejects and is retried`: given `DescribeLogGroups` failing once,
    when two records are written, then the first write rejects with that error, wrote nothing, and
    the second runs the retention step and writes.
  - `AWS.LOGGING-5: discarded events fail the write`: given `PutLogEvents` resolving with
    `rejectedLogEventsInfo: { tooOldLogEventEndIndex: 0 }`, then `write` rejects with
    `logging/rejected: {"tooOldLogEventEndIndex":0}`.
  - `AWS.LOGGING-5, CONTRACT.LOGGING-3: a failed call rejects with its error`: given `PutLogEvents` rejecting, then
    `write` rejects with that same error object.
- `packages/adapter-aws/test/contract/logging.test.ts` (contract, `GENOACMS_TEST_AWS=1`), with the
  group `loggingLogGroup` created before and deleted after the file:
  - `AWS.LOGGING-2, AWS.LOGGING-3, AWS.LOGGING-5: a record is written to CloudWatch Logs and reads back`: given the runtime,
    when a record is written, then within 60 s `FilterLogEvents` on the group finds one event whose
    message parses to the record, in a stream whose name matches AWS.LOGGING-3.
  - `AWS.LOGGING-4, CONTRACT.LOGGING-4: retention is set on a group without one, and kept on a group with one`: given the run's
    group without retention and `retentionDays: 1`, when a record is written, then the group's
    `retentionInDays` is 1; given a second run group created with retention 3, then after a write it
    is still 3.
- `packages/adapter-aws/test/conformance.test.ts` (contract, `GENOACMS_TEST_AWS=1`): the suite runs
  against the runtime on `loggingLogGroup`, reading back with `FilterLogEvents` and the pattern
  `{ $.category = "<category>" }`.

By the amendment (CONTRACT.S-10). No test below needs a change of code; one that fails is a defect, and
amends this RFC before anything else.
- `packages/contracts/src/logging/types.test-d.ts` (unit) › `CONTRACT.LOGGING-1: the record's members are
  read-only and typed`: given `LogRecord`, then each member is `readonly`; `labels` is
  `Record<string, string> | undefined`; `payload` is `Record<string, unknown>`; a record without
  `at`, with `labels: { a: 1 }` or with `payload: 'x'` does not compile.
- `packages/contracts/src/logging/types.test-d.ts` (unit) › `CONTRACT.ADAPTER-4, CONTRACT.ADAPTER-5: defineLoggingAdapter is
  typed by the logging registry`: given `defineLoggingAdapter`, then its return type's `kind` is
  `'logging'`; given `LoggingAdapters` augmented with `'x/log': { a: string }`, then
  `OptionsOf<LoggingAdapters, 'x/log'>` is `{ a: string }`.
- `packages/contracts/src/define.test.js` (unit) › `CONTRACT.ADAPTER-5: %o leaves the descriptor it is given
  unchanged`, for each stamp: given a descriptor object with `kind: 'something-else'`, when stamped,
  then the object passed in still has that `kind`, is not frozen, and has the same keys.
- `packages/config/src/load/loader.test.ts` (unit):
  - `ACTIVITY.LOG-4: exactly one logging provider (a stanza of null)`, a case of the existing table: given
    `logging: null`, when it loads, then
    the one issue is `config/logging-provider-count` at `logging.providers`, `exactly one provider
    is allowed, found 0`.
  - `ACTIVITY.LOG-4, CONFIG.LOADER-17: the manifest carries the logging stanza`: given one logging provider, when the
    config loads, then `manifest.config.logging.providers` deep-equals the stanza's providers.
- `packages/config/src/manifest.test.ts` (unit) › `CONFIG.LOADER-19, ACTIVITY.LOG-4: the runtime manifest keeps the
  logging stanza`: given a manifest with `config.logging`, when `toRuntimeManifest` runs, then the
  result's `config.logging` deep-equals it.
- `packages/config/src/host/host.test.ts` (unit):
  - `HOST.SERVICE-9, HOST.SERVICE-2: a logging construction that rejects is tried again`: given a logging provider
    whose `create` rejects once, when `logging()` is awaited twice, then the first rejects with
    that error and the second resolves to the adapter, `create` having run twice.
  - `HOST.SERVICE-9, HOST.SERVICE-7: close() discards the logging adapter`: given `logging()` resolved, when
    `close()` resolves and `logging()` is awaited again, then `create` has run twice.
  - `HOST.SERVICE-9, HOST.SERVICE-3: a failing logging option reports its path`: given a logging provider whose
    `credentials` names a secret the store does not hold, when `logging()` is awaited, then it
    rejects with `secrets/missing`, its message naming `logging.providers.<name>.options.credentials`.
- `packages/config/test/types/config.test.ts` (unit, unverified: `tsc`) › `loggingProvider` with
  a specifier registered in `LoggingAdapters` takes its option type; a wrong option is a type error.
- `packages/conformance/test/mutants/logging.js`: the mutant `cuts records over 32 KiB` becomes
  `cuts records over 65 535 bytes`, naming the same tests; new mutants `stores another at`,
  `stores another severity` and `escapes the line breaks of the payload`, each naming the tests that
  fail against it, so `CONTRACT.CONFORMANCE-6: each logging assertion fails against its mutant` covers them.
- `packages/conformance/test/index.test-d.ts` (unit, a Vitest type test the package's new
  `vitest.config.js` includes, with `tsconfig.test-d.json` and `typescript` as a dev dependency; in
  `test/`, as `src/` is published) › `CONTRACT.CONFORMANCE-1: the suites' signatures`: given `runLoggingConformance`,
  then it takes a `LoggingAdapter` and `{ readBack, readTimeoutMs? }` and returns `void`; a
  fixture without `readBack` does not compile.
- `packages/adapter-gcp/src/logging/runtime.test.ts` (unit):
  - `GCP.LOGGING-3: each severity is written in uppercase`: given one record of each `LogSeverity`, when
    each is written, then the entries' severities are `DEBUG`, `INFO`, `NOTICE`, `WARNING`,
    `ERROR` in that order.
  - `GCP.LOGGING-3: the payload is the entry's data, no more and no less`: given a payload with a nested
    object, an array, `null` and an empty object, when written, then the entry's `jsonPayload`,
    decoded from its `Struct`, `toStrictEqual`s the payload.
  - `GCP.LOGGING-2, GCP.SHARED-4: one client per provider, ADC without credentials` uses `toStrictEqual`, so a
    client created with `credentials: undefined` fails it.
- `packages/adapter-gcp/src/logging/descriptor.test.ts` (unit):
  - `GCP.LOGGING-1: credentials is accepted`: given `credentials` as a service account object, then no
    reason.
  - `GCP.LOGGING-1: logName is checked` also gives `'a#b'` the `logName must be …` reason.
- `packages/adapter-aws/src/logging/runtime.test.ts` (unit):
  - `AWS.LOGGING-4: retention is set before the stream is created`: given `retentionDays: 30` and a group
    without retention, when a record is written, then the commands ran in the order
    `DescribeLogGroups`, `PutRetentionPolicy`, `CreateLogStream`, `PutLogEvents`.
  - `AWS.LOGGING-4: a failed PutRetentionPolicy rejects the write and is retried`: given
    `PutRetentionPolicy` rejecting once, when two records are written, then the first write rejects
    with that error and creates no stream, and the second sets retention, creates a stream and
    writes.
  - `AWS.LOGGING-2: a record without labels has none in its message`: given a record without `labels`,
    when written, then the parsed message has no `labels` key.
  - `AWS.LOGGING-1: the client takes the region and credentials`: given `credentials`, when the provider
    is created, then the `CloudWatchLogsClient` was configured with that `region` and those
    credentials.
- `packages/adapter-aws/src/logging/descriptor.test.ts` (unit):
  - `AWS.LOGGING-1: credentials is accepted`: given `credentials` with an access key, then no reason.
  - `AWS.LOGGING-1: logGroup is checked` also gives `'a@b'` the reason, and 512 `a`s none.
  - `AWS.LOGGING-1, CONTRACT.LOGGING-4: retentionDays is one of the periods CloudWatch accepts` also gives `null`
    the reason.

## Steps

1. **Baseline.** `pnpm -r test`, `pnpm --filter @genoacms/config test`, `pnpm run docs:check`:
   record the counts and any failure before starting.
2. **Stop point for the author: cloud grants for the contract tests.** The CI test identities need,
   before the contract tests can pass:
   - GCP (`GCP_TEST_SERVICE_ACCOUNT`): `roles/logging.logWriter` and `roles/logging.viewer` on
     `GCP_TEST_PROJECT`. The run's log is never deleted; its entries expire with `_Default`'s
     retention.
   - AWS (`AWS_TEST_ROLE_ARN`): `logs:CreateLogGroup`, `logs:DeleteLogGroup`, `logs:CreateLogStream`,
     `logs:PutLogEvents`, `logs:DescribeLogGroups`, `logs:PutRetentionPolicy` and
     `logs:FilterLogEvents` on `arn:aws:logs:<region>:<account>:log-group:genoacms-contract-*`.
3. **Tests first.** In a session that has not seen an implementation, write every test of §Tests,
   each marked `it.fails` (the type tests by a `// @ts-expect-error` that fails until the types
   exist), and commit them: `test: the logging contract tests, expected to fail (RFC-0051)`.
4. **Contracts.** `packages/contracts`: the `logging` module, `defineLoggingAdapter`,
   `LoggingAdapters`, the export. Remove the markers of its tests.
5. **Config.** Kind, slot, rule, stanza type, `loggingProvider`, `host.logging()`. Remove the
   markers of its tests.
6. **Conformance.** The suite, the memory adapter, the mutants. Remove the markers.
7. **GCP adapter.** Descriptor, runtime, exports, dependency. Remove the markers.
8. **AWS adapter.** Descriptor, runtime, exports, dependency. Remove the markers.
9. **Guide page and changeset.**
10. Run §Verification. Commit the code with the subject of this RFC. Then, in a documents commit,
    bring the added statements to current: their `Test:` lines name the files above, `State:` is
    removed, the **New** markers go, `verified` is updated; apply the changed text of CONFIG.FILE-3, CONFIG.FILE-4,
    CONFIG.LOADER-16, CONFIG.LOADER-17, CONTRACT.ADAPTER-4, CONTRACT.ADAPTER-5; set this RFC `status: auditing` with `commits`.
11. **Audit.** A falsification audit of every statement this RFC adds or changes, by an agent that
    did not write the code; findings amend this RFC (WORKFLOW §8.2). Then `status: implemented` with
    `audit` (done: `contracts/logging.md` CONTRACT.S-10).
12. **Amendment.** The findings of CONTRACT.S-10 in their documents, then this RFC, separately. Then the
    tests of §Tests by the amendment (`test: RFC-0051's audit tests`); none is expected to fail.
    Then CONTRACT.CONFORMANCE-6, GCP.LOGGING-3 and AWS.LOGGING-2 by §Amended by the audit, the findings fixed, the commits added to
    `commits`. The amended statements are audited again.

## Verification

```bash
pnpm --filter @genoacms/contracts test
# all pass, the new tests included
pnpm --filter @genoacms/config test
# all pass
pnpm --filter @genoacms/conformance test
# all pass; the mutant test reports each logging mutant failing its named tests
pnpm --filter @genoacms/adapter-gcp test
pnpm --filter @genoacms/adapter-aws test
# all pass; the contract files skip without GENOACMS_TEST_GCP / GENOACMS_TEST_AWS
GENOACMS_TEST_GCP=1 pnpm --filter @genoacms/adapter-gcp run test:contract
GENOACMS_TEST_AWS=1 pnpm --filter @genoacms/adapter-aws run test:contract
# with the operator's credentials and the GENOACMS_TEST_* variables: all pass
pnpm -r run build
pnpm run docs:check
# 0 error(s), 0 warning(s)
```

A falsification audit of each statement this RFC adds or changes (WORKFLOW §6.3), by an agent that
did not write the code, recorded as a Verification entry and named in `audit`. Until it finds nothing
open, this RFC is `auditing`, and its findings are fixed by amending it (WORKFLOW §8.2).

## Critique

**Pros**
- `logging` matches GenoaCMS's infrastructure-noun service taxonomy (`storage`, `database`,
  `authentication`, `secrets`), and keeps `SignedEnvelope` out of `@genoacms/contracts`.
- Nothing records yet, so this RFC can land, be audited and be deployed with no change of behavior
  for any instance; RFC-0052 then builds on a contract already proven against both clouds.
- The logging contract is one method (`write`). Each adapter is a page of code, and the conformance
  suite, with its mutants, checks the one property that matters to core: a resolved write is a
  stored record whose `payload` arrives intact.
- The runtime identity of each cloud needs only to write, except on AWS with `retentionDays`, which
  is opt-in and documented (AWS.D-10).
- Deduplicating AWS cold-start initialization prevents concurrent first writes from creating
  orphaned log streams.

**Cons & trade-offs**
- Operators configuring `logging` may assume process `console.warn` / stderr logs also route through
  it; the docs and guide page must state clearly that `logging` is for durable, awaited structured
  event records (starting with the activity record), not stdout debug logging.
- The contract tests leave data behind on GCP: a run's log cannot be deleted without
  `roles/logging.admin`, so its entries stay until `_Default` drops them, 30 days by default.
- Conformance at the contract level waits for each provider's ingestion, up to 60 s per case, which
  lengthens the `main` CI run by a few minutes.
- The AWS adapter makes up to three calls on its first write of a process (`DescribeLogGroups`,
  `CreateLogStream`, `PutLogEvents`), so the first logged event after a cold start is slower.
- `logging` joins the service kinds, so every tool that lists kinds (the loader, the manifest, the
  docs) changes in the same release; a third-party tool matching on the closed list would need an
  update.

**Blindspots & missed edge cases**
- By the amendment, no adapter test shows that a signed envelope survives the provider; the e2e
  test of ACTIVITY.LOG-2 does, for Cloud Logging only, and nothing does for CloudWatch Logs until an AWS e2e
  run exists.
- By the amendment, CONTRACT.CONFORMANCE-6 accepts a mutant that fails more tests than its assertion's, so it no
  longer shows that each test checks one thing; CONTRACT.D-4's IDs in titles carry that instead.
- Cloud Logging stores `jsonPayload` as a protobuf `Struct`, where every number is a double. An
  integer above 2^53 in a signed payload would come back changed and fail verification. Core's
  activity entries hold only `at` and counts, far below it; the suite's 13-digit integer checks the
  common case, not the limit.
- Cloud Logging enforces label key/value limits and key character restrictions; a caller passing a
  label key with unsupported characters or a value exceeding Cloud Logging's limit will have the
  write rejected (CONTRACT.LOGGING-3). Activity labels (`action`, `subject`) stay well within normal bounds,
  and RFC-0052 handles rejections fail-open.
- A CloudWatch log group deleted while a process runs makes every later write fail until the
  process restarts, because the stream is remembered. The failure is loud (CONTRACT.LOGGING-3), but the stream
  is not re-created.
- A `labels` key `category` is the caller's to avoid (CONTRACT.LOGGING-1), and nothing refuses it: on GCP the
  record's `category` wins, so the label is lost and the record does not read back whole. RFC-0052's
  labels are `action` and `subject` only.
- `host.logging()` rejects on a provider count other than one, but the loader reports that first
  (ACTIVITY.LOG-4); a runtime manifest built by another tool could still reach it.
