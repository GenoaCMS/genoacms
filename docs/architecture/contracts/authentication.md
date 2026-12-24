---
type: architecture
title: Authentication contract
codes: [AUTHN]
verified: af084cf7
---

# Authentication contract

Part of the [service contracts](README.md). Markers, IDs and test references as defined there.

## Design

### Role

The authentication service answers two questions for core: who is signing in, and does this subject
still exist and may it sign in. Every authentication adapter implements both, typed in
`@genoacms/contracts/authentication`. An adapter wraps a service and says how that service signs
people in: its first screen, and each step after it. Core shows the steps and does none of the
service's work (CU26). This document also specifies what core does with the answers: it signs users in
through the provider they choose, and revalidates each session when it refreshes.

Passkeys (CU27) come from an adapter that asks for one with the step AUTHN-18, or from core's own provider
([`passkeys.md`](../passkeys.md)).

Users and their passwords belong to the providers. Core holds the sessions, and the authorization
data decides what a subject may do: a subject that signs in is admitted only if the authorization
data knows it. Provider entries, their order and the loader's rules are configuration
([`configuration.md`](../configuration.md) CFG-3, LDR-12).

Each adapter specifies its own mapping onto this contract:
[`adapter-gcp/authentication-identity-platform.md`](../adapter-gcp/authentication-identity-platform.md),
[`adapter-gcp/authentication-firestore.md`](../adapter-gcp/authentication-firestore.md), and every
self-owned store through [`identities.md`](../identities.md). `@genoacms/authentication-adapter-array`
has no document yet.

Not part of the contract: managing users from the CMS (CQ2, `identities.md` IU4), enrolling a second
factor (CU26), and password reset by email (CU1: not every adapter can).

### Use cases

```mermaid
flowchart LR
  user[User]
  provider[Authentication provider]
  subgraph core [GenoaCMS core]
    CJ1([Sign in])
    CJ2([Stay signed in])
    CJ3([Reach the admin area])
  end
  user --- CJ1 & CJ2 & CJ3
  CJ1 & CJ2 --- provider
  CJ3 -. includes .-> CJ1
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| CJ1 | Sign in | User, Authentication provider | |
| CJ2 | Stay signed in | User, Authentication provider | |
| CJ3 | Reach the admin area | User | |

### Scenarios

**CJ1a. The chosen provider signs the user in.** AUTHN-5, AUTHN-6, AUTHN-15. The login page opens with
the first provider's form.

```mermaid
sequenceDiagram
  actor U as User
  participant C as Core
  participant P as Chosen provider
  U->>C: open /login
  C-->>U: the first entry's form, the other entries below it (AUTHN-15)
  U->>C: email and password
  C->>P: respond, on this provider only (AUTHN-5)
  P-->>C: an Identity the authorization data knows
  C->>C: start a session family recording the provider (AUTHN-6)
  C-->>U: signed in, the session cookie set (AUTHN-5)
```

**CJ1b. The provider refuses the details.** AUTHN-5. Details the provider rejects, and an identity the
authorization data does not know, fail alike as `invalid-credentials`. No line the server writes holds
what the user entered.

**CJ1c. The provider fails.** AUTHN-5. The sign-in is unavailable, not invalid. A user of another
provider still signs in.

**CJ1d. Too many failed sign-ins.** AUTHN-5, AUTHN-8, AUTHN-9. Failures of one email from one address
up to the limit refuse the next attempt, the right password included, without calling a provider. A
sign-in that succeeds before the limit is reached clears them.

```mermaid
sequenceDiagram
  actor U as User
  participant C as Core
  participant P as Chosen provider
  U->>C: email and password on /login
  C->>C: read the failures of the pair and of the address (AUTHN-8)
  alt a limit is reached
    C-->>U: too-many-attempts, no provider asked (AUTHN-8)
  else below both limits
    C->>P: respond (AUTHN-5)
    alt invalid credentials
      C->>C: record the failure for the pair and the address (AUTHN-9)
      C-->>U: invalid-credentials
    else signed in
      C->>C: clear the pair's failures (AUTHN-9)
      C-->>U: signed in
    end
  end
```

**CJ1e. The user picks another way to sign in.** AUTHN-5, AUTHN-15. With several providers, or one that
offers several ways, the login page lists the others below the open form. The user picks one, its form
opens, and only its provider sees what the user enters.

**CJ1f. The provider asks for another step.** AUTHN-5, AUTHN-6, AUTHN-16, AUTHN-17. A code from an app is the
usual case. Core runs the step without knowing what the service calls it.

```mermaid
sequenceDiagram
  actor U as User
  participant C as Core
  participant P as Chosen provider
  participant S as Its service
  U->>C: email and password
  C->>P: respond with the values (AUTHN-5)
  P->>S: sign in
  S-->>P: a second step is needed
  P-->>C: a Challenge: a form with one code field, and a state (AUTHN-5)
  C->>C: keep a pending sign-in, start no session (AUTHN-16)
  C-->>U: the code field (AUTHN-16, AUTHN-17)
  U->>C: the code
  C->>P: respond with the code and the state, on the same provider (AUTHN-16)
  P->>S: check the code
  alt the code is right
    S-->>P: accepted
    P-->>C: an Identity
    C->>C: start a session family recording the provider (AUTHN-6)
    C-->>U: signed in (AUTHN-5)
  else the code is wrong
    S-->>P: refused
    P-->>C: a credentials rejection that allows a retry (AUTHN-16)
    C-->>U: invalid-credentials, on the same step (AUTHN-16)
  end
```

**CJ1g. The code is guessed.** AUTHN-8, AUTHN-9. Wrong codes count against the account, wherever they come
from. At the limit, the next code is refused without calling the provider.

**CJ1h. The user waits too long, or starts again.** AUTHN-16. A step submitted after the sign-in expired
fails as `sign-in-expired` and leads back to the first screen. So does choosing to start again, without
a message.

**CJ1i. A passkey signs the user in.** AUTHN-5, AUTHN-16, AUTHN-18. The first screen is a button. The
chosen provider here is core's own (`passkeys.md` PKY-4, PKY-5).

```mermaid
sequenceDiagram
  actor U as User
  participant B as Browser
  participant C as Core
  participant P as Chosen provider
  U->>C: Sign in with a passkey: a form without fields
  C->>P: respond (AUTHN-5)
  P-->>C: a Challenge: a webauthn step (AUTHN-18)
  C-->>B: the request, the pending sign-in kept (AUTHN-16)
  B->>U: ask for a touch, a PIN or a fingerprint
  U-->>B: confirmed
  B->>C: the signed credential (AUTHN-18)
  C->>P: respond with the credential (AUTHN-18)
  P->>P: check the credential against the person's passkeys (PKY-5)
  P-->>C: an Identity
  C-->>U: signed in (AUTHN-5)
```

**CJ2a. A refresh revalidates with the provider that signed the user in.** AUTHN-6, AUTHN-7.

```mermaid
sequenceDiagram
  actor U as User
  participant C as Core
  participant P as Recorded provider
  U->>C: a request whose access token expired
  C->>P: getIdentity(subject), on the recorded provider only (AUTHN-7)
  alt an Identity
    P-->>C: the Identity
    C-->>U: a rotated refresh token, an access token with the email it returned (AUTHN-7)
  else null
    P-->>C: null
    C-->>U: the session ends, though another provider still knows the user (AUTHN-7)
  else the provider fails
    P-->>C: a failure
    C-->>U: the request fails, the cookie stays (AUTHN-6, AUTHN-7)
  end
