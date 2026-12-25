---
type: architecture
title: Authentication contract
codes: [SIGNIN]
verified: af084cf7
---

# Authentication contract

Part of the [service contracts](README.md). Markers, IDs and test references as defined there.

## Overview

The authentication service answers two questions for core: who is signing in, and does this subject
still exist and may it sign in. Every authentication adapter implements both, typed in
`@genoacms/contracts/authentication`. An adapter wraps a service and says how that service signs
people in: its first screen, and each step after it. Core shows the steps and does none of the
service's work (U-26). This document also specifies what core does with the answers: it signs users in
through the provider they choose, and revalidates each session when it refreshes.

Passkeys (U-27) come from an adapter that asks for one with the step SIGNIN-18, or from core's own provider
([`passkeys.md`](../passkeys.md)).

Users and their passwords belong to the providers. Core holds the sessions, and the authorization
data decides what a subject may do: a subject that signs in is admitted only if the authorization
data knows it. Provider entries, their order and the loader's rules are configuration
([`configuration.md`](../configuration.md) CONFIG.FILE-3, CONFIG.LOADER-12).

Each adapter specifies its own mapping onto this contract:
[`adapter-gcp/authentication-identity-platform.md`](../adapter-gcp/authentication-identity-platform.md),
[`adapter-gcp/authentication-firestore.md`](../adapter-gcp/authentication-firestore.md), and every
self-owned store through [`identities.md`](../identities.md). `@genoacms/authentication-adapter-array`
has no document yet.

Not part of the contract: managing users from the CMS (Q-2, `identities.md` IDENTITY.U-4), enrolling a second
factor (U-26), and password reset by email (U-1: not every adapter can).

### Use cases

```mermaid
flowchart LR
  user[User]
  provider[Authentication provider]
  subgraph core [GenoaCMS core]
    J-1([Sign in])
    J-2([Stay signed in])
    J-3([Reach the admin area])
  end
  user --- J-1 & J-2 & J-3
  J-1 & J-2 --- provider
  J-3 -. includes .-> J-1
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| J-1 | Sign in | User, Authentication provider | |
| J-2 | Stay signed in | User, Authentication provider | |
| J-3 | Reach the admin area | User | |

### Open questions

| # | Question | Recommendation |
| :-- | :-- | :-- |
| Q-1 | Where are failed sign-ins limited (F-1)? Moved from `configuration.md` Q5. A prerequisite of every self-owned identity store in production (`identities.md` IDENTITY.U-5). | In core, before any provider is called, per normalized email and per client address, with the counters in the database service. It then covers every adapter, and a managed provider's per-IP protection stops seeing the server as one abusive client. Needs its own decision: the client address depends on the hosting layer's forwarding header. *Answered 2026-10-02 by U-4 and D-7: in core, but per pair of email and address and per address, with the counters in the default bucket.* |
| Q-2 | How are users created and changed from the CMS? Moved from `configuration.md` Q6. | When core has user management screens: an optional capability (D-1) with create, set password, change email, disable and delete, which the array adapter does not offer; plus a CLI command for the first user, who cannot sign in to create themselves. |

### Open findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-2 | **The array adapter compares plain-text passwords, not in constant time.** Its credentials are a JSON secret with passwords in clear (`authentication-adapter-array/src/runtime.js`). Recorded as a non-goal of the 2026-09 redesign. | open |
| F-72 | **A form whose body is damaged is answered with a server error.** A `multipart/form-data` body that is cut off makes `request.formData()` throw, and nothing catches it. The login page answers 500 instead of `sign-in-expired` (SIGNIN-5), and a fault is logged. Nobody is signed in, and the pending sign-in stays. It predates RFC-0079, and the other forms of core, 11 more `+page.server.ts` files, read their bodies the same way. Browsers send such a body only when the connection breaks, and then nobody is there to read the answer. Reproduced 2026-12-24 with SvelteKit's own request code. | open; to be fixed for all forms together, later |

## Specification

### Types

#### CONTRACT.SIGNIN-1 · Identity

```ts
interface Identity {
  subject: string
  email: string
}
```

`subject` is the only value that takes part in an authorization decision. `email` is shown to the
user and carried in the session, never used to authorize.

- Test: `packages/contracts/src/authentication/types.test-d.ts` (unverified: that `subject` is the only value taking part in an authorization decision)
- Level: unit

### The adapter

#### CONTRACT.SIGNIN-2 · Signing in, step by step

```ts
interface Field {
  readonly name: string
  readonly label: string
  readonly type: 'email' | 'username' | 'password' | 'code' | 'text'
}

interface FormStep { readonly kind: 'form', readonly fields: readonly Field[] }   // no fields: a button

type Step = FormStep

interface Option<S extends Step = Step> { readonly id: string, readonly label: string, readonly step: S }

interface Challenge { readonly options: readonly Option[], readonly state: string }

