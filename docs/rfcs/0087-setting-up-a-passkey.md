---
type: rfc
number: 87
title: Setting up a passkey
status: auditing
commits: [1bd50cef, da5e755d, 306addbe, eb06e2c1]
audit: []
depends: [86]
architecture: [architecture/passkeys.md, architecture/cli.md, architecture/activity.md, architecture/signing.md, architecture/contracts/authentication.md]
changes: [PASSKEYS.KEY-7 added, PASSKEYS.KEY-8 added, PASSKEYS.KEY-9 added, PASSKEYS.KEY-14 added, PASSKEYS.KEY-15 added, PASSKEYS.KEY-3 compatible, CLI.COMMAND-23 added, CLI.COMMAND-24 added, CLI.COMMAND-2 compatible, CLI.COMMAND-5 compatible, CLI.COMMAND-9 compatible, CLI.COMMAND-11 compatible, ACTIVITY.RECORD-1 compatible, ACTIVITY.RECORD-6 compatible, SIGNING.POLICY-4 compatible, CONTRACT.SIGNIN-12 compatible]
commit-subject: "feat: people set up a passkey from a setup link (RFC-0087)"
---

# RFC-0087: Setting up a passkey

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

The operator makes a setup link with a CLI command, and whoever opens it creates a passkey and signs in with
it. With this, an instance works without any other way to sign in. A second command starts again when the
stored passkeys are damaged. The next RFC, the last one, adds managing passkeys in Configuration.

**Amended 2026-12-24.** A refused name no longer leaves a useless passkey on the device (PASSKEYS.F-2), and the page says that
it checks the link (PASSKEYS.F-3).

```text
$ genoa passkey-link filip --config genoa.config/production.ts
? Which email should GenoaCMS show for filip?  filip@example.com
https://cms.example.com/passkey#pJ3…Qw

The link                      The page                              Then
/passkey#pJ3…Qw          →    Set up a passkey                 →    /login?provider=passkey
                              for filip@example.com                 [ Sign in with a passkey ]
                              Name of this device [ Laptop  ]
                              [       Create passkey        ]
```

## Specification

### Where the changes are

Green is new, amber is changed, and the rest stays as it is.

```mermaid
flowchart LR
  operator[Operator]
  person[A person]
  cli["genoa passkey-link, passkey-reset<br/>CLI.COMMAND-23, CLI.COMMAND-24"]
  rotate["genoa rotate-root<br/>CLI.COMMAND-9, SIGNING.POLICY-4"]
  subgraph core [GenoaCMS core]
    links["Setup links<br/>PASSKEYS.KEY-7"]
    page["/passkey, the setup page<br/>PASSKEYS.KEY-8, PASSKEYS.KEY-9"]
    reset["Starting again<br/>PASSKEYS.KEY-14, PASSKEYS.KEY-15"]
    login["Login page and provider<br/>PASSKEYS.KEY-4, PASSKEYS.KEY-5"]
    store["Passkey document<br/>PASSKEYS.KEY-1 to PASSKEYS.KEY-3"]
    activity["Activity record<br/>ACTIVITY.RECORD-1"]
  end
  operator --> cli
  operator --> rotate
  cli --> links
  cli --> reset
  rotate --> reset
  person -->|opens the link| page
  page -->|then| login
  page --> activity
  links --> store
  page --> store
  reset --> store
  login --> store
  classDef new stroke:#1a7f37,stroke-width:3px
  classDef changed stroke:#9a6700,stroke-width:3px
  class cli,links,page,reset new
  class rotate,activity changed
```

### Decisions

`passkeys.md` holds the decisions of the whole. These are about this part.

| Decision | Reason | Cost |
| :-- | :-- | :-- |
| A failed reset does not fail a root rotation | The rotation prints the new public key once, and an error before that would lose it | The operator has to run a second command |
| The CLI asks for the email, and core stores it with the link in one change | A link without an email would show the person's subject | The command reads the document before it asks |
| The page starts again when the address gets another token | Pasting a new link over a used one does not load the page again, and it would go on saying that the link is invalid | None |

### `architecture/passkeys.md`

#### PASSKEYS.KEY-7 · A setup link

A setup link is `<origin>/passkey#<token>`, its token 32 random bytes in base64url without padding. Making one for a person
stores the token's hash and the moment 24 hours later at which it expires, and replaces the person's open link. Their passkeys
stay. For somebody who is not known, it fails with `passkeys/unknown-person: <subject>`. The token is shown to whoever made the link, once, and is
neither stored nor logged.

#### PASSKEYS.KEY-8 · The setup page

`/passkey` is served with or without a session. The page reads the token from the address and sends it to
core in the body of a request. A link is valid when its hash is that of an unexpired link and its person is
known. For a valid link, core answers the person's email, or the subject when it is empty, and these options:

