---
type: rfc
number: 53
title: Signing keeps its key, and its copies of the manifest and the policy for 60 s
status: auditing
commits: [84d2e843, a6e5cbdf, d215483c, 64aa40c6, e4513f5a, 3562472c]
audit: []
depends: [48, 49]
architecture: [architecture/signing.md]
changes: [SIGNING.REGISTRY-7 added, SIGNING.POLICY-1 compatible]
commit-subject: "feat(core): signing keeps its key, and re-reads the manifest and the policy every 60 s (RFC-0053)"
---

# RFC-0053: Signing keeps its key, and its copies of the manifest and the policy for 60 s

## Summary

Every signature core makes today costs about three cloud round trips, estimated at 200 to 500 ms
and not measured: `getCurrentSigningKey` in `signing/keyResolution.server.ts` re-reads and
root-verifies the security policy and its mark, then reads the current key's seed and re-derives the
ML-DSA-65 keypair (`activity.md` ACTIVITY.D-5). RFC-0052 signs one more envelope on every change, so it
depends on this RFC. Meanwhile the manifest has the opposite problem: it is kept until this process
changes it, so a revocation made by another instance leaves this one unable to sign (`signing.md`
SIGNING.F-10).

The author decided on 2026-11-28 (`signing.md` SIGNING.U-4, SIGNING.D-13) that signing keeps both copies for 60 s
and derives each key once per process. This RFC implements `signing.md` SIGNING.REGISTRY-7 and points SIGNING.POLICY-1's
rotation cell at it:

1. `keyResolution.server.ts` keeps a signing state: when the manifest and the policy were last
   read, the governing policy, and the derived keys by `keyId`. A stale state is refreshed once,
   however many signings find it stale.
2. Rotating, revoking (SIGNING.REGISTRY-3) and writing the policy (SIGNING.POLICY-2) in this process mark the state stale,
   so the next signing reads again at once.
3. `memoryStorage.ts` and `memorySecrets.ts` record reads, so that the tests can count them.

**Amended after its falsification audit** (`signing.md` SIGNING.S-1; SIGNING.U-5):
- a rotation or a revocation by this process that fails after it began still marks the state
  stale, so a revocation whose manifest was written but whose key file or seed was not deleted
  takes effect at once (SIGNING.F-12);
