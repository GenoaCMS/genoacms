---
type: rfc
number: 89
title: Faster passkeys, added on the spot
status: auditing
commits: [453a3112, bebe8076]
audit: []
depends: [87, 88]
architecture: [architecture/passkeys.md, architecture/signing.md, architecture/activity.md]
changes: [PASSKEYS.KEY-1 breaking, PASSKEYS.KEY-3 breaking, PASSKEYS.KEY-8 compatible, PASSKEYS.KEY-9 compatible, PASSKEYS.KEY-10 compatible, PASSKEYS.KEY-12 breaking, PASSKEYS.KEY-14 compatible, PASSKEYS.KEY-15 compatible, SIGNING.ENVELOPE-3 breaking, SIGNING.ENVELOPE-6 compatible, ACTIVITY.RECORD-1 compatible, ACTIVITY.RECORD-6 compatible]
commit-subject: "feat: add a passkey on the spot, and sign passkeys with a key of their own (RFC-0089)"
---

# RFC-0089: Faster passkeys, added on the spot

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

The first try on the live CMS showed two problems. Every change of the passkeys took 8 to 9 seconds without a sign of
life, and somebody who was signed in still got a link to add a passkey with. Now a change signs with a fast
key of its own, `Add` creates the passkey right there, and the buttons say that core is working.

```text
Configuration › My passkeys

Laptop      added 2026-12-24   [Remove]
YubiKey     added 2026-12-24   [Remove]

Name of this device  [ Phone            ]
[ Add ]                     while core works:  [ Saving the passkey… ]
```

## Specification

### Where the changes are

Green is new, amber is changed, red goes away, and the rest stays as it is.

```mermaid
flowchart LR
  person[A person]
  newcomer[Somebody without a way in]
  subgraph core [GenoaCMS core]
    own["My passkeys<br/>PASSKEYS.KEY-12"]
    page["Setup page<br/>PASSKEYS.KEY-8, PASSKEYS.KEY-9"]
    iam["Roles and access<br/>PASSKEYS.KEY-10"]
    links["Setup links<br/>PASSKEYS.KEY-7"]
    ownlink["A link for oneself"]
    store["Passkey document<br/>PASSKEYS.KEY-1, PASSKEYS.KEY-2"]
    key["Passkey key<br/>PASSKEYS.KEY-1"]
    root["Root seed<br/>SIGNING.ENVELOPE-3"]
  end
  person --> own
  newcomer --> page
  own --> ownlink --> links
  own -->|adds on the spot| store
  iam --> links --> store
  page --> store
  store -->|signed with| key
  key -->|computed from| root
  classDef new stroke:#1a7f37,stroke-width:3px
  classDef changed stroke:#9a6700,stroke-width:3px
  classDef removed stroke:#cf222e,stroke-width:3px,stroke-dasharray:4
  class key new
  class own,page,iam,store changed
  class ownlink removed
```

### Decisions

`passkeys.md` PASSKEYS.U-1, PASSKEYS.U-9, PASSKEYS.D-2 and PASSKEYS.D-6 hold the decisions with their reasons. These belong to this change alone.

| Decision | Reason | Cost |
| :-- | :-- | :-- |
| A document signed by the root is damaged from now on, and nothing converts it | No release has passkeys. One instance is live, and gets `genoa passkey-reset` and a new link | Its one passkey is set up again |
| Secret Manager stays as it is | Saving the mark is most of what is left, about 2 seconds. Which call takes them is not known yet, and leaving out the clean-up would change `adapter-gcp/secrets.md` GCP.SECRETS-8 for everybody | A change still takes about 3 seconds, by estimate. It is measured after the deployment |
| The root keeps signing with core's library | Node's own implementation is five times faster, but only the policy and key rotation would gain | They take as long as before |

### `architecture/passkeys.md`

