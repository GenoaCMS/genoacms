---
type: architecture-index
title: AWS adapter architecture
namespace: AWS
codes: [SHARED]
verified: 624ce2e
---

# AWS adapter architecture

## Overview

Everything GenoaCMS runs on Amazon Web Services: storage, database, secrets, deployment, the runtime
and operator identities, and IAM. RFCs for `@genoacms/adapter-aws` are derived from these documents.
They follow the Spec Workflow ([`docs/WORKFLOW.md`](../../WORKFLOW.md)). The ID prefix is `W`.

**Test references** name test files by path from the repository root, and each test carries the IDs of
the statements it checks in its title (`WORKFLOW.md` §6.2). `packages/adapter-aws/test/conformance.test.js`
runs `@genoacms/conformance` against real AWS, only with `GENOACMS_TEST_AWS=1`.

**Relation to the platform documents** is the one the GCP adapter has
([`adapter-gcp/README.md`](../adapter-gcp/README.md)): [`contracts/`](../contracts/README.md),
[`host.md`](../host.md), [`secrets.md`](../secrets.md) and [`build.md`](../build.md) define the
adapter model and the contracts, and stay authoritative for them; these documents cover only what is
specific to AWS.

**Relation to the GCP adapter.** Both implement the same contracts for the same core. Where a
contract leaves behavior open, the AWS adapter behaves as the GCP adapter does, unless a decision
here says otherwise (D-1).

**Written from the code at `bbb105f`** (2026-09-30), the first architecture document of this
package. The code predated the workflow and diverged from the contracts in many places; each
divergence was a finding, and RFC-0026 brought the code to the Specification.

```mermaid
flowchart LR
  core[GenoaCMS core] -->|service contracts| storage & database & secrets & logging
  operator[Operator] -->|genoa deploy| deploy
  subgraph aws ["@genoacms/adapter-aws"]
    storage[S3]
    database[DynamoDB]
    secrets[Secrets Manager]
    logging[CloudWatch Logs]
    deploy[Deploy procedure]
  end
  deploy --> fn[Lambda and its function URL]
  click storage "storage.md"
  click database "database.md"
  click secrets "secrets.md"
  click logging "logging.md"
  click deploy "deployment.md"
```

### Documents

| Document | Codes | Covers |
| :-- | :-- | :-- |
| this README | SHARED | the package, the identities, IAM, verification, the register of every `W` ID |
| [`storage.md`](storage.md) | STORAGE | S3 |
| [`database.md`](database.md) | DATABASE | DynamoDB |
| [`secrets.md`](secrets.md) | SECRETS | Secrets Manager |
| [`deployment.md`](deployment.md) | DEPLOYMENT | Lambda, its function URL, the deploy procedure |
| [`logging.md`](logging.md) | LOGGING | CloudWatch Logs |

### The package

`@genoacms/adapter-aws` implements four GenoaCMS services on AWS, and logging. Each is a descriptor, which the build
loads and which imports no SDK, and a runtime, which the host constructs per provider
(`contracts/adapter-model.md` CONTRACT.D-16, `host.md` HOST.D-3).

| Export | AWS service | Document |
| :-- | :-- | :-- |
| `./storage`, `./storage/runtime` | S3 | [`storage.md`](storage.md) |
| `./database`, `./database/runtime` | DynamoDB | [`database.md`](database.md) |
| `./secrets`, `./secrets/runtime` | Secrets Manager | [`secrets.md`](secrets.md) |
| `./deployment` (descriptor and procedure; no runtime) | Lambda | [`deployment.md`](deployment.md) |
| `./logging`, `./logging/runtime` | CloudWatch Logs | [`logging.md`](logging.md) |

What every service shares is specified once, in SHARED-1 to SHARED-4 at the end of this README.

---

### Identities

- **The runtime identity** is the Lambda function's execution role, the `aws` target's `role` option. Every runtime client omits `credentials` in production and uses the SDK's default credential provider chain, which on Lambda yields the role's temporary credentials, so no credential ships with the build (`configuration.md` goal 5).
- **The operator identity** is whoever runs `genoa deploy`: the target's `credentials`, resolved on the operator's machine and never embedded in the build, or the operator's own default chain (a profile, SSO, environment variables).

`credentials` on runtime descriptors exists for running outside AWS, for example a development config.

