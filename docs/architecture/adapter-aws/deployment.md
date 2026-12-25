---
type: architecture
title: AWS deployment: Lambda
codes: [DEPLOYMENT]
verified: 71a947c
---

# AWS deployment: Lambda

Part of the [AWS adapter architecture](README.md). Markers, IDs and test references as defined there.

## Overview

The `aws` deployment target runs GenoaCMS as one **Lambda function**, reached by its **function
URL** (U-1). `@genoacms/adapter-aws/deployment` is the target's descriptor and deploy procedure.

```mermaid
flowchart LR
  subgraph building [genoa build aws]
    vite[vite build with adapter-node] --> staged[".genoacms/build/<br/>with package.json and vendor/<br/>(BUILD.D-6, BUILD.D-9)"]
  end
  subgraph deploying [genoa deploy aws]
    install["npm install<br/>for Linux x64"] --> zip[zip]
  end
  staged -->|deploy procedure| install
  zip --> bucket[(S3 artifact bucket)]
  bucket --> lambda["Lambda: function,<br/>function URL, permission"]
  click staged "../build.md"
```

At runtime, the Lambda Web Adapter, a layer running as a Lambda extension, starts the staged entry
`genoacms-lambda.js` with `run.sh` and turns each invocation into an HTTP request to it on
`localhost:8080`. The entry serves adapter-node's `handler` (DEPLOYMENT-15).

### Open findings

None.

## Specification

### Descriptor (`@genoacms/adapter-aws/deployment`)

#### AWS.DEPLOYMENT-1 · Descriptor

Kind `deployment`. It imports no SDK. `svelteKitAdapter()` loads `@sveltejs/adapter-node` lazily, and `svelteKitOptions` maps the build's `outDir` to `{ out: outDir }`. `origin(options)` returns `options.origin`, or `undefined` when it is unset ([`build.md`](../build.md) D11). `procedure()` loads the deploy procedure lazily. `credentials` is decoded as JSON.

- Test: `packages/adapter-aws/src/deployment/descriptor.test.ts`
- Level: unit

#### AWS.DEPLOYMENT-2 · Options

