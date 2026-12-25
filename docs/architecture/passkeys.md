---
type: architecture
title: Passkeys
namespace: PASSKEYS
codes: [KEY]
verified: bcf441dd
---

# Passkeys

## Overview

Core's own way to sign people in, without a password and without an identity service. A person signs in
with a **passkey**: a key pair whose private half stays with their device or password manager, and is used
only after a fingerprint, a face or a PIN. Core keeps the public halves.

Core acts here as one more authentication provider, with the key `passkey`. It follows the contract of
[`contracts/authentication.md`](contracts/authentication.md), but it is part of core and not an adapter,
because it reads core's accounts and writes core's signed data (D-1).

```mermaid
flowchart LR
  config["genoa.config<br/>authentication.passkeys (CONFIG.LOADER-25)"] --> provider
  subgraph core [GenoaCMS core]
    login[Login page] -->|the webauthn step, CONTRACT.SIGNIN-18| provider[The provider passkey]
    setup["/passkey<br/>the setup page"]
    own["/configuration/passkeys<br/>My passkeys"]
    iam["/configuration/iam<br/>Roles and access"]
    provider & setup & own & iam --> service[Passkey service]
  end
  cli["genoa passkey-link, passkey-reset"] --> service
  service -->|reads and writes, KEY-1, KEY-2| document[(".genoacms/security/passkeys.json<br/>signed with a key of its own")]
  mark[("secret GENOACMS_PASSKEYS_SEQUENCE")] -.->|refuses older copies, KEY-2| document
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

Out of scope: a passkey as a second factor of another provider, which its service checks (CONTRACT.SIGNIN-18);
sending the setup link, because the CMS has no mail service; which make of device a passkey is on.

### Use cases

```mermaid
flowchart LR
  operator[Operator]
  manager[Account manager]
  user[User]
  subgraph core [GenoaCMS]
    J-1([Let the first administrator in])
    J-2([Set up a passkey])
    J-3([Manage who gets in with a passkey])
    J-4([Manage my passkeys])
    J-5([Start again after damage])
  end
  operator --- J-1 & J-5
  manager --- J-3
  user --- J-2 & J-4
  J-1 -. includes .-> J-2
  J-3 -. includes .-> J-2
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| J-1 | Let the first administrator in | Operator | |
| J-2 | Set up a passkey | User | |
| J-3 | Manage who gets in with a passkey | Account manager | |
| J-4 | Manage my passkeys | User | |
| J-5 | Start again after damage | Operator | |

Signing in with a passkey is CONTRACT.J-1i of [`contracts/authentication.md`](contracts/authentication.md).

### Open findings

None.

## Specification

Every rule applies only when the config has `authentication.passkeys` (`configuration.md` CONFIG.LOADER-25). Without
it, core reads nothing here, offers no provider `passkey`, and answers `/passkey` with 404, as it does
`/configuration/passkeys` to a signed-in user. The **domain** is the host name of its `origin`, without the
port. Every base64url value is without padding.

### The document

#### PASSKEYS.KEY-1 · The passkey document

`.genoacms/security/passkeys.json` in the default bucket is an envelope (`signing.md` SIGNING.ENVELOPE-1) of type
`genoacms.passkeys.v1`. It is signed with the **passkey key**, an ML-DSA-65 key pair whose seed is
the 32 bytes of HKDF-SHA256 over the root seed, without a salt and with `genoacms:passkey-document:v1` as its info. That key signs nothing
else, and is neither stored nor listed in the key manifest. Core verifies the document with it alone. The payload is:

```ts
interface PasskeyDocument {
  sequence: number                  // at least 1 (KEY-2)
  endedAt: number                   // KEY-6; 0 when nothing ended everybody's sessions
  people: Record<string, Person>    // by subject, without `passkey:`
}

interface Person {
  email?: string                    // only of a person declared in the config
  passkeys: Passkey[]
  link?: { tokenHash: string, expiresAt: number }   // the open setup link (KEY-7)
  endedAt?: number                  // KEY-6
}

interface Passkey {
  id: string                        // the credential's id, base64url
  publicKey: string                 // the COSE key, base64url
  name: string                      // the rule of a label (`configuration.md` CONFIG.LOADER-24)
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

#### PASSKEYS.KEY-2 · Changes, sequence and mark

Every change raises `sequence` by 1 and is conditional on the version that was read, or on absence. When the
condition fails, the document is read and the change decided again, three attempts in all. After that it
fails with `passkeys/busy` and has changed nothing. A payload that breaks KEY-1 is never written.

The secret `GENOACMS_PASSKEYS_SEQUENCE` is the mark, in the format of `signing.md` SIGNING.REGISTRY-4, and is written
after the document. When that write fails, the change has been made all the same: core logs the failure, and
the operation succeeds. The mark is read before the document, so a change made in between never looks like
damage. Reading a document with a higher sequence raises the mark. When nothing is stored and the mark is
absent or 0, the document reads as one with no people, and nothing is written until the first change.

- Test: `packages/core/src/lib/script/passkeys/store.server.test.ts`, `packages/core/src/lib/script/passkeys/setup.server.test.ts`, `packages/core/src/lib/script/passkeys/reset.server.test.ts`, `packages/core/src/lib/script/passkeys/own.server.test.ts`
- Level: unit

#### PASSKEYS.KEY-3 · A damaged document

The document is damaged when any of these holds:

- it is not JSON, is not signed as KEY-1 says, is of another type or breaks KEY-1;
- its sequence is below the mark;
- nothing is stored while the mark is above 0;
- the mark has another form than SIGNING.REGISTRY-4's.

Reading it then fails with `passkeys/damaged: <reason>`. A damaged document never reads as one without
people, and only KEY-14 and KEY-15 replace it. While it is damaged, or while storage or the secrets store
cannot be reached:

| Where | What happens |
| :-- | :-- |
| signing in with a passkey | `sign-in-unavailable` (CONTRACT.SIGNIN-5) |
| renewing a session of a person | fails and keeps the session (CONTRACT.SIGNIN-7) |
| the setup page | says that passkeys are unavailable right now (KEY-8, KEY-9) |
| `My passkeys`, and adding a passkey there | says so too |
| removing a passkey, and making a setup link in `Roles and access` | fails with `passkeys/damaged: <reason>` when the document is damaged, else with `passkeys/unavailable`. The interface says it in words, and the cause of the second is logged |

A session record that cannot be read (KEY-13) counts as storage that cannot be reached.

- Test: `packages/core/src/lib/script/passkeys/store.server.test.ts`, `packages/core/src/lib/script/passkeys/provider.server.test.ts`, `packages/core/src/lib/script/auth/passkeySignIn.server.test.ts`, `packages/core/e2e/passkeys.test.ts`, `packages/core/src/lib/script/passkeys/setup.server.test.ts`, `packages/core/src/lib/script/passkeys/links.server.test.ts`, `packages/core/src/routes/(admin)/configuration/passkeys/page.server.test.ts`, `packages/core/src/routes/(admin)/configuration/passkeys/passkeys.browser.test.ts`, `packages/core/src/lib/script/auth/ownSession.server.test.ts`, `packages/core/src/lib/script/passkeys/own.server.test.ts`, `packages/core/src/routes/(admin)/configuration/refusalMessage.test.ts`, `packages/core/src/routes/(admin)/configuration/iam/passkeyAccounts.server.test.ts`, `packages/core/src/routes/(admin)/configuration/iam/passkeyAccounts.browser.test.ts`
- Level: unit, e2e

### The provider

#### PASSKEYS.KEY-4 · The provider passkey

Core offers a provider with the key `passkey` after those of `authentication.providers`, on the login page
(CONTRACT.SIGNIN-15) and when an account is added (KEY-10). Its label is `authentication.passkeys.label`, or `Passkey`. Its first screen is one option:

```ts
{ id: 'passkey', label: 'Sign in with a passkey', step: { kind: 'form', fields: [] } }
```

A person is **known** when `passkey:<subject>` is (`authorization.md` ACCESS.RESOLUTION-1). One declared in the config is known
without reading any stored data, so they can sign in while it cannot be read (`authorization.md` ACCESS.DECLARATION-3).
Whether anybody else is known **cannot be told** while only the declarations are in effect, because
`roles.json` or `users.json` cannot be read or was rejected in this reading (`authorization.md` ACCESS.DECLARATION-3).
Whatever needs to know then does what KEY-3 says for storage that cannot be reached: it says that passkeys are
unavailable, never that a person is unknown or a link invalid. Making a link fails with
`passkeys/unavailable: <reason>` (KEY-7). Their email is that of the
stored account. For a declared person it is the one in the document, or `''`.

- Test: `packages/core/src/lib/script/passkeys/provider.server.test.ts`, `packages/core/src/lib/script/auth/passkeySignIn.server.test.ts`, `packages/core/e2e/passkeys.test.ts`, `packages/core/src/lib/script/passkeys/links.server.test.ts`, `packages/core/src/routes/(admin)/configuration/iam/passkeyAccounts.server.test.ts`, `packages/core/src/routes/(admin)/configuration/iam/passkeyAccounts.browser.test.ts`
- Level: unit, e2e

#### PASSKEYS.KEY-5 · Signing in with a passkey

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

The answer is then their `Identity`, with the subject and the email of KEY-4. In every other case, whatever
the credential holds, it is `{ rejected: 'credentials' }`. The signature counter is not checked. It throws
`authentication/passkeys-unavailable: <reason>` when the document cannot be read, or when 1 to 5 hold and
whether the person is known cannot be told (KEY-4).

- Test: `packages/core/src/lib/script/passkeys/assertion.server.test.ts`, `packages/core/src/lib/script/passkeys/provider.server.test.ts`, `packages/core/src/lib/script/auth/passkeySignIn.server.test.ts`, `packages/core/e2e/passkeys.test.ts`, `packages/core/src/lib/script/passkeys/setup.server.test.ts`
- Level: unit, e2e

#### PASSKEYS.KEY-6 · Renewing a session

`getIdentity` answers the `Identity` of a known person who has a passkey, and `null` for any other subject. It
throws KEY-5's error, and never answers `null`, when the document cannot be read, or when the subject has a
passkey and whether they are known cannot be told.

A session of the provider `passkey` that began at or before `endedAt`, of the document or of its person, is
not renewed. It ends as one whose `getIdentity` answers `null` (CONTRACT.SIGNIN-7).

- Test: `packages/core/src/lib/script/passkeys/provider.server.test.ts`, `packages/core/src/lib/script/auth/passkeySignIn.server.test.ts`, `packages/core/e2e/passkeys.test.ts`, `packages/core/src/lib/script/passkeys/reset.server.test.ts`, `packages/core/src/lib/script/passkeys/own.server.test.ts`, `packages/core/e2e/passkeyAccounts.test.ts`
- Level: unit, e2e

### Setting up

#### PASSKEYS.KEY-7 · A setup link

A setup link is `<origin>/passkey#<token>`, its token 32 random bytes in base64url without padding. Making one for a person
stores the token's hash and the moment 24 hours later at which it expires, and replaces the person's open link. Their passkeys
stay. For somebody who is not known, it fails with `passkeys/unknown-person: <subject>`. The token is shown to whoever made the link, once, and is
neither stored nor logged.