type RejectionReason = 'credentials' | 'disabled' | 'unsupported-step' | 'expired'

interface Rejection { readonly rejected: RejectionReason, readonly retry?: true }

interface Submission {
  readonly option: string
  readonly values: Readonly<Record<string, string>>
  readonly state?: string
}

interface Adapter {
  readonly signIn: readonly Option<FormStep>[]
  respond (submission: Submission): Promise<Identity | Challenge | Rejection>
  getIdentity (subject: string): Promise<Identity | null>
}

declare function isRejection (result: unknown): result is Rejection
declare function isChallenge (result: unknown): result is Challenge
```

SIGNIN-18 adds a second kind of `Step`, and `credential` to a `Submission`.

`signIn` is the provider's first screen. It holds at least one option and stays the same for the life of
the instance. `respond` takes what the user submitted for one option: `option` is its `id`, and `values`
has one string for each field of its form and nothing else. `state` is absent for an option of `signIn`,
and otherwise the `state` of the challenge that offered the option.

`respond` answers with exactly one of these:

| Answer | Meaning |
| :-- | :-- |
| `Identity` | the user is signed in as this identity |
| `Challenge` | the user has to complete one of these options next |
| `Rejection` | the user is refused, for the reason it names |

| Reason | When |
| :-- | :-- |
| `credentials` | an unknown account, a wrong password or a wrong code alike, and whenever the adapter cannot tell |
| `disabled` | the account may not sign in; only once its password or its code is known to be right |
| `unsupported-step` | the service requires a step the adapter cannot offer; only once the password is known to be right |
| `expired` | the service no longer accepts this sign-in, and the user has to start again |

`retry: true` stands only beside `credentials`, in answer to a submission with a `state`. It means that the
same challenge can be answered again.

An option's `id` is unique in its list, and a field's `name` in its form. Both, and every label, are
non-empty strings. A form holds at most one field of type `email` or `username`, which says who is
signing in. A `code` is a one-time code made of digits. Any other secret that is not a password, such as
a backup code with letters, is a `text`.

An adapter answers an unknown account as it answers a known one until the user has proved something: with
the same reason, or with a challenge that offers the same options. `state` holds no password and nothing
the user is asked for, such as the code itself. Whether two emails that differ only in case belong to one
identity is the adapter's to decide.

`@genoacms/contracts/authentication` exports `isRejection(result)` and `isChallenge(result)`.
`isRejection` returns `true` if and only if `result` is a non-null object whose `rejected` is one of the
four reasons, and whose `retry` is absent, or is `true` beside `credentials`. `isChallenge` returns
`true` if and only if `result` is a non-null object with a string `state` and at least one option, all of
them as described here.

- Test: `packages/contracts/src/authentication.test.js`, `packages/contracts/src/authentication/types.test-d.ts`, `packages/authentication-adapter-array/src/runtime.test.js`, `packages/conformance/src/authentication.js`
- Level: unit, conformance

#### CONTRACT.SIGNIN-3 · Failures throw

An adapter that cannot decide, because its service failed, refused to answer or is misconfigured,
throws an `Error` whose message starts with `authentication/`, such as
`authentication/provider-failed: <message>`. This holds for its construction too: a runtime's `create`
that refuses its options or its resolved credentials throws such an error. It never reports a failure
as a `Rejection`, or as `null` from `getIdentity`. No message the adapter composes contains an email,
a password, any other value the user entered or a `state`, from its arguments or from its
configuration.

- Test: `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts`, `packages/authentication-adapter-array/src/runtime.test.js`
- Level: unit

#### CONTRACT.SIGNIN-4 · getIdentity

`getIdentity(subject)` returns the `Identity` of a subject that exists and could sign in now, with its
current email, and `null` for a subject that is unknown, deleted or disabled.

- Test: `packages/contracts/src/authentication/types.test-d.ts`, `packages/authentication-adapter-array/src/runtime.test.js`, `packages/conformance/src/authentication.js`
- Level: unit, conformance

#### CONTRACT.SIGNIN-14 · passwordSignIn

```ts
declare function passwordSignIn (
  authenticate: (email: string, password: string) => Promise<Identity | Challenge | Rejection>
): Pick<Adapter, 'signIn' | 'respond'>
```

`@genoacms/contracts/authentication` exports `passwordSignIn`, for an adapter whose first screen takes an
email and a password. Its `signIn` is this one option:

```ts
{
  id: 'password',
  label: 'Email and password',
  step: {
    kind: 'form',
    fields: [
      { name: 'email', label: 'Email', type: 'email' },
      { name: 'password', label: 'Password', type: 'password' }
    ]
  }
}
```

Its `respond` calls `authenticate` with the two values as they came, once, and answers what it answers.
For any other option it throws `authentication/unknown-option: <id>`.

- Test: `packages/contracts/src/authentication.test.js`, `packages/authentication-adapter-array/src/runtime.test.js`
- Level: unit

#### CONTRACT.SIGNIN-18 · The webauthn step

```ts
interface WebAuthnStep { readonly kind: 'webauthn', readonly request: PublicKeyCredentialRequestOptionsJSON }

