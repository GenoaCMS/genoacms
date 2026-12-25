---
type: rfc
number: 88
title: Managing passkeys
status: auditing
commits: [5d8bba18, 7bbf9439, 306addbe, eb06e2c1]
audit: []
depends: [87]
architecture: [architecture/passkeys.md, architecture/authorization.md, architecture/activity.md]
changes: [PASSKEYS.KEY-10 added, PASSKEYS.KEY-11 added, PASSKEYS.KEY-12 added, PASSKEYS.KEY-13 added, PASSKEYS.KEY-3 compatible, PASSKEYS.KEY-4 compatible, ACCESS.CHANGE-3 compatible, ACCESS.DECLARATION-4 compatible, ACCESS.CHECK-3 compatible, ACTIVITY.RECORD-1 compatible]
commit-subject: "feat: people manage their passkeys, and managers make setup links (RFC-0088)"
---

# RFC-0088: Managing passkeys

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

People see their own passkeys in Configuration, add one and remove one. A manager adds a person and makes their
setup link in `Roles and access`. It is the last of the passkey RFCs. With it, a lost phone no longer means a
reset for everybody.

**Amended 2026-12-24.** During an outage, whoever adds or removes a passkey or makes a link is told that passkeys
are unavailable, and no longer reads an internal error or gets an error page (PASSKEYS.F-1).

```text
Configuration › My passkeys                     Configuration › Roles and access

Laptop      added 2026-12-24   [Remove]         jo@example.com        via passkey
Phone       added 2026-12-26   [Remove]         [Editor]
[ Add ]                                         [Delete] [Create setup link] [Assign roles]

after 10 minutes:
To change your passkeys, sign in again.  [ Sign in again ]
```

## Specification

### Where the changes are

Green is new, amber is changed, and the rest stays as it is.

```mermaid
flowchart LR
  person[A person]
  manager[Account manager]
  subgraph core [GenoaCMS core]
    own["My passkeys<br/>PASSKEYS.KEY-11, PASSKEYS.KEY-12"]
    recent["A recent sign-in<br/>PASSKEYS.KEY-13"]
    iam["Roles and access<br/>PASSKEYS.KEY-10, ACCESS.CHANGE-3, ACCESS.CHECK-3, ACCESS.DECLARATION-4"]
    navigation["Navigation"]
    links["Setup links<br/>PASSKEYS.KEY-7"]
    store["Passkey document<br/>PASSKEYS.KEY-1, PASSKEYS.KEY-2"]
    sessions["Session records<br/>CONTRACT.SIGNIN-6"]
    activity["Activity record<br/>ACTIVITY.RECORD-1"]
  end
  person --> navigation --> own
  manager --> iam
  own --> recent
  recent -->|when it began| sessions
  own --> links
  own --> store
  iam --> links
  links --> store
  own --> activity
  iam --> activity
  classDef new stroke:#1a7f37,stroke-width:3px
  classDef changed stroke:#9a6700,stroke-width:3px
  class own,recent new
  class iam,navigation,activity changed
```

### Decisions

`passkeys.md` holds the decisions of the whole. These make this part smaller than it was planned.

| Decision | Reason | Cost |
| :-- | :-- | :-- |
| A sign-in in the last 10 minutes, in place of confirming each change with a passkey | Signing in proves the same and exists already. A confirmation needs its own signed token, a key for it and a second flow in the browser | For 10 minutes after a sign-in, whoever has the session can add or remove a device |
| `Roles and access` shows neither the number of passkeys nor an open link | It would read the passkey document on a page about roles, and need its own message for damage | A manager cannot see whether somebody has set up a passkey yet |
| An account of `passkey` is never replaced | Core makes its subject, so there is no request that could name it | A wrong email is corrected by removing the account and adding it again |

### `architecture/passkeys.md`

#### PASSKEYS.KEY-10 · Passkeys in Roles and access

On `/configuration/iam`, the card of each stored account of the provider `passkey` offers `Create setup link`
(PASSKEYS.KEY-7), with roles or without. The link is shown once. Making it needs, checked in this order:

1. `config:users:manage`;
2. no lock, or it fails with `administration/locked-by-configuration` (`authorization.md` ACCESS.DECLARATION-4);
3. a known account of this provider, or it fails with `passkeys/unknown-person: <account>`, that is not declared in the config, or it fails with `passkeys/declared`: CLI.COMMAND-23 makes that link;
4. `config:roles:manage`.

