---
type: rfc
number: 79
title: Signing in as steps the adapter declares, with a provider the user chooses
status: auditing
commits: [9c664041, af084cf7, 306addbe, eb06e2c1]
audit: []
depends: [30, 62]
architecture: [architecture/contracts/authentication.md, architecture/contracts/conformance.md, architecture/configuration.md, architecture/host.md, architecture/signing.md, architecture/adapter-gcp/authentication-identity-platform.md]
changes: [CONTRACT.SIGNIN-2 breaking, CONTRACT.SIGNIN-3 compatible, CONTRACT.SIGNIN-5 breaking, CONTRACT.SIGNIN-8 compatible, CONTRACT.SIGNIN-9 compatible, CONTRACT.SIGNIN-10 compatible, CONTRACT.SIGNIN-11 compatible, CONTRACT.SIGNIN-13 breaking, CONTRACT.SIGNIN-14 added, CONTRACT.SIGNIN-15 added, CONTRACT.SIGNIN-16 added, CONTRACT.SIGNIN-17 added, CONTRACT.CONFORMANCE-4 breaking, CONFIG.FILE-3 compatible, CONFIG.FILE-4 compatible, CONFIG.LOADER-12 compatible, CONFIG.LOADER-24 added, HOST.SERVICE-6 compatible, SIGNING.POLICY-1 compatible, GCP.SIGNIN-2 breaking, GCP.SIGNIN-4 breaking]
commit-subject: "feat: adapters declare how users sign in, and users choose the provider (RFC-0079)"
---

# RFC-0079: Signing in as steps the adapter declares, with a provider the user chooses

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

An authentication adapter now declares how its users sign in: its first screen, and each step that
follows. The login page shows those steps, so a second factor, a code after a username or a button needs
an adapter and no change to core. With several providers the user chooses one, and only that one sees what
they enter (CONTRACT.F-3). A user with a second factor can sign in as soon as their adapter offers the step (CONTRACT.F-30).

**Amended 2026-12-24.** Somebody with the right details no longer gets an error page while sessions cannot be stored
(CONTRACT.F-76). The interface says `Sign in` everywhere, where it said `Login` in some places. `@genoacms/config` exports the
type `AuthenticationProviderEntry`, which `authenticationProvider` returns and nobody could name.

```text
Today, whatever is configured:         Two providers, one of them asking for a code:

  Username  [              ]             Company account
  Password  [              ]             Email     [              ]
            [    Login     ]             Password  [              ]
                                                   [   Sign in    ]
  The password goes to every             Other ways to sign in
  provider in key order until              Guest
  one accepts it.
                                         then, from the same provider:

                                         Code from the app  [      ]
                                                   [   Continue   ]
                                                   Start again
```

An adapter that takes an email and a password changes little:

```ts
// Before
create ({ credentials }) {
  return { authenticate, getIdentity }
}
// After
create ({ credentials }) {
  return { ...passwordSignIn(authenticate), getIdentity }
}
```

## Specification

This RFC implements CONTRACT.U-24, CONTRACT.U-25, CONTRACT.U-26, CONTRACT.D-21, CONTRACT.D-22, CONTRACT.D-23 and CONTRACT.D-24. The first-party adapters keep asking for
an email and a password. The code from an app for Identity Platform is RFC-0080.

### Where the changes are

Each block names the statements that change in it. Green is new, amber is changed, and the rest stays as it
is.

```mermaid
flowchart TB
  user[User]
  config["Configuration<br/>CONFIG.FILE-3, CONFIG.FILE-4, CONFIG.LOADER-12, CONFIG.LOADER-24"]
  subgraph core [GenoaCMS core]
    page["Login page<br/>CONTRACT.SIGNIN-15, CONTRACT.SIGNIN-17"]
    signin["Sign-in<br/>CONTRACT.SIGNIN-5"]
    limits["Failure limits<br/>CONTRACT.SIGNIN-8, CONTRACT.SIGNIN-9, CONTRACT.SIGNIN-10,<br/>CONTRACT.SIGNIN-11, SIGNING.POLICY-1"]
    pending["Pending sign-ins<br/>CONTRACT.SIGNIN-16"]
    sessions[Sessions]
    signing[Signing keys]
    host["Host<br/>HOST.SERVICE-6"]
  end
  contract["Authentication contract<br/>CONTRACT.SIGNIN-2, CONTRACT.SIGNIN-3, CONTRACT.SIGNIN-14"]
  suite["Conformance suite<br/>CONTRACT.CONFORMANCE-4"]
  array["Array adapter<br/>CONTRACT.SIGNIN-13"]
  gcp["Identity Platform adapter<br/>GCP.SIGNIN-2, GCP.SIGNIN-4"]
  user -->|picks a provider, fills in a step| page
  page --> signin
  signin -->|may this one be tried| limits
  signin -->|one more step| pending
  signin -->|signed in| sessions
  pending -->|sign, verify| signing
  config -->|labels| host
  page & signin --> host
  host -->|the chosen provider only| contract
  contract -->|implemented by| array & gcp
  suite -->|checks| array & gcp
  classDef new stroke:#1a7f37,stroke-width:3px
  classDef changed stroke:#9a6700,stroke-width:3px
  class pending new
  class page,signin,limits,host,config,contract,suite,array,gcp changed
```

### Decisions

| Decision | Reason | Cost |
| :-- | :-- | :-- |
| A step says what the user does. The contract names no factor | A service nobody has thought of yet needs an adapter, not a change to core | Core cannot say "wrong code". It says that the details were not accepted |
| The user chooses the provider | One provider sees the password. One provider's outage no longer touches the users of another | Users have to know which provider is theirs |
| A sign-in under way is a signed object in the default bucket, and the browser holds a token | Some hosts forward one cookie only, and it may be too small for what a service returns | A few more storage calls for each further step |
| Wrong answers after an accepted password count for the account, from any address | A code has six digits, and a service's own limit may last seconds | Somebody with the password can keep its owner out of the second step |
| `authenticate` goes without a transition | No adapter from outside this repository is known, and `passwordSignIn` makes the change one line | Such an adapter stops working until it is changed |

### `architecture/contracts/authentication.md`

#### CONTRACT.SIGNIN-2 · Signing in, step by step

It replaces `authenticate(email, password)`:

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

`signIn` is the first screen. It holds at least one option and stays the same for the life of the
instance. `respond` gets the `id` of one option and one string for each field of its form, and nothing
else. `state` is that of the challenge that offered the option, and absent for an option of `signIn`.

| Answer | Meaning |
| :-- | :-- |
| `Identity` | The user is signed in as this identity |
| `Challenge` | The user has to complete one of these options next |
| `Rejection` | The user is refused, for the reason it names |

| Reason | When |
| :-- | :-- |
| `credentials` | An unknown account, a wrong password or a wrong code alike, and whenever the adapter cannot tell |
| `disabled` | The account may not sign in. Only once its password or its code is known to be right |
| `unsupported-step` | The service requires a step the adapter cannot offer. Only once the password is known to be right |
| `expired` | The service no longer accepts this sign-in, and the user has to start again |

- `retry: true` stands only beside `credentials`, in answer to a submission with a `state`. The same challenge can then be answered again.
- An option's `id` is unique in its list, and a field's `name` in its form. Both, and every label, are non-empty strings.
- A form holds at most one field of type `email` or `username`, which says who is signing in.
- A `code` is a one-time code made of digits. Any other secret that is no password, such as a backup code with letters, is a `text`.
- Until the user has proved something, an unknown account is answered as a known one: with the same reason, or with a challenge that offers the same options.
- `state` holds no password and nothing the user is asked for.

`isRejection` and `isChallenge` return `true` if and only if the value follows these rules. The reason
`second-factor-required` is gone. An adapter that cannot offer the step answers `unsupported-step`.

#### CONTRACT.SIGNIN-3 · Failures throw

No message an adapter composes contains any value the user entered, or a `state`. Today the rule names an
email and a password only.

#### CONTRACT.SIGNIN-14 · passwordSignIn

```ts
declare function passwordSignIn (
  authenticate: (email: string, password: string) => Promise<Identity | Challenge | Rejection>
): Pick<Adapter, 'signIn' | 'respond'>
```

Its `signIn` is this one option:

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

Its `respond` calls `authenticate` once, with the two values as they came, and answers what it answers.
For any other option it throws `authentication/unknown-option: <id>`.

#### CONTRACT.SIGNIN-5 · Sign-in

A sign-in goes to the provider whose entry of the login page the user submitted. Core never calls another
one for it. For each submitted form, of the first screen or of a later step, core:

1. refuses it with `sign-in-expired`, calling no provider, when it names a provider the config does not hold or an option that was not offered, or lacks a field of the option's form;
2. checks the limits (CONTRACT.SIGNIN-8);
3. calls the provider's `respond` once, with the fields of the form and nothing else. A `code` loses its whitespace. Every other value is passed as typed.

| Answer | Outcome |
| :-- | :-- |
| an `Identity` whose principal key the authorization data knows | signed in |
| any other `Identity` | `invalid-credentials` |
| a `Challenge` | the next step (CONTRACT.SIGNIN-16) |
| a `Rejection` for `credentials` or `disabled` | `invalid-credentials` |
| a `Rejection` for `unsupported-step` | `unsupported-step` |
| a `Rejection` for `expired` | `sign-in-expired` |
| an error whose message starts with `authentication/throttled` | `too-many-attempts` |
| any other error, or an answer that is none of the three | `sign-in-unavailable` |
| an `Identity`, while core cannot ask the authorization data, or cannot store or sign the session | `sign-in-unavailable`, no session in the browser, no counter changed, and the cause logged |

- An answer that is more than one of `Identity`, `Challenge` and `Rejection` is none of them. So is a `Challenge` that cannot be signed as JSON (SIGNING.ENVELOPE-2).
- A provider that cannot be constructed fails as one that throws.
- A request to `/login` with a valid session is answered with a 303 redirect to `/dashboard`. A submission in it is not processed.
- Core logs each `Rejection` with the provider's key and the reason, and each failure with the provider's key and its message.
- No line core writes during a sign-in contains a value the user entered, a `state` or the token of a pending sign-in.

