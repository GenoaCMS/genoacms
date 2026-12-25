---
type: background
---

# AWS deployment: Lambda: background

Why [`deployment.md`](deployment.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-4

**Lambda behind the Lambda Web Adapter and a function URL (U-1; F-15, F-17).** DEPLOYMENT-4, DEPLOYMENT-9 to
DEPLOYMENT-11.
*Why:* adapter-node's handler runs unchanged, so the AWS target serves exactly what the Node target
serves; the only addition is an entry of a few lines that sets the client address (D-7). A function URL is one resource of the function itself, where
API Gateway needed an API, a resource, a method, an integration, a deployment and a stage, and the old
wiring of those never worked (F-15). The layer is maintained by AWS Labs.
*Cost:*
- a function URL has no custom domain; one needs CloudFront in front, which then changes the forwarded headers (S-2);
- the function answers in buffered mode: a response over 6 MB fails, and so does a request body over 6 MB, which bounds the size of a file uploaded through the CMS;
- the public layer is a dependency on AWS Labs' release and on its availability in the region (S-1);
- every cold start starts the whole server, which includes core's startup reads.

### D-16

**Dependencies are installed for Lambda's platform (F-18; DEPLOYMENT-5).** The procedure installs with
`--os=linux --cpu=x64`, so a package with native binaries gets Lambda's, even on a Mac or an ARM
machine.
*Cost:* a package whose install script compiles for the host still compiles for the host. None of
core's dependencies has one today.

### D-17

**The whole configuration is written on every deploy (DEPLOYMENT-11).**, as on GCP: a setting changed in the
console is reverted by the next deploy.

### D-8

**The origin comes from forwarded headers unless `origin` is set, and `origin` is fixed at build time (U-7; DEPLOYMENT-1, DEPLOYMENT-10).** Adapter-node reads the
protocol and host from the headers the function URL sends (S-2). When `origin` is set, the descriptor gives it to the build as SvelteKit's `paths.origin`, which adapter-node 6 reads instead of the headers ([`build.md`](../build.md) BUILD.D-11, BUILD.F-23). The function gets no `ORIGIN` variable: adapter-node 6 ignores it.
*Cost:* behind CloudFront the host differs, and `origin` must be set. One build serves one origin.

### D-7

**The client address comes from the request context, not `X-Forwarded-For` (U-6; DEPLOYMENT-10, DEPLOYMENT-15; F-25).** The staged entry copies `http.sourceIp` from the `x-amzn-request-context` header, which
the Web Adapter fills from the invocation's event, into `x-genoacms-client-address`, and
adapter-node's `ADDRESS_HEADER` names that header.
*Why:* a function URL passes the client's `X-Forwarded-For` through unchanged and appends nothing
(S-2), so any entry of it can be forged, and sign-in throttling (`contracts/authentication.md` CONTRACT.Q-1) would key
on what the client chose. The event's source address is set by AWS.
*Cost:* the entry replaces adapter-node's `index.js`, so its graceful shutdown, `SHUTDOWN_TIMEOUT`,
`IDLE_TIMEOUT` and socket activation are not used; the Lambda sandbox ends the process itself.
Behind CloudFront, `sourceIp` is CloudFront's address, not the client's. A request without a usable
context has no client address, and adapter-node's `getClientAddress()` then throws; through a
function URL every request carries the Web Adapter's context, and a client's own
`x-amzn-request-context` does not reach the server as sent (DEPLOYMENT-15's contract test).

### D-12

**Lambda runtime defaults to `nodejs24.x` and is configurable via `runtime` (U-8; F-29; DEPLOYMENT-2, DEPLOYMENT-3, DEPLOYMENT-9).** `runtime?: string` matches `/^nodejs\d+\.x$/`, defaults to `nodejs24.x` (supported on Amazon Linux 2023 through 2028-04-30, matching CI's Node 24), and is passed to `CreateFunction` and `UpdateFunctionConfiguration`.
*Why:* F-29. Hardcoding `nodejs22.x` pinned every deployment to a maintenance runtime CI no longer tests on, and prevented operators from moving to a newer Lambda runtime without waiting for an adapter release. Matching GCP's optional `runtime` setting (`adapter-gcp/deployment.md` GCP.D-3, GCP.DEPLOYMENT-3) keeps both cloud targets consistent.
*Cost:* a well-formed but retired or not-yet-available runtime string passes descriptor validation and is refused by Lambda at deploy time.

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-15 | **The API Gateway wiring cannot serve the app.** Creating a function reads its ARN from `GetFunctionUrlConfig`, which fails for a function without a URL, so the first deploy stops after `CreateFunction`. Past that: `GetRestApi` is given the function's name where it takes an API ID, so every deploy creates another API; only the resource `/<functionName>` is routed, not `/` or deeper paths; and the invoke permission covers only `GET`. | fixed, RFC-0026 |
| F-16 | **The deploy neither waits nor updates the configuration.** `CreateFunction` is not awaited until the function is active before the next steps, and an update sends only `UpdateFunctionCode`, so role, runtime and settings never change after the first deploy, and a failed update is reported as success. | fixed, RFC-0026 |
| F-17 | **Retired runtime and wrapper; no URL printed; one archive key.** `nodejs20.x` reached end of support in April 2026. `aws-serverless-express` is deprecated. The deploy prints no URL. Every function's archive goes to `.genoacms/deployment/build.zip`, so two functions deployed from one bucket overwrite each other's archive. | fixed, RFC-0026 |
| F-18 | **Dependencies are installed for the operator's platform.** `npm install --omit=dev` runs on the operator's machine, so a native binary is the host's, which Lambda (Linux x64) cannot load. | fixed, RFC-0026 |
| F-20 | **Empty and non-string options passed DEPLOYMENT-3** (S-5). `functionName`, `memory`, `timeoutSeconds` and `origin` set to `""` were accepted: an empty `functionName` named the archive `.genoacms/deployment/.zip`, and an empty `origin` set `ORIGIN=""` without the forwarded headers. A `role` that was not a string got two reasons, where DEPLOYMENT-3 allows one. | fixed, RFC-0026 |
| F-25 | **The client address can be forged** (DEPLOYMENT-10, S-2). With `ADDRESS_HEADER=x-forwarded-for` and `XFF_DEPTH=1`, RFC-0026's contract test sent `X-Forwarded-For: 203.0.113.9` and the server received exactly `203.0.113.9`: the function URL does not append the client's address, so `getClientAddress()` returned the forged one. | fixed, RFC-0026 |
| F-29 | *History.* **Every function is created on `nodejs22.x` (DEPLOYMENT-9).** The runtime is fixed, not an option, and is one the project no longer tests on: CI runs Node 24 (raised to 26 on 2026-11-01, back to 24 the same day because `cloudevents@10.0.0`, which `@google-cloud/functions-framework` needs, declares Node `<=24`), and Node 22 reaches its end of life on 2027-04-30. Verified 2026-12-12 that AWS Lambda supports `nodejs24.x` (Amazon Linux 2023, security/bugfix support through 2028-04-30; callback-based handler removal does not affect GenoaCMS because Lambda Web Adapter runs `run.sh` / `genoacms-lambda.js`). Found 2026-11-01 while raising CI's Node. | fixed, RFC-0063 (`9882f21d`) |

## Verification

- **S-1, for DEPLOYMENT-9: established from the Lambda Web Adapter's README (2026-09-30), and confirmed by RFC-0026's contract test (2026-10-01), which deploys with it and requests the app.** The layer is `arn:aws:lambda:<region>:753240598075:layer:LambdaAdapterLayerX86:30` for `x86_64`; it listens on `PORT` (default 8080), is enabled by `AWS_LAMBDA_EXEC_WRAPPER=/opt/bootstrap`, and treats the app as ready when `/` answers a status from 100 to 499. RFC-0026's contract test deploys with it in `eu-central-1`.
- **S-2, for DEPLOYMENT-10: run 2026-10-01 by RFC-0026's contract test, `eu-central-1`.** A deployed function was requested through its URL with a forged `X-Forwarded-For: 203.0.113.9`, and the server echoed the headers it received. `host` was the URL's host and `x-forwarded-proto` `https`, as expected; `x-forwarded-for` was exactly `203.0.113.9`, against the expectation (F-25). The client's real address arrived only as `http.sourceIp` in the JSON header `x-amzn-request-context`. Whether a client can forge that header is checked by DEPLOYMENT-15's contract test.
- **S-3, for DEPLOYMENT-9: established from AWS's documentation (2026-09-30), and confirmed by RFC-0026's contract test (2026-10-01).** Since October 2025 a new function URL with `AuthType: NONE` answers anonymous requests only when the resource policy allows both `lambda:InvokeFunctionUrl` (condition `lambda:FunctionUrlAuthType` `NONE`) and `lambda:InvokeFunction` (condition `lambda:InvokedViaFunctionUrl` `true`), each added by its own `AddPermission` call; without them it answers 403. RFC-0026's contract test requests the deployed URL anonymously.

## History

*History.* The first AWS deploy (2024-05) created a Lambda function behind an API Gateway REST API,
with `aws-serverless-express` as the entry. RFC-0007 moved it to the artifact deploy and made its
settings target options, keeping every step (`configuration.md` History). RFC-0026 (2026-10-01) rebuilt the deploy on the Lambda Web Adapter and a function URL, with the client address from the request context (F-15 to F-18, F-20, F-25). RFC-0063 (2026-12-12) raised the default runtime from `nodejs22.x` to `nodejs24.x` and made it the `runtime` option (F-29).