Adding an account of this provider asks for an email and roles, and for no subject. Core makes the subject, a
random UUID. A request that brings one is refused with `user/subject-not-accepted`, so such an account is
never replaced either. The other rules of `authorization.md` ACCESS.CHANGE-3 stay. Without `authentication.passkeys`, adding one
and making a link fail with `passkeys/not-configured`, right after the lock is checked.

#### PASSKEYS.KEY-11 · Removing a passkey

A person removes only their own passkeys (PASSKEYS.KEY-12). Removing one takes it from them, removes their open link and
sets their `endedAt` to 10 seconds after the current time, in one change. A passkey they do not have fails
with `passkeys/not-found`, and their only one with `passkeys/last-passkey`.

#### PASSKEYS.KEY-12 · My passkeys

`/configuration/passkeys`, titled `My passkeys`, lists the passkeys of the signed-in person by name, with the day each was added.
It needs no permission, only a session of the provider `passkey` whose person is known. Such a person sees the entry
`Configuration` in the navigation, whatever their permissions, and the card `My passkeys` on it. In any other
session, the entry depends on permissions as before, the card is absent and the address answers 404.

| Action | Effect |
| :-- | :-- |
| `Add` | makes a setup link for the person's own account (PASSKEYS.KEY-7), shown once with `Open here` |
| `Remove`, not offered for the only passkey | PASSKEYS.KEY-11. The person is signed out here too, and sees the login page with `passkey` chosen |

Both need PASSKEYS.KEY-13, and neither is stopped by the lock. Before removing, the page says that the person will be
signed out everywhere.

#### PASSKEYS.KEY-13 · A recent sign-in

An action of PASSKEYS.KEY-12 runs only in a session that began less than 10 minutes ago and has not ended (PASSKEYS.KEY-6).
Otherwise it fails with `passkeys/sign-in-again` and changes nothing. When it began is what the stored
session record says (CONTRACT.SIGNIN-6). The record is the one the request's cookie names. It counts only when the cookie also
holds its refresh token, the current one or the one just replaced, and when its subject and provider are those of the
signed-in person. The identifier of a session is no secret, so it proves nothing alone. Whether the session has ended is decided against the document that is changed.

In a session that is older or has ended, the page offers `Sign in again` in place of the actions. It signs
the person out and leads to the login page with `passkey` chosen.

### The other statements

| Statement | Change |
| :-- | :-- |
| PASSKEYS.KEY-3 | While the document is damaged or cannot be read, `My passkeys` says that passkeys are unavailable |
| PASSKEYS.KEY-3 | Then removing a passkey, and making a setup link in `Roles and access`, fail with `passkeys/damaged: <reason>` or `passkeys/unavailable`. The interface says it in words. The cause of the second is logged |
| PASSKEYS.KEY-3 | A session record that cannot be read counts as storage that cannot be reached, for adding a passkey too |
| PASSKEYS.KEY-4 | The provider `passkey` is offered when an account is added, after those of the config |
| `authorization.md` ACCESS.CHANGE-3 | Creating or replacing an account of the provider `passkey` is refused with `user/subject-not-accepted` when the request brings its subject, after `user/invalid-principal-key` and before `user/declared-in-configuration` |
| `authorization.md` ACCESS.DECLARATION-4 | The lock refuses making a setup link for another person, and does not stop managing one's own passkeys |
| `authorization.md` ACCESS.CHECK-3 | A setup link for another person needs `config:users:manage` and `config:roles:manage`. One's own passkeys need no permission |
| `activity.md` ACTIVITY.RECORD-1 | `passkey.link` with `{ account }`. `passkey.remove` with `{ account, passkey }` when it succeeded, and with `{ account }` when it failed |

### Scenarios

This RFC builds the last scenarios of `passkeys.md`:

- PASSKEYS.J-3a, a manager adds a person;
- PASSKEYS.J-3b, a person lost their only device;
- PASSKEYS.J-3c, an account is compromised;
- PASSKEYS.J-4a, a person adds another device;
- PASSKEYS.J-4b, a person removes a device.

## Non-goals

- Removing or seeing somebody else's passkeys (PASSKEYS.U-7), and renaming a passkey.
- When a passkey was last used (PASSKEYS.D-8), and a list of sessions.
- Changing the email of an account.
- Correcting CONTRACT.F-72, that a damaged form is answered with a server error.

## Critique

