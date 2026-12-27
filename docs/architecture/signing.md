---
type: architecture
title: Signing in core
namespace: SIGNING
codes: [SCREEN, ENVELOPE, REGISTRY, VERIFY, POLICY]
verified: ea57a18c
---

# Signing in core

## Overview

How an instance makes its documents verifiable, and how anyone who holds the root public key checks
them: the signed envelope and what its signature covers (ENVELOPE), the key manifest and the key files
that name the subordinate keys (REGISTRY), how a consumer resolves a key and refuses an older manifest
(VERIFY), the security policy the root signs beside the manifest (POLICY), and the key registry screen at
`/configuration/keys`, where an administrator holding `config:keys:manage` rotates and revokes the
subordinate keys (SCREEN).

```mermaid
flowchart LR
  root["root key<br/>SLH-DSA-SHA2-128s (ENVELOPE-3)"] -->|signs, REGISTRY-1| manifest[".genoacms/keys/public.json<br/>the key manifest"]
  root -->|signs, POLICY-1| policy[".genoacms/security/policy.json<br/>the security policy"]
  regmark[("secret GENOACMS_KEY_REGISTRY_SEQUENCE")] -.->|REGISTRY-4, VERIFY-2| manifest
  polmark[("secret GENOACMS_SECURITY_POLICY_SEQUENCE")] -.->|POLICY-2| policy
  root -.->|its seed gives the key, PASSKEYS.KEY-1| passkeys["the passkey document"]
  manifest -->|digest binds, REGISTRY-2| keyfile[".genoacms/keys/public/&lt;keyId&gt;.json<br/>one key file per key"]
  keyfile -->|verifies, VERIFY-1| documents["manifests, composition trees,<br/>publications, collection definitions"]
  screen["/configuration/keys (SCREEN)"] -->|rotate, revoke: REGISTRY-3| manifest
```

The key registry screen:

```mermaid
flowchart LR
  card["/configuration<br/>index card, gated"] --> keys["/configuration/keys"]
  keys -->|load| shown["registry, root anchor,<br/>whether rotation is due"]
  keys -->|load, unreadable| failed[503]
  keys -->|Rotate| rotate["?/rotate"]
  keys -->|Revoke, per key| confirming[confirmation] --> revoke["?/revoke with keyId"]
```

Out of scope, and not yet specified: root rotation as a whole (`genoa rotate-root`, `cli.md`
CLI.COMMAND-9), of which REGISTRY-5 and POLICY-4 hold only what it writes; the bootstrap that creates the keys
(`secrets.md` SECRETS.REFERENCE-7); where seeds are kept; the session key derived from the root
(`signing/derivedKeys.ts`); and how each kind of document is read once its signature verifies, which
lives with the document (`authorization.md` ACCESS.MANIFEST, `components/` COMPONENTS.PUBLICATION and COMPONENTS.TREE).

### Use cases

```mermaid
flowchart LR
  admin[Administrator]
  subgraph core [GenoaCMS core]
    J-1([See the signing keys])
    J-2([Rotate the current key])
    J-3([Revoke a key])
    J-4([Repair a damaged security policy])
  end
  admin --- J-1 & J-2 & J-3 & J-4
  J-2 -. extends .-> J-1
  J-3 -. extends .-> J-1
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| J-1 | See the signing keys | Administrator | |
| J-2 | Rotate the current key | Administrator | |
| J-3 | Revoke a key | Administrator | |
| J-4 | Repair a damaged security policy | Administrator | POLICY-2, POLICY-3 |

### Open findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-1 | **A secret write may restart the dev server mid-request.** In 2026-08 the development secrets adapter wrote `.env`, Vite restarted on the change and killed the request: rotating reported a failure, and revoking succeeded while reporting one. It was fixed with `envDir: false` in `packages/core/vite.config.ts` (`b0760979`), which `f9a432c6` removed when the development store moved to `.genoacms/secrets.env`. The guard test `tests/README.md` names does not exist. Whether a secret write restarts the dev server today is not verified; the e2e suite serves the build and cannot see it. | open: not verified |
| F-6 | **A consumer accepts an older key registry on every fresh load, undoing every revocation made since.** The SDK keeps the highest sequence it has seen in the `Verifier` instance only (`#highWaterMark` in `packages/sdk/src/verify/client.ts`), so a browser that loads a page starts from 0 and accepts any registry the root ever signed. Anyone who can write the storage, or answer for it, and kept an older registry can serve it, and every key revoked since verifies again. Core is not affected: it checks the registry against the mark in the secrets service (`registrySequence.server.ts`). No statement specified the SDK until U-2 (VERIFY-2). Found 2026-11-25 while designing U-2. | narrowed, RFC-0048 (`0d2fa496`): open for a consumer that passes no mark (D-9) |

