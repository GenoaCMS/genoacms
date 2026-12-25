---
type: rfc
number: 80
title: A code from an authenticator app completes a sign-in with Identity Platform
status: auditing
commits: [f03b7fb7, 3f7aabb5]
audit: []
depends: [32, 79]
architecture: [architecture/adapter-gcp/authentication-identity-platform.md, architecture/adapter-gcp/README.md]
changes: [GCP.SIGNIN-1 editorial, GCP.SIGNIN-4 breaking, GCP.SIGNIN-8 compatible, GCP.SIGNIN-11 added]
commit-subject: "feat(adapter-gcp): sign in with a code from an authenticator app (RFC-0080)"
---

# RFC-0080: A code from an authenticator app completes a sign-in with Identity Platform

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

A user of Identity Platform who has an authenticator app enrolled can now sign in to the CMS: after the
password, the login page asks for the code from the app (CONTRACT.F-30). Until now they were refused. Google
decides who has a second factor and checks the code, and users enrol outside the CMS. A user whose only
second factor is a phone number is still told that GenoaCMS does not support the step.

```text
Before (RFC-0079):  This account needs a sign-in step that GenoaCMS does not support.
After:              Code from the app  [      ]
                             [   Continue   ]
```

An instance needs an API key for it, because Google refuses the runtime's own identity at this step:

```ts
authenticationProvider('@genoacms/adapter-gcp/authentication/identity-platform', {
  projectId: 'my-project',
  apiKey: secret('GENOACMS_IDENTITY_API_KEY')   // needed only for users with a second factor
})
```

## Specification

This RFC implements GCP.U-17 and GCP.D-17 on the steps of RFC-0079. Google's answers below were measured against
the project `genoacms` on 2026-12-23 (GCP.S-1g).

### Decisions

| Decision | Reason | Cost |
| :-- | :-- | :-- |
| Authenticator apps only, no SMS | An SMS needs a reCAPTCHA token first, made by Google's script in the browser | Users with only a phone number cannot sign in |
| A user with an app and no `apiKey` in the config is a failure, not a refusal | The user cannot repair it, and the log has to name the option | The user reads that signing in is unavailable |
| The account is looked up after the code | Google completes the sign-in of an account disabled between the two steps. The answer carries no email either | One more call for each sign-in with a code |
| The token's signature is not checked | It comes straight from Google over TLS, as OpenID Connect Core 1.0 §3.1.3.7 allows | — |

### `architecture/adapter-gcp/authentication-identity-platform.md`

#### GCP.SIGNIN-1 · Descriptor

The options stay as they are. `apiKey` is optional, and needed to complete a second factor.

#### GCP.SIGNIN-4 · Second factor required

A `200` whose body holds `mfaPendingCredential`, whatever its value, `null` included, is not a sign-in yet.
An **app** is an entry of its `mfaInfo` with an object `totpInfo` and a non-empty string
`mfaEnrollmentId`.

| `mfaInfo` | `mfaPendingCredential` | Answer |
| :-- | :-- | :-- |
| holds at least one app | a non-empty string | a `Challenge` |
| holds at least one app | anything else | fails as GCP.SIGNIN-7 (provider failure) with the message `malformed response` |
| holds none, or is absent | any | `{ rejected: 'unsupported-step' }` |

Without the option `apiKey`, a user with an app gets no challenge. `respond` throws:

```text
authentication/missing-api-key: a second factor needs the option apiKey
```

The challenge's `state` is the `mfaPendingCredential`. It has one option for each app, in the order of
`mfaInfo`:

```ts
{
  id: `totp:${mfaEnrollmentId}`,
  label: displayName,            // 'Authenticator app' when not a non-empty string
  step: { kind: 'form', fields: [{ name: 'code', label: 'Code from the app', type: 'code' }] }
}
```

#### GCP.SIGNIN-8 · Tokens are discarded

