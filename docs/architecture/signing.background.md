---
type: background
---

# Signing in core: background

Why [`signing.md`](signing.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-1

**One permission for seeing and for acting (SCREEN-1).** There is no read permission for the
keys.
*Why:* the registry is published, since every consumer fetches it to verify anything, so a read
permission would withhold nothing.
*Cost:* a principal who should only watch rotation needs the permission that also rotates.

### D-2

**The screen does not rotate the root (SCREEN-2).** Root rotation is `genoa rotate-root`.
*Why:* replacing the root strands every deployed consumer until it is rebuilt with the new anchor,
so it belongs with whoever can redeploy them, not behind a browser session.
*Cost:* an operator who needs to replace the root needs the CLI and the production config.

### D-3

**Revoking states what it costs (SCREEN-4).** The confirmation says that every signature the
key ever made stops verifying.
*Why:* the word "revoke" does not say that revocation reaches backwards, and an administrator who
learns it afterwards has already lost those signatures.
*Cost:* none beyond a longer confirmation.

### D-4

**The manifest lists the keys, and each key has a file (REGISTRY-1, REGISTRY-2).** The manifest carries
each key's id, algorithm, digest and moments, and no key; the key is in
`.genoacms/keys/public/<keyId>.json`.
*Why:* an ML-DSA-65 public key is 1952 bytes, 2604 in base64, and every entry the registry ever
held stays in it, so every consumer downloaded every key the instance ever made in order to verify a
composition signed by one of them (F-5). A key file never changes once written, so a consumer caches it
without expiry, and only the manifest, which changes on every rotation, has to be fetched fresh.
*Cost:* a verifier makes one more request per key it has not seen, after the manifest and before
the first signature it checks with that key.

### D-5

**The manifest binds a key file by the full digest of its key (REGISTRY-1, REGISTRY-2).** Not by the
key id.
*Why:* the key file is not signed, so anyone who can write the storage can replace it, and the key
id is 64 bits of SHA-256 (ENVELOPE-4). Finding a second key with the same id is a second-preimage search
of about 2^64 hash evaluations classically and about 2^32 with Grover's algorithm, the same quantum
adversary the post-quantum algorithms are chosen against. The full 256-bit digest leaves about
2^256 classically and 2^128 with Grover. A new key id would have invalidated every signature already
made, since the key id is signed into each (ENVELOPE-2), so the key id stays a name and the digest
becomes the binding.
*Cost:* 64 hexadecimal characters per entry, and a verifier hashes each key file before using it.

### D-6

**The key file is not signed (REGISTRY-2).**
*Why:* the root-signed manifest already binds it through the digest, and a signature of its own
would add 3309 bytes of ML-DSA-65 or 7856 of SLH-DSA-SHA2-128s to a file of about 2.7 KB, and a
second key to trust for it.
*Cost:* a key file proves nothing on its own; it is read only with the manifest that names it.

### D-7

**A hard break to `genoacms.keyRegistry.v2` (REGISTRY-1, REGISTRY-6).** No version of core or of the
SDK reads both manifests.
*Why:* a verifier that accepts two formats has two paths to keep right, and the attacker chooses
which one it takes. Keeping the old format beside the new one would also keep its cost (F-5) for
every consumer that did not update.
*Cost:* the CMS, its consumers and the stored manifest change together. Between the migration of
the stored manifest and the redeployment of a consumer, that consumer verifies nothing.

### D-8

**A signature verifies only under the algorithm its key was registered with (ENVELOPE-6).**
*Why:* F-2. The envelope's `alg` is chosen by whoever wrote the envelope, and signing it with the
payload does not help, because under an algorithm whose signatures can be produced without the
private key the forger signs the rewritten header too.
*Cost:* none: a key used under another algorithm is a different key, with another id.

### D-9

**Rollback beyond one session is the consumer's to stop (REGISTRY-4, VERIFY-2).** The SDK refuses a
manifest whose sequence is below a mark the consumer supplies.
*Why:* a signature says who signed a document, not when, so a verifier that keeps no state accepts
any manifest the root ever signed, and an older manifest undoes the revocations made after it (F-6).
Closing that needs either time, a signed statement that expires, or a party online that the verifier
trusts. GenoaCMS has no scheduler to re-sign an expiring statement, and the author ruled out adding
one now. The secrets service is already trusted with the mark, and a consumer that renders on a
server, or has one, can read the mark there and hand it to the code that verifies.
*Cost:* a consumer that passes no mark is protected only within one verifier: on a fresh load it
accepts a manifest any older than the mark, revocations undone. The mark's secret name and format
become a contract (REGISTRY-4), and a consumer that reads the mark needs read access to that one secret.

### D-10

**Migrating is not part of GenoaCMS (REGISTRY-6, POLICY-3).** Core reads only the current types and
rewrites no stored document of an earlier one.
*Why:* the only deployments are the author's, so a migration command would be code kept for one
use, and a CMS that rewrote a trust document it could not read would also rewrite one an attacker
damaged.
*Cost:* a deployment of an earlier version has no supported path forward. A core deployed before its
stored documents are migrated refuses the manifest, so it signs and verifies nothing, and reads the
policy as damaged.

### D-11

**The security policy has a sequence and a mark (POLICY-2).** As the manifest has (REGISTRY-4), in
a secret of its own.
*Why:* F-3. Without a sequence, every policy the root ever signed verifies, so anyone who can write
the storage can put back the loosest one an instance ever had.
*Cost:* a second secret, written on every change of the policy.

### D-12

**A policy that cannot be trusted fails closed (POLICY-3).** It is not replaced by the
configured defaults.
*Why:* F-4. The configured defaults may be looser than the values an administrator set, and
whoever damaged the document would get them. Sign-in has to keep working, or nobody could reach the
screen that repairs the policy, and the strictest bounds of the values it reads cost only
convenience. The rest the policy governs has no strictest value that is safe to act on: a
publication compiles the guard ceilings and the fetch allowlist into a signed artifact that outlives
the damage.
*Cost:* while the policy is damaged, an access token lasts a minute, a session a day, grants are
resolved on every request, nothing is published, and the current key does not rotate when due.
Anyone who can write the storage can put an instance into this state, as they could already stop it
by deleting its documents.

### D-13

**The copies signing uses last 60 s (REGISTRY-7).** Not until something invalidates them.
*Why:* a copy kept until this process changes it never learns of a change made by another
instance, which is how F-10 arises; re-reading on every signature costs a storage read, a root
signature check and two secret reads (`activity.md` ACTIVITY.D-5). 60 s matches how long the resolver
remembers a key shown to be absent (`keyResolver.ts`, `DEFAULT_MISS_TTL_MS`), and is far below
the shortest rotation interval, a day (POLICY-1).
*Cost:* for up to 60 s after another instance rotates, this one signs with the outgoing key, which
still verifies (REGISTRY-3); after another instance revokes the key this one signs with, the signatures
of those 60 s do not verify (VERIFY-1). A derived key stays in memory for the life of the process.

### D-14

**One 60 s manifest cache serves signing and verification alike, only `ObjectNotFoundError` bootstraps a manifest, and repairing a malformed policy mark preserves the verified sequence (REGISTRY-3, REGISTRY-7, VERIFY-1, POLICY-2, POLICY-3).** `KeyResolver` enforces a 60 s max age on its cached manifest, replaces its hard-refusing unknown-key refresh budget with a coalesced minimum refresh interval (waiting/coalescing rather than refusing valid keys so random key IDs cannot amplify Secret Manager reads or deny a newly rotated key), and keeps the 60 s per-`keyId` negative cache. `loadRegistry` marks `absent: true` only when `isNotFound(error)`; any other read failure propagates without minting keys. When `GENOACMS_SECURITY_POLICY_SEQUENCE` is malformed (`MarkFormatError`) but the stored policy's root signature and payload verified, `StoredPolicy` carries `verifiedSequence`, and `writePolicy` writes `Math.max(verifiedSequence ?? 0, 0) + 1` (preventing sequence reset to `1` and rollback replay of older policies) before overwriting the secret mark.
*Why:* COLLECTIONS.F-27, COLLECTIONS.F-28, F-9, F-13. Keeping a TTL-less verifier cache beside REGISTRY-7's 60 s cache let revocations from other instances go unseen indefinitely and let random key IDs exhaust the refresh budget; treating any storage failure as absence minted orphaned seeds and key files on every outage; resetting `sequence` to `1` when only the mark was malformed would allow replaying an older signed policy at `sequence >= 2`.
*Cost:* verification may accept a key revoked on another instance for up to 60 s (bounded, instead of forever); unknown-key lookups arriving within the minimum refresh interval wait for the coalesced refresh; if both the stored policy AND the mark are unreadable/malformed at once, saving resets the sequence to `1` (the only case where no verified sequence exists).

### D-15

**Where a composition webhook may be sent is a list of its own in the policy (POLICY-1).** Not
`fetchOrigins`, and not a setting of the webhooks screen.
*Why:* the server sends the request from inside the deployment, to a URL a publisher typed into an
unsigned composition entry, so the list is the bound on where the deployment's network can be reached from
the CMS (SSRF), and belongs with the other bounds the root signs. `fetchOrigins` says where a
component's code may reach from a visitor's browser: another party, another risk, and a component
compiled against it carries the list in its signed bundle.
*Cost:* two origin lists on one screen. A stored policy without `webhookOrigins` takes the stanza's,
so an instance that has run before gets an allowlist nobody saved there until an administrator saves
the policy; and a core older than RFC-0065 reads a policy saved with the member as damaged
(`policy has unexpected fields`).

### D-16

**Delegated preview grants reuse `ML-DSA-65` and expire in 10 minutes (ENVELOPE-1, `sdk.md` SDK.PREVIEW-4).** The browser generates an ephemeral `ML-DSA-65` keypair in memory, and the server signs its public key in `genoacms.previewGrant.v1` scoped to one composition for 10 minutes (SDK ceiling 15 minutes).
*Why:* Both core and `@genoacms/sdk` already ship `@noble/post-quantum` (`ML-DSA-65`), where key generation, signing, and verification take only a few milliseconds in JS. Reusing `ML-DSA-65` keeps end-to-end post-quantum verification with zero new algorithms, zero Web Crypto browser quirks, and no shared secret in consuming sites.
*Cost:* A grant carries a 2604-character base64 public key plus its subordinate signature in the preview channel, and the editor refreshes the grant every ~9 minutes while open.

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-1 | 2026-11-01: this document starts with the key registry screen only, so that the browser tests that check it carry statement IDs (RFC-0045). The rest of signing is specified later, in its own RFCs. | SCREEN-1 to SCREEN-4 |
| U-2 | 2026-11-25: the key manifest lists the keys and each public key moves to a file of its own, fetched only by a verifier that needs it (F-5). The manifest binds each file by the full SHA-256 of its key. The new manifest is a new document type, `genoacms.keyRegistry.v2`, and nothing reads the old one: core refuses it (REGISTRY-6). Migrating stored documents is not part of GenoaCMS: the only deployments are the author's, migrated by a script of the author's own. A revoked key's file is deleted. A consumer MAY pass the secret mark of the manifest's sequence to the SDK, so the mark's name and format become part of the contract (F-6). The envelope's algorithm must be the one its key was registered with (F-2). RFC-0048. | D-4 to D-10; ENVELOPE-6, REGISTRY-1 to REGISTRY-6, VERIFY-1 to VERIFY-3 |
| U-3 | 2026-11-25: the security policy carries a sequence with a secret mark of its own, like the manifest (F-3). A policy that cannot be trusted fails closed: sign-in keeps working with the strictest token lifetimes and grant cache, and everything else the policy governs refuses until an administrator rewrites the policy on the security screen (F-4, F-8). RFC-0049. | D-11, D-12; POLICY-1 to POLICY-4 |
| U-4 | 2026-11-28: signing with the current key keeps the process's copy of the manifest and the policy for up to 60 s, and derives each subordinate key from its seed once per process, so that a signed write costs no secret-store or storage round trip while the copies are fresh. Up to 60 s, a process signs with the key current when it last read the manifest and notices a key fallen due that late; a rotation or revocation elsewhere reaches it within the same 60 s, where today it may never (F-10). Asked for by the activity record, which signs on every change (`activity.md` ACTIVITY.D-5). RFC-0053. | D-13; REGISTRY-7, POLICY-1 |
| U-5 | 2026-11-29: a rotation or a revocation by this process counts as a change of its own once it has begun, whether it succeeds or fails, so the next signing reads the manifest and the policy again (F-12). REGISTRY-7 stops saying that a seed is read again for a key the process has revoked: a revoked key is never current again (REGISTRY-1, REGISTRY-3), so no signing observes it (S-1). RFC-0053. | REGISTRY-7 |
| U-6 | 2026-12-11, RFC-0056. Verification shares the 60 s manifest cache with signing, so revocations from other processes take effect within 60 s and random key IDs cannot exhaust a refresh budget (`collections.md` COLLECTIONS.F-27, COLLECTIONS.F-28). `loadRegistry` treats only `ObjectNotFoundError` as an absent manifest (F-13). Saving on `/configuration/security` repairs a malformed `GENOACMS_SECURITY_POLICY_SEQUENCE` mark by overwriting it (F-9). `packages/core/genoa.config/development.ts` intentionally stays on the `genoacms` bucket for local dev; `test.ts` moves to the dedicated test bucket `genoacms-tests` (F-7). | D-14; REGISTRY-3, REGISTRY-7, VERIFY-1, POLICY-2, POLICY-3 |
| U-7 | 2026-12-13, RFC-0065. The security policy carries `webhookOrigins`, the origins a page webhook may be sent to, bounded as `fetchOrigins` is and empty by default, edited on the security screen in a list of its own. A stored policy without it stays valid and takes it from the `security` stanza, as CONTRACT.SIGNIN-11 does for the sign-in limits, so no new document type. The SDK verifies a page event (`webhooks.md` WEBHOOKS.EVENT-1) and computes the digest of a tree. | D-15; POLICY-1, VERIFY-4 |
| U-8 | 2026-12-14: `packages/core/genoa.config/development.ts` uses a bucket of its own, `genoacms-dev`, superseding U-6 for development. Sharing `genoacms` let a local login fail once production rotated its key into Secret Manager, and let local work rotate production keys and edit production content (F-7). The site media bucket `genoacms-public` stays shared. | F-7; REGISTRY-3 |
| U-9 | 2026-12-15, RFC-0072: A subordinate `ML-DSA-65` key may sign a short-lived `genoacms.previewGrant.v1` envelope delegating draft signing for one page to an ephemeral browser `ML-DSA-65` keypair. No new algorithm is added, and nothing is written to storage. | D-16; ENVELOPE-1, `sdk.md` SDK.PREVIEW-4, `components/` COMPONENTS.PREVIEW-1 |

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-2 | *History.* **A verifier checks a signature with the algorithm the envelope names, not the one its key was registered with.** The key registry records each key's `alg`, but neither the core verifier (`verify` in `packages/core/src/lib/script/signing/envelope.ts`, called by `signedDocument.server.ts` for subordinate keys and the root) nor the SDK's (`verifyEnvelope` in `packages/sdk/src/verify/envelope.ts`, called by `client.ts`) compares the envelope's `alg` with it. Signing `alg` with the payload does not close this: under an algorithm whose signatures can be produced without the private key, the forger signs the rewritten header too. Not exploitable today, because the only registered algorithms are ML-DSA-65 and SLH-DSA-SHA2-128s, neither can be forged without the private key, and a key read under the other scheme fails to verify. Registering a weaker algorithm would open it. No statement specified the check until U-2 (ENVELOPE-6). Found 2026-11-20 by reading both verifiers. | fixed, RFC-0048 (`0d2fa496`) |
| F-3 | *History.* **An older security policy verifies until the root key is replaced.** The policy document (`.genoacms/security/policy.json`) carries no sequence number, unlike the key registry, and `readStoredPolicy` in `packages/core/src/lib/script/securityPolicy/policy.server.ts` checks only the root signature, the document type and the bounds (`readRootSignedDocument` in `signing/signedDocument.server.ts`). Anyone who can write the storage can put back a policy the root signed earlier, with a longer rotation interval or token lifetime, higher guard ceilings or a wider fetch origin allowlist, and the instance uses it; the next publication compiles its ceilings and allowlist into a signed artifact. The root key is replaced rarely, so in practice every policy an instance has ever stored stays valid. No statement specified the policy until U-3 (POLICY-2). Found 2026-11-21 by reading `policy.server.ts` and `signedDocument.server.ts`. | fixed, RFC-0049 (`15f94f50`) |
| F-4 | *History.* **Damaging the security policy puts the instance on the configured defaults, which may be looser than the stored values.** A stored policy that is not JSON, fails its root signature or fails `parseSecurityPolicy` is left in place and `readStoredPolicy` returns `defaultPolicy()`, the `security` stanza of `genoa.config` with its own defaults, logging a warning and reporting `degraded` to the administration screen. Anyone who can write the storage can therefore undo every value an administrator tightened at runtime by corrupting one object, without any key; the module's own reason for not replacing the document (a relaxed setting the administrator did not choose) applies to the fallback as well. No statement specified the policy until U-3 (POLICY-3). Found 2026-11-21 by reading `policy.server.ts`. | fixed, RFC-0049 (`15f94f50`) |
| F-5 | *History.* **Every consumer downloads every key the instance ever made, 161 KB, to verify a page signed by one.** On 2026-11-25 the live registry held 55 keys (1 current, 30 superseded, 24 revoked) at sequence 80, and measured 160,892 bytes; the root signature is 10,476 of them and the public keys, 2604 base64 characters each, almost all the rest. Rotation never removes an entry and revocation keeps one, so the document only grows, and a revoked key, which verifies nothing, costs as much as the current one. The page the demos render is signed by one key. No statement constrained the registry's form. Found 2026-11-25 profiling the demos' page load. | fixed, RFC-0048 (`0d2fa496`) |
| F-7 | **Running core with its development config rotates and revokes the production instance's keys, and leaves the production instance a current key whose seed it does not have.** `packages/core/genoa.config/development.ts` and `test.ts` name the bucket `genoacms`, which `production.ts` serves, with `@genoacms/adapter-secrets-env` as the secrets store instead of Secret Manager. A key minted from the dev server is published to the production registry while its seed is written to the developer's `.genoacms/secrets.env`, so production cannot sign with it (`signing/current-key-unavailable`) until it rotates again, and the registry sequence's mark is kept twice, in the local file and in Secret Manager, each catching up on its own. The 55 keys of F-5 were made from 2026-08-16 to 2026-08-29, rotated and then revoked 2 to 3 seconds later, the pattern of the key screen's browser test. `test.ts` reaches no service under the unit tests (`docs/README.md`, *Test levels*). No statement is contradicted. Found 2026-11-25 tracing F-5. | fixed: RFC-0056 (`08a98222`) moved `test.ts` to `genoacms-tests`, and `development.ts` moved to `genoacms-dev` (U-8) |
| F-8 | *History.* **A failed read of the security policy runs the instance on the configured defaults and reports nothing.** `readStoredPolicy` treats every failure of `getInternalObjectStringVersioned` as an absent document and calls `createDefaultPolicy`, which writes with `ifAbsent`; when the document exists, the write's precondition fails, the error is swallowed, and `defaultPolicy()` is returned with no `degraded` reason and no warning. A storage outage, a permission error or a timeout therefore has the effect of F-4 without its notice. Found 2026-11-25 reading `policy.server.ts` for U-3. | fixed, RFC-0049 (`15f94f50`) |
| F-9 | *History.* **A malformed policy mark leaves the policy damaged with no repair from the security screen.** Breaks POLICY-3: saving on `/configuration/security` is to end the damage. Cause: when `GENOACMS_SECURITY_POLICY_SEQUENCE` does not match REGISTRY-4's format, reading the policy is damaged with `policy-sequence/unreadable`, as POLICY-3 says, but `writePolicy` in `packages/core/src/lib/script/securityPolicy/policy.server.ts` reads the mark to compute the next sequence (POLICY-2) and refuses with the same error, so the screen reports it and writes nothing; only rewriting the secret by hand ends it. No statement says what a write does with a malformed mark. Found 2026-11-26 implementing RFC-0049. | fixed, RFC-0056 (`08a98222`) |
| F-10 | *History.* **An instance whose current key is revoked by another instance fails every signed write until it restarts.** No statement is contradicted: none says how long a process keeps the manifest. Cause: `KeyResolver` in `packages/core/src/lib/script/signing/keyResolver.ts` keeps the manifest until this process rotates or revokes, or meets a `keyId` it does not know; `getCurrentSigningKey` in `keyResolution.server.ts` takes `current` from that copy, and revoking deletes the key's seed (REGISTRY-3), so `loadSubordinateKey` finds none and signing fails with `signing/current-key-unavailable`. Publishing, saving a page tree and every other signed write fail on that instance until it reads the manifest again. Found 2026-11-28 designing REGISTRY-7. | fixed, RFC-0053 (`d215483c`) |
| F-11 | **No test would notice this process signing with a key it revoked, rotating on every signing for 60 s, or a late manifest read making a revoked key resolve again.** Breaks nothing today, and leaves REGISTRY-7 and VERIFY-1 unchecked where they matter. Cause: each of these mutations of `keyResolution.server.ts` and `keyResolver.ts` passes every test of `keyResolution.server.test.ts` and `keyResolver.test.ts`: dropping the invalidation in `revokeSubordinateKey`; rotating when due without marking the state stale; dropping `KeyResolver`'s guard on a read begun before an invalidation; retrying a superseded refresh once instead of until it is current; swallowing a failed manifest read. No test signs after this process revokes, signs twice after a rotation when due, answers a late read after the read that replaced it, writes the policy while a refresh is in flight, or fails a manifest read. Also unchecked: a superseded refresh clearing a newer one's handle, the policy read skipped after a superseded manifest read, `getRegistry` right after a rotation, and the manifest reads of the first two caching tests. Found 2026-11-29 by the falsification audit of RFC-0053 (S-1). REGISTRY-7, VERIFY-1. | fixed, RFC-0053 (`64aa40c6`, `e4513f5a`) |
| F-12 | **A revocation that fails after writing the manifest leaves this process signing with the revoked key, and accepting its signatures, for up to 60 s.** Breaks REGISTRY-7: a process reads the manifest again once it has revoked a key. Cause: `revokeSubordinateKey` in `packages/core/src/lib/script/signing/keyResolution.server.ts` clears the resolver and marks the signing state stale only after `revokeAndPublish` resolves, and REGISTRY-3 writes the manifest before it deletes the key file and the seed, so a failed deletion rejects with the manifest already changed. A rotation that fails after writing its manifest, as when revoking the current key rotates first, is the same. Found 2026-11-29 by the falsification audit of RFC-0053 (S-1). REGISTRY-7, REGISTRY-3. | fixed, RFC-0053 (`3562472c`) |
| F-13 | *History.* **Every failed read of the manifest leaves a key seed and a key file behind that no manifest names.** No statement is contradicted: REGISTRY-3 says when a key is minted, not what a failed read does. Cause: `loadRegistry` in `packages/core/src/lib/script/signing/registry.server.ts` reports any read error as an absent manifest, so `loadOrBootstrapRegistry` mints a subordinate key, writes its seed and its key file, then fails its `ifAbsent` manifest write and reads the stored manifest again. A storage outage or a permission error therefore writes a secret and an object for each manifest read that fails, and the read succeeds only if the second one does. Found 2026-11-29 writing the tests of F-11. REGISTRY-3. | fixed, RFC-0056 (`08a98222`) |

## Verification

- **`unit`.** The order and the states of the keys (SCREEN-2) in
  `packages/core/src/lib/script/signing/keyAdministration.test.ts`; rotation and revocation in
  `registry.test.ts` and `user.server.test.ts`.
- **`e2e`.** `packages/core/e2e/configuration.test.ts` serves core built with `genoa.config/e2e.ts`, in an
  instance of the run's own, created at its start and removed at its end, and drives the screen as
  an administrator. Revocation is permanent, so the test that revokes rotates first and revokes the
  key it just superseded, which signed nothing the rest of the run reads.
- ENVELOPE-1 to ENVELOPE-5 are checked by the tests of `envelope.test.ts`, `canonical.test.ts`,
  `algorithms.test.ts` and `keyId.test.ts` in core and of `packages/sdk/src/verify/`, none of which
  carries their IDs yet.

**S-1.** 2026-11-29, falsification audit of REGISTRY-7, POLICY-1 and VERIFY-1 as RFC-0053 changed them
(`d215483c`), by an agent that wrote none of the code, with 34 mutations of `keyResolution.server.ts`,
`keyResolver.ts` and `securityPolicy/user.server.ts` run against `keyResolver.test.ts` and
`keyResolution.server.test.ts`. 24 fail a test; two change nothing observable (`forgetRevoked`, and
`KeyResolver` clearing its own `#inFlight`). Counterexamples: F-11, F-12. It also found REGISTRY-7 saying
"older than" and "more than" where the code reads "at least", corrected in `e2491a58`, and a clause
no signing can observe (U-5).

**S-2.** 2026-12-12, falsification audit of REGISTRY-3, VERIFY-1, POLICY-2, POLICY-3, and `collections.md` COLLECTIONS.CATALOG-7
as RFC-0056 changed them (`5aff13e1`), by an agent that wrote none of the code (part of the
97-mutation RFC-0056/0057 pass). Found one cache defect in `KeyResolver.#refreshedEntry`: a lookup
for a newly rotated key that joined an already in-flight refresh begun before rotation could be
negatively cached as absent (`VERIFY-1`, `COLLECTIONS.CATALOG-7`). Fixed in `8f3747a9` by retrying once on a fresh
refresh begun after arrival before recording absence, and closing the default-timing and
`accessPolicy()` configuration-fault test gaps (`keyResolver.test.ts`, `policy.server.test.ts`).

## History

*History.* The key registry screen dates from 2026-08. Until 2026-11-01 only the code,
`signing/README.md` and `packages/core/tests/keys.spec.ts`, a Playwright suite that ran nowhere
(`build.md` BUILD.F-32), described it. RFC-0045 wrote SCREEN-1 to SCREEN-4 from the code and moved that suite to
`packages/core/e2e/`.

*History.* Until 2026-11-25 this document covered the key registry screen only, and the envelope,
the algorithms, the key ids and the registry were described by the code and `signing/README.md`.
ENVELOPE-1 to ENVELOPE-5 were then written from the code at `8acedc65`, unchanged, and REGISTRY, VERIFY and POLICY
specify U-2 and U-3. The registry they replace, `genoacms.keyRegistry.v1`, held each key's public
key in the entry and was the only document of the chain besides the policy.
