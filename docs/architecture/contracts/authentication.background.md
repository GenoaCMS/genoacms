---
type: background
---

# Authentication contract: background

Why [`authentication.md`](authentication.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-2

**Core revalidates a session with `getIdentity` at each refresh (F-5).** SIGNIN-4, SIGNIN-6,
SIGNIN-7.
*Why:* a user disabled or deleted at the provider is then signed out at the next refresh, within the
access token's lifetime, rather than when the session family expires. Every adapter can look a subject
up: the array adapter in its list, Identity Platform with `accounts:lookup`, a self-owned store by key.
*Cost:* each refresh is a call to the provider. While the provider is unavailable, refreshes fail, so
a user whose access token expires cannot continue until it is back, though the session is kept and
resumes afterwards. A session family has to record the provider that signed it in; families from
before have no record and end at their next refresh, because two providers holding the same subject
(`identities.md` IDENTITY.D-4) cannot be told apart.

### D-3

**A rejection carries its reason; users see one message for a wrong password and a disabled account.** SIGNIN-2, SIGNIN-5.
*Why:* operators learn from the log why sign-ins fail (a disabled account, a step the adapter cannot
offer), while users, and anyone guessing, learn nothing that tells an existing
account from a missing one. An adapter that cannot tell the reasons apart reports `credentials`,
so every adapter can implement it.
*Cost:* a second step shows that the password was right, and so does `unsupported-step`. Every service
with a second factor tells as much, and someone who holds the password learns nothing else. A reason other than `credentials` is reported only once the password is known to be right,
so it never helps someone guessing passwords; for managed providers that depends on what the
provider checks first (`adapter-gcp/authentication-identity-platform.md` GCP.S-1b).

### D-21

**A step says what the user does, not which factor it is (U-24, U-26).**
SIGNIN-2, SIGNIN-14, SIGNIN-16 to SIGNIN-18. An adapter declares its first screen and answers each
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
*Cost:* it breaks every adapter, third-party ones included, once more after D-3. A new kind of
interaction, such as approving on a phone or going to another site, needs a kind of step in core.
Adapters bring no markup of their own: third-party code would run on the page that takes passwords, and
every adapter would depend on core's UI. `respond` is one function for every step, so an adapter with
several steps branches on `option`.

### D-22

**The user picks the provider, and only that provider is asked (U-25, F-3).**
SIGNIN-5, SIGNIN-15. The login page lists what every provider offers, in the order of the config. The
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

### D-23

**A sign-in under way is kept in the default bucket, signed, and the browser holds a token for it.** SIGNIN-16.
*Why:* between two steps something has to remember the provider and the service's proof of the first
step. Firebase Hosting and Google Cloud CDN forward one cookie only, so it travels in the session
cookie, whose 4096 bytes may not hold what a service returns (Google's proof has 183 characters, other
services may return more). On the server, it can also be ended at once. The object is signed because an adapter
trusts its `state`, which may name the account: whoever could write an unsigned one could sign in as
anybody. This is the reason sessions are signed.
*Cost:* each further step costs a few more calls to storage. An abandoned one leaves
an object behind until the lifecycle rule of D-7 removes it. For a passkey, pressing the button is the first step, so
anybody can leave such objects without signing in, and no limit counts them (SIGNIN-8). A counter per address
would add a read and a write to every honest start, and would not stop somebody with many addresses. An instance
under such an attack needs a limit in front of the CMS. Whoever can read the bucket can read the
`state`, which is why it never holds a code (SIGNIN-2). Ten minutes is a compromise between slow mail
and an unattended browser. Core reads a pending sign-in and deletes it in two calls. The same step submitted twice
at the same moment is therefore answered twice, and a right code can open two sessions. That takes the browser's
token and a right code, so it gets nobody past a step. Accepting a code once is the service's part (U-26), as
Google does (`adapter-gcp/authentication-identity-platform.md` GCP.S-1g).

### D-24

**Wrong codes are limited per account, whatever their address (F-1).** SIGNIN-8,
SIGNIN-9.
*Why:* a code has six digits, and a service may accept several at a time. Its own throttle may be short:
Google's stops an account for seconds (`adapter-gcp/authentication-identity-platform.md` GCP.S-1g). Someone who holds the password
and many addresses would meet only the limits of each address (D-7). The limit counts only steps that
follow an accepted password, so a stranger cannot lock an owner out with it: it takes the password.
*Cost:* the owner is locked out of the second step for as long as someone with their password keeps
guessing. That is the better failure, and the password has to be changed anyway. A sign-in without a
password has no such limit: after an email alone, wrong codes count for the pair and the address only.
Core counts wrong answers, not the messages a service sends: limiting those is left to the service.

### D-25

**Passkeys are a provider of core's own, behind the same contract (U-27).** SIGNIN-18.
[`passkeys.md`](../passkeys.md) decides and specifies it: the document with the keys, the setup link, who
manages passkeys, and what ends a session.
*Why:* a setup link proves that the person received it, where trust on first use gives the account to
whoever types the address first. An initial password needs rules for creating, delivering and changing
it, and can be used until it is changed. Behind the contract, the login page, the pending sign-in and the
limits work as for every other provider.
*Cost:* core holds keys of its own for the first time, and with them the duty to protect them. The
`webauthn` step also serves a service that keeps passkeys itself: there, the service checks the credential
and core keeps no key.

### D-7

**Core limits failed sign-ins per email and address, and per address, before any provider (F-1).**
SIGNIN-8 to SIGNIN-11.
*Why:* a limit in core covers every adapter, the array adapter and self-owned stores included, which
have no abuse protection of their own (`identities.md` IDENTITY.U-5). Keying on the pair of email and address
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

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-2 | Credentials are **user** credentials, not administrator credentials: any user of an instance may have them. The array adapter's conventional secret is `GENOACMS_CREDENTIALS`, and the provider key in the templates is `users`. Moved from the 2026-09 redesign's U14 (`configuration.md` History). | the CLI templates, the config README, core's configs |
| U-3 | 2026-10-02: every adapter implements `getIdentity`, and a rejected sign-in carries its reason. Both are within U-1: every adapter can implement them. | D-2, D-3 |
| U-4 | 2026-10-02: core tries providers one at a time and tells an outage from a wrong password (F-3, F-4). It limits failed sign-ins itself (Q-1): counters in the default bucket, keyed on the pair of email and client address and on the address alone, 5 failures per pair and 50 per address within 15 minutes, as security-policy defaults. | SIGNIN-5, D-7 |
| U-24 | 2026-12-22: signing in is a series of steps that the adapter declares, the first screen included. The contract names what the user does, never a factor or a vendor: a service nobody has thought of yet needs an adapter, not a change to core. It replaces `authenticate(email, password)`. RFC-0079. | D-21; SIGNIN-2, SIGNIN-14, SIGNIN-16 |
| U-25 | 2026-12-23: the user chooses the provider. Trying the providers in key order (U-4) ends, also for providers that all take an email and a password. RFC-0079. | D-22; SIGNIN-5, SIGNIN-15 |
| U-26 | 2026-12-22: a second factor is the service's concern. The service decides who has one and checks it, the adapter passes it on, and core only runs the step. Users enrol outside the CMS. The CMS never does the work of a service: for a code sent by email, the service sends the mail. RFC-0079. | D-21; SIGNIN-16; `adapter-gcp/authentication-identity-platform.md` GCP.D-17 |
| U-27 | 2026-12-23: passkeys follow, after the steps and the second factor. Core keeps the keys, and a person sets up a passkey through a setup link, not by trust on first use and not with an initial password. For any other adapter, a passkey can be a second factor that its service checks (U-26). | D-25; SIGNIN-18; `passkeys.md` PASSKEYS.U-1 to PASSKEYS.U-7 |
| U-22 | 2026-12-12: close remaining contracts, conformance and authentication hygiene findings (`F-67`, `F-34`, `F-27`, `F-28`, `F-35`, `F-36`, `F-38`, `F-39`, `F-41`, `F-43`, `GCP.F-34`): move adapter-model type tests into Vitest `.test-d.ts`, specify and tighten `isRejection` to the three valid reasons, validate array-adapter entries strictly (string subject/email, no duplicate emails/subjects), strengthen the authentication conformance suite (deterministic email/newline variants, optional `secondFactor` fixture, non-constant throttling requirement, allow alternating `disabled`/`credentials`, rename mutant test to `CONFORMANCE-6`, update README), and close the remaining core and GCP auth test gaps (RFC-0062). | SIGNIN-2, SIGNIN-3, SIGNIN-4, SIGNIN-5, SIGNIN-7, CONFORMANCE-1, CONFORMANCE-4, CONFORMANCE-6, ADAPTER-1 to ADAPTER-4, ADAPTER-6, GCP.SIGNIN-8 |

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-1 | *History.* **Nothing limited failed sign-ins.** Core called every authentication provider for every attempt, with no count per email or per client. Behind a managed provider, the provider's own abuse protection sees one client, the server, so it either throttles everyone together or nobody (`adapter-gcp/authentication-identity-platform.md` GCP.S-1c). Moved from the 2026-09 redesign's F20 (`configuration.md` History). | fixed, RFC-0031 (`a0d23228`) |
| F-3 | *History.* **Every password is sent to every provider.** Core calls `authenticate` on all providers at once and takes the first `Identity` in key order (`core/src/lib/script/providers.server.ts`, `callProvidersFunction`). A user of one provider therefore sends their password to every other, and each provider's own lockout counts attempts meant for another. Found 2026-10-02. RFC-0030 tried the providers one at a time and stopped at the first that knew the user, so a user of a later provider still reached every earlier one. U-25 ended the trial. | mitigated, RFC-0030; fixed, RFC-0079 |
| F-4 | *History.* **A provider failure reads as a wrong password.** Core keeps only the results of providers that did not throw, and `authenticateAndAuthorize` turns any error into no identity (`core/src/lib/script/auth/auth.server.ts`). An outage of the only provider is reported as `invalid-credentials`, which defeats GCP.SIGNIN-7 and IDENTITY.STORE-5. Found 2026-10-02. | fixed, RFC-0030 |
| F-5 | *History.* **A disabled or deleted user keeps an open session until its family expires.** A refresh does not ask the provider (`core/src/lib/script/auth/session.server.ts`, `refreshSession`). The only immediate revocation is removing the user's role assignments. | fixed, RFC-0030 |
| F-10 | *History.* **A refresh can skip revalidation and every test still passes.** Core's tests of `renewSession` replace both `refreshSession` and `revalidate`, and `refreshSession`'s tests pass their own callback, so nothing checks how the two are joined. A refresh that never calls `getIdentity`, which brings F-5 back; one that asks every provider in place of the recorded one; one that catches a provider failure, clears the cookie and treats the request as anonymous; and one whose renewed access token carries no email all pass every test. Shown 2026-10-02 by S-1. SIGNIN-7. | fixed, RFC-0030 |
| F-11 | *History.* **The recorded provider is tested only at sign-in, and against the conventional key.** A rotation that drops `provider` from the family passes every test, so after the first refresh the family is revalidated against every provider. `login` passing the fixed key `array` in place of the key `signIn` returned passes too, because the test's provider is named `array` (U-2). Shown 2026-10-02 by S-1. SIGNIN-6, SIGNIN-7. | fixed, RFC-0030 |
| F-12 | *History.* **Parts of the sign-in trial that no test checks.** Each of these passes every test. (1) A stopping rejection after an earlier provider threw fails as `sign-in-unavailable`; SIGNIN-5's table says `invalid-credentials`. (2) `too-many-attempts` only when every provider that threw was throttled, rather than any. (3) Any message containing `throttled` read as throttled, for example `authentication/provider-failed: 429 throttled`. (4) Rejections other than `credentials` not logged, which are the reasons D-3 logs for operators. (5) Only the last provider's failure logged. (6) The host's `authenticationProviderKeys` sorted, because host test 13's keys, `first` and `second`, are already in sorted order; RFC-0030 described them as `b`, `a`. Shown 2026-10-02 by S-1. SIGNIN-5. | fixed, RFC-0030 |
| F-13 | *History.* **Revalidation of a family without a provider is checked with one answering provider and no failure.** A lookup that skips a provider that throws and goes on to the next passes every test. It ends a session because of an outage when the later providers return `null`, which SIGNIN-7 forbids. A lookup that takes the last `Identity` in key order also passes. Shown 2026-10-02 by S-1. SIGNIN-7. | fixed, RFC-0030 |
| F-14 | *History.* **The array adapter's `getIdentity` is tested only with its own subject and an unknown one.** A `getIdentity` that also matches an entry's email, returning that entry for a subject that does not exist, passes every test and the suite, whose unknown subject cannot be an email. Shown 2026-10-02 by S-1. SIGNIN-4. | fixed, RFC-0030 |
| F-16 | *History.* **Parts of the sign-in trial that S-2 found untested.** Each of these passes every test. (1) The providers tried in sorted key order, because the trial's ordering tests use keys already sorted. (2) A `second-factor-required` rejection not stopping the trial, or not logged. (3) A message that does not start with `authentication/throttled`, such as `authentication/rate-limited`, read as throttled. (4) Two failures, neither throttled, answering `invalid-credentials`. (5) A throttled failure before a stopping rejection answering `too-many-attempts`, where SIGNIN-5 says `invalid-credentials`. (6) A provider that fails to construct logged nowhere. (7) The email or password logged through `console.info` or `console.log`, which the tests do not watch. (8) The provider's `Identity` altered, its email lowercased, before `login` sees it. Shown 2026-10-02 by S-2. SIGNIN-5. | fixed, RFC-0030 |
| F-17 | *History.* **`login`'s joins to authorization and to the session are tested with one scenario each.** `login` asking authorization about the email in place of the subject passes, because the mocked `resolvePrincipal` ignores its argument. Starting a session family before the authorization check, and leaving it behind when the check fails, passes the test of that case, which checks only the cookie. Recording the last configured key in place of the admitting provider passes, because the mocked `signIn` always admits `b`, the last key. Shown 2026-10-02 by S-2. SIGNIN-5, SIGNIN-6. | fixed, RFC-0030 |
| F-18 | *History.* **Parts of revalidation that S-2 found untested.** Each of these passes every test. (1) When the recorded provider returns `null`, the other providers asked and the session kept. (2) `renewSession` passing the last configured key in place of the family's provider, or, for a family without one, the first key in place of every provider: the test family's provider is `b`, the last key. (3) The lookup in order using sorted keys. (4) A throw from an earlier provider swallowed when a later one returns an `Identity`, and a failure whose message contains `throttled` read as `null`, which ends the session because of an outage. (5) The renewed token carrying the old email when `getIdentity` returns an empty one, or a lowercased email. Shown 2026-10-02 by S-2. SIGNIN-7. | fixed, RFC-0030 |
| F-19 | *History.* **Host test 13 cannot see late construction or a cut list.** Reading `authenticationProviderKeys` may start constructing every provider in the background, because the test checks what was loaded synchronously. Returning only the first two keys passes, because the manifest has two providers. Shown 2026-10-02 by S-2. SIGNIN-5. | fixed, RFC-0030 |
| F-21 | *History.* **A gone identity's family can stay in storage.** When `getIdentity` returns `null`, `refreshSession` calls `revokeSession`, which swallows every failure of the delete, and answers `identity-gone`; core clears the cookie. If the delete failed, the family and its current token remain valid, and a copy of the token refreshes again once the provider knows the subject again. SIGNIN-7 says core revokes the family. No test covers a failing delete. Found 2026-10-02 by S-2. | fixed, RFC-0030 |
| F-22 | *History.* **Parts of sign-in and revalidation that S-3 found untested.** Each of these passes every test. (1) A message that contains `authentication/throttled` without starting with it read as throttled. (2) The email or password written to `process.stdout` or `process.stderr`, or through `console.dir` or `console.table`, or logged by `login`, which the tests do not watch at all. (3) `login` lowercasing the admitted identity's email before the token, and the renewed token's email trimmed. (4) `refreshSession` handing the revalidation another family, or another subject, than the one it read: core's tests replace either `refreshSession` or `revalidate`, so the whole chain is never run. (5) Revalidation skipped after a few rotations: only the first two are tested. (6) With no provider configured, a family without a provider failing instead of revalidating as `null`. Shown 2026-10-02 by S-3. SIGNIN-5, SIGNIN-7. | fixed, RFC-0030 |
| F-24 | *History.* **A refresh that loses its write race carries the old email.** After `revalidate` returned an `Identity`, a conditional write that fails makes `refreshSession` answer `concurrent` with the email of the family it read, not the one `getIdentity` returned; the renewed access token carries that email until the next refresh. SIGNIN-7 says the renewed token carries the email `getIdentity` returned. No test makes the write fail after a successful revalidation. Found 2026-10-02 by S-3. | fixed, RFC-0030 |
| F-26 | *History.* **A malformed rejection stopped the trial.** `{ rejected: 'bogus' }`, or a `rejected` that is not a string, passed as a `Rejection`: the trial stopped and the sign-in failed as `invalid-credentials`, where SIGNIN-5 makes it a failure that moves on. The provider's value was also logged. Found 2026-10-02 by S-4. | fixed, RFC-0030 |
| F-27 | *History.* **Parts of the third amendment that S-4 found untested.** Each passes every test: `isIdentity` loosened (an empty or non-string subject, a non-string email); an invalid `getIdentity` answer in the lookup in order skipped or ending the lookup; the email logged on other branches than the tested ones; the identity or the renewed email normalized (NFKC, whitespace collapsed, trimmed, lowercased) on paths whose test emails have nothing to normalize; revalidation skipped after the sixth rotation, or on every seventh; the family's subject trimmed before revalidation. Shown 2026-10-02 by S-4. SIGNIN-5, SIGNIN-7. | fixed, RFC-0062 (`4dcc3bbc`) |
| F-30 | *History.* **A user with a second factor enrolled cannot sign in with Identity Platform.** The contract had one step, so a user who enrolled a factor in another client of the project was locked out of the CMS and saw wrong credentials. Since RFC-0079 the contract has further steps and core shows them, and since RFC-0080 the adapter asks for the code from an app (`adapter-gcp/authentication-identity-platform.md` GCP.SIGNIN-4, GCP.SIGNIN-11). A user with only a phone number still cannot sign in (GCP.U-17). | fixed for a code from an app, RFC-0079, RFC-0080 |
| F-31 | *History.* **The array adapter's construction errors carry no `authentication/` prefix, and one names emails from its credentials.** `create` throws `missing-credentials` for a value that is not a list, and `missing-subject: <emails>` naming every entry without a subject. The host rethrows the error unchanged and tries the construction again at each sign-in, and core logs it with the provider's key, so a user who types the email of such an entry has that email written at every attempt. SIGNIN-3 does not say whether construction is covered; SIGNIN-5 forbids the email in a line core writes. Found by reading, not run. Found 2026-10-08 by S-5. SIGNIN-3, SIGNIN-5. || fixed, RFC-0033 |
| F-32 | *History.* **The array adapter's `getIdentity` finds an entry that cannot sign in.** `create` checks only that each entry has a subject, so an entry without a string password is accepted: `authenticate` never admits it, but `getIdentity` returns its `Identity`. Removing a user's password does not end their sessions at the next refresh; removing the entry does. SIGNIN-4 answers with an `Identity` only for a subject that could sign in now. Found 2026-10-08 by S-5. SIGNIN-4. || fixed, RFC-0033 |
| F-33 | *History.* **`@genoacms/contracts`' tests and type checks do not run in CI.** The `unit` level excludes `test/**`, where all of the package's tests are, no other level lists the package, and CI runs no `check` script. SIGNIN-2 names `packages/contracts/test/authentication.test.js` at `unit`, and `adapter-model.md` says the types are checked with `tsc --strict`. SIGNIN-2 passes the results check through the array adapter's test alone. Found 2026-10-08 by S-5. SIGNIN-2. || fixed, RFC-0033 |
| F-34 | *History.* **`isRejection` is exported, unspecified, and accepts any `rejected` value.** `isRejection({ rejected: 'bogus' })` is true. Core adds its own check of the reason (F-26); a consumer that relies on the helper alone does not. The only test in `@genoacms/contracts` carrying SIGNIN-2 checks this helper, with one valid rejection and one identity. Found 2026-10-08 by S-5. SIGNIN-2. | fixed, RFC-0062 (`4dcc3bbc`) |
| F-35 | *History.* **No test checks that `second-factor-required` is reported only for the right password.** None of the files SIGNIN-2 names holds an identity that requires a second factor: the suite's fixture has a valid and a disabled identity, and the array adapter cannot produce the reason. An adapter that answers it before checking the password passes every test. Found 2026-10-08 by S-5. SIGNIN-2, D-3. | fixed, RFC-0062 (`4dcc3bbc`) |
| F-36 | *History.* **The array adapter's behavior that no statement covers.** `create` refuses a value that is not a list and an entry whose subject is falsy, and accepts a subject that is not a string, such as `1`, whose `Identity` core then counts as a thrown failure. Duplicate emails and subjects are accepted and the first entry wins: with two entries sharing a subject, `authenticate` through the second returns its email and `getIdentity` the first's, so the renewed access token's email changes at the first refresh. Emails match exactly, case included. The descriptor's `validate` refuses every option other than `credentials`. The adapter has no document (*Role*). Found 2026-10-08 by S-5. SIGNIN-2, SIGNIN-4. | fixed, RFC-0062 (`4dcc3bbc`) |
| F-42 | *History.* **Parts of sign-in and revalidation that S-6 found untested.** Each passes every test. (1) A family drops its recorded provider after a few rotations, or at the first rotation that changes the email; F-11's test covers only the first rotation, with an unchanged email (SIGNIN-6, SIGNIN-7). (2) A failing authorization check admits the identity, because the tests only let `resolvePrincipal` resolve (SIGNIN-5). (3) The throttled prefix matched ignoring case (SIGNIN-5). (4) The email trimmed on the grace-window path, which F-27 does not name (SIGNIN-7). Shown 2026-10-08 by S-6. || fixed, RFC-0033 |
| F-25 | *History.* **A provider that answers `null` to `authenticate` crashes the sign-in.** `isRejection(null)` is false, so `signIn` reports `signed-in` with no identity, and `login` throws a `TypeError` reading its subject: the user sees `Login failed`, not one of SIGNIN-5's three messages. The provider violates SIGNIN-2, and a provider written before RFC-0030 does exactly this. Found 2026-10-02 by S-3, by reading. | fixed, RFC-0030 |
| F-73 | *History.* **Somebody with the right password is told that their details are wrong, while the stored accounts cannot be read.** Core takes a stored account it cannot look up for an unknown one: resolution then knows only declared principals (`authorization.md` ACCESS.DECLARATION-3), and core's sign-in ignores that. The reading that rejects a damaged manifest does the same. The attempt counts as a failure, so repeating it can end in `too-many-attempts`. SIGNIN-5 does not tell the two apart either. Found 2026-12-23 while checking the design of passkeys. | fixed, RFC-0081 (`2f6b9b22`) |
| F-74 | *History.* **A short storage outage signs people out for good.** `loadFamily` (`session.server.ts`) takes every error of reading a session for a session that does not exist. When an access token expires during the outage, core refuses the renewal as `unknown-session` and clears the cookie, though the session is still stored. The person has to sign in again. SIGNIN-7 keeps the session when the provider fails and says nothing about storage failing. It predates RFC-0081. Found 2026-12-23 by its check. | fixed, RFC-0082 (`1e76a5a0`) |
| F-75 | *History.* **Anyone can delete JSON files of the default bucket, without signing in.** A sign-out needs no session and deletes the one its cookie names. The cookie is not signed, and core put the identifier into the object's path as it came. `../roles` names the roles manifest, `../../../content/x` any object `content/x.json`. Shown 2026-12-23 against memory storage. In every release of `core` from 0.1.0 to 0.9.0. No statement said what a cookie may name. | fixed, RFC-0083 (`806f54b6`) |
| F-76 | *History.* **Somebody with the right details gets an error page, while sessions cannot be stored.** Breaks SIGNIN-5, which knows five outcomes of a failed sign-in. Nothing caught an error of `openSession` or of `resolvePrincipal` in `signIn.server.ts`, so `/login` answered 500. Nobody is signed in. Found 2026-12-24 by reading. It predates RFC-0079. | fixed, RFC-0079 (`eb06e2c1`) |

## Verification

`@genoacms/conformance`'s authentication suite (CONFORMANCE-4) runs against the in-memory adapter, the
array adapter, the adapter written for core's `e2e` runs and, in contract runs, the Identity Platform
adapter, each with a fixture of an identity that signs in and, where the adapter can hold one, a disabled
identity. It checks SIGNIN-2 and SIGNIN-4;
SIGNIN-3 needs a failing service, so each adapter checks it by fault injection in its own tests, and the
array adapter has none. Core's part (SIGNIN-5 to SIGNIN-7) is tested at `unit`, with the host and the
storage replaced, and at `e2e`, through the login form and the session cookie of core built and
served with two array providers and one of two steps, the users of each server run given in its environment. The sign-in
limits (SIGNIN-8 to SIGNIN-11) are tested at `unit`, the counters against memory storage that honors the
write preconditions, and SIGNIN-8 and SIGNIN-9 also at `e2e`. SIGNIN-12 is tested at `e2e` by requesting the admin area's pages without a cookie (RFC-0045). The `e2e` run
cannot make a provider throttle (`too-many-attempts`), and does not remove a provider from the config.

The steps after the first need an adapter that has some. Of the first-party adapters only the Identity
Platform one does, and it runs at `contract`. Two in-memory
adapters of the suite therefore ask for a code: one after a password, and one after an email alone, which
"sends" a code that the test reads. Core's `e2e` runs use an adapter that asks for a code or a backup code
after the password (`packages/e2e-authentication`), written for the tests and never published.
The code from an app is tested against
Identity Platform at `contract`, with a user the run creates, enrols and deletes.

**S-1, falsification audit of RFC-0030's statements (WORKFLOW §6.3), SIGNIN-2 to SIGNIN-7 and CONFORMANCE-4,
at `5dcc69f`, 2026-10-02.** An agent that wrote neither the code nor the tests, in a separate
session, made 30 mutations of `providers.server.ts`, `session.ts`, `session.server.ts`,
`auth.server.ts`, the array adapter and the host while their unit tests ran; 14 failed a test. The 16
that passed are F-10 to F-14. Against the suite it ran six adapters that violate SIGNIN-2 or SIGNIN-4;
five passed it (F-15, in [`conformance.md`](conformance.md)). It found no defect in the code, and one
reading SIGNIN-5 leaves open: the table's first two rows both hold when one provider throws
`authentication/throttled` and another fails otherwise, and when a throttled message is
`authentication/throttled` with a suffix. The code answers `too-many-attempts` in both cases. SIGNIN-3 was not audited, because
no test carries it. The login route and page were not audited, because SIGNIN-5 already records them as
unverified (no `e2e` test).

**S-2, falsification audit of SIGNIN-5 to SIGNIN-7 and CONFORMANCE-4 as amended (RFC-0030, step 12), at
`f7294c4`, 2026-10-02.** An agent on a different model, which wrote neither the code nor the tests
and was asked to form its mutations before reading F-10 to F-15 and S-1, made 47 mutations of core
and the host; 23 failed a test. It ran 14 adapters that violate SIGNIN-2 or SIGNIN-4 against the suite;
one failed it. The survivors are F-16 to F-19 and F-20 (in [`conformance.md`](conformance.md)). It
found one defect, F-21. It also reported that integer-like provider keys would break key order; they
cannot, because configuration rule 9 refuses them. Readings the statements leave open: whether the
lookup in order of a family without a provider stops at the first `Identity`, and whether a throw
from one provider fails it when another returned an `Identity` (the code stops at the first
`Identity`, and fails at the first throw it reaches); what sign-in answers with no provider
configured (the code: `invalid-credentials`); and on which channels "logs neither the email nor the
password" holds.

**S-3, falsification audit of SIGNIN-5, SIGNIN-7 and CONFORMANCE-4 as amended a second time (RFC-0030,
step 17), at `eea34d9`, 2026-10-02.** A new agent on a different model, which wrote neither the code
nor the tests, made 86 mutations of core and the host; 71 failed a test. It ran 29 adapters that
violate SIGNIN-2 or SIGNIN-4 against the suite; 8 failed it. It saw some rows of this document's
Findings table by accident before forming its mutations, and named the mutations that might be
influenced. The survivors are F-22 and F-23 (in [`conformance.md`](conformance.md)); it found two
defects, F-24 and F-25. Readings the statements leave open: whether a thrown value that is not an
`Error` can be throttled; whether `login` may normalize the admitted identity; that "on any
channel" cannot be observed by a test that watches the console alone; whether the `concurrent` path,
which does not revalidate, is meant to carry the stored email; what "as returned" means for
surrounding whitespace; whether an email differs from the same email in another case (SIGNIN-2); and
that "each time" in CONFORMANCE-4 is bounded only by how often the suite asks.

**S-4, falsification audit of the clauses RFC-0030's third amendment changed, at `0c20ed9`,
2026-10-02.** A new agent on a different model, which wrote neither the code nor the tests, made 31
mutations of core; 9 failed a test, 2 were equivalent, and the 20 that passed are F-27. It ran 12
faulty adapters against the suite: those it lets through, and those it catches only in some runs, are
F-28 (in [`conformance.md`](conformance.md)). It found the defects F-26 and F-29. It saw some rows of
the Findings table by accident, and says it did not use them. By the author's decision, F-26 and
F-29 are fixed on RFC-0030, and F-27 and F-28 are left to a later RFC. Readings the statements leave
open: whether a provider's own thrown message, which core logs, may contain the email; whether "the
email" in SIGNIN-5's logging rule is the typed one or the returned one; whether "as returned" in
SIGNIN-7 covers the email stored in the family; whether an `Identity` may carry other fields; and
whether a provider may throttle the right password after the suite's many wrong ones.

**S-5, drift audit (WORKFLOW §6.3) of SIGNIN-1 to SIGNIN-7, CONFORMANCE-1 and CONFORMANCE-4 against
`@genoacms/contracts`, `@genoacms/conformance` and `@genoacms/authentication-adapter-array`, at
`9f43931`, 2026-10-08.** An agent that wrote neither the code nor the tests compared each statement
with the code and the tests it names, and re-checked the Findings of this document and of
[`conformance.md`](conformance.md). Core's code (SIGNIN-5 to SIGNIN-7) was outside its scope: it
checked only that their tests exist and carry their IDs, and did not re-check F-27. It found F-31 to
F-41, and found F-8 partly out of date. SIGNIN-1, CONFORMANCE-1 and the rest of SIGNIN-2, SIGNIN-4 and CONFORMANCE-4
showed no drift. [`adapter-model.md`](adapter-model.md), which has no statements, differs from the
package in its diagram (the authentication suite, contracts' dependency on `@genoacms/internal`), in
`svelteKitAdapter`'s type, in what the package's doc comments add to `AdapterContext` and
`DeployContext`, in `define*` freezing the descriptor, and in `defineRuntime` and
`defineDeployProcedure`; these are left to its restructuring.

**S-6, falsification audit of SIGNIN-2 to SIGNIN-7 and CONFORMANCE-4, and a reading of SIGNIN-8 to SIGNIN-11 (RFC-0031, draft), at `9f43931`, 2026-10-08.** An agent that wrote neither the code nor the tests, having read the Findings tables first, made 21 mutations of core and 6 of the array adapter, the CONFORMANCE-4 suite's subject; 13 failed a test. The counterexamples are F-42, and F-43 in [`conformance.md`](conformance.md). SIGNIN-3 was not audited, because no test carried it then. The `e2e` level was not run. Readings the statements leave open: whether a provider is called once per attempt (SIGNIN-5, SIGNIN-7); an answer that is both an `Identity` and a `Rejection`; what the user sees when authorization throws; and, for RFC-0031, the window's boundary, a malformed counter against "cannot be read", a failing clear, and the RFC's SIGNIN-5 delta missing from this document. The full report is `docs-audit/falsification-rfc-0030-0032.md`.

**S-7, review and falsification audit of SIGNIN-3, SIGNIN-4 (the array adapter) and CONFORMANCE-4 as changed by RFC-0033, by an agent on another model (Sonnet) that wrote neither the code nor the tests, of the uncommitted implementation of RFC-0033, 2026-10-09.** 29 mutations; 9 passed every test. It found one defect: an entry that is not an object made `create` throw a `TypeError`, not an `authentication/` error; the author decided that such an entry counts as one without a subject. The rest were gaps: the order of the subject and password checks, an empty subject, an empty password, and CONFORMANCE-4 transforms no mutant pinned. RFC-0033 fixed the defect and added the tests before `c357deb`, and a re-check killed each. Removing the cut-at-start or cut-at-end transform still passes, because the near misses remove the same characters.

**S-11, falsification audit of SIGNIN-2, SIGNIN-5, SIGNIN-8 to SIGNIN-11, SIGNIN-13, `signing.md` SIGNING.POLICY-1 and SIGNING.POLICY-3, `authorization.md` ACCESS.DECLARATION-3, `adapter-model.md` ADAPTER-1 to ADAPTER-4 and ADAPTER-6, `conformance.md` CONFORMANCE-1, CONFORMANCE-4 and CONFORMANCE-6, and `adapter-gcp/authentication-identity-platform.md` GCP.SIGNIN-8 as RFC-0031 (`a0d23228`) and RFC-0062 (`4dcc3bbc`) changed them, 2026-12-12.** Run by a fresh agent on another model (Opus) that wrote none of the code, with 128 targeted mutations (61 on RFC-0031: 54 killed, 3 equivalent, 4 gaps; 67 on RFC-0062: 56 killed, 4 equivalent, 7 gaps; 0 normative-breaking code defects). Found two CONFORMANCE-4 wording mismatches (fixed in `conformance.md`: unknown-subject throttling and excluding `secondFactor`'s subject from unknown-subject checks) and one low-risk logging leak (`limits.server.ts` naming the counter hash path on retry exhaustion, changed to log only `'pair'` or `'address'` in `a3d92c4f`). Closed all 11 test gaps plus `Headers` serialization in `GCP.SIGNIN-8` in `a3d92c4f` (`limits.server.test.ts`, `auth.server.test.ts`, `policy.server.test.ts`, `authentication-adapter-array/src/descriptor.test.js`, `conformance/test/mutants/authentication.js`, `adapter-gcp/src/authentication/identity-platform/runtime.test.ts`).

## History

*History.* From RFC-0030 until RFC-0079, `authenticate(email, password)` answered an `Identity` or a
`Rejection`, whose reasons were `credentials`, `disabled` and `second-factor-required`, and core called it
on the providers one at a time, in key order. It stopped at the first `Identity`, or at the first
`Rejection` other than `credentials`. Every rejection reached the user as `invalid-credentials`.

*History.* `authenticate(email, password) → Identity | null` was the whole contract from the
monorepo's start through the 2026-09 redesign, which kept it unchanged (`configuration.md` History).
`Identity.subject` replaced the email as what authorization binds to, so that a reassigned address
cannot inherit its previous holder's permissions. Until 2026-10-02 the contract was described only in
`configuration.md`, by its signature.