**Pros**
- One lost device is dealt with by its person alone, or with one link from a manager.
- It adds no key, no token and no browser code for signing. The link, the setup page and the login page are used as they are.

**Cons & trade-offs**
- A person who signed in this morning signs in once more before each round of changes.
- Making a link and removing a passkey sign with the root, which takes about a second (PASSKEYS.S-2).

**Blindspots & missed edge cases**
- Removing a passkey does not stop an access token at once. It works until it expires, 15 minutes by default (PASSKEYS.D-4), but cannot change passkeys: PASSKEYS.KEY-13 refuses a session that has ended.
- Somebody who took over a session in its first 10 minutes can remove the other passkeys, after adding their own. The way back is a new account (PASSKEYS.J-3c), or for a declared person `genoa passkey-reset`.
- `passkeyAnswer` lists the refusals it hands on. A refusal added later and forgotten there reads as an outage. The log shows its name.
- Whoever signs in again within 10 seconds of a removal is asked to sign in once more, as PASSKEYS.KEY-6 says.
- A manager with both permissions can make a link for their own stored account in `Roles and access`, without a recent sign-in. They can give any role to any account anyway.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

### Sessions (`packages/core/src/lib/script/auth/auth.server.ts`)

```ts
/** PASSKEYS.KEY-13. When the session of the request began. `undefined` when its record is gone, is not that of `user`, or when the cookie does not hold its refresh token. */
async function sessionBeganAt (cookies: Cookies, user: { sub: string, provider: string }): Promise<number | undefined>
```

It reads the family that the cookie names with `loadFamily`, and compares the subject and the provider. `assessToken` has to
say `current` or `concurrent` about the refresh token of the cookie. Any other answer gives `undefined`, and revokes
nothing. It rejects when the record cannot be read.

### Passkeys (`packages/core/src/lib/script/passkeys/`)

- `links.server.ts`: `createSetupLink(subject, email?, permit?)`. `permit(document)` runs inside the change, before the link is put in, and throws to refuse.
- `provider.server.ts` exports `hasEnded`.
- `own.server.ts` is new. `ctx.subject` is `passkey:<subject>`:

```ts
interface OwnPasskeys { passkeys: Array<{ id: string, name: string, addedAt: number }>, recent: boolean }

/** PASSKEYS.KEY-12, PASSKEYS.KEY-13. Rejects when the document cannot be read. */
async function readOwnPasskeys (ctx: AuthContext, beganAt: number | undefined): Promise<OwnPasskeys>
/** PASSKEYS.KEY-12, PASSKEYS.KEY-13. Gives the address. */
async function createOwnSetupLink (ctx: AuthContext, beganAt: number | undefined): Promise<string>
/** PASSKEYS.KEY-11, PASSKEYS.KEY-13 */
async function removeOwnPasskey (ctx: AuthContext, beganAt: number | undefined, id: string): Promise<void>
```

- `recent` and the refusal use one function over the document, the subject, `beganAt` and the current time. Both changes call it inside the change. The removal checks it first, then that the passkey is there, then that it is not the only one.
- Both changes run in `recordChange`, as `passkey.link` and `passkey.remove`.

### Accounts (`packages/core/src/lib/script/configuration/user.server.ts`)

```ts
/** PASSKEYS.KEY-10. Core makes the subject. */
async function createUserPasskeyAccount (ctx: AuthContext, account: { email: string, roles: string[] }): Promise<AdministrationResult<void>>
/** PASSKEYS.KEY-10. `account` is the principal key. Gives the address, or throws the refusal. */
async function createUserSetupLink (ctx: AuthContext, account: string): Promise<string>
```

- `upsertUserAccount` refuses a principal key of the provider `passkey`, among the refusals of ACCESS.CHANGE-3 and so after the checks of ACCESS.CHECK-3. `createUserPasskeyAccount` shares the rest with it.
- `createUserSetupLink` runs in `recordChange` as `passkey.link`.
- Both refuse with `passkeys/not-configured` without `host.passkeys`, right after the lock is checked. `createUserPasskeyAccount` returns it as the `reason`, and `createUserSetupLink` throws it.
- `createUserSetupLink` names the principal key in `passkeys/unknown-person: <account>`, where `describePerson` names the subject alone.

### Pages (`packages/core/src/routes/(admin)/`)

