---
type: architecture
title: "AWS logging: CloudWatch Logs"
codes: [CWL]
verified: f4c991db
---

# AWS logging: CloudWatch Logs

Part of the [AWS adapter architecture](README.md). Markers, IDs and test references as defined there.

## Design

### Role

`@genoacms/adapter-aws/logging` implements the logging contract ([`contracts/logging.md`](../contracts/logging.md))
on AWS CloudWatch Logs: each `LogRecord` core hands it (`LOGS-1`) becomes one log event in a log
group the operator creates. Operators read records with CloudWatch Logs Insights, filter by
`category` or `labels`, export them, and verify exported signed payloads offline (`activity.md`
LOG-2).

### Decisions

**WD9. One log stream per process.** CWL-3.
*Why:* a log event needs a stream, and a stream written by one process alone needs no coordination
with other processes. Naming streams by date and a random UUID keeps them unique without a lookup,
and deduplicating stream initialization across concurrent first writes prevents orphaned streams on
cold start.
*Cost:* every container start creates a stream, so a busy instance has many short ones; Logs
Insights queries the group, not the stream, so a reader does not meet them.

**WD10. `retentionDays` is applied only to a log group that has none.** CWL-1, CWL-4.
*Why:* the operator's retention wins wherever it is set (`contracts/logging.md` CU20). A log group
created without one keeps events forever; the option lets the developer who configures GenoaCMS
choose a period there.
*Cost:* the runtime identity needs `logs:PutRetentionPolicy` on the group when the option is set,
and that permission could also shorten a retention the operator set, deleting events. Without the
option, the runtime needs no permission beyond writing.

**WD11. An event CloudWatch accepts but discards is a failure.** CWL-5.
*Why:* `PutLogEvents` succeeds even when it rejects events as too old, too new or expired, and says
so only in `rejectedLogEventsInfo`. Resolving such a write would acknowledge a record nobody keeps
(`contracts/logging.md` LOGS-2).
*Cost:* none beyond reading the response.

### Findings

| # | Finding | State |
| :-- | :-- | :-- |
| WF30 | **A CloudWatch Logs adapter that creates its stream before setting retention, or ignores a failed `PutRetentionPolicy`, passes every test.** Breaks nothing today, and leaves CWL-4 unchecked: retention is set before the stream is created, and a failure of either call rejects the write. Cause: `src/logging/runtime.test.ts` checks which calls are made, not their order, and fails only `DescribeLogGroups`; the contract test runs against a group that has retention. Also unchecked: an omitted `labels` written as `labels: {}` (CWL-2), and CWL-1's `credentials` option, a 512-character `logGroup`, `@` in a name, `retentionDays: null`, and the region and credentials the client is constructed with. Found 2026-11-29 by the falsification audit of RFC-0051 (`contracts/logging.md` CS10). CWL-1, CWL-2, CWL-4. | open |
| WF31 | **CWL-2 says a signed envelope parsed back verifies, but no test of this adapter signs or verifies one.** As `adapter-gcp/logging.md` GF42, for `test/contract/logging.test.ts` of this adapter. Found 2026-11-29 by the falsification audit of RFC-0051 (`contracts/logging.md` CS10). CWL-2. | open |

### History

None.

### Verification

None.

## Specification

### Descriptor

#### CWL-1 · Descriptor

Specifier `@genoacms/adapter-aws/logging`, kind `logging`. Runtime specifier
`@genoacms/adapter-aws/logging/runtime`. Options `region: string` (required),
`credentials?: Secret<AwsCredentials>`, decoded as JSON, `logGroup: string` (required) and
`retentionDays?: number`. Validation follows AWS-2 and AWS-3; a `logGroup` that is not 1 to 512
characters of letters, digits, `.`, `-`, `_`, `/` and `#` yields `logGroup must be 1 to 512
characters of letters, digits, '.', '-', '_', '/' and '#'`; a `retentionDays` that is not one of 1,
3, 5, 7, 14, 30, 60, 90, 120, 150, 180, 365, 400, 545, 731, 1096, 1827, 2192, 2557, 2922, 3288 and
3653 yields `retentionDays must be one of the periods CloudWatch Logs accepts: 1, 3, 5, 7, 14, 30,
60, 90, 120, 150, 180, 365, 400, 545, 731, 1096, 1827, 2192, 2557, 2922, 3288, 3653`.

- Test: `packages/adapter-aws/src/logging/descriptor.test.ts`
- Level: unit

### Runtime

One `CloudWatchLogsClient` of `@aws-sdk/client-cloudwatch-logs` per provider (AWS-4). The log group
is the operator's: the runtime never creates it.

#### CWL-2 · The log event

A `LogRecord` becomes one log event whose `timestamp` is the record's `at` and whose
`message` is the record serialized as JSON, `{ at, severity, category, labels?, payload }`, member
for member. Parsed back, a `payload` holding a signed envelope verifies as core signed it
(`signing.md` VFY-1).

- Test: `packages/adapter-aws/src/logging/runtime.test.ts`, `packages/adapter-aws/test/contract/logging.test.ts`
- Level: unit, contract

#### CWL-3 · The stream

The first `write` of a provider instance creates the log stream `<YYYY>/<MM>/<DD>/<id>` in
`logGroup` with `CreateLogStream`, the date being the UTC date of that write and `<id>` a random
UUID, version 4, in lowercase; concurrent first writes share that initialization so at most one
stream is created, and every later write of the instance writes to it. When creating the stream
fails, the write rejects with that error, and the next write tries again with a new `<id>`.

- Test: `packages/adapter-aws/src/logging/runtime.test.ts`, `packages/adapter-aws/test/contract/logging.test.ts`
- Level: unit, contract

#### CWL-4 · Retention

With `retentionDays` set, before its stream is created, the instance reads the group with
`DescribeLogGroups` (`logGroupNamePrefix` the group's name, the group being the one whose name
equals it). When the group has no `retentionInDays`, it calls `PutRetentionPolicy` with
`retentionDays`; when it has one, it changes nothing. A failure of either call rejects the write,
and the next write tries again. Without `retentionDays`, neither call is made.

- Test: `packages/adapter-aws/src/logging/runtime.test.ts`, `packages/adapter-aws/test/contract/logging.test.ts`
- Level: unit, contract

#### CWL-5 · Writing

`write(record)` makes one `PutLogEvents` call to the instance's stream, holding the one
event of CWL-2, and resolves when the call resolves without `rejectedLogEventsInfo`. When the
response has `rejectedLogEventsInfo`, the write rejects with `logging/rejected: <that member as
JSON>`; when the call rejects, the write rejects with its error, unchanged (`contracts/logging.md`
LOGS-3).

- Test: `packages/adapter-aws/src/logging/runtime.test.ts`, `packages/adapter-aws/test/contract/logging.test.ts`
- Level: unit, contract