```ts
{
  rp: { id: domain, name: 'GenoaCMS' },
  user: { id: userHandle, name: email || subject, displayName: email || subject },   // PASSKEYS.KEY-5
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
`navigator.credentials.create()` and sends the answer's `toJSON()` (PASSKEYS.KEY-9). Opening the page, and asking for the options, change nothing, however often.

In every other case the page offers nothing to press, and says:

| Case | It says |
| :-- | :-- |
| core has not answered yet | `Checking the link…` |
| any other token, or none | `This link is no longer valid. Ask for a new one`, and not why |
| the document cannot be read, or whether the person is known cannot be told | `Passkeys are unavailable right now. Try again later` |
| a browser that lacks `parseCreationOptionsFromJSON()` or `credentials.create()` | `This browser cannot set up a passkey. Open the link in another browser` |
| no JavaScript | `Setting up a passkey needs JavaScript` |

When the address gets another token while the page is open, the page starts again with that one.

#### PASSKEYS.KEY-9 · Adding the passkey

Submitting the token, a name and the browser's answer adds a passkey when all of these hold:

1. the link is valid (PASSKEYS.KEY-8);
2. the name follows PASSKEYS.KEY-1 once the whitespace at its ends is removed;
3. the answer is one to `webauthn.create` for the `challenge` of this token, from exactly `origin` and no foreign frame, for this domain, with one of the offered algorithms;
4. the device reports that the user was present and was checked;
5. no passkey in the document has its `id`.

The passkey is added and the link removed in one change (PASSKEYS.KEY-2). Of two submissions of one link, at most one
succeeds. The answer is a 303 redirect to `/login?provider=passkey`, and no session is opened. In every
other case nothing changes and an open link stays. The page keeps the name and says:

| Case | It says |
| :-- | :-- |
| the device holds a passkey of this person already, and refuses (`InvalidStateError`) | `This device already has a passkey for this account. Sign in with it` |
| the browser gave no answer for any other reason | `No passkey was created. Press the button to try again` |
| the link is no longer valid | what PASSKEYS.KEY-8 says of it |
| the name breaks its rule | `Give the device a name of 1 to 64 characters` |
| the answer breaks one of 3 to 5 | `This passkey was not accepted. Press the button to try again` |
| the document cannot be read or written, or it stays busy | `Passkeys are unavailable right now. Try again later` |

The page checks the name before it asks the browser, so a name that breaks its rule leaves no passkey on
the device. Without an answer of the browser, nothing is submitted. Core checks what it receives: the link
first, then the name, then the answer.

#### PASSKEYS.KEY-14 · Resetting

A reset replaces whatever is stored by a document with no people and with `endedAt` 10 seconds after the
current time. Its sequence is 1 above the higher of these two:

- the mark, or 0 when it is absent or has another form than SIGNING.REGISTRY-4's;
- the stored document's sequence, or 0 unless it is signed by the root and follows PASSKEYS.KEY-1.

It is conditional and tried again as PASSKEYS.KEY-2 says. The mark is written after it, also over one of another
form, and the reset fails when that fails: running it again repairs it. Every passkey, link and session of
the provider `passkey` has then ended.

#### PASSKEYS.KEY-15 · Root rotation

Rotating the root replaces the document as PASSKEYS.KEY-14 does, signed by the new root, after the policy
(`signing.md` SIGNING.POLICY-4). It is unconditional, and its sequence is 1 above the mark alone, because nothing
signed by the old root is believed. Its failure does not fail the rotation: the command says so, and to run
`genoa passkey-reset`. The old document is damaged under the new root until then.

#### PASSKEYS.KEY-3 · A damaged document

While the document is damaged or cannot be read, the setup page says that passkeys are unavailable right now.

### `architecture/cli.md`

#### CLI.COMMAND-23 · passkey-link

`genoa passkey-link <subject>` makes a setup link for the person `passkey:<subject>` (`passkeys.md` PASSKEYS.KEY-7), through core as CLI.COMMAND-9 runs its script,
and prints it as the last line of standard output. Not in a terminal, it is the only line there. "In a terminal" is as in CLI.COMMAND-18.

| Case | What happens |
| :-- | :-- |
| no subject, in a terminal | asks for it, also when the command was chosen from the menu (CLI.COMMAND-18) |
| no subject, not in a terminal | fails with `cli/missing-subject` and the command's usage |
| the config has no `authentication.passkeys` | fails with `passkeys/not-configured` |
| the person is not known | fails with `passkeys/unknown-person: <subject>` |
| whether the person is known cannot be told (`passkeys.md` PASSKEYS.KEY-4) | fails with `passkeys/unavailable: <reason>` |
| a declared person, in a terminal | asks for the email to show, offering the one the document holds, and stores the answer |
| a declared person, not in a terminal | the email stays as it is |
| a question is cancelled | prints `Cancelled. Nothing was changed.` and changes nothing |

These are checked in this order: the subject, the config, the person. The question for the email comes last.
It needs no permission and asks for no confirmation: whoever can run it holds the instance's secrets.

#### CLI.COMMAND-24 · passkey-reset

Without `authentication.passkeys` in the config, it fails with `passkeys/not-configured` before asking anything. Otherwise it warns
that every passkey, every open setup link and every session signed in with a passkey ends, and asks for confirmation, `No` by default. Declined or
cancelled, it prints `Cancelled. Nothing was changed.` and changes nothing. Confirmed, it resets the
document through core, as CLI.COMMAND-9 runs its script (`passkeys.md` PASSKEYS.KEY-14), and says to make new links with
`genoa passkey-link`.

#### CLI.COMMAND-2 · Commands and default modes

The commands `passkey-link` (`development`) and `passkey-reset` (`development`) are added.

#### CLI.COMMAND-5 · Environment for Vite

`passkey-link` and `passkey-reset` hand Vite what `rotate-root` does.

#### CLI.COMMAND-9 · rotate-root

When the config has `authentication.passkeys`, or cannot be loaded, the warning also says that every passkey, setup link and session signed in with a passkey ends.

#### CLI.COMMAND-11 · roles

It offers `passkey` after the declared providers when the config has `authentication.passkeys`.

### `architecture/activity.md`

#### ACTIVITY.RECORD-1 · What is recorded

| Action | Target | Operations |
| :-- | :-- | :-- |
| `passkey.add` | `{ account }` | PASSKEYS.KEY-9 (adding the passkey) |

A setup link that is not valid, and what the CLI does with passkeys, write no entry.

#### ACTIVITY.RECORD-6 · The actor

The actor of `passkey.add` is the person the passkey is for. A failed one is recorded only for a valid link.

### `architecture/signing.md`

#### SIGNING.POLICY-4 · What root rotation writes to the policy

With `authentication.passkeys` in the config, it also resets the passkey document, PASSKEYS.KEY-15 (root rotation).

### `architecture/contracts/authentication.md`

#### CONTRACT.SIGNIN-12 · The admin area needs a session

`/passkey` is served without a session too, PASSKEYS.KEY-8 (the setup page).

### Scenarios

This RFC builds these scenarios of `passkeys.md`:

- PASSKEYS.J-1a, the operator lets the first administrator in;
- PASSKEYS.J-2a, a person sets up a passkey from a link;
- PASSKEYS.J-2b, the link is no longer valid;
- PASSKEYS.J-5a, the operator starts again after damage.

With it, `authentication.md` CONTRACT.J-1i (signing in with a passkey) can be walked for the first time.

## Non-goals

- Links made in the CMS, `My passkeys`, and removing a passkey.
- Offering passkeys in `genoa init`.
- Sending the link. The operator hands it over.

## Critique

**Pros**
- A new instance needs one stanza, one assignment and one command until its first administrator is in.

**Cons & trade-offs**
- Making a link starts core's Vite server, as `rotate-root` does, and signs with the root. The command takes several seconds.
- The link stays in the terminal's history. It is worth nothing once it was used, or after 24 hours.

**Blindspots & missed edge cases**
- A device creates the passkey before core has stored it. When core refuses it, or cannot write, the device keeps one that signs nobody in. Trying again on the same device replaces it, because it belongs to the same user handle.
- The form and core check a name with the same function. A browser that still runs the page of an older version gets the answer of core, after its device has made the passkey.
- `genoa passkey-link` with the development config makes a link for the development instance. The address in the link shows which one it is.
- The page answers anybody who asks, and each request with a token of the right form reads the document and the mark. A token of another form is refused before anything is read.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

### Core, the service (`packages/core/src/lib/script/passkeys/`)

- `relyingParty.server.ts` gets `relyingParty`, `userHandleOf` and `isFromForeignFrame` out of `assertion.server.ts`, which uses them from there.
- `people.server.ts` gets out of `provider.server.ts` what tells whether a person is known and under which email:

```ts
type KnownPerson = { subject: string, email: string, declared: boolean }
/** PASSKEYS.KEY-4. `undefined` for somebody who is not known. Rejects with `passkeys/unavailable: <reason>` when that cannot be told. */
async function knownPerson (document: PasskeyDocument, subject: string): Promise<KnownPerson | undefined>
```

The provider keeps its own error: `authentication/passkeys-unavailable: <reason>`, with the reason alone.

- `links.ts`, without I/O:

```ts
const LINK_LIFETIME_MS = 86_400_000
/** 43 characters of base64url: what 32 bytes give. */
const isToken = (value: unknown): value is string
const tokenHashOf = (token: string): string
/** PASSKEYS.KEY-8: base64url of the SHA-256 of `genoacms.passkeySetup.v1:<token>`. */
const setupChallengeOf = (token: string): string
/** The subject whose link it is and has not expired at `now`. */
function holderOfLink (document: PasskeyDocument, tokenHash: string, now: number): string | undefined
```

- `links.server.ts`:

```ts
/** What the CLI shows before it asks. Rejects as `createSetupLink` does. */
async function describePerson (subject: string): Promise<KnownPerson>
/** PASSKEYS.KEY-7. Gives the address. `email` is stored for a declared person, and ignored for any other. */
async function createSetupLink (subject: string, email?: string): Promise<string>
```

Both reject with `passkeys/not-configured`, `passkeys/unknown-person: <subject>`, `passkeys/unavailable: <reason>`, or as `readPasskeys` does.

- `attestation.server.ts`, which with `assertion.server.ts` is all that imports the library:

```ts
/** PASSKEYS.KEY-9, 3 and 4. `undefined` whatever is wrong with the answer. Never rejects. */
async function createdPasskey (answer: unknown, challenge: string): Promise<{ id: string, publicKey: string } | undefined>
```

- `setup.server.ts`, which never rejects:

```ts
type SetupPage =
  | { kind: 'open', person: string, options: PublicKeyCredentialCreationOptionsJSON }
  | { kind: 'invalid-link' }
  | { kind: 'unavailable' }
