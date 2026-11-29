---
type: architecture
title: Logging contract
codes: [LOGS]
verified: 065208d0
---

# Logging contract

Part of the [service contracts](README.md). Markers, IDs and test references as defined there.

## Design

### Role

A **logging** adapter writes durable structured event records to an external logging service, such
as Google Cloud Logging or AWS CloudWatch Logs. Core's first consumer is the activity record
([`activity.md`](../activity.md)), which signs each entry as an envelope (`signing.md` ENV-1) and
passes it as `record.payload`; future consumers (such as security alerts) can write through the same
adapter without changing the contract.

A logging adapter is of the kind `logging`. It stores what it receives and never signs, verifies,
reads back or alters a record's payload. It is for **durable, awaited event logging**, not
high-volume debug tracing to stdout/stderr.

```mermaid
flowchart LR
  core["Core: activity record and other event producers"] -->|write: LOGS-2| logging[Logging adapter]
  logging --> gcp[Cloud Logging]
  logging --> aws[CloudWatch Logs]
  click core "../activity.md"
```

Each adapter specifies its own mapping onto the contract. Not part of the contract: reading records
back (operators inspect logs in their provider's console or SIEM, and an optional reader capability
per CD1 may be added later without changing `write`), where the provider keeps records, who may
delete them, and how its retention is set beyond `retentionDays` (LOGS-4); these belong to the
provider, and its adapter's document says how to configure them.

### Decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| CU19 | 2026-11-28: the logging contract is write-only (`write` only); reading records back is not part of the contract (`activity.md` AU8). An optional reader capability (CD1) can be added later without breaking `write`. | LOGS-1, LOGS-2 |
| CU20 | 2026-11-28: a logging adapter that can set its provider's retention takes it as an option, applied only where the provider has none; a retention configured at the provider always stands (`activity.md` AU9). | LOGS-4 |

**CD18. A record carries `at`, `severity`, `category` and optional `labels` beside an opaque JSON `payload`.**
LOGS-1.
*Why:* providers index, filter, severity-tag and route entries on fields of their own (a log entry's
timestamp, severity and labels), while consumers own what goes inside `payload` (for the activity
record, a signed envelope). Keeping `payload` opaque decouples every logging adapter from core's
signing format and document versions, just as the storage contract keeps stored bytes opaque.
*Cost:* when a consumer places a signed envelope in `payload`, the outer fields are not covered by
the signature. Any verifier checking an exported entry verifies `payload` first and reads all
authoritative fields from the signed payload inside it.

**CD19. Records are written one at a time, bounded to 64 KiB.** LOGS-2.
*Why:* without chains there is no shared head to batch around, and enforcing a hard 64 KiB
serialized record ceiling in callers guarantees every provider (including Cloud Logging and
CloudWatch Logs, both capped at 256 KiB per entry) can accept every record in a single call without
splitting.
*Cost:* one provider call per written record.

### Findings

| # | Finding | State |
| :-- | :-- | :-- |
| CF68 | **No test would notice the logging types losing `readonly`, `labels` accepting values other than strings, `at` becoming optional or `payload` accepting a non-object, nor `defineLoggingAdapter` changing the descriptor it is given.** Breaks nothing today, and leaves LOGS-1 and `adapter-model.md` MOD-5 unchecked where a consumer relies on them. Cause: `packages/contracts/src/logging/types.test-d.ts` checks only that a writer is an `Adapter` and that three malformed records are not `LogRecord`s; `define.test.js` checks the copy `defineLoggingAdapter` returns, not its argument afterwards, nor the kind in its type. Found 2026-11-29 by the falsification audit of RFC-0051 (`contracts/logging.md` CS10). LOGS-1, MOD-5. | fixed, RFC-0051 (`065208d0`) |

### History

*History.* The first draft (2026-11-27) was named the *activity sink* contract, accepted batches of
up to 100 signed `ActivityRecord`s, and defined an optional `ActivityReader` capability for
newest-first paginated listing. On 2026-11-28 it was first simplified to single-record write-only
`append`, and then generalized and renamed to the **logging** contract (CU19, CD18, CD19) so the
service kind names the infrastructure primitive—matching `storage`, `database`, `authentication` and
`secrets`—and keeps `SignedEnvelope` out of `@genoacms/contracts`.

