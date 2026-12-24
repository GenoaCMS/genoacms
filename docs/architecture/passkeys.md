---
type: architecture
title: Passkeys
prefix: X
codes: [PKY]
verified: bcf441dd
---

# Passkeys

## Design

### Role

Core's own way to sign people in, without a password and without an identity service. A person signs in
with a **passkey**: a key pair whose private half stays with their device or password manager, and is used
only after a fingerprint, a face or a PIN. Core keeps the public halves.

Core acts here as one more authentication provider, with the key `passkey`. It follows the contract of
[`contracts/authentication.md`](contracts/authentication.md), but it is part of core and not an adapter,
because it reads core's accounts and writes core's signed data (XD1).

```mermaid
flowchart LR
  config["genoa.config<br/>authentication.passkeys (LDR-25)"] --> provider
  subgraph core [GenoaCMS core]
    login[Login page] -->|the webauthn step, AUTHN-18| provider[The provider passkey]
    setup["/passkey<br/>the setup page"]
    own["/configuration/passkeys<br/>My passkeys"]
    iam["/configuration/iam<br/>Roles and access"]
    provider & setup & own & iam --> service[Passkey service]
  end
  cli["genoa passkey-link, passkey-reset"] --> service
  service -->|reads and writes, PKY-1, PKY-2| document[(".genoacms/security/passkeys.json<br/>signed with a key of its own")]
  mark[("secret GENOACMS_PASSKEYS_SEQUENCE")] -.->|refuses older copies, PKY-2| document
  service -->|who is known, and their email| accounts["accounts and declarations"]
  click login "contracts/authentication.md"
  click iam "authorization.md"
  click accounts "authorization.md"
  click cli "cli.md"
  click config "configuration.md"
  click document "signing.md"
```

A **person** here is an account whose principal key is `passkey:<subject>`, stored in the CMS or declared in
the config. What they may do stays with [`authorization.md`](authorization.md).

Out of scope: a passkey as a second factor of another provider, which its service checks (AUTHN-18);
sending the setup link, because the CMS has no mail service; which make of device a passkey is on.

### Use cases

```mermaid
flowchart LR
  operator[Operator]
  manager[Account manager]
  user[User]
  subgraph core [GenoaCMS]
    XJ1([Let the first administrator in])
    XJ2([Set up a passkey])
    XJ3([Manage who gets in with a passkey])
    XJ4([Manage my passkeys])
    XJ5([Start again after damage])
  end
  operator --- XJ1 & XJ5
  manager --- XJ3
  user --- XJ2 & XJ4
  XJ1 -. includes .-> XJ2
  XJ3 -. includes .-> XJ2
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| XJ1 | Let the first administrator in | Operator | |
| XJ2 | Set up a passkey | User | |
| XJ3 | Manage who gets in with a passkey | Account manager | |
| XJ4 | Manage my passkeys | User | |
| XJ5 | Start again after damage | Operator | |

Signing in with a passkey is CJ1i of [`contracts/authentication.md`](contracts/authentication.md).

### Scenarios

**XJ1a. The operator lets the first administrator in.** CLI-23, PKY-7. The config declares
`passkey:filip` with the role `Administrator`.

```mermaid
sequenceDiagram
  actor O as Operator
  participant G as genoa
  participant S as Storage
  O->>G: genoa passkey-link filip
  G->>O: which email? (CLI-23)
  O-->>G: filip@example.com
  G->>S: the person, their email and the link's hash, signed (PKY-1, PKY-2, PKY-7)
  G-->>O: https://cms.example.com/passkey#… (PKY-7)
```

**XJ2a. A person sets up a passkey from a link.** PKY-8, PKY-9.

```mermaid
sequenceDiagram
  actor U as User
  participant B as Browser
  participant C as Core
  participant S as Storage
  U->>B: open the link
  B->>C: the token from the address (PKY-8)
  C-->>B: whose account it is, and the options of a new passkey (PKY-8)
  U->>B: a name for the device, Create passkey
  B->>U: ask for a fingerprint, a face or a PIN
  U-->>B: confirmed
  B->>C: the token, the name and the new public key (PKY-9)
  C->>S: the passkey added and the link gone, in one write (PKY-9)
  C-->>B: 303 to /login?provider=passkey (PKY-9)
```

**XJ2b. The link is no longer valid.** PKY-8. It was used, replaced or is older than 24 hours. The page says
so and asks the person to get a new one.

**XJ3a. A manager adds a person.** PKY-7, PKY-10.

```mermaid
sequenceDiagram
  actor M as Account manager
  participant C as Core
  M->>C: Add account: provider passkey, an email, roles (PKY-10)
  C-->>M: the account, its subject made by core (PKY-10)
  M->>C: Create setup link (PKY-10)
  C-->>M: the link, shown once (PKY-7)
  Note over M: gives it to the person
