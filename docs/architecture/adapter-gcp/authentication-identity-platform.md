---
type: architecture
title: GCP authentication: Identity Platform
codes: [AUTH]
verified: a830c48
---

# GCP authentication: Identity Platform

Part of the [GCP adapter architecture](README.md). Markers, IDs and test references as defined there.

RFC-0032 implemented this document from Google's reference documentation, and GS1 confirms it
afterwards (GU11).

## Design

### Role

`@genoacms/adapter-gcp/authentication/identity-platform` authenticates CMS users against Identity Platform on GCP,
so that GenoaCMS stores no password material there (GU1). It is one of two
authentication adapters on GCP; the other is the Firestore identity store
([`authentication-firestore.md`](authentication-firestore.md), GU9). Authorization stays
core's: a subject that signs in is admitted only if the authorization data knows it.

**New** (RFC-0080): the code from an authenticator app. AUTH-4, AUTH-8 and AUTH-11 below state the target. Until
RFC-0080 lands, AUTH-4 answers every second factor alike: with `second-factor-required` today, and with
`unsupported-step` once RFC-0079 lands.

### Decisions

**GD2. Identity Platform authenticates (GU1).** AUTH-1 to AUTH-11.
*Why:* on GCP the provider already offers hashing, breach-safe storage, disabling, password reset
and email-enumeration protection. GenoaCMS does not own any of it, and the contract maps directly: the password step onto
`signInWithPassword`, the code step onto `mfaSignIn:finalize` (GD17), `getIdentity` onto `accounts:lookup`.
*Cost:* users are managed outside the CMS, which is one more console for operators. A user
disabled or deleted in Identity Platform is signed out at the next refresh of their session
(`contracts/authentication.md` CD2), not at once; the immediate revocation is removing the user's role
assignments, which authorization resolves per request. One more
GCP service to enable and pay for above its free tier. Each sign-in is a network call to Google: when
Identity Platform is unavailable nobody can sign in, and a session whose access token expires cannot
refresh until it is back. It serves GCP
only; the other stacks keep the array adapter until a self-owned identity store exists for them
([`identities.md`](../identities.md)). Users moved from here into a self-owned store keep their
subjects but not their passwords, because Identity Platform's password hashes are not in the shared
format (`identities.md` ID1). Further costs, which RFC-0032 accepted:
- every sign-in comes from the function's address, so the provider's abuse protection may refuse correct sign-ins for everybody, or never trip on a slow attack spread over many accounts (GS1c; `contracts/authentication.md` CF1, CQ1);
- an email changed in Identity Platform stays stale in the CMS and its access token until the next sign-in; authorization is unaffected, because `localId` stays;
- a user whose only second factor is a phone number cannot sign in, and is told that the account needs a step GenoaCMS does not support (AUTH-4, GD17). *History.* Until the RFC of GU17 lands, this holds for every second factor, and the user sees a rejected credential;
- switching reCAPTCHA password protection to enforce mode, for another app of the project, breaks every CMS sign-in at once (AUTH-7);
- without `tenantId`, users of the project's pool from other applications can sign in if their UID has role assignments; authorization bounds the exposure;
- the seed administrator's subject becomes an Identity Platform UID, so switching core's production config without updating `authorization.ts` leaves nobody able to sign in.

**GD17. A code from an authenticator app completes the sign-in, a code by SMS does not (GU17).** **New**
(RFC-0080). AUTH-4, AUTH-11. The adapter turns each authenticator app the user has enrolled into an option
of a challenge, and hands the code to Google:

```mermaid
sequenceDiagram
  participant C as Core
  participant A as Adapter
  participant G as Identity Platform
  C->>A: respond: password
  A->>G: accounts:signInWithPassword (AUTH-2)
  G-->>A: 200, mfaPendingCredential and mfaInfo
  A-->>C: a Challenge, one option per app, the pending credential as its state (AUTH-4)
  C->>A: respond: the code, with the state
  A->>G: accounts/mfaSignIn:finalize (AUTH-11)
  G-->>A: 200, idToken
  A->>G: accounts:lookup of the token's subject (AUTH-10)
  G-->>A: the account, not disabled
  A-->>C: the Identity (AUTH-11)
```

