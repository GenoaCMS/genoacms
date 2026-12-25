---
type: rfc
number: 86
title: Signing in with a stored passkey
status: auditing
commits: [871f3adf, f361fcdd]
audit: []
depends: [85]
architecture: [architecture/passkeys.md, architecture/configuration.md, architecture/contracts/authentication.md, architecture/authorization.md, architecture/host.md, architecture/signing.md]
changes: [PASSKEYS.KEY-1 added, PASSKEYS.KEY-2 added, PASSKEYS.KEY-3 added, PASSKEYS.KEY-4 added, PASSKEYS.KEY-5 added, PASSKEYS.KEY-6 added, CONFIG.LOADER-25 added, CONFIG.LOADER-1 compatible, CONFIG.FILE-3 compatible, HOST.SERVICE-6 compatible, ACCESS.DECLARATION-1 breaking, SIGNING.ENVELOPE-3 compatible, CONTRACT.SIGNIN-7 compatible, CONTRACT.SIGNIN-15 compatible]
commit-subject: "feat: core signs people in with stored passkeys (RFC-0086)"
---

# RFC-0086: Signing in with a stored passkey

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

Core keeps the public keys of people's passkeys in one signed document, and signs in whoever can use one of
them. One stanza of the config switches it on. This is the first of three parts: nobody can add a passkey
yet, so nobody can sign in with one either. The next RFC adds the setup link and the CLI commands, and the
third one adds managing passkeys in Configuration.

```ts
authentication: {
  cookieName: '__session',
  providers: {},                                        // may be empty now
  passkeys: { origin: 'https://cms.example.com' }       // new
},
authorization: {
  assignments: { 'passkey:filip': ['Administrator'] }   // a person who signs in with a passkey
}
```

## Specification

### Where the changes are

Green is new, amber is changed, and the rest stays as it is.

```mermaid
flowchart LR
  config["genoa.config<br/>authentication.passkeys, CONFIG.LOADER-25"]
  subgraph core [GenoaCMS core]
    page["Login page<br/>CONTRACT.SIGNIN-15"]
    signin["Sign-in<br/>CONTRACT.SIGNIN-5"]
    renew["Session renewal<br/>CONTRACT.SIGNIN-7"]
    provider["The provider passkey<br/>PASSKEYS.KEY-4 to PASSKEYS.KEY-6"]
    store["Passkey document<br/>PASSKEYS.KEY-1 to PASSKEYS.KEY-3"]
    accounts["Accounts and declarations<br/>ACCESS.DECLARATION-1"]
  end
  object[(".genoacms/security/passkeys.json")]
  mark[("secret GENOACMS_PASSKEYS_SEQUENCE")]
  config --> page
  config --> accounts
  page --> signin
  signin -->|the webauthn step, CONTRACT.SIGNIN-18| provider
  renew -->|still known? ended?| provider
  provider -->|the public keys| store
  provider -->|who is known| accounts
  store --> object
  store --> mark
  classDef new stroke:#1a7f37,stroke-width:3px
  classDef changed stroke:#9a6700,stroke-width:3px
  class provider,store,object,mark new
  class config,page,renew,accounts changed
```

### Decisions

`passkeys.md` holds the decisions of the whole. These are about this part.

| Decision | Reason | Cost |
| :-- | :-- | :-- |
| The mark is read before the document | Read after it, a change made in between would look like an old copy, and the page would tell the operator to reset | None |
| The library is loaded only when the config has the stanza | It brings 10 packages, and most instances may never use it | The first login page after a start loads it |
| `passkey` is refused as the name of any other provider, with the stanza or without it | Its people's accounts would become passkey accounts on the day the stanza is added | A config that uses the name has to rename it, and its accounts with it |

### `architecture/passkeys.md`

#### PASSKEYS.KEY-1 · The passkey document

`.genoacms/security/passkeys.json` in the default bucket is an envelope (`signing.md` SIGNING.ENVELOPE-1) of type
`genoacms.passkeys.v1`, signed by the root. Its payload is:

```ts
interface PasskeyDocument {
  sequence: number                  // at least 1 (PASSKEYS.KEY-2)
  endedAt: number                   // PASSKEYS.KEY-6; 0 when nothing ended everybody's sessions
  people: Record<string, Person>    // by subject, without `passkey:`
}

interface Person {
  email?: string                    // only of a person declared in the config
  passkeys: Passkey[]
  link?: { tokenHash: string, expiresAt: number }   // the open setup link (PASSKEYS.KEY-7)
  endedAt?: number                  // PASSKEYS.KEY-6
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

#### PASSKEYS.KEY-2 · Changes, sequence and mark

Every change raises `sequence` by 1 and is conditional on the version that was read, or on absence. When the
condition fails, the document is read and the change decided again, three attempts in all. After that it
fails with `passkeys/busy` and has changed nothing. A payload that breaks PASSKEYS.KEY-1 is never written.

The secret `GENOACMS_PASSKEYS_SEQUENCE` is the mark, in the format of `signing.md` SIGNING.REGISTRY-4, and is written
after the document. When that write fails, the change has been made all the same: core logs the failure, and
the operation succeeds. The mark is read before the document, so a change made in between never looks like
damage. Reading a document with a higher sequence raises the mark. When nothing is stored and the mark is
absent or 0, the document reads as one with no people, and nothing is written until the first change.

#### PASSKEYS.KEY-3 · A damaged document

The document is damaged when any of these holds:

- it is not JSON, is not signed by the root, is of another type or breaks PASSKEYS.KEY-1;
- its sequence is below the mark;
- nothing is stored while the mark is above 0;
- the mark has another form than SIGNING.REGISTRY-4's.

Reading it then fails with `passkeys/damaged: <reason>`. A damaged document never reads as one without
people, and only PASSKEYS.KEY-14 and PASSKEYS.KEY-15 replace it. While it is damaged, or while storage or the secrets store
cannot be reached:

| Where | What happens |
| :-- | :-- |
| signing in with a passkey | `sign-in-unavailable` (CONTRACT.SIGNIN-5) |
| renewing a session of a person | fails and keeps the session (CONTRACT.SIGNIN-7) |
| the setup page, `My passkeys`. **New** (no RFC yet) | say that passkeys are unavailable right now |
| `/configuration/iam`. **New** (no RFC yet) | works for everything else. In place of the number of passkeys it shows the reason and, for damage, `genoa passkey-reset` |

The rows of PASSKEYS.KEY-3 marked **New** (no RFC yet) are not part of this RFC.

#### PASSKEYS.KEY-4 · The provider passkey

Core offers a provider with the key `passkey` after those of `authentication.providers`, on the login page
(CONTRACT.SIGNIN-15) and when an account is added (PASSKEYS.KEY-10). Its label is `authentication.passkeys.label`, or `Passkey`. Its first screen is one option:

```ts
{ id: 'passkey', label: 'Sign in with a passkey', step: { kind: 'form', fields: [] } }
```

A person is **known** when `passkey:<subject>` is (`authorization.md` ACCESS.RESOLUTION-1). One declared in the config is known
without reading any stored data, so they can sign in while it cannot be read (`authorization.md` ACCESS.DECLARATION-3).
Whether anybody else is known **cannot be told** while only the declarations are in effect, because
`roles.json` or `users.json` cannot be read or was rejected in this reading (`authorization.md` ACCESS.DECLARATION-3).
Whatever needs to know then does what PASSKEYS.KEY-3 says for storage that cannot be reached: it says that passkeys are
unavailable, never that a person is unknown or a link invalid. Making a link fails with
`passkeys/unavailable: <reason>` (PASSKEYS.KEY-7). Their email is that of the
stored account. For a declared person it is the one in the document, or `''`.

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

The answer is then their `Identity`, with the subject and the email of PASSKEYS.KEY-4. In every other case, whatever
the credential holds, it is `{ rejected: 'credentials' }`. The signature counter is not checked. It throws
`authentication/passkeys-unavailable: <reason>` when the document cannot be read, or when 1 to 5 hold and
whether the person is known cannot be told (PASSKEYS.KEY-4).

#### PASSKEYS.KEY-6 · Renewing a session

`getIdentity` answers the `Identity` of a known person who has a passkey, and `null` for any other subject. It
throws PASSKEYS.KEY-5's error, and never answers `null`, when the document cannot be read, or when the subject has a
passkey and whether they are known cannot be told.

A session of the provider `passkey` that began at or before `endedAt`, of the document or of its person, is
not renewed. It ends as one whose `getIdentity` answers `null` (CONTRACT.SIGNIN-7).

### `architecture/configuration.md`

#### CONFIG.LOADER-25 · The passkeys stanza

`authentication.passkeys` is absent, or a plain object with the member `origin`, optionally `label`, and no other. Otherwise the issue
`config/invalid-passkeys` is at `authentication.passkeys`, or at the member:

| Member | Rule | Reads |
| :-- | :-- | :-- |
| the stanza | a plain object | `must be an object` |
| `origin` | a string equal to the origin a URL parser reads from it, whose host is a name and no IP address, with `https:`, or `http:` for the host `localhost` | `must be the origin people open the CMS at, such as https://cms.example.com` |
| `label` | CONFIG.LOADER-24's rule | CONFIG.LOADER-24's reason |
| any other | none allowed | `is not a passkey setting` |