- Test: `packages/core/src/lib/script/passkeys/links.server.test.ts`, `packages/core/src/lib/script/passkeys/setup.server.test.ts`, `packages/core/e2e/passkeys.test.ts`, `packages/core/e2e/passkeyAccounts.test.ts`
- Level: unit, e2e

#### PASSKEYS.KEY-8 · The setup page

`/passkey` is served with or without a session. The page reads the token from the address and sends it to
core in the body of a request. A link is valid when its hash is that of an unexpired link and its person is
known. For a valid link, core answers the person's email, or the subject when it is empty, and these options:

```ts
{
  rp: { id: domain, name: 'GenoaCMS' },
  user: { id: userHandle, name: email || subject, displayName: email || subject },   // KEY-5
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
`navigator.credentials.create()` and sends the answer's `toJSON()` (KEY-9). Opening the page, and asking for the options, change nothing, however often.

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

#### PASSKEYS.KEY-9 · Adding the passkey

Submitting the token, a name and the browser's answer adds a passkey when all of these hold:

1. the link is valid (KEY-8);
2. the name follows KEY-1 once the whitespace at its ends is removed;
3. the answer is one to `webauthn.create` for the `challenge` of this token, from exactly `origin` and no foreign frame, for this domain, with one of the offered algorithms;
4. the device reports that the user was present and was checked;
5. no passkey in the document has its `id`.

The passkey is added and the link removed in one change (KEY-2). Of two submissions of one link, at most one
succeeds. The answer is a 303 redirect to `/login?provider=passkey`, and no session is opened. In every
other case nothing changes and an open link stays. The page keeps the name and says:

| Case | It says |
| :-- | :-- |
| the device holds a passkey of this person already, and refuses (`InvalidStateError`) | `This device already has a passkey for this account. Sign in with it` |
| the browser gave no answer for any other reason | `No passkey was created. Press the button to try again` |
| the link is no longer valid | what KEY-8 says of it |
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

#### PASSKEYS.KEY-10 · Passkeys in Roles and access

On `/configuration/iam`, the card of each stored account of the provider `passkey` offers `Create setup link`
(KEY-7), with roles or without. The link is shown once. Making it needs, checked in this order:

1. `config:users:manage`;
2. no lock, or it fails with `administration/locked-by-configuration` (`authorization.md` ACCESS.DECLARATION-4);
3. a known account of this provider, or it fails with `passkeys/unknown-person: <account>`, that is not declared in the config, or it fails with `passkeys/declared`: CLI.COMMAND-23 makes that link;
4. `config:roles:manage`.

Adding an account of this provider asks for an email and roles, and for no subject. Core makes the subject, a
random UUID. A request that brings one is refused with `user/subject-not-accepted`, so such an account is
never replaced either. The other rules of `authorization.md` ACCESS.CHANGE-3 stay. Without `authentication.passkeys`, adding one
and making a link fail with `passkeys/not-configured`, right after the lock is checked. While the link
is made, the button cannot be pressed again and says `Creating the link…`, and a screen reader is told so as in KEY-9.

- Test: `packages/core/src/lib/script/configuration/passkeyAccounts.server.test.ts`, `packages/core/src/routes/(admin)/configuration/iam/passkeyAccounts.server.test.ts`, `packages/core/src/routes/(admin)/configuration/iam/passkeyAccounts.browser.test.ts`, `packages/core/e2e/passkeyAccounts.test.ts`, `packages/core/src/routes/(admin)/configuration/refusalMessage.test.ts`
- Level: unit, e2e

#### PASSKEYS.KEY-11 · Removing a passkey

A person removes only their own passkeys (KEY-12). Removing one takes it from them, removes their open link and
sets their `endedAt` to 10 seconds after the current time, in one change. A passkey they do not have fails
with `passkeys/not-found`, and their only one with `passkeys/last-passkey`.

- Test: `packages/core/src/lib/script/passkeys/own.server.test.ts`, `packages/core/src/routes/(admin)/configuration/passkeys/page.server.test.ts`, `packages/core/e2e/passkeyAccounts.test.ts`, `packages/core/src/routes/(admin)/configuration/passkeys/passkeys.browser.test.ts`
- Level: unit, e2e

#### PASSKEYS.KEY-12 · My passkeys

`/configuration/passkeys`, titled `My passkeys`, lists the passkeys of the signed-in person by name, with the day each was added.
It needs no permission, only a session of the provider `passkey` whose person is known. Such a person sees the entry
`Configuration` in the navigation, whatever their permissions, and the card `My passkeys` on it. In any other
session, the entry depends on permissions as before, the card is absent and the address answers 404.

| Action | Effect |
| :-- | :-- |
| `Add`, beside the field `Name of this device` | adds a passkey on the spot, as below |
| `Remove`, not offered for the only passkey | KEY-11. The person is signed out here too, and sees the login page with `passkey` chosen |

Both need KEY-13, and neither is stopped by the lock. Before removing, the page says that the person will be
signed out everywhere.

In a session that KEY-13 allows, the page is served with the options of
KEY-8 for this person, with another challenge: base64url of the HMAC-SHA256 over the UTF-8 bytes of the
session's identifier. Its key is the 32 bytes of HKDF-SHA256 over the root seed, without a salt and with
`genoacms:passkey-add:v1` as its info.

`Add` asks the browser as KEY-8 does, and submits the name and the answer. The passkey is added in one change when 2 to 5 of
KEY-9 hold, with the challenge of the request's own session, and when KEY-13 does, which is checked first. The person stays signed in, an
open setup link stays, and the list shows the new passkey. In every other case nothing changes, and the page
says what KEY-9 says of it, or offers `Sign in again` (KEY-13). In a browser that cannot create a passkey, it says so (KEY-8) in place of
`Add`.

While core works on either, neither can be pressed again. `Add` says `Saving the passkey…` and `Remove` says `Removing…`,
and a screen reader is told so as in KEY-9.

- Test: `packages/core/src/lib/script/passkeys/own.server.test.ts`, `packages/core/src/lib/script/configuration/passkeyAccounts.server.test.ts`, `packages/core/src/routes/(admin)/configuration/passkeys/page.server.test.ts`, `packages/core/src/routes/(admin)/configuration/passkeys/passkeys.browser.test.ts`, `packages/core/src/routes/(admin)/configuration/configuration.browser.test.ts`, `packages/core/src/routes/(admin)/pages.test.ts`, `packages/core/e2e/passkeyAccounts.test.ts`, `packages/core/src/lib/script/signing/derivedKeys.test.ts`
- Level: unit, e2e

#### PASSKEYS.KEY-13 · A recent sign-in

An action of KEY-12 runs only in a session that began less than 10 minutes ago and has not ended (KEY-6).
Otherwise it fails with `passkeys/sign-in-again` and changes nothing. When it began is what the stored
session record says (CONTRACT.SIGNIN-6). The record is the one the request's cookie names. It counts only when the cookie also
holds its refresh token, the current one or the one just replaced, and when its subject and provider are those of the
signed-in person. The identifier of a session is no secret, so it proves nothing alone. Whether the session has ended is decided against the document that is changed.

In a session that is older or has ended, the page offers `Sign in again` in place of the actions. It signs
the person out and leads to the login page with `passkey` chosen.

- Test: `packages/core/src/lib/script/auth/ownSession.server.test.ts`, `packages/core/src/lib/script/passkeys/own.server.test.ts`, `packages/core/src/routes/(admin)/configuration/passkeys/page.server.test.ts`, `packages/core/src/routes/(admin)/configuration/passkeys/passkeys.browser.test.ts`, `packages/core/e2e/passkeyAccounts.test.ts`
- Level: unit, e2e

### Starting again

#### PASSKEYS.KEY-14 · Resetting

A reset replaces whatever is stored by a document with no people and with `endedAt` 10 seconds after the
current time. Its sequence is 1 above the higher of these two:

- the mark, or 0 when it is absent or has another form than SIGNING.REGISTRY-4's;
- the stored document's sequence, or 0 unless it is signed as KEY-1 says and follows it.

It is conditional and tried again as KEY-2 says. The mark is written after it, also over one of another
form, and the reset fails when that fails: running it again repairs it. Every passkey, link and session of
the provider `passkey` has then ended.

- Test: `packages/core/src/lib/script/passkeys/reset.server.test.ts`, `packages/core/e2e/passkeys.test.ts`
- Level: unit, e2e

#### PASSKEYS.KEY-15 · Root rotation

Rotating the root replaces the document as KEY-14 does, signed as KEY-1 says under the new root, after the policy
(`signing.md` SIGNING.POLICY-4). It is unconditional, and its sequence is 1 above the mark alone, because nothing
signed by the old root is believed. Its failure does not fail the rotation: the command says so, and to run
`genoa passkey-reset`. The old document is damaged under the new root until then.

- Test: `packages/core/src/lib/script/bootstrap.test.ts`
- Level: unit

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-1 | Passkeys are a provider inside core, switched on by one stanza | KEY-4, CONFIG.LOADER-25 | [why](passkeys.background.md#d-1) |
| D-2 | One document holds every person's passkeys, signed with a key of its own | KEY-1, KEY-2, KEY-3 | [why](passkeys.background.md#d-2) |
| D-3 | A setup link is a secret that is used up by the passkey it adds | KEY-7, KEY-8, KEY-9 | [why](passkeys.background.md#d-3) |
| D-4 | A stored time ends sessions | KEY-6, CONTRACT.SIGNIN-7 | [why](passkeys.background.md#d-4) |
| D-5 | People are core's accounts, and declared ones keep their email in the document | KEY-1, KEY-4 | [why](passkeys.background.md#d-5) |
| D-6 | A signed-in person adds a passkey on the spot | KEY-12 | [why](passkeys.background.md#d-6) |
| D-7 | A library checks the browser's answers | KEY-5, KEY-9 | [why](passkeys.background.md#d-7) |
| D-8 | What core does not do |  | [why](passkeys.background.md#d-8) |
| D-9 | Passkeys belong to their person; a manager acts on the account | KEY-10, KEY-11, KEY-12 | [why](passkeys.background.md#d-9) |
| D-10 | Whoever makes a link can become that person, so it needs the right to give roles | KEY-10 | [why](passkeys.background.md#d-10) |

## Scenarios

### PASSKEYS.J-1a · The operator lets the first administrator in

CLI.COMMAND-23, KEY-7. The config declares
`passkey:filip` with the role `Administrator`.

```mermaid
sequenceDiagram
  actor O as Operator
  participant G as genoa
  participant S as Storage
  O->>G: genoa passkey-link filip
  G->>O: which email? (CLI.COMMAND-23)
  O-->>G: filip@example.com
  G->>S: the person, their email and the link's hash, signed (KEY-1, KEY-2, KEY-7)
  G-->>O: https://cms.example.com/passkey#… (KEY-7)