- SIGNING.REGISTRY-7 drops a clause no signing can observe (SIGNING.U-5);
- tests for each change of this process's own, the retry, a failed manifest read and the
  `KeyResolver` guard, which no test checked (SIGNING.F-11).

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/core/src/lib/script/signing/keyResolution.server.ts` | `SIGNING_STATE_MAX_AGE_MS = 60_000`; the signing state and `getCurrentSigningKey` by SIGNING.REGISTRY-7; `markSigningStateStale()`, exported; `rotateSubordinateKey` and `revokeSubordinateKey` call it after their write, and `revokeSubordinateKey` drops the revoked key from the derived keys; comments `// SIGNING.REGISTRY-7` |
| `packages/core/src/lib/script/securityPolicy/user.server.ts` | after `writePolicy` resolves, call `markSigningStateStale()`; comment `// SIGNING.REGISTRY-7` |
| `packages/core/src/lib/script/testing/memoryStorage.ts` | `memory.reads(name)`: how many times `getObject` (and every other read of an object's content) was called for `name` in the default bucket since `memory.clear()`; the counts are a `reads: Map<string, number>` inside the `globalThis.__genoacmsMemoryStorage` state, cleared by `clear()`; `memory.holdNextRead(name)` returns `{ begun, release }` and holds the next `getObject` of `name` open until `release()` |
| `packages/core/src/lib/script/testing/memorySecrets.ts` | `memorySecrets.reads(key)`: how many times `getSecret` and `getOrClaimSecret` were called for `key` since `memorySecrets.clear()`; the counts are a `reads: Map<string, number>` inside the `globalThis.__genoacmsMemorySecrets` state, cleared by `clear()`; `memorySecrets.delete(key)` |
| `packages/core/src/lib/script/testing/securityPolicies.ts` | new: `POLICY_PATH`, `POLICY_DOCUMENT_TYPE`, `POLICY_MARK`, `testPolicy` and `storeTestPolicy(over?)`, which stores the policy at sequence 1 and its mark |
| `packages/core/src/lib/script/signing/keyResolution.server.test.ts` | the tests of §Tests |
| `packages/core/src/lib/script/signing/keyResolver.ts` | `invalidate()` also drops the manifest read in flight, and a read begun before an invalidation no longer fills the cache when it lands; comment-free, as the class is |
| `packages/core/src/lib/script/signing/keyResolver.test.ts` | the `KeyResolver` test of §Tests |
| `packages/core/src/lib/script/signing/keyResolution.server.ts`, by the amendment | `rotateSubordinateKey` and `revokeSubordinateKey` clear the resolver and mark the state stale in `finally`, so also when the write rejects (SIGNING.F-12) |
| `packages/core/src/lib/script/signing/keyResolution.server.test.ts`, `keyResolver.test.ts`, by the amendment | the tests of §Tests, by the amendment |
| `.changeset/signing-key-cache.md` | `'@genoacms/core': minor`; one paragraph: signing keeps its key, and re-reads the manifest and the policy every 60 s, so a revocation elsewhere reaches every instance within that time |

```ts
// packages/core/src/lib/script/signing/keyResolution.server.ts
const SIGNING_STATE_MAX_AGE_MS = 60_000

/** SIGNING.REGISTRY-7: the next signing reads the manifest and the policy again. */
function markSigningStateStale (): void

export {
  SIGNING_STATE_MAX_AGE_MS,
  markSigningStateStale,
  resolveVerificationKey,
  getCurrentSigningKey,
  getRegistry,
  rotateSubordinateKey,
  revokeSubordinateKey
}
```

## Specification

The added statement is `signing.md` SIGNING.REGISTRY-7 as the document gives it at this RFC's commit; its state
becomes `new (RFC-0053)`.

The changed statement, with the inserted text marked:

### `architecture/signing.md`

#### SIGNING.POLICY-1 · The policy document (changed, compatible)

`| subordinateKeyRotationDays | 1 to 365 | when the current key rotates as it is used<ins> (SIGNING.REGISTRY-7)</ins> |`
The rest of SIGNING.POLICY-1 is unchanged.

### Amended by the audit

**SIGNING.REGISTRY-7**, by the amendment. The first paragraph becomes:

> A process signs with the key its copy of the manifest names `current`. Before signing, it
> reads the manifest again, and the policy, when its copy of either is at least 60,000 ms old or
> when the process itself has since rotated or revoked a key (SIGNING.REGISTRY-3), or tried to and failed, or
> written the policy (SIGNING.POLICY-2); it reads neither otherwise. A read that began before such a change of
> this process's own does not count as one after it. Concurrent signings that find a copy stale
> read it once.

In the third paragraph, `reads that seed again only for a key it has not derived or has revoked`
becomes `reads that seed again only for a key it has not derived`. The rest of SIGNING.REGISTRY-7 is unchanged
as `e2491a58` left it.

### Details for the implementer

- **The state** is module-level in `keyResolution.server.ts`:
  `readAt: number | undefined` (from `Date.now()`), `governing: GoverningPolicy | 'unreadable' | undefined`,
  `generation: number` (starting at 0), `refreshing: { generation: number, done: Promise<void> } | undefined`,
  and `derived: Map<string, Promise<SigningKey>>`. `markSigningStateStale()` increments
  `generation` and sets `readAt` to `undefined`.
- **`getCurrentSigningKey()`**: while `readAt` is `undefined` or `Date.now() - readAt >= SIGNING_STATE_MAX_AGE_MS`,
  await `refresh()`; then take `currentKey(await resolver.getRegistry())`, rotate by SIGNING.REGISTRY-7 when
  `governing` is trusted and `isRotationDue(governing.policy, entry.createdAt, Date.now())`, and
  return `await derivedKey(entry.keyId)`.
- **`refresh()`** joins `refreshing.done` when `refreshing.generation === generation`, and
  otherwise starts one: it captures `const started = generation`, then `resolver.invalidate()`,
  `const manifest = await resolver.getRegistry()`, then `await governingPolicy()`, or
  `'unreadable'` when it throws. Only when `generation === started` does it delete from `derived`
  every key `manifest.keys.filter(isRevoked)` lists (memory hygiene, as `KeyResolver` forgets revoked
  resolutions; no statement observes it), set `governing` and set
  `readAt = Date.now()`; a refresh overtaken by `markSigningStateStale()` commits nothing, so the
  caller's loop starts one at the new generation. It clears `refreshing` in `finally` when it is
  still its own. A rejection of the manifest read propagates as today and leaves `readAt` unset,
  so the next signing tries again, unless the state was marked stale while it ran: a read
  overtaken by this process's own write is discarded, its rejection with it, and the loop starts
  one at the new generation (`registryUnlessSuperseded`). A manifest read that began before the
  write answers with the old manifest, which the registry's rollback check refuses
  (`registry-rollback`), so keeping its rejection would fail a signing that the write made
  possible.
- **`KeyResolver.invalidate()`** counts invalidations and drops `#inFlight`. A read begun before
  an invalidation still answers the callers that were waiting on it, but writes `#cached` only
  when no invalidation came in between, and a caller after the invalidation starts a read of its
  own. Without this, a signing begun after this process's own rotation joined the read begun
  before it (found in review, 2026-11-29).
- **Rotation when due** keeps today's warning and fail-open handling (`currentRegistryAfterDueRotation`)
  unchanged, but reads `governing` from the state instead of calling `governingPolicy()`. A
  successful rotation goes through `rotateSubordinateKey`, which marks the state stale, so the next
  signing reads the policy and the manifest again; the signing that rotated signs with the manifest
  the rotation returned.
- **`derivedKey(keyId)`** returns `derived.get(keyId)`, or stores and returns
  `signingKeyOf(keyId)`, today's `loadSubordinateKey` + `toSigningKey` with the
  `signing/current-key-unavailable` error. A rejected promise is deleted from `derived`, so a seed
  written later is read again.
- **`revokeSubordinateKey(keyId)`** deletes `derived.get(keyId)` and calls `markSigningStateStale()`
  after `revokeAndPublish` resolves; `rotateSubordinateKey()` calls `markSigningStateStale()`
  after `rotateAndPublish` resolves. Both still call `resolver.invalidate()`.
- **A change that fails**, by the amendment: `rotateSubordinateKey` and `revokeSubordinateKey`
  run `rotateAndPublish` and `revokeAndPublish` in `try` and, in `finally`, call
  `resolver.invalidate()` and `markSigningStateStale()`, and `revokeSubordinateKey` also deletes
  `derived.get(keyId)`. A rejection still propagates unchanged. A failure before any write costs
  the next signing one read of the manifest and the policy.
- **`resolveVerificationKey`** is unchanged. It shares the resolver, so a refresh for signing also
  refreshes the manifest it verifies with; this narrows, never widens, what verifies.
- **Tests** reset the module with `vi.resetModules()` as the file does today and move the clock
  with `vi.useFakeTimers({ toFake: ['Date'] })` and `vi.setSystemTime`.

## Non-goals

- Caching the root key, or `readRootSignedDocument` for other documents.
- Changing `accessPolicy()`, sign-in's read of the policy, or the grant cache (`authorization.md`
  ACCESS.RESOLUTION-4).
