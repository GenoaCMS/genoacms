---
type: rfc
number: 63
title: Bump default cloud deploy runtimes to Node 24 and make AWS runtime configurable
status: draft
commits: []
audit: []
depends: []
architecture: [architecture/adapter-gcp/deployment.md, architecture/adapter-gcp/README.md, architecture/adapter-aws/deployment.md, architecture/adapter-aws/README.md]
changes: [DEP-3 breaking, DEP-4 compatible, LMB-2 compatible, LMB-3 compatible, LMB-9 breaking, LMB-11 breaking]
commit-subject: "feat(adapter-gcp,adapter-aws): default deploy runtimes to Node 24 and add AWS runtime option (RFC-0063)"
---

# RFC-0063: Bump default cloud deploy runtimes to Node 24 and make AWS runtime configurable

## Summary

Closes `GF40` (`docs/architecture/adapter-gcp/deployment.md`, decided in `GU14`) and `WF29`
(`docs/architecture/adapter-aws/deployment.md`, decided in `WU8`, `WD12`) ahead of Node 22 EOL
(2027-04-30), aligning both cloud deployment targets with CI's Node 24 runtime:

1. **GCP Cloud Run functions default to `nodejs24` (`GF40`, `DEP-3`, `DEP-4`).**
   - Change `DEFAULT_RUNTIME` in `packages/adapter-gcp/src/deployment/settings.ts` from `'nodejs22'`
     to `'nodejs24'` (supported by Cloud Run functions through deprecation 2028-04-30 / decommission
     2028-10-31), and update the validation hint message to
     `"runtime must be a Node.js runtime such as 'nodejs24'"`.
