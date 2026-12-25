---
type: rfc
number: 63
title: Node 24 cloud deploy runtimes, AWS runtime option, and GCP public access by default
status: auditing
commits: [9882f21d, a3d92c4f]
audit: [GCP.S-16]
depends: []
architecture: [architecture/adapter-gcp/deployment.md, architecture/adapter-gcp/README.md, architecture/adapter-aws/deployment.md, architecture/adapter-aws/README.md]
changes: [GCP.DEPLOYMENT-2 compatible, GCP.DEPLOYMENT-3 breaking, GCP.DEPLOYMENT-4 compatible, GCP.DEPLOYMENT-13 compatible, GCP.DEPLOYMENT-15 added, AWS.DEPLOYMENT-2 compatible, AWS.DEPLOYMENT-3 compatible, AWS.DEPLOYMENT-9 breaking, AWS.DEPLOYMENT-11 breaking]
commit-subject: "feat(adapter-gcp,adapter-aws): default deploy runtimes to Node 24, add AWS runtime option, and enable GCP public access by default (RFC-0063)"
---

# RFC-0063: Node 24 cloud deploy runtimes, AWS runtime option, and GCP public access by default

## Summary

Closes `GCP.F-40` (`docs/architecture/adapter-gcp/deployment.md`, decided in `GCP.U-14`), `AWS.F-29`
(`docs/architecture/adapter-aws/deployment.md`, decided in `AWS.U-8`, `AWS.D-12`), and `GCP.U-15` / `GCP.D-15`
(public unauthenticated access by default on GCP deploys):

1. **GCP Cloud Run functions default to `nodejs24` (`GCP.F-40`, `GCP.DEPLOYMENT-3`, `GCP.DEPLOYMENT-4`).**
   - Change `DEFAULT_RUNTIME` in `packages/adapter-gcp/src/deployment/settings.ts` from `'nodejs22'`
     to `'nodejs24'` (supported by Cloud Run functions through deprecation 2028-04-30 / decommission
     2028-10-31), and update the validation hint message to
     `"runtime must be a Node.js runtime such as 'nodejs24'"`.
2. **GCP Cloud Run functions enable public unauthenticated access by default (`GCP.U-15`, `GCP.D-15`,
   `GCP.DEPLOYMENT-2`, `GCP.DEPLOYMENT-3`, `GCP.DEPLOYMENT-4`, `GCP.DEPLOYMENT-13`, `GCP.DEPLOYMENT-15`).**
   - Add optional `allowUnauthenticated?: boolean` (default `true`) to `FunctionSettings` and
     `SETTING_KEYS`, validated as boolean (`allowUnauthenticated must be a boolean`).
   - After `createFunction` / `updateFunction` completes, unless `allowUnauthenticated === false`,
     call Cloud Run Admin API v2 (`https://run.googleapis.com/v2/<service>:getIamPolicy` and
     `:setIamPolicy`) using `GoogleAuth` with the operator's credentials (`GCP.DEPLOYMENT-13`) to ensure an
     unconditional `roles/run.invoker` binding for `allUsers` exists while preserving all other
     bindings and `etag`. (Cloud Run functions 2nd gen run on Cloud Run, so `roles/run.invoker` on
     the backing Cloud Run service — not 1st-gen `roles/cloudfunctions.invoker` — enables browser
     access and prevents post-deploy HTTP 403/400 denials.)