- `pages.ts`: `Configuration` gets `provider: 'passkey'`. A pure function `offeredPages(grants, user)` gives the entries whose permission is held or whose `provider` is that of the session. `Navbar.svelte` and `MobileNav.svelte` both show what it gives.
- `configuration/+page.svelte` shows the card `My passkeys` in a session of `passkey`.
- `configuration/passkeys/+page.server.ts`: `load` and the actions `add`, `remove` (member `id`) and `signInAgain`. All answer 404 unless `host.passkeys` is there and the session's provider is `passkey`. `load` gives `{ unavailable: true }` when `readOwnPasskeys` or `sessionBeganAt` rejects, and logs why. `add` gives `{ link }`. `remove` and `signInAgain` call `logout` and answer 303 to `/login?provider=passkey`.
- `configuration/iam/+page.server.ts`: `authProviders` is `providerKeys()`. `createAccount` with the provider `passkey` and no subject calls `createUserPasskeyAccount`. With a subject it calls `upsertUserAccount` as for any provider, which refuses it. The new action `createSetupLink` (member `subject`) gives `{ link }`.
- `configuration/iam/+page.svelte` names the person of a link by the email of the card, or by the subject when it is empty.
- `configuration/iam/CreateAccount.svelte` leaves the field for the subject out while `passkey` is chosen, and says that core makes it.
- `configuration/SetupLink.svelte` shows a link once, in a modal like `IssuedToken.svelte`, for both pages. `My passkeys` adds `Open here`.
- `passkeyAnswer(run, success)` in `configuration/passkeyAnswer.server.ts`, new, does what `answer` does, for `remove` and `createSetupLink`. An error that is no refusal in the list below is logged as `[genoacms:passkeys] the action failed: <message>` and becomes `passkeys/unavailable`. A `PermissionDeniedError` stays thrown.
- `add` answers `fail(400, { reason: 'unavailable' })` when the session record cannot be read, and logs the cause as `load` does.
- `answer` moves from `iam/+page.server.ts` to `configuration/answer.server.ts`, which both pages use.
- The day of a passkey is its date in UTC, as `2026-12-24`.

| Text | Where |
| :-- | :-- |
| `To change your passkeys, sign in again.` | in place of the actions, with the button `Sign in again` |
| `Remove <name>. You are signed out everywhere, here too.` | the question before removing |
| `Send this link to <email or subject>. It works once and for 24 hours, and cannot be shown again.` | the link in `Roles and access` |
| `Open this link on the device you want to add. It works once and for 24 hours, and cannot be shown again.` | the link in `My passkeys` |
| `Passkeys are unavailable right now. Try again later.` | `My passkeys`, PASSKEYS.KEY-3 |
| `Sign in again to change your passkeys.` | `passkeys/sign-in-again` |
| `Your only passkey cannot be removed. Add another one first.` | `passkeys/last-passkey` |
| `That passkey is already gone. Reload to see the current ones.` | `passkeys/not-found` |
| `Somebody else changed the passkeys at the same time. Try again.` | `passkeys/busy` |
| `That person is declared in genoa.config. Make the link with genoa passkey-link.` | `passkeys/declared` |
| `The stored passkeys are damaged. An operator has to run genoa passkey-reset.` | `passkeys/damaged` |
| `Passkeys are unavailable right now. Try again later.` | `passkeys/unavailable` |
| `Passkeys are not switched on in genoa.config.` | `passkeys/not-configured` |
| `That account no longer exists. Reload to see the current ones.` | `passkeys/unknown-person` |