## Specification

### The signed envelope

#### SIGNING.ENVELOPE-1 · The envelope

A signed document is stored as one JSON object, its envelope:

```ts
interface SignedEnvelope {
  alg: 'SLH-DSA-SHA2-128s' | 'ML-DSA-65'
  keyId: string
  type: string
  payload: JsonValue
  signature: string
}
```

`keyId` is not empty. `type` is the versioned type of the document, defined with the document, such
as `genoacms.roles.v1` (`authorization.md`), `genoacms.compositionTree.v1` (`components.md`),
`genoacms.previewGrant.v1` (`sdk.md`) or `genoacms.activityEntry.v1` (`activity.md`). `signature` is standard base64 (RFC 4648 §4) with
padding, and is read strictly: a value that does not re-encode to the same string is not base64. An
envelope is refused, before its signature is checked, when it is not an object
(`envelope-not-an-object`), names another algorithm (`envelope-unknown-algorithm: <alg>`), has no
key id (`envelope-missing-key-id`), names a type the verifier does not know
(`envelope-unknown-type: <type>`), has no string `signature` (`envelope-missing-signature`) or has
no `payload` (`envelope-missing-payload`).

- Test: `packages/core/src/lib/script/signing/envelope.test.ts`
- Level: unit

#### SIGNING.ENVELOPE-2 · What the signature covers

The signature is made over the 32-byte SHA-256 digest of the UTF-8 bytes of the RFC 8785 (JCS)
canonical form of `{ alg, keyId, type, payload }`, with the envelope's own values. Signing refuses a
payload JCS cannot represent, and one that would canonicalize to something other than what was
given, with `unsignable-payload: <path> …`: `undefined` anywhere, a number that is not finite, a
function, symbol or bigint, an object that is neither a plain object nor an array, and a circular
reference. An unset optional member is omitted, never `undefined` or `null`.

- Test: `packages/core/src/lib/script/signing/envelope.test.ts`, `packages/core/src/lib/script/signing/canonical.test.ts`
- Level: unit

#### SIGNING.ENVELOPE-3 · The algorithms

The root key is SLH-DSA-SHA2-128s (FIPS 205) and signs only the key manifest and the security
policy. The passkey document is signed with an ML-DSA-65 key of its own, computed from the root seed (`passkeys.md` PASSKEYS.KEY-1). Every subordinate key is ML-DSA-65 (FIPS 204) and signs every other document. Both sign
hedged, with fresh randomness, so signing one digest twice gives two signatures. A key pair is
derived from a seed, which is all that is kept secret:

| | public key | signature | seed |
| :-- | --: | --: | --: |
| SLH-DSA-SHA2-128s | 32 bytes | 7856 bytes | 48 bytes |
| ML-DSA-65 | 1952 bytes | 3309 bytes | 32 bytes |

- Test: `packages/core/src/lib/script/signing/algorithms.test.ts`
- Level: unit

#### SIGNING.ENVELOPE-4 · Key ids

A key id is the first 16 characters of the lowercase hexadecimal SHA-256 of the raw public key: 64
bits. It names a key and is never assigned.

- Test: `packages/core/src/lib/script/signing/keyId.test.ts`
- Level: unit

#### SIGNING.ENVELOPE-5 · Verifying an envelope

A verifier is given the envelope, the type it asked for and a public key. After ENVELOPE-1's checks it
refuses an envelope whose type is another (`envelope-wrong-type: expected <type>, found <type>`),
whose signature is not base64 (`envelope-signature-not-base64`), whose payload JCS cannot represent
(`envelope-payload-uncanonicalizable: <message>`), and whose signature does not verify under the
envelope's algorithm and the given key over the digest of ENVELOPE-2 (`envelope-signature-invalid`).
Only then is the payload read. A malformed key or signature is a signature that does not verify,
never an exception.

- Test: `packages/core/src/lib/script/signing/envelope.test.ts`
- Level: unit

