---
type: rfc
number: 62
title: Contracts, conformance, and authentication hygiene
status: auditing
commits: [4dcc3bbc, a3d92c4f]
audit: [CS11]
depends: []
architecture: [architecture/contracts/adapter-model.md, architecture/contracts/authentication.md, architecture/contracts/conformance.md, architecture/contracts/README.md, architecture/adapter-gcp/authentication-identity-platform.md]
changes: [AUTHN-2 compatible, AUTHN-13 breaking, CONF-1 editorial, CONF-4 compatible, CONF-6 compatible, AUTH-8 editorial]
commit-subject: "fix(contracts,conformance,authentication-adapter-array,core,adapter-gcp): close contracts, conformance, and auth test hygiene findings (RFC-0062)"
---

# RFC-0062: Contracts, conformance, and authentication hygiene

## Summary

Closes 11 open findings across `@genoacms/contracts`, `@genoacms/conformance`,
`@genoacms/authentication-adapter-array`, `@genoacms/core`, and `@genoacms/adapter-gcp` (`CF67`,
`CF34`, `CF27`, `CF28`, `CF35`, `CF36`, `CF38`, `CF39`, `CF41`, `CF43`, `GF34`; decided in `CU22`):

1. **Vitest `.test-d.ts` type tests for the adapter model (`CF67`).**
   - Move the type assertions in `packages/contracts/test/types/contracts.test.ts` into
     `packages/contracts/src/adapter.test-d.ts` (and `src/authentication/types.test-d.ts`), carrying
     statement IDs `MOD-1`, `MOD-2`, `MOD-3`, `MOD-4`, `MOD-6` (and `AUTHN-2`, `AUTHN-4`) in Vitest
     test titles so Vitest emits JUnit reports that `check-results.mjs` verifies. Update
     `packages/contracts/package.json` `"check"` script to `tsc -p tsconfig.test-d.json --noEmit`,
     update the stale comment in `packages/contracts/vitest.config.js`, and remove
     `packages/contracts/test/types/`. (`MOD-*` statement text does not change; only their `Test:`
     references become verified.)
2. **Tighten and specify `isRejection` (`CF34`).**
   - Define `REJECTION_REASONS = new Set(['credentials', 'disabled', 'second-factor-required'])` in
     `packages/contracts/src/authentication/index.js`, validate `REJECTION_REASONS.has(result.rejected)`,
     widen its input type to `unknown` (`isRejection(result: unknown): result is Rejection`),
     specify it in `AUTHN-2`, and expand unit tests in `packages/contracts/src/authentication.test.js`.
3. **Strict array-adapter validation and statement (`CF36`, `AUTHN-13`).**
   - Specify `@genoacms/authentication-adapter-array`'s rules in `AUTHN-13`: require non-empty
     string `subject` (`authentication/missing-subject`), non-empty string `email`
     (`authentication/missing-email`), string `password` (`authentication/missing-password`), and
     refuse duplicate emails (`authentication/duplicate-email: at index <indices>`) or duplicate
     subjects (`authentication/duplicate-subject: at index <indices>`) at `create` time without
     naming emails or passwords (`AUTHN-3`). Test exact-match email sensitivity and descriptor
     unknown-option rejection in `runtime.test.js` and `descriptor.test.js`. (Classified
     `AUTHN-13 breaking`.)
