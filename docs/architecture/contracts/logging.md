---
type: architecture
title: Logging contract
codes: [LOGGING]
verified: 065208d0
---

# Logging contract

Part of the [service contracts](README.md). Markers, IDs and test references as defined there.

## Overview

A **logging** adapter writes durable structured event records to an external logging service, such
as Google Cloud Logging or AWS CloudWatch Logs. Core's first consumer is the activity record
([`activity.md`](../activity.md)), which signs each entry as an envelope (`signing.md` SIGNING.ENVELOPE-1) and
passes it as `record.payload`; future consumers (such as security alerts) can write through the same
adapter without changing the contract.

A logging adapter is of the kind `logging`. It stores what it receives and never signs, verifies,
reads back or alters a record's payload. It is for **durable, awaited event logging**, not
high-volume debug tracing to stdout/stderr.

```mermaid
flowchart LR
  core["Core: activity record and other event producers"] -->|write: LOGGING-2| logging[Logging adapter]
  logging --> gcp[Cloud Logging]
  logging --> aws[CloudWatch Logs]
  click core "../activity.md"
```

Each adapter specifies its own mapping onto the contract. Not part of the contract: reading records
back (operators inspect logs in their provider's console or SIEM, and an optional reader capability
per D-1 may be added later without changing `write`), where the provider keeps records, who may
delete them, and how its retention is set beyond `retentionDays` (LOGGING-4); these belong to the
provider, and its adapter's document says how to configure them.

### Open findings

None.

## Specification

### Types

#### CONTRACT.LOGGING-1 · The types that cross the contract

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
(`adapter-model.md` ADAPTER-1).

`category` is non-empty, and `labels`, when present, has no key `category`: an adapter may store
`category` among the provider's labels, where a label of that key would collide with it. Both are
the caller's obligations; a record that breaks one is outside the contract, as is one over LOGGING-2's
bound.

- Test: `packages/contracts/src/logging/types.test-d.ts`
- Level: unit

### Writing

#### CONTRACT.LOGGING-2 · Writing a record

`write` stores the record it receives, whose UTF-8 JSON encoding is at most 65,536 bytes
(64 KiB). It resolves only once the provider has acknowledged the record durably; buffering a record
past the call, or acknowledging before the provider has, is a breach of the contract. The record's
`payload` is stored intact without modifying its fields or canonical values so a signed envelope in
`payload` verifies offline against the root key and key manifest (`signing.md` SIGNING.VERIFY-1).

- Test: `packages/conformance/src/logging.js`, `packages/contracts/src/logging.test.js`
- Level: unit, contract, conformance

#### CONTRACT.LOGGING-3 · A failed write

When the provider refuses or fails to store the record, `write` rejects with the
provider's error, its message unchanged (`storage.md` STORAGE-15 is the same rule for storage).

- Test: `packages/adapter-aws/src/logging/runtime.test.ts`, `packages/adapter-gcp/src/logging/runtime.test.ts`
- Level: unit

### Options

#### CONTRACT.LOGGING-4 · Retention

A logging adapter whose provider can be without a retention, and can have one set, takes
the option `retentionDays?: number`; its descriptor's `validate` refuses a value the provider cannot
hold, with the message its own document gives. Set, the adapter applies it where it stores records
only when no retention is configured there, as its own document specifies, and never changes a
retention that is; absent, the adapter changes no retention. An adapter whose provider always has a
retention, or cannot have one set, has no such option.

- Test: `packages/adapter-aws/src/logging/descriptor.test.ts`, `packages/adapter-aws/src/logging/runtime.test.ts`, `packages/adapter-aws/test/contract/logging.test.ts`
- Level: unit, contract

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-18 | A record carries `at`, `severity`, `category` and optional `labels` beside an opaque JSON `payload` | LOGGING-1 | [why](logging.background.md#d-18) |
| D-19 | Records are written one at a time, bounded to 64 KiB | LOGGING-2 | [why](logging.background.md#d-19) |