The last nine are in `refusalMessage.ts`. `passkeyAnswer` hands on eight of them, all but
`passkeys/unavailable`, and `administration/locked-by-configuration`, each alone or followed by `: <detail>`.
Every other error becomes `passkeys/unavailable`, and so does `passkeys/unavailable: <reason>`.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/core/src/lib/script/auth/auth.server.ts` | `sessionBeganAt` |
| `packages/core/src/lib/script/passkeys/links.server.ts`, `provider.server.ts`, `store.server.ts`, `own.server.ts` | The service. `store.server.ts` exports the 10 seconds of `endedAt` |
| `packages/core/src/lib/script/configuration/user.server.ts`, `packages/core/src/lib/script/authorization/administration.server.ts`, `administration.ts` | Accounts and their links |
| `packages/core/src/routes/(admin)/pages.ts`, `Navbar.svelte`, `MobileNav.svelte` | The navigation |
| `packages/core/src/routes/(admin)/configuration/+page.svelte`, `answer.server.ts`, `passkeyAnswer.server.ts`, `refusalMessage.ts`, `SetupLink.svelte` | What both pages share |
| `packages/core/src/routes/(admin)/configuration/passkeys/` | `My passkeys` |
| `packages/core/src/routes/(admin)/configuration/iam/+page.server.ts`, `+page.svelte`, `CreateAccount.svelte` | `Roles and access` |
| `packages/core/e2e/passkeyAccounts.test.ts`, `passkeys.test.ts`, `passkey.ts` | The end-to-end run. `setUpPasskey` moves to `passkey.ts`, which both test files use |
| `packages/core/evidence/permissionMatrix.ts`, `permissionMatrix.test.ts` | The two new operations on accounts, each allowed for exactly the roles of ACCESS.CHECK-3 |
| The test files below | The tests below |
| `packages/docs/src/routes/guide/passkeys/+page.md` | How people use it |
| `.changeset/passkey-setup.md` | One more sentence |

## Tests

### `packages/core/src/lib/script/passkeys/own.server.test.ts` (unit)

Memory storage and memory secrets, as `links.server.test.ts` uses them.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-12: a person sees their own passkeys and nobody else's` | Two people with passkeys | `readOwnPasskeys` | The `id`, `name` and `addedAt` of the first one's, and nothing more |
| `PASSKEYS.KEY-12, ACTIVITY.RECORD-1: adding makes a link for the person's own account` | A recent session | `createOwnSetupLink` | A link that `openSetup` opens for that person. An entry `passkey.link`, `succeeded` |
| `PASSKEYS.KEY-11, ACTIVITY.RECORD-1: removing takes the passkey and the open link away, and ends the person's sessions` | Two passkeys, an open link, a recent session | `removeOwnPasskey` | One write: the other passkey, no link, `endedAt` 10 seconds ahead. Other people unchanged. An entry `passkey.remove` with the name |
| `PASSKEYS.KEY-11, PASSKEYS.KEY-6: after a removal no session of the person is renewed` | Two sessions of the person, one of another | `removeOwnPasskey`, then `renewedIdentity` | `null` for the first two, an identity for the third |
| `PASSKEYS.KEY-11: the only passkey stays` | One passkey | `removeOwnPasskey` | `passkeys/last-passkey`, nothing written, an entry `failed` without `passkey` |
| `PASSKEYS.KEY-11: a passkey of somebody else is not found` | The `id` of another person's passkey, and an unknown one | `removeOwnPasskey` | `passkeys/not-found`, nothing written |
| `PASSKEYS.KEY-11, PASSKEYS.KEY-2: of two removals at once one passkey stays` | Two passkeys, two recent sessions | Both removed at once | One succeeds, one fails, one passkey is stored |
| `PASSKEYS.KEY-13: a session that is not recent changes nothing: $name` | Began exactly 10 minutes ago, longer ago, at an unknown time, or at the `endedAt` of the person or of the document | Both changes | `passkeys/sign-in-again`, nothing written. `recent` is `false` |
| `PASSKEYS.KEY-13: a session 1 ms younger than 10 minutes is recent` | A clock that stands | Both changes | Both succeed, and `recent` is `true` |
| `PASSKEYS.KEY-13: a session that is ended during the change makes no link` | A removal between reading and writing | `createOwnSetupLink` | `passkeys/sign-in-again`, no link stored |
| `PASSKEYS.KEY-13, PASSKEYS.KEY-11: a session that is ended during the change removes nothing` | Three passkeys, and another removal between reading and writing | `removeOwnPasskey` | `passkeys/sign-in-again`, two passkeys stored |

### `packages/core/src/lib/script/auth/sessionBeganAt.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-13, CONTRACT.SIGNIN-6: the session record says when the session began, also after a renewal` | A session that was renewed | `sessionBeganAt` | The time of the sign-in |
| `PASSKEYS.KEY-13: a record that is not the person's says nothing: $name` | A cookie that names no record, or one of another subject or another provider | `sessionBeganAt` | `undefined` |
| `PASSKEYS.KEY-13: the identifier of a recent session is not enough: $name` | An old session's cookie with the identifier of a recent one, and its own refresh token, a made up one or none | `sessionBeganAt` | `undefined`, and the recent session can still be renewed |
| `PASSKEYS.KEY-13: a request that raced a renewal still counts, for 10 seconds` | The refresh token that was replaced 5 and then 11 seconds ago | `sessionBeganAt` | The time of the sign-in, then `undefined`. The session can still be renewed |
| `PASSKEYS.KEY-13, PASSKEYS.KEY-3: a session record that cannot be read is not taken for an old session` | Storage that fails | `sessionBeganAt` | It rejects |