| Statement | Change |
| :-- | :-- |
| PASSKEYS.KEY-1 | The passkey key signs the document, as below |
| PASSKEYS.KEY-3, PASSKEYS.KEY-14 | Signed as PASSKEYS.KEY-1 says, where they said by the root |
| PASSKEYS.KEY-8 | A browser that cannot create a passkey is told `This browser cannot set up a passkey. Use another browser` |
| PASSKEYS.KEY-9 | From the press until core has answered, the button cannot be pressed again. While core works it says `Saving the passkey…` |
| PASSKEYS.KEY-10 | While the link is made, the button cannot be pressed again and says `Creating the link…` |
| PASSKEYS.KEY-15 | The new document is signed as PASSKEYS.KEY-1 says under the new root |

#### PASSKEYS.KEY-1 · The passkey document

The document is signed with the **passkey key**, an ML-DSA-65 key pair. Its seed is the 32 bytes of HKDF-SHA256 over
the root seed, without a salt and with `genoacms:passkey-document:v1` as its info. That key signs nothing else, and is
neither stored nor listed in the key manifest. Core verifies the document with it alone. The payload stays as it is.

#### PASSKEYS.KEY-12 · My passkeys

The list, who sees it and `Remove` stay. `Add` no longer makes a link. It stands beside the field `Name of this device`.

In a session that PASSKEYS.KEY-13 allows, the page is served with the options of PASSKEYS.KEY-8 for this person, with another
challenge: base64url of the HMAC-SHA256 over the UTF-8 bytes of the session's identifier. Its key is the 32 bytes of
HKDF-SHA256 over the root seed, without a salt and with `genoacms:passkey-add:v1` as its info.

`Add` asks the browser as PASSKEYS.KEY-8 does, and submits the name and the answer. The passkey is added in one change when 2 to 5 of
PASSKEYS.KEY-9 hold, with the challenge of the request's own session, and when PASSKEYS.KEY-13 does, which is checked first. The person stays signed in, an
open setup link stays, and the list shows the new passkey. In every other case nothing changes, and the page
says what PASSKEYS.KEY-9 says of it, or offers `Sign in again` (PASSKEYS.KEY-13). In a browser that cannot create a passkey, it says so (PASSKEYS.KEY-8) in place of
`Add`.

While core works on either, neither can be pressed again. `Add` says `Saving the passkey…` and `Remove` says `Removing…`.

### The other documents

| Statement | Change |
| :-- | :-- |
| `signing.md` SIGNING.ENVELOPE-3 | The root signs the key manifest and the policy alone. The passkey document has a key of its own |
| `signing.md` SIGNING.ENVELOPE-6 | The key of the passkey document counts as registered with ML-DSA-65 |
| `activity.md` ACTIVITY.RECORD-1 | `passkey.add` also for one's own passkey. `passkey.link` only for PASSKEYS.KEY-10 |
| `activity.md` ACTIVITY.RECORD-6 | A failed `passkey.add` from `My passkeys` is recorded too, whenever the record of its session could be read |

### Scenarios

**PASSKEYS.J-4a. A person adds another device.** PASSKEYS.KEY-12, PASSKEYS.KEY-13. The marked steps are new. They replace a setup link that the
person had to open.

```mermaid
sequenceDiagram
  actor U as User
  participant B as Browser
  participant C as Core
  U->>B: My passkeys
  B->>C: the page, with the session
  C->>C: did the session begin in the last 10 minutes? (PASSKEYS.KEY-13)
  rect rgba(26, 127, 55, 0.15)
  C-->>B: the passkeys, and the options of a new one (PASSKEYS.KEY-12)
  U->>B: a name for the device, Add
  B->>U: ask for a security key, a phone, a fingerprint or a PIN
  U-->>B: confirmed
  B->>C: the name and the new public key (PASSKEYS.KEY-12)
  C->>C: is the session still a recent one? (PASSKEYS.KEY-13)
  C-->>U: the list with the new passkey
  end
```