type SetupRefusal = 'invalid-link' | 'invalid-name' | 'not-accepted' | 'unavailable'

/** PASSKEYS.KEY-8 */
async function openSetup (token: unknown): Promise<SetupPage>
/** PASSKEYS.KEY-9, ACTIVITY.RECORD-1. `undefined` when the passkey was added. */
async function addPasskey (submitted: { token: unknown, name: unknown, credential: unknown }, address: string): Promise<SetupRefusal | undefined>
```

`addPasskey` checks the answer against the document as read, and the change itself checks again that the link is there,
that it has not expired and that no passkey has the `id`. A failure is logged as
`[genoacms:passkeys] the setup page failed: <message>`, without the token, the name or the answer. A failed entry of `passkey.add` has the error `passkeys/<refusal>`.

- `store.server.ts` gets `resetPasskeys(): Promise<void>` (PASSKEYS.KEY-14) and `resetPasskeysUnder(key: SigningKey): Promise<void>` (PASSKEYS.KEY-15).

### Core, the page (`packages/core/src/routes/passkey/`)

- `+page.server.ts`: `load` answers 404 without `host.passkeys`, and so do the actions `open` (member `token`) and `add` (members `token`, `name`, `credential`, the last as JSON text). `open` answers 200 with the `SetupPage` as its data. `add` parses `credential`, and answers 303 to `/login?provider=passkey`, or `fail(400, { reason })`.
- `+page.svelte` and its components show the cases of PASSKEYS.KEY-8 and PASSKEYS.KEY-9, laid out as the login page. The texts are in `messages.ts`. `Create passkey` is disabled while the browser asks and while the answer is submitted.
- Without JavaScript the page shows only its message. `Checking the link…` therefore appears once the script runs, in an element with the role `status`.
- `src/lib/script/passkeys/deviceName.ts`, new, holds the rule of a name for the form and for core. The form gives the problem `invalid-name` before it calls `createPasskey`, and submits nothing:

```ts
/** PASSKEYS.KEY-1. The name without the whitespace at its ends, or `undefined` when it breaks its rule. */
const deviceNameOf = (name: unknown): string | undefined
```

- `src/lib/script/auth/webauthn.ts` gets:

```ts
type CreatedAnswer = { outcome: 'answered', credential: unknown } | { outcome: 'unsupported' } | { outcome: 'already-there' } | { outcome: 'not-created' }
const canCreatePasskey = (): boolean
/** Asks the browser to create a passkey (PASSKEYS.KEY-8, PASSKEYS.KEY-9). Never rejects. */
async function createPasskey (options: PublicKeyCredentialCreationOptionsJSON): Promise<CreatedAnswer>
```

### Root rotation

- `rotateRootKey` calls `resetPasskeysUnder` after the policy when `host.passkeys` is there. Its result gets `passkeys: 'none' | 'reset' | 'failed'`. A failure is logged, and the rotation goes on.
- `scripts/rotate-root.ts` prints for `reset` that new links are made with `genoa passkey-link`, and for `failed` that `genoa passkey-reset` has to be run.

### CLI (`packages/cli`)

- `runCoreScript(coreDir, script, env, use)` awaits an optional `use(module)` with the loaded module before the server closes.
- `packages/core/scripts/passkeys.ts` exports `describePerson`, `createSetupLink` and `resetPasskeys`, and does nothing when it is loaded.
- `src/passkeyLink.js` and `src/passkeyReset.js` are the commands. Both load the config first, for `passkeys/not-configured`.
- `src/terminal.js` gets `inTerminal` out of `index.js`, which uses it from there. `src/passkeys.js` holds what both commands share.


```js
{ name: 'passkey-link', summary: 'Make a setup link for a person who signs in with a passkey', usage: 'genoa passkey-link [subject] [--config <file>] [--mode <mode>]', flags: ['config', 'mode'], mode: 'development', examples: ['genoa passkey-link filip --config genoa.config/production.ts'] }
{ name: 'passkey-reset', summary: 'End every passkey and start again (asks to confirm)', usage: 'genoa passkey-reset [--config <file>] [--mode <mode>]', flags: ['config', 'mode'], mode: 'development', examples: ['genoa passkey-reset --config genoa.config/production.ts'] }
```

| Text | Where |
| :-- | :-- |
| `cli/missing-subject` and the usage of the command, as CLI.COMMAND-17 joins them | `passkey-link` without a subject, not in a terminal |
| `Whose setup link? (the subject, without passkey:)` | the question for the subject |
| `Which email should GenoaCMS show for <subject>?` | the question for the email |
| `Resetting the passkeys will end:` and the lines `  - every passkey`, `  - every open setup link`, `  - every session signed in with a passkey` | the warning of `passkey-reset` |
| `Reset the passkeys?` | its question |
| `The passkeys are reset. Make new setup links with genoa passkey-link.` | after it |
| `  - end every passkey, setup link and session signed in with a passkey` | the added line of `rotate-root` |

### Cases

`setup.server.test.ts` breaks an answer in each of these ways, one at a time:

- the type `webauthn.get`;
- the challenge of another token;
- the origin with another port, scheme and subdomain, and `crossOrigin: true`;
- the hash of another domain;
- no flag for presence, and no flag for a checked user;
- an algorithm that was not offered (ES384);
- an `id` that is in the document, at the same person and at another.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/core/src/lib/script/passkeys/relyingParty.server.ts`, `people.server.ts`, `links.ts`, `links.server.ts`, `attestation.server.ts`, `setup.server.ts`, `assertion.server.ts`, `provider.server.ts`, `store.server.ts` | The service |
| `packages/core/src/lib/script/passkeys/deviceName.ts`, `creation.server.ts`, `packages/core/src/lib/components/passkey/PasskeyForm.svelte` | The amendment: the rule of a name, used by the form and by core |
| `packages/core/src/lib/script/auth/webauthn.ts` | `createPasskey` |
| `packages/core/src/routes/passkey/` | The page |
| `packages/core/src/lib/script/signing/rootRotation.server.ts`, `packages/core/scripts/rotate-root.ts`, `packages/core/scripts/passkeys.ts` | Rotation, and what the CLI calls |
| `packages/cli/src/commands.js`, `index.js`, `terminal.js`, `vite.js`, `passkeys.js`, `passkeyLink.js`, `passkeyReset.js`, `rotateRoot.js`, `roles.js` | The commands |
| `packages/cli/src/commands.test.js`, `main.test.js` | The existing tests of CLI.COMMAND-2 and CLI.COMMAND-14 to CLI.COMMAND-18 list every command. The two new ones, `passkey-link` and `passkey-reset`, are added to the lists after `rotate-root` |
| `packages/core/genoa.config/e2e.ts`, `packages/core/e2e/cli.ts`, `packages/core/e2e/authenticator.ts`, `packages/core/e2e/passkeys.test.ts` | The end-to-end run |
| `packages/core/src/lib/script/testing/softwarePasskey.ts` | It can create a passkey too |
| The test files below | The tests below |
| `packages/docs/src/routes/guide/passkeys/+page.md`, the navigation, `guide/cli/`, `guide/storage-layout/`, `guide/signing-keys/`, `guide/config/services/`, `reference/config/`, `packages/cli/README.md` | How people use it |
| `.changeset/passkey-setup.md` | A minor version of `core` and `cli` |

