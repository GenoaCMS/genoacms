---
type: background
---

# GCP authentication: Identity Platform: background

Why [`authentication-identity-platform.md`](authentication-identity-platform.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-2

**Identity Platform authenticates (U-1).** SIGNIN-1 to SIGNIN-11.
*Why:* on GCP the provider already offers hashing, breach-safe storage, disabling, password reset
and email-enumeration protection. GenoaCMS does not own any of it, and the contract maps directly: the password step onto
`signInWithPassword`, the code step onto `mfaSignIn:finalize` (D-17), `getIdentity` onto `accounts:lookup`.
*Cost:* users are managed outside the CMS, which is one more console for operators. A user
disabled or deleted in Identity Platform is signed out at the next refresh of their session
(`contracts/authentication.md` CONTRACT.D-2), not at once; the immediate revocation is removing the user's role
assignments, which authorization resolves per request. One more
GCP service to enable and pay for above its free tier. Each sign-in is a network call to Google: when
Identity Platform is unavailable nobody can sign in, and a session whose access token expires cannot
refresh until it is back. It serves GCP
only; the other stacks keep the array adapter until a self-owned identity store exists for them
([`identities.md`](../identities.md)). Users moved from here into a self-owned store keep their
subjects but not their passwords, because Identity Platform's password hashes are not in the shared
format (`identities.md` IDENTITY.D-1). Further costs, which RFC-0032 accepted:
- every sign-in comes from the function's address, so the provider's abuse protection may refuse correct sign-ins for everybody, or never trip on a slow attack spread over many accounts (S-1c; `contracts/authentication.md` CONTRACT.F-1, CONTRACT.Q-1);
- an email changed in Identity Platform stays stale in the CMS and its access token until the next sign-in; authorization is unaffected, because `localId` stays;
- a user whose only second factor is a phone number cannot sign in, and is told that the account needs a step GenoaCMS does not support (SIGNIN-4, D-17). *History.* Until RFC-0080, this held for every second factor, and before RFC-0079 the user saw a rejected credential;
- switching reCAPTCHA password protection to enforce mode, for another app of the project, breaks every CMS sign-in at once (SIGNIN-7);
- without `tenantId`, users of the project's pool from other applications can sign in if their UID has role assignments; authorization bounds the exposure;
- the seed administrator's subject becomes an Identity Platform UID, so switching core's production config without updating `authorization.ts` leaves nobody able to sign in.

### D-17

**A code from an authenticator app completes the sign-in, a code by SMS does not (U-17).**
SIGNIN-4, SIGNIN-11. The adapter turns each authenticator app the user has enrolled into an option
of a challenge, and hands the code to Google:

```mermaid
sequenceDiagram
  participant C as Core
  participant A as Adapter
  participant G as Identity Platform
  C->>A: respond: password
  A->>G: accounts:signInWithPassword (SIGNIN-2)
  G-->>A: 200, mfaPendingCredential and mfaInfo
  A-->>C: a Challenge, one option per app, the pending credential as its state (SIGNIN-4)
  C->>A: respond: the code, with the state
  A->>G: accounts/mfaSignIn:finalize (SIGNIN-11)
  G-->>A: 200, idToken
  A->>G: accounts:lookup of the token's subject (SIGNIN-10)
  G-->>A: the account, not disabled
  A-->>C: the Identity (SIGNIN-11)
```

*Why:* Google decides who has a second factor and checks it, so the adapter only passes it on
(`contracts/authentication.md` CONTRACT.U-26). An app needs one call to complete. The lookup after it is there because
Google completes the sign-in of an account disabled between the two steps (S-1g). An SMS needs a reCAPTCHA token first, which
Google's script makes in the browser. Core would have to load that script on its sign-in page for
one provider.
*Cost:* the option `apiKey` becomes necessary where users have a second factor: Google accepts the
runtime identity for the password step and refuses it for the code (S-1g). Users enrol in another application of the project, because the CMS manages no users. Google gives a user about
five minutes for the code, half of what core allows (CONTRACT.SIGNIN-16), and then the sign-in starts again (S-1g). A person
who loses the app is helped in Google's console, not in the CMS. A project whose users have only SMS
cannot require a second factor for the CMS.

### D-18

**Firebase Authentication or Identity Platform (U-10).** Identity Platform is Firebase Authentication
upgraded: one service, one user pool, one API (`identitytoolkit.googleapis.com`). The adapter calls
the same endpoints either way, so it has no option to choose between them. A project with Firebase
Authentication needs no upgrade; only `tenantId` and second factors do, because both exist only in
Identity Platform. The upgrade also moves the project to Identity Platform's pricing per monthly active user,
and Google documents no way back.

What the operator sets up, once per project (not automated):
- enable Firebase Authentication, or Identity Platform, with the email/password provider;
- a first user, created in the console. Its UID goes into `authorization.ts` `assignments`, and that is the seed administrator;
- for second factors, the upgrade to Identity Platform, and TOTP enabled through the Admin SDK or the REST API (`PATCH …/admin/v2/projects/<project>/config?updateMask=mfa`). An operator **SHOULD** set `adjacentIntervals` to 1: Google's default of 5 accepts 11 codes at any moment. The adapter needs `apiKey` for the code (SIGNIN-11), and users a verified email to enrol;
- reCAPTCHA password protection off or in audit mode. In enforce mode, a server call without `captchaResponse` is refused;
- per S-1a, either an IAM grant on the runtime identity that permits `signInWithPassword` (README, IAM), or an API key restricted to the Identity Toolkit API and stored with `secret()`, for example `secret('GENOACMS_IDENTITY_API_KEY')`.

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-32 | **A `200` without a usable body is read as a success** (S-11). The runtime reads a body that is not JSON, or that fails mid-read, as `{}`, and builds the identity with `String()`. So `authenticate` returns `{ subject: 'undefined', email: 'undefined' }` for an HTML body, an empty object, or a timeout that fires after the headers, which SIGNIN-2 says fails as SIGNIN-7, and the identity breaks CONTRACT.SIGNIN-1. `getIdentity` returns `null` for the same bodies, so an outage ends the session (CONTRACT.SIGNIN-3, CONTRACT.SIGNIN-7). A lookup entry without `localId` returns `{ subject: 'undefined', email }`. SIGNIN-3 and SIGNIN-10 do not say what a `200` without `localId` or `email` means. The ADC token fetch is outside SIGNIN-2's 10-second limit, which covers only the Identity Toolkit call. | fixed, RFC-0032 |
| F-33 | **The SIGNIN tests miss parts of their statements** (S-11). They pass when: other unknown option keys or a `null` `tenantId` are accepted, or the export or the `AuthenticationAdapters` key is renamed (SIGNIN-1); the timeout signal is created but not passed, the lookup has no limit, a network error or `5xx` is retried, or `content-type` is dropped (SIGNIN-2, SIGNIN-10); the email comes from the request rather than the response (SIGNIN-3); a second factor is keyed on `mfaInfo` (SIGNIN-4); the code is split on a space or on `:`, matched by prefix, or `OPERATION_NOT_ALLOWED` or any `INVALID_` code reads as `credentials` (SIGNIN-5, SIGNIN-7); the message is `undefined`, has text appended, or lacks the `authentication/` prefix, since `toThrow` matches substrings (SIGNIN-7); a token is returned as a non-enumerable property, written to `process.stderr` or `console.dir` (SIGNIN-8); `management` is on the prototype (SIGNIN-9); a lookup `400`, `404`, network or ADC failure returns `null` (SIGNIN-10). The contract tests catch three of these. | fixed, RFC-0032 |
| F-34 | *History.* **The SIGNIN tests miss parts of their statements** (S-13). They pass when: a lookup `500` returns `null`, because the test pins `503` (SIGNIN-10); a `500` or `502` is sent again, because the tests that count requests use `503` and a network error (SIGNIN-2, SIGNIN-10); the tenant is dropped from `authenticate` when an API key is set, or from `getIdentity` when none is, because each configuration is tested on one method only (SIGNIN-2, SIGNIN-10); the password is trimmed before it is sent (SIGNIN-2); a `429` is read as throttled (SIGNIN-6). SIGNIN-8's "never stored" has no observable test. | fixed, RFC-0062 (`4dcc3bbc`) |

## Verification

**Established from Google's reference documentation, not by experiment:**
- `signInWithPassword` accepts an API key, **or** the OAuth scopes `identitytoolkit` or `cloud-platform`;
- the response carries `localId`, `email`, `idToken`, `refreshToken`, and `mfaPendingCredential` when a second factor is required;
- a code from an authenticator app is completed by `accounts/mfaSignIn:finalize` alone, with the pending credential, the enrolment's ID and the code; `accounts/mfaSignIn:start` is for SMS only (read 2026-12-23, also in Firebase's web SDK, `packages/auth/src/api/authentication/mfa.ts`);
- the finalizing response carries `idToken` and `refreshToken`, and neither `localId` nor `email`;
- with email-enumeration protection, the default for projects created from 2023-09-15, an unknown email and a wrong password both answer `INVALID_LOGIN_CREDENTIALS`.