4. **Authentication conformance suite hardening (`CF28`, `CF35`, `CF38`, `CF39`, `CF41`, `CF43`).**
   - Add deterministic email variants (`+tag`, `#suffix`, dot inserted/removed in local part,
     fullwidth NFKC lookalike, combining mark, zero-width prefix) and `\n` in whitespace near misses
     (`CF28`).
   - Add optional `secondFactor?: AuthenticationFixtureIdentity` to `runAuthenticationConformance`
     testing that `second-factor-required` (or `credentials`) is returned for its correct password
     and ONLY `credentials` for wrong passwords (`CF35`), with corresponding mutants in
     `test/mutants/authentication.js`.
   - Allow alternating `{ rejected: 'disabled' }` and `{ rejected: 'credentials' }` (and
     `second-factor-required` / `credentials`) across calls in the sequence property (`CF38`),
     proven by a `CONFORMING` alternating adapter.
   - Require at least one wrong-password and one unknown-email check to actually return
     `{ rejected: 'credentials' }` rather than letting an adapter throw `authentication/throttled`
     on every wrong input (`CF43`), proven by a mutant (`every wrong input throttles`).
   - Rename the authentication mutant test title from `CONF-4` to `CONF-6` (`CF39`) and list
     `packages/conformance/test/authentication.test.js` (and `storage.test.js`) under `CONF-6`.
   - Update `packages/conformance/README.md` to document all four suites (`storage`, `database`,
     `authentication` with `secondFactor`, `logging`) and state `fast-check` runtime dependency and
     exact `{ subject, email }` `Identity` assertion in `CONF-1` / `CONF-4` (`CF41`).
5. **Core auth (`CF27`) and GCP Identity Platform (`GF34`) test gaps.**
   - Add unit tests in `packages/core/src/lib/script/auth/providers.server.test.ts`,
     `session.server.test.ts`, and `auth.server.test.ts` closing every gap of `CF27` (`AUTHN-5` and
     `AUTHN-7` text unchanged; test coverage expanded).
   - Clarify `AUTH-8` (`GF34`) as observable behavior and strengthen
     `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts` to verify tokens
     are neither returned (exact keys `['subject', 'email']`), nor logged, nor attached to the
     adapter instance, nor resent on subsequent `authenticate` / `getIdentity` calls.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/contracts/src/adapter.test-d.ts` | **New:** Vitest `.test-d.ts` type tests covering `MOD-1`, `MOD-2`, `MOD-3`, `MOD-4`, `MOD-6` |
| `packages/contracts/src/authentication/types.test-d.ts` | Add `AUTHN-2` and `AUTHN-4` adapter type assertions migrated from `test/types/contracts.test.ts` |
| `packages/contracts/test/types/contracts.test.ts`, `packages/contracts/test/types/tsconfig.json` | **Delete:** replaced by `src/adapter.test-d.ts` and `tsconfig.test-d.json` (`CF67`) |
| `packages/contracts/package.json` | Update `"check"` script to `tsc -p tsconfig.test-d.json --noEmit` |
| `packages/contracts/vitest.config.js` | Update comment referencing removed `test/types/` directory |
| `packages/contracts/src/authentication/index.js` | Define `REJECTION_REASONS` and validate `REJECTION_REASONS.has(result.rejected)` in `isRejection` (`CF34`) |
| `packages/contracts/src/authentication/index.d.ts` | Update `isRejection (result: unknown): result is Rejection` (`CF34`) |
| `packages/contracts/src/authentication.test.js` | Expand `AUTHN-2` tests for `isRejection` covering all 3 valid reasons, invalid `rejected` values, `null`/primitives, and `Identity` (`CF34`) |
| `packages/authentication-adapter-array/src/runtime.js` | Enforce `AUTHN-13`: non-empty string `subject` and `email`, string `password`, no duplicate emails (`authentication/duplicate-email`) or duplicate subjects (`authentication/duplicate-subject`) (`CF36`) |
| `packages/authentication-adapter-array/src/runtime.test.js`, `packages/authentication-adapter-array/src/descriptor.test.js` | Unit tests for `AUTHN-13` / `CF36` (non-string subject, missing email, duplicate email/subject, exact-match email case sensitivity, unknown descriptor options) |
| `packages/authentication-adapter-array/README.md` | Document `AUTHN-13` validation rules and error codes (`missing-email`, `duplicate-email`, `duplicate-subject`, exact-match email) |
| `packages/conformance/src/authentication.js` | Add `\n` whitespace near misses and `emailVariantsOf` (`CF28`), optional `secondFactor` fixture (`CF35`), remove `first` equality check in sequence property (`CF38`), require non-constant throttling on wrong inputs (`CF43`) |
| `packages/conformance/src/index.d.ts` | Add optional `secondFactor?: AuthenticationFixtureIdentity` to `runAuthenticationConformance` fixture (`CF35`) |
| `packages/conformance/test/memory.js` | Support optional `secondFactor: true` entries in `memoryAuthentication` (`CF35`) |
| `packages/conformance/test/mutants/authentication.js` | Add `secondFactor` to `fixture` and `correct()`; add mutants for `CF28`, `CF35`, `CF43`; add `CONFORMING` adapter alternating `disabled`/`credentials` for `CF38` |
| `packages/conformance/test/authentication.test.js` | Rename mutant test title from `CONF-4:` to `CONF-6:` (`CF39`) |
| `packages/conformance/test/storage.test.js` | Add `CONF-6` to the mutant test title, which `CONF-6` names as one of its test files |
| `packages/conformance/README.md` | Document all four conformance suites including `runAuthenticationConformance` (`secondFactor`) and `runLoggingConformance` (`CF41`) |
| `packages/core/src/lib/script/auth/providers.server.test.ts` | Add `CF27` unit tests (`isIdentity` non-string/empty fields, invalid `getIdentity` in `lookUpInOrder`, email never logged on any branch, unnormalized identity/email preserved, untrimmed subject passed verbatim) |
| `packages/core/src/lib/script/auth/session.server.test.ts` | Add `CF27` unit tests (8 consecutive rotations all revalidated; renewed email preserved verbatim without trimming/NFKC/lowercasing; family subject not trimmed before `revalidate`) |
| `packages/core/src/lib/script/auth/auth.server.test.ts` | Add `CF27` unit tests (unnormalized identity email preserved in access token and session; email never logged on unknown-principal or error branches) |
| `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts` | Strengthen `AUTH-8` test to verify exact keys `['subject', 'email']`, no token properties on adapter instance, and no tokens sent on subsequent calls (`GF34`) |

## Specification

### Normative statement changes

#### AUTHN-2 · authenticate (`docs/architecture/contracts/authentication.md`)

```ts
type RejectionReason = 'credentials' | 'disabled' | 'second-factor-required'