```

**XJ3b. A person lost their only device.** PKY-10 to PKY-13. The manager makes them a link. They set up a new
passkey, sign in with it, and remove the lost one themselves. Every session of theirs ends (PKY-6).

**XJ3c. An account is compromised.** PKY-6, PKY-10. The manager takes its roles away, or removes the
account. Either stops everything that needs a permission within `grantCacheSeconds` (`authorization.md`
RES-4). Without roles, whoever has the passkey can still sign in and use `My passkeys`. Once the account is
removed, nobody can sign in to it, and its sessions end at their next renewal. When a stranger may have added
a passkey, the way back is to remove the account and add a new one, which has none of the old passkeys.

**XJ4a. A person adds another device.** PKY-12, PKY-13.

```mermaid
sequenceDiagram
  actor U as User
  participant B as Browser
  participant C as Core
  U->>B: My passkeys
  B->>C: the page, with the session
  C->>C: did the session begin in the last 10 minutes? (PKY-13)
  C-->>B: the passkeys, and the options of a new one (PKY-12)
  U->>B: a name for the device, Add
  B->>U: ask for a security key, a phone, a fingerprint or a PIN
  U-->>B: confirmed
  B->>C: the name and the new public key (PKY-12)
  C->>C: is the session still a recent one? (PKY-13)
  C-->>U: the list with the new passkey
```

A phone is added from a computer through the browser's own QR code. Another computer is added by signing in
there first, with a phone or a security key the person has already.

**XJ4b. A person removes a device.** PKY-11, PKY-12, PKY-13. It signs them out everywhere. The last one cannot be
removed. A session that is older than 10 minutes, or was ended this way, is asked to sign in again first.

**XJ5a. The operator starts again after damage.** CLI-24, PKY-3, PKY-14. Nobody can sign in with a passkey
until `genoa passkey-reset` has replaced the document. Everybody then needs a new link.

### Decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| XU1 | 2026-12-23: core keeps the passkeys, in the default bucket. A person gets in through a setup link that works once and for 24 hours, and may have several passkeys. 2026-12-24: a link is only for somebody who has no way into their account. A passkey is the only way into such an account (`contracts/authentication.md` CU27). | XD1, XD3 |
| XU2 | 2026-12-23: the first administrator is declared in the config as everywhere else (`authorization.md` ZU5). A CLI command makes their setup link and asks for the email to show. | XD5; CLI-23, PKY-7 |
| XU3 | 2026-12-23: people manage their own passkeys, in a part of Configuration and not on a page of its own. They cannot remove the last one. 2026-12-24: a sign-in in the last 10 minutes is enough to change them, in place of confirming each change with a passkey. | XD6; PKY-12, PKY-13 |
| XU4 | 2026-12-23: removing a passkey signs its person out everywhere, by one stored time. No list of sessions per person: that is not worth its code. | XD4; PKY-6, PKY-11 |
| XU5 | 2026-12-23: a damaged or missing document lets nobody in, and a CLI command starts again with an empty one. | XD2; CLI-24, PKY-3, PKY-14 |
| XU6 | 2026-12-23: the library `@simplewebauthn/server` checks what browsers answer. | XD7 |
| XU7 | 2026-12-23: nobody removes the passkeys of somebody else. A compromised account loses its roles or is removed. | XD9; PKY-10, PKY-11 |
| XU8 | 2026-12-24: passkeys stay a part of core that the config switches on, as agents are, and do not become an adapter or a package. | XD1 |
| XU9 | 2026-12-24: the document is signed with an ML-DSA key of its own, which signs nothing else and is computed from the root seed. | XD2; PKY-1 |

**XD1. Passkeys are a provider inside core, switched on by one stanza (XU1).** PKY-4, LDR-25.

```ts
authentication: {
  cookieName: '__session',
  providers: { /* none, or others beside it */ },
  passkeys: { origin: 'https://cms.example.com' }
},
authorization: {
  assignments: { 'passkey:filip': ['Administrator'] }
}
```

*Why:* an adapter receives its options and never sees the host (`contracts/adapter-model.md`), and this
provider needs core's accounts, signing keys and bucket. One origin gives all three things a passkey needs:
the domain it belongs to, the origin a browser must have answered from, and the start of a setup link.
A request could lie about each of them.
An adapter wraps a service or an engine that can be replaced, and passkeys use only what core owns, as agents
do (`agent-access.md`). A package for the checks alone would leave the document, the page, the links and the
commands in core. A full adapter would need core's root key and accounts, and a contract for setting people up
that has only this one example (`contracts/authentication.md` CQ2).
*Cost:* every install and every built artifact holds the library of XD7, about 6 MB with its dependencies, also
without passkeys. It is loaded only when they are used. The key `passkey` is reserved for core. A passkey belongs to one host name, so moving the CMS to
another one means setting up every passkey again.

**XD2. One document holds every person's passkeys, signed with a key of its own (XU1, XU5, XU9).** PKY-1 to PKY-3.

```ts
// computed once per process from the root seed, kept in memory, never stored
const seed = hkdf(sha256, rootSeed, undefined, 'genoacms:passkey-document:v1', 32)
const key = mlDsa65.keygen(seed)
```

*Why:* whoever could write an unsigned file could add their own key to an administrator. The mark in the
secrets store stops the same person from putting back an old copy, in which a removed passkey still works.
A subordinate key cannot sign it, because an administrator can revoke one on a screen (`signing.md` KEY-4).
The document would stop verifying, and lock out everybody who signs in with a passkey, the administrator
included. The root could, but one of its signatures takes 5 to 6 seconds on the live instance, as XS3 lets one infer. A key
computed from the root seed is in no list, so nobody can revoke it, and there is no further secret to keep.
*Cost:* this key is replaced only with the root, which every site that uses the SDK has to be rebuilt for. A key
stored on its own could be replaced alone, and would need a secret, a command and a way for running
instances to notice. Core holds the root seed in memory anyway, so whoever takes over core has both. The document
depends on ML-DSA now, as sessions and accounts do, and no longer on hashes alone. Signing in and renewing a
session read the document and the mark each time. Rotating the root empties the document (PKY-15). When the mark
could not be written, an old copy is refused only after the next reading has raised it.

**XD3. A setup link is a secret that is used up by the passkey it adds (XU1).** PKY-7 to PKY-9. The link's
hash stands in the document beside the passkeys.

*Why:* one conditional write adds the passkey and removes the link, so a link cannot add two. Opening a link
changes nothing, because programs that check mail for harmful links open them too. The token stands behind
the `#` of the address, which browsers do not send, so no server log holds it. The browser signs a value
derived from the token, so nothing has to be kept between showing the page and setting up.
*Cost:* whoever gets the link first gets the account. The person then finds the link used, and has to say
so. The page needs JavaScript, as passkeys do anyway. The address stays in the browser's history, where it
is worth nothing once used.