*Why:* Google decides who has a second factor and checks it, so the adapter only passes it on
(`contracts/authentication.md` CU26). An app needs one call to complete. The lookup after it is there because
Google completes the sign-in of an account disabled between the two steps (GS1g). An SMS needs a reCAPTCHA token first, which
Google's script makes in the browser. Core would have to load that script on its sign-in page for
one provider.
*Cost:* the option `apiKey` becomes necessary where users have a second factor: Google accepts the
runtime identity for the password step and refuses it for the code (GS1g). Users enrol in another application of the project, because the CMS manages no users. Google gives a user about
five minutes for the code, half of what core allows (AUTHN-16), and then the sign-in starts again (GS1g). A person
who loses the app is helped in Google's console, not in the CMS. A project whose users have only SMS
cannot require a second factor for the CMS.

**Firebase Authentication or Identity Platform (GU10).** Identity Platform is Firebase Authentication
upgraded: one service, one user pool, one API (`identitytoolkit.googleapis.com`). The adapter calls
the same endpoints either way, so it has no option to choose between them. A project with Firebase
Authentication needs no upgrade; only `tenantId` and second factors do, because both exist only in
Identity Platform. The upgrade also moves the project to Identity Platform's pricing per monthly active user,
and Google documents no way back.

What the operator sets up, once per project (not automated):
- enable Firebase Authentication, or Identity Platform, with the email/password provider;
- a first user, created in the console. Its UID goes into `authorization.ts` `assignments`, and that is the seed administrator;
- for second factors, the upgrade to Identity Platform, and TOTP enabled through the Admin SDK or the REST API (`PATCH …/admin/v2/projects/<project>/config?updateMask=mfa`). An operator **SHOULD** set `adjacentIntervals` to 1: Google's default of 5 accepts 11 codes at any moment. The adapter needs `apiKey` for the code (AUTH-11), and users a verified email to enrol;
- reCAPTCHA password protection off or in audit mode. In enforce mode, a server call without `captchaResponse` is refused;
- per GS1a, either an IAM grant on the runtime identity that permits `signInWithPassword` (README, IAM), or an API key restricted to the Identity Toolkit API and stored with `secret()`, for example `secret('GENOACMS_IDENTITY_API_KEY')`.

### Findings

| # | Finding | State |
| :-- | :-- | :-- |
| GF32 | **A `200` without a usable body is read as a success** (GS11). The runtime reads a body that is not JSON, or that fails mid-read, as `{}`, and builds the identity with `String()`. So `authenticate` returns `{ subject: 'undefined', email: 'undefined' }` for an HTML body, an empty object, or a timeout that fires after the headers, which AUTH-2 says fails as AUTH-7, and the identity breaks AUTHN-1. `getIdentity` returns `null` for the same bodies, so an outage ends the session (AUTHN-3, AUTHN-7). A lookup entry without `localId` returns `{ subject: 'undefined', email }`. AUTH-3 and AUTH-10 do not say what a `200` without `localId` or `email` means. The ADC token fetch is outside AUTH-2's 10-second limit, which covers only the Identity Toolkit call. | fixed, RFC-0032 |
| GF33 | **The AUTH tests miss parts of their statements** (GS11). They pass when: other unknown option keys or a `null` `tenantId` are accepted, or the export or the `AuthenticationAdapters` key is renamed (AUTH-1); the timeout signal is created but not passed, the lookup has no limit, a network error or `5xx` is retried, or `content-type` is dropped (AUTH-2, AUTH-10); the email comes from the request rather than the response (AUTH-3); a second factor is keyed on `mfaInfo` (AUTH-4); the code is split on a space or on `:`, matched by prefix, or `OPERATION_NOT_ALLOWED` or any `INVALID_` code reads as `credentials` (AUTH-5, AUTH-7); the message is `undefined`, has text appended, or lacks the `authentication/` prefix, since `toThrow` matches substrings (AUTH-7); a token is returned as a non-enumerable property, written to `process.stderr` or `console.dir` (AUTH-8); `management` is on the prototype (AUTH-9); a lookup `400`, `404`, network or ADC failure returns `null` (AUTH-10). The contract tests catch three of these. | fixed, RFC-0032 |
| GF34 | *History.* **The AUTH tests miss parts of their statements** (GS13). They pass when: a lookup `500` returns `null`, because the test pins `503` (AUTH-10); a `500` or `502` is sent again, because the tests that count requests use `503` and a network error (AUTH-2, AUTH-10); the tenant is dropped from `authenticate` when an API key is set, or from `getIdentity` when none is, because each configuration is tested on one method only (AUTH-2, AUTH-10); the password is trimmed before it is sent (AUTH-2); a `429` is read as throttled (AUTH-6). AUTH-8's "never stored" has no observable test. | fixed, RFC-0062 (`4dcc3bbc`) |

