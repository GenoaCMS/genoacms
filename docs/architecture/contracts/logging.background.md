---
type: background
---

# Logging contract: background

Why [`logging.md`](logging.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-18

**A record carries `at`, `severity`, `category` and optional `labels` beside an opaque JSON `payload`.**
LOGGING-1.
*Why:* providers index, filter, severity-tag and route entries on fields of their own (a log entry's
timestamp, severity and labels), while consumers own what goes inside `payload` (for the activity
record, a signed envelope). Keeping `payload` opaque decouples every logging adapter from core's
signing format and document versions, just as the storage contract keeps stored bytes opaque.
*Cost:* when a consumer places a signed envelope in `payload`, the outer fields are not covered by
the signature. Any verifier checking an exported entry verifies `payload` first and reads all
authoritative fields from the signed payload inside it.

### D-19

**Records are written one at a time, bounded to 64 KiB.** LOGGING-2.
*Why:* without chains there is no shared head to batch around, and enforcing a hard 64 KiB
serialized record ceiling in callers guarantees every provider (including Cloud Logging and
CloudWatch Logs, both capped at 256 KiB per entry) can accept every record in a single call without
splitting.
*Cost:* one provider call per written record.

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-19 | 2026-11-28: the logging contract is write-only (`write` only); reading records back is not part of the contract (`activity.md` ACTIVITY.U-8). An optional reader capability (D-1) can be added later without breaking `write`. | LOGGING-1, LOGGING-2 |
| U-20 | 2026-11-28: a logging adapter that can set its provider's retention takes it as an option, applied only where the provider has none; a retention configured at the provider always stands (`activity.md` ACTIVITY.U-9). | LOGGING-4 |

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-68 | **No test would notice the logging types losing `readonly`, `labels` accepting values other than strings, `at` becoming optional or `payload` accepting a non-object, nor `defineLoggingAdapter` changing the descriptor it is given.** Breaks nothing today, and leaves LOGGING-1 and `adapter-model.md` ADAPTER-5 unchecked where a consumer relies on them. Cause: `packages/contracts/src/logging/types.test-d.ts` checks only that a writer is an `Adapter` and that three malformed records are not `LogRecord`s; `define.test.js` checks the copy `defineLoggingAdapter` returns, not its argument afterwards, nor the kind in its type. Found 2026-11-29 by the falsification audit of RFC-0051 (`contracts/logging.md` S-10). LOGGING-1, ADAPTER-5. | fixed, RFC-0051 (`065208d0`) |

## Verification

**S-10.** 2026-11-29, falsification audit of the statements RFC-0051 added or changed (LOGGING-1 to
LOGGING-4, `activity.md` ACTIVITY.LOG-4, `host.md` HOST.SERVICE-9, `adapter-gcp/logging.md` GCP.LOGGING-1 to GCP.LOGGING-4,
`adapter-aws/logging.md` AWS.LOGGING-1 to AWS.LOGGING-5, `configuration.md` CONFIG.FILE-3, CONFIG.FILE-4, CONFIG.LOADER-16, CONFIG.LOADER-17, ADAPTER-4,
ADAPTER-5 and CONFORMANCE-1) at `6626c366`, by an agent that wrote none of the code, with 89 mutations of
`packages/contracts`, `config`, `conformance`, `adapter-gcp` and `adapter-aws`. 56 fail a test, two
are equivalent or not observable by polling (buffering inside `write`). No defect of the code was
found. Counterexamples: F-68, `conformance.md` F-69 and F-70, `activity.md` ACTIVITY.F-1, `host.md` HOST.F-1,
`adapter-gcp/logging.md` GCP.F-41 and GCP.F-42, `adapter-aws/logging.md` AWS.F-30 and AWS.F-31. It also found the
documents missing the changed text of seven statements and two exports of LOGGING-1, corrected in
`e2491a58`.

## History

*History.* The first draft (2026-11-27) was named the *activity sink* contract, accepted batches of
up to 100 signed `ActivityRecord`s, and defined an optional `ActivityReader` capability for
newest-first paginated listing. On 2026-11-28 it was first simplified to single-record write-only
`append`, and then generalized and renamed to the **logging** contract (U-19, D-18, D-19) so the
service kind names the infrastructure primitive—matching `storage`, `database`, `authentication` and
`secrets`—and keeps `SignedEnvelope` out of `@genoacms/contracts`.
