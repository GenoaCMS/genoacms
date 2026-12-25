---
type: background
---

# AWS logging: CloudWatch Logs: background

Why [`logging.md`](logging.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-9

**One log stream per process.** LOGGING-3.
*Why:* a log event needs a stream, and a stream written by one process alone needs no coordination
with other processes. Naming streams by date and a random UUID keeps them unique without a lookup,
and deduplicating stream initialization across concurrent first writes prevents orphaned streams on
cold start.
*Cost:* every container start creates a stream, so a busy instance has many short ones; Logs
Insights queries the group, not the stream, so a reader does not meet them.

### D-10

**`retentionDays` is applied only to a log group that has none.** LOGGING-1, LOGGING-4.
*Why:* the operator's retention wins wherever it is set (`contracts/logging.md` CONTRACT.U-20). A log group
created without one keeps events forever; the option lets the developer who configures GenoaCMS
choose a period there.
*Cost:* the runtime identity needs `logs:PutRetentionPolicy` on the group when the option is set,
and that permission could also shorten a retention the operator set, deleting events. Without the
option, the runtime needs no permission beyond writing.

### D-11

**An event CloudWatch accepts but discards is a failure.** LOGGING-5.
*Why:* `PutLogEvents` succeeds even when it rejects events as too old, too new or expired, and says
so only in `rejectedLogEventsInfo`. Resolving such a write would acknowledge a record nobody keeps
(`contracts/logging.md` CONTRACT.LOGGING-2).
*Cost:* none beyond reading the response.

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-30 | **A CloudWatch Logs adapter that creates its stream before setting retention, or ignores a failed `PutRetentionPolicy`, passes every test.** Breaks nothing today, and leaves LOGGING-4 unchecked: retention is set before the stream is created, and a failure of either call rejects the write. Cause: `src/logging/runtime.test.ts` checks which calls are made, not their order, and fails only `DescribeLogGroups`; the contract test runs against a group that has retention. Also unchecked: an omitted `labels` written as `labels: {}` (LOGGING-2), and LOGGING-1's `credentials` option, a 512-character `logGroup`, `@` in a name, `retentionDays: null`, and the region and credentials the client is constructed with. Found 2026-11-29 by the falsification audit of RFC-0051 (`contracts/logging.md` CONTRACT.S-10). LOGGING-1, LOGGING-2, LOGGING-4. | fixed, RFC-0051 (`065208d0`) |
| F-31 | **LOGGING-2 says a signed envelope parsed back verifies, but no test of this adapter signs or verifies one.** As `adapter-gcp/logging.md` GCP.F-42, for `test/contract/logging.test.ts` of this adapter. Found 2026-11-29 by the falsification audit of RFC-0051 (`contracts/logging.md` CONTRACT.S-10). LOGGING-2. | fixed, RFC-0051 (LOGGING-2 amended) |