### History

*History.* On 2026-12-22 `genoacms` was upgraded from Firebase Authentication to Identity Platform, through
`identityPlatform:initializeAuth` (GU17). Its configuration was compared before and after: only `subtype`
changed, from `FIREBASE_AUTH` to `IDENTITY_PLATFORM`. On 2026-12-23 TOTP was enabled there, with
`adjacentIntervals` 1, for GS1g.

*History.* Until 2026-10-04, core's production config authenticated with
`@genoacms/authentication-adapter-array` and a JSON secret, `GENOACMS_ADMIN_CREDENTIALS`, in Secret
Manager. RFC-0032 added this adapter (`51475a5`), and its contract tests run in CI since `e97641d`.
GS11 found that a `200` without a usable body was read as a success (GF32), and RFC-0032 was
amended to fix it (`f9f652b`) before it was marked implemented.

### Verification

**Established from Google's reference documentation, not by experiment:**
- `signInWithPassword` accepts an API key, **or** the OAuth scopes `identitytoolkit` or `cloud-platform`;
- the response carries `localId`, `email`, `idToken`, `refreshToken`, and `mfaPendingCredential` when a second factor is required;
- a code from an authenticator app is completed by `accounts/mfaSignIn:finalize` alone, with the pending credential, the enrolment's ID and the code; `accounts/mfaSignIn:start` is for SMS only (read 2026-12-23, also in Firebase's web SDK, `packages/auth/src/api/authentication/mfa.ts`);
- the finalizing response carries `idToken` and `refreshToken`, and neither `localId` nor `email`;
- with email-enumeration protection, the default for projects created from 2023-09-15, an unknown email and a wrong password both answer `INVALID_LOGIN_CREDENTIALS`.

**GS1, for GD2: partly run, by the contract tests.** Since `e97641d`, CI runs them on every push to
`main` against `genoacms`'s Firebase Authentication, as the CI identity with `roles/firebaseauth.admin`,
and no API key. They established, for GS1a, that such a call signs a user in; for GS1b, that a wrong
password, an unknown email and a disabled user with the correct password are refused with a code
AUTH-5 maps to `credentials`, and that an invalid API key answers `400`; for GS1f, that
`accounts:lookup` answers for an existing, a disabled and an unknown UID. Since 2026-10-04, core's
production signs in through this adapter on plain Firebase Authentication, as the runtime identity
with no API key (GS1a). Not yet established: the
narrowest permission for GS1a and GS1f, a disabled user with a wrong password and a user with MFA
enrolled (GS1b), GS1c, GS1d and GS1e. *History.* Until 2026-10-02 the GD2 RFC was to be written
only after GS1 passed; since GU11, RFC-0032 is written from Google's reference documentation, and a
GS1 result that contradicts a statement reopens it through a new RFC (discovery rule).

