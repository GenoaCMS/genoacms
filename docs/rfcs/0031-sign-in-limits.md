---
type: rfc
number: 31
title: Core limits failed sign-ins
status: auditing
commits: [a0d23228, a3d92c4f]
audit: [CONTRACT.S-11]
depends: [30, 49, 52, 56, 57]
architecture: [architecture/contracts/authentication.md, architecture/contracts/README.md, architecture/signing.md, architecture/authorization.md]
changes: [CONTRACT.SIGNIN-5 compatible, CONTRACT.SIGNIN-8 added, CONTRACT.SIGNIN-9 added, CONTRACT.SIGNIN-10 added, CONTRACT.SIGNIN-11 added, SIGNING.POLICY-1 compatible, SIGNING.POLICY-3 compatible, ACCESS.DECLARATION-3 compatible]
commit-subject: "feat(core,config): limit failed sign-ins per email and address, and per address (RFC-0031, CONTRACT.SIGNIN-8 to CONTRACT.SIGNIN-11)"
---

# RFC-0031: Core limits failed sign-ins

## Summary

Refreshed against current `main` (post RFC-0049 fail-closed security policy, RFC-0052 activity
recording with `clientAddressOf`, RFC-0056 outage boundaries, RFC-0057 provider-scoped principals,
and `CONTRACT.S-6`'s review readings).

Nothing limits failed sign-ins (`CONTRACT.F-1`, blocking `ACTIVITY.RECORD-7` failed sign-in logging and `AGENT.ENDPOINT-3` token
limits). Every attempt reaches every provider, the array adapter and self-owned stores have no
protection of their own, and a managed provider sees one abusive client: the server. `CONTRACT.U-4` and `CONTRACT.D-7`
decided the fix:

1. Before any provider is called, core counts recent failures for the pair of normalized email and
   client address, and for the address alone, within the half-open window
   `(now − signInWindowMinutes, now]`, and refuses the attempt with `too-many-attempts` at 5 and 50
   failures within 15 minutes (`CONTRACT.SIGNIN-8`). Storage read errors other than `ObjectNotFoundError` fail
   closed with `sign-in-unavailable`; malformed counter JSON/shape reads as empty (`CONTRACT.D-7`).
2. An `invalid-credentials` failure (including an unknown `<provider>:<subject>` principal) is
   recorded for both keys; a successful sign-in clears the pair and keeps the address; `too-many-attempts`
   and `sign-in-unavailable` record nothing; a failure to record or clear is logged without naming
   the email or password and does not change the sign-in's outcome (`CONTRACT.SIGNIN-9`).
3. The counters are small unsigned JSON objects in the default bucket
   (`.genoacms/security/sign-in/<key>.json`), written with `ifAbsent` / `ifVersion` preconditions and
   up to three write attempts per object (`CONTRACT.SIGNIN-10`).
4. The three numbers (`signInFailuresPerPair`, `signInFailuresPerAddress`, `signInWindowMinutes`)
   are security-policy values seeded by `security` in `genoa.config`, completed on older stored
   `genoacms.securityPolicy.v2` documents without breaking them, editable on `/configuration/security`,
   read through `cachedAccessPolicy()` during sign-in, and backed by defaults (`5`, `50`, `15`) in
   `STRICTEST_ACCESS` during policy damage or secret-store outage recovery (`CONTRACT.SIGNIN-11`, `SIGNING.POLICY-1`,
   `SIGNING.POLICY-3`, `ACCESS.DECLARATION-3`).

`CONTRACT.SIGNIN-5` regains the clauses RFC-0030 left out: the limits come first, a refusal by the limits is
`too-many-attempts`, and an unreadable counter is `sign-in-unavailable`. `ACCESS.DECLARATION-3` is clarified to
state that `accessPolicy()`'s fallback keeps declared principals able to sign in during a policy-damage
or secret-store outage, while during a default-bucket storage outage (where neither sign-in counters
nor session families can be reached) new sign-ins fail closed with `sign-in-unavailable` and
existing valid sessions continue on Tier-1 declarations. Note: `routes/login/+page.server.ts`
already passes `clientAddressOf(event)` (`unknown` when unavailable) to `login` since RFC-0052.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/config/src/config.ts` | Add optional `signInFailuresPerPair`, `signInFailuresPerAddress`, and `signInWindowMinutes` to `SecurityConfig` with doc comments |
| `packages/core/src/lib/script/securityPolicy/policy.ts` | Add the three numeric fields to `SecurityPolicy`, `BOUNDS`, `STRICTEST_ACCESS` (defaults `5`, `50`, `15`), export `DEFAULT_SIGN_IN_LIMITS` and `SignInLimitDefaults`, and allow `parseSecurityPolicy` / `parseStoredPolicy` to complete omitted sign-in limit fields from `limitDefaults` |
| `packages/core/src/lib/script/securityPolicy/policy.server.ts` | Seed the three fields in `defaultPolicy()`; pass `defaultPolicy()`'s sign-in limits as completion defaults when judging stored policies (`CONTRACT.SIGNIN-11`); include all three in `AccessPolicy` and `accessPolicy()` |
| `packages/core/src/routes/(admin)/configuration/security/fields.ts` | Add `DESCRIPTIONS` entries for `signInFailuresPerPair`, `signInFailuresPerAddress`, and `signInWindowMinutes` |
| `packages/core/src/lib/script/auth/limits.ts` | **New:** pure functions (`normalizeEmail`, `pairKey`, `addressKey`, `parseFailures`, `recent`, `withFailure`, `isExceeded`, `counterPath`) |
| `packages/core/src/lib/script/auth/limits.test.ts` | **New:** unit tests for `limits.ts` (`CONTRACT.SIGNIN-8`, `CONTRACT.SIGNIN-10`) |
| `packages/core/src/lib/script/auth/limits.server.ts` | **New:** storage-backed `checkLimits`, `recordFailure`, and `clearPair` using `cachedAccessPolicy()` and conditional writes |
| `packages/core/src/lib/script/auth/limits.server.test.ts` | **New:** unit/integration tests for `limits.server.ts` over `memoryStorage` with real preconditions (`CONTRACT.SIGNIN-8`, `CONTRACT.SIGNIN-9`, `CONTRACT.SIGNIN-10`) |
| `packages/core/src/lib/script/auth/auth.server.ts` | Apply `checkLimits`, `recordFailure`, and `clearPair` in `login(email, password, cookies, address)` (`CONTRACT.SIGNIN-5`, `CONTRACT.SIGNIN-8`, `CONTRACT.SIGNIN-9`) |
| `packages/core/src/lib/script/auth/auth.server.test.ts` | Unit tests for `login` with mocked `./limits.server` (`CONTRACT.SIGNIN-5`, `CONTRACT.SIGNIN-8`, `CONTRACT.SIGNIN-9`) |
| `packages/core/src/lib/script/securityPolicy/policy.test.ts` | Unit tests for `CONTRACT.SIGNIN-11` (completion of omitted fields, bounds, invalid values) |
| `packages/core/src/lib/script/securityPolicy/policy.server.test.ts` | Unit tests for `CONTRACT.SIGNIN-11` (stanza seeding, stored policy completion, `STRICTEST_ACCESS`, `accessPolicy`) and updated policy fixtures |
| `packages/core/src/lib/script/securityPolicy/user.server.test.ts` | Update complete `SecurityPolicy` test fixtures with the three sign-in limit fields |
| `packages/core/src/lib/script/testing/securityPolicies.ts` | Add the three sign-in limit fields to shared `SecurityPolicy` test fixtures |
| `packages/core/src/lib/script/testing/signingKeys.ts` | Add the three sign-in limit fields to `testSecurityPolicy` and `testAccessPolicy` |
| `packages/core/src/lib/script/signing/user.server.test.ts` | Add the three sign-in limit fields to `SecurityPolicy` fixture |
| `packages/core/src/lib/script/components/publication/index.test.ts` | Add the three sign-in limit fields to `SecurityPolicy` fixture |
| `packages/core/src/lib/script/evidence/permissionMatrix.test.ts` | Add the three sign-in limit fields to `POLICY` fixture |
| `packages/core/src/lib/script/agents/administration.server.test.ts` | Add the three sign-in limit fields to mocked `cachedAccessPolicy` |
| `packages/core/src/lib/script/configuration/accounts.server.test.ts` | Add the three sign-in limit fields to mocked `cachedAccessPolicy` |
| `packages/core/src/lib/script/activity/sessions.server.test.ts` | Mock `./limits.server` (allowing sign-in) so `ACTIVITY.RECORD-3` session tests without a storage adapter continue to pass |
| `packages/core/src/lib/script/agents/declared.server.test.ts` | Verify sign-in over `memoryStorage` remains clean with counter writes enabled (no assertion regressions) |
| `packages/core/e2e/signIn.test.ts` | End-to-end tests for `CONTRACT.SIGNIN-8` (refusing after `signInFailuresPerPair` failures) and `CONTRACT.SIGNIN-9` (successful sign-in clearing pair counter) |

## Specification

### Normative statement changes

#### CONTRACT.SIGNIN-5 · Sign-in (`docs/architecture/contracts/authentication.md`)

Before calling any provider, core checks the sign-in failure limits for the pair of normalized email
and client address and for the address alone (CONTRACT.SIGNIN-8). If either limit is reached, sign-in fails
with `too-many-attempts` without calling any provider or recording a failure; if either counter
cannot be read from storage, sign-in fails with `sign-in-unavailable`.

Otherwise core calls `authenticate` on the providers one at a time, in key order. An answer that is
neither an `Identity`, an object with a non-empty string `subject` and a string `email`, nor a
`Rejection`, an object whose `rejected` is one of the three reasons, counts as a thrown failure. It
stops at the first that returns an `Identity`, or a `Rejection` other than `credentials`; a
`credentials` rejection or a thrown failure moves on to the next provider. An `Identity` is admitted
only if the authorization data knows its provider-scoped principal key `<provider>:<subject>`
(`authorization.md` ACCESS.RESOLUTION-1). An `Identity` whose subject starts with `agent:` is never admitted
(`agent-access.md` AGENT.ACCOUNT-4), and fails as an unknown one does. Otherwise the sign-in fails with one of
three messages, the only ones the user sees:

| Message | When |
| :-- | :-- |
| `too-many-attempts` | the limits of CONTRACT.SIGNIN-8 refused the attempt; or no provider returned an `Identity` or stopped the trial with a `Rejection`, and at least one threw an error whose message starts with `authentication/throttled`, whatever the others threw |
| `sign-in-unavailable` | the counters of CONTRACT.SIGNIN-8 could not be read; or as above, no provider was throttled, and at least one threw; or no provider is configured |
| `invalid-credentials` | every other failure: rejections only, or an `Identity` the authorization data does not know |

A `Rejection` that stops the trial fails as `invalid-credentials`, whatever earlier providers threw.
Core logs each `Rejection`, whatever its reason, with the provider's key and the reason, and each
failure with the provider's key and its message; a provider that cannot be constructed is a failure.
With no provider configured, it logs an error saying so. No line core writes during a sign-in, to the
console or to the process's standard output or error, contains the email or the password.

Core passes the admitted `Identity` on as the provider returned it: the session family carries its
raw `subject`, its `email`, and `provider`, and the access token carries `sub` (raw subject),
`email`, and `provider`.

#### CONTRACT.SIGNIN-8 to CONTRACT.SIGNIN-11 (`docs/architecture/contracts/authentication.md`)

Stand as written in `docs/architecture/contracts/authentication.md` (half-open window
`(now − signInWindowMinutes, now]`, storage read error vs malformed unsigned counter, failing
`clearPair` logged without failing sign-in, and `STRICTEST_ACCESS` defaults `5, 50, 15`).

#### SIGNING.POLICY-1 · The stored policy (`docs/architecture/signing.md`)

Adds `signInFailuresPerPair` (integer 1–100, default 5), `signInFailuresPerAddress` (integer
1–10,000, default 50), and `signInWindowMinutes` (integer 1–1,440, default 15) to the signed
`genoacms.securityPolicy.v2` document alongside the existing fields (`subordinateKeyRotationDays`,
`accessTokenMinutes`, `grantCacheSeconds`, `refreshTokenDays`, `maxFuel`, `maxDepth`,
`maxAllocation`, `fetchOrigins`, `sequence`). A stored document that omits any of those three keys
remains valid and takes the omitted values from `host.security` or the defaults (`CONTRACT.SIGNIN-11`).

#### SIGNING.POLICY-3 · Damaged or unreachable policy (`docs/architecture/signing.md`)

When the stored policy is damaged or unreachable, `accessPolicy()` returns `STRICTEST_ACCESS`:
`accessTokenMinutes: 1`, `refreshTokenDays: 1`, `grantCacheSeconds: 0`, `signInFailuresPerPair: 5`,
`signInFailuresPerAddress: 50`, and `signInWindowMinutes: 15`, so sign-in remains rate-limited
without locking an administrator out on a single mistyped password during recovery; `governingPolicy()`
fails closed as before.

#### ACCESS.DECLARATION-3 · Declarations alone when the stored data is rejected or unreachable (`docs/architecture/authorization.md`)

When `roles.json` or `users.json` is rejected (ACCESS.MANIFEST-3), or when `resolvePrincipal` encounters a
storage, secret-store or key-registry outage reading them (ACCESS.MANIFEST-2), resolution uses the declarations
alone: no stored role, account or agent is known. It logs `stored-authorization-unavailable: <reason>.
Only Tier-1 declarations are in effect.` `users.json` is not read when `roles.json` was rejected or
unreachable. An outage resolution sets `outage: true` and is not cached by ACCESS.RESOLUTION-4. During a
policy-damage or secret-store outage reading the security policy, `accessPolicy()` falls back to the
strictest access settings (SIGNING.POLICY-3) so declared principals can still sign in and hold sessions; during
a default-bucket storage outage where sign-in counters or session storage cannot be reached, new
sign-ins fail closed with `sign-in-unavailable` (`contracts/authentication.md` CONTRACT.SIGNIN-8) while
existing valid sessions continue on Tier-1 declarations.

### `limits.ts` (pure)

```ts
/** identities.md IDENTITY.STORE-1: trim Unicode White_Space, NFC, default lowercase. */
declare function normalizeEmail (email: string): string
declare function pairKey (email: string, address: string): string      // 'pair-' + sha256hex(normalizeEmail(email) + '\n' + address)
declare function addressKey (address: string): string                  // 'address-' + sha256hex(address)
declare function counterPath (key: string): string                     // `.genoacms/security/sign-in/${key}.json`
interface Failures { failures: number[] }                              // ms since the epoch, oldest first
declare function parseFailures (raw: unknown): Failures                // anything malformed reads as { failures: [] }
declare function recent (f: Failures, now: number, windowMinutes: number): number[]  // strictly within (now - window, now]
declare function withFailure (f: Failures, now: number, windowMinutes: number, limit: number): Failures
                                                                       // recent(f) + [now], keeping the last `limit`
declare function isExceeded (f: Failures, now: number, windowMinutes: number, limit: number): boolean
                                                                       // recent(f).length >= limit
```

- `normalizeEmail`: `email.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, '').normalize('NFC').toLowerCase()`.
- `parseFailures(raw)`: returns `{ failures: [] }` unless `raw` is a plain object whose `failures`
  is an array of finite numbers (`typeof n === 'number' && Number.isFinite(n)`).
- `recent(f, now, windowMinutes)`: `const cutoff = now - windowMinutes * 60_000`; returns entries
  `t` where `t > cutoff && t <= now`.

### `limits.server.ts`

```ts
declare function checkLimits (email: string, address: string, now?: number): Promise<'allowed' | 'too-many-attempts'>
declare function recordFailure (email: string, address: string, now?: number): Promise<void>
declare function clearPair (email: string, address: string): Promise<void>
```

- Reads policy limits via `cachedAccessPolicy()` (`signInFailuresPerPair`,
  `signInFailuresPerAddress`, `signInWindowMinutes`), reusing the 60 s access-policy cache and
  immediate local invalidation (`ACCESS.RESOLUTION-4`).
- `readCounter(key)`: calls `getInternalObjectStringVersioned(counterPath(key))`.
  - When `isNotFound(error)`: returns `{ failures: { failures: [] }, version: undefined }`.
  - Any other error propagates (making `checkLimits` reject and `login` fail with
    `sign-in-unavailable`).
  - When found, parses JSON inside `try/catch`; invalid JSON or invalid shape returns
    `{ failures: { failures: [] }, version }` (keeping `version` so a subsequent conditional write
    can overwrite the corrupt counter).
- `checkLimits(email, address, now = Date.now())`: reads both `pairKey(email, address)` and
  `addressKey(address)` concurrently; returns `'too-many-attempts'` if either `isExceeded` is true,
  else `'allowed'`.
- `recordFailure(email, address, now = Date.now())`: updates both `pairKey` and `addressKey` with
  their respective limits. For each key, attempts up to 3 conditional writes (`ifAbsent: true` when
  `version === undefined`, else `ifVersion: version`); on `isPreconditionFailed(error)` re-reads and
  retries. If all 3 attempts fail or another error occurs, logs
  `console.warn('[genoacms:auth] could not record a failed sign-in: <message>')` (never naming the
  email or password) and resolves without throwing (`CONTRACT.SIGNIN-9`).
- `clearPair(email, address)`: calls `deleteInternalObject(counterPath(pairKey(email, address)))`.
  Swallows `isNotFound(error)` silently; logs any other error with
  `console.warn('[genoacms:auth] could not clear sign-in failures: <message>')` (never naming the
  email or password) and resolves without throwing (`CONTRACT.SIGNIN-9`).

### `login` (`packages/core/src/lib/script/auth/auth.server.ts`)

1. Check limits (`checkLimits(email, address)`): on rejection, log without email/password and throw
   `new SignInError('sign-in-unavailable')`; on `'too-many-attempts'`, throw
   `new SignInError('too-many-attempts')`.
2. Call `const result = await signIn(email, password)`:
   - If `result.outcome === 'failed'`: if `result.failure === 'invalid-credentials'`,
     `await recordFailure(email, address)`; throw `new SignInError(result.failure)`.
3. Resolve principal `formatHumanPrincipal(result.provider, result.identity.subject)`:
   - If `!known`: `await recordFailure(email, address)`; throw `new SignInError('invalid-credentials')`.
4. Start session, write session cookie, `await clearPair(email, address)`, and record `session.sign-in`
   activity (`ACTIVITY.RECORD-3`).

### Policy parsing (`policy.ts` and `policy.server.ts`)

| Field | Default | Bounds |
| :-- | :-- | :-- |
| `signInFailuresPerPair` | 5 | 1 to 100 |
| `signInFailuresPerAddress` | 50 | 1 to 10,000 |
| `signInWindowMinutes` | 15 | 1 to 1,440 |

- `parseSecurityPolicy(payload, limitDefaults = DEFAULT_SIGN_IN_LIMITS)` and
  `parseStoredPolicy(payload, limitDefaults = DEFAULT_SIGN_IN_LIMITS)` substitute
  `limitDefaults[field]` only when `!Object.hasOwn(payload, field)`; an explicit key with an invalid
  value (`undefined`, `null`, non-integer, out of range) is refused.
- `defaultPolicy()` seeds the three fields from `host.security`; `judge()` passes them as
  `limitDefaults` into `parseStoredPolicy`.

## Non-goals

- Automatic lifecycle sweep of old counter objects (operators configure a bucket lifecycle rule per
  `CONTRACT.D-7`).
- Recording failed sign-in activity logs (`ACTIVITY.RECORD-7`) or MCP token rate limits (`AGENT.ENDPOINT-3`) — follow-up
  wave.
- HMAC-keyed counter filenames (unsalted SHA-256 is kept per `CONTRACT.D-7` so counter checks require no
  secret-store dependency).
- Normalizing IPv6 / IPv4-mapped IPv6 address strings beyond what `clientAddressOf(event)` reports.
- Rate-limiting session refreshes.

## Tests

- `packages/core/src/lib/script/auth/limits.test.ts` (unit): `CONTRACT.SIGNIN-8`, `CONTRACT.SIGNIN-10` — IDENTITY.STORE-1 email normalization (with `fast-check` idempotence), SHA-256 key derivation, `(now - window, now]` boundary (exact `now - window` excluded, future `> now` excluded), limit boundary, retention cap dropping oldest, malformed counter parsing to empty.
- `packages/core/src/lib/script/auth/limits.server.test.ts` (unit, integration): `CONTRACT.SIGNIN-8`, `CONTRACT.SIGNIN-9`, `CONTRACT.SIGNIN-10` — pair limit, address limit across emails, non-`ObjectNotFoundError` read error rejecting (`checkLimits`), malformed JSON reading as empty, exact object paths & JSON, 4 concurrent `recordFailure` calls under preconditions, 3-attempt exhaustion logging warning without email/password and resolving, `clearPair` deleting pair only and swallowing errors after logging.
- `packages/core/src/lib/script/auth/auth.server.test.ts` (unit): `CONTRACT.SIGNIN-5`, `CONTRACT.SIGNIN-8`, `CONTRACT.SIGNIN-9` — refused attempt skips providers and recording, unreadable counter throws `sign-in-unavailable` without calling providers, wrong password and unknown principal record failure, provider outage/throttling records nothing, success clears pair only, recording failure does not alter outcome.
- `packages/core/src/lib/script/securityPolicy/policy.test.ts` & `policy.server.test.ts` (unit): `CONTRACT.SIGNIN-11`, `SIGNING.POLICY-1`, `SIGNING.POLICY-3` — stored policy omitting the three fields completes from stanza/defaults, bounds & non-integers enforced, `STRICTEST_ACCESS` and `accessPolicy()` return `5, 50, 15` on damaged/unreachable policy.
- `packages/core/e2e/signIn.test.ts` (e2e): `CONTRACT.SIGNIN-8`, `CONTRACT.SIGNIN-9` — 5 failed sign-ins trigger `too-many-attempts`; successful sign-in clears the pair counter.

## Steps

1. Baseline: run `@genoacms/config` build/test and `@genoacms/core` unit tests + check.
2. Add config fields (`packages/config/src/config.ts`), rebuild `@genoacms/config`, update `policy.ts`, `policy.server.ts`, `fields.ts`, and shared test fixtures.
3. Implement `limits.ts`, `limits.server.ts`, and wire `auth.server.ts`, together with all unit/integration/e2e tests in §Tests.
4. Run §Verification (`config` build, `core` unit tests, `svelte-check`, `docs:check`).
5. Update `docs/architecture/contracts/authentication.md`, `contracts/README.md`, `docs/architecture/signing.md`, and `docs/architecture/authorization.md` (`CONTRACT.SIGNIN-5`, `CONTRACT.SIGNIN-8`–`CONTRACT.SIGNIN-11`, `SIGNING.POLICY-1`, `SIGNING.POLICY-3`, `ACCESS.DECLARATION-3` current; `CONTRACT.F-1` fixed) and mark this RFC `auditing` with `commits`.
6. Run cross-provider falsification audit of `CONTRACT.SIGNIN-5`, `CONTRACT.SIGNIN-8`–`CONTRACT.SIGNIN-11`, fix any findings, record `CS` entry, and mark `implemented`.

## Verification

```bash
pnpm --filter @genoacms/config run build
# builds cleanly
pnpm --filter @genoacms/core run test:unit
# passes including limits.test.ts, limits.server.test.ts, auth.server.test.ts, policy.test.ts, policy.server.test.ts, sessions.server.test.ts, declared.server.test.ts
pnpm --filter @genoacms/core run check
# 0 errors
node docs/tools/map.mjs docs && node docs/tools/check-docs.mjs docs
# 0 error(s), 0 warning(s)
```

A falsification audit of `CONTRACT.SIGNIN-5`, `CONTRACT.SIGNIN-8` to `CONTRACT.SIGNIN-11`, and `ACCESS.DECLARATION-3` by an agent from a
different model family that did not write the code, recorded as a `CS` entry and named in `audit`.

## Critique

**Pros**
- One uniform rate limiter covers every authentication adapter before any provider is called,
  closing `CONTRACT.F-1` and unblocking `ACTIVITY.RECORD-7` and `AGENT.ENDPOINT-3`.
- Resolves all four `CONTRACT.S-6` review ambiguities cleanly and aligns `ACCESS.DECLARATION-3` with `CONTRACT.SIGNIN-8` during
  default-bucket outages.
- Reading limits via `cachedAccessPolicy()` avoids an extra signed-policy read and root-signature
  verification on every sign-in attempt.

**Cons & trade-offs**
- Adds two storage reads on every sign-in attempt and up to two conditional writes on every failed
  attempt (`CONTRACT.D-7`).
- Counter objects accumulate until an operator configures a bucket lifecycle rule on
  `.genoacms/security/sign-in/`.
- Unsalted SHA-256 of IPv4 addresses is brute-force reversible ($2^{32}$ space) by anyone granted
  default-bucket read access (`storage.md` `STORAGE.U-1` already accepts that default-bucket readers can
  inspect `.genoacms/` operational state; kept unsalted per `CONTRACT.D-7` so counter checks need no secret
  store).

**Blindspots & missed edge cases**
- A burst of concurrent attempts is checked before any failure is recorded, so a parallel burst can
  exceed the limit by its concurrency width.
- Behind a hosting layer where `getClientAddress()` throws, every client shares the `unknown`
  address key, so 50 failures anywhere block everyone for `signInWindowMinutes`.
- Rolling back to an older core version after saving a policy containing the three new fields causes
  the older core to reject the stored policy as having unexpected fields and enter fail-closed
  `SIGNING.POLICY-3` recovery mode until the policy is rewritten.
- Address strings are keyed verbatim as reported: IPv4-mapped IPv6 (`::ffff:1.2.3.4`) and IPv4
  (`1.2.3.4`) hash to distinct keys.