---

### IAM

What each identity needs.

| Identity | Needs | On | Why |
| :-- | :-- | :-- | :-- |
| Runtime | `s3:GetObject`, `s3:PutObject`, `s3:DeleteObject`, `s3:ListBucket` | every configured bucket and its objects | [`storage.md`](storage.md); a move is a copy (get and put) and a delete |
| Runtime | `dynamodb:GetItem`, `PutItem`, `UpdateItem`, `DeleteItem`, `Scan` | every collection's table | [`database.md`](database.md) |
| Runtime | `secretsmanager:GetSecretValue`, `DescribeSecret`, `PutSecretValue`, `CreateSecret`, `DeleteSecret` | the account's secrets, or the names core uses (`GENOACMS_*`) | core creates its signing seeds on first start ([`secrets.md`](secrets.md)) |
| Runtime | `logs:CreateLogGroup`, `logs:CreateLogStream`, `logs:PutLogEvents` | the function's log group | Lambda's logging; the managed policy `AWSLambdaBasicExecutionRole` |
| Runtime | D-9: `logs:CreateLogStream`, `logs:PutLogEvents` | the logging adapter's `logGroup` | logging ([`logging.md`](logging.md)) |
| Runtime | D-10: `logs:DescribeLogGroups`, `logs:PutRetentionPolicy` | the logging adapter's `logGroup` | only with `retentionDays` |
| Operator | `lambda:GetFunction`, `CreateFunction`, `UpdateFunctionCode`, `UpdateFunctionConfiguration`, `GetFunctionUrlConfig`, `CreateFunctionUrlConfig`, `AddPermission` | the function | [`deployment.md`](deployment.md) |
| Operator | `lambda:GetLayerVersion` | the Lambda Web Adapter layer | the function uses it (S-1) |
| Operator | `iam:PassRole` | the execution role | a function can only be given a role its deployer may pass |
| Operator | `s3:PutObject` | the artifact bucket, `.genoacms/deployment/*` | DEPLOYMENT-7 |

A missing runtime grant fails loudly at runtime with AWS's `AccessDenied` error. `genoa deploy` does
not check grants, as on GCP (`adapter-gcp/deployment.md` GCP.Q-2).

---

### Open findings

None.

## Specification

### Shared (`src/shared.js`)

#### AWS.SHARED-1 · Credentials shape

`AwsCredentials` is `{ accessKeyId: string, secretAccessKey: string, sessionToken?: string }`, the SDK's static credentials. It is passed to the clients unchanged.

- Test: `packages/adapter-aws/src/shared.test-d.ts` (unverified: that it is passed to the clients unchanged, which SHARED-4's tests check)
- Level: unit

#### AWS.SHARED-2 · Unknown options are refused

Every descriptor refuses option keys outside its list, one reason per key: `unknown option '<key>'`.

- Test: `packages/adapter-aws/src/database/descriptor.test.ts`, `packages/adapter-aws/src/deployment/descriptor.test.ts`, `packages/adapter-aws/src/secrets/descriptor.test.ts`, `packages/adapter-aws/src/storage/descriptor.test.ts`
- Level: unit

#### AWS.SHARED-3 · Required string options

A required string option that is missing, not a string or empty yields `<key> is required and must be a non-empty string`. `region` is required by every descriptor.

- Test: `packages/adapter-aws/src/database/descriptor.test.ts`, `packages/adapter-aws/src/deployment/descriptor.test.ts`, `packages/adapter-aws/src/secrets/descriptor.test.ts`, `packages/adapter-aws/src/storage/descriptor.test.ts`
- Level: unit

#### AWS.SHARED-4 · One client per provider, the default chain by default

Each provider construction creates its own client with `{ region }`, plus `credentials` only when given. Otherwise the SDK's default credential provider chain applies. Two providers on one AWS service share neither client nor credential, so two regions or two accounts can be served at once.

- Test: `packages/adapter-aws/src/database/runtime.test.ts`, `packages/adapter-aws/src/secrets/runtime.test.ts`, `packages/adapter-aws/src/storage/runtime.test.ts`
- Level: unit

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-1 | The AWS adapter matches the GCP adapter where the contract is silent |  | [why](README.background.md#d-1) |
| D-2 | SDK errors propagate unchanged |  | [why](README.background.md#d-2) |
