---
type: architecture
title: AWS secrets: Secrets Manager
codes: [SECRETS]
verified: 1796b78
---

# AWS secrets: Secrets Manager

Part of the [AWS adapter architecture](README.md). Markers, IDs and test references as defined there.

## Overview

`@genoacms/adapter-aws/secrets` will serve GenoaCMS secrets from Secrets Manager (U-3). Core uses a
secrets provider for its signing seeds and key registry: it claims the root seed atomically on first
start, stores one seed per subordinate key, and deletes a seed once no key signs with it.

### Open findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-28 | **A secret just force-deleted can still be read, or fail to read** (SECRETS-3, SECRETS-6). In CI run 41060972002 on `main` (2026-10-30), right after `deleteSecret`, `GetSecretValue` failed with `InvalidRequestException` ("marked for deletion") while the `DescribeSecret` that SECRETS-3 then sends showed no `DeletedDate`, so `getSecret` threw instead of returning `undefined`. In CI run 41093472430 the same day, `GetSecretValue` right after `deleteSecret` still returned the deleted value. S-6 and S-8 never saw either order. SECRETS-3 holds once the delete is visible; the contract test waits for it. | open |

## Specification

### Descriptor

#### AWS.SECRETS-1 · Descriptor

Specifier `@genoacms/adapter-aws/secrets`, kind `secrets`. Runtime specifier `@genoacms/adapter-aws/secrets/runtime`. Options `region: string` (required) and `credentials?: BootstrapSecret<AwsCredentials>` (`env()` or `inline()` only, `secrets.md` D5), decoded as JSON. Validation follows SHARED-2 and SHARED-3.

- Test: `packages/adapter-aws/src/secrets/descriptor.test.ts`
- Level: unit

### Runtime

One `SecretsManagerClient` per provider (SHARED-4). Every error not named below propagates unchanged
(D-2).

#### AWS.SECRETS-2 · Keys are secret names

A key is used as the secret's `SecretId` and `Name` unchanged. A key Secrets Manager does not accept fails with its error.

- Test: `packages/adapter-aws/src/secrets/runtime.test.ts`, `packages/adapter-aws/test/contract/secrets.test.ts`
- Level: unit, contract

#### AWS.SECRETS-3 · Reading

`getSecret(key)` sends `GetSecretValue` and returns its `SecretString`, the `AWSCURRENT` version's value. It returns `undefined` when, and only when, the call fails with `ResourceNotFoundException`, or fails with `InvalidRequestException` and a `DescribeSecret` of the key then shows a `DeletedDate` or fails with `ResourceNotFoundException` (D-6). Otherwise that `InvalidRequestException` propagates, and so does an error of the `DescribeSecret`. A secret holding only `SecretBinary` throws `secrets/not-a-string: <key>`.

- Test: `packages/adapter-aws/src/secrets/runtime.test.ts`, `packages/adapter-aws/test/contract/secrets.test.ts`
- Level: unit, contract

#### AWS.SECRETS-4 · Overwriting

`setSecret(key, value)` sends `PutSecretValue` with `SecretString: value`. On `ResourceNotFoundException` it sends `CreateSecret` with `Name: key` and `SecretString: value`; if that fails with `ResourceExistsException`, because another caller created it meanwhile, it sends `PutSecretValue` once more. It resolves `true`.

- Test: `packages/adapter-aws/src/secrets/runtime.test.ts`, `packages/adapter-aws/test/contract/secrets.test.ts`
- Level: unit, contract

#### AWS.SECRETS-5 · Atomic claim

`setSecretIfAbsent(key, value)` sends `CreateSecret` with `Name: key` and `SecretString: value`, and resolves `true`. `ResourceExistsException` resolves `false`.

- Test: `packages/adapter-aws/src/secrets/runtime.test.ts`, `packages/adapter-aws/test/contract/secrets.test.ts`
- Level: unit, contract

#### AWS.SECRETS-6 · Deleting

`deleteSecret(key)` sends `DescribeSecret` of the key, and resolves `false` when it fails with `ResourceNotFoundException` or shows a `DeletedDate` (D-6). Any other error of the `DescribeSecret` propagates, and no `DeleteSecret` is sent. Otherwise it sends `DeleteSecret` with `ForceDeleteWithoutRecovery: true` and resolves `true`; `ResourceNotFoundException` from it resolves `false`. It does not wait for the delete to complete. For a secret deleted moments before, `DescribeSecret` can still show it live, and the delete then resolves `true` (F-27); once the delete is visible it resolves `false`.

- Test: `packages/adapter-aws/src/secrets/runtime.test.ts`, `packages/adapter-aws/test/contract/secrets.test.ts`
- Level: unit, contract

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-18 | A GenoaCMS key is a secret of the same name | SECRETS-2 | [why](secrets.background.md#d-18) |
| D-19 | A claim is one call | SECRETS-5 | [why](secrets.background.md#d-19) |
| D-20 | Superseded values are left to Secrets Manager | SECRETS-4 | [why](secrets.background.md#d-20) |
| D-5 | Secrets are deleted without a recovery window | SECRETS-6 | [why](secrets.background.md#d-5) |
| D-6 | A secret scheduled for deletion is absent | SECRETS-3, SECRETS-6 | [why](secrets.background.md#d-6) |