#### SIGNING.ENVELOPE-6 · The registered algorithm

A verifier also refuses an envelope whose `alg` is not the algorithm its key was
registered with, after the type and before the signature:
`envelope-algorithm-mismatch: <keyId> is registered for <registered>, the envelope names <alg>`. A
subordinate key is registered with the `alg` of its manifest entry (REGISTRY-1); the root with
SLH-DSA-SHA2-128s. The key of the passkey document counts as registered with ML-DSA-65 (`passkeys.md` PASSKEYS.KEY-1).

- Test: `packages/core/src/lib/script/signing/envelope.test.ts`, `packages/sdk/src/verify/client.test.ts`
- Level: unit

### The key manifest and the key files

#### SIGNING.REGISTRY-1 · The key manifest

`.genoacms/keys/public.json` holds the key manifest: an envelope signed by the root with
the type `genoacms.keyRegistry.v2`, whose payload is

```ts
interface KeyManifest {
  sequence: number
  current: string
  keys: RegisteredKey[]
}

interface RegisteredKey {
  keyId: string
  alg: 'ML-DSA-65'
  digest: string
  createdAt: number
  supersededAt?: number
  revokedAt?: number
}
```

`digest` is the lowercase hexadecimal SHA-256 of the raw public key, 64 characters, and `keyId` is
its first 16 (ENVELOPE-4). The moments are milliseconds since the Unix epoch. A manifest is accepted
whole or refused whole, with a reason naming the first rule it breaks: an object with exactly these
members, each entry too; `sequence` an integer of at least 1; `keys` not empty; no key id listed
twice; each `alg` the subordinate algorithm, ML-DSA-65; each `digest` 64 lowercase hexadecimal
characters beginning with its `keyId`; each moment an integer of at least 0, or omitted, never
`null`; `current` listed, and neither superseded nor revoked. Every key the manifest has ever listed
stays listed; a key is current, superseded (`supersededAt`, it still verifies) or revoked
(`revokedAt`, it verifies nothing).

- Test: `packages/core/src/lib/script/signing/registry.test.ts`, `packages/sdk/src/verify/registry.test.ts`, `packages/sdk/src/verify/interop.test.ts`
- Level: unit

#### SIGNING.REGISTRY-2 · The key files

The public key of each listed key that is not revoked is in
`.genoacms/keys/public/<keyId>.json`, an unsigned JSON object with exactly these members:

```ts
interface KeyFile {
  keyId: string
  alg: 'ML-DSA-65'
  publicKey: string
}
```

`publicKey` is the raw public key in standard base64 with padding. A key file is accepted only for a
key the manifest lists and has not revoked, and only when its `keyId` and `alg` equal the entry's,
its `publicKey` is base64 of the length the algorithm gives (ENVELOPE-3), and the SHA-256 of that key is
the entry's `digest`; otherwise it is refused with
`key-file-mismatch: <keyId> <member> does not match the key manifest`. A key file is written once
and its bytes never change, so a consumer MAY cache it without expiry. The manifest changes with
every rotation and revocation.

- Test: `packages/core/src/lib/script/signing/keyFile.test.ts`, `packages/sdk/src/verify/attacks.test.ts`, `packages/sdk/src/verify/interop.test.ts`
- Level: unit

#### SIGNING.REGISTRY-3 · Rotating and revoking

Rotating mints a key, then writes its key file only when no file is at its path, then the
manifest with the new key current and the outgoing one superseded, conditional on the version of
the manifest it read, then the mark (REGISTRY-4). An existing key file with the same bytes counts as
written; one with other bytes fails the rotation with `registry/key-file-conflict: <keyId>` and
writes no manifest. Revoking writes the manifest with the key revoked, conditional on the version
read, then the mark, then deletes the key's file and its seed; a key file already gone is not an
error. Revoking the current key rotates first (SCREEN-4). A failed conditional write leaves the
manifest as it was and fails with the storage's precondition error.

Loading `.genoacms/keys/public.json` bootstraps a new manifest only when the read fails with
`ObjectNotFoundError`. Any other failure reading the manifest propagates without minting a
subordinate key, writing a seed or writing a key file.

- Test: `packages/core/src/lib/script/signing/registry.server.test.ts`, `packages/core/e2e/configuration.test.ts`
- Level: unit, e2e

#### SIGNING.REGISTRY-4 · The sequence and its mark