- Changing how `KeyResolver` refreshes for verification (`keyResolver.ts`, an unknown `keyId`);
  only `invalidate()` changes, as Details says.
- Publishing a change to other instances; each finds it within 60 s.
- Making the window configurable.

## Tests

- `packages/core/src/lib/script/signing/keyResolution.server.test.ts` (unit), in a
  `describe('signing state')`:
  - Every test of this `describe` stores the policy first (`storeTestPolicy()`), so that a read count
    measures signing, not the instance writing its first policy.
  - `SIGNING.REGISTRY-7: signings within 60 s read the policy and the seed once`: given a bootstrapped instance,
    when `getCurrentSigningKey` is called three times within 59,999 ms, then the same `keyId` is
    returned each time, `memory.reads('.genoacms/security/policy.json')` is 1 and
    `memorySecrets.reads('GENOACMS_SUBORDINATE_KEY_SEED_<current>')` is 1.
  - `SIGNING.REGISTRY-7: concurrent first signings read once`: given a fresh module, when `getCurrentSigningKey`
    is called five times without awaiting between, then all five resolve to the same `keyId`, and
    the policy and the seed were each read once.
  - `SIGNING.REGISTRY-7: after 60 s the manifest and the policy are read again`: given one signing, when the
    clock moves 60,000 ms and it signs again, then the policy has been read twice, and the seed
    still once.
  - `SIGNING.REGISTRY-7: a change to the stored manifest is seen after 60 s`: given a signing at `t`, then the
    stored manifest rewritten outside this process so the current key's `createdAt` is past the
    interval (`ageCurrentKey`), when it signs at `t + 59,999` the `keyId` is unchanged and no
    rotation was written, and when it signs at `t + 60,000` the `keyId` is a new one and the
    manifest names it `current`.
  - `SIGNING.REGISTRY-7, SIGNING.F-10: a key revoked by another instance is replaced within 60 s`: given a signing,
    then a second module instance (`vi.resetModules()` and a fresh import, sharing the memory
    services) revoking the current key, when this instance signs before 60,000 ms it still returns
    the revoked key, and when it signs at 60,000 ms it returns the key the manifest now names
    `current`, without `signing/current-key-unavailable`.
  - `SIGNING.REGISTRY-7: rotating in this process is used at the next signing`: given a signing, when
    `rotateSubordinateKey()` resolves and it signs again within 1 ms, then it returns the new
    current key.
  - `SIGNING.REGISTRY-7: a refresh begun before this process's own write does not hide it`: given a stale state
    and the next read of the policy held open (`memory.holdNextRead(POLICY_PATH)`), when a signing
    starts, then `rotateSubordinateKey()` resolves, then the held read is released, then the signing resolves, and a second signing within 1 ms runs, then the
    second returns the key the rotation made current and the policy was read twice.
  - `SIGNING.REGISTRY-7: a manifest read begun before this process's own write does not hide it`: given the next
    read of the manifest answering, once released, with the manifest stored when it began, when a
    signing starts, `rotateSubordinateKey()` resolves, a second signing starts and the read is
    released, then both signings return the key the rotation made current.
