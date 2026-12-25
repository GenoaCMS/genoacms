---
type: background
---

# Passkeys: background

Why [`passkeys.md`](passkeys.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-1

**Passkeys are a provider inside core, switched on by one stanza (U-1).** KEY-4, CONFIG.LOADER-25.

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
that has only this one example (`contracts/authentication.md` CONTRACT.Q-2).
*Cost:* every install and every built artifact holds the library of D-7, about 6 MB with its dependencies, also
without passkeys. It is loaded only when they are used. The key `passkey` is reserved for core. A passkey belongs to one host name, so moving the CMS to
another one means setting up every passkey again.

### D-2

**One document holds every person's passkeys, signed with a key of its own (U-1, U-5, U-9).** KEY-1 to KEY-3.

```ts
// computed once per process from the root seed, kept in memory, never stored
const seed = hkdf(sha256, rootSeed, undefined, 'genoacms:passkey-document:v1', 32)
const key = mlDsa65.keygen(seed)
```

*Why:* whoever could write an unsigned file could add their own key to an administrator. The mark in the
secrets store stops the same person from putting back an old copy, in which a removed passkey still works.
A subordinate key cannot sign it, because an administrator can revoke one on a screen (`signing.md` SIGNING.SCREEN-4).
The document would stop verifying, and lock out everybody who signs in with a passkey, the administrator
included. The root could, but one of its signatures takes 5 to 6 seconds on the live instance, as S-3 lets one infer. A key
computed from the root seed is in no list, so nobody can revoke it, and there is no further secret to keep.
*Cost:* this key is replaced only with the root, which every site that uses the SDK has to be rebuilt for. A key
stored on its own could be replaced alone, and would need a secret, a command and a way for running
instances to notice. Core holds the root seed in memory anyway, so whoever takes over core has both. The document
depends on ML-DSA now, as sessions and accounts do, and no longer on hashes alone. Signing in and renewing a
session read the document and the mark each time. Rotating the root empties the document (KEY-15). When the mark
could not be written, an old copy is refused only after the next reading has raised it.

### D-3

**A setup link is a secret that is used up by the passkey it adds (U-1).** KEY-7 to KEY-9. The link's
hash stands in the document beside the passkeys.

*Why:* one conditional write adds the passkey and removes the link, so a link cannot add two. Opening a link
changes nothing, because programs that check mail for harmful links open them too. The token stands behind
the `#` of the address, which browsers do not send, so no server log holds it. The browser signs a value
derived from the token, so nothing has to be kept between showing the page and setting up.
*Cost:* whoever gets the link first gets the account. The person then finds the link used, and has to say
so. The page needs JavaScript, as passkeys do anyway. The address stays in the browser's history, where it
is worth nothing once used.

### D-4

**A stored time ends sessions (U-4).** KEY-6. A session records when it began (`contracts/authentication.md`
CONTRACT.SIGNIN-7 reads that record at each renewal), so a session that began before the person's time is not renewed.
The time is set 10 seconds ahead, because somebody could sign in with the passkey while the document is
written. The 10 seconds cover the write and clocks that differ a little.

*Why:* it takes one number and one comparison, where finding a person's sessions would take an index that
every sign-in writes.
*Cost:* an access token lasts until it expires, up to `accessTokenMinutes`, 15 by default. Taking the
account's roles away works sooner (`authorization.md` ACCESS.RESOLUTION-4). Removing one's own passkey ends the session it
is done from, too. Whoever signs in again within the 10 seconds has to do it once more, at their first
renewal. A write that takes longer than that can miss a sign-in with a passkey just removed, when the person has others.

### D-5

**People are core's accounts, and declared ones keep their email in the document (U-2).** KEY-1, KEY-4.
*Why:* there is no second list of people to keep in step. A declared person has no stored account and so no
email, which the interface shows and the activity record names.
*Cost:* the email of a declared person is changed only by the CLI. Removing an account leaves its passkeys in the
document. They let nobody in, because an unknown person is refused, and a new account gets a new subject. Core
therefore never takes that subject from a request: with an old one, a removed account's passkeys would work
again, for whoever has them (KEY-10). A
declared subject is the exception: declared again, it has its old passkeys. A new person therefore gets a
new subject in the config, never that of somebody who left.

### D-6

**A signed-in person adds a passkey on the spot (U-1, U-3).** KEY-12.

```ts
// the page asks for nothing beyond what it was served with; nothing is stored in between
const challenge = hmacSha256(passkeyAddKey, sessionId)   // passkeyAddKey = hkdf(rootSeed, 'genoacms:passkey-add:v1')
```

*Why:* a link is a way in for somebody who has none. Whoever is signed in does not need one, and with a link
the same thing took two slow changes and a page more. Browsers offer phones and security keys by themselves.
The challenge belongs to the session, so it needs no storage and stays the same when the session is
renewed. It is keyed, because a session's identifier is also the name of its record in the bucket.
A sign-in in the last 10 minutes is asked for first (KEY-13), because a stranger at an unlocked computer, or
with a copied session, could otherwise add their own device and stay in for good. Signing in proves the same
as confirming each change with a passkey would, and it exists already. The session's record says when it began.
*Cost:* signing in again after 10 minutes. Somebody whose only passkey is built into one computer, without a
phone or a security key, cannot sign in on another one to add it. A manager makes them a link, or for a declared
person the CLI. Within the 10 minutes, whoever has the session can add a device. Its person sees that device in `My passkeys` and in
the activity record, and removing it ends every session.

### D-7

**A library checks the browser's answers (U-6).** KEY-5, KEY-9.
*Why:* the answers are nested binary formats with several signature algorithms, and a mistake in reading
them lets somebody in. `@simplewebauthn/server` is maintained and does only this.
*Cost:* core gains a dependency with 10 of its own, 7 of them for device certificates, which core does not
ask for. The library does not check which user a passkey claims to belong to, and lets some answers from a
foreign frame pass (S-1), so core checks both itself (KEY-5).

### D-8

**What core does not do.**
- It does not use the signature counter. Passkeys that a password manager copies between devices always send 0, and storing it would take a change of the document at each sign-in. A cloned hardware key is therefore not noticed.
- It does not ask which make of device a passkey is on, so it cannot allow only some.
- It does not show when a passkey was last used, for the same cost.
- It does not accept a device that cannot check its user. An old security key without a PIN is refused.

### D-9

**Passkeys belong to their person; a manager acts on the account (U-7).** KEY-10 to KEY-12.
*Why:* roles are what a stranger in the account is after. Taking them away works sooner than ending sessions
(D-4), exists already, and leaves alone what only the person can judge: which device is theirs. It also
keeps an account manager from locking out an administrator device by device.
*Cost:* between losing a device and removing its passkey, only the device's own check protects the account.
An account declared in the config is changed in the config and deployed, so stopping a compromised one takes
a deployment. Its way back is a new subject there, or `genoa passkey-reset`, which ends everybody's passkeys.
While roles are locked (`authorization.md` ACCESS.DECLARATION-4), a stored account cannot be changed either: the lock is
taken off by a deployment first.

### D-10

**Whoever makes a link can become that person, so it needs the right to give roles (U-1).** KEY-10.
*Why:* the maker can open the link themselves. An account without roles is no exception: a manager could put
a passkey of their own on it, and wait until an administrator gives it roles. A person declared in the
config gets a link only from the CLI. Otherwise somebody who had taken over a stored administrator could
keep a way in as the declared one, after every stored account was thrown away (`authorization.md` ACCESS.U-6).
*Cost:* a manager who may not give roles can add an account, but somebody else has to make its link. A
declared administrator who lost every device needs the CLI.

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-1 | 2026-12-23: core keeps the passkeys, in the default bucket. A person gets in through a setup link that works once and for 24 hours, and may have several passkeys. 2026-12-24: a link is only for somebody who has no way into their account. A passkey is the only way into such an account (`contracts/authentication.md` CONTRACT.U-27). | D-1, D-3 |
| U-2 | 2026-12-23: the first administrator is declared in the config as everywhere else (`authorization.md` ACCESS.U-5). A CLI command makes their setup link and asks for the email to show. | D-5; CLI.COMMAND-23, KEY-7 |
| U-3 | 2026-12-23: people manage their own passkeys, in a part of Configuration and not on a page of its own. They cannot remove the last one. 2026-12-24: a sign-in in the last 10 minutes is enough to change them, in place of confirming each change with a passkey. | D-6; KEY-12, KEY-13 |
| U-4 | 2026-12-23: removing a passkey signs its person out everywhere, by one stored time. No list of sessions per person: that is not worth its code. | D-4; KEY-6, KEY-11 |
| U-5 | 2026-12-23: a damaged or missing document lets nobody in, and a CLI command starts again with an empty one. | D-2; CLI.COMMAND-24, KEY-3, KEY-14 |
| U-6 | 2026-12-23: the library `@simplewebauthn/server` checks what browsers answer. | D-7 |
| U-7 | 2026-12-23: nobody removes the passkeys of somebody else. A compromised account loses its roles or is removed. | D-9; KEY-10, KEY-11 |
| U-8 | 2026-12-24: passkeys stay a part of core that the config switches on, as agents are, and do not become an adapter or a package. | D-1 |
| U-9 | 2026-12-24: the document is signed with an ML-DSA key of its own, which signs nothing else and is computed from the root seed. | D-2; KEY-1 |

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-1 | *History.* **During an outage, somebody who removes a passkey or makes a setup link reads an internal error.** KEY-3 said nothing about these two. `answer` hands on the message of any error, and `refusalMessage` shows a reason it does not know as it is. Adding a passkey says it properly while the document cannot be read, and ends in an error page while the session record cannot. Found 2026-12-24 by reading. | fixed, RFC-0088 (`eb06e2c1`) |
| F-2 | *History.* **A name that is refused leaves a passkey on the device that signs nobody in.** The page asks the browser first, and only core checks the name (KEY-9). A name of spaces or of more than 64 characters gets there. Found 2026-12-24 by reading. | fixed, RFC-0087 (`eb06e2c1`) |
| F-3 | *History.* **Whoever opens a setup link sees an empty card until core has answered**, for seconds after a cold start (KEY-8). Found 2026-12-24 by reading. | fixed, RFC-0087 (`eb06e2c1`) |
| F-4 | *History.* **Somebody who uses a screen reader does not hear that core is working** when a passkey is saved or removed or a link is made. The button changes its text and cannot be pressed at that moment, which screen readers do not reliably tell. Found 2026-12-24 by reading. | fixed, RFC-0090 (`f3570f10`) |

## Verification

- **S-1, reading `@simplewebauthn/server` 14.2.1, 2026-12-23.** Its sign-in check compares the type, the challenge, the origin and the domain, and requires the flags for presence and for a checked user. It verifies the signature, and accepts any counter when the stored one is 0. It refuses an answer from a foreign frame only when the browser names the page around it, which Safari does not. It does not compare the user handle. It needs Node 22 or later and has the MIT licence.
- **S-2, measured 2026-12-23** on the author's development machine with core's own library: signing with SLH-DSA-SHA2-128s took 1.05 to 1.07 seconds, and verifying 1 to 2 milliseconds. Not measured on Lambda; on Cloud Run see S-3.
- **S-3, measured 2026-12-24 on the live instance**, a Cloud Run function with 1 GiB and 0.58 CPU, with the root's signature: a change of the document took 8.2 to 8.8 seconds, and reading it 0.3 to 1.1. By the audit log, the first secret was written after 6.1 seconds, and saving the mark and removing its old version took most of the other 2.6. The signature was not timed alone: the 5 to 6 seconds are what the reads and the write leave of the first 6.1. On the development machine, computing an ML-DSA-65 key and signing with it took 10 and 8 milliseconds. With the key of RFC-0089, one measurement each by the request log: setting up from a link took 3.6 seconds, adding on the spot 4.1, and signing in 1.0 to 1.9. Most of a change is the secrets store.
- **From documentation, not by experiment, 2026-12-23.** Chrome 129, Edge 129, Firefox 119 and Safari 18.4 are the first with the JSON functions of `PublicKeyCredential` that CONTRACT.SIGNIN-18 uses ([Chrome for Developers](https://developer.chrome.com/blog/passkeys-updates-chrome-129)). Sources disagree on whether Safari still wants a click before a passkey is asked for, which is why the step has a button.

The `e2e` tests use Chromium's virtual authenticator, a device in software that the tests control. No test
level uses a real device.

## History

- 2026-12-23: KEY-1 to KEY-6, RFC-0086.
- 2026-12-24: KEY-7 to KEY-9, KEY-14 and KEY-15, RFC-0087.
- 2026-12-24: KEY-10 to KEY-13, RFC-0088.
- 2026-12-24: KEY-1 and KEY-12, RFC-0089. Until then the root signed the document, and `Add` made a setup link for oneself.