type Step = FormStep | WebAuthnStep

interface Submission {
  readonly option: string
  readonly values: Readonly<Record<string, string>>
  readonly state?: string
  readonly credential?: AuthenticationResponseJSON
}
```

A challenge may offer a `webauthn` step, also beside forms. `PublicKeyCredentialRequestOptionsJSON` and
`AuthenticationResponseJSON` are the types of W3C Web Authentication Level 3, and
`@genoacms/contracts/authentication` exports them. `isChallenge` accepts a `webauthn` step whose `request` is
an object with a non-empty string `challenge`.

A first screen may not offer one, because its `request` needs a new random challenge each time. A provider whose
`signIn` holds one is left out as one that does not follow SIGNIN-2 (SIGNIN-15).

**In the browser.** The page hands `request` unchanged to `navigator.credentials.get()`, converted with
`PublicKeyCredential.parseRequestOptionsFromJSON()`. It does so as soon as the step is shown, and again whenever the
user presses the button with the option's label. A new request ends the one before it, and so does leaving the
step. After a failure that keeps the step (SIGNIN-16), only the button starts it again. The button is
disabled while a credential is submitted.

| What comes of it | The page |
| :-- | :-- |
| a credential | submits it |
| the browser lacks one of the functions, or `toJSON()` of the credential | says `This browser cannot use a passkey here. Try another browser, or another way to sign in` |
| anything else: the user cancels, the time runs out, no passkey fits | says `No passkey was used. Press the button to try again` |

Nothing is submitted unless the browser gave a credential. The step needs JavaScript, and without it the page says so. The other options
and starting again work without it.

**In core.** The credential's `toJSON()` arrives as JSON text, and `respond` gets it parsed and unchanged as
`credential`, with `values` empty. Core does not judge it: whether it is a valid answer to `request` is the
provider's to decide. A submission of this step whose `credential` is missing or is not a JSON object is refused as one
that lacks a field (SIGNIN-5). The submission of a form never carries a `credential`.

- Test: `packages/contracts/src/authentication.test.js`, `packages/contracts/src/authentication/types.test-d.ts`, `packages/core/src/lib/script/auth/submission.test.ts`, `packages/core/src/lib/script/auth/pendingSignIn.test.ts`, `packages/core/src/lib/script/auth/providers.server.test.ts`, `packages/core/src/lib/script/auth/signIn.server.test.ts`, `packages/core/src/lib/script/auth/webauthn.browser.test.ts`, `packages/core/src/routes/login/login.browser.test.ts`, `packages/core/src/routes/login/withoutJavaScript.test.ts`, `packages/core/e2e/passkeys.test.ts`
- Level: unit, e2e

### Core

#### CONTRACT.SIGNIN-5 · Sign-in

A sign-in goes to one provider, the one whose entry of the login page the user submitted (SIGNIN-15).
Core never calls another provider for it. A submission is one submitted form, on the first screen or on a
later step (SIGNIN-16). For each, core:

1. refuses it with `sign-in-expired`, calling no provider, when it names a provider the config does not
   hold or an option that was not offered, or lacks a field of the option's form;
2. checks the limits (SIGNIN-8);
3. calls the provider's `respond` once, with the fields of the form and nothing else. For a `webauthn` step, it
   is called with the credential instead (SIGNIN-18). A `code` loses its whitespace. Every other value is passed as typed.

A request to `/login` with a valid session is answered with a 303 redirect to `/dashboard`. A submission is
then not processed, and the session stays as it is.

The provider's answer decides what follows:

| Answer | Outcome |
| :-- | :-- |
| an `Identity` whose principal key the authorization data knows | signed in |
| an `Identity` it does not know while only the declarations are in effect (`authorization.md` ACCESS.DECLARATION-3) | `sign-in-unavailable` |
| any other `Identity` | `invalid-credentials` |
| a `Challenge` | the next step (SIGNIN-16) |
| a `Rejection` for `credentials` or `disabled` | `invalid-credentials` |
| a `Rejection` for `unsupported-step` | `unsupported-step` |
| a `Rejection` for `expired` | `sign-in-expired` |
| an error whose message starts with `authentication/throttled` | `too-many-attempts` |
| any other error, or an answer that is none of the three | `sign-in-unavailable` |

When core cannot ask the authorization data whether it knows an `Identity`, or cannot store or sign the session, the
outcome is `sign-in-unavailable` too. The browser gets no session, no counter changes (SIGNIN-9), and
the cause is logged.

The principal key is `<provider>:<subject>` (`authorization.md` ACCESS.RESOLUTION-1). An `Identity` whose subject starts
with `agent:` is never admitted (`agent-access.md` AGENT.ACCOUNT-4), and fails as an unknown one does. An
`Identity` is an object with a non-empty string `subject` and a string `email`. A `Challenge` that cannot be
signed as JSON (`signing.md` SIGNING.ENVELOPE-2) is not a valid answer. An answer that is more
than one of `Identity`, `Challenge` and `Rejection` is none of them. A provider that cannot be
constructed fails as one that throws.

These are the only outcomes of a failed sign-in, and the user learns nothing more:

| Outcome | What it tells the user |
| :-- | :-- |
| `invalid-credentials` | the details were not accepted |
| `too-many-attempts` | to try again later |
| `sign-in-unavailable` | that signing in does not work right now |
| `unsupported-step` | that the account needs a step GenoaCMS does not support |
| `sign-in-expired` | to start again |

Core logs each `Rejection`, whatever its reason, with the provider's key and the reason, and each
failure with the provider's key and its message. No line core writes during a sign-in, to the console or
to the process's standard output or error, contains a value the user entered, a `state` or the token of a
pending sign-in.

Core passes the admitted `Identity` on as the provider returned it: the session family carries its
raw `subject`, its `email`, and `provider`, and the access token carries `sub` (raw subject),
`email`, and `provider`.

- Test: `packages/core/src/lib/script/auth/submission.test.ts`, `packages/core/src/lib/script/auth/providers.server.test.ts`, `packages/core/src/lib/script/auth/signIn.server.test.ts`, `packages/core/src/lib/script/auth/auth.server.test.ts`, `packages/core/src/routes/login/page.server.test.ts`, `packages/core/src/routes/login/login.browser.test.ts`, `packages/core/e2e/signIn.test.ts`
- Level: unit, e2e

#### CONTRACT.SIGNIN-6 · A session records its provider

The session family created at sign-in records the key of the provider whose `Identity` was admitted.

- Test: `packages/core/src/lib/script/auth/signIn.server.test.ts`, `packages/core/src/lib/script/auth/session.server.test.ts`, `packages/core/src/lib/script/auth/session.test.ts`, `packages/core/e2e/signIn.test.ts`, `packages/core/src/lib/script/auth/ownSession.server.test.ts`
- Level: unit, e2e

#### CONTRACT.SIGNIN-7 · A refresh revalidates the session

Before it rotates a refresh token, core checks that the session family records a `provider`; a
family recording none is revoked (`provider-unknown`) because a provider-scoped access token cannot
be minted without one (`authorization.md` ACCESS.RESOLUTION-3). Otherwise core calls `getIdentity` with the
family's subject on the provider the family records, and on no other: its `null` is the result. A family of core's provider
`passkey` that is as old as `passkeys.md` PASSKEYS.KEY-6 says also revalidates as `null`. A
family whose provider the config no longer holds revalidates as `null`. An answer that is neither an
`Identity` nor `null` counts as a thrown failure. Every rotation is revalidated, however many came
before. The result is that `Identity`; when there is none, it is a failure if the provider threw,
and `null` otherwise.

When the result is `null`, core revokes the family and clears the cookie, and the user signs in
again. When the result is a failure, or the family cannot be removed, the request fails and the family
and the cookie are left unchanged. The same holds when the family, or the key that signed it, cannot be read.
A family that is not stored, or that does not verify, is no session: core clears the cookie. Otherwise the renewed access token carries the session family's
`provider` and the email `getIdentity` returned, as returned, also when another request rotated the
family first and the rotation is not written.

A request presenting the token that was just superseded, within the grace window, rotates nothing:
it is not revalidated, and its access token carries the provider and email the family holds.

- Test: `packages/core/src/lib/script/auth/providers.server.test.ts`, `packages/core/src/lib/script/auth/session.server.test.ts`, `packages/core/src/lib/script/auth/auth.server.test.ts`, `packages/core/e2e/signIn.test.ts`, `packages/core/src/lib/script/auth/passkeySignIn.server.test.ts`
- Level: unit, e2e

#### CONTRACT.SIGNIN-8 · Limits before any provider

The **identifier** of a sign-in is the value of its first field of type `email` or `username`, normalized
as `identities.md` IDENTITY.STORE-1. It stays the same through every step. Before it calls the provider, core reads
the counters that apply to the submission:

| Counter | Counts failures of | Applies to | Limit |
| :-- | :-- | :-- | :-- |
| address | the client address | every submission | `signInFailuresPerAddress` |
| pair | the identifier and the client address | every submission of a sign-in with an identifier | `signInFailuresPerPair` |
| account | the provider and the identifier | a step of a sign-in with an identifier, after one in which the provider accepted a `password` field | `signInFailuresPerPair` |

A provider accepts a field by answering its form with a `Challenge`. When a counter holds at least its
limit within the half-open window `(now − signInWindowMinutes, now]`, the submission fails with
`too-many-attempts`: the provider is not called and nothing is recorded. When a counter
cannot be read from storage (any error other than `ObjectNotFoundError`), the sign-in fails with
`sign-in-unavailable`. A counter object that exists with malformed JSON or shape is treated as empty
(`{ failures: [] }`) because counter objects are not signed (D-7).

- Test: `packages/core/src/lib/script/auth/submission.test.ts`, `packages/core/src/lib/script/auth/limits.test.ts`, `packages/core/src/lib/script/auth/limits.server.test.ts`, `packages/core/src/lib/script/auth/signIn.server.test.ts`, `packages/core/e2e/signIn.test.ts`
- Level: unit, e2e

#### CONTRACT.SIGNIN-9 · Recording failures

A submission that fails with `invalid-credentials` records its time in each counter that applied to it
(SIGNIN-8). A completed sign-in removes the failures of its pair and of its account, and leaves those of
the address. A `Challenge` and every other outcome neither record nor remove anything. A failure to record
or to clear a counter (other than `ObjectNotFoundError` on clear, which is a no-op) is logged without
naming anything the user entered and does not change the sign-in's outcome.

- Test: `packages/core/src/lib/script/auth/limits.server.test.ts`, `packages/core/src/lib/script/auth/signIn.server.test.ts`, `packages/core/e2e/signIn.test.ts`
- Level: unit, e2e

#### CONTRACT.SIGNIN-10 · The counter objects

Failures are kept in the default bucket, one object per key:

| Key | Object name |
| :-- | :-- |
| pair | `.genoacms/security/sign-in/pair-<h>.json`, `<h>` the lowercase hexadecimal SHA-256 of the UTF-8 bytes of `<identifier>\n<address>` |
| account | `.genoacms/security/sign-in/account-<h>.json`, `<h>` the lowercase hexadecimal SHA-256 of the UTF-8 bytes of `<provider>\n<identifier>` |
| address | `.genoacms/security/sign-in/address-<h>.json`, `<h>` the lowercase hexadecimal SHA-256 of the address's UTF-8 bytes |

The address is what the hosting layer reports as the client address, or `unknown` when it reports
none (`activity.md` ACTIVITY.RECORD-6). An object holds `{ "failures": [<milliseconds since the epoch>, …] }`,
oldest first, keeping only failures within `(now − signInWindowMinutes, now]` and at most as many as
the key's limit. A write is conditional on the object's version as read, or on its absence; on a
precondition failure the object is read again and the write retried, at most three attempts in all.
The objects are not signed.

- Test: `packages/core/src/lib/script/auth/limits.test.ts`, `packages/core/src/lib/script/auth/limits.server.test.ts`
- Level: unit (wanted integration: no live storage integration suite for sign-in counters yet)

#### CONTRACT.SIGNIN-11 · The limits are security policy

The security policy carries `signInFailuresPerPair` (default 5, an integer from 1 to 100), which also
limits an account (SIGNIN-8),
`signInFailuresPerAddress` (default 50, from 1 to 10,000) and `signInWindowMinutes` (default 15, from
1 to 1,440). The `security` stanza of the config seeds them like the policy's other values, and the
security policy screen (`/configuration/security`) edits them alongside the other numeric fields. A
stored policy without them is valid, and takes them from the stanza or the defaults; a value outside
its range is refused as the policy's other values are. While the stored policy is damaged or
unreachable (`signing.md` SIGNING.POLICY-3), `accessPolicy()` falls back to the default sign-in limits (5, 50,
15) so sign-in remains rate-limited without locking an administrator out on a single mistyped
password during recovery.

- Test: `packages/core/src/lib/script/securityPolicy/policy.test.ts`, `packages/core/src/lib/script/securityPolicy/policy.server.test.ts`
- Level: unit

#### CONTRACT.SIGNIN-12 · The admin area needs a session

A page of the admin area, `/dashboard`, `/collections`, `/components`, `/configuration` and
`/storage` and every page under them, requested without a signed-in user, is answered with a 303
redirect to `/`, and renders nothing of the page. `/` and `/login` are served without a session.
So is `/passkey` (`passkeys.md` PASSKEYS.KEY-8).

- Test: `packages/core/e2e/signIn.test.ts`, `packages/core/e2e/passkeys.test.ts`
- Level: e2e

#### CONTRACT.SIGNIN-15 · The login page

`/login` offers one **entry** for each option in the `signIn` of each provider: providers in key order,
the options of each in their own order. One entry is open and shows its step. The others are listed by
name below it, and choosing one opens it. With a single entry, the page shows its step and no list.

| Case | An entry's name |
| :-- | :-- |
| one provider is configured | the option's `label` |
| several, and this one has one option | the provider's label |
| several, and this one has several options | `<provider's label>: <option's label>` |

A provider's label is the `label` of its entry in the config, or its key (`configuration.md` CONFIG.FILE-3).
Core's provider `passkey` comes after the configured ones (`passkeys.md` PASSKEYS.KEY-4).

Each entry has an address of its own: `/login?provider=<key>&option=<id>`, both URL-encoded. The entry
that is open is the first of these that is offered:

1. the one the address names, `option` being the provider's first when absent;
2. the one last submitted in this browser, which the browser alone remembers, unless the user has begun
   to type;
3. the first.

Choosing an entry and signing in through a form work without JavaScript, and then rule 2 does not apply.

A provider that cannot be constructed, or whose `signIn` does not follow SIGNIN-2, is left out and logged
with its key. When no entry remains, the page says that signing in is unavailable and shows no form. With
more than one entry, `invalid-credentials` on a first screen also suggests another way to sign in.

- Test: `packages/core/src/lib/script/auth/entries.test.ts`, `packages/core/src/lib/script/auth/loginPage.server.test.ts`, `packages/core/src/lib/script/auth/providers.server.test.ts`, `packages/core/src/routes/login/login.browser.test.ts`, `packages/core/e2e/signIn.test.ts`, `packages/core/src/lib/script/auth/passkeySignIn.server.test.ts`
- Level: unit, e2e

#### CONTRACT.SIGNIN-16 · A sign-in of several steps

When a provider answers with a `Challenge`, core keeps a **pending sign-in** and shows the challenge's
options: the first one open, the others listed below it by their labels. A pending sign-in is not a
session, and a request that carries one counts as signed out.

It is a signed envelope (`signing.md` SIGNING.ENVELOPE-1) of type `genoacms.pendingSignIn.v1` in the default bucket,
at `.genoacms/security/sign-in/pending-<h>.json`. `<h>` is the lowercase hexadecimal SHA-256 of
the UTF-8 bytes of its token, which is 32 random bytes in base64url without padding. The browser holds the token alone, in the session
cookie (`cookieName`, with the attributes a session has) until it expires. The `state` never reaches it. The payload is:

```ts
interface PendingSignIn {
  provider: string             // the provider's key
  identifier: string | null    // SIGNIN-8; null when no step so far named the user
  passwordAccepted: boolean    // whether the account counter applies (SIGNIN-8)
  challenge: Challenge         // the members SIGNIN-2 and SIGNIN-18 name, and no others
  expiresAt: number            // milliseconds since the epoch
}
```

A pending sign-in expires 10 minutes after the first submission of its sign-in, however many steps
follow. A submission for it goes to its provider only, with the `state` of its challenge, and has one of
these results:

| Result of the submission | The pending sign-in |
| :-- | :-- |
| signed in | deleted, and the cookie becomes the session's |
| another `Challenge` | a new one is written, with a new token and the same expiry, and then the old one is deleted |
| a `Rejection` with `retry` | kept, and the same step shown with `invalid-credentials` |
| any other `Rejection`, or an `Identity` that is not admitted | deleted with the cookie, and the first screen shown with the outcome |
| refused with `sign-in-expired` before the provider is called (SIGNIN-5) | deleted with the cookie, and the first screen shown with the outcome |
| `too-many-attempts` or `sign-in-unavailable` | kept, and the same step shown with the outcome |

The new pending sign-in keeps the `identifier`, or takes it from this step when there was none.
`passwordAccepted` stays `true` once it is, and becomes `true` when this step had a `password` field.

A submission with a token fails with `sign-in-expired` when the token names no object, or one that expired,
does not verify, does not follow the payload above or names a provider the config does not hold. The
cookie is then removed and the first screen shown. Opening `/login` with such a token does the same,
without a message. When storage or signing fails while the object is read, signed or written, the outcome
is `sign-in-unavailable`. A failed deletion is logged and changes nothing else.

While a sign-in is pending, `/login` shows its step, on a reload too, whatever `provider` its address names.
`/login?option=<id>` opens another option of the challenge, without JavaScript too. The first is open when
`option` is absent or not offered. After a `retry`, the submitted option stays open.

With two tabs, or after going back, a form can be older than the pending sign-in. Each form of a later step
therefore carries the `<h>` of the pending sign-in it was shown for. When the cookie names another one
that is still valid, the submission calls no provider and changes nothing, and the page shows the step that
is pending now. When there is no cookie, or it holds no token, the submission fails with `sign-in-expired`.
A form of the first screen always starts a new sign-in. The pending one, if any, is deleted.

Every later step offers to start again, which deletes the pending
sign-in and the cookie and shows the first screen.

- Test: `packages/core/src/lib/script/auth/pendingSignIn.test.ts`, `packages/core/src/lib/script/auth/pendingSignIn.server.test.ts`, `packages/core/src/lib/script/auth/signIn.server.test.ts`, `packages/core/src/lib/script/auth/loginPage.server.test.ts`, `packages/core/src/routes/login/page.server.test.ts`, `packages/core/src/routes/login/login.browser.test.ts`, `packages/core/e2e/signIn.test.ts`
- Level: unit, e2e

#### CONTRACT.SIGNIN-17 · How a form is shown

A form shows its fields in order, each with its label, and one button that submits it. Every field is
required. The button says `Sign in` on the first screen and `Continue` on a later step. A form without fields is
the button alone, with the option's label. The rest of the interface uses the same words: `Sign in` on the start page,
`Signed in` once it is done, and `Sign out` and `Signed out`.

| Field type | Shown as | Browser autofill (`autocomplete`) |
| :-- | :-- | :-- |
| `email` | a text input with an email keyboard, its content not checked | `username` |
| `username` | a text input | `username` |
| `password` | a password input | `current-password` |
| `code` | a text input with a numeric keyboard | `one-time-code` |
| `text` | a text input | `off` |

Labels are shown as plain text, never as HTML. A form shown again after a failure keeps no value of a
`password`, `code` or `text` field.

- Test: `packages/core/src/lib/script/auth/submission.test.ts`, `packages/core/src/lib/script/auth/signIn.server.test.ts`, `packages/core/src/routes/login/login.browser.test.ts`, `packages/core/e2e/signIn.test.ts`, `packages/core/src/routes/signWords.browser.test.ts`
- Level: unit, e2e

#### CONTRACT.SIGNIN-19 · The session a cookie may name

The session cookie is not signed, so anyone can write one. Core takes a session identifier from it only when
it has the form of those core makes: a UUID in lowercase, as `crypto.randomUUID()` returns it.

A cookie with any other identifier is read as one without a refresh token: its access token alone decides
whether the request is signed in. Core reads, writes and deletes no session object for it, and a sign-out
clears the cookie. To the session store, such an identifier names no session, whoever passes it.

- Test: `packages/core/src/lib/script/auth/sessionId.server.test.ts`
- Level: unit

#### CONTRACT.SIGNIN-13 · The array adapter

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
  (SIGNIN-3).
- It signs in through `passwordSignIn` (SIGNIN-14), matching `email` and `password` strictly (`===`,
  case-sensitive), and never answers with a `Challenge`.

- Test: `packages/authentication-adapter-array/src/runtime.test.js`, `packages/authentication-adapter-array/src/descriptor.test.js`
- Level: unit

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-2 | Core revalidates a session with `getIdentity` at each refresh | SIGNIN-4, SIGNIN-6, SIGNIN-7 | [why](authentication.background.md#d-2) |
| D-3 | A rejection carries its reason; users see one message for a wrong password and a disabled account | SIGNIN-2, SIGNIN-5 | [why](authentication.background.md#d-3) |
| D-21 | A step says what the user does, not which factor it is | SIGNIN-2, SIGNIN-14, SIGNIN-16, SIGNIN-17, SIGNIN-18 | [why](authentication.background.md#d-21) |
| D-22 | The user picks the provider, and only that provider is asked | SIGNIN-5, SIGNIN-15 | [why](authentication.background.md#d-22) |
| D-23 | A sign-in under way is kept in the default bucket, signed, and the browser holds a token for it | SIGNIN-16 | [why](authentication.background.md#d-23) |
| D-24 | Wrong codes are limited per account, whatever their address | SIGNIN-8, SIGNIN-9 | [why](authentication.background.md#d-24) |
| D-25 | Passkeys are a provider of core's own, behind the same contract | SIGNIN-18 | [why](authentication.background.md#d-25) |
| D-7 | Core limits failed sign-ins per email and address, and per address, before any provider | SIGNIN-8, SIGNIN-9, SIGNIN-10, SIGNIN-11 | [why](authentication.background.md#d-7) |

## Scenarios

### CONTRACT.J-1a · The chosen provider signs the user in

SIGNIN-5, SIGNIN-6, SIGNIN-15. The login page opens with
the first provider's form.

```mermaid
sequenceDiagram
  actor U as User
  participant C as Core
  participant P as Chosen provider
  U->>C: open /login
  C-->>U: the first entry's form, the other entries below it (SIGNIN-15)
  U->>C: email and password
  C->>P: respond, on this provider only (SIGNIN-5)
  P-->>C: an Identity the authorization data knows
  C->>C: start a session family recording the provider (SIGNIN-6)
  C-->>U: signed in, the session cookie set (SIGNIN-5)