```

### PASSKEYS.J-2a · A person sets up a passkey from a link

KEY-8, KEY-9.

```mermaid
sequenceDiagram
  actor U as User
  participant B as Browser
  participant C as Core
  participant S as Storage
  U->>B: open the link
  B->>C: the token from the address (KEY-8)
  C-->>B: whose account it is, and the options of a new passkey (KEY-8)
  U->>B: a name for the device, Create passkey
  B->>U: ask for a fingerprint, a face or a PIN
  U-->>B: confirmed
  B->>C: the token, the name and the new public key (KEY-9)
  C->>S: the passkey added and the link gone, in one write (KEY-9)
  C-->>B: 303 to /login?provider=passkey (KEY-9)
```

### PASSKEYS.J-2b · The link is no longer valid

KEY-8. It was used, replaced or is older than 24 hours. The page says
so and asks the person to get a new one.

### PASSKEYS.J-3a · A manager adds a person

KEY-7, KEY-10.

```mermaid
sequenceDiagram
  actor M as Account manager
  participant C as Core
  M->>C: Add account: provider passkey, an email, roles (KEY-10)
  C-->>M: the account, its subject made by core (KEY-10)
  M->>C: Create setup link (KEY-10)
  C-->>M: the link, shown once (KEY-7)
  Note over M: gives it to the person