**S-1, for D-2: partly run, by the contract tests.** Since `e97641d`, CI runs them on every push to
`main` against `genoacms`'s Firebase Authentication, as the CI identity with `roles/firebaseauth.admin`,
and no API key. They established, for S-1a, that such a call signs a user in; for S-1b, that a wrong
password, an unknown email and a disabled user with the correct password are refused with a code
SIGNIN-5 maps to `credentials`, and that an invalid API key answers `400`; for S-1f, that
`accounts:lookup` answers for an existing, a disabled and an unknown UID. Since 2026-10-04, core's
production signs in through this adapter on plain Firebase Authentication, as the runtime identity
with no API key (S-1a). Not yet established: the
narrowest permission for S-1a and S-1f, a disabled user with a wrong password (S-1b), S-1c, S-1d and S-1e. *History.* Until 2026-10-02 the D-2 RFC was to be written
only after S-1 passed; since U-11, RFC-0032 is written from Google's reference documentation, and a
S-1 result that contradicts a statement reopens it through a new RFC (discovery rule).

| Case | Assumption to verify |
| :-- | :-- |
| S-1a | A call with the runtime identity (ADC, `identitytoolkit` scope) and **no** API key signs a user in, and which IAM permission it needs. Decides whether `apiKey` stays optional. |
| S-1b | The outcomes of SIGNIN-3 to SIGNIN-7, for: a wrong password, an unknown email, a disabled user with a wrong and with a correct password, a user with MFA enrolled. Decides SIGNIN-5's mapping of `USER_DISABLED`. |
| S-1c | Repeated wrong passwords from one server address: after how many does `TOO_MANY_ATTEMPTS_TRY_LATER` appear, and does it then block **other** users' correct sign-ins from the same address? That measures the shared-client risk (`contracts/authentication.md` CONTRACT.F-1). |
| S-1d | `localId` format and length, so the account screen's subject field and `authorization.ts` accept it. |
| S-1e | reCAPTCHA password protection in audit mode accepts a server call without `captchaResponse`, and enforce mode refuses it with a distinguishable error. |
| S-1g | Run 2026-12-23, below. A user with TOTP: what the code step accepts and refuses, and with which codes. Decides SIGNIN-4 and SIGNIN-11. |
| S-1f | `accounts:lookup` by `localId` with the runtime identity (ADC) answers for an existing, a disabled and an unknown UID, and which IAM permission it needs (SIGNIN-10). |

The results of S-1g, 2026-12-23. It ran against `genoacms` with users created for it and deleted after.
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

## History

*History.* On 2026-12-22 `genoacms` was upgraded from Firebase Authentication to Identity Platform, through
`identityPlatform:initializeAuth` (U-17). Its configuration was compared before and after: only `subtype`
changed, from `FIREBASE_AUTH` to `IDENTITY_PLATFORM`. On 2026-12-23 TOTP was enabled there, with
`adjacentIntervals` 1, for S-1g.

*History.* Until 2026-10-04, core's production config authenticated with
`@genoacms/authentication-adapter-array` and a JSON secret, `GENOACMS_ADMIN_CREDENTIALS`, in Secret
Manager. RFC-0032 added this adapter (`51475a5`), and its contract tests run in CI since `e97641d`.
S-11 found that a `200` without a usable body was read as a success (F-32), and RFC-0032 was
amended to fix it (`f9f652b`) before it was marked implemented.