| Case | Assumption to verify |
| :-- | :-- |
| GS1a | A call with the runtime identity (ADC, `identitytoolkit` scope) and **no** API key signs a user in, and which IAM permission it needs. Decides whether `apiKey` stays optional. |
| GS1b | The outcomes of AUTH-3 to AUTH-7, for: a wrong password, an unknown email, a disabled user with a wrong and with a correct password, a user with MFA enrolled. Decides AUTH-5's mapping of `USER_DISABLED`. |
| GS1c | Repeated wrong passwords from one server address: after how many does `TOO_MANY_ATTEMPTS_TRY_LATER` appear, and does it then block **other** users' correct sign-ins from the same address? That measures the shared-client risk (`contracts/authentication.md` CF1). |
| GS1d | `localId` format and length, so the account screen's subject field and `authorization.ts` accept it. |
| GS1e | reCAPTCHA password protection in audit mode accepts a server call without `captchaResponse`, and enforce mode refuses it with a distinguishable error. |
| GS1g | Run 2026-12-23, below. A user with TOTP: what the code step accepts and refuses, and with which codes. Decides AUTH-4 and AUTH-11. |
| GS1f | `accounts:lookup` by `localId` with the runtime identity (ADC) answers for an existing, a disabled and an unknown UID, and which IAM permission it needs (AUTH-10). |

The results of GS1g, 2026-12-23. It ran against `genoacms` with users created for it and deleted after.
Accounts were managed and passwords sent with an operator's OAuth token.

| Asked | Answered |
| :-- | :-- |
| the password of a user with an app | `200` with `localId`, `email`, `mfaPendingCredential` (183 characters) and `mfaInfo`, whose entry has `mfaEnrollmentId`, `displayName`, `enrolledAt` and `totpInfo: {}` |
| the code, with an OAuth token and no API key | `401`, a missing credential; with the API key alone, it works. Enrolling needs the key too |
| a wrong code, one too short, one with letters, one five periods old | `400 INVALID_CODE` |
| an empty code | `400`, `Request contains an invalid argument.` |
| the right code after wrong ones, with the same pending credential | `200` with `idToken` and `refreshToken` only; the token's `sub` is the `localId` |
| a code already used, in the same sign-in or a new one | `400 INVALID_CODE` |
| an unknown enrolment | `400 INVALID_MFA_ENROLLMENT_ID` |
| a malformed pending credential | `400 INVALID_PENDING_TOKEN` |
| about 7 wrong codes in a row, across sign-ins | `400 QUOTA_EXCEEDED : Exceeded quota.`, for the right code too. It ended within 15 seconds, and another user was not affected |
| the right code, the account disabled after the password | `200`, as if it were enabled |
| the right code, some minutes after the password | `200` up to 299 seconds; at 329 seconds and at 10 minutes `400 TOTP_CHALLENGE_TIMEOUT : TOTP challenge timeout, provide first factor again.` |

Firebase's web SDK names other codes for an unknown enrolment and a bad pending credential (`MFA_ENROLLMENT_NOT_FOUND`,
`INVALID_MFA_PENDING_CREDENTIAL`); the service did not answer them here.

## Specification

### Descriptor

#### AUTH-1 · Descriptor

Specifier `@genoacms/adapter-gcp/authentication/identity-platform`, kind `authentication`. Runtime specifier `@genoacms/adapter-gcp/authentication/identity-platform/runtime`. Options: `projectId: string` (required, COM-3); `tenantId?: string`, an Identity Platform tenant, omitted for the project's own user pool; `apiKey?: Secret<string>`, decoded as a string; `credentials?: Secret<ServiceAccount>`, decoded as JSON, only for running outside GCP. A present `tenantId` that is not a non-empty string yields `tenantId must be a non-empty string`. Other keys are refused (COM-2). `apiKey` is optional, and needed to complete a second factor (AUTH-11).

- Test: `packages/adapter-gcp/src/authentication/identity-platform/descriptor.test.ts`
- Level: unit

#### AUTH-9 · No management capability

The runtime offers no `management` (`identities.md` IDM-1). Users are managed in Identity Platform.