## Non-goals

- Fewer calls to Secret Manager, and faster signing by the root.
- A passkey key that is stored and rotated on its own (PASSKEYS.D-2).
- Progress on buttons outside the passkey pages and `Create setup link`.

## Critique

**Pros**
- A change no longer waits for the root's signature, which took 5 to 6 of its 8 to 9 seconds, by inference (PASSKEYS.S-3).
- Adding takes one change of the document in place of two, and no second page.
- No new secret, no stored state and no new screen.

**Cons & trade-offs**
- If ML-DSA is ever broken, whoever can write to the bucket can forge the passkeys. They could forge sessions and accounts already.
- A passkey key that leaked alone is replaced only by rotating the root, and with it every site that uses the SDK.
- Somebody whose only passkey is built into one computer needs a manager or the CLI to add a second computer, unless they have a phone or a security key.

**Blindspots & missed edge cases**
- Between the deployment and the reset, nobody signs in with a passkey on an instance that has a document signed by the root. Other providers work.
- A CLI older than the deployed CMS writes a document that the CMS finds damaged. Both come from one project, so this takes a mistake.
- A page left open past the 10 minutes still shows `Add`. Its person is asked to confirm by the browser, and only then to sign in again. The new passkey is then on the device but not in the CMS, and has to be deleted there by hand.
- The same happens after any refusal that follows the browser's answer, on the setup page too.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

### Keys (`packages/core/src/lib/script/signing/`, `passkeys/`)

- `derivedKeys.ts`: `derivePasskeyDocumentSeed(rootSeed)` and `derivePasskeyAddKey(rootSeed)`, beside `deriveSessionKey` and by the same function, with the two labels above.
- `rootKey.server.ts`: `RootKey` holds both results, as it holds `sessionKey`. `getPasskeyDocumentSeed()` and `getPasskeyAddKey()` give them. The root seed stays in this module.
- `passkeys/key.server.ts` is new:

```ts
type PasskeyKey = SigningKey & { publicKey: Uint8Array }      // alg is ML-DSA-65

function passkeyKeyOf (documentSeed: Uint8Array): PasskeyKey
/** PASSKEYS.KEY-1. Computed at the first use and kept for the life of the process. */
async function getPasskeyKey (): Promise<PasskeyKey>
/** PASSKEYS.KEY-12 */
async function addChallengeOf (sessionId: string): Promise<string>
```

- `passkeys/store.server.ts` signs with `getPasskeyKey()` and calls `verify` with its `alg` and `publicKey`. The reason for a document that does not verify keeps its form, `signature: <reason>`.
- `signing/rootRotation.server.ts` calls `resetPasskeysUnder(passkeyKeyOf(derivePasskeyDocumentSeed(seed)))` with the **new** seed. `getPasskeyKey()` would give the old key, because `loadRootKey` keeps the old root for the life of the process.

### Sessions (`auth/auth.server.ts`)

`sessionBeganAt` becomes

```ts
interface OwnSession { id: string, beganAt: number }
/** PASSKEYS.KEY-13. `undefined` when its record is gone, is not that of `user`, or when the cookie does not hold its refresh token. */
async function ownSession (cookies: Cookies, user: { sub: string, provider: string }): Promise<OwnSession | undefined>
```

with the same checks. The identifier is given only when all of them hold.

### Passkeys (`passkeys/`)

- `creation.server.ts` is new and takes from `setup.server.ts` what both ways of adding share:
  - the options, for a subject, the name shown, the passkeys held and a challenge;
  - the check of the name, and of the answer against a challenge;
  - whether an id is taken, and putting a passkey into the document. That keeps an open link. The setup page removes its link itself (PASSKEYS.KEY-9).
- `own.server.ts`, where the page's three functions take `session: OwnSession | undefined`:

```ts
interface OwnPasskeys {
  passkeys: Array<{ id: string, name: string, addedAt: number }>
  recent: boolean
  options?: PublicKeyCredentialCreationOptionsJSON      // only when recent
}
type AddRefusal = Exclude<SetupRefusal, 'invalid-link'> | 'sign-in-again'

async function readOwnPasskeys (ctx: AuthContext, session: OwnSession | undefined): Promise<OwnPasskeys>
/** PASSKEYS.KEY-12, PASSKEYS.KEY-13. `undefined` when the passkey was added. */
async function addOwnPasskey (ctx: AuthContext, session: OwnSession | undefined, submitted: { name: unknown, credential: unknown }): Promise<AddRefusal | undefined>
async function removeOwnPasskey (ctx: AuthContext, session: OwnSession | undefined, id: string): Promise<void>
```

- The name shown is `ctx.email`, or the subject when it is empty. Nothing looks the account up again: the request has done that.
- `addOwnPasskey` first refuses a session that is missing or 10 minutes old, then checks the name, then the answer. Inside the change it decides PASSKEYS.KEY-13 again, now with the ends of the document, and the taken id. The document is read once.
- All of it runs in `recordChange` as `passkey.add`, which records a failure only when something throws. So every refusal is thrown inside, as `passkeys/<refusal>`, and caught outside. Anything else is recorded under its own code, logged and answered as `unavailable`.
- `createOwnSetupLink` and the parameter `permit` of `createSetupLink` go.

### Pages (`packages/core/src/`)

- `lib/components/passkey/` takes `Problem.svelte` and `messages.ts` from `routes/passkey/`.
- `PasskeyForm.svelte` is new there, taken out of `SetupForm.svelte`: the field, the browser's answer, the problem and the button.

```ts
interface Props {
  options: PublicKeyCredentialCreationOptionsJSON
  action: string
  button: string
  token?: string
  /** The parent is busy with something else. */
  disabled?: boolean
  onbusy?: (busy: boolean) => void
  /** Deals with core's answer, and gives the problem to show, or null. */
  onresult: (result: ActionResult) => Promise<SetupProblem | null>
}
```

- The form keeps the name after a problem and empties it after `null`. The setup page follows the redirect in `onresult`, and `My passkeys` reloads its data.
- The button is disabled from the press until the parent has dealt with the result, and says `Saving the passkey…` from the browser's answer on.
- `routes/(admin)/configuration/passkeys/+page.server.ts`: `add` takes the members `name` and `credential`, and gives nothing, or 400 with `{ reason }`. An answer that is no JSON is `not-accepted`.
- `AddPasskey.svelte` shows `PasskeyForm`, or the message for `unsupported`. It asks `canCreatePasskey()` in `onMount`, as the setup page does, because a server has no passkeys, and shows neither before. After `sign-in-again` it reloads the data too, and shows no problem.
- `Remove` and `Add` share one state of the page, so that neither can be pressed while core works on the other. Only the pressed button changes its text.
- `iam/+page.svelte`: the button `Create setup link` gets its state. Only that of the pressed card changes its text, and all are disabled. `SetupLink.svelte` loses `openHere`.