```

### CONTRACT.J-1b · The provider refuses the details

SIGNIN-5. Details the provider rejects, and an identity the
authorization data does not know, fail alike as `invalid-credentials`. No line the server writes holds
what the user entered.

### CONTRACT.J-1c · The provider fails

SIGNIN-5. The sign-in is unavailable, not invalid. A user of another
provider still signs in.

### CONTRACT.J-1d · Too many failed sign-ins

SIGNIN-5, SIGNIN-8, SIGNIN-9. Failures of one email from one address
up to the limit refuse the next attempt, the right password included, without calling a provider. A
sign-in that succeeds before the limit is reached clears them.

```mermaid
sequenceDiagram
  actor U as User
  participant C as Core
  participant P as Chosen provider
  U->>C: email and password on /login
  C->>C: read the failures of the pair and of the address (SIGNIN-8)
  alt a limit is reached
    C-->>U: too-many-attempts, no provider asked (SIGNIN-8)
  else below both limits
    C->>P: respond (SIGNIN-5)
    alt invalid credentials
      C->>C: record the failure for the pair and the address (SIGNIN-9)
      C-->>U: invalid-credentials
    else signed in
      C->>C: clear the pair's failures (SIGNIN-9)
      C-->>U: signed in
    end
  end
```

### CONTRACT.J-1e · The user picks another way to sign in

SIGNIN-5, SIGNIN-15. With several providers, or one that
offers several ways, the login page lists the others below the open form. The user picks one, its form
opens, and only its provider sees what the user enters.

### CONTRACT.J-1f · The provider asks for another step

SIGNIN-5, SIGNIN-6, SIGNIN-16, SIGNIN-17. A code from an app is the
usual case. Core runs the step without knowing what the service calls it.

```mermaid
sequenceDiagram
  actor U as User
  participant C as Core
  participant P as Chosen provider
  participant S as Its service
  U->>C: email and password
  C->>P: respond with the values (SIGNIN-5)
  P->>S: sign in
  S-->>P: a second step is needed
  P-->>C: a Challenge: a form with one code field, and a state (SIGNIN-5)
  C->>C: keep a pending sign-in, start no session (SIGNIN-16)
  C-->>U: the code field (SIGNIN-16, SIGNIN-17)
  U->>C: the code
  C->>P: respond with the code and the state, on the same provider (SIGNIN-16)
  P->>S: check the code
  alt the code is right
    S-->>P: accepted
    P-->>C: an Identity
    C->>C: start a session family recording the provider (SIGNIN-6)
    C-->>U: signed in (SIGNIN-5)
  else the code is wrong
    S-->>P: refused
    P-->>C: a credentials rejection that allows a retry (SIGNIN-16)
    C-->>U: invalid-credentials, on the same step (SIGNIN-16)
  end