- Test: `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts`
- Level: unit

### Runtime

#### AUTH-2 · One sign-in call

The first screen is that of `passwordSignIn` (`contracts/authentication.md` AUTHN-14). For its option
`password`, `respond` makes one call: `POST https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword` with the JSON body `{ email, password, returnSecureToken: true }`, plus `tenantId` when configured. With `apiKey`, it is sent as the `key` query parameter. Without it, the call carries an ADC access token with the `https://www.googleapis.com/auth/identitytoolkit` scope. The JSON body is sent with `content-type: application/json`. The Identity Toolkit request is never retried; the ADC token request may be retried inside `google-auth-library`, within the 10 seconds. The call, from obtaining the ADC token to reading the whole response, is abandoned after 10 seconds and fails as AUTH-7.

- Test: `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts`, `packages/adapter-gcp/test/contract/authentication.test.ts`
- Level: unit, contract

#### AUTH-3 · Success

A `200` whose body is a JSON object without `mfaPendingCredential`, with `localId` and `email` non-empty strings, returns `{ subject: localId, email }` from the response, not from the request. A `200` whose body is not a JSON object, or lacks either string, is not a sign-in: it fails as AUTH-7 with the message `malformed response`.

- Test: `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts`, `packages/adapter-gcp/test/contract/authentication.test.ts`
- Level: unit, contract

#### AUTH-4 · Second factor required

A `200` whose body holds `mfaPendingCredential`, whatever its value, `null` included, is not a sign-in yet. An
**app** is an entry of its `mfaInfo` with an object `totpInfo` and a non-empty string `mfaEnrollmentId`.

| `mfaInfo` | `mfaPendingCredential` | Answer |
| :-- | :-- | :-- |
| holds at least one app | a non-empty string | a `Challenge` |
| holds at least one app | anything else | fails as AUTH-7 with the message `malformed response` |
| holds none, or is absent | any | `{ rejected: 'unsupported-step' }` |

Without the option `apiKey`, a user with an app gets no challenge, because the code could not be completed
(AUTH-11): `respond` throws `authentication/missing-api-key: a second factor needs the option apiKey`.

The challenge's `state` is the `mfaPendingCredential`. It has one option for each app, in the order of
`mfaInfo`:

```ts
{
  id: `totp:${mfaEnrollmentId}`,
  label: displayName,            // 'Authenticator app' when not a non-empty string
  step: { kind: 'form', fields: [{ name: 'code', label: 'Code from the app', type: 'code' }] }
}
```

- Test: `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts`
- Level: unit (wanted contract: the test with an enrolled user comes with the RFC of GU17)

#### AUTH-5 · Rejected credentials

A `400` response's **error code** is its `error.message`, up to the first ` : ` when there is one (`TOO_MANY_ATTEMPTS_TRY_LATER : Access to this account …` has the code `TOO_MANY_ATTEMPTS_TRY_LATER`). The codes `INVALID_LOGIN_CREDENTIALS`, `EMAIL_NOT_FOUND`, `INVALID_PASSWORD`, `INVALID_EMAIL`, `MISSING_PASSWORD` and `USER_DISABLED` return `{ rejected: 'credentials' }`. `USER_DISABLED` returns `credentials` rather than `disabled` because it is not known whether Identity Platform reports it only for a correct password (AUTHN-2); GS1b settles that.

- Test: `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts`, `packages/adapter-gcp/test/contract/authentication.test.ts`
- Level: unit, contract

#### AUTH-6 · Throttled

`400` with the error code `TOO_MANY_ATTEMPTS_TRY_LATER` throws `authentication/throttled`.

- Test: `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts`
- Level: unit

#### AUTH-7 · Provider failure

Any other outcome (network error, timeout, `403`, `5xx`, an invalid key, reCAPTCHA required, an ADC token that cannot be obtained) throws `authentication/provider-failed: <status> <message>`, so an outage is not reported as a wrong password. `<status>` is the HTTP status, or `network` when no response arrived or its body could not be read in full; `<message>` is the response's `error.message`, empty when the response has none, or the error's message. The message ends there. A `400` whose error code (AUTH-5) is neither one of AUTH-5's nor AUTH-6's, `OPERATION_NOT_ALLOWED` for example, is a provider failure.

