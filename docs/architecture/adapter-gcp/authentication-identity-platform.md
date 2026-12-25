---
type: architecture
title: GCP authentication: Identity Platform
codes: [SIGNIN]
verified: 3f7aabb5
---

# GCP authentication: Identity Platform

Part of the [GCP adapter architecture](README.md). Markers, IDs and test references as defined there.

RFC-0032 implemented this document from Google's reference documentation, and S-1 confirms it
afterwards (U-11).

## Overview

`@genoacms/adapter-gcp/authentication/identity-platform` authenticates CMS users against Identity Platform on GCP,
so that GenoaCMS stores no password material there (U-1). It is one of two
authentication adapters on GCP; the other is the Firestore identity store
([`authentication-firestore.md`](authentication-firestore.md), U-9). Authorization stays
core's: a subject that signs in is admitted only if the authorization data knows it.

### Open findings

None.

## Specification

### Descriptor

#### GCP.SIGNIN-1 · Descriptor

Specifier `@genoacms/adapter-gcp/authentication/identity-platform`, kind `authentication`. Runtime specifier `@genoacms/adapter-gcp/authentication/identity-platform/runtime`. Options: `projectId: string` (required, SHARED-3); `tenantId?: string`, an Identity Platform tenant, omitted for the project's own user pool; `apiKey?: Secret<string>`, decoded as a string; `credentials?: Secret<ServiceAccount>`, decoded as JSON, only for running outside GCP. A present `tenantId` that is not a non-empty string yields `tenantId must be a non-empty string`. Other keys are refused (SHARED-2). `apiKey` is optional, and needed to complete a second factor (SIGNIN-11).

- Test: `packages/adapter-gcp/src/authentication/identity-platform/descriptor.test.ts`
- Level: unit

#### GCP.SIGNIN-9 · No management capability

The runtime offers no `management` (`identities.md` IDM-1). Users are managed in Identity Platform.

- Test: `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts`
- Level: unit

### Runtime

#### GCP.SIGNIN-2 · One sign-in call

The first screen is that of `passwordSignIn` (`contracts/authentication.md` CONTRACT.SIGNIN-14). For its option
`password`, `respond` makes one call: `POST https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword` with the JSON body `{ email, password, returnSecureToken: true }`, plus `tenantId` when configured. With `apiKey`, it is sent as the `key` query parameter. Without it, the call carries an ADC access token with the `https://www.googleapis.com/auth/identitytoolkit` scope. The JSON body is sent with `content-type: application/json`. The Identity Toolkit request is never retried; the ADC token request may be retried inside `google-auth-library`, within the 10 seconds. The call, from obtaining the ADC token to reading the whole response, is abandoned after 10 seconds and fails as SIGNIN-7.

- Test: `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts`, `packages/adapter-gcp/test/contract/authentication.test.ts`
- Level: unit, contract

#### GCP.SIGNIN-3 · Success

A `200` whose body is a JSON object without `mfaPendingCredential`, with `localId` and `email` non-empty strings, returns `{ subject: localId, email }` from the response, not from the request. A `200` whose body is not a JSON object, or lacks either string, is not a sign-in: it fails as SIGNIN-7 with the message `malformed response`.

- Test: `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts`, `packages/adapter-gcp/test/contract/authentication.test.ts`
- Level: unit, contract

#### GCP.SIGNIN-4 · Second factor required

A `200` whose body holds `mfaPendingCredential`, whatever its value, `null` included, is not a sign-in yet. An
**app** is an entry of its `mfaInfo` with an object `totpInfo` and a non-empty string `mfaEnrollmentId`.

| `mfaInfo` | `mfaPendingCredential` | Answer |
| :-- | :-- | :-- |
| holds at least one app | a non-empty string | a `Challenge` |
| holds at least one app | anything else | fails as SIGNIN-7 with the message `malformed response` |
| holds none, or is absent | any | `{ rejected: 'unsupported-step' }` |

Without the option `apiKey`, a user with an app gets no challenge, because the code could not be completed
(SIGNIN-11): `respond` throws `authentication/missing-api-key: a second factor needs the option apiKey`.

The challenge's `state` is the `mfaPendingCredential`. It has one option for each app, in the order of
`mfaInfo`:

```ts
{
  id: `totp:${mfaEnrollmentId}`,
  label: displayName,            // 'Authenticator app' when not a non-empty string
  step: { kind: 'form', fields: [{ name: 'code', label: 'Code from the app', type: 'code' }] }
}
```

- Test: `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts`, `packages/adapter-gcp/test/contract/authentication.test.ts`
- Level: unit, contract

#### GCP.SIGNIN-5 · Rejected credentials

A `400` response's **error code** is its `error.message`, up to the first ` : ` when there is one (`TOO_MANY_ATTEMPTS_TRY_LATER : Access to this account …` has the code `TOO_MANY_ATTEMPTS_TRY_LATER`). The codes `INVALID_LOGIN_CREDENTIALS`, `EMAIL_NOT_FOUND`, `INVALID_PASSWORD`, `INVALID_EMAIL`, `MISSING_PASSWORD` and `USER_DISABLED` return `{ rejected: 'credentials' }`. `USER_DISABLED` returns `credentials` rather than `disabled` because it is not known whether Identity Platform reports it only for a correct password (CONTRACT.SIGNIN-2); S-1b settles that.