```

### CONTRACT.J-1g · The code is guessed

SIGNIN-8, SIGNIN-9. Wrong codes count against the account, wherever they come
from. At the limit, the next code is refused without calling the provider.

### CONTRACT.J-1h · The user waits too long, or starts again

SIGNIN-16. A step submitted after the sign-in expired
fails as `sign-in-expired` and leads back to the first screen. So does choosing to start again, without
a message.

### CONTRACT.J-1i · A passkey signs the user in

SIGNIN-5, SIGNIN-16, SIGNIN-18. The first screen is a button. The
chosen provider here is core's own (`passkeys.md` PASSKEYS.KEY-4, PASSKEYS.KEY-5).

```mermaid
sequenceDiagram
  actor U as User
  participant B as Browser
  participant C as Core
  participant P as Chosen provider
  U->>C: Sign in with a passkey: a form without fields
  C->>P: respond (SIGNIN-5)
  P-->>C: a Challenge: a webauthn step (SIGNIN-18)
  C-->>B: the request, the pending sign-in kept (SIGNIN-16)
  B->>U: ask for a touch, a PIN or a fingerprint
  U-->>B: confirmed
  B->>C: the signed credential (SIGNIN-18)
  C->>P: respond with the credential (SIGNIN-18)
  P->>P: check the credential against the person's passkeys (PASSKEYS.KEY-5)
  P-->>C: an Identity
  C-->>U: signed in (SIGNIN-5)
```

### CONTRACT.J-2a · A refresh revalidates with the provider that signed the user in

SIGNIN-6, SIGNIN-7.

```mermaid
sequenceDiagram
  actor U as User
  participant C as Core
  participant P as Recorded provider
  U->>C: a request whose access token expired
  C->>P: getIdentity(subject), on the recorded provider only (SIGNIN-7)
  alt an Identity
    P-->>C: the Identity
    C-->>U: a rotated refresh token, an access token with the email it returned (SIGNIN-7)
  else null
    P-->>C: null
    C-->>U: the session ends, though another provider still knows the user (SIGNIN-7)
  else the provider fails
    P-->>C: a failure
    C-->>U: the request fails, the cookie stays (SIGNIN-6, SIGNIN-7)
  end
```

### CONTRACT.J-2b · The recorded provider no longer knows the user

SIGNIN-7. The session ends.

### CONTRACT.J-2c · The recorded provider fails

SIGNIN-6, SIGNIN-7. The request fails and the cookie stays.

### CONTRACT.J-3a · A visitor without a session asks for the admin area

SIGNIN-12. Every page of the admin
area answers 303 to `/` and renders nothing; `/` and `/login` answer 200.
