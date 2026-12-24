---
type: architecture
title: Signing in core
prefix: Y
codes: [KEY, ENV, REG, VFY, POL]
verified: 52b315c8
---

# Signing in core

## Design

### Role

How an instance makes its documents verifiable, and how anyone who holds the root public key checks
them: the signed envelope and what its signature covers (ENV), the key manifest and the key files
that name the subordinate keys (REG), how a consumer resolves a key and refuses an older manifest
(VFY), the security policy the root signs beside the manifest (POL), and the key registry screen at
`/configuration/keys`, where an administrator holding `config:keys:manage` rotates and revokes the
subordinate keys (KEY).

```mermaid
flowchart LR
  root["root key<br/>SLH-DSA-SHA2-128s (ENV-3)"] -->|signs, REG-1| manifest[".genoacms/keys/public.json<br/>the key manifest"]
  root -->|signs, POL-1| policy[".genoacms/security/policy.json<br/>the security policy"]
  regmark[("secret GENOACMS_KEY_REGISTRY_SEQUENCE")] -.->|REG-4, VFY-2| manifest
  polmark[("secret GENOACMS_SECURITY_POLICY_SEQUENCE")] -.->|POL-2| policy
  root -.->|its seed gives the key, PKY-1| passkeys["the passkey document"]
  manifest -->|digest binds, REG-2| keyfile[".genoacms/keys/public/&lt;keyId&gt;.json<br/>one key file per key"]
  keyfile -->|verifies, VFY-1| documents["manifests, page trees,<br/>publications, collection definitions"]
  screen["/configuration/keys (KEY)"] -->|rotate, revoke: REG-3| manifest
```

The key registry screen:

```
/configuration (index card, gated) ─▶ /configuration/keys
   load ──▶ registry + root anchor + rotation due   (503 when unreadable)
   Rotate ─────────────────▶ ?/rotate
   Revoke (per key) ─ confirm ─▶ ?/revoke keyId
```

Out of scope, and not yet specified: root rotation as a whole (`genoa rotate-root`, `cli.md`
CLI-9), of which REG-5 and POL-4 hold only what it writes; the bootstrap that creates the keys
(`secrets.md` REF-7); where seeds are kept; the session key derived from the root
(`signing/derivedKeys.ts`); and how each kind of document is read once its signature verifies, which
lives with the document (`authorization.md` MAN, `components.md` PUB and TRE).

### Use cases

```mermaid
flowchart LR
  admin[Administrator]
  subgraph core [GenoaCMS core]
    YJ1([See the signing keys])
    YJ2([Rotate the current key])
    YJ3([Revoke a key])
    YJ4([Repair a damaged security policy])
  end
  admin --- YJ1 & YJ2 & YJ3 & YJ4
  YJ2 -. extends .-> YJ1
  YJ3 -. extends .-> YJ1
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| YJ1 | See the signing keys | Administrator | |
| YJ2 | Rotate the current key | Administrator | |
| YJ3 | Revoke a key | Administrator | |
| YJ4 | Repair a damaged security policy | Administrator | POL-2, POL-3 |

### Scenarios

**YJ1a. An administrator opens the key screen.** KEY-1, KEY-2.

```mermaid
sequenceDiagram
  actor A as Administrator
  participant C as Core
  participant S as Storage
  A->>C: GET /configuration
  C-->>A: the Signing keys card, for config:keys:manage (KEY-1)
  A->>C: GET /configuration/keys
  C->>S: read the key registry, creating it when absent
  S-->>C: the registry
  C-->>A: the root anchor, the sequence, the keys, current first (KEY-2)
```

**YJ1b. A principal without the permission sees no card.** KEY-1. The configuration index shows no
`Signing keys` card, and the screen and its actions refuse.

**YJ2a. An administrator rotates the current key.** KEY-3, REG-3.

```mermaid
sequenceDiagram
  actor A as Administrator
  participant C as Core
  participant S as Storage
  A->>C: Rotate (?/rotate)
  C->>S: write the new key's file (REG-3)
  C->>S: write the manifest with a new current key, the outgoing one superseded
  C-->>A: "Rotated. New signatures use the new key." (KEY-3)
```

**YJ3a. An administrator declines to revoke.** KEY-4. `No` in the confirmation submits nothing.

**YJ3b. An administrator revokes a key.** KEY-4, REG-3.

```mermaid
sequenceDiagram
  actor A as Administrator
  participant C as Core
  participant S as Storage
  A->>C: Revoke a key
  C-->>A: what revoking costs; for the current key, that a new one is minted first (KEY-4)
  A->>C: Yes (?/revoke keyId)
  opt the key is current
    C->>S: rotate first (KEY-3)
  end
  C->>S: write the manifest with the key revoked, then delete the key's file (REG-3)
  C-->>A: "Key revoked", the key listed as revoked, one key current (KEY-4)
```

**YJ4a. An administrator repairs a damaged policy.** POL-3.

```mermaid
sequenceDiagram
  actor A as Administrator
  participant C as Core
  participant S as Storage
  A->>C: sign in
  C->>S: read the policy
  S-->>C: a damaged policy (POL-3)
  C-->>A: signed in, on the strictest token lifetimes (POL-3)
  A->>C: publish a component
  C-->>A: security-policy/damaged: <reason> (POL-3)
  A->>C: GET /configuration/security
  C-->>A: the stored policy could not be read, and the configured defaults (POL-3)
  A->>C: save
  C->>S: write the policy one above the mark, then the mark (POL-2)
  A->>C: publish a component
  C-->>A: published