`.changeset/stored-passkeys.md` loses its sentence that nobody can add a passkey yet.

## Tests

`softwarePasskey()` gets `created(asked, changed?)`, which gives a `RegistrationResponseJSON` with the attestation `none`, and
takes the same `ChangedAnswer` as `answer`.

### `packages/core/src/lib/script/passkeys/links.server.test.ts` (unit)

Memory storage and memory secrets, as `store.server.test.ts` uses them.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-7: a setup link holds a token of 32 bytes, and only its hash is stored` | A stored account | `createSetupLink` | `<origin>/passkey#<token>`. The document has the SHA-256 of the token and an expiry 24 hours later, and neither the document nor the console has the token |
| `PASSKEYS.KEY-7: a new link replaces the open one and leaves the passkeys` | A person with a passkey and a link | `createSetupLink` | Another token, one link, the same passkeys |
| `PASSKEYS.KEY-7: only a known person gets a link` | A subject without an account | `createSetupLink`, `describePerson` | Both reject with `passkeys/unknown-person: <subject>`, and nothing is written |
| `PASSKEYS.KEY-7, PASSKEYS.KEY-4: while the accounts cannot be read, only a declared person gets a link` | Storage that fails for `roles.json` | `createSetupLink` for a declared and a stored person | The first resolves. The second rejects with `passkeys/unavailable: ` |
| `PASSKEYS.KEY-7, CLI.COMMAND-23: the email is stored for a declared person, and only for one` | A declared and a stored person, and an email for each | `createSetupLink`, and for the declared one again without an email | Stored for the first and kept by the second link. Never stored for the other |
| `PASSKEYS.KEY-7, PASSKEYS.KEY-3: a damaged document is told at once` | A document that is not JSON | `describePerson`, `createSetupLink` | Both reject with `passkeys/damaged: `, and nothing is written |
| `PASSKEYS.KEY-7: without the stanza there are no links` | No `host.passkeys` | `createSetupLink`, `describePerson` | `passkeys/not-configured` |