The rule now covers the tokens of both responses. Only GCP.SIGNIN-11 (the code from an app) reads an `idToken`,
for its `sub`. The `mfaPendingCredential` leaves the adapter only as the `state` of a challenge.

#### GCP.SIGNIN-11 · The code from an app

For an option `totp:<mfaEnrollmentId>` whose id is not empty, `respond` makes one call:

```http
POST https://identitytoolkit.googleapis.com/v2/accounts/mfaSignIn:finalize?key=<apiKey>
```

```ts
{
  mfaPendingCredential: state,
  mfaEnrollmentId,
  totpVerificationInfo: { verificationCode: values.code },
  tenantId                       // only when configured
}
```

The call carries no access token. Without the option `apiKey` no call is made, and `respond` throws as
GCP.SIGNIN-4 does. The content type, the 10-second limit and "never retried" of GCP.SIGNIN-2 (one sign-in call) apply.

| Response | Answer |
| :-- | :-- |
| none: the code is empty, and no call is made | `{ rejected: 'credentials', retry: true }` |
| `200` with an `idToken` whose payload has a non-empty string `sub` | what GCP.SIGNIN-10 (`getIdentity`) answers for `sub`, or `{ rejected: 'disabled' }` where that is `null` |
| any other `200` | fails as GCP.SIGNIN-7 with the message `malformed response` |
| `400` with `INVALID_CODE` | `{ rejected: 'credentials', retry: true }` |
| `400` with `TOTP_CHALLENGE_TIMEOUT`, `INVALID_PENDING_TOKEN` or `INVALID_MFA_ENROLLMENT_ID` | `{ rejected: 'expired' }` |
| `400` with `QUOTA_EXCEEDED` or `TOO_MANY_ATTEMPTS_TRY_LATER` | throws as GCP.SIGNIN-6 (throttled) |
| any other outcome | throws as GCP.SIGNIN-7 |

Error codes are read as GCP.SIGNIN-5 (rejected credentials) reads them. The payload is the second part of the
token, base64url-encoded JSON. Any option that is neither this nor `password` throws
`authentication/unknown-option: <id>`.

### Scenarios

No scenario changes. CONTRACT.J-1f (the provider asks for another step) already draws this sign-in.

## Non-goals

- Codes by SMS, and any step that needs Google's script in the browser.
- Enrolling an app or removing one in the CMS, and requiring a second factor there.
- Backup codes. Identity Platform has none.
- Turning TOTP on in a project. An operator does it once, with Google's tools.
- Reading the reason of a disabled account more precisely than GCP.SIGNIN-5 does.

## Critique

**Pros**
- Users who protected their account can use the CMS at last.
- Core does not change. Only the adapter knows what Google calls the step.
- A disabled account is refused also when it was disabled after the password.
- Real codes are checked in CI against the real service.

**Cons & trade-offs**
- Operators have to create an API key, restrict it to the Identity Toolkit API and keep it as a secret.
- With `apiKey` set, the password step uses the key too, as GCP.SIGNIN-2 already says. It no longer needs the runtime's identity.
- A sign-in with a code makes three calls to Google.
- The contract tests take about two minutes longer, because Google accepts a code only once and the test waits for the next one.

**Blindspots & missed edge cases**
- After about seven wrong codes Google refuses an account for some seconds, the right code included. The user reads that there were too many attempts.
- Google documents none of these error codes. A renamed one reads as a failure, not as a wrong code. The contract tests find it for the codes they can provoke.
- `TOTP_CHALLENGE_TIMEOUT` takes minutes to provoke, so only a unit test covers it. Its text is from GCP.S-1g.
- Google gives about five minutes for the code, half of core's ten. A slower user has to start again, and reads that the sign-in expired.
- An operator who forgets `apiKey` finds out from the first user with an app. Nothing checks it when the config loads.
- A person who loses the app can only be helped in Google's console.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

All of it in `packages/adapter-gcp/src/authentication/identity-platform/runtime.ts`:

```ts
const FINALIZE = 'https://identitytoolkit.googleapis.com/v2/accounts/mfaSignIn:finalize'
const APP_OPTION = 'totp:'
const WRONG_CODE: Rejection = Object.freeze({ rejected: 'credentials', retry: true })
const EXPIRED: Rejection = Object.freeze({ rejected: 'expired' })
const UNSUPPORTED_STEP: Rejection = Object.freeze({ rejected: 'unsupported-step' })
const DISABLED: Rejection = Object.freeze({ rejected: 'disabled' })
// GCP.SIGNIN-11, GCP.S-1g
const EXPIRED_CODES = new Set(['TOTP_CHALLENGE_TIMEOUT', 'INVALID_PENDING_TOKEN', 'INVALID_MFA_ENROLLMENT_ID'])
// GCP.SIGNIN-6, GCP.SIGNIN-11
const THROTTLED_CODES = new Set(['TOO_MANY_ATTEMPTS_TRY_LATER', 'QUOTA_EXCEEDED'])

interface EnrolledApp { mfaEnrollmentId: string, displayName: unknown }
/** The authenticator apps of a response, in its order (GCP.SIGNIN-4). */
function appsIn (body: JsonObject): EnrolledApp[]
/** GCP.SIGNIN-4 */
function challengeOf (body: JsonObject, apps: EnrolledApp[]): Challenge
/** The `sub` of a token, or `undefined` when it has none (GCP.SIGNIN-11). */
function subjectOf (idToken: unknown): string | undefined
```

- `create` builds `const password = passwordSignIn(signInWithPassword)` and returns `signIn: password.signIn`, a `respond` of its own, and `getIdentity`.
- `respond` sends an option that starts with `totp:` and goes on after it to `finalizeWithApp`, and every other one to `password.respond`, which throws for an unknown id.
- `finalizeWithApp` and the lookup after it each have their own 10-second limit.
- `QUOTA_EXCEEDED` is throttled at the code step only. At the password step it stays a provider failure (GCP.SIGNIN-7).
- `subjectOf` never throws. A token that is no string, has no second part, or no JSON object in it gives `undefined`.

`packages/core/genoa.config/production.ts` gets `apiKey: secret('GENOACMS_IDENTITY_API_KEY')`. A deploy
without that secret in Secret Manager breaks every sign-in there. The operator therefore creates it before
the config names it:

1. Create an API key restricted to the Identity Toolkit API, in the project `genoacms`.
2. Store it as the secret `GENOACMS_IDENTITY_API_KEY`.

### Contract test