```

**CJ2b. The recorded provider no longer knows the user.** AUTHN-7. The session ends.

**CJ2c. The recorded provider fails.** AUTHN-6, AUTHN-7. The request fails and the cookie stays.

**CJ3a. A visitor without a session asks for the admin area.** AUTHN-12. Every page of the admin
area answers 303 to `/` and renders nothing; `/` and `/login` answer 200.

### Decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| CU2 | Credentials are **user** credentials, not administrator credentials: any user of an instance may have them. The array adapter's conventional secret is `GENOACMS_CREDENTIALS`, and the provider key in the templates is `users`. Moved from the 2026-09 redesign's U14 (`configuration.md` History). | the CLI templates, the config README, core's configs |
| CU3 | 2026-10-02: every adapter implements `getIdentity`, and a rejected sign-in carries its reason. Both are within CU1: every adapter can implement them. | CD2, CD3 |
| CU4 | 2026-10-02: core tries providers one at a time and tells an outage from a wrong password (CF3, CF4). It limits failed sign-ins itself (CQ1): counters in the default bucket, keyed on the pair of email and client address and on the address alone, 5 failures per pair and 50 per address within 15 minutes, as security-policy defaults. | AUTHN-5, CD7 |
| CU24 | 2026-12-22: signing in is a series of steps that the adapter declares, the first screen included. The contract names what the user does, never a factor or a vendor: a service nobody has thought of yet needs an adapter, not a change to core. It replaces `authenticate(email, password)`. RFC-0079. | CD21; AUTHN-2, AUTHN-14, AUTHN-16 |
| CU25 | 2026-12-23: the user chooses the provider. Trying the providers in key order (CU4) ends, also for providers that all take an email and a password. RFC-0079. | CD22; AUTHN-5, AUTHN-15 |
| CU26 | 2026-12-22: a second factor is the service's concern. The service decides who has one and checks it, the adapter passes it on, and core only runs the step. Users enrol outside the CMS. The CMS never does the work of a service: for a code sent by email, the service sends the mail. RFC-0079. | CD21; AUTHN-16; `adapter-gcp/authentication-identity-platform.md` GD17 |
| CU27 | 2026-12-23: passkeys follow, after the steps and the second factor. Core keeps the keys, and a person sets up a passkey through a setup link, not by trust on first use and not with an initial password. For any other adapter, a passkey can be a second factor that its service checks (CU26). | CD25; AUTHN-18; `passkeys.md` XU1 to XU7 |
| CU22 | 2026-12-12: close remaining contracts, conformance and authentication hygiene findings (`CF67`, `CF34`, `CF27`, `CF28`, `CF35`, `CF36`, `CF38`, `CF39`, `CF41`, `CF43`, `GF34`): move adapter-model type tests into Vitest `.test-d.ts`, specify and tighten `isRejection` to the three valid reasons, validate array-adapter entries strictly (string subject/email, no duplicate emails/subjects), strengthen the authentication conformance suite (deterministic email/newline variants, optional `secondFactor` fixture, non-constant throttling requirement, allow alternating `disabled`/`credentials`, rename mutant test to `CONF-6`, update README), and close the remaining core and GCP auth test gaps (RFC-0062). | AUTHN-2, AUTHN-3, AUTHN-4, AUTHN-5, AUTHN-7, CONF-1, CONF-4, CONF-6, MOD-1 to MOD-4, MOD-6, AUTH-8 |

**CD2. Core revalidates a session with `getIdentity` at each refresh (CF5).** AUTHN-4, AUTHN-6,
AUTHN-7.
*Why:* a user disabled or deleted at the provider is then signed out at the next refresh, within the
access token's lifetime, rather than when the session family expires. Every adapter can look a subject
up: the array adapter in its list, Identity Platform with `accounts:lookup`, a self-owned store by key.
*Cost:* each refresh is a call to the provider. While the provider is unavailable, refreshes fail, so
a user whose access token expires cannot continue until it is back, though the session is kept and
resumes afterwards. A session family has to record the provider that signed it in; families from
before have no record and end at their next refresh, because two providers holding the same subject
(`identities.md` ID4) cannot be told apart.

**CD3. A rejection carries its reason; users see one message for a wrong password and a disabled
account.** AUTHN-2, AUTHN-5.
*Why:* operators learn from the log why sign-ins fail (a disabled account, a step the adapter cannot
offer), while users, and anyone guessing, learn nothing that tells an existing
account from a missing one. An adapter that cannot tell the reasons apart reports `credentials`,
so every adapter can implement it.
*Cost:* a second step shows that the password was right, and so does `unsupported-step`. Every service
with a second factor tells as much, and someone who holds the password learns nothing else. A reason other than `credentials` is reported only once the password is known to be right,
so it never helps someone guessing passwords; for managed providers that depends on what the
provider checks first (`adapter-gcp/authentication-identity-platform.md` GS1b).

**CD21. A step says what the user does, not which factor it is (CU24, CU26).**
AUTHN-2, AUTHN-14, AUTHN-16 to AUTHN-18. An adapter declares its first screen and answers each
submission with an identity, a rejection or the next step. An adapter that takes a password declares
almost nothing:

```ts
create ({ credentials }) {
  return {
    ...passwordSignIn(async (email, password) => find(credentials, email, password) ?? { rejected: 'credentials' }),
    getIdentity
  }
}
```

An adapter for a service that mails a code asks the service for a challenge, and the service sends the
mail:

```ts
return {
  signIn: [{
    id: 'email',
    label: 'Email me a code',
    step: { kind: 'form', fields: [{ name: 'email', label: 'Email', type: 'email' }] }
  }],
  async respond ({ option, values, state }) {
    if (option === 'email') {
      const { challengeId } = await service.startChallenge(values.email)
      return {
        state: challengeId,
        options: [
          { id: 'code', label: 'Code from the email', step: { kind: 'form', fields: [{ name: 'code', label: 'Code', type: 'code' }] } },
          { id: 'resend', label: 'Send again', step: { kind: 'form', fields: [] } }
        ]
      }
    }
    // … 'code' and 'resend'
  },
  getIdentity
}
```

*Why:* what a person can do in a browser is a short list: fill in fields, press a button, use an
authenticator. What services call it is not. A code from an app, from an email and from a printed list
are one kind of step, so core needs no name for them. PAM and SSH's keyboard-interactive sign-in
(RFC 4256) work the same way. The password form is the first step of most adapters and no longer
a special case, so one path serves all of them.
*Cost:* it breaks every adapter, third-party ones included, once more after CD3. A new kind of
interaction, such as approving on a phone or going to another site, needs a kind of step in core.
Adapters bring no markup of their own: third-party code would run on the page that takes passwords, and
every adapter would depend on core's UI. `respond` is one function for every step, so an adapter with
several steps branches on `option`.

**CD22. The user picks the provider, and only that provider is asked (CU25, CF3).**
AUTHN-5, AUTHN-15. The login page lists what every provider offers, in the order of the config. The
first is open.

```ts
authentication: {
  cookieName: '__session',
  providers: {
    staff: authenticationProvider('@genoacms/adapter-gcp/authentication/identity-platform', { projectId: 'acme' }, { label: 'Company account' }),
    guests: authenticationProvider('@genoacms/authentication-adapter-array', { credentials: secret('GENOACMS_CREDENTIALS') }, { label: 'Guest' })
  }
}
```

*Why:* a password goes to one provider and not to every provider before it, one provider's outage no
longer touches the users of another, and each provider's lockout counts only its own users. Trying in
order cannot work once first screens differ: a provider that takes an email alone must not say that it
does not know the address, so nothing would tell core to go on.
*Cost:* users have to know which provider they belong to, and one who picks the wrong one is told only
that the details were not accepted, with a hint to try another way. The page shows every visitor which
providers an instance has. To list them, core constructs every provider when the page is requested, once
per process. An instance with one provider sees no difference.

**CD23. A sign-in under way is kept in the default bucket, signed, and the browser holds a token for
it.** AUTHN-16.
*Why:* between two steps something has to remember the provider and the service's proof of the first
step. Firebase Hosting and Google Cloud CDN forward one cookie only, so it travels in the session
cookie, whose 4096 bytes may not hold what a service returns (Google's proof has 183 characters, other
services may return more). On the server, it can also be ended at once. The object is signed because an adapter
trusts its `state`, which may name the account: whoever could write an unsigned one could sign in as
anybody. This is the reason sessions are signed.
*Cost:* each further step costs a few more calls to storage. An abandoned one leaves
an object behind until the lifecycle rule of CD7 removes it. For a passkey, pressing the button is the first step, so
anybody can leave such objects without signing in, and no limit counts them (AUTHN-8). A counter per address
would add a read and a write to every honest start, and would not stop somebody with many addresses. An instance
under such an attack needs a limit in front of the CMS. Whoever can read the bucket can read the
`state`, which is why it never holds a code (AUTHN-2). Ten minutes is a compromise between slow mail
and an unattended browser. Core reads a pending sign-in and deletes it in two calls. The same step submitted twice
at the same moment is therefore answered twice, and a right code can open two sessions. That takes the browser's
token and a right code, so it gets nobody past a step. Accepting a code once is the service's part (CU26), as
Google does (`adapter-gcp/authentication-identity-platform.md` GS1g).

**CD24. Wrong codes are limited per account, whatever their address (CF1).** AUTHN-8,
AUTHN-9.
*Why:* a code has six digits, and a service may accept several at a time. Its own throttle may be short:
Google's stops an account for seconds (`adapter-gcp/authentication-identity-platform.md` GS1g). Someone who holds the password
and many addresses would meet only the limits of each address (CD7). The limit counts only steps that
follow an accepted password, so a stranger cannot lock an owner out with it: it takes the password.
*Cost:* the owner is locked out of the second step for as long as someone with their password keeps
guessing. That is the better failure, and the password has to be changed anyway. A sign-in without a
password has no such limit: after an email alone, wrong codes count for the pair and the address only.
Core counts wrong answers, not the messages a service sends: limiting those is left to the service.

**CD25. Passkeys are a provider of core's own, behind the same contract (CU27).** AUTHN-18.
[`passkeys.md`](../passkeys.md) decides and specifies it: the document with the keys, the setup link, who
manages passkeys, and what ends a session.
*Why:* a setup link proves that the person received it, where trust on first use gives the account to
whoever types the address first. An initial password needs rules for creating, delivering and changing
it, and can be used until it is changed. Behind the contract, the login page, the pending sign-in and the
limits work as for every other provider.
*Cost:* core holds keys of its own for the first time, and with them the duty to protect them. The
`webauthn` step also serves a service that keeps passkeys itself: there, the service checks the credential
and core keeps no key.

**CD7. Core limits failed sign-ins per email and address, and per address, before any provider (CF1).**
AUTHN-8 to AUTHN-11.
*Why:* a limit in core covers every adapter, the array adapter and self-owned stores included, which
have no abuse protection of their own (`identities.md` IU5). Keying on the pair of email and address
stops guessing one account from one place without letting a stranger lock its owner out from
elsewhere, which a limit per email alone would. The looser limit per address stops one client
spraying many accounts. A refused attempt reaches no provider, so a managed provider's own
protection stops seeing the server as one abusive client. The counters live beside the session
families in the default bucket, written with generation preconditions, which every storage adapter
offers; the database contract is not specified, and core's database service addresses only the
operator's collections.
*Cost:* a guess spread over many addresses against one account is bounded only by the per-address
limit of each, the provider and the hash cost. Clients behind one address (an office's NAT) share its
50 failures. Where the platform yields no client address, every client shares the key `unknown`. Each
sign-in costs two reads, and a failed one up to two writes. Concurrent attempts are checked before
any is recorded, so a burst can exceed a limit by its own size. The counters are not signed: whoever
can write the bucket can reset them, but can already do far more. A counter object outlives its
window until a successful sign-in deletes it, so they accumulate, one per failed pair; an operator
**SHOULD** set a lifecycle rule deleting objects under `.genoacms/security/sign-in/` after a day.

### Findings

| # | Finding | State |
| :-- | :-- | :-- |
| CF1 | *History.* **Nothing limited failed sign-ins.** Core called every authentication provider for every attempt, with no count per email or per client. Behind a managed provider, the provider's own abuse protection sees one client, the server, so it either throttles everyone together or nobody (`adapter-gcp/authentication-identity-platform.md` GS1c). Moved from the 2026-09 redesign's F20 (`configuration.md` History). | fixed, RFC-0031 (`a0d23228`) |
| CF2 | **The array adapter compares plain-text passwords, not in constant time.** Its credentials are a JSON secret with passwords in clear (`authentication-adapter-array/src/runtime.js`). Recorded as a non-goal of the 2026-09 redesign. | open |
| CF3 | *History.* **Every password is sent to every provider.** Core calls `authenticate` on all providers at once and takes the first `Identity` in key order (`core/src/lib/script/providers.server.ts`, `callProvidersFunction`). A user of one provider therefore sends their password to every other, and each provider's own lockout counts attempts meant for another. Found 2026-10-02. RFC-0030 tried the providers one at a time and stopped at the first that knew the user, so a user of a later provider still reached every earlier one. CU25 ended the trial. | mitigated, RFC-0030; fixed, RFC-0079 |
| CF4 | *History.* **A provider failure reads as a wrong password.** Core keeps only the results of providers that did not throw, and `authenticateAndAuthorize` turns any error into no identity (`core/src/lib/script/auth/auth.server.ts`). An outage of the only provider is reported as `invalid-credentials`, which defeats AUTH-7 and IDS-5. Found 2026-10-02. | fixed, RFC-0030 |
| CF5 | *History.* **A disabled or deleted user keeps an open session until its family expires.** A refresh does not ask the provider (`core/src/lib/script/auth/session.server.ts`, `refreshSession`). The only immediate revocation is removing the user's role assignments. | fixed, RFC-0030 |
| CF10 | *History.* **A refresh can skip revalidation and every test still passes.** Core's tests of `renewSession` replace both `refreshSession` and `revalidate`, and `refreshSession`'s tests pass their own callback, so nothing checks how the two are joined. A refresh that never calls `getIdentity`, which brings CF5 back; one that asks every provider in place of the recorded one; one that catches a provider failure, clears the cookie and treats the request as anonymous; and one whose renewed access token carries no email all pass every test. Shown 2026-10-02 by CS1. AUTHN-7. | fixed, RFC-0030 |
| CF11 | *History.* **The recorded provider is tested only at sign-in, and against the conventional key.** A rotation that drops `provider` from the family passes every test, so after the first refresh the family is revalidated against every provider. `login` passing the fixed key `array` in place of the key `signIn` returned passes too, because the test's provider is named `array` (CU2). Shown 2026-10-02 by CS1. AUTHN-6, AUTHN-7. | fixed, RFC-0030 |
| CF12 | *History.* **Parts of the sign-in trial that no test checks.** Each of these passes every test. (1) A stopping rejection after an earlier provider threw fails as `sign-in-unavailable`; AUTHN-5's table says `invalid-credentials`. (2) `too-many-attempts` only when every provider that threw was throttled, rather than any. (3) Any message containing `throttled` read as throttled, for example `authentication/provider-failed: 429 throttled`. (4) Rejections other than `credentials` not logged, which are the reasons CD3 logs for operators. (5) Only the last provider's failure logged. (6) The host's `authenticationProviderKeys` sorted, because host test 13's keys, `first` and `second`, are already in sorted order; RFC-0030 described them as `b`, `a`. Shown 2026-10-02 by CS1. AUTHN-5. | fixed, RFC-0030 |
| CF13 | *History.* **Revalidation of a family without a provider is checked with one answering provider and no failure.** A lookup that skips a provider that throws and goes on to the next passes every test. It ends a session because of an outage when the later providers return `null`, which AUTHN-7 forbids. A lookup that takes the last `Identity` in key order also passes. Shown 2026-10-02 by CS1. AUTHN-7. | fixed, RFC-0030 |
| CF14 | *History.* **The array adapter's `getIdentity` is tested only with its own subject and an unknown one.** A `getIdentity` that also matches an entry's email, returning that entry for a subject that does not exist, passes every test and the suite, whose unknown subject cannot be an email. Shown 2026-10-02 by CS1. AUTHN-4. | fixed, RFC-0030 |
| CF16 | *History.* **Parts of the sign-in trial that CS2 found untested.** Each of these passes every test. (1) The providers tried in sorted key order, because the trial's ordering tests use keys already sorted. (2) A `second-factor-required` rejection not stopping the trial, or not logged. (3) A message that does not start with `authentication/throttled`, such as `authentication/rate-limited`, read as throttled. (4) Two failures, neither throttled, answering `invalid-credentials`. (5) A throttled failure before a stopping rejection answering `too-many-attempts`, where AUTHN-5 says `invalid-credentials`. (6) A provider that fails to construct logged nowhere. (7) The email or password logged through `console.info` or `console.log`, which the tests do not watch. (8) The provider's `Identity` altered, its email lowercased, before `login` sees it. Shown 2026-10-02 by CS2. AUTHN-5. | fixed, RFC-0030 |
| CF17 | *History.* **`login`'s joins to authorization and to the session are tested with one scenario each.** `login` asking authorization about the email in place of the subject passes, because the mocked `resolvePrincipal` ignores its argument. Starting a session family before the authorization check, and leaving it behind when the check fails, passes the test of that case, which checks only the cookie. Recording the last configured key in place of the admitting provider passes, because the mocked `signIn` always admits `b`, the last key. Shown 2026-10-02 by CS2. AUTHN-5, AUTHN-6. | fixed, RFC-0030 |
| CF18 | *History.* **Parts of revalidation that CS2 found untested.** Each of these passes every test. (1) When the recorded provider returns `null`, the other providers asked and the session kept. (2) `renewSession` passing the last configured key in place of the family's provider, or, for a family without one, the first key in place of every provider: the test family's provider is `b`, the last key. (3) The lookup in order using sorted keys. (4) A throw from an earlier provider swallowed when a later one returns an `Identity`, and a failure whose message contains `throttled` read as `null`, which ends the session because of an outage. (5) The renewed token carrying the old email when `getIdentity` returns an empty one, or a lowercased email. Shown 2026-10-02 by CS2. AUTHN-7. | fixed, RFC-0030 |
| CF19 | *History.* **Host test 13 cannot see late construction or a cut list.** Reading `authenticationProviderKeys` may start constructing every provider in the background, because the test checks what was loaded synchronously. Returning only the first two keys passes, because the manifest has two providers. Shown 2026-10-02 by CS2. AUTHN-5. | fixed, RFC-0030 |
| CF21 | *History.* **A gone identity's family can stay in storage.** When `getIdentity` returns `null`, `refreshSession` calls `revokeSession`, which swallows every failure of the delete, and answers `identity-gone`; core clears the cookie. If the delete failed, the family and its current token remain valid, and a copy of the token refreshes again once the provider knows the subject again. AUTHN-7 says core revokes the family. No test covers a failing delete. Found 2026-10-02 by CS2. | fixed, RFC-0030 |
| CF22 | *History.* **Parts of sign-in and revalidation that CS3 found untested.** Each of these passes every test. (1) A message that contains `authentication/throttled` without starting with it read as throttled. (2) The email or password written to `process.stdout` or `process.stderr`, or through `console.dir` or `console.table`, or logged by `login`, which the tests do not watch at all. (3) `login` lowercasing the admitted identity's email before the token, and the renewed token's email trimmed. (4) `refreshSession` handing the revalidation another family, or another subject, than the one it read: core's tests replace either `refreshSession` or `revalidate`, so the whole chain is never run. (5) Revalidation skipped after a few rotations: only the first two are tested. (6) With no provider configured, a family without a provider failing instead of revalidating as `null`. Shown 2026-10-02 by CS3. AUTHN-5, AUTHN-7. | fixed, RFC-0030 |
| CF24 | *History.* **A refresh that loses its write race carries the old email.** After `revalidate` returned an `Identity`, a conditional write that fails makes `refreshSession` answer `concurrent` with the email of the family it read, not the one `getIdentity` returned; the renewed access token carries that email until the next refresh. AUTHN-7 says the renewed token carries the email `getIdentity` returned. No test makes the write fail after a successful revalidation. Found 2026-10-02 by CS3. | fixed, RFC-0030 |
| CF26 | *History.* **A malformed rejection stopped the trial.** `{ rejected: 'bogus' }`, or a `rejected` that is not a string, passed as a `Rejection`: the trial stopped and the sign-in failed as `invalid-credentials`, where AUTHN-5 makes it a failure that moves on. The provider's value was also logged. Found 2026-10-02 by CS4. | fixed, RFC-0030 |
| CF27 | *History.* **Parts of the third amendment that CS4 found untested.** Each passes every test: `isIdentity` loosened (an empty or non-string subject, a non-string email); an invalid `getIdentity` answer in the lookup in order skipped or ending the lookup; the email logged on other branches than the tested ones; the identity or the renewed email normalized (NFKC, whitespace collapsed, trimmed, lowercased) on paths whose test emails have nothing to normalize; revalidation skipped after the sixth rotation, or on every seventh; the family's subject trimmed before revalidation. Shown 2026-10-02 by CS4. AUTHN-5, AUTHN-7. | fixed, RFC-0062 (`4dcc3bbc`) |
| CF30 | *History.* **A user with a second factor enrolled cannot sign in with Identity Platform.** The contract had one step, so a user who enrolled a factor in another client of the project was locked out of the CMS and saw wrong credentials. Since RFC-0079 the contract has further steps and core shows them, and since RFC-0080 the adapter asks for the code from an app (`adapter-gcp/authentication-identity-platform.md` AUTH-4, AUTH-11). A user with only a phone number still cannot sign in (GU17). | fixed for a code from an app, RFC-0079, RFC-0080 |
| CF31 | *History.* **The array adapter's construction errors carry no `authentication/` prefix, and one names emails from its credentials.** `create` throws `missing-credentials` for a value that is not a list, and `missing-subject: <emails>` naming every entry without a subject. The host rethrows the error unchanged and tries the construction again at each sign-in, and core logs it with the provider's key, so a user who types the email of such an entry has that email written at every attempt. AUTHN-3 does not say whether construction is covered; AUTHN-5 forbids the email in a line core writes. Found by reading, not run. Found 2026-10-08 by CS5. AUTHN-3, AUTHN-5. || fixed, RFC-0033 |
| CF32 | *History.* **The array adapter's `getIdentity` finds an entry that cannot sign in.** `create` checks only that each entry has a subject, so an entry without a string password is accepted: `authenticate` never admits it, but `getIdentity` returns its `Identity`. Removing a user's password does not end their sessions at the next refresh; removing the entry does. AUTHN-4 answers with an `Identity` only for a subject that could sign in now. Found 2026-10-08 by CS5. AUTHN-4. || fixed, RFC-0033 |
| CF33 | *History.* **`@genoacms/contracts`' tests and type checks do not run in CI.** The `unit` level excludes `test/**`, where all of the package's tests are, no other level lists the package, and CI runs no `check` script. AUTHN-2 names `packages/contracts/test/authentication.test.js` at `unit`, and `adapter-model.md` says the types are checked with `tsc --strict`. AUTHN-2 passes the results check through the array adapter's test alone. Found 2026-10-08 by CS5. AUTHN-2. || fixed, RFC-0033 |
| CF34 | *History.* **`isRejection` is exported, unspecified, and accepts any `rejected` value.** `isRejection({ rejected: 'bogus' })` is true. Core adds its own check of the reason (CF26); a consumer that relies on the helper alone does not. The only test in `@genoacms/contracts` carrying AUTHN-2 checks this helper, with one valid rejection and one identity. Found 2026-10-08 by CS5. AUTHN-2. | fixed, RFC-0062 (`4dcc3bbc`) |
| CF35 | *History.* **No test checks that `second-factor-required` is reported only for the right password.** None of the files AUTHN-2 names holds an identity that requires a second factor: the suite's fixture has a valid and a disabled identity, and the array adapter cannot produce the reason. An adapter that answers it before checking the password passes every test. Found 2026-10-08 by CS5. AUTHN-2, CD3. | fixed, RFC-0062 (`4dcc3bbc`) |
| CF36 | *History.* **The array adapter's behavior that no statement covers.** `create` refuses a value that is not a list and an entry whose subject is falsy, and accepts a subject that is not a string, such as `1`, whose `Identity` core then counts as a thrown failure. Duplicate emails and subjects are accepted and the first entry wins: with two entries sharing a subject, `authenticate` through the second returns its email and `getIdentity` the first's, so the renewed access token's email changes at the first refresh. Emails match exactly, case included. The descriptor's `validate` refuses every option other than `credentials`. The adapter has no document (*Role*). Found 2026-10-08 by CS5. AUTHN-2, AUTHN-4. | fixed, RFC-0062 (`4dcc3bbc`) |
| CF42 | *History.* **Parts of sign-in and revalidation that CS6 found untested.** Each passes every test. (1) A family drops its recorded provider after a few rotations, or at the first rotation that changes the email; CF11's test covers only the first rotation, with an unchanged email (AUTHN-6, AUTHN-7). (2) A failing authorization check admits the identity, because the tests only let `resolvePrincipal` resolve (AUTHN-5). (3) The throttled prefix matched ignoring case (AUTHN-5). (4) The email trimmed on the grace-window path, which CF27 does not name (AUTHN-7). Shown 2026-10-08 by CS6. || fixed, RFC-0033 |
| CF25 | *History.* **A provider that answers `null` to `authenticate` crashes the sign-in.** `isRejection(null)` is false, so `signIn` reports `signed-in` with no identity, and `login` throws a `TypeError` reading its subject: the user sees `Login failed`, not one of AUTHN-5's three messages. The provider violates AUTHN-2, and a provider written before RFC-0030 does exactly this. Found 2026-10-02 by CS3, by reading. | fixed, RFC-0030 |
| CF72 | **A form whose body is damaged is answered with a server error.** A `multipart/form-data` body that is cut off makes `request.formData()` throw, and nothing catches it. The login page answers 500 instead of `sign-in-expired` (AUTHN-5), and a fault is logged. Nobody is signed in, and the pending sign-in stays. It predates RFC-0079, and the other forms of core, 11 more `+page.server.ts` files, read their bodies the same way. Browsers send such a body only when the connection breaks, and then nobody is there to read the answer. Reproduced 2026-12-24 with SvelteKit's own request code. | open; to be fixed for all forms together, later |
| CF73 | *History.* **Somebody with the right password is told that their details are wrong, while the stored accounts cannot be read.** Core takes a stored account it cannot look up for an unknown one: resolution then knows only declared principals (`authorization.md` TIR-3), and core's sign-in ignores that. The reading that rejects a damaged manifest does the same. The attempt counts as a failure, so repeating it can end in `too-many-attempts`. AUTHN-5 does not tell the two apart either. Found 2026-12-23 while checking the design of passkeys. | fixed, RFC-0081 (`2f6b9b22`) |
| CF74 | *History.* **A short storage outage signs people out for good.** `loadFamily` (`session.server.ts`) takes every error of reading a session for a session that does not exist. When an access token expires during the outage, core refuses the renewal as `unknown-session` and clears the cookie, though the session is still stored. The person has to sign in again. AUTHN-7 keeps the session when the provider fails and says nothing about storage failing. It predates RFC-0081. Found 2026-12-23 by its check. | fixed, RFC-0082 (`1e76a5a0`) |
| CF75 | *History.* **Anyone can delete JSON files of the default bucket, without signing in.** A sign-out needs no session and deletes the one its cookie names. The cookie is not signed, and core put the identifier into the object's path as it came. `../roles` names the roles manifest, `../../../content/x` any object `content/x.json`. Shown 2026-12-23 against memory storage. In every release of `core` from 0.1.0 to 0.9.0. No statement said what a cookie may name. | fixed, RFC-0083 (`806f54b6`) |
| CF76 | *History.* **Somebody with the right details gets an error page, while sessions cannot be stored.** Breaks AUTHN-5, which knows five outcomes of a failed sign-in. Nothing caught an error of `openSession` or of `resolvePrincipal` in `signIn.server.ts`, so `/login` answered 500. Nobody is signed in. Found 2026-12-24 by reading. It predates RFC-0079. | fixed, RFC-0079 (`eb06e2c1`) |

### Open questions

| # | Question | Recommendation |
| :-- | :-- | :-- |
| CQ1 | Where are failed sign-ins limited (CF1)? Moved from `configuration.md` Q5. A prerequisite of every self-owned identity store in production (`identities.md` IU5). | In core, before any provider is called, per normalized email and per client address, with the counters in the database service. It then covers every adapter, and a managed provider's per-IP protection stops seeing the server as one abusive client. Needs its own decision: the client address depends on the hosting layer's forwarding header. *Answered 2026-10-02 by CU4 and CD7: in core, but per pair of email and address and per address, with the counters in the default bucket.* |
| CQ2 | How are users created and changed from the CMS? Moved from `configuration.md` Q6. | When core has user management screens: an optional capability (CD1) with create, set password, change email, disable and delete, which the array adapter does not offer; plus a CLI command for the first user, who cannot sign in to create themselves. |

### History

*History.* From RFC-0030 until RFC-0079, `authenticate(email, password)` answered an `Identity` or a
`Rejection`, whose reasons were `credentials`, `disabled` and `second-factor-required`, and core called it
on the providers one at a time, in key order. It stopped at the first `Identity`, or at the first
`Rejection` other than `credentials`. Every rejection reached the user as `invalid-credentials`.

*History.* `authenticate(email, password) → Identity | null` was the whole contract from the
monorepo's start through the 2026-09 redesign, which kept it unchanged (`configuration.md` History).
`Identity.subject` replaced the email as what authorization binds to, so that a reassigned address
cannot inherit its previous holder's permissions. Until 2026-10-02 the contract was described only in
`configuration.md`, by its signature.

### Verification

`@genoacms/conformance`'s authentication suite (CONF-4) runs against the in-memory adapter, the
array adapter, the adapter written for core's `e2e` runs and, in contract runs, the Identity Platform
adapter, each with a fixture of an identity that signs in and, where the adapter can hold one, a disabled
identity. It checks AUTHN-2 and AUTHN-4;
AUTHN-3 needs a failing service, so each adapter checks it by fault injection in its own tests, and the
array adapter has none. Core's part (AUTHN-5 to AUTHN-7) is tested at `unit`, with the host and the
storage replaced, and at `e2e`, through the login form and the session cookie of core built and
served with two array providers and one of two steps, the users of each server run given in its environment. The sign-in
limits (AUTHN-8 to AUTHN-11) are tested at `unit`, the counters against memory storage that honors the
write preconditions, and AUTHN-8 and AUTHN-9 also at `e2e`. AUTHN-12 is tested at `e2e` by requesting the admin area's pages without a cookie (RFC-0045). The `e2e` run
cannot make a provider throttle (`too-many-attempts`), and does not remove a provider from the config.

The steps after the first need an adapter that has some. Of the first-party adapters only the Identity
Platform one does, and it runs at `contract`. Two in-memory
adapters of the suite therefore ask for a code: one after a password, and one after an email alone, which
"sends" a code that the test reads. Core's `e2e` runs use an adapter that asks for a code or a backup code
after the password (`packages/e2e-authentication`), written for the tests and never published.
The code from an app is tested against
Identity Platform at `contract`, with a user the run creates, enrols and deletes.

**CS1, falsification audit of RFC-0030's statements (WORKFLOW §6.3), AUTHN-2 to AUTHN-7 and CONF-4,
at `5dcc69f`, 2026-10-02.** An agent that wrote neither the code nor the tests, in a separate
session, made 30 mutations of `providers.server.ts`, `session.ts`, `session.server.ts`,
`auth.server.ts`, the array adapter and the host while their unit tests ran; 14 failed a test. The 16
that passed are CF10 to CF14. Against the suite it ran six adapters that violate AUTHN-2 or AUTHN-4;
five passed it (CF15, in [`conformance.md`](conformance.md)). It found no defect in the code, and one
reading AUTHN-5 leaves open: the table's first two rows both hold when one provider throws
`authentication/throttled` and another fails otherwise, and when a throttled message is
`authentication/throttled` with a suffix. The code answers `too-many-attempts` in both cases. AUTHN-3 was not audited, because
no test carries it. The login route and page were not audited, because AUTHN-5 already records them as
unverified (no `e2e` test).

**CS2, falsification audit of AUTHN-5 to AUTHN-7 and CONF-4 as amended (RFC-0030, step 12), at
`f7294c4`, 2026-10-02.** An agent on a different model, which wrote neither the code nor the tests
and was asked to form its mutations before reading CF10 to CF15 and CS1, made 47 mutations of core
and the host; 23 failed a test. It ran 14 adapters that violate AUTHN-2 or AUTHN-4 against the suite;
one failed it. The survivors are CF16 to CF19 and CF20 (in [`conformance.md`](conformance.md)). It
found one defect, CF21. It also reported that integer-like provider keys would break key order; they
cannot, because configuration rule 9 refuses them. Readings the statements leave open: whether the
lookup in order of a family without a provider stops at the first `Identity`, and whether a throw
from one provider fails it when another returned an `Identity` (the code stops at the first
`Identity`, and fails at the first throw it reaches); what sign-in answers with no provider
configured (the code: `invalid-credentials`); and on which channels "logs neither the email nor the
password" holds.

**CS3, falsification audit of AUTHN-5, AUTHN-7 and CONF-4 as amended a second time (RFC-0030,
step 17), at `eea34d9`, 2026-10-02.** A new agent on a different model, which wrote neither the code
nor the tests, made 86 mutations of core and the host; 71 failed a test. It ran 29 adapters that
violate AUTHN-2 or AUTHN-4 against the suite; 8 failed it. It saw some rows of this document's
Findings table by accident before forming its mutations, and named the mutations that might be
influenced. The survivors are CF22 and CF23 (in [`conformance.md`](conformance.md)); it found two
defects, CF24 and CF25. Readings the statements leave open: whether a thrown value that is not an
`Error` can be throttled; whether `login` may normalize the admitted identity; that "on any
channel" cannot be observed by a test that watches the console alone; whether the `concurrent` path,
which does not revalidate, is meant to carry the stored email; what "as returned" means for
surrounding whitespace; whether an email differs from the same email in another case (AUTHN-2); and
that "each time" in CONF-4 is bounded only by how often the suite asks.

**CS4, falsification audit of the clauses RFC-0030's third amendment changed, at `0c20ed9`,
2026-10-02.** A new agent on a different model, which wrote neither the code nor the tests, made 31
mutations of core; 9 failed a test, 2 were equivalent, and the 20 that passed are CF27. It ran 12
faulty adapters against the suite: those it lets through, and those it catches only in some runs, are
CF28 (in [`conformance.md`](conformance.md)). It found the defects CF26 and CF29. It saw some rows of
the Findings table by accident, and says it did not use them. By the author's decision, CF26 and
CF29 are fixed on RFC-0030, and CF27 and CF28 are left to a later RFC. Readings the statements leave
open: whether a provider's own thrown message, which core logs, may contain the email; whether "the
email" in AUTHN-5's logging rule is the typed one or the returned one; whether "as returned" in
AUTHN-7 covers the email stored in the family; whether an `Identity` may carry other fields; and
whether a provider may throttle the right password after the suite's many wrong ones.

**CS5, drift audit (WORKFLOW §6.3) of AUTHN-1 to AUTHN-7, CONF-1 and CONF-4 against
`@genoacms/contracts`, `@genoacms/conformance` and `@genoacms/authentication-adapter-array`, at
`9f43931`, 2026-10-08.** An agent that wrote neither the code nor the tests compared each statement
with the code and the tests it names, and re-checked the Findings of this document and of
[`conformance.md`](conformance.md). Core's code (AUTHN-5 to AUTHN-7) was outside its scope: it
checked only that their tests exist and carry their IDs, and did not re-check CF27. It found CF31 to
CF41, and found CF8 partly out of date. AUTHN-1, CONF-1 and the rest of AUTHN-2, AUTHN-4 and CONF-4
showed no drift. [`adapter-model.md`](adapter-model.md), which has no statements, differs from the
package in its diagram (the authentication suite, contracts' dependency on `@genoacms/internal`), in
`svelteKitAdapter`'s type, in what the package's doc comments add to `AdapterContext` and
`DeployContext`, in `define*` freezing the descriptor, and in `defineRuntime` and
`defineDeployProcedure`; these are left to its restructuring.

**CS6, falsification audit of AUTHN-2 to AUTHN-7 and CONF-4, and a reading of AUTHN-8 to AUTHN-11 (RFC-0031, draft), at `9f43931`, 2026-10-08.** An agent that wrote neither the code nor the tests, having read the Findings tables first, made 21 mutations of core and 6 of the array adapter, the CONF-4 suite's subject; 13 failed a test. The counterexamples are CF42, and CF43 in [`conformance.md`](conformance.md). AUTHN-3 was not audited, because no test carried it then. The `e2e` level was not run. Readings the statements leave open: whether a provider is called once per attempt (AUTHN-5, AUTHN-7); an answer that is both an `Identity` and a `Rejection`; what the user sees when authorization throws; and, for RFC-0031, the window's boundary, a malformed counter against "cannot be read", a failing clear, and the RFC's AUTHN-5 delta missing from this document. The full report is `docs-audit/falsification-rfc-0030-0032.md`.

**CS7, review and falsification audit of AUTHN-3, AUTHN-4 (the array adapter) and CONF-4 as changed by RFC-0033, by an agent on another model (Sonnet) that wrote neither the code nor the tests, of the uncommitted implementation of RFC-0033, 2026-10-09.** 29 mutations; 9 passed every test. It found one defect: an entry that is not an object made `create` throw a `TypeError`, not an `authentication/` error; the author decided that such an entry counts as one without a subject. The rest were gaps: the order of the subject and password checks, an empty subject, an empty password, and CONF-4 transforms no mutant pinned. RFC-0033 fixed the defect and added the tests before `c357deb`, and a re-check killed each. Removing the cut-at-start or cut-at-end transform still passes, because the near misses remove the same characters.

**CS11, falsification audit of AUTHN-2, AUTHN-5, AUTHN-8 to AUTHN-11, AUTHN-13, `signing.md` POL-1 and POL-3, `authorization.md` TIR-3, `adapter-model.md` MOD-1 to MOD-4 and MOD-6, `conformance.md` CONF-1, CONF-4 and CONF-6, and `adapter-gcp/authentication-identity-platform.md` AUTH-8 as RFC-0031 (`a0d23228`) and RFC-0062 (`4dcc3bbc`) changed them, 2026-12-12.** Run by a fresh agent on another model (Opus) that wrote none of the code, with 128 targeted mutations (61 on RFC-0031: 54 killed, 3 equivalent, 4 gaps; 67 on RFC-0062: 56 killed, 4 equivalent, 7 gaps; 0 normative-breaking code defects). Found two CONF-4 wording mismatches (fixed in `conformance.md`: unknown-subject throttling and excluding `secondFactor`'s subject from unknown-subject checks) and one low-risk logging leak (`limits.server.ts` naming the counter hash path on retry exhaustion, changed to log only `'pair'` or `'address'` in `a3d92c4f`). Closed all 11 test gaps plus `Headers` serialization in `AUTH-8` in `a3d92c4f` (`limits.server.test.ts`, `auth.server.test.ts`, `policy.server.test.ts`, `authentication-adapter-array/src/descriptor.test.js`, `conformance/test/mutants/authentication.js`, `adapter-gcp/src/authentication/identity-platform/runtime.test.ts`).

## Specification

### Types

#### AUTHN-1 · Identity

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

#### AUTHN-2 · Signing in, step by step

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

AUTHN-18 adds a second kind of `Step`, and `credential` to a `Submission`.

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

#### AUTHN-3 · Failures throw

An adapter that cannot decide, because its service failed, refused to answer or is misconfigured,
throws an `Error` whose message starts with `authentication/`, such as
`authentication/provider-failed: <message>`. This holds for its construction too: a runtime's `create`
that refuses its options or its resolved credentials throws such an error. It never reports a failure
as a `Rejection`, or as `null` from `getIdentity`. No message the adapter composes contains an email,
a password, any other value the user entered or a `state`, from its arguments or from its
configuration.

- Test: `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts`, `packages/authentication-adapter-array/src/runtime.test.js`
- Level: unit

#### AUTHN-4 · getIdentity

`getIdentity(subject)` returns the `Identity` of a subject that exists and could sign in now, with its
current email, and `null` for a subject that is unknown, deleted or disabled.

- Test: `packages/contracts/src/authentication/types.test-d.ts`, `packages/authentication-adapter-array/src/runtime.test.js`, `packages/conformance/src/authentication.js`
- Level: unit, conformance

#### AUTHN-14 · passwordSignIn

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

#### AUTHN-18 · The webauthn step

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
`signIn` holds one is left out as one that does not follow AUTHN-2 (AUTHN-15).

**In the browser.** The page hands `request` unchanged to `navigator.credentials.get()`, converted with
`PublicKeyCredential.parseRequestOptionsFromJSON()`. It does so as soon as the step is shown, and again whenever the
user presses the button with the option's label. A new request ends the one before it, and so does leaving the
step. After a failure that keeps the step (AUTHN-16), only the button starts it again. The button is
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
that lacks a field (AUTHN-5). The submission of a form never carries a `credential`.

- Test: `packages/contracts/src/authentication.test.js`, `packages/contracts/src/authentication/types.test-d.ts`, `packages/core/src/lib/script/auth/submission.test.ts`, `packages/core/src/lib/script/auth/pendingSignIn.test.ts`, `packages/core/src/lib/script/auth/providers.server.test.ts`, `packages/core/src/lib/script/auth/signIn.server.test.ts`, `packages/core/src/lib/script/auth/webauthn.browser.test.ts`, `packages/core/src/routes/login/login.browser.test.ts`, `packages/core/src/routes/login/withoutJavaScript.test.ts`, `packages/core/e2e/passkeys.test.ts`
- Level: unit, e2e

### Core

#### AUTHN-5 · Sign-in

A sign-in goes to one provider, the one whose entry of the login page the user submitted (AUTHN-15).
Core never calls another provider for it. A submission is one submitted form, on the first screen or on a
later step (AUTHN-16). For each, core:

1. refuses it with `sign-in-expired`, calling no provider, when it names a provider the config does not
   hold or an option that was not offered, or lacks a field of the option's form;
2. checks the limits (AUTHN-8);
3. calls the provider's `respond` once, with the fields of the form and nothing else. For a `webauthn` step, it
   is called with the credential instead (AUTHN-18). A `code` loses its whitespace. Every other value is passed as typed.

A request to `/login` with a valid session is answered with a 303 redirect to `/dashboard`. A submission is
then not processed, and the session stays as it is.

The provider's answer decides what follows:

| Answer | Outcome |
| :-- | :-- |
| an `Identity` whose principal key the authorization data knows | signed in |
| an `Identity` it does not know while only the declarations are in effect (`authorization.md` TIR-3) | `sign-in-unavailable` |
| any other `Identity` | `invalid-credentials` |
| a `Challenge` | the next step (AUTHN-16) |
| a `Rejection` for `credentials` or `disabled` | `invalid-credentials` |
| a `Rejection` for `unsupported-step` | `unsupported-step` |
| a `Rejection` for `expired` | `sign-in-expired` |
| an error whose message starts with `authentication/throttled` | `too-many-attempts` |
| any other error, or an answer that is none of the three | `sign-in-unavailable` |

When core cannot ask the authorization data whether it knows an `Identity`, or cannot store or sign the session, the
outcome is `sign-in-unavailable` too. The browser gets no session, no counter changes (AUTHN-9), and
the cause is logged.

The principal key is `<provider>:<subject>` (`authorization.md` RES-1). An `Identity` whose subject starts
with `agent:` is never admitted (`agent-access.md` AGT-4), and fails as an unknown one does. An
`Identity` is an object with a non-empty string `subject` and a string `email`. A `Challenge` that cannot be
signed as JSON (`signing.md` ENV-2) is not a valid answer. An answer that is more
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

#### AUTHN-6 · A session records its provider

The session family created at sign-in records the key of the provider whose `Identity` was admitted.

- Test: `packages/core/src/lib/script/auth/signIn.server.test.ts`, `packages/core/src/lib/script/auth/session.server.test.ts`, `packages/core/src/lib/script/auth/session.test.ts`, `packages/core/e2e/signIn.test.ts`, `packages/core/src/lib/script/auth/ownSession.server.test.ts`
- Level: unit, e2e

#### AUTHN-7 · A refresh revalidates the session

Before it rotates a refresh token, core checks that the session family records a `provider`; a
family recording none is revoked (`provider-unknown`) because a provider-scoped access token cannot
be minted without one (`authorization.md` RES-3). Otherwise core calls `getIdentity` with the
family's subject on the provider the family records, and on no other: its `null` is the result. A family of core's provider
`passkey` that is as old as `passkeys.md` PKY-6 says also revalidates as `null`. A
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

#### AUTHN-8 · Limits before any provider

The **identifier** of a sign-in is the value of its first field of type `email` or `username`, normalized
as `identities.md` IDS-1. It stays the same through every step. Before it calls the provider, core reads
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
(`{ failures: [] }`) because counter objects are not signed (CD7).

- Test: `packages/core/src/lib/script/auth/submission.test.ts`, `packages/core/src/lib/script/auth/limits.test.ts`, `packages/core/src/lib/script/auth/limits.server.test.ts`, `packages/core/src/lib/script/auth/signIn.server.test.ts`, `packages/core/e2e/signIn.test.ts`
- Level: unit, e2e

#### AUTHN-9 · Recording failures

A submission that fails with `invalid-credentials` records its time in each counter that applied to it
(AUTHN-8). A completed sign-in removes the failures of its pair and of its account, and leaves those of
the address. A `Challenge` and every other outcome neither record nor remove anything. A failure to record
or to clear a counter (other than `ObjectNotFoundError` on clear, which is a no-op) is logged without
naming anything the user entered and does not change the sign-in's outcome.

- Test: `packages/core/src/lib/script/auth/limits.server.test.ts`, `packages/core/src/lib/script/auth/signIn.server.test.ts`, `packages/core/e2e/signIn.test.ts`
- Level: unit, e2e

#### AUTHN-10 · The counter objects

Failures are kept in the default bucket, one object per key:

| Key | Object name |
| :-- | :-- |
| pair | `.genoacms/security/sign-in/pair-<h>.json`, `<h>` the lowercase hexadecimal SHA-256 of the UTF-8 bytes of `<identifier>\n<address>` |
| account | `.genoacms/security/sign-in/account-<h>.json`, `<h>` the lowercase hexadecimal SHA-256 of the UTF-8 bytes of `<provider>\n<identifier>` |
| address | `.genoacms/security/sign-in/address-<h>.json`, `<h>` the lowercase hexadecimal SHA-256 of the address's UTF-8 bytes |

The address is what the hosting layer reports as the client address, or `unknown` when it reports
none (`activity.md` ACT-6). An object holds `{ "failures": [<milliseconds since the epoch>, …] }`,
oldest first, keeping only failures within `(now − signInWindowMinutes, now]` and at most as many as
the key's limit. A write is conditional on the object's version as read, or on its absence; on a
precondition failure the object is read again and the write retried, at most three attempts in all.
The objects are not signed.

- Test: `packages/core/src/lib/script/auth/limits.test.ts`, `packages/core/src/lib/script/auth/limits.server.test.ts`
- Level: unit (wanted integration: no live storage integration suite for sign-in counters yet)

#### AUTHN-11 · The limits are security policy

The security policy carries `signInFailuresPerPair` (default 5, an integer from 1 to 100), which also
limits an account (AUTHN-8),
`signInFailuresPerAddress` (default 50, from 1 to 10,000) and `signInWindowMinutes` (default 15, from
1 to 1,440). The `security` stanza of the config seeds them like the policy's other values, and the
security policy screen (`/configuration/security`) edits them alongside the other numeric fields. A
stored policy without them is valid, and takes them from the stanza or the defaults; a value outside
its range is refused as the policy's other values are. While the stored policy is damaged or
unreachable (`signing.md` POL-3), `accessPolicy()` falls back to the default sign-in limits (5, 50,
15) so sign-in remains rate-limited without locking an administrator out on a single mistyped
password during recovery.

- Test: `packages/core/src/lib/script/securityPolicy/policy.test.ts`, `packages/core/src/lib/script/securityPolicy/policy.server.test.ts`
- Level: unit

#### AUTHN-12 · The admin area needs a session

A page of the admin area, `/dashboard`, `/collections`, `/components`, `/configuration` and
`/storage` and every page under them, requested without a signed-in user, is answered with a 303
redirect to `/`, and renders nothing of the page. `/` and `/login` are served without a session.
So is `/passkey` (`passkeys.md` PKY-8).

- Test: `packages/core/e2e/signIn.test.ts`, `packages/core/e2e/passkeys.test.ts`
- Level: e2e

#### AUTHN-15 · The login page

`/login` offers one **entry** for each option in the `signIn` of each provider: providers in key order,
the options of each in their own order. One entry is open and shows its step. The others are listed by
name below it, and choosing one opens it. With a single entry, the page shows its step and no list.

| Case | An entry's name |
| :-- | :-- |
| one provider is configured | the option's `label` |
| several, and this one has one option | the provider's label |
| several, and this one has several options | `<provider's label>: <option's label>` |

A provider's label is the `label` of its entry in the config, or its key (`configuration.md` CFG-3).
Core's provider `passkey` comes after the configured ones (`passkeys.md` PKY-4).

Each entry has an address of its own: `/login?provider=<key>&option=<id>`, both URL-encoded. The entry
that is open is the first of these that is offered:

1. the one the address names, `option` being the provider's first when absent;
2. the one last submitted in this browser, which the browser alone remembers, unless the user has begun
   to type;
3. the first.

Choosing an entry and signing in through a form work without JavaScript, and then rule 2 does not apply.

A provider that cannot be constructed, or whose `signIn` does not follow AUTHN-2, is left out and logged
with its key. When no entry remains, the page says that signing in is unavailable and shows no form. With
more than one entry, `invalid-credentials` on a first screen also suggests another way to sign in.

- Test: `packages/core/src/lib/script/auth/entries.test.ts`, `packages/core/src/lib/script/auth/loginPage.server.test.ts`, `packages/core/src/lib/script/auth/providers.server.test.ts`, `packages/core/src/routes/login/login.browser.test.ts`, `packages/core/e2e/signIn.test.ts`, `packages/core/src/lib/script/auth/passkeySignIn.server.test.ts`
- Level: unit, e2e

#### AUTHN-16 · A sign-in of several steps

When a provider answers with a `Challenge`, core keeps a **pending sign-in** and shows the challenge's
options: the first one open, the others listed below it by their labels. A pending sign-in is not a
session, and a request that carries one counts as signed out.

It is a signed envelope (`signing.md` ENV-1) of type `genoacms.pendingSignIn.v1` in the default bucket,
at `.genoacms/security/sign-in/pending-<h>.json`. `<h>` is the lowercase hexadecimal SHA-256 of
the UTF-8 bytes of its token, which is 32 random bytes in base64url without padding. The browser holds the token alone, in the session
cookie (`cookieName`, with the attributes a session has) until it expires. The `state` never reaches it. The payload is:

```ts
interface PendingSignIn {
  provider: string             // the provider's key
  identifier: string | null    // AUTHN-8; null when no step so far named the user
  passwordAccepted: boolean    // whether the account counter applies (AUTHN-8)
  challenge: Challenge         // the members AUTHN-2 and AUTHN-18 name, and no others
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
| refused with `sign-in-expired` before the provider is called (AUTHN-5) | deleted with the cookie, and the first screen shown with the outcome |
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

#### AUTHN-17 · How a form is shown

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

#### AUTHN-19 · The session a cookie may name

The session cookie is not signed, so anyone can write one. Core takes a session identifier from it only when
it has the form of those core makes: a UUID in lowercase, as `crypto.randomUUID()` returns it.

A cookie with any other identifier is read as one without a refresh token: its access token alone decides
whether the request is signed in. Core reads, writes and deletes no session object for it, and a sign-out
clears the cookie. To the session store, such an identifier names no session, whoever passes it.

- Test: `packages/core/src/lib/script/auth/sessionId.server.test.ts`
- Level: unit

#### AUTHN-13 · The array adapter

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
- It signs in through `passwordSignIn` (AUTHN-14), matching `email` and `password` strictly (`===`,
  case-sensitive), and never answers with a `Challenge`.

- Test: `packages/authentication-adapter-array/src/runtime.test.js`, `packages/authentication-adapter-array/src/descriptor.test.js`
- Level: unit