interface Rejection {
  readonly rejected: RejectionReason
}

interface Adapter {
  authenticate (email: string, password: string): Promise<Identity | Rejection>
  getIdentity (subject: string): Promise<Identity | null>
}

declare function isRejection (result: unknown): result is Rejection
```

`authenticate` returns the `Identity` the credentials belong to, or a `Rejection`. `credentials`
covers an unknown email and a wrong password alike, and is the reason whenever the adapter cannot
tell. `disabled` and `second-factor-required` are reported only when the password is known to be
right. Whether two emails that differ only in case belong to one identity is the adapter's to
decide. `@genoacms/contracts/authentication` exports `isRejection(result)`, which returns `true` if
and only if `result` is a non-null object whose `rejected` property is `'credentials'`, `'disabled'`,
or `'second-factor-required'`.

#### AUTHN-13 · The array adapter (`docs/architecture/contracts/authentication.md`)

`@genoacms/authentication-adapter-array` validates its options and resolved `credentials` list as
follows:

- Its descriptor refuses any option other than `credentials` (`unknown option '<key>'`) and refuses
  a missing `credentials` option (`credentials is required`).
- Its runtime `create` requires `credentials` to be an array (`authentication/missing-credentials`).
- Each entry must be an object with a non-empty string `subject`
  (`authentication/missing-subject: at index <indices>`), a non-empty string `email`
  (`authentication/missing-email: at index <indices>`), and a string `password`
  (`authentication/missing-password: at index <indices>`).
- Duplicate `email` values throw `authentication/duplicate-email: at index <indices>`, and duplicate
  `subject` values throw `authentication/duplicate-subject: at index <indices>`, naming indices only
  (AUTHN-3).
- `authenticate(email, password)` matches `email` and `password` strictly (`===`, case-sensitive).

#### CONF-1 · Calling a suite registers it (`docs/architecture/contracts/conformance.md`)

`@genoacms/conformance` exports one function per suite (`runStorageConformance`,
`runDatabaseConformance`, `runAuthenticationConformance`, `runLoggingConformance`). Each takes a
constructed adapter instance and a fixture, never a configuration, and registers a vitest suite when
called, so it is called at the top level of a test file or inside a `describe`. `vitest` is a peer
dependency, `^3.0.0 || ^4.0.0`, and `fast-check` is a runtime dependency of the published package.

#### CONF-4 · The authentication suite (`docs/architecture/contracts/conformance.md`)

```ts
declare function runAuthenticationConformance (
  adapter: AuthenticationAdapter,
  fixture: {
    identity: { email: string, password: string, subject: string }
    disabled?: { email: string, password: string, subject: string }
    secondFactor?: { email: string, password: string, subject: string }
  },
  options?: { runs?: number }
): void
```

The suite checks AUTHN-2 and AUTHN-4 by examples and by properties over generated inputs, each
property with `runs` generated cases (default 50).

- The fixture's credentials return an exact `{ subject, email }` `Identity` (no extra own
  properties), and `getIdentity` returns that exact `Identity` for its subject.
- Any password other than the right one returns `{ rejected: 'credentials' }`, for the fixture and,
  when given, for `disabled` and `secondFactor`. The passwords are generated at random, and as near
  misses of the right one: a character inserted, removed or replaced, the case of one character
  changed, or whitespace (`' '`, `'\t'`, `'\n'`) before, after or around it. Transforms of the right
  one are tried as examples: reversed, doubled, cut by one character at either end, and followed by
  `\0` or by another fixture identity's password. Every near miss of these kinds at the first,
  middle and last position is also tried, as an example, and so is every other fixture identity's
  password.
- Any email that is neither the fixture's nor `disabled`'s nor `secondFactor`'s, ignoring case,
  returns `{ rejected: 'credentials' }` with any password, the right ones included. The emails are
  generated at random, as near misses of the fixture's, and as deterministic email variants: `+tag`
  inserted before `@`, `#suffix` appended, a dot inserted into (or dots removed from) the local
  part, and Unicode lookalikes of the local part (zero-width space prefix, combining acute accent,
  fullwidth ASCII letter).