- `packages/core/src/lib/script/signing/keyResolver.test.ts` (unit):
  - `SIGNING.VERIFY-1: a manifest read begun before a revocation by this instance does not answer after it`:
    given a load that first answers late with a manifest listing a key and then with one revoking
    it, when a resolution starts, `invalidate()` is called, a second resolution starts and the late
    load answers, then the first resolves the key, the second and a third find it unresolvable.
- `packages/core/src/lib/script/signing/keyResolution.server.test.ts` (unit), continued:
  - `SIGNING.REGISTRY-7, SIGNING.POLICY-2: writing the policy is used at the next signing`: given a signing, the current
    key's `createdAt` 2 days ago and the stored policy at `subordinateKeyRotationDays: 30`, when
    `updateUserSecurityPolicy(principal(['config:security:manage']), …)` writes it with
    `subordinateKeyRotationDays: 1` and it signs again within 1 ms, then the key has rotated.
  - `SIGNING.REGISTRY-7: a failed rotation still signs and warns`: given the current key due and
    `vi.spyOn(memoryProviders, 'uploadObject')` rejecting for the manifest's path, when it signs, then it
    returns the outgoing key and `console.warn` was called once with
    `[genoacms:signing] key <keyId> is past its rotation interval but rotating failed; continuing with it. Cause: <message>`.
  - `SIGNING.REGISTRY-7: a policy that cannot be read rotates nothing`: given the current key due and the policy
    read made to reject, when it signs, then it returns the current key and writes no manifest.
  - `SIGNING.REGISTRY-7: a missing seed fails, and is read again at the next signing`: given the current key's
    seed deleted, when it signs, then it rejects with
    `signing/current-key-unavailable: the registry names <keyId> as current but its seed is not in the secret store`;
    when the seed is put back and it signs again within 1 ms, then it resolves to that key.
  - the existing `SIGNING.POLICY-3: the current key does not rotate when due while the policy is damaged`,
    unchanged.

By the amendment (SIGNING.F-11, SIGNING.F-12), in `keyResolution.server.test.ts` (unit), `describe('signing state')`:
- `SIGNING.REGISTRY-7: signings within 60 s read the policy and the seed once` and `SIGNING.REGISTRY-7: concurrent first
  signings read once` also assert that the signings read the manifest once:
  `memory.reads(MANIFEST_PATH)` rose by 1 from before the first signing. The second now
  bootstraps the manifest and resets the module first, so that bootstrapping's own reads are not
  counted.