#### CONFIG.LOADER-1 · Stanzas and provider entries

With `authentication.passkeys` present, `authentication.providers` may be empty. It is still required, and a plain object.

#### CONFIG.FILE-3 · The config's shape

`authentication` has the optional member `passkeys?: { origin: string, label?: string }`.

### `architecture/host.md`

#### HOST.SERVICE-6 · The config's data

| Member | Value |
| :-- | :-- |
| `passkeys` | `authentication.passkeys`, `undefined` when absent |

### `architecture/authorization.md`

#### ACCESS.DECLARATION-1 · Declared roles and assignments

`authentication.providers` also forbids the key `'passkey'`, which `<provider>` may be when the config has `authentication.passkeys`.

### `architecture/signing.md`

#### SIGNING.ENVELOPE-3 · The algorithms

The root also signs the passkey document, PASSKEYS.KEY-1 (the passkey document).

### `architecture/contracts/authentication.md`

#### CONTRACT.SIGNIN-7 · A refresh revalidates the session

A family of core's provider `passkey` that is as old as PASSKEYS.KEY-6 (renewing a session) says also revalidates as `null`.

#### CONTRACT.SIGNIN-15 · The login page

Core's provider `passkey` comes after the configured ones, PASSKEYS.KEY-4 (the provider passkey).

### Scenarios

`authentication.md` CONTRACT.J-1i describes the whole sign-in with a passkey. No test walks it end to end yet: a real
browser needs a passkey first, and the next RFC lets it set one up.

## Non-goals

- Adding, removing or listing passkeys, setup links and the CLI commands.
- Passkey accounts in Roles and access, which still lists the providers of the config only.
- Replacing the document after damage or after the root was rotated.
- Documentation for users. It comes with the setup link, when passkeys can be used.

## Critique

**Pros**
- An instance can work without any identity service or password.
- An instance without the stanza behaves as before and loads nothing new.

**Cons & trade-offs**
- Each sign-in and each renewal reads the document and the mark, one object and one secret, from the cloud. A renewal happens once per `accessTokenMinutes` and person.
- Rotating the root now makes the document damaged, and nothing repairs it until the next RFC. No instance has a document yet.
- The document holds everybody's passkeys, so damage stops them all at once. PASSKEYS.D-2 decided that, against one document per person whose removal nobody would notice.

**Blindspots & missed edge cases**
- A person whose device clock is wrong is not affected: nothing in the answer carries a time.
- Asking for the passkey step writes a small object and needs no identifier. Anybody can cause such writes, as with a provider that sends codes. The lifecycle rule of CONTRACT.D-7 removes them after a day.
- An instance reached under two addresses signs people in with passkeys only at the one in `origin`. At the other, the browser refuses, and the page says that no passkey was used.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

### `packages/config`

- `src/config.ts`: `interface PasskeysConfig { origin: string, label?: string }`, exported, and `passkeys?: PasskeysConfig` in `authentication`.
- `src/load/passkeys.ts`: `passkeyIssues(ctx): ConfigIssue[]`, CONFIG.LOADER-25. The rule and the message of a label move to `src/label.ts`, which `rules.ts` uses for CONFIG.LOADER-24. The package exports `isLabel`, which core uses for the name of a passkey.
- `src/load/rules.ts`: calls `passkeyIssues` after the rule of CONFIG.LOADER-24. `missingProviders` accepts an empty `authentication.providers` when `authentication` has the member `passkeys`.
- `src/load/principals.ts`: `passkey` counts as a provider of people when the stanza is present. As a key of `authentication.providers` it gives `authentication/provider-key` at `authentication.providers.passkey`, reading `authentication/provider-key: passkey is reserved for the passkeys of GenoaCMS itself; rename the provider.`
- `src/host/index.ts`: `readonly passkeys: PasskeysConfig | undefined`.