- `getIdentity` returns `null` for any non-empty string other than the fixture's subject: generated
  at random, as near misses of the fixture's subject, and every fixture identity's email. As
  examples, it also returns `null` for the subject with a zero-width space before it, with a
  combining mark after its first character, and with its first ASCII letter, if any, in its
  fullwidth form.
- With `disabled`, its correct password returns `{ rejected: 'disabled' }` or
  `{ rejected: 'credentials' }`, and `getIdentity` returns `null` for its subject.
- With `secondFactor`, its correct password returns `{ rejected: 'second-factor-required' }` or
  `{ rejected: 'credentials' }`, and its wrong passwords return `{ rejected: 'credentials' }`.
- In any generated sequence of these calls, wrong ones included, every call returns one of its
  allowed answers above (a `disabled` or `secondFactor` identity may return its specific reason or
  `credentials` on each call independently), and every wrong password returns
  `{ rejected: 'credentials' }`.

For a wrong password or an unknown email, and anywhere in a property, an error whose message starts
with `authentication/throttled` is also an accepted answer, except that at least one wrong-password
call and at least one unknown-email call in each rejection test must return
`{ rejected: 'credentials' }` rather than throttling every wrong input. Each test allows two
minutes, because a real provider answers each of its calls over the network. Each test carries the
IDs it checks (CD4). The fixture's identities exist before the suite runs; the suite creates none,
because the contract cannot.

#### CONF-6 · Each assertion fails against a mutant (`docs/architecture/contracts/conformance.md`)

The package's own tests run each suite (storage, database, authentication, logging) against adapters
that each violate one of its assertions, every assertion violated by at least one of them, and
expect exactly the tests the adapter names to fail, the test holding that assertion among them
(CD5). (`packages/conformance/test/authentication.test.js` carries `CONF-6` on its mutant test.)

#### AUTH-8 · Tokens are discarded (`docs/architecture/adapter-gcp/authentication-identity-platform.md`)

