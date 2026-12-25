---
type: rfc
number: 73
title: GCS object reads survive transient failures
status: auditing
commits: [80590bae, 787a768b, c27ffdf3, 7708ce8c]
audit: []
depends: []
architecture: [architecture/adapter-gcp/storage.md, architecture/adapter-gcp/README.md]
changes: [GCP.SHARED-4 editorial, GCP.STORAGE-2 compatible, GCP.STORAGE-4 editorial, GCP.STORAGE-6 compatible, GCP.STORAGE-14 added]
commit-subject: "fix(adapter-gcp): retry GCS object reads safely on transient failures (RFC-0073)"
---

# RFC-0073: GCS object reads survive transient failures

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

Object reads on Cloud Storage now survive transient HTTP and connection failures without crashing
the Node process or hanging forever (issue #50). Upgrading `@google-cloud/storage` to `^8.4.0`
and retrying before byte 1 on a dedicated `autoRetry: false` read client fixes GCP.F-43 (process crash
on 503) and GCP.F-44 (mid-body hang).

```text
Before:
  503 on media read  -> uncaught ERR_STREAM_UNABLE_TO_PIPE (process crash)
  mid-body TCP cut   -> stream hangs forever

After:
  503 before byte 1  -> retries after 500 ms, 1 s, 2 s; succeeds or emits error on stream
  mid-body TCP cut   -> emits ECONNRESET on stream; never hangs or repeats bytes
```

## Specification

This RFC amends GCP.STORAGE-2 (ADC without credentials) and GCP.STORAGE-4 (reads return the generation) and adds
GCP.STORAGE-14 (reading an object's bytes) in `architecture/adapter-gcp/storage.md`. It implements GCP.U-16
(upgrade and read retries) and GCP.D-16 (dedicated read client).

### Amended statements

#### GCP.SHARED-4 · One client per provider, ADC by default

Editorial: a storage provider creates two clients of its own (GCP.STORAGE-2), still shared with no other
provider. `credentials` reaches each client only when given.

#### GCP.STORAGE-2 · ADC without credentials

One provider owns two `Storage` clients with the same credentials: a general client
`{ projectId, credentials? }` and a read client
`{ projectId, credentials?, retryOptions: { autoRetry: false } }` (GCP.D-16, GCP.STORAGE-14). Without
`credentials`, neither client receives a `credentials` key and both use ADC.

#### GCP.STORAGE-4 · Reads return the generation

`getObject({ bucket, name })` reads the object's metadata, then returns `{ data, version }`: `data`
is the object's read stream (GCP.STORAGE-14), and `version` its generation as a decimal string. A 404
metadata failure rejects with `ObjectNotFoundError`. An HTTP 403 metadata failure (GCP.STORAGE-13) rejects
with `StorageAccessDeniedError` before creating a read stream; any other failure leaves `version`
`undefined` and proceeds.

#### GCP.STORAGE-6 · Conditional writes

Added for conditional writes, whether the data is a string, a buffer or a stream (GCP.F-46). The rest stays
as it stands.

| Case | Condition | Outcome |
| :-- | :-- | :-- |
| Service unavailable | Every request that starts the upload meets a retriable status or a lost connection | Asks 4 times in all, then rejects with the service's error |
| Service recovers | A later attempt succeeds | The data is stored once and whole |

### New statement

#### GCP.STORAGE-14 · Reading an object's bytes

`getObject`'s `data` stream reads from the provider's read client (`retryOptions: { autoRetry: false }`,
GCP.STORAGE-2) and requests the object's bytes only when the consumer starts reading.

| Case | Condition | Outcome |
| :-- | :-- | :-- |
| Retriable HTTP failure before byte 1 | Status `408`, `429`, `500`, `502`, `503`, or `504` before any byte reaches the reader | Retries up to 3 times after 500 ms, 1 s, and 2 s |
| Retriable connection failure before byte 1 | Error code `ECONNRESET`, `ECONNREFUSED`, `ETIMEDOUT`, `EPIPE`, or `EAI_AGAIN` before any byte reaches the reader | Retries up to 3 times after 500 ms, 1 s, and 2 s |
| Non-retriable failure or retries exhausted | Any other status/error, or failure on the 4th attempt | Ends `data` with the service's error unchanged (CONTRACT.STORAGE-15) |
| Failure after byte 1 | Any error after at least one byte reached the reader | Does not retry; ends `data` with the service's error unchanged |
| Reader gives up | `data` is destroyed while reading or while waiting to retry | Ends the request, and no further request is made |
| Process safety | Any read, failure or retry | Nothing is raised outside `data`; bytes are never repeated or silently truncated |
| Quiet logs | Any read, of any size | Emits no Node process warning (GCP.F-45) |

## Non-goals

- Upgrading to `@google-cloud/storage` 9.x (9.1.0 loops roughly 500 requests per second on an
  unanswerable read without settling).
- Changing retry behavior for metadata, listing, moves, deletes, signed URLs or unconditional uploads.
- Adding range-resume retries after the first byte has been delivered.
- Specifying demo-support behavior as an architecture statement.

## Critique

**Pros**
- Eliminates the uncaught `ERR_STREAM_UNABLE_TO_PIPE` crash (GCP.F-43) and the mid-body hang (GCP.F-44)
  with real client verification against a local HTTP server.
- Keeps metadata, listing, delete, and upload retries intact on the general client.
- Guarantees no duplicate bytes and no silent truncation by retrying only before byte 1.

**Cons & trade-offs**
- Each storage provider creates two `Storage` client instances instead of one.
- A mid-body network cut after byte 1 is not retried and surfaces directly to the caller.

**Blindspots & missed edge cases**
- Destroying the returned `data` stream while a retry timer is pending must cancel the retry loop
  and not open another request.
- A gzip-encoded 503 error response must still be recognized as HTTP 503 and retried cleanly
  without leaving an uncaught error on the underlying request stream.
- Existing tests that count `Storage` constructor calls per provider must expect two clients per
  provider instead of one.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

### Retrying read stream helper (`packages/adapter-gcp/src/storage/readStream.ts`)

Create a focused module for GCP.STORAGE-14:

```ts
import { PassThrough, type Readable } from 'node:stream'

const RETRY_DELAYS_MS: readonly number[] = [500, 1000, 2000]
const RETRIABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504])
const RETRIABLE_CODES = new Set(['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EPIPE', 'EAI_AGAIN'])

type Sleep = (ms: number, signal: AbortSignal) => Promise<void>

interface ReadRetryOptions {
  delaysMs?: readonly number[]
  sleep?: Sleep
}

function isRetriableReadError (error: unknown): boolean
function createRetryingReadStream (
  openAttempt: () => Readable,
  options?: ReadRetryOptions
): Readable
```

`isRetriableReadError` checks numeric `code`, `status`, or `response?.status` against
`RETRIABLE_STATUSES` and string `code` against `RETRIABLE_CODES`.

`createRetryingReadStream` returns a `PassThrough` (or custom `Readable`) that starts the first
attempt lazily on the first `_read` call (so `getObject` does not fetch bytes until consumed).
Track `sentByte = false`, `attempt = 0`, and an `AbortController` aborted on outer `close`/`destroy`:

1. Call `openAttempt()` and attach `data`, `end`, and `error` listeners.
2. On `data`: set `sentByte = true` and forward the chunk to the outer stream (respecting
   backpressure via `source.pause()` / `source.resume()`).
3. On `end`: end the outer stream.
4. On `error`: detach listeners from `source` and destroy it. If `!sentByte && attempt < delaysMs.length && isRetriableReadError(error)` and the outer stream is not destroyed, wait `sleep(delaysMs[attempt], signal)` (swallowing abort), increment `attempt`, and start the next attempt unless destroyed. Otherwise call `outer.destroy(error as Error)`.

### Storage runtime wiring (`packages/adapter-gcp/src/storage/runtime.ts`)

Export an internal factory `createStorageRuntime(options, ctx, readRetryOptions)` used by
`default.create`, so `reads.test.ts` can inject a recording `sleep` without real waits:

```ts
const baseOptions = credentials === undefined ? { projectId } : { projectId, credentials }
const storage = new Storage(baseOptions)
const readStorage = new Storage({ ...baseOptions, retryOptions: { autoRetry: false } })
```

In `getObject`:
- Keep `readVersion({ bucket, name }, bucketInstance.file(name))` on the general `storage` client.
- Pass `() => readStorage.bucket(bucket).file(name).createReadStream()` into
  `createRetryingReadStream`.

- Each source passes through `raisingListenerLimit(source)` of `readStream.ts`. On the source's
  `response` event it calls `setMaxListeners(20)` on the response: the client library puts 12 listeners
  on it, a constant number (GCP.F-45).

### Conditional writes (`packages/adapter-gcp/src/storage/runtime.ts`)

Added after the implementation (GCP.F-46). In `uploadObject`, a write with a precondition passes
`unrepeatable(stream)` to `file.save`; an unconditional write passes `stream` as it is, which the client
never repeats:

```ts
const unrepeatable = (payload: ObjectPayload): NodeJS.ReadableStream =>
  typeof payload === 'string' || Buffer.isBuffer(payload) ? Readable.from([payload]) : payload
```

### Demo support (`packages/demo-support/src/bucket.ts`)

Pass `retryOptions: { autoRetry: false }` to both `new Storage(...)` branches in `bucketFor`:

```ts
client ??= credentials === ''
  ? new Storage({ retryOptions: { autoRetry: false } })
  : new Storage({ credentials: JSON.parse(credentials) as Record<string, unknown>, retryOptions: { autoRetry: false } })
```

Export `resetClientForTest` (or use `vi.resetModules()` in `bucket.test.ts`) so the 503 test can
point the real client at a local HTTP server via `STORAGE_EMULATOR_HOST`.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/adapter-gcp/package.json` | Bump `@google-cloud/storage` to `^8.4.0`. |
| `packages/demo-support/package.json` | Bump `@google-cloud/storage` to `^8.4.0`. |
| `packages/demo-svelte/package.json` | Bump `@google-cloud/storage` to `^8.4.0`. |
| `pnpm-lock.yaml` | Update lockfile for `@google-cloud/storage` `^8.4.0`. |
| `packages/adapter-gcp/src/storage/readStream.ts` | Add `createRetryingReadStream`, `isRetriableReadError`, and `RETRY_DELAYS_MS`. |
| `packages/adapter-gcp/src/storage/runtime.ts` | Construct general and `autoRetry: false` read `Storage` clients; use `createRetryingReadStream` in `getObject`. |
| `packages/adapter-gcp/src/storage/runtime.test.ts` | Update `GCP.STORAGE-2` and `GCP.SHARED-4` assertions for two `Storage` clients per provider. The two tests that compared `data` with the mocked client's stream compare the bytes read from it. |
| `packages/adapter-gcp/src/storage/reads.test.ts` | New unit tests using real `@google-cloud/storage` against a local HTTP server (`STORAGE_EMULATOR_HOST`) with injected `sleep`. |
| `packages/adapter-gcp/src/storage/writes.test.ts` | New unit tests of conditional writes with the real client against a local HTTP server. |
| `packages/demo-support/src/bucket.ts` | Construct `Storage` with `retryOptions: { autoRetry: false }`. |
| `packages/demo-support/src/bucket.test.ts` | Add test verifying 503 from local HTTP server returns `502` `demo/unreachable` without crashing. |

## Tests

### `packages/adapter-gcp/src/storage/runtime.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `GCP.SHARED-4, GCP.STORAGE-2: passes the project, and the credentials only when given` | Provider created without and with `credentials` | `runtime.create` runs for each | General client has `{ projectId, credentials? }` and read client adds `retryOptions: { autoRetry: false }` |
| `GCP.SHARED-4: builds isolated clients per provider: two providers on this adapter share nothing` | Two providers created for different projects | `runtime.create` runs twice | Four `Storage` instances exist (two per provider) and providers are distinct |

`GCP.STORAGE-6, CONTRACT.STORAGE-7: save receives only the precondition` compares the bytes a conditional `save` receives with
the data, because `save` now receives a stream. Its assertion on the options is unchanged.

### `packages/adapter-gcp/src/storage/writes.test.ts` (unit)

The real client against a local `node:http` server, with a fake `setTimeout` that skips the backoff.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `GCP.STORAGE-6: a conditional write asks an unavailable service 4 times, then rejects with its error` | The server answers every request with 503, or drops every connection; the data is a string, a buffer or a stream | `uploadObject` runs with `ifAbsent: true` | It rejects with code `503` or `ECONNRESET` after exactly 4 requests |
| `GCP.STORAGE-6: a conditional write that succeeds on a later attempt stores the data once, whole` | The server answers the first request with 503, then accepts; the data is a string with multibyte characters, a buffer, a stream, or empty | `uploadObject` runs with `ifAbsent: true` | It resolves, and the server stored exactly the data, once |

### `packages/adapter-gcp/src/storage/reads.test.ts` (unit)

Tests run the real `@google-cloud/storage` client against a local `node:http` server configured via
`STORAGE_EMULATOR_HOST` and an injected `sleep` that records requested delays in milliseconds.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `GCP.STORAGE-14: bytes are requested lazily when reading starts` | Local server recording media requests | `getObject` resolves before consumer reads `data` | Metadata was called once and zero media requests occurred until reading begins |
| `GCP.STORAGE-14: retries transient HTTP statuses with 500 ms, 1 s, 2 s delays before byte 1` | Local server returns 503 (plain and gzip), 500, 502, 504, 429, or 408 then 200 | Consumer reads `data` to completion | Full body arrives intact, recorded delays match `[500, 1000, 2000]` up to success, no uncaught error |
| `GCP.STORAGE-14: retries connection errors before byte 1` | Local server closes socket before headers (or refuses port) then answers 200 | Consumer reads `data` | Succeeds after retry with recorded backoff and delivers exact body once |
| `GCP.STORAGE-14, CONTRACT.STORAGE-15: fails with service error unchanged after 3 retries or on non-retriable status` | Server returns four 503s, or one 404 on media | Consumer reads `data` | Four attempts with `[500, 1000, 2000]` for 503 and one attempt for 404; stream errors unchanged |
| `GCP.STORAGE-14, CONTRACT.STORAGE-15: mid-body socket cut errors without retrying or truncating silently` | Server sends first chunk then destroys socket | Consumer reads `data` | Stream emits `ECONNRESET` after the partial chunk, no retry occurs, process stays alive |
| `GCP.STORAGE-14: reading an object over 64 KB emits no process warning` | Server answers 200 with 300,000 bytes | Consumer reads `data` to completion | The process emits no `warning` event |
| `GCP.STORAGE-14: destroying data during retry backoff cancels further attempts` | Server returns 503 and `sleep` stays pending | Consumer calls `data.destroy()` | Pending retry aborts and no second media request reaches the server |

Additional non-statement test (no ID): in `packages/demo-support/src/bucket.test.ts`, point the real
client at a local HTTP server answering 503 via `STORAGE_EMULATOR_HOST`. Assert `serveArtifact`
returns `{ status: 502, body: /^demo\/unreachable:/ }` without crashing.

## Steps

1. Baseline: run `pnpm --filter @genoacms/adapter-gcp test` and `pnpm --filter @genoacms/demo-support test`.
2. Dependencies: bump `@google-cloud/storage` to `^8.4.0` in the three `package.json` files and run
   `pnpm install`.
3. Tests: update `runtime.test.ts` and add `reads.test.ts` and the `bucket.test.ts` case as expected
   failures.
4. Implementation: add `readStream.ts`, wire `runtime.ts` and `bucket.ts`, and remove
   expected-failure markers without changing assertions.
5. Run §Verification, update `docs/architecture/adapter-gcp/storage.md` and `README.md` to current,
   and set `status: auditing` with `commits`.

## Verification

```bash
pnpm --filter @genoacms/adapter-gcp run build && pnpm --filter @genoacms/adapter-gcp test
# expected: build succeeds; all unit tests including runtime.test.ts and reads.test.ts pass

pnpm --filter @genoacms/demo-support run build && pnpm --filter @genoacms/demo-support test
# expected: build succeeds; all tests pass

pnpm --filter @genoacms/demo-svelte run check
# expected: 0 errors

pnpm run docs:check
# expected: 0 error(s)
```

The falsification audit is skipped by the author's decision; this RFC ends in `status: auditing`
with `audit: []`.