### `packages/core`, the document

New directory `src/lib/script/passkeys/`.

`document.ts`, without I/O:

```ts
interface Passkey { id: string, publicKey: string, name: string, addedAt: number }
interface Person { email?: string, passkeys: Passkey[], link?: { tokenHash: string, expiresAt: number }, endedAt?: number }
interface PasskeyDocument { sequence: number, endedAt: number, people: Record<string, Person> }

type ParsedDocument = { ok: true, document: PasskeyDocument } | { ok: false, reason: string }

/** PASSKEYS.KEY-1. Refuses unknown members, never drops them. */
function parsePasskeyDocument (payload: unknown): ParsedDocument
/** `sequence` 0, nobody. What an instance without a stored document reads (PASSKEYS.KEY-2). */
const emptyDocument = (): PasskeyDocument
/** Only a member of the document's own, never an inherited one. */
function personOf (document: PasskeyDocument, subject: string): Person | undefined
```

`store.server.ts`:

```ts
/** `message` is `passkeys/damaged: <reason>` (PASSKEYS.KEY-3). */
class PasskeysDamagedError extends Error {}

/** PASSKEYS.KEY-2, PASSKEYS.KEY-3. Rejects with PasskeysDamagedError, or with what storage or the secrets store threw. */
async function readPasskeys (): Promise<PasskeyDocument>
/** PASSKEYS.KEY-2. `change` gets the document as read and gives the changed one, or throws to refuse. The store sets `sequence`. */
async function changePasskeys (change: (document: PasskeyDocument) => PasskeyDocument): Promise<PasskeyDocument>
```

- The order of a reading: the mark, the object, the root's signature, PASSKEYS.KEY-1, the comparison. A higher sequence is written with `recordMark`.
- The document type `genoacms.passkeys.v1` is added to `DOCUMENT_TYPES`, and `PASSKEYS_SEQUENCE_SECRET = 'GENOACMS_PASSKEYS_SEQUENCE'` to `secretNames.ts`.
- A change that loses the condition is decided again, three attempts in all, then `passkeys/busy`. Any other failure of the write propagates.
- A changed payload that breaks PASSKEYS.KEY-1 rejects with `passkeys/invalid-change: <reason>` before it is signed.
- A mark that could not be written after a change is logged: `[genoacms:passkeys] the change is stored, but its sequence could not be recorded: <message>`.

Reasons of `passkeys/damaged`:

| Case | Reason |
| :-- | :-- |
| not JSON | `not JSON` |
| not signed by the root, or of another type | what `readRootSignedDocument` gives |
| breaks PASSKEYS.KEY-1 | `payload: <reason of parsePasskeyDocument>` |
| below the mark | `passkeys-rollback: sequence <sequence> is below the highest seen (<mark>)` |
| absent while the mark is above 0 | `passkeys-absent: nothing is stored, but the mark is <mark>` |
| a mark of another form | `passkeys-sequence/unreadable: GENOACMS_PASSKEYS_SEQUENCE is '<value>'` |

### `packages/core`, signing in

`src/lib/script/authorization/resolution.server.ts` gets:

```ts
type AccountLookup =
  | { known: true, email: string, declared: boolean }
  | { known: false }
  | { known: 'cannot-be-told', reason: string }

/** PASSKEYS.KEY-4. A declared principal is answered without reading stored data. `email` is `''` for one. */
async function lookUpAccount (principal: string): Promise<AccountLookup>
```

`src/lib/script/passkeys/assertion.server.ts`, the only module that imports `@simplewebauthn/server`:

```ts
interface AnsweringPerson { subject: string, passkey: Passkey }

/** PASSKEYS.KEY-5, 1 to 5. `undefined` whatever is wrong with the credential. Never rejects. */
async function answeringPerson (document: PasskeyDocument, credential: unknown, challenge: string): Promise<AnsweringPerson | undefined>
/** PASSKEYS.KEY-5, 2: the SHA-256 of the UTF-8 bytes of the subject, base64url. */
function userHandleOf (subject: string): string
```