| Text | Where |
| :-- | :-- |
| `Saving the passkey…` | the button of both forms |
| `Removing…` | `Remove` of the passkey that is being removed |
| `Creating the link…` | `Create setup link` |
| `This browser cannot set up a passkey. Use another browser` | `unsupported`, on both pages |

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/core/src/lib/script/signing/derivedKeys.ts`, `rootKey.server.ts`, `rootRotation.server.ts`, `README.md` | The two derived keys, and the third way a document is verified |
| `packages/core/src/lib/script/passkeys/key.server.ts`, `creation.server.ts`, `store.server.ts`, `setup.server.ts`, `links.server.ts`, `own.server.ts` | The service |
| `packages/core/src/lib/script/passkeys/credentialOf.ts` | Reads the browser's answer from either form. It stands alone, so that a page does not load the library of PASSKEYS.D-7 with it |
| `packages/core/src/lib/script/auth/auth.server.ts` | `ownSession` |
| `packages/core/src/lib/components/passkey/`, `packages/core/src/routes/passkey/` | The shared form |
| `packages/core/src/routes/(admin)/configuration/passkeys/`, `SetupLink.svelte`, `iam/+page.svelte` | The pages |
| `packages/core/src/lib/script/testing/keyManifests.ts` | `passkeySigned(payload)`, and the passkey key of the test root, computed with Node's `hkdfSync` and not by the code under test |
| `packages/core/e2e/passkeyAccounts.test.ts`, `authenticator.ts` | The end-to-end run |
| The test files below | The tests below |
| In `packages/core/src/`: `lib/script/auth/passkeySignIn.server.test.ts`, `lib/script/passkeys/links.server.test.ts`, `setup.server.test.ts`, `provider.server.test.ts`, `routes/passkey/page.server.test.ts` | They sign the document with `passkeySigned`, as the test files below do |
| `packages/docs/src/routes/guide/passkeys/+page.md`, `packages/docs/src/routes/guide/storage-layout/+page.md` | How a device is added, and what signs the document |
| `.changeset/passkey-setup.md` | Nothing about links for oneself is in it, so it stays unless a sentence is wrong |

## Tests

### `packages/core/src/lib/script/signing/derivedKeys.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-1, PASSKEYS.KEY-12: the keys of the passkeys are what HKDF gives, each under its own label` | A root seed | Both functions | What Node's `hkdfSync` gives for the two labels, 32 bytes each, both different from the session key |

### `packages/core/src/lib/script/passkeys/store.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-2, PASSKEYS.KEY-1: the first change writes sequence 1, signed by the passkey key, and then the mark` | Nothing stored | `changePasskeys` | In place of the test that names the root. The envelope verifies with the passkey key of the test root, its `alg` is `ML-DSA-65`, and then the mark is written |
| `PASSKEYS.KEY-3: a damaged document is never read as one without people: $name` | Two more rows: signed by the root, and signed by the current subordinate key | `readPasskeys` | `passkeys/damaged: signature: …` |

### `packages/core/src/lib/script/passkeys/reset.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-14: a reset replaces whatever is stored by a document with nobody: $name` | One more row: a document signed by the root with sequence 9, the mark 3 | `resetPasskeys` | Sequence 4, signed by the passkey key |

### `packages/core/src/lib/script/bootstrap.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-15, SIGNING.POLICY-4: rotating the root replaces the passkey document, signed by the passkey key of the new root` | A process that has used the old key | `rotateRootKey` | In place of the test that names the new root. The document verifies with the key computed from the seed that is now stored, and not with the old one |

### `packages/core/src/lib/script/auth/sessionBeganAt.server.test.ts` (unit)

It is renamed to `ownSession.server.test.ts`. Its tests stay, with `{ id, beganAt }` where they expected the time. One of them says more:

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-13, CONTRACT.SIGNIN-6: the session record says when the session began, also after a renewal` | A session that was renewed | `ownSession` | The identifier and the time of the sign-in, both as before the renewal |

### `packages/core/src/lib/script/passkeys/own.server.test.ts` (unit)