Every change of the manifest raises `sequence` by exactly 1. The secret
`GENOACMS_KEY_REGISTRY_SEQUENCE` holds the highest sequence the instance has published or read, as
a decimal integer matching `^(0|[1-9][0-9]*)$`; absent, it is 0. The manifest is written before the
mark. Loading the manifest refuses one whose sequence is below the mark with
`registry-rollback: sequence <sequence> is below the highest seen (<mark>)`, and raises the mark to
a higher one. A mark of any other form fails every load with
`registry-sequence/unreadable: GENOACMS_KEY_REGISTRY_SEQUENCE is '<value>'`. The secret's name and
format are part of the contract with consumers (VERIFY-2).

- Test: `packages/core/src/lib/script/signing/registrySequence.server.test.ts`
- Level: unit

#### SIGNING.REGISTRY-5 · What root rotation writes

Rotating the root writes, unconditionally, a manifest signed by the new root that lists one
fresh current key, with the sequence the mark holds plus 1, and that key's file before it, then the
mark. The keys of the previous manifest are no longer listed, so nothing verifies under them.

- Test: `packages/core/src/lib/script/signing/registry.server.test.ts`
- Level: unit

#### SIGNING.REGISTRY-6 · A manifest of the earlier type

Core does not read a manifest of the type `genoacms.keyRegistry.v1` and never rewrites
one: loading it fails with
`registry/needs-migration: .genoacms/keys/public.json is genoacms.keyRegistry.v1, which this version of core does not read`,
so the instance signs and verifies nothing until the manifest is migrated outside it (D-10).

- Test: `packages/core/src/lib/script/signing/registry.server.test.ts`
- Level: unit

#### SIGNING.REGISTRY-7 · Signing with the current key

A process signs with the key its copy of the manifest names `current`. Before signing, it
reads the manifest again, and the policy, when its copy of either is at least 60,000 ms old or when
the process itself has since rotated or revoked a key (REGISTRY-3), or tried to and failed, or written
the policy (POLICY-2); it reads neither otherwise. A read that began before such a change of this process's own does not
count as one after it. Concurrent signings that find a copy stale read it once.

When the policy read is trusted and the current key's `createdAt` is at least
`subordinateKeyRotationDays` days ago, the process rotates (REGISTRY-3) and signs with the new key. A
failed rotation logs
`[genoacms:signing] key <keyId> is past its rotation interval but rotating failed; continuing with it. Cause: <message>`
and signs with the outgoing key. A damaged policy rotates nothing (POLICY-3), and neither does a
policy that cannot be read.

A process derives a subordinate key from its seed (`GENOACMS_SUBORDINATE_KEY_SEED_<keyId>`) once per
`keyId`, concurrent signings included, and reads that seed again only for a key it has not
derived. A missing seed for the current key fails the signing with
`signing/current-key-unavailable: the registry names <keyId> as current but its seed is not in the secret store`.

- Test: `packages/core/src/lib/script/signing/keyResolution.server.test.ts`
- Level: unit

### Verification by a consumer

#### SIGNING.VERIFY-1 · Resolving a key

To verify a document signed by a subordinate key, a verifier, core's and the SDK's alike, finds the
envelope's `keyId` in the manifest and refuses a key the manifest does not list or has revoked with
`key-unresolvable: <keyId> is unknown or revoked`, and one whose `alg` differs with ENVELOPE-6, both
before it fetches a key file. It then reads the key's file, refusing an absent one with
`key-file-absent: <keyId>` and one that does not match with REGISTRY-2, and only then checks the
signature (ENVELOPE-5). A verifier reads each key's file at most once, and remembers its verdict, but not
a failure to read it.

Core's verifier re-reads the manifest when its cached copy is at least 60,000 ms old, after this
process rotates or revokes a key (REGISTRY-7), or when it meets a `keyId` absent from its cached
manifest that is not within its 60,000 ms per-`keyId` negative cache. Unknown-key refreshes coalesce,
and two reads start at least `minRefreshIntervalMs` (5,000 ms) apart, so bursts of unknown key IDs
cannot amplify secret-store reads. A lookup that arrives during a read, or meets an old copy, gets
one more read after it, so a newly rotated key is never refused.
When the SDK's verifier re-reads the manifest is [`sdk.md`](sdk.md) SDK.READ-4.