### `packages/core/src/lib/script/passkeys/setup.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-8: a valid link opens with the options of a new passkey` | A person with a passkey and an open link | `openSetup` | `open`, the email, and options equal to those of PASSKEYS.KEY-8, the passkey among `excludeCredentials` |
| `PASSKEYS.KEY-8: without an email the page names the subject` | A declared person without one | `openSetup` | The subject, in `person` and `options.user` |
| `PASSKEYS.KEY-8: opening a link changes nothing, however often` | An open link | `openSetup`, twice | The same answer. No write |
| `PASSKEYS.KEY-8: a link that is not valid is told so and no more: $name` | An unknown token, an expired link, a replaced one, a person who is not known any more | `openSetup` | Equal to `{ kind: 'invalid-link' }` |
| `PASSKEYS.KEY-7, PASSKEYS.KEY-8: a link expires at the moment that is stored for it` | A clock that stands, and a link that expires at that moment, then 1 ms later | `openSetup` | `invalid-link`, then `open` |
| `PASSKEYS.KEY-8: a token of another form is refused before anything is read: $name` | None, a file, an empty one, 42 and 44 characters, padding | `openSetup` | `invalid-link`, and no object was read |
| `PASSKEYS.KEY-8, PASSKEYS.KEY-3: while the passkeys or the accounts cannot be read, the page says unavailable: $name` | A damaged document, storage that fails, a stored person while `roles.json` fails | `openSetup`, `addPasskey` | `unavailable`, and a logged line without the token |
| `PASSKEYS.KEY-9, ACTIVITY.RECORD-1, ACTIVITY.RECORD-6: setting up adds the passkey, uses up the link and is recorded` | An open link and the answer of a new passkey | `addPasskey` with a name between spaces | `undefined`. One write: the passkey with its name trimmed, no link. An entry `passkey.add`, `succeeded`, by the person at the address |
| `PASSKEYS.KEY-9, PASSKEYS.KEY-5: whoever set up a passkey signs in with it: $algorithm` | Each of the three algorithms | `addPasskey`, then `respond` of the provider | The identity of the person |
| `PASSKEYS.KEY-9: of two submissions of one link one succeeds` | One link, two passkeys | `addPasskey` twice at once | One `undefined`, one `invalid-link`, one passkey stored. One entry `passkey.add`, `succeeded`, and no other |
| `PASSKEYS.KEY-9: of two people who submit the same passkey at once one succeeds` | Two people with a link each, one passkey `id` in both answers | `addPasskey` for both at once | One `undefined`, one `not-accepted`. The other link stays |
| `PASSKEYS.KEY-9: an answer that breaks one condition is not accepted: $name` | Each case of `Cases` | `addPasskey` | `not-accepted`, the document unchanged, an entry `passkey.add`, `failed`, with `passkeys/not-accepted` |
| `PASSKEYS.KEY-9: whatever the browser's answer holds, it is refused without an error` | Any JSON value (`fast-check`) | `addPasskey` | `not-accepted` |
| `PASSKEYS.KEY-9: a name that breaks its rule is refused, and the link stays: $name` | An empty one, only spaces, 65 characters, a line break, a file | `addPasskey` | `invalid-name`, the document unchanged |
| `PASSKEYS.KEY-9: the name is checked before the answer, and its refusal is recorded` | An open link, a name that breaks its rule and an answer that is not accepted | `addPasskey` | `invalid-name`. An entry `passkey.add`, `failed`, with `passkeys/invalid-name` |
| `PASSKEYS.KEY-9, PASSKEYS.KEY-2: a passkey that cannot be stored is told as unavailable, and the link stays: $name` | Storage that refuses the write of `passkeys.json`, and a document that changes during every attempt | `addPasskey` | `unavailable`, nothing of it stored, an entry `failed` with `passkeys/unavailable`. The link still opens |
| `PASSKEYS.KEY-9, ACTIVITY.RECORD-1: a link that is not valid adds nothing and is not recorded` | An expired link and a right answer | `addPasskey` | `invalid-link`, no write, no entry |