### Verification

**CS10.** 2026-11-29, falsification audit of the statements RFC-0051 added or changed (LOGS-1 to
LOGS-4, `activity.md` LOG-4, `host.md` HST-9, `adapter-gcp/logging.md` CLG-1 to CLG-4,
`adapter-aws/logging.md` CWL-1 to CWL-5, `configuration.md` CFG-3, CFG-4, LDR-16, LDR-17, MOD-4,
MOD-5 and CONF-1) at `6626c366`, by an agent that wrote none of the code, with 89 mutations of
`packages/contracts`, `config`, `conformance`, `adapter-gcp` and `adapter-aws`. 56 fail a test, two
are equivalent or not observable by polling (buffering inside `write`). No defect of the code was
found. Counterexamples: CF68, `conformance.md` CF69 and CF70, `activity.md` AF1, `host.md` DF1,
`adapter-gcp/logging.md` GF41 and GF42, `adapter-aws/logging.md` WF30 and WF31. It also found the
documents missing the changed text of seven statements and two exports of LOGS-1, corrected in
`e2491a58`.

## Specification

### Types

#### LOGS-1 · The types that cross the contract

`@genoacms/contracts/logging` exports:

```ts
type LogSeverity = 'debug' | 'info' | 'notice' | 'warning' | 'error'

interface LogRecord {
  readonly at: number                         // milliseconds since the Unix epoch
  readonly severity: LogSeverity
  readonly category: string                   // non-empty event category, e.g. 'activity'
  readonly labels?: Record<string, string>    // optional indexing and filtering labels
  readonly payload: Record<string, unknown>   // opaque JSON object
}

interface Adapter {
  readonly write: (record: LogRecord) => Promise<void>
}

declare const MAX_RECORD_BYTES: 65536
declare function recordBytes (record: LogRecord): number   // UTF-8 length of JSON.stringify(record)
```

`@genoacms/contracts` re-exports `Adapter` as `LoggingAdapter`. An adapter of the kind `logging` is
an `AdapterDescriptor<'logging', O>` whose runtime creates a `LoggingAdapter`
(`adapter-model.md` MOD-1).

`category` is non-empty, and `labels`, when present, has no key `category`: an adapter may store
`category` among the provider's labels, where a label of that key would collide with it. Both are
the caller's obligations; a record that breaks one is outside the contract, as is one over LOGS-2's
bound.

- Test: `packages/contracts/src/logging/types.test-d.ts`
- Level: unit

### Writing

#### LOGS-2 · Writing a record

`write` stores the record it receives, whose UTF-8 JSON encoding is at most 65,536 bytes
(64 KiB). It resolves only once the provider has acknowledged the record durably; buffering a record
past the call, or acknowledging before the provider has, is a breach of the contract. The record's
`payload` is stored intact without modifying its fields or canonical values so a signed envelope in
`payload` verifies offline against the root key and key manifest (`signing.md` VFY-1).

- Test: `packages/conformance/src/logging.js`, `packages/contracts/src/logging.test.js`
- Level: unit, contract, conformance

#### LOGS-3 · A failed write

When the provider refuses or fails to store the record, `write` rejects with the
provider's error, its message unchanged (`storage.md` STOR-15 is the same rule for storage).

- Test: `packages/adapter-aws/src/logging/runtime.test.ts`, `packages/adapter-gcp/src/logging/runtime.test.ts`
- Level: unit

### Options

#### LOGS-4 · Retention

A logging adapter whose provider can be without a retention, and can have one set, takes
the option `retentionDays?: number`; its descriptor's `validate` refuses a value the provider cannot
hold, with the message its own document gives. Set, the adapter applies it where it stores records
only when no retention is configured there, as its own document specifies, and never changes a
retention that is; absent, the adapter changes no retention. An adapter whose provider always has a
retention, or cannot have one set, has no such option.

- Test: `packages/adapter-aws/src/logging/descriptor.test.ts`, `packages/adapter-aws/src/logging/runtime.test.ts`, `packages/adapter-aws/test/contract/logging.test.ts`
- Level: unit, contract