3. **AWS Lambda defaults to `nodejs24.x` and exposes optional `runtime` setting (`AWS.F-29`, `AWS.DEPLOYMENT-2`,
   `AWS.DEPLOYMENT-3`, `AWS.DEPLOYMENT-9`, `AWS.DEPLOYMENT-11`).**
   - Add optional `runtime?: string` (default `'nodejs24.x'`, supported on AWS Lambda Amazon Linux
     2023 through 2028-04-30) to `FunctionSettings` and `SETTING_KEYS` in
     `packages/adapter-aws/src/deployment/settings.ts`, validated against `/^nodejs\d+\.x$/` with
     reason `"runtime must be a Node.js Lambda runtime such as 'nodejs24.x'"`.
   - Pass `Runtime: (options.runtime ?? DEFAULT_RUNTIME) as Runtime` in
     `packages/adapter-aws/src/deployment/functions.ts` for both `CreateFunction` (`AWS.DEPLOYMENT-9`) and
     `UpdateFunctionConfiguration` (`AWS.DEPLOYMENT-11`).

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/adapter-gcp/src/deployment/settings.ts` | Change `DEFAULT_RUNTIME` to `'nodejs24'`, update `runtime` validation hint to `'nodejs24'`, add optional `allowUnauthenticated?: boolean` to `FunctionSettings`, `SETTING_KEYS`, and `RULES` |
| `packages/adapter-gcp/src/deployment/functions.ts` | Return `{ url, service }` from `deployFunction` (or call `ensurePublicAccess(service, credentials)` after `completeOperation` when `allowUnauthenticated !== false`) using `GoogleAuth` + `fetch` against `run.googleapis.com/v2` |
| `packages/adapter-gcp/src/deployment/procedure.ts` | Thread `options.credentials` and `options.allowUnauthenticated` into `deployFunction` / `ensurePublicAccess` |
| `packages/adapter-gcp/src/deployment/settings.test.ts` | Update `GCP.DEPLOYMENT-3` / `GCP.DEPLOYMENT-4` tests for `'nodejs24'` default, validation hint, and `allowUnauthenticated` boolean validation |
| `packages/adapter-gcp/src/deployment/descriptor.test.ts` | Verify `allowUnauthenticated` is accepted by descriptor validation and invalid values are refused (`GCP.DEPLOYMENT-2`, `GCP.DEPLOYMENT-4`) |
| `packages/adapter-gcp/src/deployment/procedure.test.ts` | Update `GCP.DEPLOYMENT-10` tests asserting default `'nodejs24'`; mock `google-auth-library` and Cloud Run IAM `fetch` responses; add unit tests for `GCP.DEPLOYMENT-13` / `GCP.DEPLOYMENT-15` (adds `allUsers` when absent, preserves other bindings + `etag`, skips `setIamPolicy` when already bound, skips both when `allowUnauthenticated: false`, throws `deploy/iam-failed` on non-ok response) |
| `packages/adapter-gcp/test/contract/deployment.test.ts` | Update default runtime assertion from `'nodejs22'` to `'nodejs24'` and verify anonymous HTTP request to the deployed URL is not rejected with Cloud Run IAM 403 (`GCP.DEPLOYMENT-15`) |
| `packages/adapter-gcp/README.md` | Update default runtime table row and validation example from `nodejs22` to `nodejs24`; document `allowUnauthenticated` option (default `true`) and operator Cloud Run IAM permissions (`run.services.getIamPolicy`, `run.services.setIamPolicy`) |
| `packages/adapter-aws/src/deployment/settings.ts` | Add optional `runtime?: string` to `FunctionSettings`, add `'runtime'` to `SETTING_KEYS`, export `DEFAULT_RUNTIME = 'nodejs24.x'`, and add `runtime` validation rule (`/^nodejs\d+\.x$/`) |
| `packages/adapter-aws/src/deployment/functions.ts` | Replace hardcoded `const RUNTIME = 'nodejs22.x'` with `DEFAULT_RUNTIME` import and use `(options.runtime ?? DEFAULT_RUNTIME) as Runtime` |
| `packages/adapter-aws/src/deployment/descriptor.test.ts` | Add `AWS.DEPLOYMENT-2` / `AWS.DEPLOYMENT-3` tests for valid and invalid `runtime` values and validation order |
| `packages/adapter-aws/src/deployment/procedure.test.ts` | Update `AWS.DEPLOYMENT-9` / `AWS.DEPLOYMENT-11` default assertions from `'nodejs22.x'` to `'nodejs24.x'` and add tests verifying a custom `runtime` option reaches both `CreateFunction` and `UpdateFunctionConfiguration` |
| `packages/adapter-aws/test/contract/deployment.test.ts` | Assert deployed default function runtime is `'nodejs24.x'` (`AWS.DEPLOYMENT-9`, `AWS.DEPLOYMENT-11`) |
| `packages/adapter-aws/README.md` | Document optional `runtime` option (default `nodejs24.x`) and update deploy step summary |

## Specification

### Normative statement changes

#### GCP.DEPLOYMENT-2 · Options (`docs/architecture/adapter-gcp/deployment.md`)

Options: `projectId: string` and `region: string`, both required non-empty (GCP.SHARED-3);
`functionName?: string`, default `genoacms`; `credentials?: Secret<ServiceAccount>`, the operator
identity, resolved on the operator's machine and never embedded in the build; the settings of GCP.DEPLOYMENT-3
(including `allowUnauthenticated?: boolean`, default `true`) and GCP.DEPLOYMENT-14 (`origin`, `xffDepth`). Any
other key is refused (GCP.SHARED-2).

#### GCP.DEPLOYMENT-3 · Function settings (`docs/architecture/adapter-gcp/deployment.md`)

Settings, all optional, with defaults and API mapping:
- `runtime`: `/^nodejs\d+$/`, default `nodejs24` → `buildConfig.runtime`
- `memory`: `/^\d+(M|Mi|G|Gi)$/`, platform default → `serviceConfig.availableMemory`
- `timeoutSeconds`: integer 1–3600, platform default → `serviceConfig.timeoutSeconds`
- `minInstances`: integer ≥ 0, default 0 → `serviceConfig.minInstanceCount`
- `maxInstances`: integer ≥ 1, default 1 → `serviceConfig.maxInstanceCount`
- `ingress`: `all` | `internal` | `internal-and-gclb`, default `all` → `serviceConfig.ingressSettings` 1 | 2 | 3
- `serviceAccount`: `/^[^@\s]+@[^@\s]+$/`, default the project's compute account → `serviceConfig.serviceAccountEmail`
- `allowUnauthenticated`: boolean, default `true` → Cloud Run service IAM `roles/run.invoker` for `allUsers` (GCP.DEPLOYMENT-15)

#### GCP.DEPLOYMENT-4 · Setting validation (`docs/architecture/adapter-gcp/deployment.md`)

An invalid present setting yields exactly one reason, in GCP.DEPLOYMENT-3's key order: `runtime must be a
Node.js runtime such as 'nodejs24'`, `memory must be a size such as '512Mi' or '1Gi'`,
`timeoutSeconds must be an integer from 1 to 3600`, `minInstances must be an integer of at least 0`,
`maxInstances must be an integer of at least 1`, `ingress must be 'all', 'internal' or
'internal-and-gclb'`, `serviceAccount must be a service account email`, `allowUnauthenticated must be
a boolean`, followed by GCP.DEPLOYMENT-14's `origin` and `xffDepth` reasons. After those, when both instance
counts are valid and `minInstances > maxInstances`: `minInstances must not exceed maxInstances`.

#### GCP.DEPLOYMENT-13 · Operator credentials (`docs/architecture/adapter-gcp/deployment.md`)

The Functions client and the Cloud Run IAM calls of GCP.DEPLOYMENT-15 use `credentials` when given, else the
operator's ADC.

#### GCP.DEPLOYMENT-15 · Public access by default (`docs/architecture/adapter-gcp/deployment.md`)

Unless `allowUnauthenticated` is `false`, after `createFunction` or `updateFunction` completes
(GCP.DEPLOYMENT-11), the deploy procedure reads the backing Cloud Run service's IAM policy via
`GET https://run.googleapis.com/v2/<service>:getIamPolicy?options.requestedPolicyVersion=3` (using
`result.serviceConfig.service`, falling back to `projects/<projectId>/locations/<region>/services/<functionName>`), authenticated
with the operator credentials of GCP.DEPLOYMENT-13 (`https://www.googleapis.com/auth/cloud-platform` scope).
If an unconditional binding for `roles/run.invoker` already includes `allUsers`, it sends nothing
further. Otherwise it adds `allUsers` to that binding (or appends
`{ role: 'roles/run.invoker', members: ['allUsers'] }`), preserving every other binding and `etag`,
and sends `POST https://run.googleapis.com/v2/<service>:setIamPolicy` with `{ policy }`. A non-ok
response from either call throws `deploy/iam-failed: <getIamPolicy|setIamPolicy> failed (<status>
<statusText>)` (including any error body). When `allowUnauthenticated` is `false`, neither IAM call
is made.

