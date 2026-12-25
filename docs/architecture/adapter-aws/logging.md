---
type: architecture
title: "AWS logging: CloudWatch Logs"
codes: [LOGGING]
verified: 065208d0
---

# AWS logging: CloudWatch Logs

Part of the [AWS adapter architecture](README.md). Markers, IDs and test references as defined there.

## Overview

`@genoacms/adapter-aws/logging` implements the logging contract ([`contracts/logging.md`](../contracts/logging.md))
on AWS CloudWatch Logs: each `LogRecord` core hands it (`CONTRACT.LOGGING-1`) becomes one log event in a log
group the operator creates. Operators read records with CloudWatch Logs Insights, filter by
`category` or `labels`, export them, and verify exported signed payloads offline (`activity.md`
ACTIVITY.LOG-2).

### Open findings

None.

## Specification

### Descriptor

#### AWS.LOGGING-1 · Descriptor

Specifier `@genoacms/adapter-aws/logging`, kind `logging`. Runtime specifier
`@genoacms/adapter-aws/logging/runtime`. Options `region: string` (required),
`credentials?: Secret<AwsCredentials>`, decoded as JSON, `logGroup: string` (required) and
`retentionDays?: number`. Validation follows SHARED-2 and SHARED-3; a `logGroup` that is not 1 to 512
characters of letters, digits, `.`, `-`, `_`, `/` and `#` yields `logGroup must be 1 to 512
characters of letters, digits, '.', '-', '_', '/' and '#'`; a `retentionDays` that is not one of 1,
3, 5, 7, 14, 30, 60, 90, 120, 150, 180, 365, 400, 545, 731, 1096, 1827, 2192, 2557, 2922, 3288 and
3653 yields `retentionDays must be one of the periods CloudWatch Logs accepts: 1, 3, 5, 7, 14, 30,
60, 90, 120, 150, 180, 365, 400, 545, 731, 1096, 1827, 2192, 2557, 2922, 3288, 3653`.

- Test: `packages/adapter-aws/src/logging/descriptor.test.ts`
- Level: unit

### Runtime

One `CloudWatchLogsClient` of `@aws-sdk/client-cloudwatch-logs` per provider (SHARED-4). The log group
is the operator's: the runtime never creates it.

#### AWS.LOGGING-2 · The log event

A `LogRecord` becomes one log event whose `timestamp` is the record's `at` and whose
`message` is the record serialized as JSON, `{ at, severity, category, labels?, payload }`, member
for member.

- Test: `packages/adapter-aws/src/logging/runtime.test.ts`, `packages/adapter-aws/test/contract/logging.test.ts`
- Level: unit, contract

#### AWS.LOGGING-3 · The stream

The first `write` of a provider instance creates the log stream `<YYYY>/<MM>/<DD>/<id>` in
`logGroup` with `CreateLogStream`, the date being the UTC date of that write and `<id>` a random
UUID, version 4, in lowercase; concurrent first writes share that initialization so at most one
stream is created, and every later write of the instance writes to it. When creating the stream
fails, the write rejects with that error, and the next write tries again with a new `<id>`.

- Test: `packages/adapter-aws/src/logging/runtime.test.ts`, `packages/adapter-aws/test/contract/logging.test.ts`
- Level: unit, contract

#### AWS.LOGGING-4 · Retention

With `retentionDays` set, before its stream is created, the instance reads the group with
`DescribeLogGroups` (`logGroupNamePrefix` the group's name, the group being the one whose name
equals it). When the group has no `retentionInDays`, it calls `PutRetentionPolicy` with
`retentionDays`; when it has one, it changes nothing. A failure of either call rejects the write,
and the next write tries again. Without `retentionDays`, neither call is made.

- Test: `packages/adapter-aws/src/logging/runtime.test.ts`, `packages/adapter-aws/test/contract/logging.test.ts`
- Level: unit, contract

#### AWS.LOGGING-5 · Writing

`write(record)` makes one `PutLogEvents` call to the instance's stream, holding the one
event of LOGGING-2, and resolves when the call resolves without `rejectedLogEventsInfo`. When the
response has `rejectedLogEventsInfo`, the write rejects with `logging/rejected: <that member as
JSON>`; when the call rejects, the write rejects with its error, unchanged (`contracts/logging.md`
CONTRACT.LOGGING-3).

- Test: `packages/adapter-aws/src/logging/runtime.test.ts`, `packages/adapter-aws/test/contract/logging.test.ts`
- Level: unit, contract

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-9 | One log stream per process | LOGGING-3 | [why](logging.background.md#d-9) |
| D-10 | `retentionDays` is applied only to a log group that has none | LOGGING-1, LOGGING-4 | [why](logging.background.md#d-10) |
| D-11 | An event CloudWatch accepts but discards is a failure | LOGGING-5 | [why](logging.background.md#d-11) |
