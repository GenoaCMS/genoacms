---
'@genoacms/contracts': minor
'@genoacms/config': minor
'@genoacms/conformance': minor
'@genoacms/adapter-gcp': minor
'@genoacms/adapter-aws': minor
---

`@genoacms/contracts` adds the logging contract, `@genoacms/contracts/logging`: a `logging` adapter
has one method, `write(record)`, which resolves once the record is stored. `LogRecord` is
`{ at, severity, category, labels?, payload }`, at most `MAX_RECORD_BYTES` (64 KiB) as JSON, measured
by `recordBytes`. `defineLoggingAdapter` declares one, and adapters register their options in
`LoggingAdapters`.

`@genoacms/config` adds the optional stanza `logging: { providers }`, with exactly one provider
(`config/logging-provider-count` otherwise), the helper `loggingProvider`, and `host.logging()`,
which resolves `undefined` when the stanza is absent.

`@genoacms/conformance` adds `runLoggingConformance(adapter, { readBack, readTimeoutMs? })`, which
writes records and reads them back through the provider's own API.

`@genoacms/adapter-gcp` adds `@genoacms/adapter-gcp/logging`: each record becomes one Cloud Logging
entry of the log `logName` (`genoacms` by default), its payload as `jsonPayload` and its category and
labels as `genoacms_*` labels.

`@genoacms/adapter-aws` adds `@genoacms/adapter-aws/logging`: each record becomes one CloudWatch Logs
event, the record as JSON, in a stream of its own per instance within an existing `logGroup`;
`retentionDays` sets a retention only on a group that has none.