```

### PASSKEYS.J-3b · A person lost their only device

KEY-10 to KEY-13. The manager makes them a link. They set up a new
passkey, sign in with it, and remove the lost one themselves. Every session of theirs ends (KEY-6).

### PASSKEYS.J-3c · An account is compromised

KEY-6, KEY-10. The manager takes its roles away, or removes the
account. Either stops everything that needs a permission within `grantCacheSeconds` (`authorization.md`
ACCESS.RESOLUTION-4). Without roles, whoever has the passkey can still sign in and use `My passkeys`. Once the account is
removed, nobody can sign in to it, and its sessions end at their next renewal. When a stranger may have added
a passkey, the way back is to remove the account and add a new one, which has none of the old passkeys.

### PASSKEYS.J-4a · A person adds another device

KEY-12, KEY-13.

```mermaid
sequenceDiagram
  actor U as User
  participant B as Browser
  participant C as Core
  U->>B: My passkeys
  B->>C: the page, with the session
  C->>C: did the session begin in the last 10 minutes? (KEY-13)
  C-->>B: the passkeys, and the options of a new one (KEY-12)
  U->>B: a name for the device, Add
  B->>U: ask for a security key, a phone, a fingerprint or a PIN
  U-->>B: confirmed
  B->>C: the name and the new public key (KEY-12)
  C->>C: is the session still a recent one? (KEY-13)
  C-->>U: the list with the new passkey
```

A phone is added from a computer through the browser's own QR code. Another computer is added by signing in
there first, with a phone or a security key the person has already.

### PASSKEYS.J-4b · A person removes a device

KEY-11, KEY-12, KEY-13. It signs them out everywhere. The last one cannot be
removed. A session that is older than 10 minutes, or was ended this way, is asked to sign in again first.

### PASSKEYS.J-5a · The operator starts again after damage

CLI.COMMAND-24, KEY-3, KEY-14. Nobody can sign in with a passkey
until `genoa passkey-reset` has replaced the document. Everybody then needs a new link.