### `packages/core/src/lib/script/passkeys/reset.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-14: a reset replaces whatever is stored by a document with nobody: $name` | A sound document, a damaged one, one below the mark, one that is missing, one signed by another root, a mark of another form | `resetPasskeys` | A root-signed document without people, `endedAt` 10 seconds ahead, `sequence` as PASSKEYS.KEY-14 counts it, and the mark equal to it. It reads without an error |
| `PASSKEYS.KEY-14: a reset fails when the mark cannot be written, and running it again repairs it` | A secrets store that refuses one write | `resetPasskeys`, twice | It rejects. Then it resolves, and the document reads |
| `PASSKEYS.KEY-14, PASSKEYS.KEY-6: a reset ends the sessions that were signed in with a passkey` | A session that began before | `resetPasskeys`, then `renewedIdentity` | `null` |
| `PASSKEYS.KEY-14, PASSKEYS.KEY-2: a reset that loses to a change is tried again` | Another change during the first two attempts | `resetPasskeys` | It resolves, its sequence above the other's |
| `PASSKEYS.KEY-14, PASSKEYS.KEY-2: a reset that loses three times fails` | Another change during every attempt | `resetPasskeys` | It rejects with `passkeys/busy` after 3 attempts |

### `packages/core/src/lib/script/bootstrap.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-15, SIGNING.POLICY-4: rotating the root replaces the passkey document, signed by the new root` | An instance with passkeys | `rotateRootKey` | An unconditional write of a document without people, signed by the new root. `sequence` is 1 above the old mark and equal to the new one, `endedAt` 10 seconds ahead. `passkeys: 'reset'` |
| `PASSKEYS.KEY-15: a rotation replaces the document whatever the mark holds` | A mark that is not a number | `rotateRootKey` | `sequence` 1, the mark `1`, `passkeys: 'reset'` |
| `PASSKEYS.KEY-15: a reset that fails does not fail the rotation` | Storage that refuses `passkeys.json` | `rotateRootKey` | It resolves with the public key and `passkeys: 'failed'` |
| `PASSKEYS.KEY-15: without the stanza a rotation leaves the passkeys alone` | No `host.passkeys` | `rotateRootKey` | No `passkeys.json`, `passkeys: 'none'` |