### `packages/core/src/lib/script/configuration/passkeyAccounts.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-10, ACCESS.CHANGE-3: core makes the subject of a passkey account` | An account manager | `createUserPasskeyAccount`, twice | Two accounts `passkey:<UUID>` with their email, and an entry `account.create` each |
| `PASSKEYS.KEY-10, ACCESS.CHECK-3: a passkey account with roles needs the right to give them` | An account manager without `config:roles:manage`, a role that exists | `createUserPasskeyAccount` with the role | Denied for `config:roles:manage`, nothing written |
| `PASSKEYS.KEY-10, ACCESS.CHANGE-3: a request cannot name the subject of a passkey account: $name` | A new subject, a stored one and a declared one | `upsertUserAccount` | `user/subject-not-accepted`, nothing written |
| `ACCESS.CHANGE-3: a passkey key without a subject is an invalid key` | `passkey:` | `upsertUserAccount` | `user/invalid-principal-key` |
| `PASSKEYS.KEY-10: without passkeys in the config neither an account nor a link is made` | No `host.passkeys` | `createUserPasskeyAccount`, `createUserSetupLink` | `passkeys/not-configured`, nothing written |
| `PASSKEYS.KEY-10, ACCESS.CHECK-3, ACCESS.DECLARATION-4: the permission and the lock are checked before the config: $name` | No `host.passkeys`, and either no `config:users:manage` or a lock | `createUserPasskeyAccount`, `createUserSetupLink` | The denial, or `administration/locked-by-configuration` |
| `PASSKEYS.KEY-10, ACCESS.CHECK-3, ACTIVITY.RECORD-1: a manager makes a setup link for a stored person` | A stored account without roles, both permissions | `createUserSetupLink` | A link that `openSetup` opens for that person, and an entry `passkey.link` |
| `PASSKEYS.KEY-10, ACCESS.CHECK-3, ACCESS.DECLARATION-4: what a link needs is checked in order: $name` | Each condition of PASSKEYS.KEY-10 broken, with all later ones broken too | `createUserSetupLink` | The refusal of that condition, nothing written |
| `PASSKEYS.KEY-10: an account of another provider gets no link` | `primary:ada`, stored and then declared | `createUserSetupLink` | `passkeys/unknown-person: primary:ada` |
| `PASSKEYS.KEY-12, ACCESS.DECLARATION-4: the lock does not stop people managing their own passkeys` | A locked instance, two passkeys | `createOwnSetupLink`, `removeOwnPasskey` | Both succeed |

### `packages/core/src/routes/(admin)/configuration/passkeys/page.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-12: without a session of passkey the address does not exist: $name` | A session of another provider, one whose person is not known, and a config without passkeys | `load` and each action | 404 |
| `PASSKEYS.KEY-12, ACCESS.CHECK-2: a person who is not known any more gets nothing` | A session of `passkey` without `locals.auth` | `load` and each action | 401 |
| `PASSKEYS.KEY-12: the page needs no permission` | A person without grants | `load`, `add` | The passkeys, then a link |
| `PASSKEYS.KEY-12, PASSKEYS.KEY-11: removing signs the person out here too` | A recent session, two passkeys | `remove` | 303 to `/login?provider=passkey`, the cookie cleared, the session record gone |
| `PASSKEYS.KEY-3, PASSKEYS.KEY-11: during an outage removing says that passkeys are unavailable: $name` | A read of the document, of the mark in the secrets store, of the session record, and a write of the document that fail | `remove` | 409 with exactly `passkeys/unavailable`, the cause logged, still signed in |
| `PASSKEYS.KEY-3, PASSKEYS.KEY-11: a refused removal keeps its reason: $name` | A damaged document, the only passkey, one that is gone, an old session, and a document that stays busy | `remove` | 409 with `passkeys/damaged: <reason>`, `passkeys/last-passkey`, `passkeys/not-found`, `passkeys/sign-in-again` and `passkeys/busy` |
| `PASSKEYS.KEY-3, PASSKEYS.KEY-12: adding says that passkeys are unavailable while the session record cannot be read` | Storage that fails for the session record | `add` | 400 with `unavailable`, the cause logged, and nothing added |
| `PASSKEYS.KEY-13: signing in again leaves the session` | An old session | `signInAgain` | The same, and the passkeys unchanged |
| `PASSKEYS.KEY-12, PASSKEYS.KEY-3: while the passkeys cannot be read the page says so` | A damaged document | `load` | `{ unavailable: true }`, and a logged line |
| `PASSKEYS.KEY-12, PASSKEYS.KEY-3: while the session record cannot be read the page says so` | Storage that fails for the session record | `load` | `{ unavailable: true }`, and a logged line |