The library gets `requireUserVerification: true`, `counter: 0`, and `origin` and domain from the config. It lets a
`crossOrigin` answer pass when no `topOrigin` is named, so the module refuses every `crossOrigin` one itself.

`src/lib/script/passkeys/provider.server.ts`:

```ts
/** PASSKEYS.KEY-4 to PASSKEYS.KEY-6. */
const passkeyProvider: Adapter
/** PASSKEYS.KEY-6. `null` also for a session that has ended. Reads the document once. */
async function renewedIdentity (subject: string, beganAt: number): Promise<Identity | null>
```

`src/lib/script/auth/configuredProviders.server.ts` is what core asks for providers from now on:

```ts
const PASSKEY_PROVIDER = 'passkey'
/** The config's, then core's own when the config has passkeys (PASSKEYS.KEY-4). */
function providerKeys (): string[]
function providerLabel (key: string): string
/** `host.authentication(key)`, or core's own, loaded with `import()` at its first use. */
async function providerOf (key: string): Promise<Adapter>
```

- `providers.server.ts`, `signIn.server.ts`, `loginPage.server.ts` and `pendingSignIn.server.ts` use it in place of `host.authenticationProviderKeys`, `host.authenticationProviderLabels` and `host.authentication`.
- `revalidate` of `providers.server.ts` gets a third parameter `beganAt = 0`, and `auth.server.ts` passes the family's `createdAt`. For `passkey` it asks `renewedIdentity`, and for every other provider `getIdentity` as before. Without `beganAt` a session of `passkey` counts as ended. A failure stays `session/revalidation-failed: <provider>: <message>`.
- `parsedJSON`, which `session.server.ts`, `pendingSignIn.server.ts` and `submission.ts` each have, moves to `src/lib/script/utils.ts`, and the store uses it too.
- `/configuration/iam` keeps `host.authenticationProviderKeys`.

`@simplewebauthn/server` `^14.2.1` becomes a dependency of `packages/core`.

### Cases

`document.test.ts` breaks a payload in each of these ways, one at a time:

- a missing member and an unknown one, at each level;
- a member of a wrong type, at each level;
- a time that is a fraction, negative, or above the safe integers;
- a `sequence` of 0, and one above the safe integers;
- an `id` and a `publicKey` that are empty, padded, or in the other base64;
- the same `id` twice at one person, and at two people;
- each forbidden subject;
- a `tokenHash` in upper case, and one a digit too short and too long;
- a name that is empty, has 65 characters, a line break, or a space at an end.

`assertion.server.test.ts` breaks an answer in each of these ways, one at a time:

- an `id` that is not in the document;
- the handle of the other person, and no handle;
- the type `webauthn.create`;
- another challenge;
- the origin with another port, another scheme, and a subdomain;
- `crossOrigin: true` in the client data;
- the hash of another domain;
- no flag for presence, and no flag for a checked user;
- the signature of another key;
- a byte of the authenticator data changed after signing.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/config/src/config.ts`, `src/index.ts`, `src/label.ts`, `src/load/passkeys.ts`, `src/load/rules.ts`, `src/load/principals.ts`, `src/host/index.ts` | The stanza |
| `packages/config/src/load/loader.test.ts`, `src/host/host.test.ts`, `test/types/config.test.ts` | The tests below |
| `packages/core/package.json`, `pnpm-lock.yaml` | The library |
| `packages/core/src/lib/script/signing/envelope.ts`, `signing/secretNames.ts` | The type and the mark's name |
| `packages/core/src/lib/script/passkeys/document.ts`, `store.server.ts`, `assertion.server.ts`, `provider.server.ts` | The document and the provider |
| `packages/core/src/lib/script/authorization/resolution.server.ts` | `lookUpAccount` |
| `packages/core/src/lib/script/auth/configuredProviders.server.ts`, `providers.server.ts`, `signIn.server.ts`, `loginPage.server.ts`, `pendingSignIn.server.ts`, `auth.server.ts` | The provider in the sign-in and the renewal |
| `packages/core/src/lib/script/testing/softwarePasskey.ts` | The tests' authenticator |
| `packages/core/src/lib/script/passkeys/document.test.ts`, `store.server.test.ts`, `assertion.server.test.ts`, `provider.server.test.ts`, `packages/core/src/lib/script/auth/passkeySignIn.server.test.ts` | The tests below |
| `packages/core/src/lib/script/utils.ts`, `auth/session.server.ts`, `auth/submission.ts` | `parsedJSON` in one place |
| `packages/core/src/lib/script/auth/auth.server.test.ts` | Its replacement of `revalidate` records the subject and the provider only. No assertion changes |
| `.changeset/stored-passkeys.md` | A minor version of `config` and `core` |

## Tests

`packages/core/src/lib/script/testing/softwarePasskey.ts` signs as a device would, with `node:crypto` alone. The
library under test takes no part in it:

```ts
interface SoftwarePasskey {
  id: string
  publicKey: string        // COSE, base64url, as PASSKEYS.KEY-1 stores it
  answer: (asked: { challenge: string, rpId: string, origin: string, subject: string }, changed?: ChangedAnswer) => AuthenticationResponseJSON
}
/** What a test makes wrong: any member of the client data, the flags, the counter, the handle, the domain that is hashed, or the key that signs. */
interface ChangedAnswer { clientData?: Record<string, unknown>, flags?: number, counter?: number, userHandle?: string | null, hashedDomain?: string, signedBy?: SoftwarePasskey }
function softwarePasskey (algorithm?: 'ES256' | 'EdDSA' | 'RS256'): SoftwarePasskey
```

### `packages/config/src/load/loader.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONFIG.LOADER-25, CONFIG.LOADER-17: a passkeys stanza reaches the manifest: $origin` | `https://cms.example.com`, `https://cms.example.com:8443`, `http://localhost:5173`, `https://localhost`, each with a label and without | `loadConfig` | The manifest's `authentication.passkeys` is equal to the stanza |
| `CONFIG.LOADER-25: an origin people could not use passkeys at is refused: $origin` | An absent one, `''`, 5, `https://cms.example.com/`, with a path, upper case, `:443`, `http://cms.example.com`, `ftp:`, an IPv4 and an IPv6 address | `loadConfig` | One issue `config/invalid-passkeys` at `authentication.passkeys.origin` with its reason |
| `CONFIG.LOADER-25: a stanza that is no object, a wrong label and an unknown member are refused, each at its path` | `true`, `null`, a list. A label that is empty, too long, has a line break or a space at an end. A member `rpId` | `loadConfig` | `config/invalid-passkeys` at the stanza, at `.label` and at `.rpId`, with their reasons |
| `CONFIG.LOADER-1: with passkeys the authentication providers may be empty, but not absent` | `{}` with the stanza, `{}` without it, no `providers` with it, and empty `languages.providers` with it | `loadConfig` | It loads. Then `config/missing-providers`, three times |
| `ACCESS.DECLARATION-1: a declared person may sign in with a passkey only when the config has passkeys` | The assignment `passkey:filip`, with the stanza and without it | `loadConfig` | It loads. Then `authorization/unknown-provider` |
| `ACCESS.DECLARATION-1: no authentication provider may be named passkey` | A provider `passkey`, with the stanza and without it | `loadConfig` | `authentication/provider-key` at `authentication.providers.passkey`, with its message |

### `packages/config/src/host/host.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `HOST.SERVICE-6: passkeys is the manifest's stanza, or undefined when absent` | A manifest with it and one without | `host.passkeys`, also after the manifest changed | The stanza as it is now, and `undefined` |

`packages/config/test/types/config.test.ts` gets a config with `passkeys` that compiles, and one without `origin` that does not.

### `packages/core/src/lib/script/passkeys/document.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-1: a document with every member is read as it was written` | Two people, one with every optional member and one with none | `parsePasskeyDocument` | `ok`, and equal to the payload |
| `PASSKEYS.KEY-1: a payload that breaks one rule is refused: $name` | Each case of `Cases` for it | `parsePasskeyDocument` | Not `ok`, with a non-empty reason |
| `PASSKEYS.KEY-1: a name is counted in characters, not in bytes` | 64 emoji | `parsePasskeyDocument` | `ok` |
| `PASSKEYS.KEY-1: nobody is found under an inherited name` | A document with nobody | `personOf` with `toString` and `__proto__` | `undefined` |

### `packages/core/src/lib/script/passkeys/store.server.test.ts` (unit)