### `packages/core/src/routes/passkey/page.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-8, PASSKEYS.KEY-9: without passkeys in the config the address does not exist` | No `host.passkeys` | `load`, `open`, `add` | 404 each |
| `PASSKEYS.KEY-9: a passkey that was added leads to the login page, and opens no session` | A link and a right answer | `add` | 303 to `/login?provider=passkey`, no cookie set |
| `PASSKEYS.KEY-9: a refusal answers 400 with its reason` | A credential that is broken JSON | `add` | 400, `not-accepted` |

### `packages/core/src/lib/script/auth/webauthn.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-9: the browser creates a passkey, and its answer is JSON` | Chromium's virtual authenticator | `createPasskey` | `answered`, a `clientDataJSON` that names the `challenge`, and the same value after JSON |
| `PASSKEYS.KEY-9: a device that holds one of the person's passkeys is told apart` | The same, with that passkey in `excludeCredentials` | `createPasskey` | `already-there` |
| `PASSKEYS.KEY-8: a browser that cannot create one is told apart: $name` | Each function missing in turn | `canCreatePasskey`, `createPasskey` | `false`, `unsupported` |
| `PASSKEYS.KEY-9: when the browser gives no answer, no passkey was created: $name` | A `create` that rejects, one that answers `null` | `createPasskey` | `not-created` |

### `packages/core/src/routes/passkey/passkey.browser.test.ts` (unit)

`navigator.credentials.create` and the server's answers are replaced.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-8: the page sends the token of the address and shows whose account it is` | An address with a token | The page is shown | One `open` with the token, then the email, the field and `Create passkey` |
| `PASSKEYS.KEY-8: a link that is not valid, or passkeys that are unavailable, offer nothing: $name` | Each answer, and an address without a token | The page is shown | The message of PASSKEYS.KEY-8, no field, no button |
| `PASSKEYS.KEY-8: a browser that cannot create a passkey is told so` | A browser without `parseCreationOptionsFromJSON` | The page is shown | The message, no button |
| `PASSKEYS.KEY-8: another token in the address starts the page again` | The message of a link that is not valid | The part behind `#` changes | A second `open` with the new token, and the form |
| `PASSKEYS.KEY-9: the button creates the passkey and submits it with its name` | An open link | A name, then the button | `create` got the options. `add` got the token, the name and the answer as JSON |
| `PASSKEYS.KEY-9: without an answer nothing is submitted, and the page says why: $name` | A `create` that rejects with `NotAllowedError`, then one with `InvalidStateError` | The button | The message of PASSKEYS.KEY-9, no `add`, the name still there, the button works |
| `PASSKEYS.KEY-8: the page says that it checks the link until core answers` | An `open` that has not answered | The page is shown, then `open` answers | `Checking the link…` in an element with the role `status`, then the form without that text |
| `PASSKEYS.KEY-9: a name that breaks its rule never reaches the device: $name` | A name of spaces, one of 65 characters and one with a line separator | The button, then again with 64 characters between spaces | The message, no `create`, no `add`, and the name still there. Then the passkey is created and submitted |
| `PASSKEYS.KEY-9: a refusal is shown and the person can try again: $name` | Each `SetupRefusal` | The button | Its message. The name stays. Only `invalid-link` takes the form away |

### `packages/core/src/routes/passkey/withoutJavaScript.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-8: without JavaScript the page does not say that it checks the link` | The page rendered on the server | It is read | No `Checking the link…` |
| `PASSKEYS.KEY-8: without JavaScript the page says that it needs it` | The page | It is rendered on the server | A `noscript` with `Setting up a passkey needs JavaScript` |

### `packages/cli/src/passkeyLink.test.js` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CLI.COMMAND-23: prints the link as the last line, and the only one outside a terminal` | A subject, in a terminal and not | The command | The last line of standard output is the link. Not in a terminal there is no other |
| `CLI.COMMAND-23: asks for the subject only in a terminal` | No subject | The command | The question. Not in a terminal `cli/missing-subject` with the usage, and the config is not loaded |
| `CLI.COMMAND-23: asks for the email of a declared person, offering the stored one` | A declared person with an email, a declared one without, a stored one, in a terminal | The command | The question with the email, then an empty one, then none. The answer reaches `createSetupLink` |
| `CLI.COMMAND-23: outside a terminal the email stays as it is` | A declared person | The command | `createSetupLink` gets the subject alone |
| `CLI.COMMAND-23: a cancelled question changes nothing` | Each question cancelled | The command | `Cancelled. Nothing was changed.`, `createSetupLink` never called |
| `CLI.COMMAND-23: without passkeys in the config it fails before it asks` | A config without the stanza | The command | `passkeys/not-configured`, core's script not run |