**XD4. A stored time ends sessions (XU4).** PKY-6. A session records when it began (`contracts/authentication.md`
AUTHN-7 reads that record at each renewal), so a session that began before the person's time is not renewed.
The time is set 10 seconds ahead, because somebody could sign in with the passkey while the document is
written. The 10 seconds cover the write and clocks that differ a little.

*Why:* it takes one number and one comparison, where finding a person's sessions would take an index that
every sign-in writes.
*Cost:* an access token lasts until it expires, up to `accessTokenMinutes`, 15 by default. Taking the
account's roles away works sooner (`authorization.md` RES-4). Removing one's own passkey ends the session it
is done from, too. Whoever signs in again within the 10 seconds has to do it once more, at their first
renewal. A write that takes longer than that can miss a sign-in with a passkey just removed, when the person has others.

**XD5. People are core's accounts, and declared ones keep their email in the document (XU2).** PKY-1, PKY-4.
*Why:* there is no second list of people to keep in step. A declared person has no stored account and so no
email, which the interface shows and the activity record names.
*Cost:* the email of a declared person is changed only by the CLI. Removing an account leaves its passkeys in the
document. They let nobody in, because an unknown person is refused, and a new account gets a new subject. Core
therefore never takes that subject from a request: with an old one, a removed account's passkeys would work
again, for whoever has them (PKY-10). A
declared subject is the exception: declared again, it has its old passkeys. A new person therefore gets a
new subject in the config, never that of somebody who left.

**XD6. A signed-in person adds a passkey on the spot (XU1, XU3).** PKY-12.

```ts
// the page asks for nothing beyond what it was served with; nothing is stored in between
const challenge = hmacSha256(passkeyAddKey, sessionId)   // passkeyAddKey = hkdf(rootSeed, 'genoacms:passkey-add:v1')
```

*Why:* a link is a way in for somebody who has none. Whoever is signed in does not need one, and with a link
the same thing took two slow changes and a page more. Browsers offer phones and security keys by themselves.
The challenge belongs to the session, so it needs no storage and stays the same when the session is
renewed. It is keyed, because a session's identifier is also the name of its record in the bucket.
A sign-in in the last 10 minutes is asked for first (PKY-13), because a stranger at an unlocked computer, or
with a copied session, could otherwise add their own device and stay in for good. Signing in proves the same
as confirming each change with a passkey would, and it exists already. The session's record says when it began.
*Cost:* signing in again after 10 minutes. Somebody whose only passkey is built into one computer, without a
phone or a security key, cannot sign in on another one to add it. A manager makes them a link, or for a declared
person the CLI. Within the 10 minutes, whoever has the session can add a device. Its person sees that device in `My passkeys` and in
the activity record, and removing it ends every session.

**XD7. A library checks the browser's answers (XU6).** PKY-5, PKY-9.
*Why:* the answers are nested binary formats with several signature algorithms, and a mistake in reading
them lets somebody in. `@simplewebauthn/server` is maintained and does only this.
*Cost:* core gains a dependency with 10 of its own, 7 of them for device certificates, which core does not
ask for. The library does not check which user a passkey claims to belong to, and lets some answers from a
foreign frame pass (XS1), so core checks both itself (PKY-5).

**XD8. What core does not do.**
- It does not use the signature counter. Passkeys that a password manager copies between devices always send 0, and storing it would take a change of the document at each sign-in. A cloned hardware key is therefore not noticed.
- It does not ask which make of device a passkey is on, so it cannot allow only some.
- It does not show when a passkey was last used, for the same cost.
- It does not accept a device that cannot check its user. An old security key without a PIN is refused.