- Test: `packages/core/src/lib/script/signing/keyResolver.test.ts`, `packages/core/src/lib/script/signing/registry.server.test.ts`, `packages/sdk/src/verify/client.test.ts`, `packages/sdk/src/verify/attacks.test.ts`, `packages/sdk/src/verify/interop.test.ts`
- Level: unit

#### SIGNING.VERIFY-2 · The consumer's mark

`new Verifier({ rootPublicKey, source, minimumRegistrySequence })` takes an optional
`minimumRegistrySequence`, an integer of at least 0, which the consumer reads from the secret
`GENOACMS_KEY_REGISTRY_SEQUENCE` (REGISTRY-4); any other value fails the constructor with
`TypeError: minimumRegistrySequence must be a non-negative integer`. The verifier refuses a manifest
whose sequence is below the highest of that value and every sequence it has accepted, with
`registry-rollback: sequence <sequence> is below <highest>`. Without the option, only manifests
loaded by the same verifier are compared. A manifest that a cache serves from before the mark was
written is refused, so a consumer that passes the mark reads the manifest uncached.

- Test: `packages/sdk/src/verify/client.test.ts`, `packages/sdk/src/verify/attacks.test.ts`
- Level: unit

#### SIGNING.VERIFY-3 · The SDK reads the manifest by REGISTRY-1

The SDK accepts a manifest only of the type `genoacms.keyRegistry.v2`, signed by the root
it was given, and by every rule of REGISTRY-1, refusing it whole otherwise.

- Test: `packages/sdk/src/verify/registry.test.ts`, `packages/sdk/src/verify/interop.test.ts`
- Level: unit

#### SIGNING.VERIFY-4 · Verifying a composition event

`verifier.compositionEvent(candidate: unknown): Promise<Verdict<CompositionEvent>>` verifies `candidate` as an
envelope of the type `genoacms.compositionWebhook.v1` signed by a subordinate key (VERIFY-1, ENVELOPE-5, ENVELOPE-6),
and then reads its payload by `webhooks.md` WEBHOOKS.EVENT-1, refusing one that does not match with
`composition-event-malformed: <what>`. It does not judge how old an event is or whether it was seen before:
`sentAt` and `deliveryId` are the receiver's to check. `compositionTreeDigest(tree)`, exported beside it,
answers WEBHOOKS.EVENT-2's digest of a tree, so that a receiver compares it with `treeDigest`. Both are exported
from `@genoacms/sdk/verify`.

- Test: `packages/sdk/src/verify/compositionEvent.test.ts`, `packages/sdk/src/verify/client.test.ts`
- Level: unit

### The security policy

#### SIGNING.POLICY-1 · The policy document

`.genoacms/security/policy.json` holds the security policy as a root-signed envelope of type `genoacms.securityPolicy.v2`. Its payload has these members and no other, each an integer within bounds except `fetchOrigins` and `webhookOrigins`:

| Member | Bounds | Governs |
| :-- | :-- | :-- |
| `sequence` | at least 1 | POLICY-2 (sequence and mark) |
| `subordinateKeyRotationDays` | 1 to 365 | when the current key rotates on use, REGISTRY-7 (signing with the current key) |
| `accessTokenMinutes` | 1 to 1440 | the lifetime of an access token |
| `grantCacheSeconds` | 0 to 300 | how long resolved grants are cached, ACCESS.RESOLUTION-4 (cached resolutions) |
| `refreshTokenDays` | 1 to 365 | the lifetime of a session |
| `maxFuel` | 1000 to 1,000,000,000 | guard ceilings compiled into a dynamic component |
| `maxDepth` | 8 to 10,000 | guard ceilings compiled into a dynamic component |
| `maxAllocation` | 1000 to 1,000,000,000 | guard ceilings compiled into a dynamic component |
| `fetchOrigins` | at most 64 origins (scheme, host, optional port) | origins a dynamic component may fetch from |
| `webhookOrigins` | at most 64 origins (scheme, host, optional port) | origins a composition webhook may target: COMPONENTS.COMPOSITION-18 (a composition's webhook URLs), WEBHOOKS.DELIVERY-1 (delivering an event) |
| `signInFailuresPerPair` | 1 to 100, default 5 | failed sign-ins per email and address, and per account on later steps, before refusal, CONTRACT.SIGNIN-8 (limits before any provider) |
| `signInFailuresPerAddress` | 1 to 10,000, default 50 | failed sign-ins from one address before refusal |
| `signInWindowMinutes` | 1 to 1,440, default 15 | how long a failed sign-in counts |

An origin is a string with scheme `https:` or `http:` that equals the origin a URL parser reads from it. A list naming one origin twice is refused.

A stored document omitting `signInFailuresPerPair`, `signInFailuresPerAddress`, or `signInWindowMinutes` stays valid and takes them from `host.security` or defaults, CONTRACT.SIGNIN-11 (sign-in limits are security policy). A stored document omitting `webhookOrigins` stays valid and takes it from `host.security.webhookOrigins`, or `[]`. The `/configuration/security` screen edits `webhookOrigins` under `Webhook origins`, just as it edits `fetchOrigins` under `Allowed origins`.

| Case | Condition | Outcome |
| :-- | :-- | :-- |
| First start | Nothing stored at the path and mark, POLICY-2 (sequence and mark), is absent or 0 | Writes the `security` stanza policy with sequence 1, conditionally if still absent |
| Missing after write | Nothing stored at the path and mark is above 0 | Policy is damaged, POLICY-3 (a damaged policy), with `policy-absent: nothing is stored, but the mark is <mark>` |
| Other read failure | Storage read fails with any other error | Failure propagates |

- Test: `packages/core/src/lib/script/securityPolicy/policy.test.ts`, `packages/core/src/lib/script/securityPolicy/policy.server.test.ts`, `packages/core/e2e/securityPolicy.test.ts`
- Level: unit, e2e

#### SIGNING.POLICY-2 · The policy's sequence and mark

Every write of the policy raises `sequence` to 1 more than the highest of the stored policy's
verified sequence (whether the stored policy was trusted, or damaged solely because the mark was
malformed) and the valid mark (treating a malformed mark as `0`), and is conditional on the version
of the document it read. The secret `GENOACMS_SECURITY_POLICY_SEQUENCE` is the mark, in REGISTRY-4's
format, written after the policy, overwriting a malformed value when repairing one. Reading a policy
whose sequence is below the mark makes it damaged (POLICY-3) with `policy-rollback: sequence <sequence>
is below the highest seen (<mark>)`; a higher one raises the mark.

- Test: `packages/core/src/lib/script/securityPolicy/policy.server.test.ts`, `packages/core/src/lib/script/signing/sequenceMark.server.test.ts`, `packages/core/e2e/securityPolicy.test.ts`
- Level: unit

#### SIGNING.POLICY-3 · A damaged policy

A stored policy is damaged when it is not JSON, does not verify with the root, is of another type,
`genoacms.securityPolicy.v1` included, breaks POLICY-1, is below the mark, is absent while the mark is
above 0 (POLICY-1), or when the mark cannot be read; the reason says which. When the stored policy's
root signature and payload verified and only the mark was malformed, the damaged result preserves
the policy's verified `sequence` so repairing cannot reset the sequence to `1`. A damaged policy is
left in place and never replaced except by an administrator. While it is damaged, or while storage
or secrets are unreachable for `accessPolicy()`:

- an access token issued lasts 1 minute and a session started lasts 1 day, and a process resolving
  grants while the policy is damaged or unreachable caches grants for 0 seconds (`authorization.md`
  ACCESS.RESOLUTION-4);
- publishing a component fails with `security-policy/damaged: <reason>. An administrator must
  rewrite it on /configuration/security.`;
- the current key does not rotate as it is used, and `/configuration/keys` says the policy could not
  be read (SCREEN-2);
- `/configuration/security` shows `The stored policy could not be read: <reason>` and `Until it is
  rewritten, sign-in runs on the strictest token lifetimes and nothing can be published. The values
  below are the defaults from genoa.config. Saving here replaces the stored document.`, offers those
  defaults to edit, and saving writes a policy by POLICY-2 (overwriting a malformed mark above any
  verified sequence), which ends the damage.

When the stored policy is damaged or unreachable, `accessPolicy()` returns `STRICTEST_ACCESS`:
`accessTokenMinutes: 1`, `refreshTokenDays: 1`, `grantCacheSeconds: 0`, `signInFailuresPerPair: 5`,
`signInFailuresPerAddress: 50`, and `signInWindowMinutes: 15`, so sign-in remains rate-limited
without locking an administrator out on a single mistyped password during recovery;
`governingPolicy()` fails closed.

- Test: `packages/core/src/lib/script/securityPolicy/policy.test.ts`, `packages/core/src/lib/script/securityPolicy/policy.server.test.ts`, `packages/core/src/lib/script/auth/auth.server.test.ts`, `packages/core/src/lib/script/auth/session.server.test.ts`, `packages/core/src/lib/script/components/publication/index.test.ts`, `packages/core/src/lib/script/signing/keyResolution.server.test.ts`, `packages/core/e2e/securityPolicy.test.ts`
- Level: unit, e2e

#### SIGNING.POLICY-4 · What root rotation writes to the policy

Rotating the root writes, unconditionally, the policy of the `security` stanza signed by the
new root, with the mark plus 1 as its sequence, then the mark. With
`authentication.passkeys` in the config, it also resets the passkey document (`passkeys.md` PASSKEYS.KEY-15).

- Test: `packages/core/src/lib/script/bootstrap.test.ts`
- Level: unit

### The key registry screen

#### SIGNING.SCREEN-1 · The screen

`/configuration/keys` is titled `Signing keys`. Loading it and both of its actions need
`config:keys:manage`. The configuration index, `/configuration`, shows a card `Signing keys`
linking to it only to a principal holding that permission. Loading creates the registry when the
instance has none. A registry that cannot be read answers 503 with its reason, not an empty list.

- Test: `packages/core/e2e/configuration.test.ts`
- Level: e2e

#### SIGNING.SCREEN-2 · What it shows

A card `Root trust anchor` shows the root key's algorithm, key id and public key in full, as
base64, and offers no control: nothing on the screen rotates the root. A card `Registry` shows the
registry's `sequence` and when the current key falls due for rotation, or that the security policy
could not be read. Under `Subordinate keys`, a card per key of the registry is headed by its key id
and shows its state, `current`, `superseded` or `revoked`, its algorithm and the moments it has
(`created at`, `superseded at`, `revoked at`). Exactly one key is `current`. The current key comes
first, the others newest first by creation.

- Test: `packages/core/src/lib/script/signing/user.server.test.ts`, `packages/core/e2e/configuration.test.ts`
- Level: unit, e2e

#### SIGNING.SCREEN-3 · Rotating

`Rotate` submits the form action `rotate` without asking: it mints a new current key, and the
outgoing key stays listed as `superseded`. It shows `Rotated. New signatures use the new key.`, or
`Key not rotated` with the reason. A refusal fails with 409 `{ reason }`.

- Test: `packages/core/e2e/configuration.test.ts`
- Level: e2e

#### SIGNING.SCREEN-4 · Revoking

Each key that is not `revoked` offers `Revoke`, which asks:
`Revoke <keyId>. Everything it ever signed stops verifying, including signatures made before now.`,
followed for the current key by `It is the current key, so a new one is minted first.`, and then
`Do this for a leaked key. For routine hygiene, rotate instead.` `No` submits nothing and leaves the
registry as it was. `Yes` submits the form action `revoke` with the field `keyId`: the key stays
listed as `revoked`, without `Revoke`, and the screen shows `Key revoked`, or `Key not revoked`
with the reason. Revoking the current key first mints a new current key, so exactly one key is
`current` afterwards. A missing or empty `keyId` fails with 400 `{ reason: 'key/id-required' }`, and
a refusal with 409 `{ reason }`.

- Test: `packages/core/e2e/configuration.test.ts`
- Level: e2e

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-1 | One permission for seeing and for acting | SCREEN-1 | [why](signing.background.md#d-1) |
| D-2 | The screen does not rotate the root | SCREEN-2 | [why](signing.background.md#d-2) |
| D-3 | Revoking states what it costs | SCREEN-4 | [why](signing.background.md#d-3) |
| D-4 | The manifest lists the keys, and each key has a file | REGISTRY-1, REGISTRY-2 | [why](signing.background.md#d-4) |
| D-5 | The manifest binds a key file by the full digest of its key | REGISTRY-1, REGISTRY-2 | [why](signing.background.md#d-5) |
| D-6 | The key file is not signed | REGISTRY-2 | [why](signing.background.md#d-6) |
| D-7 | A hard break to `genoacms.keyRegistry.v2` | REGISTRY-1, REGISTRY-6 | [why](signing.background.md#d-7) |
| D-8 | A signature verifies only under the algorithm its key was registered with | ENVELOPE-6 | [why](signing.background.md#d-8) |
| D-9 | Rollback beyond one session is the consumer's to stop | REGISTRY-4, VERIFY-2 | [why](signing.background.md#d-9) |
| D-10 | Migrating is not part of GenoaCMS | REGISTRY-6, POLICY-3 | [why](signing.background.md#d-10) |
| D-11 | The security policy has a sequence and a mark | POLICY-2, REGISTRY-4 | [why](signing.background.md#d-11) |
| D-12 | A policy that cannot be trusted fails closed | POLICY-3 | [why](signing.background.md#d-12) |
| D-13 | The copies signing uses last 60 s | REGISTRY-7 | [why](signing.background.md#d-13) |
| D-14 | One 60 s manifest cache serves signing and verification alike, only `ObjectNotFoundError` bootstraps a manifest, and repairing a malformed policy mark preserves the verified sequence | REGISTRY-3, REGISTRY-7, VERIFY-1, POLICY-2, POLICY-3 | [why](signing.background.md#d-14) |
| D-15 | Where a composition webhook may be sent is a list of its own in the policy | POLICY-1 | [why](signing.background.md#d-15) |
| D-16 | Delegated preview grants reuse `ML-DSA-65` and expire in 10 minutes | ENVELOPE-1, SDK.PREVIEW-4 | [why](signing.background.md#d-16) |

## Scenarios

### SIGNING.J-1a · An administrator opens the key screen

SCREEN-1, SCREEN-2.

```mermaid
sequenceDiagram
  actor A as Administrator
  participant C as Core
  participant S as Storage
  A->>C: GET /configuration
  C-->>A: the Signing keys card, for config:keys:manage (SCREEN-1)
  A->>C: GET /configuration/keys
  C->>S: read the key registry, creating it when absent
  S-->>C: the registry
  C-->>A: the root anchor, the sequence, the keys, current first (SCREEN-2)
```

### SIGNING.J-1b · A principal without the permission sees no card

SCREEN-1. The configuration index shows no
`Signing keys` card, and the screen and its actions refuse.

### SIGNING.J-2a · An administrator rotates the current key

SCREEN-3, REGISTRY-3.

```mermaid
sequenceDiagram
  actor A as Administrator
  participant C as Core
  participant S as Storage
  A->>C: Rotate (?/rotate)
  C->>S: write the new key's file (REGISTRY-3)
  C->>S: write the manifest with a new current key, the outgoing one superseded
  C-->>A: "Rotated. New signatures use the new key." (SCREEN-3)
```

### SIGNING.J-3a · An administrator declines to revoke

SCREEN-4. `No` in the confirmation submits nothing.

### SIGNING.J-3b · An administrator revokes a key

SCREEN-4, REGISTRY-3.

```mermaid
sequenceDiagram
  actor A as Administrator
  participant C as Core
  participant S as Storage
  A->>C: Revoke a key
  C-->>A: what revoking costs, and for the current key that a new one is minted first (SCREEN-4)
  A->>C: Yes (?/revoke keyId)
  opt the key is current
    C->>S: rotate first (SCREEN-3)
  end
  C->>S: write the manifest with the key revoked, then delete the key's file (REGISTRY-3)
  C-->>A: "Key revoked", the key listed as revoked, one key current (SCREEN-4)
```

### SIGNING.J-4a · An administrator repairs a damaged policy

POLICY-3.

```mermaid
sequenceDiagram
  actor A as Administrator
  participant C as Core
  participant S as Storage
  A->>C: sign in
  C->>S: read the policy
  S-->>C: a damaged policy (POLICY-3)
  C-->>A: signed in, on the strictest token lifetimes (POLICY-3)
  A->>C: publish a component
  C-->>A: security-policy/damaged: <reason> (POLICY-3)
  A->>C: GET /configuration/security
  C-->>A: the stored policy could not be read, and the configured defaults (POLICY-3)
  A->>C: save
  C->>S: write the policy one above the mark, then the mark (POLICY-2)
  A->>C: publish a component
  C-->>A: published
```

### SIGNING.J-4b · A restored older policy is detected

POLICY-2, POLICY-3. Someone puts back a policy the root
signed before the last save; the security screen shows `policy-rollback: …` and the instance runs as
in J-4a until the administrator saves.