What the user learns from a failed sign-in:

| Outcome | What it tells the user |
| :-- | :-- |
| `invalid-credentials` | The details were not accepted |
| `too-many-attempts` | To try again later |
| `sign-in-unavailable` | That signing in does not work right now |
| `unsupported-step` (new) | That the account needs a step GenoaCMS does not support |
| `sign-in-expired` (new) | To start again |

#### CONTRACT.SIGNIN-8 · Limits before any provider

The **identifier** of a sign-in is the value of its first field of type `email` or `username`, normalized
as IDENTITY.STORE-1 (normalizing an email) says. It stays the same through every step. The third counter is new:

| Counter | Counts failures of | Applies to | Limit |
| :-- | :-- | :-- | :-- |
| address | the client address | every submission | `signInFailuresPerAddress` |
| pair | the identifier and the client address | every submission of a sign-in with an identifier | `signInFailuresPerPair` |
| account | the provider and the identifier | a step of a sign-in with an identifier, after one in which the provider accepted a `password` field | `signInFailuresPerPair` |

A provider accepts a field by answering its form with a `Challenge`. What happens at a limit, with an
unreadable counter and with a damaged one stays as it is.

#### CONTRACT.SIGNIN-9 · Recording failures

A submission that fails with `invalid-credentials` records its time in each counter that applied to it. A
completed sign-in removes the failures of its pair and of its account, and leaves those of the address. A
`Challenge` and every other outcome neither record nor remove anything.

#### CONTRACT.SIGNIN-10 · The counter objects

A third object, with the content and the conditional writes of the other two:

```text
.genoacms/security/sign-in/account-<h>.json
  <h>: the lowercase hexadecimal SHA-256 of the UTF-8 bytes of <provider>\n<identifier>
```

#### CONTRACT.SIGNIN-11 · The limits are security policy