### `packages/core/src/routes/(admin)/configuration/passkeys/passkeys.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-12: the page lists the passkeys with their day, and asks before removing` | Two passkeys, a recent session | `Remove`, declined and then confirmed | The question names the passkey and the sign-out. Nothing is sent, then one `remove` with its `id` |
| `PASSKEYS.KEY-12: the only passkey has no Remove` | One passkey | The page is shown | `Add`, and no `Remove` |
| `PASSKEYS.KEY-12: a new link is shown once, with Open here` | A recent session | `Add` | The link and `Open here` to it. Closed, it is gone |
| `PASSKEYS.KEY-13: an old session is offered to sign in again and nothing else` | `recent: false` | The page is shown | The passkeys, the text and `Sign in again`, no `Add`, no `Remove` |
| `PASSKEYS.KEY-9, PASSKEYS.KEY-12: a name that breaks its rule never reaches the device` | A recent session | `Add` with a name of spaces | The message of PASSKEYS.KEY-9, no `create`, and nothing sent |
| `PASSKEYS.KEY-3, PASSKEYS.KEY-11: a removal during an outage says that passkeys are unavailable` | `remove` answers 409 with `passkeys/unavailable` | `Remove`, confirmed | The toast `Passkeys are unavailable right now. Try again later.` |
| `PASSKEYS.KEY-3: unavailable passkeys are not shown as none` | `unavailable: true` | The page is shown | The message, no list, no button |

### `packages/core/src/routes/(admin)/configuration/configuration.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-12: only a passkey session is offered My passkeys` | Every grant with a session of `primary`, then no grant with one of `passkey` | The page is shown | No card `My passkeys`, then this card alone |

### `packages/core/src/routes/(admin)/configuration/refusalMessage.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-3, PASSKEYS.KEY-10: each refusal about passkeys is told in words: $reason` | Each reason of the table of texts, with a detail where it has one | `refusalMessage` | Its text, without the reason or the detail |

### `packages/core/src/routes/(admin)/configuration/iam/passkeyAccounts.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-10, ACCESS.CHANGE-3: the form adds a passkey account without a subject, and refuses one with it` | The provider `passkey` | `createAccount` without and with `subject` | An account `passkey:<UUID>`, then 409 with `user/subject-not-accepted` |
| `PASSKEYS.KEY-10, ACCESS.CHANGE-3: a subject that is there but no text adds nothing: $name` | The provider `passkey`, and a `subject` that is empty or a file | `createAccount` | 400, no account |
| `PASSKEYS.KEY-10: the form gives the link, or the reason why not` | A stored person, then a declared one | `createSetupLink` | `{ link }`, then 409 with `passkeys/declared` |
| `PASSKEYS.KEY-3, PASSKEYS.KEY-10: during an outage making a link says that passkeys are unavailable: $name` | A read of the document, of the mark in the secrets store, of the accounts, and a write of the document that fail | `createSetupLink` | 409 with exactly `passkeys/unavailable`, and the cause logged |
| `PASSKEYS.KEY-3, PASSKEYS.KEY-10: a refused link keeps its reason: $name` | The lock, a config without passkeys, an account that does not exist, a damaged document, and one that stays busy | `createSetupLink` | 409 with the reason that PASSKEYS.KEY-10, PASSKEYS.KEY-3 and PASSKEYS.KEY-2 name |
| `PASSKEYS.KEY-10, ACCESS.CHECK-3: a denied permission is no refusal of passkeys` | A person without `config:users:manage` | `createSetupLink` | 403 with `permission-denied`, and nothing says that passkeys are unavailable |
| `PASSKEYS.KEY-4, PASSKEYS.KEY-10: passkey is offered as the last provider of an account` | A config with passkeys and one without | `load` | Last in `authProviders`, then absent |