- `SIGNING.REGISTRY-7: a manifest read begun before this process's own write does not hide it` also asserts
  that the policy was read once during the test.
- `SIGNING.REGISTRY-7: revoking this process's current key is used at the next signing`: given a signing, when
  `revokeSubordinateKey(<its keyId>)` resolves and it signs again within 1 ms, then it returns the
  key the returned manifest names `current`, `resolveVerificationKey(<revoked keyId>)` is not
  `ok`, and the policy has been read twice.
- `SIGNING.REGISTRY-7, SIGNING.F-12: a revocation that fails after writing the manifest is used at the next signing`:
  given a signing and deleting the key file of its key rejecting (`failDeletesOf`), when
  `revokeSubordinateKey(<its keyId>)` rejects and it signs again within 1 ms, then it returns the
  key the stored manifest names `current`, not the revoked one, and
  `resolveVerificationKey(<revoked keyId>)` is not `ok`.
- `SIGNING.REGISTRY-7, SIGNING.F-12: a rotation that fails after writing the manifest is used at the next signing`:
  given a signing and the next write of the manifest's mark rejecting, when `rotateSubordinateKey()` rejects
  and it signs again within 1 ms, then it returns the key the stored manifest names `current`.
- `SIGNING.REGISTRY-7: a key rotated when due is rotated once`: given the current key due (`ageCurrentKey`)
  and a fresh module, when it signs twice within 1 ms, then both return the same key, not the aged
  one, and the stored manifest's `sequence` rose by exactly 1.
- `SIGNING.REGISTRY-7, SIGNING.POLICY-2: a policy written while a refresh is in flight is used by that signing`: given
  the current key's `createdAt` 2 days ago, the stored policy at `subordinateKeyRotationDays: 30`,
  a fresh module and the next policy read held open, when a signing starts, its policy read
  begins, `updateUserSecurityPolicy` writes `subordinateKeyRotationDays: 1` and the held read is
  released, then that signing returns a key other than the aged one.
- `SIGNING.REGISTRY-7: concurrent signings after this process's own write read once`: given a fresh module and
  the next policy read held, when a signing A starts, its read begins, `rotateSubordinateKey()`
  resolves, the next policy read is held again, a signing B starts and its read begins, A's read
  is released and A resolves, a signing C starts and B's read is released, then B and C return
  the same key and the policy was read twice during the test.
- `SIGNING.REGISTRY-7: a manifest that cannot be used fails the signing, and is read again at the next`: given
  a bootstrapped instance, a fresh module and the stored manifest replaced by `not json`, when it
  signs, then it rejects with `registry/unusable: registry-not-json`; when the manifest is put back
  and it signs again within 1 ms, then it resolves to the key the manifest names `current`. (A
  manifest read that rejects is not used: `loadRegistry` reports it as absent, and bootstrapping
  then reads the stored manifest again, so the signing does not fail.)
- `SIGNING.REGISTRY-3, SIGNING.REGISTRY-7: the manifest this process reads right after its own rotation names the new key`:
  given a signing, when `rotateSubordinateKey()` resolves, then `getRegistry()` returns a
  manifest whose `current` is the rotated manifest's.

In `keyResolver.test.ts` (unit), by the amendment:
- `SIGNING.VERIFY-1: a read begun before an invalidation does not fill the cache after the read that
  replaced it`: given a load that answers late with a manifest listing a key, when a resolution
  starts, `invalidate()` is called, a second resolution starts, its load answers with a manifest
  revoking the key and it settles, and only then the late load answers, then the first resolution
  resolves the key, and a third finds it unresolvable.

## Steps

1. **Baseline.** Run `pnpm --filter @genoacms/core test:unit`, `pnpm --filter @genoacms/core check`
   and `pnpm run docs:check`; record the counts.
2. **Tests first.** In a session that has not seen an implementation, add the read counters to
   `memoryStorage.ts` and `memorySecrets.ts`, write the tests of §Tests marked `it.fails`, and
   commit: `test(core): the signing state's tests, expected to fail (RFC-0053)`.
3. **Implementation.** Change `keyResolution.server.ts` and `securityPolicy/user.server.ts` by
   §Details; remove the markers; change no assertion.