**XD9. Passkeys belong to their person; a manager acts on the account (XU7).** PKY-10 to PKY-12.
*Why:* roles are what a stranger in the account is after. Taking them away works sooner than ending sessions
(XD4), exists already, and leaves alone what only the person can judge: which device is theirs. It also
keeps an account manager from locking out an administrator device by device.
*Cost:* between losing a device and removing its passkey, only the device's own check protects the account.
An account declared in the config is changed in the config and deployed, so stopping a compromised one takes
a deployment. Its way back is a new subject there, or `genoa passkey-reset`, which ends everybody's passkeys.
While roles are locked (`authorization.md` TIR-4), a stored account cannot be changed either: the lock is
taken off by a deployment first.

**XD10. Whoever makes a link can become that person, so it needs the right to give roles (XU1).** PKY-10.
*Why:* the maker can open the link themselves. An account without roles is no exception: a manager could put
a passkey of their own on it, and wait until an administrator gives it roles. A person declared in the
config gets a link only from the CLI. Otherwise somebody who had taken over a stored administrator could
keep a way in as the declared one, after every stored account was thrown away (`authorization.md` ZU6).
*Cost:* a manager who may not give roles can add an account, but somebody else has to make its link. A
declared administrator who lost every device needs the CLI.

### Findings

| # | Finding | State |
| :-- | :-- | :-- |
| XF1 | *History.* **During an outage, somebody who removes a passkey or makes a setup link reads an internal error.** PKY-3 said nothing about these two. `answer` hands on the message of any error, and `refusalMessage` shows a reason it does not know as it is. Adding a passkey says it properly while the document cannot be read, and ends in an error page while the session record cannot. Found 2026-12-24 by reading. | fixed, RFC-0088 (`eb06e2c1`) |
| XF2 | *History.* **A name that is refused leaves a passkey on the device that signs nobody in.** The page asks the browser first, and only core checks the name (PKY-9). A name of spaces or of more than 64 characters gets there. Found 2026-12-24 by reading. | fixed, RFC-0087 (`eb06e2c1`) |
| XF3 | *History.* **Whoever opens a setup link sees an empty card until core has answered**, for seconds after a cold start (PKY-8). Found 2026-12-24 by reading. | fixed, RFC-0087 (`eb06e2c1`) |
| XF4 | *History.* **Somebody who uses a screen reader does not hear that core is working** when a passkey is saved or removed or a link is made. The button changes its text and cannot be pressed at that moment, which screen readers do not reliably tell. Found 2026-12-24 by reading. | fixed, RFC-0090 (`f3570f10`) |

### History

- 2026-12-23: PKY-1 to PKY-6, RFC-0086.
- 2026-12-24: PKY-7 to PKY-9, PKY-14 and PKY-15, RFC-0087.
- 2026-12-24: PKY-10 to PKY-13, RFC-0088.
- 2026-12-24: PKY-1 and PKY-12, RFC-0089. Until then the root signed the document, and `Add` made a setup link for oneself.

### Verification