- Test: `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts`, `packages/adapter-gcp/test/contract/authentication.test.ts`
- Level: unit, contract

#### GCP.SIGNIN-6 · Throttled

`400` with the error code `TOO_MANY_ATTEMPTS_TRY_LATER` throws `authentication/throttled`.

- Test: `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts`
- Level: unit

#### GCP.SIGNIN-7 · Provider failure

Any other outcome (network error, timeout, `403`, `5xx`, an invalid key, reCAPTCHA required, an ADC token that cannot be obtained) throws `authentication/provider-failed: <status> <message>`, so an outage is not reported as a wrong password. `<status>` is the HTTP status, or `network` when no response arrived or its body could not be read in full; `<message>` is the response's `error.message`, empty when the response has none, or the error's message. The message ends there. A `400` whose error code (SIGNIN-5) is neither one of SIGNIN-5's nor SIGNIN-6's, `OPERATION_NOT_ALLOWED` for example, is a provider failure.

- Test: `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts`, `packages/adapter-gcp/test/contract/authentication.test.ts`
- Level: unit, contract

#### GCP.SIGNIN-8 · Tokens are discarded

The `idToken` and `refreshToken` of either response (SIGNIN-2, SIGNIN-11) are discarded: never returned (the
returned `Identity` carries only `subject` and `email`), never logged, never stored on the adapter
instance, and never sent on subsequent calls. Only SIGNIN-11 reads an `idToken`, for its `sub`.
The `mfaPendingCredential` leaves the adapter only as the `state` of a challenge.

- Test: `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts`
- Level: unit

#### GCP.SIGNIN-11 · The code from an app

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
call is made and `respond` throws as SIGNIN-4 does. SIGNIN-2's content type, 10-second limit and "never retried" apply.

| Response | Answer |
| :-- | :-- |
| none: the code is empty, and no call is made | `{ rejected: 'credentials', retry: true }` |
| `200` with an `idToken` whose payload has a non-empty string `sub` | what SIGNIN-10 answers for `sub`, or `{ rejected: 'disabled' }` where that is `null` |
| any other `200` | fails as SIGNIN-7 with the message `malformed response` |
| `400` with `INVALID_CODE` | `{ rejected: 'credentials', retry: true }` |
| `400` with `TOTP_CHALLENGE_TIMEOUT`, `INVALID_PENDING_TOKEN` or `INVALID_MFA_ENROLLMENT_ID` | `{ rejected: 'expired' }` |
| `400` with `QUOTA_EXCEEDED` or `TOO_MANY_ATTEMPTS_TRY_LATER` | throws as SIGNIN-6 |
| any other outcome | throws as SIGNIN-7 |

Error codes are read as SIGNIN-5 reads them. The payload is the second part of the token, base64url-encoded
JSON. Its signature is not checked, because the token comes straight from Google over TLS (OpenID
Connect Core 1.0 §3.1.3.7). Any option that is neither this nor `password` throws
`authentication/unknown-option: <id>`.

- Test: `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts`, `packages/adapter-gcp/test/contract/authentication.test.ts`
- Level: unit, contract

#### GCP.SIGNIN-10 · getIdentity

`getIdentity(subject)` makes one call: `POST https://identitytoolkit.googleapis.com/v1/accounts:lookup` with the JSON body `{ localId: [subject], targetProjectId: projectId }`, plus `tenantId` when configured, carrying an ADC access token with the `https://www.googleapis.com/auth/identitytoolkit` scope. A `200` whose body is a JSON object is read by its first `users` entry. An entry with a non-empty string `localId`, `disabled` not `true` and a string `email` returns `{ subject: localId, email }` from it. An absent `users`, an empty `users`, a disabled entry, or one without an email returns `null`. A `200` whose body is not a JSON object, whose `users` is present but not an array (`null` included), or whose first entry lacks a non-empty string `localId`, disabled or not, fails as SIGNIN-7 with the message `malformed response`. SIGNIN-2's content type, its 10-second limit and its "never retried" apply. Any other outcome, a `400`, `404` or `5xx` included, throws as SIGNIN-7: a failed lookup never returns `null`, so an outage does not end a session (`contracts/authentication.md` CONTRACT.SIGNIN-3). The permission it needs is decided by S-1f.

- Test: `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts`, `packages/adapter-gcp/test/contract/authentication.test.ts`
- Level: unit, contract

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-2 | Identity Platform authenticates | SIGNIN-1, SIGNIN-2, SIGNIN-3, SIGNIN-4, SIGNIN-5, SIGNIN-6, SIGNIN-7, SIGNIN-8, SIGNIN-9, SIGNIN-10, SIGNIN-11 | [why](authentication-identity-platform.background.md#d-2) |
| D-17 | A code from an authenticator app completes the sign-in, a code by SMS does not | SIGNIN-4, SIGNIN-11 | [why](authentication-identity-platform.background.md#d-17) |
| D-18 | Firebase Authentication or Identity Platform | SIGNIN-11 | [why](authentication-identity-platform.background.md#d-18) |