The tests of the own link go. The tests of PASSKEYS.KEY-13 that covered `createOwnSetupLink` cover `addOwnPasskey` in its place. The browser's answers are made as in `setup.server.test.ts`.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-12, PASSKEYS.KEY-8: a recent session gets the options of a new passkey: $name` | A person with an email and one without, two passkeys each | `readOwnPasskeys` | The options of PASSKEYS.KEY-8 with both in `excludeCredentials`, and the challenge computed by Node's `createHmac` and `hkdfSync` |
| `PASSKEYS.KEY-12, PASSKEYS.KEY-13: a session that is not recent gets no options` | A session of 10 minutes | `readOwnPasskeys` | No `options`, `recent` is `false`. So it is for every row of PASSKEYS.KEY-13's `a session that is not recent changes nothing` |
| `PASSKEYS.KEY-12, ACTIVITY.RECORD-1: a passkey is added on the spot` | A recent session, an open setup link, a valid answer | `addOwnPasskey` | One write: the passkey with its trimmed name is the last one, the link and other people stay. An entry `passkey.add`, `succeeded` |
| `PASSKEYS.KEY-12, PASSKEYS.KEY-9, ACTIVITY.RECORD-6: a name that breaks its rule adds nothing: $name` | An empty name, and one of 65 characters | `addOwnPasskey` | `invalid-name`, nothing written, an entry `failed` with `passkeys/invalid-name` |
| `PASSKEYS.KEY-12, PASSKEYS.KEY-9, ACTIVITY.RECORD-6: an answer that is not for this session adds nothing: $name` | The challenge of another session or of a setup link, another origin, a user who was not checked | `addOwnPasskey` | `not-accepted`, nothing written, an entry `failed` with `passkeys/not-accepted` |
| `PASSKEYS.KEY-12, PASSKEYS.KEY-9: a passkey that is stored already is not added: $name` | An `id` of this person, and one of another | `addOwnPasskey` | `not-accepted`, nothing written, an entry `failed` with `passkeys/not-accepted` |
| `PASSKEYS.KEY-12, PASSKEYS.KEY-13, ACTIVITY.RECORD-6: an old session is refused first, whatever it submits` | A session of 10 minutes, an empty name, an answer that is none | `addOwnPasskey` | `sign-in-again`, nothing written, an entry `failed` with `passkeys/sign-in-again` |
| `PASSKEYS.KEY-12: an answer still counts after the session was renewed` | An access token of 1 minute, options read before the renewal, the session of the renewed cookie | `addOwnPasskey` | The passkey is added |
| `PASSKEYS.KEY-12, PASSKEYS.KEY-3: while the document is damaged nothing is added` | A damaged document | `addOwnPasskey` | `unavailable`, nothing written, a logged line, an entry `failed` with `passkeys/damaged` |

### `packages/core/src/lib/script/configuration/passkeyAccounts.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-12, ACCESS.DECLARATION-4: the lock does not stop people managing their own passkeys` | A locked instance, two passkeys | `addOwnPasskey`, `removeOwnPasskey` | Both succeed. It made a link before |

### `packages/core/src/routes/(admin)/configuration/passkeys/page.server.test.ts` (unit)

`PASSKEYS.KEY-12: the page needs no permission` adds a passkey where it made a link.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-12: the form gives the reason why a passkey was not added: $name` | An empty name, an answer that is no JSON, an old session | `add` | 400 with `invalid-name`, `not-accepted`, `sign-in-again` |

### `packages/core/src/routes/(admin)/configuration/passkeys/passkeys.browser.test.ts` (unit)

The test of the link goes.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-12: Add creates the passkey here and shows it in the list` | A recent session, a browser that answers | A name, `Add` | One `add` with the name and the answer, the data is loaded again, the field is empty |
| `PASSKEYS.KEY-12: while core works nothing can be pressed again: $name` | Two passkeys, and an answer of core that does not come yet, for `Add` and for `Remove` | The button, twice | One request. That button says `Saving the passkey…` or `Removing…`, the others keep their text, and all are disabled until the answer |
| `PASSKEYS.KEY-12, PASSKEYS.KEY-9: while the browser asks, Add cannot be pressed again` | A browser that does not answer yet | `Add`, twice | The browser is asked once, and nothing is sent |
| `PASSKEYS.KEY-12, PASSKEYS.KEY-9: without an answer of the browser nothing is submitted` | A browser that refuses | `Add` | No request, the message, the name stays |
| `PASSKEYS.KEY-12, PASSKEYS.KEY-13: a session that became too old is offered to sign in again` | `sign-in-again` as the answer, then data with `recent: false` | `Add` | `Sign in again` in place of `Add` |
| `PASSKEYS.KEY-12, PASSKEYS.KEY-8: a browser that cannot create a passkey is told so` | A browser without `parseCreationOptionsFromJSON` | The page is shown | The message, no `Add`, the list and `Remove` stay |