Options: `region: string`, `role: string` (the execution role's ARN) and `artifactBucket: string`, all required non-empty (SHARED-3); `functionName?: string`, default `genoacms`; `runtime?: string`, default `nodejs24.x`; `memory?: number`, megabytes, default 1024; `timeoutSeconds?: number`, default 30; `origin?: string`; `credentials?: Secret<AwsCredentials>`, the operator identity, resolved on the operator's machine and never embedded in the build. Any other key is refused (SHARED-2), including the former `accountId`.

- Test: `packages/adapter-aws/src/deployment/descriptor.test.ts`, `packages/adapter-aws/src/deployment/procedure.test.ts`
- Level: unit

#### AWS.DEPLOYMENT-3 · Option validation

An invalid present option yields exactly one reason, in this order: `role must be an IAM role ARN` unless it matches `/^arn:aws[a-z-]*:iam::\d{12}:role\/.+$/`; `functionName must be 1 to 64 letters, digits, '-' or '_'`; `runtime must be a Node.js Lambda runtime such as 'nodejs24.x'` unless it matches `/^nodejs\d+\.x$/`; `memory must be an integer from 128 to 10240`; `timeoutSeconds must be an integer from 1 to 900`; `origin must be an absolute http(s) origin such as 'https://cms.example.com'` unless it matches `/^https?:\/\/[^/\s]+$/`.

- Test: `packages/adapter-aws/src/deployment/descriptor.test.ts`
- Level: unit

### Deploy procedure

The procedure never reads `process.cwd()`; it works only from the build directory and the work
directory it is given.

#### AWS.DEPLOYMENT-4 · Staging

Copy the build directory to `<workDir>/app`. Without `<buildDir>/package.json`, throw `deploy/no-runtime-package: <buildDir>/package.json is missing; build with genoa build`. Write `<workDir>/app/genoacms-lambda.js`, the entry of DEPLOYMENT-15, replacing a file of that name, and `<workDir>/app/run.sh`, mode `0755`, exactly:

```sh
#!/bin/sh
exec node genoacms-lambda.js
```

The copied files, `package.json` included, are not changed.

- Test: `packages/adapter-aws/src/deployment/stage.test.ts`
- Level: integration

#### AWS.DEPLOYMENT-5 · Installing dependencies

Run `npm install --omit=dev --no-audit --no-fund --os=linux --cpu=x64 --libc=glibc` in `<workDir>/app`, as a process without a shell. A non-zero exit throws `deploy/install-failed: <stderr>`.

- Test: `packages/adapter-aws/src/deployment/procedure.test.ts`, `packages/adapter-aws/src/deployment/stage.test.ts`
- Level: integration

#### AWS.DEPLOYMENT-6 · Archive

A zip (level 9) of exactly the staged directory, at its root: no globbing, no ignore list. File modes are kept, so `run.sh` stays executable.

- Test: `packages/adapter-aws/src/deployment/stage.test.ts`
- Level: integration

#### AWS.DEPLOYMENT-7 · Upload

`PutObject` of the zip to `artifactBucket` under the key `.genoacms/deployment/<functionName>.zip`. An error throws `deploy/upload-failed: <message>`, with the original error as `cause`, and nothing else is called.

- Test: `packages/adapter-aws/src/deployment/procedure.test.ts`, `packages/adapter-aws/test/contract/deployment.test.ts`
- Level: unit, contract

#### AWS.DEPLOYMENT-8 · Lookup

`GetFunction` of `functionName`. The function exists when the call resolves, and is absent only on `ResourceNotFoundException`. Any other error propagates, and neither create nor update is called.

- Test: `packages/adapter-aws/src/deployment/procedure.test.ts`, `packages/adapter-aws/test/contract/deployment.test.ts`
- Level: unit, contract

#### AWS.DEPLOYMENT-9 · Creating

`CreateFunction` with `FunctionName`, `Role: role`, `Runtime: options.runtime ?? 'nodejs24.x'`, `Architectures: ['x86_64']`, `Handler: 'run.sh'`, `MemorySize: memory`, `Timeout: timeoutSeconds`, `Code: { S3Bucket: artifactBucket, S3Key }` of DEPLOYMENT-7, `Layers: ['arn:aws:lambda:<region>:753240598075:layer:LambdaAdapterLayerX86:30']`, the Lambda Web Adapter (S-1), and `Environment` of DEPLOYMENT-10. The procedure waits until the function is `Active`. It then sends `CreateFunctionUrlConfig` with `AuthType: 'NONE'` and `InvokeMode: 'BUFFERED'`, and two `AddPermission` calls with the principal `*` (S-3): `StatementId: 'FunctionURLAllowPublicAccess'`, `Action: 'lambda:InvokeFunctionUrl'`, `FunctionUrlAuthType: 'NONE'`; and `StatementId: 'FunctionURLInvokeAllowPublicAccess'`, `Action: 'lambda:InvokeFunction'`, `InvokedViaFunctionUrl: true`. `ResourceConflictException` from any of the three, because the URL or the statement already exists, is not an error.

- Test: `packages/adapter-aws/src/deployment/procedure.test.ts`, `packages/adapter-aws/test/contract/deployment.test.ts`
- Level: unit, contract

#### AWS.DEPLOYMENT-10 · Environment

The function's environment variables are exactly: `NODE_ENV=production`, `AWS_LAMBDA_EXEC_WRAPPER=/opt/bootstrap`, `PORT=8080`, `ADDRESS_HEADER=x-genoacms-client-address` (DEPLOYMENT-15), and `PROTOCOL_HEADER=x-forwarded-proto` and `HOST_HEADER=host` when `origin` is not set. A set `origin` adds no variable: it is in the build (DEPLOYMENT-1).

- Test: `packages/adapter-aws/src/deployment/procedure.test.ts`, `packages/adapter-aws/test/contract/deployment.test.ts`
- Level: unit, contract

#### AWS.DEPLOYMENT-11 · Updating

`UpdateFunctionCode` with the `S3Bucket` and `S3Key` of DEPLOYMENT-7, then a wait until the update succeeded, then `UpdateFunctionConfiguration` with every setting of DEPLOYMENT-9 (including `Runtime: options.runtime ?? 'nodejs24.x'`) except `FunctionName`, `Architectures` and `Code`, then a wait again. The function URL and permission are then ensured as in DEPLOYMENT-9.

- Test: `packages/adapter-aws/src/deployment/procedure.test.ts`, `packages/adapter-aws/test/contract/deployment.test.ts`
- Level: unit, contract

#### AWS.DEPLOYMENT-12 · Completion

A wait that ends with the function `Failed`, or an update `Failed`, throws `deploy/function-failed: <StateReason or LastUpdateStatusReason>`, with the original error as `cause`. The previous code keeps serving after a failed update.

- Test: `packages/adapter-aws/src/deployment/procedure.test.ts`
- Level: unit

#### AWS.DEPLOYMENT-13 · Function URL

On success the procedure prints `Function URL: <FunctionUrl>`, from the function's URL configuration.

- Test: `packages/adapter-aws/src/deployment/procedure.test.ts`, `packages/adapter-aws/test/contract/deployment.test.ts`
- Level: unit, contract

#### AWS.DEPLOYMENT-14 · Operator credentials

The S3 and Lambda clients use `credentials` when given, else the operator's default credential chain (SHARED-4).

- Test: `packages/adapter-aws/src/deployment/procedure.test.ts`, `packages/adapter-aws/test/contract/deployment.test.ts`
- Level: unit, contract

#### AWS.DEPLOYMENT-15 · Entry and client address

`genoacms-lambda.js` is an ES module that imports `handler` from `./handler.js`, adapter-node's, and serves it with `node:http` on `Number(process.env.PORT)`. For each request, before the handler runs, it deletes any `x-genoacms-client-address` header the client sent, in any letter case, and, when the value of `x-amzn-request-context` as Node presents it parses as JSON whose property `http` holds a property `sourceIp` that is a string, the empty string included, sets `x-genoacms-client-address` to that string. Node joins the copies of a repeated header with `, `, so a repeated context sets no address, and neither does an address found in any other property or header, `X-Forwarded-For` included. A request the handler passes on, by calling its third argument, answers 404 with an empty body.

- Test: `packages/adapter-aws/src/deployment/stage.test.ts`, `packages/adapter-aws/test/contract/deployment.test.ts`
- Level: integration, contract

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-4 | Lambda behind the Lambda Web Adapter and a function URL | DEPLOYMENT-4, DEPLOYMENT-9, DEPLOYMENT-11 | [why](deployment.background.md#d-4) |
| D-16 | Dependencies are installed for Lambda's platform | DEPLOYMENT-5 | [why](deployment.background.md#d-16) |
| D-17 | The whole configuration is written on every deploy | DEPLOYMENT-11 | [why](deployment.background.md#d-17) |
| D-8 | The origin comes from forwarded headers unless `origin` is set, and `origin` is fixed at build time | DEPLOYMENT-1, DEPLOYMENT-10 | [why](deployment.background.md#d-8) |
| D-7 | The client address comes from the request context, not `X-Forwarded-For` | DEPLOYMENT-10, DEPLOYMENT-15 | [why](deployment.background.md#d-7) |
| D-12 | Lambda runtime defaults to `nodejs24.x` and is configurable via `runtime` | DEPLOYMENT-2, DEPLOYMENT-3, DEPLOYMENT-9 | [why](deployment.background.md#d-12) |
