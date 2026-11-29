---
type: architecture
title: "GCP logging: Cloud Logging"
codes: [CLG]
verified: ab0f3821
---

# GCP logging: Cloud Logging

Part of the [GCP adapter architecture](README.md). Markers, IDs and test references as defined there.

## Design

### Role

`@genoacms/adapter-gcp/logging` implements the logging contract ([`contracts/logging.md`](../contracts/logging.md))
on Google Cloud Logging: each `LogRecord` core hands it (`LOGS-1`) becomes one log entry in one log
of the project. Operators read entries in the Logs Explorer, filter by labels (such as
`labels.genoacms_category="activity"`), route them with the log router, and verify exported signed
payloads offline (`activity.md` LOG-2).

### Decisions

**GD12. One log, one entry per record, `record.payload` as `jsonPayload`.** CLG-3.
*Why:* a log is what Cloud Logging filters and routes by. One log name lets an operator send
GenoaCMS's logs to a log bucket of their own, with its own retention and lock, and filter them in
the Logs Explorer. Placing `record.payload` directly in `jsonPayload` avoids double-wrapping (for
activity entries, `jsonPayload` is the `SignedEnvelope` itself), while `category` and `labels`
become `genoacms_*` labels for indexed filtering.
*Cost:* any workload of the project allowed to write logs can write to that log too; for activity
entries, only the signature tells core's entries from forged ones (`activity.md` AU12).

**GD13. The Cloud Logging adapter takes no `retentionDays`.** CLG-1.
*Why:* a logging adapter applies its retention only where the provider has none
(`contracts/logging.md` CU20), and every Cloud Logging bucket has one, 30 days for `_Default` unless
changed. The option could never take effect. The operator sets retention on the log bucket the log
is routed to.
*Cost:* without a route, entries live in `_Default` and are deleted after its retention, 30 days by
default, which an operator may not expect.

**GD14. Each `write` is one `entries.write` call, awaited.** CLG-4.
*Why:* the contract resolves a write only once the provider has the record
(`contracts/logging.md` LOGS-2). The client library's background batching (`LogSync`, or a `Log`
with a batching option) acknowledges before the service does. `Log.write` does not batch, but in
`@google-cloud/logging` 11 it adds an entry of its own, `diagnostic-instrumentation`, to the first
write of each process, and sets `partialSuccess`, under which the service may store some entries of
a call and drop others while the call succeeds. The runtime therefore calls the generated client's
`writeLogEntries` itself, with entries the library's `Entry` serializes. Found 2026-11-29
implementing RFC-0051.
*Cost:* one API call per record, so the write quota of the project's Logging API bounds the
instance's rate of logged events.

### Findings

| # | Finding | State |
| :-- | :-- | :-- |
| GF41 | **A Cloud Logging adapter that writes every record as `NOTICE` passes every test, unit, contract and conformance.** Breaks nothing today, and leaves CLG-3's severity unchecked. Cause: every test writes `severity: 'notice'`. Also unchecked: `structOf` corrupting a payload value or adding a key passes the unit tests (the contract and conformance tests catch it); a `credentials` option and a `logName` with `#` in CLG-1; and CLG-2's `toEqual` accepts `{ projectId, credentials: undefined }` where `{ projectId }` is required. Found 2026-11-29 by the falsification audit of RFC-0051 (`contracts/logging.md` CS10). CLG-1, CLG-2, CLG-3. | open |
| GF42 | **CLG-3 says a signed envelope read back verifies, but no test of this adapter signs or verifies one.** Breaks CLG-3's last sentence as a tested claim. Cause: `test/contract/logging.test.ts` writes a payload shaped like an envelope and checks it reads back equal; verifying needs core's keys, which only `activity.md` LOG-2's e2e test has. The sentence follows from `jsonPayload` being kept member for member, which the contract test checks. Found 2026-11-29 by the falsification audit of RFC-0051 (`contracts/logging.md` CS10). CLG-3. | open |

### History

None.

### Verification

None.

## Specification

### Descriptor

#### CLG-1 · Descriptor

Specifier `@genoacms/adapter-gcp/logging`, kind `logging`. Runtime specifier
`@genoacms/adapter-gcp/logging/runtime`. Options `projectId: string` (required),
`credentials?: Secret<ServiceAccount>`, decoded as JSON, and `logName?: string`, `genoacms` when
absent. Validation follows COM-2 and COM-3; a `logName` that is not 1 to 512 characters of letters,
digits, `_`, `-`, `.` and `/` yields `logName must be 1 to 512 characters of letters, digits, '_',
'-', '.' and '/'`. There is no `retentionDays` (GD13).

- Test: `packages/adapter-gcp/src/logging/descriptor.test.ts`, `packages/adapter-gcp/src/logging/runtime.test.ts`
- Level: unit

### Runtime

One `Logging({ projectId, credentials? })` client of `@google-cloud/logging` per provider (COM-4).

#### CLG-2 · ADC without credentials

Without `credentials`, the client is constructed with `{ projectId }` only.

- Test: `packages/adapter-gcp/src/logging/runtime.test.ts`
- Level: unit

#### CLG-3 · The log entry

A `LogRecord` becomes one entry of the log `projects/<projectId>/logs/<logName>`, `logName`
percent-encoded, with:

| Field | Value |
| :-- | :-- |
| `resource` | `{ type: 'global' }` |
| `timestamp` | the record's `at`, as a time |
| `severity` | `record.severity` in uppercase (`DEBUG`, `INFO`, `NOTICE`, `WARNING`, `ERROR`) |
| `labels` | `genoacms_category`: `record.category`, plus `genoacms_<key>: <value>` for each own entry of `record.labels` when present |
| `jsonPayload` | `record.payload`, member for member |

Read back, a `jsonPayload` holding a signed envelope verifies as core signed it (`signing.md`
VFY-1).

- Test: `packages/adapter-gcp/src/logging/runtime.test.ts`, `packages/adapter-gcp/test/contract/logging.test.ts`
- Level: unit, contract

#### CLG-4 · Writing

`write(record)` makes one `entries.write` call holding only the one entry of CLG-3,
without `partialSuccess`, and resolves when the call resolves. When the call rejects,
`write` rejects with its error, unchanged (`contracts/logging.md` LOGS-3).

- Test: `packages/adapter-gcp/src/logging/runtime.test.ts`, `packages/adapter-gcp/test/contract/logging.test.ts`
- Level: unit, contract