```

**YJ4b. A restored older policy is detected.** POL-2, POL-3. Someone puts back a policy the root
signed before the last save; the security screen shows `policy-rollback: …` and the instance runs as
in YJ4a until the administrator saves.

### Decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| YU1 | 2026-11-01: this document starts with the key registry screen only, so that the browser tests that check it carry statement IDs (RFC-0045). The rest of signing is specified later, in its own RFCs. | KEY-1 to KEY-4 |
| YU2 | 2026-11-25: the key manifest lists the keys and each public key moves to a file of its own, fetched only by a verifier that needs it (YF5). The manifest binds each file by the full SHA-256 of its key. The new manifest is a new document type, `genoacms.keyRegistry.v2`, and nothing reads the old one: core refuses it (REG-6). Migrating stored documents is not part of GenoaCMS: the only deployments are the author's, migrated by a script of the author's own. A revoked key's file is deleted. A consumer MAY pass the secret mark of the manifest's sequence to the SDK, so the mark's name and format become part of the contract (YF6). The envelope's algorithm must be the one its key was registered with (YF2). RFC-0048. | YD4 to YD10; ENV-6, REG-1 to REG-6, VFY-1 to VFY-3 |
| YU3 | 2026-11-25: the security policy carries a sequence with a secret mark of its own, like the manifest (YF3). A policy that cannot be trusted fails closed: sign-in keeps working with the strictest token lifetimes and grant cache, and everything else the policy governs refuses until an administrator rewrites the policy on the security screen (YF4, YF8). RFC-0049. | YD11, YD12; POL-1 to POL-4 |
| YU4 | 2026-11-28: signing with the current key keeps the process's copy of the manifest and the policy for up to 60 s, and derives each subordinate key from its seed once per process, so that a signed write costs no secret-store or storage round trip while the copies are fresh. Up to 60 s, a process signs with the key current when it last read the manifest and notices a key fallen due that late; a rotation or revocation elsewhere reaches it within the same 60 s, where today it may never (YF10). Asked for by the activity record, which signs on every change (`activity.md` AD5). RFC-0053. | YD13; REG-7, POL-1 |
| YU5 | 2026-11-29: a rotation or a revocation by this process counts as a change of its own once it has begun, whether it succeeds or fails, so the next signing reads the manifest and the policy again (YF12). REG-7 stops saying that a seed is read again for a key the process has revoked: a revoked key is never current again (REG-1, REG-3), so no signing observes it (YS1). RFC-0053. | REG-7 |
| YU6 | 2026-12-11, RFC-0056. Verification shares the 60 s manifest cache with signing, so revocations from other processes take effect within 60 s and random key IDs cannot exhaust a refresh budget (`collections.md` OF27, OF28). `loadRegistry` treats only `ObjectNotFoundError` as an absent manifest (YF13). Saving on `/configuration/security` repairs a malformed `GENOACMS_SECURITY_POLICY_SEQUENCE` mark by overwriting it (YF9). `packages/core/genoa.config/development.ts` intentionally stays on the `genoacms` bucket for local dev; `test.ts` moves to the dedicated test bucket `genoacms-tests` (YF7). | YD14; REG-3, REG-7, VFY-1, POL-2, POL-3 |
| YU7 | 2026-12-13, RFC-0065. The security policy carries `webhookOrigins`, the origins a page webhook may be sent to, bounded as `fetchOrigins` is and empty by default, edited on the security screen in a list of its own. A stored policy without it stays valid and takes it from the `security` stanza, as AUTHN-11 does for the sign-in limits, so no new document type. The SDK verifies a page event (`webhooks.md` EVT-1) and computes the digest of a tree. | YD15; POL-1, VFY-4 |
| YU8 | 2026-12-14: `packages/core/genoa.config/development.ts` uses a bucket of its own, `genoacms-dev`, superseding YU6 for development. Sharing `genoacms` let a local login fail once production rotated its key into Secret Manager, and let local work rotate production keys and edit production content (YF7). The site media bucket `genoacms-public` stays shared. | YF7; REG-3 |
| YU9 | 2026-12-15, RFC-0072: A subordinate `ML-DSA-65` key may sign a short-lived `genoacms.previewGrant.v1` envelope delegating draft signing for one page to an ephemeral browser `ML-DSA-65` keypair. No new algorithm is added, and nothing is written to storage. | YD16; ENV-1, `sdk.md` PRV-4, `components.md` DRF-1 |

**YD1. One permission for seeing and for acting (KEY-1).** There is no read permission for the
keys.
*Why:* the registry is published, since every consumer fetches it to verify anything, so a read
permission would withhold nothing.
*Cost:* a principal who should only watch rotation needs the permission that also rotates.

**YD2. The screen does not rotate the root (KEY-2).** Root rotation is `genoa rotate-root`.
*Why:* replacing the root strands every deployed consumer until it is rebuilt with the new anchor,
so it belongs with whoever can redeploy them, not behind a browser session.
*Cost:* an operator who needs to replace the root needs the CLI and the production config.

**YD3. Revoking states what it costs (KEY-4).** The confirmation says that every signature the
key ever made stops verifying.
*Why:* the word "revoke" does not say that revocation reaches backwards, and an administrator who
learns it afterwards has already lost those signatures.
*Cost:* none beyond a longer confirmation.

**YD4. The manifest lists the keys, and each key has a file (REG-1, REG-2).** The manifest carries
each key's id, algorithm, digest and moments, and no key; the key is in
`.genoacms/keys/public/<keyId>.json`.
*Why:* an ML-DSA-65 public key is 1952 bytes, 2604 in base64, and every entry the registry ever
held stays in it, so every consumer downloaded every key the instance ever made in order to verify a
page signed by one of them (YF5). A key file never changes once written, so a consumer caches it
without expiry, and only the manifest, which changes on every rotation, has to be fetched fresh.
*Cost:* a verifier makes one more request per key it has not seen, after the manifest and before
the first signature it checks with that key.

**YD5. The manifest binds a key file by the full digest of its key (REG-1, REG-2).** Not by the
key id.
*Why:* the key file is not signed, so anyone who can write the storage can replace it, and the key
id is 64 bits of SHA-256 (ENV-4). Finding a second key with the same id is a second-preimage search
of about 2^64 hash evaluations classically and about 2^32 with Grover's algorithm, the same quantum
adversary the post-quantum algorithms are chosen against. The full 256-bit digest leaves about
2^256 classically and 2^128 with Grover. A new key id would have invalidated every signature already
made, since the key id is signed into each (ENV-2), so the key id stays a name and the digest
becomes the binding.
*Cost:* 64 hexadecimal characters per entry, and a verifier hashes each key file before using it.

**YD6. The key file is not signed (REG-2).**
*Why:* the root-signed manifest already binds it through the digest, and a signature of its own
would add 3309 bytes of ML-DSA-65 or 7856 of SLH-DSA-SHA2-128s to a file of about 2.7 KB, and a
second key to trust for it.
*Cost:* a key file proves nothing on its own; it is read only with the manifest that names it.

**YD7. A hard break to `genoacms.keyRegistry.v2` (REG-1, REG-6).** No version of core or of the
SDK reads both manifests.
*Why:* a verifier that accepts two formats has two paths to keep right, and the attacker chooses
which one it takes. Keeping the old format beside the new one would also keep its cost (YF5) for
every consumer that did not update.
*Cost:* the CMS, its consumers and the stored manifest change together. Between the migration of
the stored manifest and the redeployment of a consumer, that consumer verifies nothing.

**YD8. A signature verifies only under the algorithm its key was registered with (ENV-6).**
*Why:* YF2. The envelope's `alg` is chosen by whoever wrote the envelope, and signing it with the
payload does not help, because under an algorithm whose signatures can be produced without the
private key the forger signs the rewritten header too.
*Cost:* none: a key used under another algorithm is a different key, with another id.

**YD9. Rollback beyond one session is the consumer's to stop (REG-4, VFY-2).** The SDK refuses a
manifest whose sequence is below a mark the consumer supplies.
*Why:* a signature says who signed a document, not when, so a verifier that keeps no state accepts
any manifest the root ever signed, and an older manifest undoes the revocations made after it (YF6).
Closing that needs either time, a signed statement that expires, or a party online that the verifier
trusts. GenoaCMS has no scheduler to re-sign an expiring statement, and the author ruled out adding
one now. The secrets service is already trusted with the mark, and a consumer that renders on a
server, or has one, can read the mark there and hand it to the code that verifies.
*Cost:* a consumer that passes no mark is protected only within one verifier: on a fresh load it
accepts a manifest any older than the mark, revocations undone. The mark's secret name and format
become a contract (REG-4), and a consumer that reads the mark needs read access to that one secret.

**YD10. Migrating is not part of GenoaCMS (REG-6, POL-3).** Core reads only the current types and
rewrites no stored document of an earlier one.
*Why:* the only deployments are the author's, so a migration command would be code kept for one
use, and a CMS that rewrote a trust document it could not read would also rewrite one an attacker
damaged.
*Cost:* a deployment of an earlier version has no supported path forward. A core deployed before its
stored documents are migrated refuses the manifest, so it signs and verifies nothing, and reads the
policy as damaged.

**YD11. The security policy has a sequence and a mark (POL-2).** As the manifest has (REG-4), in
a secret of its own.
*Why:* YF3. Without a sequence, every policy the root ever signed verifies, so anyone who can write
the storage can put back the loosest one an instance ever had.
*Cost:* a second secret, written on every change of the policy.

**YD12. A policy that cannot be trusted fails closed (POL-3).** It is not replaced by the
configured defaults.
*Why:* YF4. The configured defaults may be looser than the values an administrator set, and
whoever damaged the document would get them. Sign-in has to keep working, or nobody could reach the
screen that repairs the policy, and the strictest bounds of the values it reads cost only
convenience. The rest the policy governs has no strictest value that is safe to act on: a
publication compiles the guard ceilings and the fetch allowlist into a signed artifact that outlives
the damage.
*Cost:* while the policy is damaged, an access token lasts a minute, a session a day, grants are
resolved on every request, nothing is published, and the current key does not rotate when due.
Anyone who can write the storage can put an instance into this state, as they could already stop it
by deleting its documents.

**YD13. The copies signing uses last 60 s (REG-7).** Not until something invalidates them.
*Why:* a copy kept until this process changes it never learns of a change made by another
instance, which is how YF10 arises; re-reading on every signature costs a storage read, a root
signature check and two secret reads (`activity.md` AD5). 60 s matches how long the resolver
remembers a key shown to be absent (`keyResolver.ts`, `DEFAULT_MISS_TTL_MS`), and is far below
the shortest rotation interval, a day (POL-1).
*Cost:* for up to 60 s after another instance rotates, this one signs with the outgoing key, which
still verifies (REG-3); after another instance revokes the key this one signs with, the signatures
of those 60 s do not verify (VFY-1). A derived key stays in memory for the life of the process.

**YD14. One 60 s manifest cache serves signing and verification alike, only `ObjectNotFoundError` bootstraps a manifest, and repairing a malformed policy mark preserves the verified sequence (REG-3, REG-7, VFY-1, POL-2, POL-3).** `KeyResolver` enforces a 60 s max age on its cached manifest, replaces its hard-refusing unknown-key refresh budget with a coalesced minimum refresh interval (waiting/coalescing rather than refusing valid keys so random key IDs cannot amplify Secret Manager reads or deny a newly rotated key), and keeps the 60 s per-`keyId` negative cache. `loadRegistry` marks `absent: true` only when `isNotFound(error)`; any other read failure propagates without minting keys. When `GENOACMS_SECURITY_POLICY_SEQUENCE` is malformed (`MarkFormatError`) but the stored policy's root signature and payload verified, `StoredPolicy` carries `verifiedSequence`, and `writePolicy` writes `Math.max(verifiedSequence ?? 0, 0) + 1` (preventing sequence reset to `1` and rollback replay of older policies) before overwriting the secret mark.
*Why:* OF27, OF28, YF9, YF13. Keeping a TTL-less verifier cache beside REG-7's 60 s cache let revocations from other instances go unseen indefinitely and let random key IDs exhaust the refresh budget; treating any storage failure as absence minted orphaned seeds and key files on every outage; resetting `sequence` to `1` when only the mark was malformed would allow replaying an older signed policy at `sequence >= 2`.
*Cost:* verification may accept a key revoked on another instance for up to 60 s (bounded, instead of forever); unknown-key lookups arriving within the minimum refresh interval wait for the coalesced refresh; if both the stored policy AND the mark are unreadable/malformed at once, saving resets the sequence to `1` (the only case where no verified sequence exists).

**YD15. Where a page webhook may be sent is a list of its own in the policy (POL-1).** Not
`fetchOrigins`, and not a setting of the webhooks screen.
*Why:* the server sends the request from inside the deployment, to a URL a publisher typed into an
unsigned page entry, so the list is the bound on where the deployment's network can be reached from
the CMS (SSRF), and belongs with the other bounds the root signs. `fetchOrigins` says where a
component's code may reach from a visitor's browser: another party, another risk, and a component
compiled against it carries the list in its signed bundle.
*Cost:* two origin lists on one screen. A stored policy without `webhookOrigins` takes the stanza's,
so an instance that has run before gets an allowlist nobody saved there until an administrator saves
the policy; and a core older than RFC-0065 reads a policy saved with the member as damaged
(`policy has unexpected fields`).

**YD16. Delegated preview grants reuse `ML-DSA-65` and expire in 10 minutes (ENV-1, `sdk.md` PRV-4).** The browser generates an ephemeral `ML-DSA-65` keypair in memory, and the server signs its public key in `genoacms.previewGrant.v1` scoped to one page for 10 minutes (SDK ceiling 15 minutes).
*Why:* Both core and `@genoacms/sdk` already ship `@noble/post-quantum` (`ML-DSA-65`), where key generation, signing, and verification take only a few milliseconds in JS. Reusing `ML-DSA-65` keeps end-to-end post-quantum verification with zero new algorithms, zero Web Crypto browser quirks, and no shared secret in consuming sites.
*Cost:* A grant carries a 2604-character base64 public key plus its subordinate signature in the preview channel, and the editor refreshes the grant every ~9 minutes while open.

### Findings

| # | Finding | State |
| :-- | :-- | :-- |
| YF1 | **A secret write may restart the dev server mid-request.** In 2026-08 the development secrets adapter wrote `.env`, Vite restarted on the change and killed the request: rotating reported a failure, and revoking succeeded while reporting one. It was fixed with `envDir: false` in `packages/core/vite.config.ts` (`b0760979`), which `f9a432c6` removed when the development store moved to `.genoacms/secrets.env`. The guard test `tests/README.md` names does not exist. Whether a secret write restarts the dev server today is not verified; the e2e suite serves the build and cannot see it. | open: not verified |
| YF2 | *History.* **A verifier checks a signature with the algorithm the envelope names, not the one its key was registered with.** The key registry records each key's `alg`, but neither the core verifier (`verify` in `packages/core/src/lib/script/signing/envelope.ts`, called by `signedDocument.server.ts` for subordinate keys and the root) nor the SDK's (`verifyEnvelope` in `packages/sdk/src/verify/envelope.ts`, called by `client.ts`) compares the envelope's `alg` with it. Signing `alg` with the payload does not close this: under an algorithm whose signatures can be produced without the private key, the forger signs the rewritten header too. Not exploitable today, because the only registered algorithms are ML-DSA-65 and SLH-DSA-SHA2-128s, neither can be forged without the private key, and a key read under the other scheme fails to verify. Registering a weaker algorithm would open it. No statement specified the check until YU2 (ENV-6). Found 2026-11-20 by reading both verifiers. | fixed, RFC-0048 (`0d2fa496`) |
| YF3 | *History.* **An older security policy verifies until the root key is replaced.** The policy document (`.genoacms/security/policy.json`) carries no sequence number, unlike the key registry, and `readStoredPolicy` in `packages/core/src/lib/script/securityPolicy/policy.server.ts` checks only the root signature, the document type and the bounds (`readRootSignedDocument` in `signing/signedDocument.server.ts`). Anyone who can write the storage can put back a policy the root signed earlier, with a longer rotation interval or token lifetime, higher guard ceilings or a wider fetch origin allowlist, and the instance uses it; the next publication compiles its ceilings and allowlist into a signed artifact. The root key is replaced rarely, so in practice every policy an instance has ever stored stays valid. No statement specified the policy until YU3 (POL-2). Found 2026-11-21 by reading `policy.server.ts` and `signedDocument.server.ts`. | fixed, RFC-0049 (`15f94f50`) |
| YF4 | *History.* **Damaging the security policy puts the instance on the configured defaults, which may be looser than the stored values.** A stored policy that is not JSON, fails its root signature or fails `parseSecurityPolicy` is left in place and `readStoredPolicy` returns `defaultPolicy()`, the `security` stanza of `genoa.config` with its own defaults, logging a warning and reporting `degraded` to the administration screen. Anyone who can write the storage can therefore undo every value an administrator tightened at runtime by corrupting one object, without any key; the module's own reason for not replacing the document (a relaxed setting the administrator did not choose) applies to the fallback as well. No statement specified the policy until YU3 (POL-3). Found 2026-11-21 by reading `policy.server.ts`. | fixed, RFC-0049 (`15f94f50`) |
| YF5 | *History.* **Every consumer downloads every key the instance ever made, 161 KB, to verify a page signed by one.** On 2026-11-25 the live registry held 55 keys (1 current, 30 superseded, 24 revoked) at sequence 80, and measured 160,892 bytes; the root signature is 10,476 of them and the public keys, 2604 base64 characters each, almost all the rest. Rotation never removes an entry and revocation keeps one, so the document only grows, and a revoked key, which verifies nothing, costs as much as the current one. The page the demos render is signed by one key. No statement constrained the registry's form. Found 2026-11-25 profiling the demos' page load. | fixed, RFC-0048 (`0d2fa496`) |
| YF6 | **A consumer accepts an older key registry on every fresh load, undoing every revocation made since.** The SDK keeps the highest sequence it has seen in the `Verifier` instance only (`#highWaterMark` in `packages/sdk/src/verify/client.ts`), so a browser that loads a page starts from 0 and accepts any registry the root ever signed. Anyone who can write the storage, or answer for it, and kept an older registry can serve it, and every key revoked since verifies again. Core is not affected: it checks the registry against the mark in the secrets service (`registrySequence.server.ts`). No statement specified the SDK until YU2 (VFY-2). Found 2026-11-25 while designing YU2. | narrowed, RFC-0048 (`0d2fa496`): open for a consumer that passes no mark (YD9) |
| YF7 | **Running core with its development config rotates and revokes the production instance's keys, and leaves the production instance a current key whose seed it does not have.** `packages/core/genoa.config/development.ts` and `test.ts` name the bucket `genoacms`, which `production.ts` serves, with `@genoacms/adapter-secrets-env` as the secrets store instead of Secret Manager. A key minted from the dev server is published to the production registry while its seed is written to the developer's `.genoacms/secrets.env`, so production cannot sign with it (`signing/current-key-unavailable`) until it rotates again, and the registry sequence's mark is kept twice, in the local file and in Secret Manager, each catching up on its own. The 55 keys of YF5 were made from 2026-08-16 to 2026-08-29, rotated and then revoked 2 to 3 seconds later, the pattern of the key screen's browser test. `test.ts` reaches no service under the unit tests (`docs/README.md`, *Test levels*). No statement is contradicted. Found 2026-11-25 tracing YF5. | fixed: RFC-0056 (`08a98222`) moved `test.ts` to `genoacms-tests`, and `development.ts` moved to `genoacms-dev` (YU8) |
| YF8 | *History.* **A failed read of the security policy runs the instance on the configured defaults and reports nothing.** `readStoredPolicy` treats every failure of `getInternalObjectStringVersioned` as an absent document and calls `createDefaultPolicy`, which writes with `ifAbsent`; when the document exists, the write's precondition fails, the error is swallowed, and `defaultPolicy()` is returned with no `degraded` reason and no warning. A storage outage, a permission error or a timeout therefore has the effect of YF4 without its notice. Found 2026-11-25 reading `policy.server.ts` for YU3. | fixed, RFC-0049 (`15f94f50`) |
| YF9 | *History.* **A malformed policy mark leaves the policy damaged with no repair from the security screen.** Breaks POL-3: saving on `/configuration/security` is to end the damage. Cause: when `GENOACMS_SECURITY_POLICY_SEQUENCE` does not match REG-4's format, reading the policy is damaged with `policy-sequence/unreadable`, as POL-3 says, but `writePolicy` in `packages/core/src/lib/script/securityPolicy/policy.server.ts` reads the mark to compute the next sequence (POL-2) and refuses with the same error, so the screen reports it and writes nothing; only rewriting the secret by hand ends it. No statement says what a write does with a malformed mark. Found 2026-11-26 implementing RFC-0049. | fixed, RFC-0056 (`08a98222`) |
| YF10 | *History.* **An instance whose current key is revoked by another instance fails every signed write until it restarts.** No statement is contradicted: none says how long a process keeps the manifest. Cause: `KeyResolver` in `packages/core/src/lib/script/signing/keyResolver.ts` keeps the manifest until this process rotates or revokes, or meets a `keyId` it does not know; `getCurrentSigningKey` in `keyResolution.server.ts` takes `current` from that copy, and revoking deletes the key's seed (REG-3), so `loadSubordinateKey` finds none and signing fails with `signing/current-key-unavailable`. Publishing, saving a page tree and every other signed write fail on that instance until it reads the manifest again. Found 2026-11-28 designing REG-7. | fixed, RFC-0053 (`d215483c`) |
| YF11 | **No test would notice this process signing with a key it revoked, rotating on every signing for 60 s, or a late manifest read making a revoked key resolve again.** Breaks nothing today, and leaves REG-7 and VFY-1 unchecked where they matter. Cause: each of these mutations of `keyResolution.server.ts` and `keyResolver.ts` passes every test of `keyResolution.server.test.ts` and `keyResolver.test.ts`: dropping the invalidation in `revokeSubordinateKey`; rotating when due without marking the state stale; dropping `KeyResolver`'s guard on a read begun before an invalidation; retrying a superseded refresh once instead of until it is current; swallowing a failed manifest read. No test signs after this process revokes, signs twice after a rotation when due, answers a late read after the read that replaced it, writes the policy while a refresh is in flight, or fails a manifest read. Also unchecked: a superseded refresh clearing a newer one's handle, the policy read skipped after a superseded manifest read, `getRegistry` right after a rotation, and the manifest reads of the first two caching tests. Found 2026-11-29 by the falsification audit of RFC-0053 (YS1). REG-7, VFY-1. | fixed, RFC-0053 (`64aa40c6`, `e4513f5a`) |
| YF12 | **A revocation that fails after writing the manifest leaves this process signing with the revoked key, and accepting its signatures, for up to 60 s.** Breaks REG-7: a process reads the manifest again once it has revoked a key. Cause: `revokeSubordinateKey` in `packages/core/src/lib/script/signing/keyResolution.server.ts` clears the resolver and marks the signing state stale only after `revokeAndPublish` resolves, and REG-3 writes the manifest before it deletes the key file and the seed, so a failed deletion rejects with the manifest already changed. A rotation that fails after writing its manifest, as when revoking the current key rotates first, is the same. Found 2026-11-29 by the falsification audit of RFC-0053 (YS1). REG-7, REG-3. | fixed, RFC-0053 (`3562472c`) |
| YF13 | *History.* **Every failed read of the manifest leaves a key seed and a key file behind that no manifest names.** No statement is contradicted: REG-3 says when a key is minted, not what a failed read does. Cause: `loadRegistry` in `packages/core/src/lib/script/signing/registry.server.ts` reports any read error as an absent manifest, so `loadOrBootstrapRegistry` mints a subordinate key, writes its seed and its key file, then fails its `ifAbsent` manifest write and reads the stored manifest again. A storage outage or a permission error therefore writes a secret and an object for each manifest read that fails, and the read succeeds only if the second one does. Found 2026-11-29 writing the tests of YF11. REG-3. | fixed, RFC-0056 (`08a98222`) |