Memory storage and memory secrets, as `policy.server.test.ts` uses them.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-2: without a document nobody has a passkey, and reading writes nothing` | Nothing stored, the mark absent, then `0` | `readPasskeys` | An empty document with `sequence` 0. No object, and the mark as it was |
| `PASSKEYS.KEY-2, PASSKEYS.KEY-1: the first change writes sequence 1, signed by the root, and then the mark` | Nothing stored | `changePasskeys` | An envelope of type `genoacms.passkeys.v1` that verifies with the root's public key, `sequence` 1. The mark is written after it, as `1` |
| `PASSKEYS.KEY-2: a change that lost to another is decided again on the newer document` | A document, and another change written while `change` runs the first time | `changePasskeys` | `change` ran twice, the second time with the other change. Both are stored, `sequence` rose by 2 |
| `PASSKEYS.KEY-2: two first changes at once are both stored` | Nothing stored, and another first change written while `change` runs | `changePasskeys` | `change` ran twice, both changes are stored, `sequence` is 2 |
| `PASSKEYS.KEY-2: after three lost attempts the change fails and has changed nothing` | A document that changes during every attempt | `changePasskeys` | `passkeys/busy`, `change` ran 3 times, and nothing of it is stored |
| `PASSKEYS.KEY-2: a change stands when its mark cannot be written, and the next reading raises it` | A secrets store that refuses one write | `changePasskeys`, then `readPasskeys` | It resolves, the failure is logged, and the mark is the new sequence after the reading |
| `PASSKEYS.KEY-2: a change made while the document is read is no damage` | A reading that is held after it began, and a change made meanwhile | The reading goes on | It gives the newer document. No error |
| `PASSKEYS.KEY-2: a change that breaks the document is refused before it is written` | A `change` that adds the same passkey twice | `changePasskeys` | `passkeys/invalid-change`, the object and the mark as before |
| `PASSKEYS.KEY-3: a damaged document is never read as one without people: $name` | Each row of the reasons above, a signature of another root, and a type of another document | `readPasskeys`, then `changePasskeys` | Both reject with `passkeys/damaged: ` and the reason. `change` never ran, and nothing was written |
| `PASSKEYS.KEY-3: an outage is no damage: $name` | Storage that fails, then a secrets store that fails | `readPasskeys` | It rejects with that failure, and not as damaged. Nothing was written |

### `packages/core/src/lib/script/passkeys/assertion.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-5: the answer of a stored passkey names its person: $algorithm` | Two people, and a passkey of each of the three algorithms | `answeringPerson` | The subject and the passkey |
| `PASSKEYS.KEY-5: an answer that breaks one condition names nobody: $name` | Each case of `Cases` for it | `answeringPerson` | `undefined` |
| `PASSKEYS.KEY-5: the signature counter is not checked` | The counters 0, 7 and then 3 | `answeringPerson` | The person each time |
| `PASSKEYS.KEY-5: whatever the credential holds, it is refused without an error` | Any JSON value, and a right answer with `id`, `rawId`, `type`, `response` or one of its members replaced by a JSON value of another type (`fast-check`) | `answeringPerson` | `undefined`, and it does not reject |

### `packages/core/src/lib/script/passkeys/provider.server.test.ts` (unit)

Memory storage and memory secrets. `host` is the real one, with `passkeys` and `authorization` replaced.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-4: the first screen is one button` | The provider | `signIn` | Equal to that of PASSKEYS.KEY-4 |
| `PASSKEYS.KEY-5: pressing it asks for a passkey, with a new challenge each time` | The provider | `respond({ option: 'passkey', values: {} })`, twice | The challenge of PASSKEYS.KEY-5. Its `state` is 32 bytes and equals `request.challenge`, and the two differ |
| `PASSKEYS.KEY-5, PASSKEYS.KEY-4: a person with an account signs in with its email` | A stored account and its passkey | `respond` with the answer | `{ subject, email }` of the account |
| `PASSKEYS.KEY-5, PASSKEYS.KEY-4: a declared person signs in with the email of the document, or none` | A declared person, with an email in the document and without | `respond` | That email, then `''` |
| `PASSKEYS.KEY-5: a passkey whose person is not known signs nobody in` | A passkey without an account | `respond` | `{ rejected: 'credentials' }` |
| `PASSKEYS.KEY-4: while the accounts cannot be read, a declared person signs in and nobody else is judged` | Storage that fails for `roles.json`, a declared and a stored person | `respond` for each | The first is signed in. The second rejects with `authentication/passkeys-unavailable: ` |
| `PASSKEYS.KEY-5: a wrong answer is refused as wrong while the accounts cannot be read` | The same storage, a wrong signature of the stored person | `respond` | `{ rejected: 'credentials' }` |
| `PASSKEYS.KEY-3, PASSKEYS.KEY-5: a document that is damaged or cannot be read is never an answer` | Each in turn | `respond` with a right answer, `getIdentity`, `renewedIdentity` | Each rejects with `authentication/passkeys-unavailable: ` |
| `PASSKEYS.KEY-6: only a known person with a passkey has an identity` | A known person with a passkey, a known one without, an unknown one with one, a subject that is nowhere | `getIdentity` | The identity, then `null` three times |
| `PASSKEYS.KEY-6: while the accounts cannot be read, a declared person keeps an identity and nobody else loses theirs` | The same storage, a declared and a stored person, each with a passkey | `getIdentity` for each | The identity of the first. The second rejects with `authentication/passkeys-unavailable: ` |
| `PASSKEYS.KEY-6: a session ends at the time stored for its person or for everybody: $name` | The document's `endedAt` or the person's, and sessions that began 1 ms before, at and 1 ms after it | `renewedIdentity` | `null`, `null`, the identity |
| `PASSKEYS.KEY-6: a renewal reads the document once` | A known person's session | `renewedIdentity` | One read of the object |