2. **AWS Lambda defaults to `nodejs24.x` and exposes optional `runtime` setting (`WF29`, `LMB-2`,
   `LMB-3`, `LMB-9`, `LMB-11`).**
   - Add optional `runtime?: string` (default `'nodejs24.x'`, supported on AWS Lambda Amazon Linux
     2023 through 2028-04-30) to `FunctionSettings` and `SETTING_KEYS` in
     `packages/adapter-aws/src/deployment/settings.ts`, validated against `/^nodejs\d+\.x$/` with
     reason `"runtime must be a Node.js Lambda runtime such as 'nodejs24.x'"`.
   - Pass `Runtime: (options.runtime ?? DEFAULT_RUNTIME) as Runtime` in
     `packages/adapter-aws/src/deployment/functions.ts` for both `CreateFunction` (`LMB-9`) and
     `UpdateFunctionConfiguration` (`LMB-11`).

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/adapter-gcp/src/deployment/settings.ts` | Change `DEFAULT_RUNTIME` to `'nodejs24'` and update `runtime` validation hint to `'nodejs24'` |
| `packages/adapter-gcp/src/deployment/settings.test.ts` | Update `DEP-3` / `DEP-4` tests for `'nodejs24'` default and validation hint |
| `packages/adapter-gcp/src/deployment/procedure.test.ts` | Update `DEP-10` tests asserting default `'nodejs24'` |
| `packages/adapter-gcp/test/contract/deployment.test.ts` | Update default runtime assertion from `'nodejs22'` to `'nodejs24'` |
| `packages/adapter-gcp/README.md` | Update default runtime table row and validation example from `nodejs22` to `nodejs24` |
| `packages/adapter-aws/src/deployment/settings.ts` | Add optional `runtime?: string` to `FunctionSettings`, add `'runtime'` to `SETTING_KEYS`, export `DEFAULT_RUNTIME = 'nodejs24.x'`, and add `runtime` validation rule (`/^nodejs\d+\.x$/`) |
| `packages/adapter-aws/src/deployment/functions.ts` | Replace hardcoded `const RUNTIME = 'nodejs22.x'` with `DEFAULT_RUNTIME` import and use `(options.runtime ?? DEFAULT_RUNTIME) as Runtime` |
| `packages/adapter-aws/src/deployment/descriptor.test.ts` | Add `LMB-2` / `LMB-3` tests for valid and invalid `runtime` values and validation order |
| `packages/adapter-aws/src/deployment/procedure.test.ts` | Update `LMB-9` / `LMB-11` default assertions from `'nodejs22.x'` to `'nodejs24.x'` and add tests verifying a custom `runtime` option reaches both `CreateFunction` and `UpdateFunctionConfiguration` |
| `packages/adapter-aws/test/contract/deployment.test.ts` | Assert deployed default function runtime is `'nodejs24.x'` (`LMB-9`, `LMB-11`) |
| `packages/adapter-aws/README.md` | Document optional `runtime` option (default `nodejs24.x`) and update deploy step summary |

## Specification

### Normative statement changes

#### DEP-3 · Function settings (`docs/architecture/adapter-gcp/deployment.md`)

Settings, all optional, with defaults and API mapping:
- `runtime`: `/^nodejs\d+$/`, default `nodejs24` → `buildConfig.runtime`
- `memory`: `/^\d+(M|Mi|G|Gi)$/`, platform default → `serviceConfig.availableMemory`
- `timeoutSeconds`: integer 1–3600, platform default → `serviceConfig.timeoutSeconds`
- `minInstances`: integer ≥ 0, default 0 → `serviceConfig.minInstanceCount`
- `maxInstances`: integer ≥ 1, default 1 → `serviceConfig.maxInstanceCount`
- `ingress`: `all` | `internal` | `internal-and-gclb`, default `all` → `serviceConfig.ingressSettings` 1 | 2 | 3
- `serviceAccount`: `/^[^@\s]+@[^@\s]+$/`, default the project's compute account → `serviceConfig.serviceAccountEmail`

#### DEP-4 · Setting validation (`docs/architecture/adapter-gcp/deployment.md`)

An invalid present setting yields exactly one reason, in DEP-3's key order: `runtime must be a
Node.js runtime such as 'nodejs24'`, `memory must be a size such as '512Mi' or '1Gi'`,
`timeoutSeconds must be an integer from 1 to 3600`, `minInstances must be an integer of at least 0`,
`maxInstances must be an integer of at least 1`, `ingress must be 'all', 'internal' or
'internal-and-gclb'`, `serviceAccount must be a service account email`. After those, when both
instance counts are valid and `minInstances > maxInstances`: `minInstances must not exceed
maxInstances`.

#### LMB-2 · Options (`docs/architecture/adapter-aws/deployment.md`)

Options: `region: string`, `role: string` (the execution role's ARN) and `artifactBucket: string`,
all required non-empty (AWS-3); `functionName?: string`, default `genoacms`; `runtime?: string`,
default `nodejs24.x`; `memory?: number`, megabytes, default 1024; `timeoutSeconds?: number`, default
30; `origin?: string`; `credentials?: Secret<AwsCredentials>`, the operator identity, resolved on
the operator's machine and never embedded in the build. Any other key is refused (AWS-2), including
the former `accountId`.

#### LMB-3 · Option validation (`docs/architecture/adapter-aws/deployment.md`)

An invalid present option yields exactly one reason, in this order: `role must be an IAM role ARN`
unless it matches `/^arn:aws[a-z-]*:iam::\d{12}:role\/.+$/`; `functionName must be 1 to 64 letters,
digits, '-' or '_'`; `runtime must be a Node.js Lambda runtime such as 'nodejs24.x'` unless it
matches `/^nodejs\d+\.x$/`; `memory must be an integer from 128 to 10240`; `timeoutSeconds must be an
integer from 1 to 900`; `origin must be an absolute http(s) origin such as
'https://cms.example.com'` unless it matches `/^https?:\/\/[^/\s]+$/`.

#### LMB-9 · Creating (`docs/architecture/adapter-aws/deployment.md`)

`CreateFunction` with `FunctionName`, `Role: role`, `Runtime: options.runtime ?? 'nodejs24.x'`,
`Architectures: ['x86_64']`, `Handler: 'run.sh'`, `MemorySize: memory`, `Timeout: timeoutSeconds`,
`Code: { S3Bucket: artifactBucket, S3Key }` of LMB-7,
`Layers: ['arn:aws:lambda:<region>:753240598075:layer:LambdaAdapterLayerX86:30']`, the Lambda Web
Adapter (WS1), and `Environment` of LMB-10. The procedure waits until the function is `Active`. It
then sends `CreateFunctionUrlConfig` with `AuthType: 'NONE'` and `InvokeMode: 'BUFFERED'`, and two
`AddPermission` calls with the principal `*` (WS3): `StatementId: 'FunctionURLAllowPublicAccess'`,
`Action: 'lambda:InvokeFunctionUrl'`, `FunctionUrlAuthType: 'NONE'`; and
`StatementId: 'FunctionURLInvokeAllowPublicAccess'`, `Action: 'lambda:InvokeFunction'`,
`InvokedViaFunctionUrl: true`. `ResourceConflictException` from any of the three, because the URL or
the statement already exists, is not an error.

#### LMB-11 · Updating (`docs/architecture/adapter-aws/deployment.md`)

`UpdateFunctionCode` with the `S3Bucket` and `S3Key` of LMB-7, then a wait until the update
succeeded, then `UpdateFunctionConfiguration` with every setting of LMB-9 (including
`Runtime: options.runtime ?? 'nodejs24.x'`) except `FunctionName`, `Architectures` and `Code`, then
a wait again. The function URL and permission are then ensured as in LMB-9.

### Implementation details

- **`packages/adapter-gcp/src/deployment/settings.ts`:**
  - `const DEFAULT_RUNTIME = 'nodejs24'`
  - `runtime: [value => matches(value, /^nodejs\d+$/), "runtime must be a Node.js runtime such as 'nodejs24'"]`
- **`packages/adapter-aws/src/deployment/settings.ts`:**
  ```ts
  export interface FunctionSettings {
    functionName?: string
    runtime?: string
    memory?: number
    timeoutSeconds?: number
    origin?: string
  }
  export const SETTING_KEYS = ['functionName', 'runtime', 'memory', 'timeoutSeconds', 'origin'] as const
  export const DEFAULT_RUNTIME = 'nodejs24.x'
  const RUNTIME = /^nodejs\d+\.x$/
  ```
  Insert `{ key: 'runtime', applies: isGiven, valid: value => matches(value, RUNTIME), reason: "runtime must be a Node.js Lambda runtime such as 'nodejs24.x'" }` right after `functionName` in `RULES`.
- **`packages/adapter-aws/src/deployment/functions.ts`:**
  Import `type Runtime` from `@aws-sdk/client-lambda` and `DEFAULT_RUNTIME` from `./settings.js`; set
  `Runtime: (options.runtime ?? DEFAULT_RUNTIME) as Runtime` in `configuration(options)`.

## Non-goals

- Do not update `packages/demo-deploy/firebase.json` (demo Firebase Functions config is outside
  `@genoacms/adapter-gcp` and `@genoacms/adapter-aws`).
- Do not bump the Lambda Web Adapter layer version (`LambdaAdapterLayerX86:30`) or CI's Node version.
- Do not validate runtime availability against live GCP/AWS APIs at config load time (`GD3`, `WD12`).

## Tests

- `packages/adapter-gcp/src/deployment/settings.test.ts` (unit) › `DEP-3: builds on nodejs24 unless a runtime is named` & `DEP-4`: verifies default `nodejs24`, custom `runtime` override, and validation message `"runtime must be a Node.js runtime such as 'nodejs24'"`.
- `packages/adapter-gcp/src/deployment/procedure.test.ts` (unit) › `DEP-10: builds on nodejs24 and runs as the configured service account`: verifies `buildConfig.runtime === 'nodejs24'`.
- `packages/adapter-aws/src/deployment/descriptor.test.ts` (unit) › `LMB-2, LMB-3: accepts valid Node.js Lambda runtimes and rejects invalid runtime values in order`: accepts `'nodejs24.x'`, `'nodejs22.x'`, `'nodejs26.x'`; rejects `'nodejs24'`, `'python3.12'`, `''`, `24` with `"runtime must be a Node.js Lambda runtime such as 'nodejs24.x'"` in order between `functionName` and `memory`.
- `packages/adapter-aws/src/deployment/procedure.test.ts` (unit) › `LMB-9, LMB-11: creates and updates with nodejs24.x by default and honors an explicit runtime option`: verifies `Runtime: 'nodejs24.x'` by default on create and update, and `Runtime: 'nodejs22.x'` when explicitly configured.
- `packages/adapter-gcp/test/contract/deployment.test.ts` (contract) & `packages/adapter-aws/test/contract/deployment.test.ts` (contract): assert deployed default function runtime is `'nodejs24'` (GCP) and `'nodejs24.x'` (AWS) on `main`.

## Steps

1. Baseline: run tests and typechecks for `@genoacms/adapter-gcp` and `@genoacms/adapter-aws`.
2. Update `adapter-gcp` settings, tests, contract test, and README; update `adapter-aws` settings, `functions.ts`, tests, contract test, and README.
3. Run §Verification (`build`, `test`, `docs:check`).
4. Update `docs/architecture/adapter-gcp/deployment.md`, `adapter-gcp/README.md`, `adapter-aws/deployment.md`, and `adapter-aws/README.md` (`DEP-3`, `DEP-4`, `LMB-2`, `LMB-3`, `LMB-9`, `LMB-11` current; `GF40`, `WF29` fixed) and mark this RFC `auditing` with `commits`.
5. Run cross-provider falsification audit, fix any findings, record audit entry, and mark `implemented`.

## Verification

```bash
pnpm --filter @genoacms/adapter-gcp run build && pnpm --filter @genoacms/adapter-gcp run test
# builds and passes with nodejs24 default
pnpm --filter @genoacms/adapter-aws run build && pnpm --filter @genoacms/adapter-aws run test
# builds and passes with nodejs24.x default and configurable runtime
node docs/tools/map.mjs docs && node docs/tools/check-docs.mjs docs
# 0 error(s), 0 warning(s)
```

A falsification audit of `DEP-3`, `DEP-4`, `LMB-2`, `LMB-3`, `LMB-9`, and `LMB-11` by an agent from
a different model family that did not write the code, recorded in Verification and named in `audit`.

## Critique

**Pros**
- Moves both cloud deployment targets off Node 22 well ahead of Node 22 EOL (2027-04-30) and aligns
  deployed runtimes with CI's Node 24.
- Brings `@genoacms/adapter-aws/deployment` to parity with `@genoacms/adapter-gcp/deployment` by
  allowing operators to pin or upgrade `runtime` without waiting for an adapter release.

**Cons & trade-offs**
- Changing default runtimes (`DEP-3`, `LMB-9`, `LMB-11`) is classified `breaking`: the next deploy
  of any existing deployment without an explicit `runtime` upgrades the function to Node 24.
- Pattern validation (`/^nodejs\d+\.x$/` and `/^nodejs\d+$/`) intentionally accepts future Node
  versions and delegates platform availability checks to GCP/AWS at deploy time (`GD3`, `WD12`).

**Blindspots & missed edge cases**
- AWS Lambda Node 24 removed callback-based handlers (`(event, context, callback)`), which does not
  affect GenoaCMS because `LMB-4` runs `exec node genoacms-lambda.js` behind the Lambda Web Adapter
  (`run.sh`), never using Lambda's Node handler interface.
- Contract tests (`adapter-gcp/test/contract/deployment.test.ts` and
  `adapter-aws/test/contract/deployment.test.ts`) do not run on PRs (deferred until push to `main`
  with cloud credentials); verify live `nodejs24` / `nodejs24.x` deployment on `main` CI run.
- `@aws-sdk/client-lambda` `Runtime` union already includes `'nodejs24.x'` and `'nodejs26.x'`, and
  casting `options.runtime as Runtime` allows future runtimes (e.g. `'nodejs28.x'`) without a type
  error.