### History

*History.* The key registry screen dates from 2026-08. Until 2026-11-01 only the code,
`signing/README.md` and `packages/core/tests/keys.spec.ts`, a Playwright suite that ran nowhere
(`build.md` PF32), described it. RFC-0045 wrote KEY-1 to KEY-4 from the code and moved that suite to
`packages/core/e2e/`.

*History.* Until 2026-11-25 this document covered the key registry screen only, and the envelope,
the algorithms, the key ids and the registry were described by the code and `signing/README.md`.
ENV-1 to ENV-5 were then written from the code at `8acedc65`, unchanged, and REG, VFY and POL
specify YU2 and YU3. The registry they replace, `genoacms.keyRegistry.v1`, held each key's public
key in the entry and was the only document of the chain besides the policy.

### Verification

- **`unit`.** The order and the states of the keys (KEY-2) in
  `packages/core/src/lib/script/signing/keyAdministration.test.ts`; rotation and revocation in
  `registry.test.ts` and `user.server.test.ts`.
- **`e2e`.** `packages/core/e2e/configuration.test.ts` serves core built with `genoa.config/e2e.ts`, in an
  instance of the run's own, created at its start and removed at its end, and drives the screen as
  an administrator. Revocation is permanent, so the test that revokes rotates first and revokes the
  key it just superseded, which signed nothing the rest of the run reads.