The response's `idToken` and `refreshToken` are discarded: never returned (the returned `Identity`
carries only `subject` and `email`), never logged, never stored on the adapter instance, and never
sent on subsequent calls.

### Implementation details

1. **`packages/contracts/src/authentication/index.js`:**
   ```js
   const REJECTION_REASONS = new Set(['credentials', 'disabled', 'second-factor-required'])

   /**
    * True for a Rejection with a valid RejectionReason, false otherwise (AUTHN-2).
    *
    * @param {unknown} result
    * @returns {result is import('./types.d.ts').Rejection}
    */
   function isRejection (result) {
     return typeof result === 'object' &&
       result !== null &&
       REJECTION_REASONS.has(/** @type {{ rejected?: unknown }} */ (result).rejected)
   }
   ```
2. **`packages/authentication-adapter-array/src/runtime.js`:**
   - Check `Array.isArray(credentialsArray)` (`authentication/missing-credentials`).
   - Check every entry is a non-null object with:
     - `typeof entry?.subject === 'string' && entry.subject.length > 0` (`authentication/missing-subject: at index ...`),
     - `typeof entry?.email === 'string' && entry.email.length > 0` (`authentication/missing-email: at index ...`),
     - `typeof entry?.password === 'string'` (`authentication/missing-password: at index ...`).
   - Track seen `email` and `subject` sets; collect duplicate indices and throw
     `authentication/duplicate-email: at index <indices>` and
     `authentication/duplicate-subject: at index <indices>` (indices only, never values).
3. **`packages/conformance/src/authentication.js`:**
   - `nearMissesOf` uses `[' ', '\t', '\n']`.
   - Add `emailVariantsOf(email)` producing `+tag`, `#suffix`, dot insertion/removal, and
     `lookalikesOf(local)` + `@${domain}`.
   - `answersOrThrottles` returns `boolean` (`true` when the expected answer was returned, `false`
     when `authentication/throttled` was thrown). Track `sawRejection` across each wrong-password /
     unknown-email test and `expect(sawRejection).toBe(true)`.
   - Remove the `first` map equality check in the sequence test (`CF38`).
   - Support optional `secondFactor` in `fixture`, `known`, dedicated tests, and sequence calls.

## Non-goals

- Do not add constant-time password comparison to `@genoacms/authentication-adapter-array` (`CF2`).
- Do not add a standalone architecture document for `@genoacms/authentication-adapter-array`.
- Do not change `packages/config/test/types/config.test.ts` (`CFG-3`/`CFG-4`, outside `CF67`).
- Do not implement a second-factor sign-in flow in core (`CF30`).

## Tests

- `packages/contracts/src/adapter.test-d.ts` (unit) › `MOD-1`, `MOD-2`, `MOD-3`, `MOD-4`, `MOD-6` type tests under Vitest (`expectTypeOf` + `@ts-expect-error`).
- `packages/contracts/src/authentication/types.test-d.ts` (unit) › `AUTHN-1`, `AUTHN-2`, `AUTHN-4` type assertions.
- `packages/contracts/src/authentication.test.js` (unit) › `AUTHN-2: isRejection accepts only the three RejectionReason values`.
- `packages/authentication-adapter-array/src/runtime.test.js` & `descriptor.test.js` (unit) › `AUTHN-13, AUTHN-3`: non-string subject, missing/empty email, duplicate email/subject (indices only), exact-match email sensitivity, descriptor unknown-option refusal.
- `packages/conformance/test/authentication.test.js` (conformance) › `CONF-6: each assertion fails against its mutant` & `CONF-4: an adapter that only throttles or alternates allowed rejections passes the suite` (including new mutants for `CF28`, `CF35`, `CF43` and alternating-disabled conforming adapter for `CF38`).
- `packages/core/src/lib/script/auth/providers.server.test.ts`, `session.server.test.ts`, `auth.server.test.ts` (unit) › `AUTHN-5, AUTHN-7`: every `CF27` gap closed.
- `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts` (unit) › `AUTH-8: tokens are discarded (never returned, logged, stored on the adapter, or resent)`.