- **XS1, reading `@simplewebauthn/server` 14.2.1, 2026-12-23.** Its sign-in check compares the type, the challenge, the origin and the domain, and requires the flags for presence and for a checked user. It verifies the signature, and accepts any counter when the stored one is 0. It refuses an answer from a foreign frame only when the browser names the page around it, which Safari does not. It does not compare the user handle. It needs Node 22 or later and has the MIT licence.
- **XS2, measured 2026-12-23** on the author's development machine with core's own library: signing with SLH-DSA-SHA2-128s took 1.05 to 1.07 seconds, and verifying 1 to 2 milliseconds. Not measured on Lambda; on Cloud Run see XS3.
- **XS3, measured 2026-12-24 on the live instance**, a Cloud Run function with 1 GiB and 0.58 CPU, with the root's signature: a change of the document took 8.2 to 8.8 seconds, and reading it 0.3 to 1.1. By the audit log, the first secret was written after 6.1 seconds, and saving the mark and removing its old version took most of the other 2.6. The signature was not timed alone: the 5 to 6 seconds are what the reads and the write leave of the first 6.1. On the development machine, computing an ML-DSA-65 key and signing with it took 10 and 8 milliseconds. With the key of RFC-0089, one measurement each by the request log: setting up from a link took 3.6 seconds, adding on the spot 4.1, and signing in 1.0 to 1.9. Most of a change is the secrets store.
- **From documentation, not by experiment, 2026-12-23.** Chrome 129, Edge 129, Firefox 119 and Safari 18.4 are the first with the JSON functions of `PublicKeyCredential` that AUTHN-18 uses ([Chrome for Developers](https://developer.chrome.com/blog/passkeys-updates-chrome-129)). Sources disagree on whether Safari still wants a click before a passkey is asked for, which is why the step has a button.

The `e2e` tests use Chromium's virtual authenticator, a device in software that the tests control. No test
level uses a real device.

## Specification

Every rule applies only when the config has `authentication.passkeys` (`configuration.md` LDR-25). Without
it, core reads nothing here, offers no provider `passkey`, and answers `/passkey` with 404, as it does
`/configuration/passkeys` to a signed-in user. The **domain** is the host name of its `origin`, without the
port. Every base64url value is without padding.

### The document

#### PKY-1 · The passkey document

`.genoacms/security/passkeys.json` in the default bucket is an envelope (`signing.md` ENV-1) of type
`genoacms.passkeys.v1`. It is signed with the **passkey key**, an ML-DSA-65 key pair whose seed is
the 32 bytes of HKDF-SHA256 over the root seed, without a salt and with `genoacms:passkey-document:v1` as its info. That key signs nothing
else, and is neither stored nor listed in the key manifest. Core verifies the document with it alone. The payload is:

```ts
interface PasskeyDocument {
  sequence: number                  // at least 1 (PKY-2)
  endedAt: number                   // PKY-6; 0 when nothing ended everybody's sessions
  people: Record<string, Person>    // by subject, without `passkey:`
}

interface Person {
  email?: string                    // only of a person declared in the config
  passkeys: Passkey[]
  link?: { tokenHash: string, expiresAt: number }   // the open setup link (PKY-7)
  endedAt?: number                  // PKY-6
}

interface Passkey {
  id: string                        // the credential's id, base64url
  publicKey: string                 // the COSE key, base64url
  name: string                      // the rule of a label (`configuration.md` LDR-24)
  addedAt: number
}
```

Times are milliseconds since the epoch, integers from 0. `tokenHash` is the SHA-256 of the token's UTF-8 bytes, 64
lowercase hexadecimal digits. A payload is valid only when all of these hold:

- it has exactly these members, of these types;
- `sequence` is a safe integer;
- each `id` and `publicKey` is non-empty base64url, and no `id` is there twice;
- no subject is empty, `__proto__`, `constructor` or `prototype`.

- Test: `packages/core/src/lib/script/passkeys/document.test.ts`, `packages/core/src/lib/script/passkeys/store.server.test.ts`, `packages/core/src/lib/script/signing/derivedKeys.test.ts`
- Level: unit

#### PKY-2 · Changes, sequence and mark

Every change raises `sequence` by 1 and is conditional on the version that was read, or on absence. When the
condition fails, the document is read and the change decided again, three attempts in all. After that it
fails with `passkeys/busy` and has changed nothing. A payload that breaks PKY-1 is never written.

The secret `GENOACMS_PASSKEYS_SEQUENCE` is the mark, in the format of `signing.md` REG-4, and is written
after the document. When that write fails, the change has been made all the same: core logs the failure, and
the operation succeeds. The mark is read before the document, so a change made in between never looks like
damage. Reading a document with a higher sequence raises the mark. When nothing is stored and the mark is
absent or 0, the document reads as one with no people, and nothing is written until the first change.

- Test: `packages/core/src/lib/script/passkeys/store.server.test.ts`, `packages/core/src/lib/script/passkeys/setup.server.test.ts`, `packages/core/src/lib/script/passkeys/reset.server.test.ts`, `packages/core/src/lib/script/passkeys/own.server.test.ts`
- Level: unit

#### PKY-3 · A damaged document

The document is damaged when any of these holds:

- it is not JSON, is not signed as PKY-1 says, is of another type or breaks PKY-1;
- its sequence is below the mark;
- nothing is stored while the mark is above 0;
- the mark has another form than REG-4's.

Reading it then fails with `passkeys/damaged: <reason>`. A damaged document never reads as one without
people, and only PKY-14 and PKY-15 replace it. While it is damaged, or while storage or the secrets store
cannot be reached:

| Where | What happens |
| :-- | :-- |
| signing in with a passkey | `sign-in-unavailable` (AUTHN-5) |
| renewing a session of a person | fails and keeps the session (AUTHN-7) |
| the setup page | says that passkeys are unavailable right now (PKY-8, PKY-9) |
| `My passkeys`, and adding a passkey there | says so too |
| removing a passkey, and making a setup link in `Roles and access` | fails with `passkeys/damaged: <reason>` when the document is damaged, else with `passkeys/unavailable`. The interface says it in words, and the cause of the second is logged |

A session record that cannot be read (PKY-13) counts as storage that cannot be reached.

- Test: `packages/core/src/lib/script/passkeys/store.server.test.ts`, `packages/core/src/lib/script/passkeys/provider.server.test.ts`, `packages/core/src/lib/script/auth/passkeySignIn.server.test.ts`, `packages/core/e2e/passkeys.test.ts`, `packages/core/src/lib/script/passkeys/setup.server.test.ts`, `packages/core/src/lib/script/passkeys/links.server.test.ts`, `packages/core/src/routes/(admin)/configuration/passkeys/page.server.test.ts`, `packages/core/src/routes/(admin)/configuration/passkeys/passkeys.browser.test.ts`, `packages/core/src/lib/script/auth/ownSession.server.test.ts`, `packages/core/src/lib/script/passkeys/own.server.test.ts`, `packages/core/src/routes/(admin)/configuration/refusalMessage.test.ts`, `packages/core/src/routes/(admin)/configuration/iam/passkeyAccounts.server.test.ts`, `packages/core/src/routes/(admin)/configuration/iam/passkeyAccounts.browser.test.ts`
- Level: unit, e2e

### The provider

#### PKY-4 · The provider passkey

Core offers a provider with the key `passkey` after those of `authentication.providers`, on the login page
(AUTHN-15) and when an account is added (PKY-10). Its label is `authentication.passkeys.label`, or `Passkey`. Its first screen is one option:

```ts
{ id: 'passkey', label: 'Sign in with a passkey', step: { kind: 'form', fields: [] } }
```

A person is **known** when `passkey:<subject>` is (`authorization.md` RES-1). One declared in the config is known
without reading any stored data, so they can sign in while it cannot be read (`authorization.md` TIR-3).
Whether anybody else is known **cannot be told** while only the declarations are in effect, because
`roles.json` or `users.json` cannot be read or was rejected in this reading (`authorization.md` TIR-3).
Whatever needs to know then does what PKY-3 says for storage that cannot be reached: it says that passkeys are
unavailable, never that a person is unknown or a link invalid. Making a link fails with
`passkeys/unavailable: <reason>` (PKY-7). Their email is that of the
stored account. For a declared person it is the one in the document, or `''`.

- Test: `packages/core/src/lib/script/passkeys/provider.server.test.ts`, `packages/core/src/lib/script/auth/passkeySignIn.server.test.ts`, `packages/core/e2e/passkeys.test.ts`, `packages/core/src/lib/script/passkeys/links.server.test.ts`, `packages/core/src/routes/(admin)/configuration/iam/passkeyAccounts.server.test.ts`, `packages/core/src/routes/(admin)/configuration/iam/passkeyAccounts.browser.test.ts`
- Level: unit, e2e

#### PKY-5 · Signing in with a passkey

`respond` answers the option `passkey` without a `state` with a `Challenge`. Its `state` is 32 random bytes in
base64url, and its one option is:

```ts
{
  id: 'passkey',
  label: 'Use a passkey',
  step: {
    kind: 'webauthn',
    request: { challenge: state, rpId: domain, userVerification: 'required', timeout: 300_000 }
  }
}
```

The submission of that option signs a person in when all of these hold:

1. the credential's `id` is that of a passkey in the document;
2. its `userHandle` is that of the passkey's person: the SHA-256 of the UTF-8 bytes of their subject, in base64url;
3. it is an answer to `webauthn.get` for this `challenge`, from exactly `origin` and no foreign frame, for this domain;
4. the device reports that the user was present and was checked;
5. its signature verifies with the stored public key;
6. the person is known.

The answer is then their `Identity`, with the subject and the email of PKY-4. In every other case, whatever
the credential holds, it is `{ rejected: 'credentials' }`. The signature counter is not checked. It throws
`authentication/passkeys-unavailable: <reason>` when the document cannot be read, or when 1 to 5 hold and
whether the person is known cannot be told (PKY-4).

- Test: `packages/core/src/lib/script/passkeys/assertion.server.test.ts`, `packages/core/src/lib/script/passkeys/provider.server.test.ts`, `packages/core/src/lib/script/auth/passkeySignIn.server.test.ts`, `packages/core/e2e/passkeys.test.ts`, `packages/core/src/lib/script/passkeys/setup.server.test.ts`
- Level: unit, e2e

#### PKY-6 · Renewing a session

`getIdentity` answers the `Identity` of a known person who has a passkey, and `null` for any other subject. It
throws PKY-5's error, and never answers `null`, when the document cannot be read, or when the subject has a
passkey and whether they are known cannot be told.

A session of the provider `passkey` that began at or before `endedAt`, of the document or of its person, is
not renewed. It ends as one whose `getIdentity` answers `null` (AUTHN-7).

- Test: `packages/core/src/lib/script/passkeys/provider.server.test.ts`, `packages/core/src/lib/script/auth/passkeySignIn.server.test.ts`, `packages/core/e2e/passkeys.test.ts`, `packages/core/src/lib/script/passkeys/reset.server.test.ts`, `packages/core/src/lib/script/passkeys/own.server.test.ts`, `packages/core/e2e/passkeyAccounts.test.ts`
- Level: unit, e2e

### Setting up

#### PKY-7 · A setup link

A setup link is `<origin>/passkey#<token>`, its token 32 random bytes in base64url without padding. Making one for a person
stores the token's hash and the moment 24 hours later at which it expires, and replaces the person's open link. Their passkeys
stay. For somebody who is not known, it fails with `passkeys/unknown-person: <subject>`. The token is shown to whoever made the link, once, and is
neither stored nor logged.

- Test: `packages/core/src/lib/script/passkeys/links.server.test.ts`, `packages/core/src/lib/script/passkeys/setup.server.test.ts`, `packages/core/e2e/passkeys.test.ts`, `packages/core/e2e/passkeyAccounts.test.ts`
- Level: unit, e2e

#### PKY-8 · The setup page

`/passkey` is served with or without a session. The page reads the token from the address and sends it to
core in the body of a request. A link is valid when its hash is that of an unexpired link and its person is
known. For a valid link, core answers the person's email, or the subject when it is empty, and these options:

```ts
{
  rp: { id: domain, name: 'GenoaCMS' },
  user: { id: userHandle, name: email || subject, displayName: email || subject },   // PKY-5
  challenge,          // base64url of the SHA-256 of the UTF-8 bytes of `genoacms.passkeySetup.v1:<token>`
  pubKeyCredParams: [{ type: 'public-key', alg: -8 }, { type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
  authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
  excludeCredentials,   // the person's passkeys, each { id, type: 'public-key' }
  attestation: 'none',
  timeout: 300_000
}
```

The page shows whose account it is, the field `Name of this device` and the button `Create passkey`, which
converts the options with `PublicKeyCredential.parseCreationOptionsFromJSON()`, calls
`navigator.credentials.create()` and sends the answer's `toJSON()` (PKY-9). Opening the page, and asking for the options, change nothing, however often.

In every other case the page offers nothing to press, and says:

| Case | It says |
| :-- | :-- |
| core has not answered yet | `Checking the link…` |
| any other token, or none | `This link is no longer valid. Ask for a new one`, and not why |
| the document cannot be read, or whether the person is known cannot be told | `Passkeys are unavailable right now. Try again later` |
| a browser that lacks `parseCreationOptionsFromJSON()` or `credentials.create()` | `This browser cannot set up a passkey. Use another browser` |
| no JavaScript | `Setting up a passkey needs JavaScript` |

When the address gets another token while the page is open, the page starts again with that one.

- Test: `packages/core/src/lib/script/passkeys/setup.server.test.ts`, `packages/core/src/routes/passkey/page.server.test.ts`, `packages/core/src/routes/passkey/passkey.browser.test.ts`, `packages/core/src/routes/passkey/withoutJavaScript.test.ts`, `packages/core/src/lib/script/auth/webauthn.browser.test.ts`, `packages/core/e2e/passkeys.test.ts`, `packages/core/src/lib/script/passkeys/own.server.test.ts`, `packages/core/src/routes/(admin)/configuration/passkeys/passkeys.browser.test.ts`
- Level: unit, e2e

#### PKY-9 · Adding the passkey

Submitting the token, a name and the browser's answer adds a passkey when all of these hold:

1. the link is valid (PKY-8);
2. the name follows PKY-1 once the whitespace at its ends is removed;
3. the answer is one to `webauthn.create` for the `challenge` of this token, from exactly `origin` and no foreign frame, for this domain, with one of the offered algorithms;
4. the device reports that the user was present and was checked;
5. no passkey in the document has its `id`.

The passkey is added and the link removed in one change (PKY-2). Of two submissions of one link, at most one
succeeds. The answer is a 303 redirect to `/login?provider=passkey`, and no session is opened. In every
other case nothing changes and an open link stays. The page keeps the name and says:

| Case | It says |
| :-- | :-- |
| the device holds a passkey of this person already, and refuses (`InvalidStateError`) | `This device already has a passkey for this account. Sign in with it` |
| the browser gave no answer for any other reason | `No passkey was created. Press the button to try again` |
| the link is no longer valid | what PKY-8 says of it |
| the name breaks its rule | `Give the device a name of 1 to 64 characters` |
| the answer breaks one of 3 to 5 | `This passkey was not accepted. Press the button to try again` |
| the document cannot be read or written, or it stays busy | `Passkeys are unavailable right now. Try again later` |

The page checks the name before it asks the browser, so a name that breaks its rule leaves no passkey on
the device. Without an answer of the browser, nothing is submitted. Core checks what it receives: the link
first, then the name, then the answer.
From the press until core has answered, the button cannot be pressed again, and while core works it
says `Saving the passkey…`. A screen reader is told the same: the text is also in an element with the role `status`,
which is there before and empty at any other time.

- Test: `packages/core/src/lib/script/passkeys/setup.server.test.ts`, `packages/core/src/routes/passkey/page.server.test.ts`, `packages/core/src/routes/passkey/passkey.browser.test.ts`, `packages/core/src/lib/script/auth/webauthn.browser.test.ts`, `packages/core/e2e/passkeys.test.ts`, `packages/core/src/lib/script/passkeys/own.server.test.ts`, `packages/core/src/routes/(admin)/configuration/passkeys/passkeys.browser.test.ts`
- Level: unit, e2e

### Managing

#### PKY-10 · Passkeys in Roles and access

On `/configuration/iam`, the card of each stored account of the provider `passkey` offers `Create setup link`
(PKY-7), with roles or without. The link is shown once. Making it needs, checked in this order:

1. `config:users:manage`;
2. no lock, or it fails with `administration/locked-by-configuration` (`authorization.md` TIR-4);
3. a known account of this provider, or it fails with `passkeys/unknown-person: <account>`, that is not declared in the config, or it fails with `passkeys/declared`: CLI-23 makes that link;
4. `config:roles:manage`.

Adding an account of this provider asks for an email and roles, and for no subject. Core makes the subject, a
random UUID. A request that brings one is refused with `user/subject-not-accepted`, so such an account is
never replaced either. The other rules of `authorization.md` ADM-3 stay. Without `authentication.passkeys`, adding one
and making a link fail with `passkeys/not-configured`, right after the lock is checked. While the link
is made, the button cannot be pressed again and says `Creating the link…`, and a screen reader is told so as in PKY-9.

- Test: `packages/core/src/lib/script/configuration/passkeyAccounts.server.test.ts`, `packages/core/src/routes/(admin)/configuration/iam/passkeyAccounts.server.test.ts`, `packages/core/src/routes/(admin)/configuration/iam/passkeyAccounts.browser.test.ts`, `packages/core/e2e/passkeyAccounts.test.ts`, `packages/core/src/routes/(admin)/configuration/refusalMessage.test.ts`
- Level: unit, e2e

#### PKY-11 · Removing a passkey

A person removes only their own passkeys (PKY-12). Removing one takes it from them, removes their open link and
sets their `endedAt` to 10 seconds after the current time, in one change. A passkey they do not have fails
with `passkeys/not-found`, and their only one with `passkeys/last-passkey`.

- Test: `packages/core/src/lib/script/passkeys/own.server.test.ts`, `packages/core/src/routes/(admin)/configuration/passkeys/page.server.test.ts`, `packages/core/e2e/passkeyAccounts.test.ts`, `packages/core/src/routes/(admin)/configuration/passkeys/passkeys.browser.test.ts`
- Level: unit, e2e

#### PKY-12 · My passkeys

`/configuration/passkeys`, titled `My passkeys`, lists the passkeys of the signed-in person by name, with the day each was added.
It needs no permission, only a session of the provider `passkey` whose person is known. Such a person sees the entry
`Configuration` in the navigation, whatever their permissions, and the card `My passkeys` on it. In any other
session, the entry depends on permissions as before, the card is absent and the address answers 404.

| Action | Effect |
| :-- | :-- |
| `Add`, beside the field `Name of this device` | adds a passkey on the spot, as below |
| `Remove`, not offered for the only passkey | PKY-11. The person is signed out here too, and sees the login page with `passkey` chosen |

Both need PKY-13, and neither is stopped by the lock. Before removing, the page says that the person will be
signed out everywhere.

In a session that PKY-13 allows, the page is served with the options of
PKY-8 for this person, with another challenge: base64url of the HMAC-SHA256 over the UTF-8 bytes of the
session's identifier. Its key is the 32 bytes of HKDF-SHA256 over the root seed, without a salt and with
`genoacms:passkey-add:v1` as its info.

`Add` asks the browser as PKY-8 does, and submits the name and the answer. The passkey is added in one change when 2 to 5 of
PKY-9 hold, with the challenge of the request's own session, and when PKY-13 does, which is checked first. The person stays signed in, an
open setup link stays, and the list shows the new passkey. In every other case nothing changes, and the page
says what PKY-9 says of it, or offers `Sign in again` (PKY-13). In a browser that cannot create a passkey, it says so (PKY-8) in place of
`Add`.

While core works on either, neither can be pressed again. `Add` says `Saving the passkey…` and `Remove` says `Removing…`,
and a screen reader is told so as in PKY-9.

- Test: `packages/core/src/lib/script/passkeys/own.server.test.ts`, `packages/core/src/lib/script/configuration/passkeyAccounts.server.test.ts`, `packages/core/src/routes/(admin)/configuration/passkeys/page.server.test.ts`, `packages/core/src/routes/(admin)/configuration/passkeys/passkeys.browser.test.ts`, `packages/core/src/routes/(admin)/configuration/configuration.browser.test.ts`, `packages/core/src/routes/(admin)/pages.test.ts`, `packages/core/e2e/passkeyAccounts.test.ts`, `packages/core/src/lib/script/signing/derivedKeys.test.ts`
- Level: unit, e2e

#### PKY-13 · A recent sign-in

An action of PKY-12 runs only in a session that began less than 10 minutes ago and has not ended (PKY-6).
Otherwise it fails with `passkeys/sign-in-again` and changes nothing. When it began is what the stored
session record says (AUTHN-6). The record is the one the request's cookie names. It counts only when the cookie also
holds its refresh token, the current one or the one just replaced, and when its subject and provider are those of the
signed-in person. The identifier of a session is no secret, so it proves nothing alone. Whether the session has ended is decided against the document that is changed.

In a session that is older or has ended, the page offers `Sign in again` in place of the actions. It signs
the person out and leads to the login page with `passkey` chosen.

- Test: `packages/core/src/lib/script/auth/ownSession.server.test.ts`, `packages/core/src/lib/script/passkeys/own.server.test.ts`, `packages/core/src/routes/(admin)/configuration/passkeys/page.server.test.ts`, `packages/core/src/routes/(admin)/configuration/passkeys/passkeys.browser.test.ts`, `packages/core/e2e/passkeyAccounts.test.ts`
- Level: unit, e2e

### Starting again

#### PKY-14 · Resetting

A reset replaces whatever is stored by a document with no people and with `endedAt` 10 seconds after the
current time. Its sequence is 1 above the higher of these two:

- the mark, or 0 when it is absent or has another form than REG-4's;
- the stored document's sequence, or 0 unless it is signed as PKY-1 says and follows it.

It is conditional and tried again as PKY-2 says. The mark is written after it, also over one of another
form, and the reset fails when that fails: running it again repairs it. Every passkey, link and session of
the provider `passkey` has then ended.

- Test: `packages/core/src/lib/script/passkeys/reset.server.test.ts`, `packages/core/e2e/passkeys.test.ts`
- Level: unit, e2e

#### PKY-15 · Root rotation

Rotating the root replaces the document as PKY-14 does, signed as PKY-1 says under the new root, after the policy
(`signing.md` POL-4). It is unconditional, and its sequence is 1 above the mark alone, because nothing
signed by the old root is believed. Its failure does not fail the rotation: the command says so, and to run
`genoa passkey-reset`. The old document is damaged under the new root until then.

- Test: `packages/core/src/lib/script/bootstrap.test.ts`
- Level: unit