- ENV-1 to ENV-5 are checked by the tests of `envelope.test.ts`, `canonical.test.ts`,
  `algorithms.test.ts` and `keyId.test.ts` in core and of `packages/sdk/src/verify/`, none of which
  carries their IDs yet.

**YS1.** 2026-11-29, falsification audit of REG-7, POL-1 and VFY-1 as RFC-0053 changed them
(`d215483c`), by an agent that wrote none of the code, with 34 mutations of `keyResolution.server.ts`,
`keyResolver.ts` and `securityPolicy/user.server.ts` run against `keyResolver.test.ts` and
`keyResolution.server.test.ts`. 24 fail a test; two change nothing observable (`forgetRevoked`, and
`KeyResolver` clearing its own `#inFlight`). Counterexamples: YF11, YF12. It also found REG-7 saying
"older than" and "more than" where the code reads "at least", corrected in `e2491a58`, and a clause
no signing can observe (YU5).

**YS2.** 2026-12-12, falsification audit of REG-3, VFY-1, POL-2, POL-3, and `collections.md` COL-7
as RFC-0056 changed them (`5aff13e1`), by an agent that wrote none of the code (part of the
97-mutation RFC-0056/0057 pass). Found one cache defect in `KeyResolver.#refreshedEntry`: a lookup
for a newly rotated key that joined an already in-flight refresh begun before rotation could be
negatively cached as absent (`VFY-1`, `COL-7`). Fixed in `8f3747a9` by retrying once on a fresh
refresh begun after arrival before recording absence, and closing the default-timing and
`accessPolicy()` configuration-fault test gaps (`keyResolver.test.ts`, `policy.server.test.ts`).

