---
type: background
---

# GCP logging: Cloud Logging: background

Why [`logging.md`](logging.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-12

**One log, one entry per record, `record.payload` as `jsonPayload`.** LOGGING-3.
*Why:* a log is what Cloud Logging filters and routes by. One log name lets an operator send
GenoaCMS's logs to a log bucket of their own, with its own retention and lock, and filter them in
the Logs Explorer. Placing `record.payload` directly in `jsonPayload` avoids double-wrapping (for
activity entries, `jsonPayload` is the `SignedEnvelope` itself), while `category` and `labels`
become `genoacms_*` labels for indexed filtering.
*Cost:* any workload of the project allowed to write logs can write to that log too; for activity
entries, only the signature tells core's entries from forged ones (`activity.md` ACTIVITY.U-12).

### D-13

**The Cloud Logging adapter takes no `retentionDays`.** LOGGING-1.
*Why:* a logging adapter applies its retention only where the provider has none
(`contracts/logging.md` CONTRACT.U-20), and every Cloud Logging bucket has one, 30 days for `_Default` unless
changed. The option could never take effect. The operator sets retention on the log bucket the log
is routed to.
*Cost:* without a route, entries live in `_Default` and are deleted after its retention, 30 days by
default, which an operator may not expect.

### D-14

**Each `write` is one `entries.write` call, awaited.** LOGGING-4.
*Why:* the contract resolves a write only once the provider has the record
(`contracts/logging.md` CONTRACT.LOGGING-2). The client library's background batching (`LogSync`, or a `Log`
with a batching option) acknowledges before the service does. `Log.write` does not batch, but in
`@google-cloud/logging` 11 it adds an entry of its own, `diagnostic-instrumentation`, to the first
write of each process, and sets `partialSuccess`, under which the service may store some entries of
a call and drop others while the call succeeds. The runtime therefore calls the generated client's
`writeLogEntries` itself, with entries the library's `Entry` serializes. Found 2026-11-29
implementing RFC-0051.
*Cost:* one API call per record, so the write quota of the project's Logging API bounds the
instance's rate of logged events.

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-41 | **A Cloud Logging adapter that writes every record as `NOTICE` passes every test, unit, contract and conformance.** Breaks nothing today, and leaves LOGGING-3's severity unchecked. Cause: every test writes `severity: 'notice'`. Also unchecked: `structOf` corrupting a payload value or adding a key passes the unit tests (the contract and conformance tests catch it); a `credentials` option and a `logName` with `#` in LOGGING-1; and LOGGING-2's `toEqual` accepts `{ projectId, credentials: undefined }` where `{ projectId }` is required. Found 2026-11-29 by the falsification audit of RFC-0051 (`contracts/logging.md` CONTRACT.S-10). LOGGING-1, LOGGING-2, LOGGING-3. | fixed, RFC-0051 (`065208d0`) |
| F-42 | **LOGGING-3 says a signed envelope read back verifies, but no test of this adapter signs or verifies one.** Breaks LOGGING-3's last sentence as a tested claim. Cause: `test/contract/logging.test.ts` writes a payload shaped like an envelope and checks it reads back equal; verifying needs core's keys, which only `activity.md` ACTIVITY.LOG-2's e2e test has. The sentence follows from `jsonPayload` being kept member for member, which the contract test checks. Found 2026-11-29 by the falsification audit of RFC-0051 (`contracts/logging.md` CONTRACT.S-10). LOGGING-3. | fixed, RFC-0051 (LOGGING-3 amended) |
