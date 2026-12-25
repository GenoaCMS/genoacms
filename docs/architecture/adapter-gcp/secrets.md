---
type: architecture
title: GCP secrets: Secret Manager
codes: [SECRETS]
verified: aa17eb9
---

# GCP secrets: Secret Manager

Part of the [GCP adapter architecture](README.md). Markers, IDs and test references as defined there.

## Overview

`@genoacms/adapter-gcp/secrets` is the production secrets store on GCP. The host resolves `secret()`
references through it (`secrets.md`), and core reads and writes its own signing material
through it directly: the root seed, the two sequence marks and the subordinate seeds
(`secrets.md`, *Bootstrap ordering*). Only one secrets provider may be configured (`secrets.md`, non-goal).

**Who overwrites.** `setSecret` is called by root rotation (`GENOACMS_ROOT_KEY_SEED`, once per
rotation), by the key manifest's mark (`GENOACMS_KEY_REGISTRY_SEQUENCE`, on every change to the key
manifest, `signing.md` SIGNING.REGISTRY-4) and by the security policy's mark (`GENOACMS_SECURITY_POLICY_SEQUENCE`,
on every write of the policy, `signing.md` SIGNING.POLICY-2). Subordinate seeds are claimed with `setSecretIfAbsent` and never overwritten. Under an instance prefix, each of these is stored as `<prefix>__<name>` (`secrets.md` SECRETS.REFERENCE-9); the adapter receives that name and stores it verbatim.

### Operations

Secrets created before RFC-0022 have no destroy TTL, so SECRETS-9 destroys their superseded versions
immediately. Operators set it once per overwritten secret:

```bash
gcloud secrets update <SECRET> --project <projectId> --version-destroy-ttl=604800s
```

### Open findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-39 | **A read right after an overwrite can return the previous value** (SECRETS-5). In CI run 41066977257 on `main` (2026-10-30), `setSecret(k, 'a')`, `setSecret(k, 'b')`, then `getSecret(k)` returned `'a'`: `latest` had not yet moved to the new version. | open |
| F-27 | **Disabling a version, and deleting a secret, take effect after a delay** (SECRETS-4, SECRETS-11). Right after `disableSecretVersion`, or after `deleteSecret`, reading `latest` can still return the old value (CI saw the latter on 2026-10-29): RFC-0025's contract test saw it in CI (2026-09-30), and one unexplained local failure of the same test was likely the same. SECRETS-4 holds once the change has propagated. So a secret disabled to revoke it is still served for a short while. | documented; the contract tests wait up to 30 s |

## Specification

### Descriptor

#### GCP.SECRETS-1 · Descriptor

Specifier `@genoacms/adapter-gcp/secrets`, kind `secrets`. Runtime specifier `@genoacms/adapter-gcp/secrets/runtime`. Options `projectId: string` (required) and `credentials?: BootstrapSecret<ServiceAccount>`, decoded as JSON (`secretOptions: { credentials: 'json' }`). Validation follows SHARED-2 and SHARED-3.

- Test: `packages/adapter-gcp/src/secrets/descriptor.test.ts`
- Level: unit

### Runtime

The runtime constructs one `SecretManagerServiceClient({ projectId, credentials? })` per provider
(SHARED-4). Secret names are `projects/<projectId>/secrets/<key>`, and every method validates `key` with
the contract's `assertValidSecretKey` before any call.

#### GCP.SECRETS-2 · ADC without credentials

Without `credentials`, the client is constructed with `{ projectId }` only (ADC).

- Test: `packages/adapter-gcp/src/secrets/runtime.test.ts`
- Level: unit

#### GCP.SECRETS-3 · Reading the latest version

`getSecret(key)` reads `projects/<p>/secrets/<key>/versions/latest` and returns its payload as a UTF-8 string. A payload of `null` or `undefined` returns `undefined`.

- Test: `packages/adapter-gcp/src/secrets/runtime.test.ts`, `packages/adapter-gcp/test/contract/secrets.test.ts`
- Level: unit, contract

#### GCP.SECRETS-4 · Absence is only NOT_FOUND

`getSecret` returns `undefined` when, and only when, the call fails with gRPC `NOT_FOUND` (5). Every other failure propagates unchanged, including a disabled or destroyed `latest`.

- Test: `packages/adapter-gcp/src/secrets/runtime.test.ts`, `packages/adapter-gcp/test/contract/secrets.test.ts`
- Level: unit, contract

#### GCP.SECRETS-5 · Overwriting

`setSecret(key, value)` ensures the secret exists: `getSecret` on the secret resource; on `NOT_FOUND`, `createSecret` with the resource of SECRETS-7, where `ALREADY_EXISTS` (6) from a concurrent creator is not an error. It then adds a version with `value` as UTF-8, runs SECRETS-8 when the added version has a name, and resolves `true`.

- Test: `packages/adapter-gcp/src/secrets/runtime.test.ts`, `packages/adapter-gcp/test/contract/secrets.test.ts`
- Level: unit, contract

#### GCP.SECRETS-6 · Atomic claim

`setSecretIfAbsent(key, value)` calls `createSecret` (resource of SECRETS-7). `ALREADY_EXISTS` resolves `false` without adding a version. Any other error propagates. On success it adds the version and resolves `true`.

- Test: `packages/adapter-gcp/src/secrets/runtime.test.ts`, `packages/adapter-gcp/test/contract/secrets.test.ts`
- Level: unit, contract

#### GCP.SECRETS-7 · Recovery window on create

**Every secret the adapter creates** has automatic replication and `versionDestroyTtl` of 604800 seconds (7 days).

- Test: `packages/adapter-gcp/src/secrets/runtime.test.ts`, `packages/adapter-gcp/test/contract/secrets.test.ts`
- Level: unit, contract

#### GCP.SECRETS-8 · Destroying superseded versions

After adding a version, `setSecret` lists the secret's versions with filter `state:ENABLED` and destroys, in list order, every one whose version number (the last path segment, a positive integer) is lower than the version just added. Higher-numbered versions are kept.

- Test: `packages/adapter-gcp/src/secrets/runtime.test.ts`, `packages/adapter-gcp/test/contract/secrets.test.ts`
- Level: unit, contract

#### GCP.SECRETS-9 · Cleanup is best effort

SECRETS-8 is best effort. Any error in it, including a version name that is not numbered (`secrets/unexpected-version-name: <name>`), is reported as a warning, `secrets/cleanup-failed: <key>: <message>`, and `setSecret` still resolves `true`.

- Test: `packages/adapter-gcp/src/secrets/runtime.test.ts`
- Level: unit

#### GCP.SECRETS-10 · Claims do not clean up

`setSecretIfAbsent` does no cleanup.

- Test: `packages/adapter-gcp/src/secrets/runtime.test.ts`
- Level: unit

#### GCP.SECRETS-11 · Deleting a secret

`deleteSecret(key)` deletes the secret with all its versions and resolves `true`. `NOT_FOUND` resolves `false`. Other errors propagate.

- Test: `packages/adapter-gcp/src/secrets/runtime.test.ts`, `packages/adapter-gcp/test/contract/secrets.test.ts`
- Level: unit, contract

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-4 | `setSecret` destroys the versions it supersedes, with a recovery window | SECRETS-7, SECRETS-10 | [why](secrets.background.md#d-4) |
| D-22 | Why absence is narrow | SECRETS-4 | [why](secrets.background.md#d-22) |
| D-23 | Why claims are two calls | SECRETS-6 | [why](secrets.background.md#d-23) |