#### AWS.DEPLOYMENT-2 · Options (`docs/architecture/adapter-aws/deployment.md`)

Options: `region: string`, `role: string` (the execution role's ARN) and `artifactBucket: string`,
all required non-empty (AWS.SHARED-3); `functionName?: string`, default `genoacms`; `runtime?: string`,
default `nodejs24.x`; `memory?: number`, megabytes, default 1024; `timeoutSeconds?: number`, default
30; `origin?: string`; `credentials?: Secret<AwsCredentials>`, the operator identity, resolved on
the operator's machine and never embedded in the build. Any other key is refused (AWS.SHARED-2), including
the former `accountId`.

#### AWS.DEPLOYMENT-3 · Option validation (`docs/architecture/adapter-aws/deployment.md`)

An invalid present option yields exactly one reason, in this order: `role must be an IAM role ARN`
unless it matches `/^arn:aws[a-z-]*:iam::\d{12}:role\/.+$/`; `functionName must be 1 to 64 letters,
digits, '-' or '_'`; `runtime must be a Node.js Lambda runtime such as 'nodejs24.x'` unless it
matches `/^nodejs\d+\.x$/`; `memory must be an integer from 128 to 10240`; `timeoutSeconds must be an
integer from 1 to 900`; `origin must be an absolute http(s) origin such as
'https://cms.example.com'` unless it matches `/^https?:\/\/[^/\s]+$/`.

#### AWS.DEPLOYMENT-9 · Creating (`docs/architecture/adapter-aws/deployment.md`)

`CreateFunction` with `FunctionName`, `Role: role`, `Runtime: options.runtime ?? 'nodejs24.x'`,
`Architectures: ['x86_64']`, `Handler: 'run.sh'`, `MemorySize: memory`, `Timeout: timeoutSeconds`,
`Code: { S3Bucket: artifactBucket, S3Key }` of AWS.DEPLOYMENT-7,
`Layers: ['arn:aws:lambda:<region>:753240598075:layer:LambdaAdapterLayerX86:30']`, the Lambda Web
Adapter (AWS.S-1), and `Environment` of AWS.DEPLOYMENT-10. The procedure waits until the function is `Active`. It
then sends `CreateFunctionUrlConfig` with `AuthType: 'NONE'` and `InvokeMode: 'BUFFERED'`, and two
`AddPermission` calls with the principal `*` (AWS.S-3): `StatementId: 'FunctionURLAllowPublicAccess'`,
`Action: 'lambda:InvokeFunctionUrl'`, `FunctionUrlAuthType: 'NONE'`; and
`StatementId: 'FunctionURLInvokeAllowPublicAccess'`, `Action: 'lambda:InvokeFunction'`,
`InvokedViaFunctionUrl: true`. `ResourceConflictException` from any of the three, because the URL or
the statement already exists, is not an error.

#### AWS.DEPLOYMENT-11 · Updating (`docs/architecture/adapter-aws/deployment.md`)

`UpdateFunctionCode` with the `S3Bucket` and `S3Key` of AWS.DEPLOYMENT-7, then a wait until the update
succeeded, then `UpdateFunctionConfiguration` with every setting of AWS.DEPLOYMENT-9 (including
`Runtime: options.runtime ?? 'nodejs24.x'`) except `FunctionName`, `Architectures` and `Code`, then
a wait again. The function URL and permission are then ensured as in AWS.DEPLOYMENT-9.

### Implementation details

- **`packages/adapter-gcp/src/deployment/settings.ts`:**
  - `const DEFAULT_RUNTIME = 'nodejs24'`
  - Add `allowUnauthenticated?: boolean` to `FunctionSettings`, add `'allowUnauthenticated'` to
    `SETTING_KEYS` (after `'serviceAccount'`, before `'origin'`), and add validation rule:
    `allowUnauthenticated: [value => typeof value === 'boolean', 'allowUnauthenticated must be a boolean']`.
  - `runtime: [value => matches(value, /^nodejs\d+$/), "runtime must be a Node.js runtime such as 'nodejs24'"]`.
- **`packages/adapter-gcp/src/deployment/functions.ts`:**
  - Constants: `CLOUD_RUN_API = 'https://run.googleapis.com/v2'`,
    `CLOUD_PLATFORM_SCOPE = 'https://www.googleapis.com/auth/cloud-platform'`,
    `RUN_INVOKER_ROLE = 'roles/run.invoker'`, `PUBLIC_MEMBER = 'allUsers'`.
  - Pure helper `withPublicInvoker(policy: IamPolicy): { changed: boolean, policy: IamPolicy }`:
    finds an unconditional binding (`binding.role === RUN_INVOKER_ROLE && binding.condition === undefined`);
    if its `members` already includes `'allUsers'`, returns `{ changed: false, policy }`; otherwise
    adds `'allUsers'` to that binding (or appends `{ role: RUN_INVOKER_ROLE, members: ['allUsers'] }`)
    keeping all other bindings and `etag`, returning `{ changed: true, policy: { ...policy, bindings } }`.
  - `ensurePublicAccess(serviceName: string, credentials?: ServiceAccount): Promise<void>`:
    1. Obtains bearer token via `new GoogleAuth({ scopes: [CLOUD_PLATFORM_SCOPE], ...(credentials === undefined ? {} : { credentials }) }).getAccessToken()`.
    2. `GET ${CLOUD_RUN_API}/${serviceName}:getIamPolicy?options.requestedPolicyVersion=3` with `Authorization: Bearer ${token}`;
       if `!res.ok`, throws `deploy/iam-failed: getIamPolicy failed (${res.status} ${res.statusText})${detail}`.
    3. Calls `withPublicInvoker(policy)`; if `!changed`, returns without calling `setIamPolicy`.
    4. `POST ${CLOUD_RUN_API}/${serviceName}:setIamPolicy` with `Authorization: Bearer ${token}`,
       `Content-Type: application/json`, and `JSON.stringify({ policy: next })`; if `!res.ok`,
       throws `deploy/iam-failed: setIamPolicy failed (${res.status} ${res.statusText})${detail}`.
  - `deployFunction` returns `{ url, service }`, where `service` is `result.serviceConfig?.service`, or
    `projects/${projectId}/locations/${region}/services/${functionName}` when it is absent or empty (the
    client library decodes an unset string as `''`). The procedure then, if
    `options.allowUnauthenticated !== false`, awaits `ensurePublicAccess(service, options.credentials)`.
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
- Do not add `@google-cloud/run` as a new dependency (uses `google-auth-library` already in
  `@genoacms/adapter-gcp` plus built-in `fetch`).
- Do not remove an existing `allUsers` binding when `allowUnauthenticated: false` is set (setting
  `allowUnauthenticated: false` simply skips the Cloud Run IAM step so operators without
  `run.services.setIamPolicy` can deploy private functions cleanly).
- Do not bump the Lambda Web Adapter layer version (`LambdaAdapterLayerX86:30`) or CI's Node version.
- Do not validate runtime availability against live GCP/AWS APIs at config load time (`GCP.D-3`, `AWS.D-12`).

## Tests

- `packages/adapter-gcp/src/deployment/settings.test.ts` & `descriptor.test.ts` (unit) › `GCP.DEPLOYMENT-2, GCP.DEPLOYMENT-3, GCP.DEPLOYMENT-4`: verifies default `nodejs24`, custom `runtime`, validation message `"runtime must be a Node.js runtime such as 'nodejs24'"`, `allowUnauthenticated` boolean acceptance (`true`/`false`) and invalid value rejection (`"allowUnauthenticated must be a boolean"` in key order).
- `packages/adapter-gcp/src/deployment/procedure.test.ts` (unit) › `GCP.DEPLOYMENT-10, GCP.DEPLOYMENT-13, GCP.DEPLOYMENT-15`:
  - verifies `buildConfig.runtime === 'nodejs24'`;
  - verifies by default (`allowUnauthenticated` omitted or `true`) `getIamPolicy` is called on `result.serviceConfig.service` (or fallback `projects/<p>/locations/<r>/services/<fn>`) using `credentials` or ADC, and `setIamPolicy` adds `roles/run.invoker` for `allUsers` while preserving existing bindings (including conditional `roles/run.invoker` bindings) and `etag`;
  - verifies when `allUsers` already holds unconditional `roles/run.invoker`, `setIamPolicy` is skipped;
  - verifies when `allowUnauthenticated: false`, neither `getIamPolicy` nor `setIamPolicy` is called;
  - verifies a non-ok `getIamPolicy` or `setIamPolicy` response throws `deploy/iam-failed: ...`.
- `packages/adapter-aws/src/deployment/descriptor.test.ts` (unit) › `AWS.DEPLOYMENT-2, AWS.DEPLOYMENT-3`: accepts `'nodejs24.x'`, `'nodejs22.x'`, `'nodejs26.x'`; rejects `'nodejs24'`, `'python3.12'`, `''`, `24` with `"runtime must be a Node.js Lambda runtime such as 'nodejs24.x'"` in order between `functionName` and `memory`.
- `packages/adapter-aws/src/deployment/procedure.test.ts` (unit) › `AWS.DEPLOYMENT-9, AWS.DEPLOYMENT-11`: verifies `Runtime: 'nodejs24.x'` by default on create and update, and `Runtime: 'nodejs22.x'` when explicitly configured.
- `packages/adapter-gcp/test/contract/deployment.test.ts` (contract) & `packages/adapter-aws/test/contract/deployment.test.ts` (contract): assert deployed default function runtime is `'nodejs24'` (GCP) and `'nodejs24.x'` (AWS), and on GCP assert an anonymous HTTP `GET` to the deployed function URL is not blocked by Cloud Run IAM (`GCP.DEPLOYMENT-15`).

## Steps

1. Baseline: run tests and typechecks for `@genoacms/adapter-gcp` and `@genoacms/adapter-aws`.
2. Update `adapter-gcp` settings, `functions.ts` (`ensurePublicAccess`), `procedure.ts`, tests, contract test, and README; update `adapter-aws` settings, `functions.ts`, tests, contract test, and README.
3. Run §Verification (`build`, `test`, `docs:check`).
4. Update `docs/architecture/adapter-gcp/deployment.md`, `adapter-gcp/README.md`, `adapter-aws/deployment.md`, and `adapter-aws/README.md` (`GCP.DEPLOYMENT-2`, `GCP.DEPLOYMENT-3`, `GCP.DEPLOYMENT-4`, `GCP.DEPLOYMENT-13`, `GCP.DEPLOYMENT-15`, `AWS.DEPLOYMENT-2`, `AWS.DEPLOYMENT-3`, `AWS.DEPLOYMENT-9`, `AWS.DEPLOYMENT-11` current; `GCP.F-40`, `AWS.F-29` fixed) and mark this RFC `auditing` with `commits`.
5. Run cross-provider falsification audit, fix any findings, record audit entry, and mark `implemented`.

## Verification

```bash
pnpm --filter @genoacms/adapter-gcp run build && pnpm --filter @genoacms/adapter-gcp run test
# builds and passes with nodejs24 default and GCP.DEPLOYMENT-15 public access IAM binding
pnpm --filter @genoacms/adapter-aws run build && pnpm --filter @genoacms/adapter-aws run test
# builds and passes with nodejs24.x default and configurable runtime
node docs/tools/map.mjs docs && node docs/tools/check-docs.mjs docs
# 0 error(s), 0 warning(s)
```

A falsification audit of `GCP.DEPLOYMENT-2`, `GCP.DEPLOYMENT-3`, `GCP.DEPLOYMENT-4`, `GCP.DEPLOYMENT-13`, `GCP.DEPLOYMENT-15`, `AWS.DEPLOYMENT-2`, `AWS.DEPLOYMENT-3`, `AWS.DEPLOYMENT-9`,
and `AWS.DEPLOYMENT-11` by an agent from a different model family that did not write the code, recorded in
Verification and named in `audit`.

## Critique

**Pros**
- Moves both cloud deployment targets off Node 22 well ahead of Node 22 EOL (2027-04-30) and aligns
  deployed runtimes with CI's Node 24.
- Brings `@genoacms/adapter-gcp/deployment` to parity with `@genoacms/adapter-aws/deployment` so a
  freshly deployed CMS URL is reachable from a browser immediately without a separate manual
  `gcloud run services add-iam-policy-binding` step, while allowing opt-out via
  `allowUnauthenticated: false`.
- Uses `google-auth-library` (already a direct dependency) and Cloud Run Admin API v2 REST
  (`getIamPolicy` + `setIamPolicy` with `etag`), avoiding an extra heavy gRPC client package and
  preserving existing IAM bindings cleanly.

**Cons & trade-offs**
- Changing default runtimes (`GCP.DEPLOYMENT-3`, `AWS.DEPLOYMENT-9`, `AWS.DEPLOYMENT-11`) is `breaking`: the next deploy of any
  existing deployment without an explicit `runtime` upgrades the function to Node 24.
- Enabling public access by default (`GCP.DEPLOYMENT-15`) requires the operator / CI deploy identity to hold
  `run.services.getIamPolicy` and `run.services.setIamPolicy` on the Cloud Run service (e.g.
  `roles/run.admin`) in addition to `roles/cloudfunctions.developer`. Existing deploy service
  accounts lacking those permissions will fail with `deploy/iam-failed` unless granted them or
  configured with `allowUnauthenticated: false`.
- Setting `allowUnauthenticated: false` skips the Cloud Run IAM step rather than actively revoking
  an existing `allUsers` binding, so operators switching an already-public function to private must
  remove `allUsers` in Cloud Run IAM.

**Blindspots & missed edge cases**
- **CI prerequisite (`GCP_TEST_SERVICE_ACCOUNT`):** `packages/adapter-gcp/test/contract/deployment.test.ts`
  runs on `main` using `GCP_TEST_SERVICE_ACCOUNT`. That service account must have
  `run.services.getIamPolicy` and `run.services.setIamPolicy` (e.g., `roles/run.admin`) in the test
  project before merging to `main`, or the deploy contract test will fail on `GCP.DEPLOYMENT-15`.
- GCP Organization Policies enforcing Domain Restricted Sharing
  (`constraints/iam.allowedPolicyMemberDomains`) reject `allUsers` in `setIamPolicy` with HTTP 400
  (`FAILED_PRECONDITION`); `deploy/iam-failed` surfaces that status and response body clearly so the
  operator knows to set `allowUnauthenticated: false` or configure an exception.
- Cloud Run IAM policies can contain conditional `roles/run.invoker` bindings (`binding.condition`
  present); `withPublicInvoker` specifically checks for an *unconditional* `roles/run.invoker`
  binding so it never appends `allUsers` to a conditional binding. The policy is read at version 3:
  at a lower version IAM returns conditional bindings without their conditions, and writing that
  back would lose them.
- AWS Lambda Node 24 removed callback-based handlers, which does not affect GenoaCMS because
  `AWS.DEPLOYMENT-4` runs `exec node genoacms-lambda.js` behind the Lambda Web Adapter (`run.sh`).