### `packages/cli/src/passkeyReset.test.js` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CLI.COMMAND-24: warns, asks with No as the default, and resets when confirmed` | A config with the stanza | The command, confirmed | The warning names passkeys, setup links and sessions. `resetPasskeys` called once, and the text about `genoa passkey-link` |
| `CLI.COMMAND-24: changes nothing when declined or cancelled` | Each answer | The command | `Cancelled. Nothing was changed.`, core's script not run |
| `CLI.COMMAND-24: without passkeys in the config it fails before it asks` | A config without the stanza | The command | `passkeys/not-configured`, no question |

### `packages/cli/src/commands.test.js` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CLI.COMMAND-2: the passkey commands run in development by default` | The commands | Their `mode` | `development` for both |

### `packages/cli/src/vite.test.js` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CLI.COMMAND-5: a script's module is used before the server closes` | A module and a `use` | `runCoreScript` | `use` got the module, the server closed after it, also when `use` rejects |

### `packages/cli/src/rotateRoot.test.js` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CLI.COMMAND-9: the warning names the passkeys when the config has them or cannot be loaded` | Three configs | The command | The line for the first two, and none for a config without them |

### `packages/cli/src/roles.test.js` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CLI.COMMAND-11: an assignment offers passkey after the providers of the config` | A config with the stanza and one without | Composing an assignment | Offered last, then not offered |

### `packages/core/e2e/passkeys.test.ts` (e2e)

The server of `genoa.config/e2e.ts`, with `passkeys: { origin }` and the declared person `passkey:e2e-ida`. The CLI runs as a
process of its own on the same instance. Chromium has a virtual authenticator.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.J-1a, CLI.COMMAND-23, PASSKEYS.KEY-7: the operator makes a setup link for a declared person` | A running instance | `genoa passkey-link e2e-ida` | Exit 0, and standard output is one line: a link of the instance's origin |
| `CONTRACT.SIGNIN-12, PASSKEYS.KEY-8: the setup page is served without a session` | No cookie | `/passkey` | 200 |
| `PASSKEYS.J-2a, PASSKEYS.KEY-8, PASSKEYS.KEY-9: a person sets up a passkey from the link` | The link | They open it, give a name and create a passkey | The page names the account. Then the login page, with the passkey entry open |
| `CONTRACT.J-1i, CONTRACT.SIGNIN-18, PASSKEYS.KEY-4, PASSKEYS.KEY-5: a person signs in with the passkey` | That device | `Sign in with a passkey` | The dashboard, and a session of `passkey` for `e2e-ida` |
| `CONTRACT.J-2a, PASSKEYS.KEY-6: a session signed in with a passkey is renewed` | That session with an expired access token | The next request | Signed in |
| `PASSKEYS.J-2b, PASSKEYS.KEY-8: a used link is no longer valid` | The first link | It is opened again | The message, and no button |
| `PASSKEYS.KEY-3: while the document is damaged nobody signs in and nobody is signed out` | The stored document replaced by other text | A sign-in with the passkey, and a renewal | `sign-in-unavailable`, then a failed request that keeps the cookie |
| `PASSKEYS.J-5a, PASSKEYS.KEY-14: after a reset the old passkey is refused and a new link works` | The damaged document | The reset through core's script, then a new link and a new passkey | The old session ends, and the person signs in |

## Steps

1. The tests above and the software authenticator, marked `it.fails`.
2. The service, the page, the rotation, the CLI, the e2e config. Remove the markers. No assertion changes.
3. The documentation pages and the changesets.
4. The Neon check, then the end-to-end run, which needs the user's word.
5. Make the architecture documents current.

**Amendment of 2026-12-24.** The tests of its rows, then `deviceName.ts`, the form and the page, then the documents.

## Verification

| Command | Expected |
| :-- | :-- |
| `pnpm --filter @genoacms/core exec vitest run --project node src/lib/script/passkeys src/lib/script/auth src/lib/script/bootstrap.test.ts src/routes/passkey` | Every test passes |
| `pnpm --filter @genoacms/core exec vitest run --project browser` | Every test passes |
| `pnpm --filter @genoacms/cli exec vitest run src` | Every test passes |
| `pnpm --filter @genoacms/core run check && pnpm run lint && pnpm --filter @genoacms/core run build` | Passes |
| `GENOACMS_TEST_GCP=1 pnpm --filter @genoacms/core exec vitest run --mode e2e e2e/passkeys.test.ts e2e/signIn.test.ts` | Every test passes |
| `node docs/tools/check-docs.mjs docs` | 0 errors |

A falsification audit covers PASSKEYS.KEY-7 to PASSKEYS.KEY-9, PASSKEYS.KEY-14, PASSKEYS.KEY-15, CLI.COMMAND-23 and CLI.COMMAND-24, and removes each step of PASSKEYS.J-1a, PASSKEYS.J-2a and CONTRACT.J-1i, before the RFC is `implemented`.