- A user is created with `emailVerified: true`, signs in, and enrols through `v2/accounts/mfaEnrollment:start` and `:finalize` with its `idToken` and the project's web API key.
- The key is read with the runner's identity from `admin/v2/projects/<project>/config`, member `client.apiKey`. It is neither printed nor kept.
- The code is computed in the test, by RFC 6238 with SHA-1, 6 digits and 30 seconds.
- Google accepts each code once. A helper waits for a time step that no code of this user was taken from. It takes a code up to one step early, and no closer than 5 seconds to the limit, because clocks differ.
- The user is deleted with the others in `afterAll`. When the setup fails, it waits for every user it was creating, and then deletes them too.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/adapter-gcp/src/authentication/identity-platform/runtime.ts` | GCP.SIGNIN-4, GCP.SIGNIN-8, GCP.SIGNIN-11 |
| `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts` | Their unit tests |
| `packages/adapter-gcp/src/authentication/identity-platform/descriptor.ts` | The doc comment of `apiKey` |
| `packages/adapter-gcp/test/contract/authentication.test.ts` | The user with an app |
| `packages/adapter-gcp/test/contract/totp.ts` | New: the code of RFC 6238 and the wait for an unused one |
| `packages/adapter-gcp/README.md` | The results table, `apiKey`, and setting up second factors |
| `packages/core/genoa.config/production.ts` | `apiKey` |
| `packages/docs/src/routes/guide/config/examples/+page.md` | Second factors with Identity Platform |
| `.changeset/identity-platform-totp.md` | A minor for `adapter-gcp` |

## Tests

### `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts` (unit)

The first row replaces `GCP.SIGNIN-4: a pending second factor is a step the adapter does not support`. The tests that
recognize it by `mfaPendingCredential` alone, `null` included, stay: without `mfaInfo` the answer is
`unsupported-step`.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `GCP.SIGNIN-4: a user with only a phone gets an unsupported step` | `mfaInfo` with `phoneInfo` only, with an app whose `mfaEnrollmentId` is empty or no string, with one whose `totpInfo` is no object, an array included, and a `mfaInfo` that is no array | `respond` is called for `password` | `{ rejected: 'unsupported-step' }` for each |
| `GCP.SIGNIN-4: a user with apps gets one option for each` | `mfaInfo` with an app named `Phone`, a phone number, and an app without a name, and an API key | `respond` is called for `password` | Exactly the `Challenge` of GCP.SIGNIN-4: two options in that order, labelled `Phone` and `Authenticator app`, and the credential as the `state` |
| `GCP.SIGNIN-4, GCP.SIGNIN-7: an app without a usable pending credential is malformed` | An app, and a `mfaPendingCredential` of `null`, an empty string and a number | `respond` is called for `password` | It throws `authentication/provider-failed: 200 malformed response` |
| `GCP.SIGNIN-4: an app without an API key names the missing option` | An app, and no `apiKey` | `respond` is called for `password` | It throws exactly the message of GCP.SIGNIN-4 |
| `GCP.SIGNIN-11: the code goes to Google once, with the key and no token` | An API key and a tenant | `respond` is called for `totp:app-1` with a code and a `state` | One `POST` to the address of GCP.SIGNIN-11 with exactly its body and no `authorization`, then the lookup |
| `GCP.SIGNIN-11: the body has no tenant when none is configured` | An API key | `respond` is called for `totp:app-1` | The body has no member `tenantId` |
| `GCP.SIGNIN-11: the enrolment is everything after the first colon` | The option `totp:app:totp:1` | `respond` is called | The body's `mfaEnrollmentId` is `app:totp:1` |
| `GCP.SIGNIN-11, GCP.SIGNIN-10: the right code signs in the token's subject` | A `200` with an `idToken` for `uid-ada`, and a lookup that answers her account | `respond` is called | `{ subject: 'uid-ada', email: 'ada@example.com' }`, both from the lookup |
| `GCP.SIGNIN-11: an account that is gone after the code is disabled` | A right code, and a lookup without a user, with a disabled one and with one without an email | `respond` is called | `{ rejected: 'disabled' }` for each |
| `GCP.SIGNIN-11, GCP.SIGNIN-7: a failed lookup after the code is a provider failure` | A right code, and a lookup that answers `503` | `respond` is called | It throws `authentication/provider-failed: 503 …` |
| `GCP.SIGNIN-11: a wrong code and an empty one can be tried again` | `400 INVALID_CODE`, and an empty code | `respond` is called | `{ rejected: 'credentials', retry: true }` for both, and no call for the empty one |
| `GCP.SIGNIN-11: a sign-in Google has given up on is expired` | `400` with each of the three codes, bare and with text after ` : ` | `respond` is called | `{ rejected: 'expired' }` for each |
| `GCP.SIGNIN-11, GCP.SIGNIN-6: too many codes are throttled` | `400` with `QUOTA_EXCEEDED : Exceeded quota.` and with `TOO_MANY_ATTEMPTS_TRY_LATER` | `respond` is called | It throws `authentication/throttled` |
| `GCP.SIGNIN-6, GCP.SIGNIN-7: an exceeded quota at the password step is a provider failure` | `400 QUOTA_EXCEEDED : Exceeded quota.` | `respond` is called for `password` | It throws `authentication/provider-failed: 400 QUOTA_EXCEEDED : Exceeded quota.` |
| `GCP.SIGNIN-11, GCP.SIGNIN-7: a 200 without a usable token is malformed` | No `idToken`, a number, one part, a second part that is no JSON, `null` or an array, and a `sub` that is absent, empty or a number | `respond` is called | It throws `authentication/provider-failed: 200 malformed response` |
| `GCP.SIGNIN-11, GCP.SIGNIN-7: any other outcome is a provider failure, sent once` | `401` to `599`, the codes of GCP.SIGNIN-11 with a status other than `400` or with text after them that is not ` : `, `400 OPERATION_NOT_ALLOWED`, a network error and a timeout | `respond` is called | It throws as GCP.SIGNIN-7, and one call was made |
| `GCP.SIGNIN-11: without an API key no code is sent` | No `apiKey` | `respond` is called for `totp:app-1` | It throws the message of GCP.SIGNIN-4, and no call is made |
| `GCP.SIGNIN-11: an option the adapter did not offer throws` | — | `respond` is called for `sms:1` and for `totp:` | It throws `authentication/unknown-option: sms:1`, and `authentication/unknown-option: totp:`. No call is made |
| `GCP.SIGNIN-8: nothing of either response is kept or written` | Both steps with recognizable tokens and a recognizable credential, and every output captured | The user signs in | None of them is written or reachable from the adapter or the `Identity`. The credential is in the `state` and the body of the code call only |
| `GCP.SIGNIN-8: a sign-in that stops after the password writes nothing of the response` | A phone only, an app without an API key, and an app with a malformed credential, with recognizable tokens and every output captured | `respond` is called for `password` | Nothing is written, and no answer holds a token or the credential |