## Specification

### The signed envelope

#### ENV-1 · The envelope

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
as `genoacms.roles.v1` (`authorization.md`), `genoacms.pageTree.v1` (`components.md`) or
`genoacms.activityEntry.v1` (`activity.md`). `signature` is standard base64 (RFC 4648 §4) with
padding, and is read strictly: a value that does not re-encode to the same string is not base64. An
envelope is refused, before its signature is checked, when it is not an object
(`envelope-not-an-object`), names another algorithm (`envelope-unknown-algorithm: <alg>`), has no
key id (`envelope-missing-key-id`), names a type the verifier does not know
(`envelope-unknown-type: <type>`), has no string `signature` (`envelope-missing-signature`) or has
no `payload` (`envelope-missing-payload`).

- Test: `packages/core/src/lib/script/signing/envelope.test.ts`
- Level: unit

#### ENV-2 · What the signature covers

The signature is made over the 32-byte SHA-256 digest of the UTF-8 bytes of the RFC 8785 (JCS)
canonical form of `{ alg, keyId, type, payload }`, with the envelope's own values. Signing refuses a
payload JCS cannot represent, and one that would canonicalize to something other than what was
given, with `unsignable-payload: <path> …`: `undefined` anywhere, a number that is not finite, a
function, symbol or bigint, an object that is neither a plain object nor an array, and a circular
reference. An unset optional member is omitted, never `undefined` or `null`.