### `packages/core/src/routes/passkey/passkey.browser.test.ts` (unit)

The test of a browser that cannot create a passkey expects the new sentence.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-9: while core saves the passkey the button says so and cannot be pressed again` | An answer of core that does not come yet | `Create passkey`, twice | One request, `Saving the passkey…`, disabled. After a refusal, `Create passkey` again |
| `PASSKEYS.KEY-9: while the browser asks, the button cannot be pressed again` | A browser that does not answer yet | `Create passkey`, twice | The browser is asked once, and nothing is sent |

### `packages/core/src/routes/(admin)/configuration/iam/passkeyAccounts.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-10: while the link is made the button says so and cannot be pressed again` | Two accounts, and an answer of core that does not come yet | `Create setup link` of one, twice | One request. That button says `Creating the link…`, the other keeps its text, and both are disabled. Then the link, and both buttons as before |

### `packages/core/e2e/passkeyAccounts.test.ts` (e2e)

The phone's passkey is made in the laptop's browser, as with a security key that is plugged in:

1. `addAuthenticator` gives the DevTools session and the authenticator's id. The laptop's own authenticator stops confirming (`WebAuthn.setAutomaticPresenceSimulation`), because it would answer that it holds a passkey already.
2. A second authenticator is added to the laptop, and `Add` is pressed.
3. Its credential is copied to the authenticator of the phone's browser context, with `WebAuthn.getCredentials` and `WebAuthn.addCredential`.
4. The second authenticator is removed, and the first one confirms again. PASSKEYS.J-4b needs the laptop's own passkey.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.J-4a, PASSKEYS.KEY-12, PASSKEYS.KEY-13: a person adds another device` | Jo's laptop, without permissions | `Configuration`, `My passkeys`, a name, `Add` | Jo stays signed in, and the list shows both. With the new passkey, Jo signs in on the phone |

The other scenarios of the file stay as they are.

## Steps

1. The tests above, marked `it.fails` where they fail today. `passkeySigned` and the test files that need it change in the same commit as the code, because the old code cannot read what it signs.
2. The keys and the store, the service, the pages. Remove the markers. No assertion changes.
3. The guide.
4. The Neon check, then the end-to-end run, which needs the user's word.
5. Make the architecture documents current. The renamed test file is also named by `contracts/authentication.md` CONTRACT.SIGNIN-6, and `activity.md` ACTIVITY.RECORD-6 gets `own.server.test.ts`.
6. Deploy the live CMS, run `genoa passkey-reset` and `genoa passkey-link` against it, and measure a change (`passkeys.md` PASSKEYS.S-3).

## Verification

| Command | Expected |
| :-- | :-- |
| `pnpm --filter @genoacms/core exec vitest run --project node` | Every test passes |
| `pnpm --filter @genoacms/core exec vitest run --project browser` | Every test passes |
| `pnpm --filter @genoacms/core run check && pnpm run lint && pnpm --filter @genoacms/core run build` | Passes |
| `GENOACMS_TEST_GCP=1 pnpm --filter @genoacms/core exec vitest run --mode e2e e2e/passkeyAccounts.test.ts e2e/passkeys.test.ts` | Every test passes |
| `node docs/tools/check-docs.mjs docs` | 0 errors |

A falsification audit covers PASSKEYS.KEY-1, PASSKEYS.KEY-12 and PASSKEYS.KEY-15, and removes each step of PASSKEYS.J-4a, before the RFC is `implemented`.