- Test: `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts`, `packages/adapter-gcp/test/contract/authentication.test.ts`
- Level: unit, contract

#### AUTH-8 · Tokens are discarded

The `idToken` and `refreshToken` of either response (AUTH-2, AUTH-11) are discarded: never returned (the
returned `Identity` carries only `subject` and `email`), never logged, never stored on the adapter
instance, and never sent on subsequent calls. Only AUTH-11 reads an `idToken`, for its `sub`.
The `mfaPendingCredential` leaves the adapter only as the `state` of a challenge.

- Test: `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts`
- Level: unit

#### AUTH-11 · The code from an app

For an option `totp:<mfaEnrollmentId>` whose id is not empty, `respond` makes one call: `POST
https://identitytoolkit.googleapis.com/v2/accounts/mfaSignIn:finalize` with this JSON body, `tenantId`
only when configured:

```ts
{
  mfaPendingCredential: state,
  mfaEnrollmentId,
  totpVerificationInfo: { verificationCode: values.code },
  tenantId
}
```

The call carries `apiKey` as the `key` query parameter and no access token. Without the option `apiKey`, no
call is made and `respond` throws as AUTH-4 does. AUTH-2's content type, 10-second limit and "never retried" apply.

| Response | Answer |
| :-- | :-- |
| none: the code is empty, and no call is made | `{ rejected: 'credentials', retry: true }` |
| `200` with an `idToken` whose payload has a non-empty string `sub` | what AUTH-10 answers for `sub`, or `{ rejected: 'disabled' }` where that is `null` |
| any other `200` | fails as AUTH-7 with the message `malformed response` |
| `400` with `INVALID_CODE` | `{ rejected: 'credentials', retry: true }` |
| `400` with `TOTP_CHALLENGE_TIMEOUT`, `INVALID_PENDING_TOKEN` or `INVALID_MFA_ENROLLMENT_ID` | `{ rejected: 'expired' }` |
| `400` with `QUOTA_EXCEEDED` or `TOO_MANY_ATTEMPTS_TRY_LATER` | throws as AUTH-6 |
| any other outcome | throws as AUTH-7 |

Error codes are read as AUTH-5 reads them. The payload is the second part of the token, base64url-encoded
JSON. Its signature is not checked, because the token comes straight from Google over TLS (OpenID
Connect Core 1.0 §3.1.3.7). Any option that is neither this nor `password` throws
`authentication/unknown-option: <id>`.

- Test: none yet
- Level: unit, contract
- State: new (RFC-0080)

#### AUTH-10 · getIdentity

`getIdentity(subject)` makes one call: `POST https://identitytoolkit.googleapis.com/v1/accounts:lookup` with the JSON body `{ localId: [subject], targetProjectId: projectId }`, plus `tenantId` when configured, carrying an ADC access token with the `https://www.googleapis.com/auth/identitytoolkit` scope. A `200` whose body is a JSON object is read by its first `users` entry. An entry with a non-empty string `localId`, `disabled` not `true` and a string `email` returns `{ subject: localId, email }` from it. An absent `users`, an empty `users`, a disabled entry, or one without an email returns `null`. A `200` whose body is not a JSON object, whose `users` is present but not an array (`null` included), or whose first entry lacks a non-empty string `localId`, disabled or not, fails as AUTH-7 with the message `malformed response`. AUTH-2's content type, its 10-second limit and its "never retried" apply. Any other outcome, a `400`, `404` or `5xx` included, throws as AUTH-7: a failed lookup never returns `null`, so an outage does not end a session (`contracts/authentication.md` AUTHN-3). The permission it needs is decided by GS1f.

- Test: `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts`, `packages/adapter-gcp/test/contract/authentication.test.ts`
- Level: unit, contract