- Test: `packages/core/src/lib/script/signing/envelope.test.ts`, `packages/core/src/lib/script/signing/canonical.test.ts`
- Level: unit

#### ENV-3 · The algorithms

The root key is SLH-DSA-SHA2-128s (FIPS 205) and signs only the key manifest and the security
policy. The passkey document is signed with an ML-DSA-65 key of its own, computed from the root seed (`passkeys.md` PKY-1).
**New** (RFC-0089): until then the root signs it. Every subordinate key is ML-DSA-65 (FIPS 204) and signs every other document. Both sign
hedged, with fresh randomness, so signing one digest twice gives two signatures. A key pair is
derived from a seed, which is all that is kept secret:

| | public key | signature | seed |
| :-- | --: | --: | --: |
| SLH-DSA-SHA2-128s | 32 bytes | 7856 bytes | 48 bytes |
| ML-DSA-65 | 1952 bytes | 3309 bytes | 32 bytes |

- Test: `packages/core/src/lib/script/signing/algorithms.test.ts`
- Level: unit

#### ENV-4 · Key ids

A key id is the first 16 characters of the lowercase hexadecimal SHA-256 of the raw public key: 64
bits. It names a key and is never assigned.

- Test: `packages/core/src/lib/script/signing/keyId.test.ts`
- Level: unit

#### ENV-5 · Verifying an envelope

A verifier is given the envelope, the type it asked for and a public key. After ENV-1's checks it
refuses an envelope whose type is another (`envelope-wrong-type: expected <type>, found <type>`),
whose signature is not base64 (`envelope-signature-not-base64`), whose payload JCS cannot represent
(`envelope-payload-uncanonicalizable: <message>`), and whose signature does not verify under the
envelope's algorithm and the given key over the digest of ENV-2 (`envelope-signature-invalid`).
Only then is the payload read. A malformed key or signature is a signature that does not verify,
never an exception.

- Test: `packages/core/src/lib/script/signing/envelope.test.ts`
- Level: unit

#### ENV-6 · The registered algorithm

A verifier also refuses an envelope whose `alg` is not the algorithm its key was
registered with, after the type and before the signature:
`envelope-algorithm-mismatch: <keyId> is registered for <registered>, the envelope names <alg>`. A
subordinate key is registered with the `alg` of its manifest entry (REG-1); the root with
SLH-DSA-SHA2-128s. **New** (RFC-0089): the key of the passkey document counts as registered with ML-DSA-65 (`passkeys.md` PKY-1).

- Test: `packages/core/src/lib/script/signing/envelope.test.ts`, `packages/sdk/src/verify/client.test.ts`
- Level: unit

### The key manifest and the key files

#### REG-1 · The key manifest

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
its first 16 (ENV-4). The moments are milliseconds since the Unix epoch. A manifest is accepted
whole or refused whole, with a reason naming the first rule it breaks: an object with exactly these
members, each entry too; `sequence` an integer of at least 1; `keys` not empty; no key id listed
twice; each `alg` the subordinate algorithm, ML-DSA-65; each `digest` 64 lowercase hexadecimal
characters beginning with its `keyId`; each moment an integer of at least 0, or omitted, never
`null`; `current` listed, and neither superseded nor revoked. Every key the manifest has ever listed
stays listed; a key is current, superseded (`supersededAt`, it still verifies) or revoked
(`revokedAt`, it verifies nothing).

- Test: `packages/core/src/lib/script/signing/registry.test.ts`, `packages/sdk/src/verify/registry.test.ts`, `packages/sdk/src/verify/interop.test.ts`
- Level: unit

#### REG-2 · The key files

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
its `publicKey` is base64 of the length the algorithm gives (ENV-3), and the SHA-256 of that key is
the entry's `digest`; otherwise it is refused with
`key-file-mismatch: <keyId> <member> does not match the key manifest`. A key file is written once
and its bytes never change, so a consumer MAY cache it without expiry. The manifest changes with
every rotation and revocation.

- Test: `packages/core/src/lib/script/signing/keyFile.test.ts`, `packages/sdk/src/verify/attacks.test.ts`, `packages/sdk/src/verify/interop.test.ts`
- Level: unit

#### REG-3 · Rotating and revoking

Rotating mints a key, then writes its key file only when no file is at its path, then the
manifest with the new key current and the outgoing one superseded, conditional on the version of
the manifest it read, then the mark (REG-4). An existing key file with the same bytes counts as
written; one with other bytes fails the rotation with `registry/key-file-conflict: <keyId>` and
writes no manifest. Revoking writes the manifest with the key revoked, conditional on the version
read, then the mark, then deletes the key's file and its seed; a key file already gone is not an
error. Revoking the current key rotates first (KEY-4). A failed conditional write leaves the
manifest as it was and fails with the storage's precondition error.

Loading `.genoacms/keys/public.json` bootstraps a new manifest only when the read fails with
`ObjectNotFoundError`. Any other failure reading the manifest propagates without minting a
subordinate key, writing a seed or writing a key file.

- Test: `packages/core/src/lib/script/signing/registry.server.test.ts`, `packages/core/e2e/configuration.test.ts`
- Level: unit, e2e

#### REG-4 · The sequence and its mark

Every change of the manifest raises `sequence` by exactly 1. The secret
`GENOACMS_KEY_REGISTRY_SEQUENCE` holds the highest sequence the instance has published or read, as
a decimal integer matching `^(0|[1-9][0-9]*)$`; absent, it is 0. The manifest is written before the
mark. Loading the manifest refuses one whose sequence is below the mark with
`registry-rollback: sequence <sequence> is below the highest seen (<mark>)`, and raises the mark to
a higher one. A mark of any other form fails every load with
`registry-sequence/unreadable: GENOACMS_KEY_REGISTRY_SEQUENCE is '<value>'`. The secret's name and
format are part of the contract with consumers (VFY-2).

- Test: `packages/core/src/lib/script/signing/registrySequence.server.test.ts`
- Level: unit

#### REG-5 · What root rotation writes

Rotating the root writes, unconditionally, a manifest signed by the new root that lists one
fresh current key, with the sequence the mark holds plus 1, and that key's file before it, then the
mark. The keys of the previous manifest are no longer listed, so nothing verifies under them.

- Test: `packages/core/src/lib/script/signing/registry.server.test.ts`
- Level: unit