`signInFailuresPerPair` also limits an account. Its range, its default and its screen stay as they are, and
SIGNING.POLICY-1 (the policy's members) names the second use.

#### CONTRACT.SIGNIN-13 · The array adapter

It signs in through `passwordSignIn` and never answers with a `Challenge`. Emails and passwords match
strictly, as today.

#### CONTRACT.SIGNIN-15 · The login page

`/login` offers one **entry** for each option in the `signIn` of each provider: providers in key order, the
options of each in their own order. One entry is open and shows its step. The others are listed by name
below it, and choosing one opens it. With a single entry, the page shows its step and no list.

| Case | An entry's name |
| :-- | :-- |
| One provider is configured | The option's `label` |
| Several, and this one has one option | The provider's label |
| Several, and this one has several options | `<provider's label>: <option's label>` |

Each entry has an address: `/login?provider=<key>&option=<id>`, both URL-encoded. The entry that is open is
the first of these that is offered:

1. the one the address names, `option` being the provider's first when absent;
2. the one last submitted in this browser, which the browser alone remembers, unless the user has begun to type;
3. the first.

Choosing an entry and signing in through a form work without JavaScript, and then the second rule does not
apply. A provider that cannot be constructed, or whose `signIn` does not follow CONTRACT.SIGNIN-2, is left out and
logged with its key. When no entry remains, the page says that signing in is unavailable and shows no
form. With more than one entry, `invalid-credentials` on a first screen also suggests another way to sign
in.

#### CONTRACT.SIGNIN-16 · A sign-in of several steps

When a provider answers with a `Challenge`, core keeps a **pending sign-in** and shows the challenge's
options: the first one open, the others listed below it by their labels. A pending sign-in is not a
session, and a request that carries one counts as signed out.

It is a signed envelope (SIGNING.ENVELOPE-1) of type `genoacms.pendingSignIn.v1` in the default bucket:

```text
.genoacms/security/sign-in/pending-<h>.json
  <h>: the lowercase hexadecimal SHA-256 of the UTF-8 bytes of its token
  the token: 32 random bytes in base64url without padding
```

```ts
interface PendingSignIn {
  provider: string             // the provider's key
  identifier: string | null    // CONTRACT.SIGNIN-8; null when no step so far named the user
  passwordAccepted: boolean    // whether the account counter applies (CONTRACT.SIGNIN-8)
  challenge: Challenge         // the members CONTRACT.SIGNIN-2 names, and no others
  expiresAt: number            // milliseconds since the epoch
}
```

The browser holds the token alone, in the session cookie, with the attributes a session has. The `state`
never reaches it. A pending sign-in expires 10 minutes after the first submission of its sign-in, however
many steps follow. A submission for it goes to its provider only:

| Result of the submission | The pending sign-in |
| :-- | :-- |
| Signed in | Deleted, and the cookie becomes the session's |
| Another `Challenge` | A new one is written, with a new token and the same expiry, and then the old one is deleted |
| A `Rejection` with `retry` | Kept, and the same step shown with `invalid-credentials` |
| Any other `Rejection`, or an `Identity` that is not admitted | Deleted with the cookie, and the first screen shown with the outcome |
| Refused with `sign-in-expired` before the provider is called | Deleted with the cookie, and the first screen shown with the outcome |
| `too-many-attempts` or `sign-in-unavailable` | Kept, and the same step shown with the outcome |

The new pending sign-in keeps the `identifier`, or takes it from this step when there was none.
`passwordAccepted` stays `true` once it is, and becomes `true` when this step had a `password` field.

| Case | What happens |
| :-- | :-- |
| The token names no object, or one that expired, does not verify, breaks the payload above or names an unknown provider | A submission fails with `sign-in-expired`. Opening `/login` shows the first screen without a message. Both remove the cookie |
| Storage or signing fails while the object is read, signed or written | `sign-in-unavailable` |
| A deletion fails | It is logged and changes nothing else |
| `/login` is opened or reloaded | It shows the pending step, whatever `provider` its address names |
| `/login?option=<id>` is opened | It opens that option of the challenge, or the first when it is not offered |
| A form of the first screen is submitted | It starts a new sign-in, and the pending one is deleted |

Each form of a later step carries the `<h>` of the pending sign-in it was shown for:

| Case | Outcome |
| :-- | :-- |
| The cookie names another pending sign-in, which is still valid | No provider is called, nothing changes, and the page shows the step that is pending now |
| There is no cookie, or it holds no token | `sign-in-expired` |

After a `retry` the submitted option stays open. Every later step offers to start again, which deletes the
pending sign-in and the cookie and shows the first screen.

#### CONTRACT.SIGNIN-17 · How a form is shown

A form shows its fields in order, each with its label, and one button that submits it. Every field is
required. The button says `Sign in` on the first screen and `Continue` on a later step. A form without fields is
the button alone, with the option's label. The rest of the interface uses the same words: `Sign in` on the start page,
`Signed in` once it is done, and `Sign out` and `Signed out`.

| Field type | Shown as | `autocomplete` |
| :-- | :-- | :-- |
| `email` | a text input with an email keyboard, its content not checked | `username` |
| `username` | a text input | `username` |
| `password` | a password input | `current-password` |
| `code` | a text input with a numeric keyboard | `one-time-code` |
| `text` | a text input | `off` |

Labels are shown as plain text, never as HTML. A form shown again after a failure keeps no value of a
`password`, `code` or `text` field.

### `architecture/contracts/conformance.md`

#### CONTRACT.CONFORMANCE-4 · The authentication suite

```ts
interface FixtureStep {
  option: string
  values: Record<string, string> | (() => Promise<Record<string, string>>)   // a function for a code that changes
}
interface FixtureIdentity { subject: string, email: string, steps: [FixtureStep, ...FixtureStep[]] }

fixture: {
  identity: FixtureIdentity          // in one step or more
  disabled?: FixtureIdentity
  severalSteps?: FixtureIdentity     // a second identity, in two steps or more; replaces secondFactor
}
```

The suite signs in by giving `respond` the steps in order. A **password** is the value of a `password`
field, and an **email** that of an `email` or `username` field, both of the first step. Without such a
field, the checks about it are skipped. These are new:

- `signIn` follows CONTRACT.SIGNIN-2 and offers the first step of every identity of the fixture.
- Every step but the last answers a `Challenge` that follows CONTRACT.SIGNIN-2 and offers the next step. No `state` contains a value the suite enters into a `password` or `code` field.
- A wrong value of a `code` field, and an empty one, answer `{ rejected: 'credentials' }`, with or without `retry`. On the first screen it is without. The right last step of several is given once in the whole run, so the generated sequence repeats only the first one.
- When the first step has no password, an unknown email is answered as the fixture's is: with the same reason, or with a `Challenge` that offers the same options.
- The last step of `severalSteps` returns its exact `Identity`.
- The steps of `disabled` are given once, and a single one is repeated in the generated sequence too. One of them returns `disabled` or `credentials`, and none returns an `Identity`. `disabled` comes only once a step had a `password`, `code` or `text` field.
- `getIdentity` returns the exact `Identity` of `severalSteps` too.

The checks of wrong passwords, unknown emails and `getIdentity` stay as they are. They go through
`respond`.

### `architecture/configuration.md` and `architecture/host.md`

#### CONFIG.FILE-3 and CONFIG.FILE-4 · A provider's label

```ts
authentication: {
  cookieName: '__session',
  providers: {
    staff: authenticationProvider('@genoacms/adapter-gcp/authentication/identity-platform', { projectId: 'acme' }, { label: 'Company account' }),
    guests: authenticationProvider('@genoacms/authentication-adapter-array', { credentials: secret('GENOACMS_CREDENTIALS') }, { label: 'Guest' })
  }
}
```

An entry of `authentication.providers` may have a `label: string`. `authenticationProvider` takes a third,
optional argument `{ label?: string }` and returns `{ adapter, options, label }`, without `label` when none
is given.

#### CONFIG.LOADER-12 · Integer-like keys

```text
Before: integer-like keys are reordered by JavaScript, which would change the order providers are tried in; use a name
After:  integer-like keys are reordered by JavaScript, which would change the order providers are offered in; use a name
```

#### CONFIG.LOADER-24 · A provider's label

| Case | Outcome |
| :-- | :-- |
| Absent, or a string of 1 to 64 characters with no line break and no whitespace at either end | Accepted, and carried by the manifest (CONFIG.LOADER-17) |
| Any other value | `config/invalid-label` at `authentication.providers.<key>.label` |

```text
must be 1 to 64 characters on one line, without surrounding whitespace
```

#### HOST.SERVICE-6 · What the host reads from the manifest

`authenticationProviderLabels` is an object with each provider's `label`, or its key when it has none, by
provider key.

### `architecture/signing.md`

#### SIGNING.POLICY-1 · The policy document

The bounds and the default stay. Only what the member governs grows:

```text
signInFailuresPerPair, before: failed sign-ins per email and address before refusal
signInFailuresPerPair, after:  failed sign-ins per email and address, and per account on later steps, before refusal
```

### `architecture/adapter-gcp/authentication-identity-platform.md`

#### GCP.SIGNIN-2 · One sign-in call

The first screen is that of `passwordSignIn`. For its option `password`, `respond` makes the one call the
adapter makes today.

#### GCP.SIGNIN-4 · Second factor required

Until RFC-0080, every `200` that holds `mfaPendingCredential`, `null` included, returns
`{ rejected: 'unsupported-step' }`. The user reads that the account needs a step GenoaCMS does not
support, instead of a wrong password.

### Changed and new scenarios

CONTRACT.J-1a (the chosen provider signs the user in), CONTRACT.J-1b (the provider refuses the details), CONTRACT.J-1c (the provider
fails) and CONTRACT.J-1d (too many failed sign-ins) name the chosen provider instead of all of them. CONTRACT.J-1i (a passkey)
stays without an RFC. New:

**CONTRACT.J-1e. The user picks another way to sign in.** CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-15. With several providers, or one that
offers several ways, the login page lists the others below the open form. The user picks one, its form
opens, and only its provider sees what the user enters.

**CONTRACT.J-1f. The provider asks for another step.** CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-6, CONTRACT.SIGNIN-16, CONTRACT.SIGNIN-17.

```mermaid
sequenceDiagram
  actor U as User
  participant C as Core
  participant P as Chosen provider
  participant S as Its service
  rect rgba(26,127,55,0.15)
  U->>C: email and password
  C->>P: respond with the values (CONTRACT.SIGNIN-5)
  P->>S: sign in
  S-->>P: a second step is needed
  P-->>C: a Challenge: a form with one code field, and a state (CONTRACT.SIGNIN-5)
  C->>C: keep a pending sign-in, start no session (CONTRACT.SIGNIN-16)
  C-->>U: the code field (CONTRACT.SIGNIN-16, CONTRACT.SIGNIN-17)
  U->>C: the code
  C->>P: respond with the code and the state, on the same provider (CONTRACT.SIGNIN-16)
  P->>S: check the code
  alt the code is right
    S-->>P: accepted
    P-->>C: an Identity
    C->>C: start a session family recording the provider (CONTRACT.SIGNIN-6)
    C-->>U: signed in (CONTRACT.SIGNIN-5)
  else the code is wrong
    S-->>P: refused
    P-->>C: a credentials rejection that allows a retry (CONTRACT.SIGNIN-16)
    C-->>U: invalid-credentials, on the same step (CONTRACT.SIGNIN-16)
  end
  end
```

**CONTRACT.J-1g. The code is guessed.** CONTRACT.SIGNIN-8, CONTRACT.SIGNIN-9. Wrong codes count against the account, wherever they come
from. At the limit, the next code is refused without calling the provider.

**CONTRACT.J-1h. The user waits too long, or starts again.** CONTRACT.SIGNIN-16. A step submitted after the sign-in expired
fails as `sign-in-expired` and leads back to the first screen. So does choosing to start again, without a
message.

## Non-goals

- The code from an app with Identity Platform. That is RFC-0080.
- Passkeys and the `webauthn` step of CONTRACT.SIGNIN-18 (a passkey's step). The types leave room for it: `Step` becomes a union.
- Setting up or removing a second factor in the CMS. The service does that (CONTRACT.U-26).
- Codes by mail or SMS sent by GenoaCMS. A service that sends them can have an adapter.
- Remembering a device, so that the second step is skipped there.
- Deleting abandoned pending sign-ins. The lifecycle rule CONTRACT.D-7 recommends for the counters covers them.
- Styling the login page beyond what its new parts need.
- The lookup of a session without a provider in every provider in order. Nothing reaches it any more, because such a session is refused first (CONTRACT.SIGNIN-7). Removing it is a refactor of its own.

## Critique

**Pros**
- A password reaches the one provider the user chose.
- A new way to sign in needs an adapter only. Core, the login page and the limits stay as they are.
- A wrong password at one provider no longer counts towards the lockout of another provider's user.
- Users with a second factor learn why they cannot sign in, even before RFC-0080.
- An instance with one provider looks and works as before.

**Cons & trade-offs**
- Every authentication adapter has to change, and so does every fixture of the conformance suite.
- Users of an instance with several providers have to pick theirs. Someone who picks wrong reads only that the details were not accepted.
- The login page shows every visitor which providers exist, by the labels the config gives them.
- Opening the login page constructs every provider, once per process. That can read secrets.
- Each further step costs a write, a read and a deletion in storage, and one signature.
- Failure messages move from a toast into the page, because a toast needs JavaScript.

**Blindspots & missed edge cases**
- A provider that cannot be constructed is tried again at every opening of the login page. Each one is a log line, and anyone can cause it.
- Two tabs share one cookie, so they cannot hold two sign-ins under way. The older one is shown the newer one's step.
- An adapter that puts a password into its `state` breaks CONTRACT.SIGNIN-2, and core cannot see it. The conformance suite looks for it.
- An adapter whose challenge differs for unknown accounts tells which accounts exist. Only the conformance suite notices.
- Password managers fill by the origin of the page. With two providers they may offer the wrong one's password, and the user has to look.
- Whoever knows the password can lock its owner out of the second step for the window of the limit.
- Codes sent at the same moment are all checked before any of them is counted, as passwords are today (CONTRACT.D-7). A burst can therefore try more codes than the limit.
- The same step submitted twice at the same moment is answered twice, so a right code can open two sessions (CONTRACT.D-23). A code that works only once is the service's part.
- The account counter is new, so failures recorded before the upgrade do not count for it.
- With a passkey, pressing the button is the first step. Anybody can leave signed objects in the bucket that way, without a limit (CONTRACT.D-23).
- A session can be stored before its access token cannot be signed. It stays until it expires, and nobody holds it.
- After an upgrade, an adapter written for the old contract is left out of the login page and logged. The only sign for users is a missing way to sign in.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

### Contract (`packages/contracts/src/authentication/`)

- `types.d.ts` holds the types of CONTRACT.SIGNIN-2, and `adapter.d.ts` the `Adapter`. The namespace keeps `Adapter.respond` and `Adapter.getIdentity`.
- `index.js` holds `isRejection`, `isChallenge` and `passwordSignIn`, with their declarations in `index.d.ts`. All types are exported.
- `passwordSignIn` returns a frozen `signIn`, the same object for each call.

A first screen is checked with the same rules as a challenge: `isChallenge({ options: signIn, state: '' })`.

### Core: modules in `packages/core/src/lib/script/auth/`

| Module | Holds |
| :-- | :-- |
| `submission.ts` (new) | What a posted form becomes: the values, the identifier, what may be shown again. Pure |
| `entries.ts` (new) | The login page's entries, their names and addresses, and which one the address names. Pure |
| `pendingSignIn.ts` (new) | The payload of a pending sign-in, its parser, the token's form and the object's path. Pure |
| `pendingSignIn.server.ts` (new) | Keeping, reading and dropping a pending sign-in in storage |
| `cookie.server.ts` (new) | The one cookie: its options, writing, reading and clearing. Moved out of `auth.server.ts` |
| `signIn.server.ts` (new) | One submission from the form to its outcome. Replaces `login`, `admit` and `refuse` of `auth.server.ts` |
| `loginPage.server.ts` (new) | What `/login` shows |
| `providers.server.ts` | `firstScreenOf`, `respond` and `revalidate`. The trial goes |
| `limits.ts`, `limits.server.ts` | The account counter |
| `email.ts` (new) | `normalizeEmail` of IDENTITY.STORE-1, moved out of `limits.ts`, which imports `node:crypto`, so that `submission.ts` runs in the browser |
| `authLog.ts` (new) | The log lines of a sign-in, which hold a provider's key and a reason or a message |
| `auth.server.ts` | Sessions only: `openSession`, `authenticateRequest`, `verifyAuthCookie`, `logout` |

```ts
// submission.ts
/** A field of the adapter is posted as `field.<name>`, so its name never meets one of core's own. */
function postedName (field: Field): string
/** `undefined` when a field is missing or is a file. A `code` loses every `\p{White_Space}`. */
function submissionOf (option: Option, form: FormData, state?: string): Submission | undefined
/** The normalized identifier (CONTRACT.SIGNIN-8, IDENTITY.STORE-1), or `null` when no field says who signs in. */
function identifierIn (step: Step, values: Submission['values']): string | null
function asksForPassword (step: Step): boolean
/** Whether a field says who signs in (CONTRACT.SIGNIN-8). */
function identifies (field: Field): boolean
/** The values of `email` and `username` fields, by field name (CONTRACT.SIGNIN-17). */
function keptValues (step: FormStep, values: Submission['values']): Record<string, string>

// entries.ts
/** `name` lists the entry, and `label` is the option's own, for the button of a form without fields (CONTRACT.SIGNIN-17). */
interface LoginEntry { provider: string, option: string, name: string, label: string, address: string, step: FormStep }
interface OfferedProvider { key: string, label: string, signIn: readonly Option<FormStep>[] }
/** `configured` counts the providers of the config, also those left out (CONTRACT.SIGNIN-15). */
function entriesOf (offered: OfferedProvider[], configured: number): LoginEntry[]
function namedEntry (entries: LoginEntry[], provider: string | null, option: string | null): LoginEntry | undefined

// pendingSignIn.ts
const PENDING_MINUTES = 10
function isPendingToken (value: string | undefined): value is string   // /^[A-Za-z0-9_-]{43}$/
function pendingHash (token: string): string
function pendingPath (hash: string): string
/** `undefined` when it breaks CONTRACT.SIGNIN-16 or expired at `now`. */
function parsePending (payload: unknown, now: number): PendingSignIn | undefined
/** The challenge with the members CONTRACT.SIGNIN-2 names, and no others. */
function namedMembersOf (challenge: Challenge): Challenge

// pendingSignIn.server.ts
/** Signs and writes it, and returns its token. Rejects when signing or storage fails. */
async function keepPending (pending: PendingSignIn): Promise<string>
/** `undefined` for `sign-in-expired`. Rejects when storage or the key registry cannot be read. */
async function readPending (token: string): Promise<PendingSignIn | undefined>
/** Never rejects. A missing object is no failure, any other one is logged without the token. */
async function dropPending (token: string): Promise<void>

// providers.server.ts
type SignInFailure = 'invalid-credentials' | 'too-many-attempts' | 'sign-in-unavailable' | 'unsupported-step' | 'sign-in-expired'
type Answer =
  | { kind: 'identity', identity: Identity }
  | { kind: 'challenge', challenge: Challenge }
  | { kind: 'failed', failure: SignInFailure, retry: boolean }
/** Rejects when the provider cannot be constructed. `undefined` when `signIn` breaks CONTRACT.SIGNIN-2. */
async function firstScreenOf (provider: string): Promise<readonly Option<FormStep>[] | undefined>
/** Never rejects. Logs a rejection and a failure (CONTRACT.SIGNIN-5). An `agent:` subject fails as `invalid-credentials`. */
async function respond (provider: string, submission: Submission): Promise<Answer>

// limits.ts
/** CONTRACT.SIGNIN-10. Normalizes the identifier, as `pairKey` does. */
function accountKey (provider: string, identifier: string): string

// limits.server.ts: one argument instead of an email and an address
interface Attempt { provider: string, identifier: string | null, address: string, passwordAccepted: boolean }
async function checkLimits (attempt: Attempt, now?: number): Promise<'allowed' | 'too-many-attempts'>
async function recordFailure (attempt: Attempt, now?: number): Promise<void>
/** Removes the pair's and the account's failures, whatever `passwordAccepted` says. */
async function clearFailures (attempt: Attempt): Promise<void>

// signIn.server.ts
type SignInOutcome =
  | { outcome: 'signed-in' }
  | { outcome: 'next-step' }     // a new step, or the one that is pending now
  | { outcome: 'failed', failure: SignInFailure, kept: Record<string, string> }
interface PostedForm { provider: string | null, option: string | null, data: FormData }
async function submitSignIn (form: PostedForm, cookies: Cookies, address: string): Promise<SignInOutcome>
async function startAgain (cookies: Cookies): Promise<void>

// loginPage.server.ts
type LoginPage =
  | { kind: 'first-screen', entries: LoginEntry[], named: string | null }   // the address of the entry the URL names
  | { kind: 'next-step', options: Option[], open: string, pending: string } // `pending` is <h>
  | { kind: 'unavailable' }
async function loginPage (cookies: Cookies, url: URL): Promise<LoginPage>
```

How `submitSignIn` works:

1. A form with the member `pending` belongs to a later step, any other one to the first screen.
2. First screen: drop the pending sign-in of the cookie and clear the cookie. Then find the option, as the first table says.
3. Later step: read the token from the cookie and compare it with the form, as the second table says.
4. Build the `Submission`, the `Attempt` and check the limits. A counter that cannot be read is logged as today.
5. Call `respond`, then act on the answer as CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-9 and CONTRACT.SIGNIN-16 say.

| First screen, the first case that holds | Result |
| :-- | :-- |
| `provider` is not in `host.authenticationProviderKeys` | `sign-in-expired`, without calling `firstScreenOf` |
| `firstScreenOf(provider)` rejects | `sign-in-unavailable`, logged with the provider's key |
| It answers `undefined`, or holds no such option | `sign-in-expired` |

| Later step, the first case that holds | Result |
| :-- | :-- |
| The cookie is absent, or `isPendingToken` refuses it | `sign-in-expired` |
| `readPending` rejects | `sign-in-unavailable` |
| `readPending` answers `undefined` | `sign-in-expired` |
| The token's hash is not the form's `pending` | `next-step`, and nothing changes |

- Failures and rejections are logged as today: `[genoacms:auth] provider <key> failed: <message>` and `[genoacms:auth] provider <key> rejected the sign-in: <reason>`. A first screen that cannot be had counts as a failure.
- The expiry is computed when the first submission arrives, before the provider is called.
- `resolvePrincipal` decides admission. When it or `openSession` rejects, `admit` logs `[genoacms:auth] the sign-in could not be completed: <message>` and answers `failStep` with `sign-in-unavailable`. A pending sign-in therefore stays (CONTRACT.SIGNIN-16).
- Signed in: `openSession`, then `dropPending`, `clearFailures` and the activity entry `session.sign-in`, in this order.
- A challenge that cannot be signed fails in `keepPending`. It gives `sign-in-unavailable`, logged with the provider's key.
- `loginPage` constructs the providers in parallel and keeps their key order. One left out logs `[genoacms:auth] provider <key> is not offered: <message>`, where a `signIn` that breaks CONTRACT.SIGNIN-2 has the message `authentication/invalid-first-screen`.
- A rejection of `readPending` in `loginPage` is logged and answers `unavailable`.

`DOCUMENT_TYPES` in `packages/core/src/lib/script/signing/envelope.ts` gets `'genoacms.pendingSignIn.v1'`.

The cookie's value is the token itself. `unpackSessionCookie` reads no session from it, so every other
module sees a signed-out request.

### The login page (`packages/core/src/routes/login/`)

```ts
// +page.server.ts
export const load = async ({ locals, cookies, url }) => {
  if (locals.user) redirect(303, '/dashboard')
  return { page: await loginPage(cookies, url) }
}
export const actions = {
  submit,    // ?/submit&provider=<key>&option=<id>, or ?/submit&option=<id> for a later step
  restart    // ?/restart
}
```

- Both actions first redirect a signed-in user to `/dashboard`.
- `submit` answers `fail(400, { reason, kept })` for a failure, redirects to `/dashboard` when signed in, and to `/login` for a next step. `restart` redirects to `/login`.
- The option is part of the form's address, so that a page rendered without JavaScript after a failure opens the same entry.

| Component | What it does |
| :-- | :-- |
| `+page.svelte` | The logo, the message, and the part for `data.page.kind` |
| `FirstScreen.svelte` | The open entry and the list of the others, as links to their addresses |
| `NextStep.svelte` | The open option, the list of the others at `/login?option=<id>`, and the form that starts again |
| `StepForm.svelte` | One form: its fields, the hidden `pending`, its button and its submission |

- `FirstScreen` shows the entry `named ?? remembered ?? first`, as a `$derived`. `remembered` is read in `onMount`, only when `named` is null and every visible input is empty. An address that no entry has is ignored.
- The browser keeps the entry's address in `localStorage` as `genoacms.lastSignIn`, written when a first screen is submitted. A storage that throws is ignored.
- With more than one entry the open one's name stands above its form, and the list has the heading `Other ways to sign in`.
- `StepForm` holds its values in `$state`, starting from `kept`. After a failure it calls `refreshAll()`, then `applyAction(result)`, and empties every field that is no `email` or `username`.
- It is keyed on the entry's address, and on `pending` and the option for a later step.
- The button says `Sign in` on a first screen and `Continue` on a later step. A form without fields has the option's label. The second button of a later step says `Start again`.
- `alertPending` says `Signing in`, and the failure toast goes. The toast `Signed in` appears only for a redirect to `/dashboard`, because a next step is a redirect too.
- The link of `routes/+page.svelte` says `Sign in`. `Logout.svelte` has the label `Sign out` and the messages `Signing out`, `Signed out` and `Signing out failed`.

| Field type | Attributes of the input |
| :-- | :-- |
| `email` | `type="text" inputmode="email" autocomplete="username" autocapitalize="none"` |
| `username` | `type="text" autocomplete="username" autocapitalize="none"` |
| `password` | `type="password" autocomplete="current-password"` |
| `code` | `type="text" inputmode="numeric" autocomplete="one-time-code"` |
| `text` | `type="text" autocomplete="off"` |

Each input has a `<label>` bound by `for`, a placeholder with the same text, and `required`. The component
`Input` ignores its prop `label`, so `StepForm` renders the `<label>` itself.

The message stands above the form, in an element with `role="alert"`:

```ts
const MESSAGES: Record<SignInFailure, string> = {
  'invalid-credentials': 'These sign-in details were not accepted',
  'too-many-attempts': 'Too many attempts. Try again later',
  'sign-in-unavailable': 'Sign-in is unavailable right now. Try again later',
  'unsupported-step': 'This account needs a sign-in step that GenoaCMS does not support. Ask an administrator',
  'sign-in-expired': 'The sign-in expired. Start again'
}
const OTHER_WAYS = 'If your account belongs to another way to sign in, choose it below'
```

`OTHER_WAYS` follows `invalid-credentials` on a first screen with more than one entry. The page of the kind
`unavailable`, or without an entry, shows the message of `sign-in-unavailable`.

### Configuration (`packages/config/src/`)

- `config.ts`: `AuthenticationProviders`, and `AP extends AuthenticationProviders` in `Config` and `defineConfig`. The doc comment of `providers` says that they are offered in key order.
- `providers.ts`: the third argument of `authenticationProvider`.
- `load/rules.ts`: `invalidProviderLabels`, after `integerKeys` in `RULES`. Length counts code points, and `trim()` finds surrounding whitespace. A line break is `\n`, `\r`, `U+2028` or `U+2029`.
- `host/index.ts`: `authenticationProviderLabels`, a getter over the manifest.
- `test/types/config.test.ts`, which only `tsc` checks: a number as a label and a third argument of `storageProvider` are type errors.

### Adapters

| Adapter | Change |
| :-- | :-- |
| `authentication-adapter-array` | `create` returns `{ ...passwordSignIn(authenticate), getIdentity }` |
| `adapter-gcp`, Identity Platform | The same. `SECOND_FACTOR_REQUIRED` becomes `{ rejected: 'unsupported-step' }` |

### A test adapter with several steps (`packages/e2e-authentication/`, new)

A private package `@genoacms/e2e-authentication`, because a descriptor must be a bare specifier that
resolves from core (CONFIG.LOADER-16). Core has it as a `devDependency`, and only `genoa.config/e2e.ts` names it.

```ts
interface SteppedUser { subject: string, email: string, password: string, code: string, backup: string }
interface SteppedOptions { users: Secret<SteppedUser[]> }
```

| Option | Offered | Right answer | Wrong answer |
| :-- | :-- | :-- | :-- |
| `password`, `Password and code` | first screen | a `Challenge` with `code` and `backup` | `credentials` |
| `mail`, `Code by mail` | first screen, one `email` field | a `Challenge` with `code`, for every address | — |
| `code`, `Code`, a `code` field | next step | the `Identity` | `credentials` with `retry` |
| `backup`, `Backup code`, a `text` field | next step | the `Identity` | `credentials` without `retry` |

The fields are named `email`, `password`, `code` and `backup`. Its `state` is `code:<subject>`, and `code:` alone for an unknown address. It sends no mail.

### Conformance (`packages/conformance/`)

- `src/authentication.js` walks the steps with one helper that resolves `values`, submits them and passes the `state` on.
- A wrong code is the right one with its first character replaced: a digit `d` by `(d + 5) % 10`, anything else by `0`. The right one is resolved once for each challenge.
- `memoryAuthentication` in `test/memory.js` answers a second factor with a `code` step and takes `firstScreen: 'password' | 'email'`.
- The mutants keep their names and what they break. Each one's `authenticate` goes through `passwordSignIn`. `secondFactor` becomes `severalSteps`.
- A mutant may name its own `fixture`, for a first screen without a password.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/contracts/src/authentication/types.d.ts`, `adapter.d.ts`, `index.js`, `index.d.ts` | CONTRACT.SIGNIN-2, CONTRACT.SIGNIN-14 |
| `packages/contracts/src/authentication.test.js`, `packages/contracts/src/authentication/types.test-d.ts` | Their tests |
| `packages/contracts/package.json` | `fast-check` as a `devDependency`, in the version the other packages use |
| `packages/conformance/src/authentication.js`, `src/index.d.ts`, `README.md` | CONTRACT.CONFORMANCE-4 |
| `packages/conformance/test/authentication.test.js`, `test/memory.js`, `test/mutants/authentication.js`, `test/mutants/authentication.mutant.js`, `test/index.test-d.ts` | CONTRACT.CONFORMANCE-4, CONTRACT.CONFORMANCE-6 |
| `packages/config/src/config.ts`, `src/providers.ts`, `src/load/rules.ts`, `src/host/index.ts`, `README.md` | CONFIG.FILE-3, CONFIG.FILE-4, CONFIG.LOADER-12, CONFIG.LOADER-24, HOST.SERVICE-6 |
| `packages/config/src/load/loader.test.ts`, `src/host/host.test.ts`, `test/types/config.test.ts` | Their tests |
| `packages/authentication-adapter-array/src/runtime.js`, `src/runtime.test.js`, `test/conformance.test.js`, `README.md` | CONTRACT.SIGNIN-13 |
| `packages/adapter-gcp/src/authentication/identity-platform/runtime.ts`, `runtime.test.ts`, `packages/adapter-gcp/test/contract/authentication.test.ts`, `packages/adapter-gcp/README.md` | GCP.SIGNIN-2, GCP.SIGNIN-4 |
| `packages/e2e-authentication/` | New: `package.json`, `src/descriptor.js`, `src/descriptor.d.ts`, `src/runtime.js`, `src/runtime.d.ts`, `src/runtime.test.js` |
| `packages/core/src/lib/script/auth/` | The modules of Implementation and their tests |
| `packages/core/src/lib/script/signing/envelope.ts` | The document type |
| `packages/core/src/lib/script/activity/sessions.server.test.ts` | Its mocks and calls follow the new modules |
| `packages/core/src/lib/script/agents/declared.server.test.ts` | It loads the sign-in page with cookies and an address |
| `packages/core/src/routes/login/` | The page, its components, `messages.ts`, `lastSignIn.ts` and their tests |
| `packages/core/genoa.config/e2e.ts`, `packages/core/package.json`, `pnpm-lock.yaml` | The provider `stepped`, labels, the role assignments of its users, the test adapter |
| `packages/core/e2e/server.ts`, `client.ts`, `browser.ts`, `bucket.ts`, `signIn.test.ts` | Sign-in through the new page |
| `packages/core/demo/demo.ts` | The placeholder `Email` and the button `Sign in` |
| `packages/core/src/routes/+page.svelte`, `packages/core/src/lib/components/Logout.svelte`, `packages/core/src/routes/signWords.browser.test.ts` | The amendment: the words of CONTRACT.SIGNIN-17 |
| `packages/config/src/index.ts` | The amendment: it exports the type `AuthenticationProviderEntry`, which `authenticationProvider` returns |
| `packages/core/src/lib/script/authorization/README.md` | The sign-in it draws |
| `packages/docs/src/routes/reference/contracts/authentication/+page.md` | The contract, and how to write an adapter with a second step |
| `packages/docs/src/routes/guide/sessions/+page.md`, `guide/config/services/+page.md`, `guide/config/providers/+page.md` | Choosing a provider, labels, the messages |
| `packages/docs/src/routes/guide/adapters/+page.md`, `guide/storage-layout/+page.md` | The fixture, and `security/sign-in/` |
| `.changeset/sign-in-steps.md` | A minor for `contracts`, `conformance`, `config`, `core`, `adapter-gcp` and `authentication-adapter-array` |

## Tests

A test this section does not name keeps its title and its assertions, and only its calls change:
`authenticate(email, password)` becomes `respond` with the option `password`, and `login(email, password, …)`
becomes `submitSignIn` with that form.

What core's functions take and answer has a new shape, so some assertions name it. In `providers.server.test.ts`,
the tests about an identity's form and about `agent:` subjects expect an `Answer`. In `signIn.server.test.ts`, the
tests of the limits expect an `Attempt`. In `limits.server.test.ts`, the test of a failing deletion lets only the
pair's deletion fail, because there are two.

### `packages/contracts/src/authentication.test.js` (unit)

The first row replaces `CONTRACT.SIGNIN-2: isRejection accepts only the three RejectionReason values`.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-2: isRejection accepts the four reasons, and retry beside credentials only` | Every reason, alone, with `retry` being `true`, `undefined`, `false` and values that are only truthy, and the invalid values of today's test | `isRejection` reads each | `true` for a reason alone or with `retry` undefined, and for `credentials` with `true`. `false` for the rest, `second-factor-required` included |
| `CONTRACT.SIGNIN-2: isChallenge accepts a challenge that follows every rule` | One with a form of each field type, one with a form without fields, one with several options | `isChallenge` reads each | `true` |
| `CONTRACT.SIGNIN-2: isChallenge refuses each broken rule` | A valid challenge with one thing broken: no options, no `state`, an empty or repeated `id` or `name`, an empty label, an unknown `kind` or type, two fields saying who signs in | `isChallenge` reads each | `false` |
| `CONTRACT.SIGNIN-2: isChallenge refuses each broken rule` | `null`, a list, and a function with the members of a challenge | `isChallenge` reads each | `false` |
| `CONTRACT.SIGNIN-2: isChallenge never throws` | Generated values of any shape | `isChallenge` reads each | A boolean (property-based) |
| `CONTRACT.SIGNIN-14: passwordSignIn offers an email and a password` | — | `signIn` is read | Exactly the option of CONTRACT.SIGNIN-14, and it follows CONTRACT.SIGNIN-2 |
| `CONTRACT.SIGNIN-14: respond hands the values to authenticate unchanged and answers what it answers` | An `authenticate` that notes its calls and answers an identity, a challenge and a rejection in turn, and generated emails and passwords | `respond` is called for `password` | One call with exactly the two values, and the very same answer |
| `CONTRACT.SIGNIN-14: any other option throws` | — | `respond` is called for `code` | It rejects with `authentication/unknown-option: code`, and `authenticate` is not called |

### `packages/contracts/src/authentication/types.test-d.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-2: an adapter declares its first screen and answers an Identity, a Challenge or a Rejection` | — | The types are compared | `Adapter`, `Challenge`, `Rejection`, `RejectionReason` and `Submission` equal those of CONTRACT.SIGNIN-2. An adapter without `signIn` is a type error |

### `packages/config/src/load/loader.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONFIG.FILE-4: authenticationProvider carries a label, and none when none is given` | A provider with `{ label: 'Guest' }`, one with `{}` and one without a third argument | The config is loaded | The first entry has the label. The other two have no member `label` |
| `CONFIG.LOADER-24, CONFIG.LOADER-17: a valid label reaches the manifest` | The labels `A`, 64 letters, and 64 emoji | The config is loaded | No issue, and the manifest's entry has the label |
| `CONFIG.LOADER-24: any other label is refused` | An empty string, 65 characters, a line break of each kind, whitespace before and after, a number, `null` | Each config is loaded | Exactly `config/invalid-label` at `authentication.providers.<key>.label`, with the message of CONFIG.LOADER-24 |
| `CONFIG.LOADER-12: the message says that providers are offered in key order` | A provider with the key `1` | The config is loaded | Exactly the message of CONFIG.LOADER-12 |

### `packages/config/src/host/host.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `HOST.SERVICE-6: a provider's label is the config's, or its key` | One provider with a label and one without | `authenticationProviderLabels` is read | An object with the label for the first and the key for the second, and no adapter is loaded |

### `packages/authentication-adapter-array/src/runtime.test.js` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-13, CONTRACT.SIGNIN-14: signs in through the first screen of passwordSignIn` | One user | `signIn` is read, and `respond` is called for `password` | The option of CONTRACT.SIGNIN-14, and the user's `Identity` |

### `packages/adapter-gcp/src/authentication/identity-platform/runtime.test.ts` (unit)

The second row replaces `GCP.SIGNIN-4: a pending second factor is rejected as second-factor-required`. The two other
tests of GCP.SIGNIN-4 expect `unsupported-step` too.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `GCP.SIGNIN-2: the first screen asks for an email and a password` | — | `signIn` is read | The option of CONTRACT.SIGNIN-14 |
| `GCP.SIGNIN-4: a pending second factor is a step the adapter does not support` | A `200` with an `mfaPendingCredential` | `respond` is called for `password` | `{ rejected: 'unsupported-step' }` |

### `packages/conformance/test/authentication.test.js` (conformance)

The suite runs against two in-memory adapters, one whose first screen asks for a password and one that asks
for an email alone. `CONTRACT.CONFORMANCE-6: each assertion fails against its mutant` gets these mutants. The first cell is
the title of the suite's test that fails, the others give the mutant.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-2: the first screen follows the contract and offers the fixture's first steps` | Mutants with a repeated option `id`, and without the fixture's option | The suite runs | This test fails, and the tests that need the option |
| `CONTRACT.SIGNIN-2: the steps of the identity return exactly it` | A mutant whose identity has another email. It replaces `CONTRACT.SIGNIN-2: the fixture's credentials return its identity` | The suite runs | This test and the sequence test fail |
| `CONTRACT.SIGNIN-2: every step but the last offers the next one` | Mutants whose challenge has an empty label, does not offer the next step, or whose `state` holds the password or the right code | The suite runs | This test fails. Without the next step, the wrong-code test fails too |
| `CONTRACT.SIGNIN-2: a wrong code and an empty one are rejected for credentials` | Mutants that accept any code, accept the empty one, throw for the empty one, or answer `disabled`. With the code on the first screen, mutants that ignore it, or allow a retry | The suite runs | This test fails |
| `CONTRACT.SIGNIN-2: the steps of the identity in several steps return exactly it` | A mutant that answers `credentials` to its right code | The suite runs | This test fails |
| `CONTRACT.SIGNIN-2: an unknown email is answered as a known one` | On the first screen without a password, mutants that reject an unknown email, or offer it another option | The suite runs | This test fails |
| `CONTRACT.SIGNIN-2: the steps of a disabled identity never sign it in` | A mutant that signs it in. It replaces `CONTRACT.SIGNIN-2: a disabled identity's correct password is rejected` | The suite runs | This test and the sequence test fail |
| `CONTRACT.SIGNIN-2: the steps of a disabled identity never sign it in` | A mutant that answers `disabled` to the email alone, on the first screen without a password | The suite runs | This test fails |
| `CONTRACT.SIGNIN-4: getIdentity returns the fixture's identity` | A mutant that answers `null` for the identity in several steps | The suite runs | This test and the sequence test fail |

`CONTRACT.CONFORMANCE-4: an adapter that only throttles or alternates allowed rejections passes the suite` gets one more
conforming adapter. It accepts each right code once and answers a wrong one without `retry`.

### `packages/e2e-authentication/src/runtime.test.js` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-2: the test adapter passes the conformance suite with each first screen` | The adapter with two users | `runAuthenticationConformance` runs for `password`, and for `mail` | Every test of the suite passes |

### `packages/core/src/lib/script/auth/submission.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-5: a submission holds the form's fields and nothing else` | A posted form with the two fields, `field.role` and `pending` | `submissionOf` reads it | Exactly the two values, and no `state` |
| `CONTRACT.SIGNIN-5: a code loses its whitespace, and every other value is passed as typed` | Values with spaces, tabs and `U+00A0` inside and around, for each field type | `submissionOf` reads them | The `code` has none left. The others are unchanged |
| `CONTRACT.SIGNIN-5: a missing field makes no submission` | A form without the field, and one with a file in its place | `submissionOf` reads each | `undefined` |
| `CONTRACT.SIGNIN-8: the identifier is the normalized email or username` | A form with a password before a `username` field, and ` Ada@Example.COM ` | `identifierIn` reads it | `ada@example.com` |
| `CONTRACT.SIGNIN-8: a form that names nobody has no identifier` | A form with a `code`, and one without fields | `identifierIn` reads each | `null` |
| `CONTRACT.SIGNIN-17: only an email and a username are kept` | A form with every field type | `keptValues` reads it | The values of `email` and `username` fields only |

### `packages/core/src/lib/script/auth/entries.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-15: entries follow the providers' order, then each one's options` | Two providers with two options each | `entriesOf` runs | Four entries in that order |
| `CONTRACT.SIGNIN-15: one configured provider names its entries by option` | One provider with two options | `entriesOf` runs | The two option labels |
| `CONTRACT.SIGNIN-15: several name them by provider, and by both where it has several options` | Providers `Staff` with one option and `Guest` with two | `entriesOf` runs | `Staff`, `Guest: Password`, `Guest: Code`. Each `label` is the option's own |
| `CONTRACT.SIGNIN-15: a provider left out still counts as configured` | Two configured, one offered | `entriesOf` runs | The provider's label |
| `CONTRACT.SIGNIN-15: an entry's address is encoded and names it back` | Generated keys and option ids with any characters | The address is parsed as a URL and given to `namedEntry` | The same entry (property-based) |
| `CONTRACT.SIGNIN-15: an address without an option names the provider's first` | A provider with two options | `namedEntry` gets its key and `null` | Its first entry |
| `CONTRACT.SIGNIN-15: an address that names nothing offered names no entry` | An unknown provider, an unknown option, an option without a provider | `namedEntry` gets each | `undefined` |

### `packages/core/src/lib/script/auth/pendingSignIn.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-16: a payload that follows the statement is read back` | A valid payload | `parsePending` reads it | The same pending sign-in |
| `CONTRACT.SIGNIN-16: a payload that breaks the statement is none` | A valid payload with each member missing or of another type, and with an invalid challenge | `parsePending` reads each | `undefined` |
| `CONTRACT.SIGNIN-16: it is expired from the millisecond of its expiry on` | An `expiresAt` of 1000 | It is parsed at 999 and at 1000 | The pending sign-in, then `undefined` |
| `CONTRACT.SIGNIN-16: the object is named by the hash of the token` | A fixed token | `pendingPath` runs | `.genoacms/security/sign-in/pending-` with the lowercase SHA-256 of the token's bytes and `.json` |
| `CONTRACT.SIGNIN-16: a challenge is kept with its named members only` | A challenge with an extra member at each level | `namedMembersOf` runs | None of the extra members |
| `CONTRACT.SIGNIN-16: a session cookie is no token, and a token is no session cookie` | A packed session, and generated tokens | `isPendingToken` and `unpackSessionCookie` read them | `false` for the session, `undefined` for every token |

### `packages/core/src/lib/script/auth/pendingSignIn.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-16: a pending sign-in is kept signed, and its token is not in it` | In-memory storage and real signing | `keepPending` runs, then `readPending` with its token | The same pending sign-in. The object is an envelope of `genoacms.pendingSignIn.v1` and lacks the token |
| `CONTRACT.SIGNIN-16: each pending sign-in has its own token of 32 bytes` | — | `keepPending` runs twice | Two different tokens of 43 base64url characters |
| `CONTRACT.SIGNIN-16: an object that cannot be trusted is none` | A changed payload, a signature of another document type, a revoked key, text that is no JSON, and a signed payload that is incomplete or expired | `readPending` reads each | `undefined` |
| `CONTRACT.SIGNIN-16: a missing one, and one of an unknown provider, are none` | No object, and one that names a provider the config lacks | `readPending` reads each | `undefined` |
| `CONTRACT.SIGNIN-16: a storage that cannot be read is no expiry` | A storage whose read fails | `readPending` runs | It rejects |
| `CONTRACT.SIGNIN-16: dropping one that is gone is silent` | No object | `dropPending` runs | It resolves, and nothing is logged |
| `CONTRACT.SIGNIN-16: a failed deletion is logged without the token` | A storage whose delete fails | `dropPending` runs | It resolves. One log line, without the token |

### `packages/core/src/lib/script/auth/providers.server.test.ts` (unit)

The trial of providers ends, so its tests are removed: every one under `signing in across providers`,
`the trial's mixed failures and logs (CONTRACT.S-1)` and `the trial, after CONTRACT.S-2`. `CONTRACT.SIGNIN-5: no branch of the trial
logs the email or the password` goes too. What they say about one provider's answer is in these rows.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-5: only the chosen provider is asked, once` | Three providers that note their calls | `respond` runs for the second | One call to it with the submission, none to the others |
| `CONTRACT.SIGNIN-5: each answer has its outcome` | A provider giving each answer and error of the table of CONTRACT.SIGNIN-5 | `respond` runs | The outcome of the row, and `retry` only for a rejection that carries it |
| `CONTRACT.SIGNIN-5: an answer that is none of the three is a failure` | `null`, a string, an identity with an empty subject, a rejection with an unknown reason, and an object that is two of the three, for each pair | `respond` runs | `sign-in-unavailable`, logged as `authentication/invalid-answer` |
| `CONTRACT.SIGNIN-5: only a message starting authentication/throttled is throttled` | Errors with that prefix, in other case, and with it further inside | `respond` runs | `too-many-attempts` for the first only |
| `CONTRACT.SIGNIN-5: a provider that cannot be constructed is unavailable and logged` | A host that fails to construct it | `respond` runs | `sign-in-unavailable`, and a line with the key and the message |
| `CONTRACT.SIGNIN-5: rejections and failures are logged without what the user entered` | Providers that reject for each reason and one that throws | `respond` runs with recognizable values and a recognizable `state` | One line each, with the key and the reason or message, and none of the values |
| `CONTRACT.SIGNIN-15: a first screen that breaks the contract is none` | Providers whose `signIn` is absent, empty, or has a repeated `id` | `firstScreenOf` runs | `undefined` |

### `packages/core/src/lib/script/auth/limits.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-8: the account is refused at its limit, from any address` | Five failures recorded with `passwordAccepted`, each from another address | `checkLimits` runs from a sixth address | `too-many-attempts` |
| `CONTRACT.SIGNIN-8: the account's failures do not refuse a password` | The same five failures | `checkLimits` runs with `passwordAccepted: false` from a new address | `allowed` |
| `CONTRACT.SIGNIN-8, CONTRACT.SIGNIN-11: the account's window and limit are the stored policy's` | A policy with 2 failures in 1 minute, and two failures from two addresses | `checkLimits` runs just before and at the end of the window | `too-many-attempts`, then `allowed` |
| `CONTRACT.SIGNIN-8: it rejects when the account counter cannot be read` | A storage whose read of that object fails | `checkLimits` runs with `passwordAccepted` | It rejects |
| `CONTRACT.SIGNIN-8: another provider's account with the same email is another account` | The same five failures | `checkLimits` runs for another provider from a new address | `allowed` |
| `CONTRACT.SIGNIN-8, CONTRACT.SIGNIN-9: a sign-in without an identifier has the address counter only` | An attempt with `identifier: null` | A failure is recorded | One object, the address's |
| `CONTRACT.SIGNIN-9: a failure before an accepted password leaves the account's counter alone` | An attempt with `passwordAccepted: false` | A failure is recorded | The pair's and the address's objects only |
| `CONTRACT.SIGNIN-9, CONTRACT.SIGNIN-10: a completed sign-in clears the pair and the account` | Failures in all three | `clearFailures` runs | The address's object is left |

### `packages/core/src/lib/script/auth/limits.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-10: the account is keyed by its provider and the identifier` | The provider `a` and ` Ada@Example.COM ` | The key is computed | `account-` and the lowercase SHA-256 of `a\nada@example.com` |

### `packages/core/src/lib/script/auth/signIn.server.test.ts` (unit)

The tests of `login`, `the sign-in limits`, `a counter that cannot be written` and `a storage outage during
sign-in` move here from `auth.server.test.ts`, with their titles and assertions.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.J-1f, CONTRACT.SIGNIN-16: a challenge starts no session and keeps a pending sign-in` | A provider that asks for a code | The password is submitted | `next-step`. The cookie holds a token, no session is started, no activity recorded, no failure counted |
| `CONTRACT.SIGNIN-16: members the contract does not name are not kept` | A challenge with an extra member at each level | The password is submitted | The stored challenge has none of them |
| `CONTRACT.J-1f, CONTRACT.SIGNIN-16, CONTRACT.SIGNIN-6: the next step goes to the same provider with its state` | A pending sign-in with a provider | The code is submitted | One call with exactly the code and the `state`. A session records the provider, the cookie is the session's, and the object is gone |
| `CONTRACT.SIGNIN-16: a further challenge keeps the expiry and changes the token` | A provider with three steps, and a clock | The second step is submitted after 4 minutes | A new token and object with the first expiry, the identifier and `passwordAccepted: true`. The old object is gone |
| `CONTRACT.SIGNIN-16: each result keeps or ends the pending sign-in` | A pending sign-in, and a provider giving each result of CONTRACT.SIGNIN-16's table | The step is submitted | The object, the cookie and the outcome of the row |
| `CONTRACT.SIGNIN-16: a sign-in ends 10 minutes after its first submission` | A pending sign-in, and a clock at its expiry | The step is submitted | `sign-in-expired`, no provider called, no cookie left |
| `CONTRACT.SIGNIN-16: an older form changes nothing` | A cookie of one pending sign-in, and a form with the hash of another | It is submitted | `next-step`, no provider called, and the object and the cookie are unchanged |
| `CONTRACT.SIGNIN-16: a later step without a cookie is expired` | No cookie, and one that holds no token | A form with `pending` is submitted | `sign-in-expired`, no provider called |
| `CONTRACT.SIGNIN-16: an older form is expired when the cookie's sign-in is too` | A cookie of an expired pending sign-in, and a form with the hash of another | It is submitted | `sign-in-expired`, no provider called, no cookie left |
| `CONTRACT.SIGNIN-16: a first screen ends the sign-in under way` | A pending sign-in | A first screen is submitted with a wrong password | The old object and its token are gone, and the outcome is `invalid-credentials` |
| `CONTRACT.SIGNIN-16: a storage that fails is unavailable and keeps the step` | Storage that fails while the next pending sign-in is written | A step is submitted that needs another one | `sign-in-unavailable`. The old object and the cookie are unchanged |
| `CONTRACT.SIGNIN-5: a form that was not offered reaches no provider` | An unknown provider, an unknown option, a missing field, on the first screen and on a later step | Each is submitted | `sign-in-expired`. No provider is called and no counter is read |
| `CONTRACT.SIGNIN-5: a provider that cannot be constructed makes its first screen unavailable` | A provider that fails to construct | Its form is submitted | `sign-in-unavailable`, and one log line with its key and the message |
| `CONTRACT.SIGNIN-5: a challenge that cannot be signed is unavailable` | A challenge whose `state` holds a lone surrogate | The password is submitted | `sign-in-unavailable`, and a log line with the provider's key |
| `CONTRACT.SIGNIN-8, CONTRACT.SIGNIN-16: the account counts from the step after the password` | A provider that accepts a password, and wrong codes | The password and a code are submitted | `passwordAccepted` is `false` for the first check and `true` for the second. The failure is recorded with `true` |
| `CONTRACT.SIGNIN-8, CONTRACT.SIGNIN-16: an identifier given in a later step is kept from there` | A provider that asks a button, then a username, then a code | The three are submitted | The attempts have `null`, the username and the username |
| `CONTRACT.SIGNIN-16: the cookie of a pending sign-in is protected as a session's is, and ends with it` | A provider with three steps, and a clock | The first step is submitted, and the second 4 minutes later | Both cookies are `httpOnly`, `sameSite: 'lax'` and for `/`. They last 600 and 360 seconds |
| `CONTRACT.SIGNIN-16: a pending sign-in that cannot be read is unavailable and stays` | Storage that fails to read the object | The code is submitted | `sign-in-unavailable`, no provider called. The object and the cookie are unchanged |
| `CONTRACT.SIGNIN-17: a failure gives back the email and nothing else` | A provider that refuses the password | The first screen is submitted | `kept` holds the email as typed, and no other member |
| `CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-9: a session that cannot be opened is unavailable: $name` | A session store that rejects, and an access token that cannot be signed, with the limits watched | Right details are submitted | `sign-in-unavailable` with the email alone in `kept`, no cookie, no counter recorded or cleared, and one log line with the cause |
| `CONTRACT.SIGNIN-5: authorization data that cannot be asked is unavailable` | `resolvePrincipal` rejects | Right details are submitted | `sign-in-unavailable`, no session started, and one log line with the cause |
| `CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-16: a later step whose session cannot be stored keeps the pending sign-in` | A pending sign-in, and a session store that rejects once | The right code is submitted, then again | `sign-in-unavailable` with the object and the cookie unchanged, and a log line with the cause and without the code, the token or the `state`. Then signed in |
| `CONTRACT.SIGNIN-16: starting again ends the pending sign-in` | A pending sign-in | `startAgain` runs | The object and the cookie are gone |
| `CONTRACT.SIGNIN-5: nothing written holds a value, a state or a token` | Every branch of CONTRACT.SIGNIN-5 and CONTRACT.SIGNIN-16, with recognizable values | Each runs, with `console` and both output streams captured | None of the values, the states and the tokens |

### `packages/core/src/lib/script/auth/loginPage.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-15: the page offers every provider that can be constructed` | Three providers, one failing to construct and one with an invalid `signIn` | `loginPage` runs | The entries of the third, and one log line for each other one with its key |
| `CONTRACT.SIGNIN-15: without an entry signing in is unavailable` | Only providers that fail | `loginPage` runs | `unavailable` |
| `CONTRACT.SIGNIN-15: the address names the open entry` | Two providers | `loginPage` runs for the address of the second, and for an unknown one | `named` is the second's address, then `null` |
| `CONTRACT.SIGNIN-16: a pending sign-in shows its step, whatever provider the address names` | A pending sign-in with two options | `loginPage` runs for `?provider=other`, for `?option=<second>` and for `?option=unknown` | The first option open, then the second, then the first |
| `CONTRACT.SIGNIN-16: what the page gets holds no state` | A pending sign-in with a recognizable `state` | `loginPage` runs | The state is nowhere in the result |
| `CONTRACT.SIGNIN-16: a token that names nothing is dropped without a message` | A cookie with a token of no object | `loginPage` runs | The first screen, and the cookie is cleared |
| `CONTRACT.SIGNIN-16: a storage that cannot be read makes signing in unavailable` | A storage whose read fails | `loginPage` runs | `unavailable`, and the cookie stays |

### `packages/core/src/lib/script/agents/declared.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGENT.ACCOUNT-1: a declared token shorter than 43 characters closes the agent endpoint` | As today | As today, with an empty cookie jar and the address `/login` for the sign-in page | As today, and the sign-in page resolves to an object with `page` instead of `undefined` |

### `packages/core/src/routes/login/page.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-5: a signed-in user is redirected, and nothing they submit is processed` | A valid session | The page is loaded, and both actions are called | 303 to `/dashboard` each time. No provider is called and no cookie changes |
| `CONTRACT.SIGNIN-16: starting again ends the sign-in and shows the first screen` | No session | The action `restart` runs | `startAgain` gets the cookies, and the answer is 303 to `/login` |
| `CONTRACT.SIGNIN-5: each outcome has its answer` | `submitSignIn` answering each outcome | The action `submit` runs | 303 to `/dashboard`, 303 to `/login`, and 400 with the reason and the kept values |

### `packages/core/src/routes/login/login.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-17: each field type has its input, keyboard and autofill` | A form with one field of each type | The page is shown | In order, each with its label, `required`, and the attributes of the table |
| `CONTRACT.SIGNIN-17: a form without fields is one button with the option's label` | The option `Continue with Acme`, on a later step, and on a first screen under the name `Partners` | The page is shown | One button `Continue with Acme` each time, and no input |
| `CONTRACT.SIGNIN-17: a label is text` | The label `<b>x</b>` on a field, an option and a provider | The page is shown | The text as it is, and no `b` element |
| `CONTRACT.SIGNIN-17: a failure keeps the email and empties the rest` | Filled fields of every type | The submission fails | `email` and `username` keep their values. The others are empty |
| `CONTRACT.SIGNIN-17: a page rendered after a failure starts from the kept email` | A failure with a kept email, and nothing typed | The page is shown | The email is in its field, and the password is empty |
| `CONTRACT.SIGNIN-15: one entry shows no list` | One entry | The page is shown | Its form, no name above it and no link to another entry |
| `CONTRACT.SIGNIN-15: the entry last submitted here is open` | Three entries, the third remembered, and an address that names none | The page is shown | The third is open, and the first two are listed as links to their addresses |
| `CONTRACT.SIGNIN-15: a submitted first screen is remembered by its address` | Three entries, the second open | Its form is submitted | `genoacms.lastSignIn` holds its address |
| `CONTRACT.SIGNIN-15: the address wins over the browser's memory` | The third remembered, the address naming the second | The page is shown | The second is open |
| `CONTRACT.SIGNIN-15: an entry someone has begun to fill stays open` | The third remembered, and text in the first one's email before the page is live | The page becomes live | The first stays open, with its text |
| `CONTRACT.SIGNIN-15: a remembered entry that is not offered is ignored` | An address remembered that no entry has | The page is shown | The first is open |
| `CONTRACT.SIGNIN-15: a browser without storage still signs in` | A `localStorage` that throws | The page is shown and submitted | The first is open, and the form is submitted |
| `CONTRACT.SIGNIN-5: each outcome has its message` | Each failure, on a first screen and on a later step | The page is shown | Its text in the element with the role `alert` |
| `CONTRACT.SIGNIN-15: a page without an entry says that signing in is unavailable` | The kind `unavailable`, and a first screen without entries | The page is shown | The message of `sign-in-unavailable`, and no form |
| `CONTRACT.SIGNIN-15: only a refused first screen with other entries suggests them` | `invalid-credentials` with one entry, with two, and on a later step | The page is shown | The suggestion with two entries only |
| `CONTRACT.SIGNIN-16: a later step lists its other options and offers to start again` | A step with two options | The page is shown | The first open, the second a link to `/login?option=<id>`, and a button `Start again` |
| `CONTRACT.SIGNIN-16: the form of a later step carries the pending sign-in it was shown for` | A step with a code | It is submitted | `pending` and the code are posted, and nothing is remembered as the way last used |
| `CONTRACT.SIGNIN-16: after a retry the submitted option stays open` | A step with two options, the second one open | It is submitted and fails as `invalid-credentials` | The second is still open, with the message |
| `CONTRACT.SIGNIN-16: a next step is not announced as signed in` | A first screen | Its submission redirects to `/login`, and another one to `/dashboard` | `Signing in` while each waits. The toast `Signed in` for the second only |
| `CONTRACT.SIGNIN-17: the button says what it does: $name` | A first screen, a later step, and a form without fields | The page is shown | `Sign in`, `Continue`, and the option's label |

### `packages/core/src/routes/signWords.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-17: the start page offers to sign in` | The start page | It is shown | A link `Sign in` to `/login` |
| `CONTRACT.SIGNIN-17: signing out is called so` | The component `Logout` | It is pressed, and core redirects | A button named `Sign out`, `Signing out` while it waits, then the toast `Signed out` |
| `CONTRACT.SIGNIN-17: a sign-out that fails is called so` | The component `Logout` | It is pressed, and core answers an error | The toast `Signing out failed`, and no `Signed out` |

### `packages/core/e2e/signIn.test.ts` (e2e)

`e2e.ts` gets a third provider `stepped` with the label `Stepped`. `client.signIn` takes the provider's key,
`primary` when absent. The first row replaces the present test of CONTRACT.J-1a. `CONTRACT.SIGNIN-5: a credentials rejection moves
on to the next provider` is removed.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.J-1a, CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-6, CONTRACT.SIGNIN-15: the chosen provider signs the user in` | The same email in `primary` and `secondary`, with two passwords | `/login` is opened, and its first entry's form submitted with the first password | The page opens with the form of `primary`. The access token carries `provider: primary` |
| `CONTRACT.J-1e, CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-15: only the picked provider is asked` | The same users | The second password is submitted to `secondary`, then to `primary` | Signed in by `secondary`, and the server's output names no other provider. Then `invalid-credentials` |
| `CONTRACT.J-1e, CONTRACT.SIGNIN-15: a browser remembers the way last used` | A browser at `/login` | The user picks `secondary`, signs in, signs out and opens `/login` | The form of `secondary` is open |
| `CONTRACT.J-1e, CONTRACT.J-1f, CONTRACT.SIGNIN-15, CONTRACT.SIGNIN-16: signing in works without JavaScript` | A browser without JavaScript | The user picks `Stepped: Password and code`, enters a wrong code, then the right one | The message on the same step, then the dashboard |
| `CONTRACT.J-1b, CONTRACT.SIGNIN-5: details the provider refuses fail as invalid-credentials` | A wrong password, an unknown email and a stranger the authorization data does not know | Each is submitted | `invalid-credentials` three times |
| `CONTRACT.J-1c, CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-15: a provider that fails is unavailable, and the others still work` | `secondary` without its users, so that it cannot be constructed | A form for it is submitted, and one for `primary` | `sign-in-unavailable`, then signed in. `/login` does not list `secondary` |
| `CONTRACT.J-1f, CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-6, CONTRACT.SIGNIN-16: a code completes the sign-in` | A user of `stepped`, in a browser | The password, a reload, a wrong code and the right one | The code step after the password and after the reload, the message on the same step, then the dashboard. The session records `stepped` |
| `CONTRACT.J-1f, CONTRACT.SIGNIN-17: the code field is shown as its type says` | The code step in a browser | A wrong code is submitted | Before: a field labelled `Code`, with a numeric keyboard and `one-time-code`. After: the same field, empty |
| `CONTRACT.SIGNIN-12, CONTRACT.SIGNIN-16: a pending sign-in opens no page of the admin area` | The cookie after the password | `/dashboard` is requested | 303 to `/` |
| `CONTRACT.J-1g, CONTRACT.SIGNIN-8, CONTRACT.SIGNIN-9: codes guessed from several addresses are refused for the account` | A user of `stepped`, and clients at `127.0.0.2`, `127.0.0.3` and `127.0.0.4` | Three wrong codes come from the first, two from the second, and the right one from the third | `too-many-attempts` for the right code. The password was still accepted there |
| `CONTRACT.J-1h, CONTRACT.SIGNIN-16: starting again leads to the first screen` | A pending sign-in in a browser | The user presses `Start again` | The first screen without a message. The object is gone from the bucket |
| `CONTRACT.J-1h, CONTRACT.SIGNIN-16: a step of a sign-in that is gone fails as expired` | A pending sign-in whose object is deleted from the bucket | The right code is submitted | `sign-in-expired`, and the cookie is cleared |

The last test, `CONTRACT.SIGNIN-5: no line the server wrote contains an email or a password`, also looks for the
codes, the tokens of pending sign-ins and the test adapter's `state`. A client gets its address from Node's
`http.request` with `localAddress`. CONTRACT.J-1d keeps its two tests.

## Steps

1. Baseline: `pnpm -r --no-bail run test`, core's `e2e/signIn.test.ts` and the documentation checker.
2. Tests: all of the above, by a session that has not seen the implementation. What fails today is marked `it.fails`.
   - A test reaches a missing module or export through an `import()` of a path in a variable, so that every type check passes.
   - Changes to tests that pass today, the type tests and the conformance suite cannot be marked. They are kept as patches, and committed with the code of their step.
3. `contracts`, then `conformance` with its in-memory adapters and mutants.
4. The two first-party adapters and the test adapter.
5. `config`: the label, its rule and the host's member.
6. Core: the pure modules, then `pendingSignIn.server.ts`, the limits, the providers, `signIn.server.ts` and `loginPage.server.ts`.
7. The login page, then the e2e helpers, the demo script and `genoa.config/e2e.ts`.
8. Remove the `it.fails` markers. No assertion changes.
9. The docs site, the READMEs and the changeset, in a commit of their own.
10. Make the architecture documents current: drop the markers, put the History entry of the old call in the past, name the test files, set `verified`, and regenerate the map. The markers of RFC-0080 stay.

**Amendment of 2026-12-24.** The tests of its rows, then `signIn.server.ts`, the words and the type export, then the documents.

## Verification

| Command | Expected |
| :-- | :-- |
| `pnpm run build && pnpm run check && pnpm run lint` | Every package builds and passes |
| `node scripts/test-level.mjs unit` | Every test passes |
| `node scripts/test-level.mjs conformance` | Every test passes, with one failing test title for each new mutant |
| `GENOACMS_TEST_GCP=1 pnpm --filter @genoacms/core exec vitest run --mode e2e e2e/signIn.test.ts` | Every test passes on real Google Cloud |
| `GENOACMS_TEST_GCP=1 GENOACMS_TEST_GCP_IDENTITY=1 pnpm --filter @genoacms/adapter-gcp exec vitest run test/contract/authentication.test.ts` | Every test passes |
| `grep -rn "second-factor-required\|secondFactor" packages --include=*.ts --include=*.js --include=*.md --exclude=CHANGELOG.md --exclude-dir=node_modules` | Only two tests that refuse the old reason, one mutant that answers it, and that file's variable `secondFactor` |
| `node docs/tools/check-docs.mjs docs` | 0 errors |

A falsification audit covers every statement in `changes`, and a scenario audit CONTRACT.J-1a to CONTRACT.J-1h, before the
RFC is `implemented`.
