---
type: architecture
title: "GCP logging: Cloud Logging"
codes: [LOGGING]
verified: 065208d0
---

# GCP logging: Cloud Logging

Part of the [GCP adapter architecture](README.md). Markers, IDs and test references as defined there.

## Overview

`@genoacms/adapter-gcp/logging` implements the logging contract ([`contracts/logging.md`](../contracts/logging.md))
on Google Cloud Logging: each `LogRecord` core hands it (`CONTRACT.LOGGING-1`) becomes one log entry in one log
of the project. Operators read entries in the Logs Explorer, filter by labels (such as
`labels.genoacms_category="activity"`), route them with the log router, and verify exported signed
payloads offline (`activity.md` ACTIVITY.LOG-2).

### Open findings

None.

## Specification

### Descriptor

#### GCP.LOGGING-1 · Descriptor

Specifier `@genoacms/adapter-gcp/logging`, kind `logging`. Runtime specifier
`@genoacms/adapter-gcp/logging/runtime`. Options `projectId: string` (required),
`credentials?: Secret<ServiceAccount>`, decoded as JSON, and `logName?: string`, `genoacms` when
absent. Validation follows SHARED-2 and SHARED-3; a `logName` that is not 1 to 512 characters of letters,
digits, `_`, `-`, `.` and `/` yields `logName must be 1 to 512 characters of letters, digits, '_',
'-', '.' and '/'`. There is no `retentionDays` (D-13).

- Test: `packages/adapter-gcp/src/logging/descriptor.test.ts`, `packages/adapter-gcp/src/logging/runtime.test.ts`
- Level: unit

### Runtime

One `Logging({ projectId, credentials? })` client of `@google-cloud/logging` per provider (SHARED-4).

#### GCP.LOGGING-2 · ADC without credentials

Without `credentials`, the client is constructed with `{ projectId }` only.

- Test: `packages/adapter-gcp/src/logging/runtime.test.ts`
- Level: unit

#### GCP.LOGGING-3 · The log entry

A `LogRecord` becomes one entry of the log `projects/<projectId>/logs/<logName>`, `logName`
percent-encoded, with:

| Field | Value |
| :-- | :-- |
| `resource` | `{ type: 'global' }` |
| `timestamp` | the record's `at`, as a time |
| `severity` | `record.severity` in uppercase (`DEBUG`, `INFO`, `NOTICE`, `WARNING`, `ERROR`) |
| `labels` | `genoacms_category`: `record.category`, plus `genoacms_<key>: <value>` for each own entry of `record.labels` when present |
| `jsonPayload` | `record.payload`, member for member |

- Test: `packages/adapter-gcp/src/logging/runtime.test.ts`, `packages/adapter-gcp/test/contract/logging.test.ts`
- Level: unit, contract

#### GCP.LOGGING-4 · Writing

`write(record)` makes one `entries.write` call holding only the one entry of LOGGING-3,
without `partialSuccess`, and resolves when the call resolves. When the call rejects,
`write` rejects with its error, unchanged (`contracts/logging.md` CONTRACT.LOGGING-3).

- Test: `packages/adapter-gcp/src/logging/runtime.test.ts`, `packages/adapter-gcp/test/contract/logging.test.ts`
- Level: unit, contract

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-12 | One log, one entry per record, `record.payload` as `jsonPayload` | LOGGING-3 | [why](logging.background.md#d-12) |
| D-13 | The Cloud Logging adapter takes no `retentionDays` | LOGGING-1 | [why](logging.background.md#d-13) |
| D-14 | Each `write` is one `entries.write` call, awaited | LOGGING-4 | [why](logging.background.md#d-14) |