### `packages/core/src/routes/(admin)/configuration/iam/passkeyAccounts.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-10: only a stored passkey account offers a setup link: $name` | A stored one, a declared one, one of another provider, a manager without `config:roles:manage` | The page is shown | The button for the first alone |
| `PASSKEYS.KEY-10, PASSKEYS.KEY-4: adding a passkey account asks for no subject` | The providers `primary` and `passkey` | Each is chosen | The field for the first, none for the second |
| `PASSKEYS.KEY-3, PASSKEYS.KEY-10: a link during an outage says that passkeys are unavailable` | `createSetupLink` answers 409 with `passkeys/unavailable` | The button | The toast `Passkeys are unavailable right now. Try again later.`, and no link |
| `PASSKEYS.KEY-10: the link is shown once, with whom it is for: $name` | The answer of `createSetupLink`, for an account with an email and one without | The button | The link, and the email or the subject. Closed, it is gone |

### `packages/core/src/routes/(admin)/pages.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-12: a passkey session is offered Configuration without any permission` | No grants, the providers `passkey` and `primary` | `offeredPages` | With `Configuration`, then without |
| `ACCESS.CHECK-4, PASSKEYS.KEY-12: other entries depend on permissions as before` | Grants of each entry in turn | `offeredPages` | The entries `isPermitted` allows, in the order of `pages` |

### `packages/core/e2e/passkeyAccounts.test.ts` (e2e)

The instance of `genoa.config/e2e.ts`. `e2e-ida` signs in with a passkey first. Each device is a browser context with its own virtual authenticator.
After each removal the test waits until its 10 seconds are over (PASSKEYS.KEY-11) before anybody signs in again, because a session that begins earlier has ended already.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.J-3a, PASSKEYS.KEY-10, PASSKEYS.KEY-7: a manager adds a person, who sets up a passkey from the link` | Ida in `Roles and access` | She adds an account of `passkey` without roles and creates its link, and Jo opens it on a laptop | Jo signs in |
| `PASSKEYS.J-4a, PASSKEYS.KEY-12, PASSKEYS.KEY-13: a person adds another device` | Jo's laptop, without permissions | `Configuration`, `My passkeys`, `Add`, and the link opened on a phone | Jo signs in on the phone, and `My passkeys` lists both |
| `PASSKEYS.J-4b, PASSKEYS.KEY-11, PASSKEYS.KEY-12, PASSKEYS.KEY-13: a person removes a device and is signed out everywhere` | Jo's phone | `Remove` the laptop | The login page, without a session. The laptop is not renewed, `Sign in again` leads it to the login page, and its passkey is refused. The phone signs in, with `Add` but no `Remove` |
| `PASSKEYS.J-3b, PASSKEYS.KEY-10, PASSKEYS.KEY-11: a person who lost their only device gets in again and removes it` | The phone is lost | Ida creates a link, Jo sets up a tablet and removes the phone | Only the tablet is listed |
| `PASSKEYS.J-3c, PASSKEYS.KEY-6, PASSKEYS.KEY-10: a removed account ends` | Jo's tablet | Ida removes the account | Jo's session is not renewed, and the passkey is refused |

## Steps

1. The tests above, marked `it.fails`.
2. The service, the accounts, the pages. Remove the markers. No assertion changes.
3. The documentation page and the changeset.
4. The Neon check, then the end-to-end run, which needs the user's word.
5. Make the architecture documents current.

**Amendment of 2026-12-24.** The tests of its rows, then `passkeyAnswer.server.ts`, the two pages and the texts, then the documents.

## Verification

| Command | Expected |
| :-- | :-- |
| `pnpm --filter @genoacms/core exec vitest run --project node` | Every test passes |
| `pnpm --filter @genoacms/core exec vitest run --project browser` | Every test passes |
| `pnpm --filter @genoacms/core run check && pnpm run lint && pnpm --filter @genoacms/core run build` | Passes |
| `GENOACMS_TEST_GCP=1 pnpm --filter @genoacms/core exec vitest run --mode e2e e2e/passkeyAccounts.test.ts e2e/passkeys.test.ts e2e/configuration.test.ts` | Every test passes |
| `node docs/tools/check-docs.mjs docs` | 0 errors |

A falsification audit covers PASSKEYS.KEY-10 to PASSKEYS.KEY-13, and removes each step of PASSKEYS.J-3a, PASSKEYS.J-3b, PASSKEYS.J-3c, PASSKEYS.J-4a and PASSKEYS.J-4b, before the RFC is `implemented`.