### `packages/core/src/lib/script/auth/passkeySignIn.server.test.ts` (unit)

The sign-in, the login page and the renewal as they are, over memory storage and memory secrets, with `host.passkeys` set.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-4, CONTRACT.SIGNIN-15: passkeys are offered after the providers of the config, under their label` | One provider in the config, and the stanza without a label and with one | `loginPage` | The last entry is named `Passkey`, then the label. Its option is `Sign in with a passkey` |
| `PASSKEYS.KEY-4, CONTRACT.SIGNIN-15: alone, the entry is named by its option` | `providers: {}` and the stanza | `loginPage` | One entry, `Sign in with a passkey` |
| `PASSKEYS.KEY-5, CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-18: a person signs in with a passkey` | A known person's passkey | The first screen is submitted, then the answer to the `request` that `loginPage` shows | `next-step`, then `signed-in`. The cookie holds a session of `passkey` for that subject |
| `PASSKEYS.KEY-5, CONTRACT.SIGNIN-16: an answer that was used signs nobody in again` | The same, signed in | The same answer is submitted again, with the cookie of the pending sign-in | `sign-in-expired`, and no session |
| `PASSKEYS.KEY-6, CONTRACT.SIGNIN-7: a session that is not ended is renewed, and an ended one is signed out` | A session with an expired access token, then the same after `endedAt` was set | `authenticateRequest` | A new access token. Then nobody, the cookie cleared and the family deleted |
| `PASSKEYS.KEY-3, CONTRACT.SIGNIN-7: a renewal fails and keeps the session while the passkeys cannot be read` | The same session, and a damaged document | `authenticateRequest` | It rejects with `session/revalidation-failed: passkey: `. The family and the cookie are unchanged |
| `PASSKEYS.KEY-4: without the stanza core offers no passkeys` | The same instance without `host.passkeys` | `loginPage`, the first screen submitted for `passkey`, a renewal of a session of `passkey` | No such entry, `sign-in-expired`, and nobody |

## Steps

1. The tests above and the software authenticator, marked `it.fails`.
2. The stanza in `packages/config`, then the document, then the provider, then the sign-in. Remove the markers. No assertion changes.
3. The changeset.
4. Make the architecture documents current.

## Verification

| Command | Expected |
| :-- | :-- |
| `pnpm --filter @genoacms/config run test && pnpm --filter @genoacms/config run check` | Every test passes |
| `pnpm --filter @genoacms/core exec vitest run --project node src/lib/script/passkeys src/lib/script/auth src/lib/script/authorization src/lib/script/signing` | Every test passes |
| `pnpm --filter @genoacms/core run check && pnpm run lint` | Passes |
| `pnpm --filter @genoacms/core run build` | Passes |
| `node docs/tools/check-docs.mjs docs` | 0 errors |

A falsification audit covers PASSKEYS.KEY-1 to PASSKEYS.KEY-6 and CONFIG.LOADER-25 before the RFC is `implemented`.