### `packages/adapter-gcp/test/contract/authentication.test.ts` (contract)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `GCP.SIGNIN-4, GCP.SIGNIN-11: a code from an app completes the sign-in` | A user with an app, enrolled for this run, and the adapter with the web API key | The password, a wrong code, an empty one and the right one are given | A `Challenge` with one option, `credentials` with `retry` twice, then the exact `Identity` |
| `GCP.SIGNIN-4: without an API key the user's sign-in names the missing option` | The same user, and the adapter without a key | The password is given | It throws the message of GCP.SIGNIN-4 |
| `GCP.SIGNIN-11: an account disabled after the password is refused` | A second user with an app, disabled between the steps | The right code is given | `{ rejected: 'disabled' }` |
| `GCP.SIGNIN-11: a pending credential Google does not know is expired` | The user's option, and the `state` `nonsense` | A code is given | `{ rejected: 'expired' }` |

The conformance suite in this file gets `severalSteps`, the first user, whose code comes from the helper. It runs
with the web API key, because a code needs one. This change lands with the code: the suite has no marker for
an expected failure.

## Steps

1. Baseline: the adapter's unit tests and the documentation checker.
2. Tests: the unit and contract tests above, by a session that has not seen the implementation. What fails today is marked `it.fails`.
3. The runtime: the challenge, then the code step.
4. Remove the markers. No assertion changes. Run the contract tests.
5. The README, the docs page and the changeset, each in a commit of its kind.
6. Stop until the operator confirms that the secret exists. Then commit the production config.
7. Make the architecture documents current: drop the markers and the History sentence of GCP.D-2's costs, name the test files, and regenerate the map. GCP.SIGNIN-4 gets the level `contract` and its test file.

## Verification

| Command | Expected |
| :-- | :-- |
| `pnpm --filter @genoacms/adapter-gcp run test` | Every unit test passes |
| `GENOACMS_TEST_GCP=1 GENOACMS_TEST_GCP_IDENTITY=1 pnpm --filter @genoacms/adapter-gcp exec vitest run test/contract/authentication.test.ts` | Every test passes against the real service, and no test user is left |
| `pnpm --filter @genoacms/adapter-gcp run build && pnpm run lint` | Passes |
| `node docs/tools/check-docs.mjs docs` | 0 errors |

By hand, once deployed: a user of `genoacms` with an app signs in to the production CMS.

A falsification audit covers every statement in `changes` before the RFC is `implemented`.