#### REG-6 · A manifest of the earlier type

Core does not read a manifest of the type `genoacms.keyRegistry.v1` and never rewrites
one: loading it fails with
`registry/needs-migration: .genoacms/keys/public.json is genoacms.keyRegistry.v1, which this version of core does not read`,
so the instance signs and verifies nothing until the manifest is migrated outside it (YD10).

- Test: `packages/core/src/lib/script/signing/registry.server.test.ts`
- Level: unit

#### REG-7 · Signing with the current key

A process signs with the key its copy of the manifest names `current`. Before signing, it
reads the manifest again, and the policy, when its copy of either is at least 60,000 ms old or when
the process itself has since rotated or revoked a key (REG-3), or tried to and failed, or written
the policy (POL-2); it reads neither otherwise. A read that began before such a change of this process's own does not
count as one after it. Concurrent signings that find a copy stale read it once.

When the policy read is trusted and the current key's `createdAt` is at least
`subordinateKeyRotationDays` days ago, the process rotates (REG-3) and signs with the new key. A
failed rotation logs
`[genoacms:signing] key <keyId> is past its rotation interval but rotating failed; continuing with it. Cause: <message>`
and signs with the outgoing key. A damaged policy rotates nothing (POL-3), and neither does a
policy that cannot be read.

A process derives a subordinate key from its seed (`GENOACMS_SUBORDINATE_KEY_SEED_<keyId>`) once per
`keyId`, concurrent signings included, and reads that seed again only for a key it has not
derived. A missing seed for the current key fails the signing with
`signing/current-key-unavailable: the registry names <keyId> as current but its seed is not in the secret store`.

- Test: `packages/core/src/lib/script/signing/keyResolution.server.test.ts`
- Level: unit

### Verification by a consumer

#### VFY-1 · Resolving a key

To verify a document signed by a subordinate key, a verifier, core's and the SDK's alike, finds the
envelope's `keyId` in the manifest and refuses a key the manifest does not list or has revoked with
`key-unresolvable: <keyId> is unknown or revoked`, and one whose `alg` differs with ENV-6, both
before it fetches a key file. It then reads the key's file, refusing an absent one with
`key-file-absent: <keyId>` and one that does not match with REG-2, and only then checks the
signature (ENV-5). A verifier reads each key's file at most once, and remembers its verdict, but not
a failure to read it.

Core's verifier re-reads the manifest when its cached copy is at least 60,000 ms old, after this
process rotates or revokes a key (REG-7), or when it meets a `keyId` absent from its cached
manifest that is not within its 60,000 ms per-`keyId` negative cache. Unknown-key refreshes coalesce,
and two reads start at least `minRefreshIntervalMs` (5,000 ms) apart, so bursts of unknown key IDs
cannot amplify secret-store reads. A lookup that arrives during a read, or meets an old copy, gets
one more read after it, so a newly rotated key is never refused.
When the SDK's verifier re-reads the manifest is [`sdk.md`](sdk.md) TRD-4.

- Test: `packages/core/src/lib/script/signing/keyResolver.test.ts`, `packages/core/src/lib/script/signing/registry.server.test.ts`, `packages/sdk/src/verify/client.test.ts`, `packages/sdk/src/verify/attacks.test.ts`, `packages/sdk/src/verify/interop.test.ts`
- Level: unit

#### VFY-2 · The consumer's mark

`new Verifier({ rootPublicKey, source, minimumRegistrySequence })` takes an optional
`minimumRegistrySequence`, an integer of at least 0, which the consumer reads from the secret
`GENOACMS_KEY_REGISTRY_SEQUENCE` (REG-4); any other value fails the constructor with
`TypeError: minimumRegistrySequence must be a non-negative integer`. The verifier refuses a manifest
whose sequence is below the highest of that value and every sequence it has accepted, with
`registry-rollback: sequence <sequence> is below <highest>`. Without the option, only manifests
loaded by the same verifier are compared. A manifest that a cache serves from before the mark was
written is refused, so a consumer that passes the mark reads the manifest uncached.

- Test: `packages/sdk/src/verify/client.test.ts`, `packages/sdk/src/verify/attacks.test.ts`
- Level: unit

#### VFY-3 · The SDK reads the manifest by REG-1

The SDK accepts a manifest only of the type `genoacms.keyRegistry.v2`, signed by the root
it was given, and by every rule of REG-1, refusing it whole otherwise.

- Test: `packages/sdk/src/verify/registry.test.ts`, `packages/sdk/src/verify/interop.test.ts`
- Level: unit

#### VFY-4 · Verifying a page event

`verifier.pageEvent(candidate: unknown): Promise<Verdict<PageEvent>>` verifies `candidate` as an
envelope of the type `genoacms.pageWebhook.v1` signed by a subordinate key (VFY-1, ENV-5, ENV-6),
and then reads its payload by `webhooks.md` EVT-1, refusing one that does not match with
`page-event-malformed: <what>`. It does not judge how old an event is or whether it was seen before:
`sentAt` and `deliveryId` are the receiver's to check. `pageTreeDigest(tree)`, exported beside it,
answers EVT-2's digest of a tree, so that a receiver compares it with `treeDigest`. Both are exported
from `@genoacms/sdk/verify`.

- Test: `packages/sdk/src/verify/pageEvent.test.ts`, `packages/sdk/src/verify/client.test.ts`
- Level: unit

### The security policy

#### POL-1 · The policy document

`.genoacms/security/policy.json` holds the security policy as a root-signed envelope of type `genoacms.securityPolicy.v2`. Its payload has these members and no other, each an integer within bounds except `fetchOrigins` and `webhookOrigins`:

| Member | Bounds | Governs |
| :-- | :-- | :-- |
| `sequence` | at least 1 | POL-2 (sequence and mark) |
| `subordinateKeyRotationDays` | 1 to 365 | when the current key rotates on use, REG-7 (signing with the current key) |
| `accessTokenMinutes` | 1 to 1440 | the lifetime of an access token |
| `grantCacheSeconds` | 0 to 300 | how long resolved grants are cached, RES-4 (cached resolutions) |
| `refreshTokenDays` | 1 to 365 | the lifetime of a session |
| `maxFuel` | 1000 to 1,000,000,000 | guard ceilings compiled into a dynamic component |
| `maxDepth` | 8 to 10,000 | guard ceilings compiled into a dynamic component |
| `maxAllocation` | 1000 to 1,000,000,000 | guard ceilings compiled into a dynamic component |
| `fetchOrigins` | at most 64 origins (scheme, host, optional port) | origins a dynamic component may fetch from |
| `webhookOrigins` | at most 64 origins (scheme, host, optional port) | origins a page webhook may target: PGE-18 (a page's webhook URLs), DLV-1 (delivering an event) |
| `signInFailuresPerPair` | 1 to 100, default 5 | failed sign-ins per email and address, and per account on later steps, before refusal, AUTHN-8 (limits before any provider) |
| `signInFailuresPerAddress` | 1 to 10,000, default 50 | failed sign-ins from one address before refusal |
| `signInWindowMinutes` | 1 to 1,440, default 15 | how long a failed sign-in counts |

An origin is a string with scheme `https:` or `http:` that equals the origin a URL parser reads from it. A list naming one origin twice is refused.

A stored document omitting `signInFailuresPerPair`, `signInFailuresPerAddress`, or `signInWindowMinutes` stays valid and takes them from `host.security` or defaults, AUTHN-11 (sign-in limits are security policy). A stored document omitting `webhookOrigins` stays valid and takes it from `host.security.webhookOrigins`, or `[]`. The `/configuration/security` screen edits `webhookOrigins` under `Webhook origins`, just as it edits `fetchOrigins` under `Allowed origins`.

| Case | Condition | Outcome |
| :-- | :-- | :-- |
| First start | Nothing stored at the path and mark, POL-2 (sequence and mark), is absent or 0 | Writes the `security` stanza policy with sequence 1, conditionally if still absent |
| Missing after write | Nothing stored at the path and mark is above 0 | Policy is damaged, POL-3 (a damaged policy), with `policy-absent: nothing is stored, but the mark is <mark>` |
| Other read failure | Storage read fails with any other error | Failure propagates |

- Test: `packages/core/src/lib/script/securityPolicy/policy.test.ts`, `packages/core/src/lib/script/securityPolicy/policy.server.test.ts`, `packages/core/e2e/securityPolicy.test.ts`
- Level: unit, e2e

#### POL-2 · The policy's sequence and mark

Every write of the policy raises `sequence` to 1 more than the highest of the stored policy's
verified sequence (whether the stored policy was trusted, or damaged solely because the mark was
malformed) and the valid mark (treating a malformed mark as `0`), and is conditional on the version
of the document it read. The secret `GENOACMS_SECURITY_POLICY_SEQUENCE` is the mark, in REG-4's
format, written after the policy, overwriting a malformed value when repairing one. Reading a policy
whose sequence is below the mark makes it damaged (POL-3) with `policy-rollback: sequence <sequence>
is below the highest seen (<mark>)`; a higher one raises the mark.

- Test: `packages/core/src/lib/script/securityPolicy/policy.server.test.ts`, `packages/core/src/lib/script/signing/sequenceMark.server.test.ts`, `packages/core/e2e/securityPolicy.test.ts`
- Level: unit

#### POL-3 · A damaged policy

A stored policy is damaged when it is not JSON, does not verify with the root, is of another type,
`genoacms.securityPolicy.v1` included, breaks POL-1, is below the mark, is absent while the mark is
above 0 (POL-1), or when the mark cannot be read; the reason says which. When the stored policy's
root signature and payload verified and only the mark was malformed, the damaged result preserves
the policy's verified `sequence` so repairing cannot reset the sequence to `1`. A damaged policy is
left in place and never replaced except by an administrator. While it is damaged, or while storage
or secrets are unreachable for `accessPolicy()`:

- an access token issued lasts 1 minute and a session started lasts 1 day, and a process resolving
  grants while the policy is damaged or unreachable caches grants for 0 seconds (`authorization.md`
  RES-4);
- publishing a component fails with `security-policy/damaged: <reason>. An administrator must
  rewrite it on /configuration/security.`;
- the current key does not rotate as it is used, and `/configuration/keys` says the policy could not
  be read (KEY-2);
- `/configuration/security` shows `The stored policy could not be read: <reason>` and `Until it is
  rewritten, sign-in runs on the strictest token lifetimes and nothing can be published. The values
  below are the defaults from genoa.config. Saving here replaces the stored document.`, offers those
  defaults to edit, and saving writes a policy by POL-2 (overwriting a malformed mark above any
  verified sequence), which ends the damage.

When the stored policy is damaged or unreachable, `accessPolicy()` returns `STRICTEST_ACCESS`:
`accessTokenMinutes: 1`, `refreshTokenDays: 1`, `grantCacheSeconds: 0`, `signInFailuresPerPair: 5`,
`signInFailuresPerAddress: 50`, and `signInWindowMinutes: 15`, so sign-in remains rate-limited
without locking an administrator out on a single mistyped password during recovery;
`governingPolicy()` fails closed.

- Test: `packages/core/src/lib/script/securityPolicy/policy.test.ts`, `packages/core/src/lib/script/securityPolicy/policy.server.test.ts`, `packages/core/src/lib/script/auth/auth.server.test.ts`, `packages/core/src/lib/script/auth/session.server.test.ts`, `packages/core/src/lib/script/components/publication/index.test.ts`, `packages/core/src/lib/script/signing/keyResolution.server.test.ts`, `packages/core/e2e/securityPolicy.test.ts`
- Level: unit, e2e

#### POL-4 · What root rotation writes to the policy

Rotating the root writes, unconditionally, the policy of the `security` stanza signed by the
new root, with the mark plus 1 as its sequence, then the mark. With
`authentication.passkeys` in the config, it also resets the passkey document (`passkeys.md` PKY-15).

- Test: `packages/core/src/lib/script/bootstrap.test.ts`
- Level: unit

### The key registry screen

#### KEY-1 · The screen

`/configuration/keys` is titled `Signing keys`. Loading it and both of its actions need
`config:keys:manage`. The configuration index, `/configuration`, shows a card `Signing keys`
linking to it only to a principal holding that permission. Loading creates the registry when the
instance has none. A registry that cannot be read answers 503 with its reason, not an empty list.

- Test: `packages/core/e2e/configuration.test.ts`
- Level: e2e

#### KEY-2 · What it shows

A card `Root trust anchor` shows the root key's algorithm, key id and public key in full, as
base64, and offers no control: nothing on the screen rotates the root. A card `Registry` shows the
registry's `sequence` and when the current key falls due for rotation, or that the security policy
could not be read. Under `Subordinate keys`, a card per key of the registry is headed by its key id
and shows its state, `current`, `superseded` or `revoked`, its algorithm and the moments it has
(`created at`, `superseded at`, `revoked at`). Exactly one key is `current`. The current key comes
first, the others newest first by creation.

- Test: `packages/core/src/lib/script/signing/user.server.test.ts`, `packages/core/e2e/configuration.test.ts`
- Level: unit, e2e

#### KEY-3 · Rotating

`Rotate` submits the form action `rotate` without asking: it mints a new current key, and the
outgoing key stays listed as `superseded`. It shows `Rotated. New signatures use the new key.`, or
`Key not rotated` with the reason. A refusal fails with 409 `{ reason }`.

- Test: `packages/core/e2e/configuration.test.ts`
- Level: e2e

#### KEY-4 · Revoking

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