4. **Changeset and verification.** Add `.changeset/signing-key-cache.md`, run §Verification, and
   commit the code with this RFC's subject. Then, in a documents commit, bring SIGNING.REGISTRY-7 and SIGNING.POLICY-1 to
   current with their `Test:` lines, set SIGNING.F-10 to `fixed, RFC-0053 (<hash>)`, and set this RFC
   `status: auditing` with `commits`.
5. **Audit.** A falsification audit of SIGNING.REGISTRY-7 by an agent that did not write the code; findings
   amend this RFC (WORKFLOW §8.2). Then `status: implemented` with `audit` (done: `signing.md`
   SIGNING.S-1).
6. **Amendment.** The findings SIGNING.F-11 and SIGNING.F-12 and the decision SIGNING.U-5 in `signing.md`, then this
   RFC, separately. Then the tests of §Tests by the amendment, written first; those that fail
   before the fix (SIGNING.F-12) are marked `it.fails` (`test(core): RFC-0053's audit tests`). Then the
   code by §Details (`fix(core): a failed rotation or revocation also refreshes this process's
   signing state (RFC-0053)`). Then SIGNING.REGISTRY-7 by §Amended by the audit, SIGNING.F-11 and SIGNING.F-12 fixed, the
   commits added to `commits`. The amended statement is audited again.

## Verification

```bash
pnpm --filter @genoacms/core run check
# 0 errors
pnpm --filter @genoacms/core run lint
# 0 errors
pnpm --filter @genoacms/core run test:unit
# all pass, including keyResolution.server.test.ts
node scripts/test-level.mjs e2e
# all pass; configuration.test.ts and securityPolicy.test.ts rotate, revoke and write the policy in the one instance they serve
pnpm run docs:check
# 0 error(s), 0 warning(s)
```

A falsification audit of SIGNING.REGISTRY-7 (WORKFLOW §6.3), by an agent that did not write the code, recorded as
a Verification entry and named in `audit`. Until it finds nothing open, this RFC is `auditing`.

## Critique

**Pros**
- A signing whose copies are fresh costs no round trip and no key derivation; RFC-0052's entries and
  every signed write that exists today get faster alike.
- SIGNING.F-10 is fixed by the same change: a revocation elsewhere reaches every instance within 60 s,
  where today it may never.
- The window is one constant in one module, refreshed through one shared promise, so a burst of
  signings after a cold start or a stale window reads once.

**Cons & trade-offs**
- For up to 60 s after another instance revokes a key, this instance signs with it, and what it
  signs then does not verify (SIGNING.D-13). Today the same instance would fail those writes instead, so
  the failure moves from the write to its verification.
- A key falls due up to 60 s late. Against a rotation interval of at least a day, that is noise.
- Derived secret keys stay in process memory for the life of the process, where today each lives
  for one signing. An attacker who can read the process's memory can already read the seed as it
  is fetched.
- The tests need read counters added to two shared test helpers.

**Blindspots & missed edge cases**
- By the amendment, a change of this process's own that fails before writing anything still
  costs the next signing a read of the manifest and the policy. A failure is rare enough that the
  read is cheaper than deciding whether the write landed.
- The audit's tests of the concurrent refreshes order promises by hand. They pin the order the
  code takes today; a refactor that awaits differently may need them rewritten, not the code.
- An instance whose manifest read fails at a refresh keeps failing to sign until a read succeeds,
  as today; it does not fall back to the copy it had. Signing with a copy whose freshness cannot
  be checked would extend the revoked-key window without bound.
- Cloud Run may keep an idle instance for a long time; the window is measured from the last read,
  so the first signing after a long idle time always reads again, at today's cost.
- Without the generation, a refresh that began before this process rotated, revoked or wrote the
  policy would finish after it and keep the old copies for 60 s; the generation makes it commit
  nothing instead.
- `markSigningStateStale` is module-level, so two copies of the module (a test that forgets
  `vi.resetModules()`, or a bundling mistake) would not see each other's writes. In production
  the module is loaded once.
- Revoking the current key on instance A rotates first; instance B may rotate at the same moment
  because its own copy found the key due. SIGNING.REGISTRY-3's conditional writes make one of them fail with the
  storage's precondition error, which the rotation path already logs and survives.