## Steps

1. Baseline: run tests for `contracts`, `conformance`, `authentication-adapter-array`, `core`, and `adapter-gcp`.
2. Migrate `contracts` type tests (`CF67`), tighten `isRejection` (`CF34`), implement `AUTHN-13` in `authentication-adapter-array` (`CF36`).
3. Update `packages/conformance` suite, memory adapter, mutants, test title, and README (`CF28`, `CF35`, `CF38`, `CF39`, `CF41`, `CF43`).
4. Add `CF27` tests in `core` and `GF34` test in `adapter-gcp`.
5. Run §Verification (`contracts`, `authentication-adapter-array`, `conformance`, `core`, `adapter-gcp`, `docs:check`).
6. Update architecture docs (`adapter-model.md`, `authentication.md`, `conformance.md`, `contracts/README.md`, `adapter-gcp/authentication-identity-platform.md`, `adapter-gcp/README.md`) marking all 11 findings fixed and statements current; set this RFC `auditing` with `commits`.
7. Run cross-provider falsification audit, fix any findings, record audit entry, and mark `implemented`.

## Verification

```bash
pnpm --filter @genoacms/contracts run check && pnpm --filter @genoacms/contracts run test
# passes; Vitest reports MOD-1 to MOD-4, MOD-6, AUTHN-1, AUTHN-2, AUTHN-4
pnpm --filter @genoacms/authentication-adapter-array run test
# passes including AUTHN-13 tests and conformance
pnpm --filter @genoacms/conformance run test
# passes including CONF-6 mutants and CONF-4 conforming adapters
pnpm --filter @genoacms/core run test:unit
# passes including CF27 tests
pnpm --filter @genoacms/adapter-gcp run test
# passes including GF34 / AUTH-8 test
node docs/tools/map.mjs docs && node docs/tools/check-docs.mjs docs
# 0 error(s), 0 warning(s)
```

A falsification audit of `AUTHN-2` (`isRejection`), `AUTHN-13`, `CONF-4`, and `CONF-6` by an agent
from a different model family that did not write the code, recorded in Verification and named in
`audit`.

## Critique

**Pros**
- Closes 11 long-standing contracts, conformance, and auth hygiene findings with explicit normative
  coverage (`AUTHN-13` added for the array adapter; `MOD-*` now reported to Vitest JUnit).
- Closes the `second-factor-required` oracle blindspot (`CF35`), deterministic email/newline gaps
  (`CF28`), and the constant-throttling loophole (`CF43`), all pinned by `CONF-6` mutants.

**Cons & trade-offs**
- Because `check-release.mjs` applies `breaking` in `changes` to every package touched in `## Files`,
  keeping `AUTHN-13 breaking` inside RFC-0062 causes a breaking/minor bump across all 5 packages in
  this RFC (accepted by author decision).
- Adding 8 new mutants to `packages/conformance/test/mutants/authentication.js` increases
  `packages/conformance` test runtime by ~10–20 s.

**Blindspots & missed edge cases**
- Requiring at least one non-throttled `{ rejected: 'credentials' }` response per rejection test
  (`CF43`) could make GCP Identity Platform contract tests flaky if CI's shared runner IP is already
  throttled by Identity Platform (`adapter-gcp/README.md` `GU12`); since only the first wrong call
  needs to succeed before throttling kicks in, this risk is low unless multiple contract runs hit
  the same fixture account concurrently.
- `AUTH-8`'s runtime test pins every observable surface (return keys, console output, adapter own
  properties, subsequent request headers/bodies), but JavaScript closures cannot be inspected from
  outside; ensuring no token is retained inside a closure remains verified by code review and
  falsification audit.
- `lookUpInOrder` in `providers.server.ts` is no longer reached by `refreshSession` (which revokes
  provider-less families since RFC-0057), but remains exported via `revalidate(subject, undefined)`
  and tested in `providers.server.test.ts`; adding the `CF27` invalid-answer test there keeps that
  code path pinned.
