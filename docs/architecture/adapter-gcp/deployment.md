---
type: architecture
title: GCP deployment: Cloud Run functions
codes: [DEPLOYMENT, SVELTEKIT]
verified: 71a947c
---

# GCP deployment: Cloud Run functions

Part of the [GCP adapter architecture](README.md). Markers, IDs and test references as defined there.

## Overview

The `gcp` deployment target runs GenoaCMS as one **Cloud Run function (2nd gen)**. Two packages
make that:

- `@genoacms/sveltekit-adapter-cloud-run-functions` shapes the SvelteKit build into something a function can serve (S3);
- `@genoacms/adapter-gcp/deployment` is the target's descriptor and deploy procedure (S1, S2).

```mermaid
flowchart LR
  subgraph building [genoa build gcp]
    vite[vite build with the SvelteKit adapter] --> staged[".genoacms/build/<br/>with package.json and vendor/<br/>(BUILD.D-6, BUILD.D-9)"]
  end
  subgraph deploying [genoa deploy gcp]
    functions[Cloud Functions API] --> cloudbuild["Cloud Build<br/>buildpacks: npm install"]
  end
  staged -->|deploy procedure| functions
  cloudbuild --> service[Cloud Run service]
  click staged "../build.md"
```

The SvelteKit adapter is a fork of `@sveltejs/adapter-node`'s shape for a function, which has no
server of its own to start: the Functions Framework calls an exported handler. From 2.0.0 it follows
adapter-node 6 on SvelteKit 3 (`build.md` BUILD.U-15, BUILD.U-18, BUILD.U-19).

### Use cases

```mermaid
flowchart LR
  operator[Operator]
  visitor[Visitor]
  gcp[Google Cloud]
  subgraph target [The gcp target]
    J-1([Build the function])
    J-2([Deploy the function])
    J-3([Serve a request])
  end
  operator --- J-1 & J-2
  J-2 --- gcp
  visitor --- J-3
  J-2 -. includes .-> J-1
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| J-1 | Build the function | Operator | |
| J-2 | Deploy the function | Operator, Google Cloud | |
| J-3 | Serve a request | Visitor | |

### Open questions

| # | Question | Recommendation |
| :-- | :-- | :-- |
| Q-1 | Which function settings become options? | Answered by D-3. Concurrency (`maxInstanceRequestConcurrency`, which needs at least one vCPU), CPU and extra environment variables are left out until a use appears. Environment variables in particular would put values into the function's visible configuration, where a secret must never go. |
| Q-2 | Should `genoa deploy` check the runtime identity's grants (README, IAM) before deploying? | No. It would need `testIamPermissions` on every resource the manifest names, with the operator's credentials rather than the runtime's. The grants are documented instead, and a missing one fails loudly at runtime. |

### Open findings

None.

## Specification

### Descriptor (`@genoacms/adapter-gcp/deployment`)

#### GCP.DEPLOYMENT-1 · Descriptor

Kind `deployment`. It imports no SDK. `svelteKitAdapter()` loads `@genoacms/sveltekit-adapter-cloud-run-functions` lazily, and `svelteKitOptions` maps the build's `outDir` to the adapter's `{ out: outDir }`. `origin(options)` returns `options.origin`, or `undefined` when it is unset (`build.md` D11). `procedure()` loads the deploy procedure lazily. `credentials` is decoded as JSON.

- Test: `packages/adapter-gcp/src/deployment/descriptor.test.ts`
- Level: unit

#### GCP.DEPLOYMENT-2 · Options

Options: `projectId: string` and `region: string`, both required non-empty (SHARED-3); `functionName?: string`, default `genoacms`; `credentials?: Secret<ServiceAccount>`, the operator identity, resolved on the operator's machine and never embedded in the build; the settings of DEPLOYMENT-3 (including `allowUnauthenticated?: boolean`, default `true`) and DEPLOYMENT-14 (`origin`, `xffDepth`). Any other key is refused (SHARED-2).

- Test: `packages/adapter-gcp/src/deployment/descriptor.test.ts`
- Level: unit

#### GCP.DEPLOYMENT-3 · Function settings

Settings, all optional, with defaults and API mapping:
- `runtime`: `/^nodejs\d+$/`, default `nodejs24` → `buildConfig.runtime`
- `memory`: `/^\d+(M|Mi|G|Gi)$/`, platform default → `serviceConfig.availableMemory`
- `timeoutSeconds`: integer 1–3600, platform default → `serviceConfig.timeoutSeconds`
- `minInstances`: integer ≥ 0, default 0 → `serviceConfig.minInstanceCount`
- `maxInstances`: integer ≥ 1, default 1 → `serviceConfig.maxInstanceCount`
- `ingress`: `all` | `internal` | `internal-and-gclb`, default `all` → `serviceConfig.ingressSettings` 1 | 2 | 3
- `serviceAccount`: `/^[^@\s]+@[^@\s]+$/`, default the project's compute account → `serviceConfig.serviceAccountEmail`
- `allowUnauthenticated`: boolean, default `true` → Cloud Run service IAM `roles/run.invoker` for `allUsers` (DEPLOYMENT-15)

- Test: `packages/adapter-gcp/src/deployment/settings.test.ts`
- Level: unit

#### GCP.DEPLOYMENT-4 · Setting validation

An invalid present setting yields exactly one reason, in DEPLOYMENT-3's key order: `runtime must be a Node.js runtime such as 'nodejs24'`, `memory must be a size such as '512Mi' or '1Gi'`, `timeoutSeconds must be an integer from 1 to 3600`, `minInstances must be an integer of at least 0`, `maxInstances must be an integer of at least 1`, `ingress must be 'all', 'internal' or 'internal-and-gclb'`, `serviceAccount must be a service account email`, `allowUnauthenticated must be a boolean`, followed by DEPLOYMENT-14's `origin` and `xffDepth` reasons. After those, when both instance counts are valid and `minInstances > maxInstances`: `minInstances must not exceed maxInstances`.

- Test: `packages/adapter-gcp/src/deployment/settings.test.ts`, `packages/adapter-gcp/src/deployment/descriptor.test.ts`
- Level: unit

### Deploy procedure

#### GCP.DEPLOYMENT-5 · No working directory

The procedure never reads `process.cwd()`. It works only from the build directory and the work directory it is given.

- Test: `packages/adapter-gcp/src/deployment/procedure.test.ts`
- Level: unit

#### GCP.DEPLOYMENT-6 · Staging

**Staging.** Copy the build directory to `<workDir>/app`. Without `<buildDir>/package.json`, throw `deploy/no-runtime-package: <buildDir>/package.json is missing; build with genoa build`. Set `"main": "function.js"` in the copied `package.json`, keeping every other field, and write `function.js` with exactly the entry module below.

- Test: `packages/adapter-gcp/src/deployment/archive.test.ts`
- Level: integration

#### GCP.DEPLOYMENT-7 · Archive

**Archive.** A zip (level 9) of exactly the staged directory, at its root: no globbing, no ignore list, no symlink following.

- Test: `packages/adapter-gcp/src/deployment/archive.test.ts`
- Level: integration

#### GCP.DEPLOYMENT-8 · Upload

**Upload.** `generateUploadUrl` in `projects/<projectId>/locations/<region>`, then `PUT` the zip to the returned URL with `Content-Type: application/zip`. A response that is not `ok` throws `deploy/upload-failed: <status> <statusText>` and nothing else is called. A response with no URL or no storage source throws `Upload URL not found`.

- Test: `packages/adapter-gcp/src/deployment/procedure.test.ts`, `packages/adapter-gcp/test/contract/deployment.test.ts`
- Level: unit, contract

#### GCP.DEPLOYMENT-9 · Lookup

**Lookup.** `getFunction(projects/<p>/locations/<r>/functions/<functionName>)`. It exists when the call resolves, and is absent only on gRPC `NOT_FOUND` (5). Any other error propagates, and neither create nor update is called.

- Test: `packages/adapter-gcp/src/deployment/procedure.test.ts`, `packages/adapter-gcp/test/contract/deployment.test.ts`
- Level: unit, contract

#### GCP.DEPLOYMENT-10 · Create or update

**Create or update** with `{ functionId: functionName, parent: projects/<p>/locations/<r>, function: { name, buildConfig: { entryPoint: 'genoacms', runtime, source: { storageSource } }, serviceConfig } }`. `serviceConfig` always carries the instance counts, the ingress and `environmentVariables` holding `NODE_ENV: 'production'` and `IGNORED_ROUTES: ''` (D-8), plus DEPLOYMENT-14's variables when set, and nothing else, and carries `availableMemory`, `timeoutSeconds` and `serviceAccountEmail` only when set. No update mask.

- Test: `packages/adapter-gcp/src/deployment/procedure.test.ts`, `packages/adapter-gcp/src/deployment/settings.test.ts`, `packages/adapter-gcp/test/contract/deployment.test.ts`, `packages/sveltekit-adapter-cloud-run-functions/e2e/adapter.test.js`
- Level: unit, contract (wanted e2e: no e2e run deploys to GCP yet, #34)

#### GCP.DEPLOYMENT-11 · Completion

**Completion.** The procedure awaits the operation. A failed operation throws `deploy/function-failed: <operation error message>`, with the original error as `cause`.

- Test: `packages/adapter-gcp/src/deployment/procedure.test.ts`, `packages/adapter-gcp/test/contract/deployment.test.ts`
- Level: unit, contract

#### GCP.DEPLOYMENT-12 · Function URL

On success it prints `Function URL: <url>`, taking the function's `url`, else `serviceConfig.uri`, and prints nothing when neither is present.

- Test: `packages/adapter-gcp/src/deployment/procedure.test.ts`, `packages/adapter-gcp/test/contract/deployment.test.ts`
- Level: unit, contract

#### GCP.DEPLOYMENT-13 · Operator credentials

The Functions client and the Cloud Run IAM calls of DEPLOYMENT-15 use `credentials` when given, else the operator's ADC.

- Test: `packages/adapter-gcp/src/deployment/procedure.test.ts`, `packages/adapter-gcp/test/contract/deployment.test.ts`
- Level: unit, contract

#### GCP.DEPLOYMENT-14 · Origin and client-address settings

Two more optional settings (D-5). `origin`: an absolute `http` or `https` origin with no path, matching `/^https?:\/\/[^/\s]+$/`, given to the build by DEPLOYMENT-1 and never set as an environment variable. Otherwise `origin must be an absolute http(s) origin such as 'https://cms.example.com'`. `xffDepth`: an integer ≥ 1, set as `XFF_DEPTH` (decimal). Otherwise `xffDepth must be an integer of at least 1`. An unset `xffDepth` sets no variable. Their reasons follow DEPLOYMENT-4's, before the instance-order rule.

- Test: `packages/adapter-gcp/src/deployment/settings.test.ts`
- Level: unit

The entry module of DEPLOYMENT-6, byte for byte. The export name is the function's entry point (DEPLOYMENT-10):

```js
import { handler } from './index.js'

/** Cloud Run functions entry point. The name must match buildConfig.entryPoint. */
export function genoacms (req, res) {
  handler(req, res, undefined)
}
```

#### GCP.DEPLOYMENT-15 · Public access by default

Unless `allowUnauthenticated` is `false`, after `createFunction` or `updateFunction` completes
(DEPLOYMENT-11), the deploy procedure reads the backing Cloud Run service's IAM policy via
`GET https://run.googleapis.com/v2/<service>:getIamPolicy?options.requestedPolicyVersion=3` (using
`result.serviceConfig.service`, falling back to `projects/<projectId>/locations/<region>/services/<functionName>`), authenticated
with the operator credentials of DEPLOYMENT-13 (`https://www.googleapis.com/auth/cloud-platform` scope).
If an unconditional binding for `roles/run.invoker` already includes `allUsers`, it sends nothing
further. Otherwise it adds `allUsers` to that binding (or appends
`{ role: 'roles/run.invoker', members: ['allUsers'] }`), preserving every other binding and `etag`,
and sends `POST https://run.googleapis.com/v2/<service>:setIamPolicy` with `{ policy }`. A non-ok
response from either call throws `deploy/iam-failed: <getIamPolicy|setIamPolicy> failed (<status>
<statusText>)` (including any error body). When `allowUnauthenticated` is `false`, neither IAM call
is made.

- Test: `packages/adapter-gcp/src/deployment/procedure.test.ts`, `packages/adapter-gcp/test/contract/deployment.test.ts`
- Level: unit, contract

### SvelteKit adapter (`@genoacms/sveltekit-adapter-cloud-run-functions`)

Tests here are named by file within that package. SVELTEKIT-1 to SVELTEKIT-4 and the handler's wiring are not
unit-tested, because the handler imports the server that only a build generates. The end-to-end
tests, which build a fixture app with the adapter, and the live deploy exercise them.

#### GCP.SVELTEKIT-1 · Options

Options: `out` (default `build`), `precompress` (default `true`), `envPrefix` (default `''`), which prefixes the names SVELTEKIT-7 reads.

- Test: `packages/sveltekit-adapter-cloud-run-functions/e2e/adapter.test.js`
- Level: e2e

#### GCP.SVELTEKIT-2 · Assets

`adapt()` empties `out`, writes the client assets to `<out>/client<base>` and prerendered pages to `<out>/prerendered<base>`, and gzip- and brotli-compresses both when `precompress` is set.

- Test: `packages/sveltekit-adapter-cloud-run-functions/e2e/adapter.test.js`
- Level: e2e

#### GCP.SVELTEKIT-3 · Server bundle

The server is bundled once, by SvelteKit's own server build (`build.md` U18): the adapter adds a Vite plugin to it, and the handler and its startup reader are inputs of that build. The output is ESM in `<out>/server`, with sourcemaps and chunks under `chunks/`. Packages in the `dependencies` of the `package.json` in the working directory, core's, stay external, including deep imports, except the Svelte libraries that vite-plugin-svelte lists in `ssr.noExternal`, which are bundled.

- Test: `packages/sveltekit-adapter-cloud-run-functions/e2e/adapter.test.js`
- Level: e2e

#### GCP.SVELTEKIT-4 · Entry and initialization

`<out>/index.js` exports `handler`. The handler installs no polyfills, and initializes the server SvelteKit generates for the routes that are not prerendered (`generateServerInstance`) with `env: process.env`, reading assets from `<out>/client<base>`. Nothing else in `out` needs SvelteKit's build directory at runtime.

- Test: `packages/sveltekit-adapter-cloud-run-functions/e2e/adapter.test.js`
- Level: e2e

#### GCP.SVELTEKIT-5 · Middleware chain and request URL

The handler is a middleware chain, in order: static files from `client/`, with `cache-control: public,max-age=31536000,immutable` for `/<appPath>/immutable/` responses with status 200, and serving a precompressed `.br` or `.gz` variant when the request's `Accept-Encoding` allows it; prerendered pages, redirecting with 308 to the path with the trailing slash added or removed when only that variant is prerendered; then SvelteKit's `respond`. The request URL is the build's origin, SvelteKit's `paths.origin`, plus the request path and query when the build has one (D-5). Otherwise it is built from `X-Forwarded-Proto` (default `http`), then `X-Forwarded-Host`, else `Host`, and the request path. In both cases the request path and query are appended to the origin as text: a path that starts with `//`, such as `//evil.example/x`, stays a path on the same host and never names another host. The body is the Functions Framework's `rawBody`. Header arrays are joined with `,`. A URL that cannot be parsed answers `400 Bad Request`.

- Test: `packages/sveltekit-adapter-cloud-run-functions/tests/request.test.js`, `packages/sveltekit-adapter-cloud-run-functions/e2e/adapter.test.js`
- Level: unit, e2e

#### GCP.SVELTEKIT-6 · Client address

`getClientAddress()` splits `X-Forwarded-For` (arrays joined with `,`) on `,`, trims each entry, drops empty ones, and returns the entry `XFF_DEPTH` positions from the right: depth 1 is the last. With fewer entries than the depth it throws `XFF_DEPTH is <depth>, but X-Forwarded-For has <n> entries`. Without the header it returns the socket's remote address. A header that is present but empty, or holds only commas, has 0 entries. `platform` is `{ req }`, the Node request.

- Test: `packages/sveltekit-adapter-cloud-run-functions/tests/request.test.js`, `packages/sveltekit-adapter-cloud-run-functions/e2e/adapter.test.js`
- Level: unit, e2e

#### GCP.SVELTEKIT-7 · Startup environment

At startup the handler reads `<envPrefix>XFF_DEPTH`, which defaults to `1`. A value that is not a positive integer (`/^[1-9]\d*$/`) throws `XFF_DEPTH must be a positive integer, not '<value>'`, so the function fails at start. With a non-empty prefix, any other variable carrying the prefix throws at startup.

- Test: `packages/sveltekit-adapter-cloud-run-functions/tests/request.test.js`, `packages/sveltekit-adapter-cloud-run-functions/e2e/adapter.test.js`
- Level: unit, e2e

#### GCP.SVELTEKIT-8 · A runtime origin is refused

When `<envPrefix>ORIGIN` is set, to any value, the empty string included, the handler throws at startup: `ORIGIN is no longer read; set the origin at build time with paths.origin (the gcp target's origin option)`, before the check of SVELTEKIT-7. The function then fails to start instead of serving with an origin the operator did not mean (D-5).

- Test: `packages/sveltekit-adapter-cloud-run-functions/tests/request.test.js`, `packages/sveltekit-adapter-cloud-run-functions/e2e/adapter.test.js`
- Level: unit, e2e

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-1 | The deploy waits for the platform and fails when it fails | DEPLOYMENT-9, DEPLOYMENT-10, DEPLOYMENT-11, DEPLOYMENT-12 | [why](deployment.background.md#d-1) |
| D-3 | Function settings are target options | DEPLOYMENT-2, DEPLOYMENT-3, DEPLOYMENT-4 | [why](deployment.background.md#d-3) |
| D-5 | The adapter honors the build's origin and `XFF_DEPTH`, and the target sets them | DEPLOYMENT-1, DEPLOYMENT-14, SVELTEKIT-5, SVELTEKIT-6, SVELTEKIT-7, SVELTEKIT-8 | [why](deployment.background.md#d-5) |
| D-8 | The deploy disables the Functions Framework's ignored routes | DEPLOYMENT-10 | [why](deployment.background.md#d-8) |
| D-15 | Public unauthenticated access is enabled by default on deploy | DEPLOYMENT-2, DEPLOYMENT-3, DEPLOYMENT-4, DEPLOYMENT-13, DEPLOYMENT-15 | [why](deployment.background.md#d-15) |
| D-20 | The whole configuration is written on every deploy | DEPLOYMENT-10 | [why](deployment.background.md#d-20) |
| D-21 | Only the artifact is uploaded | DEPLOYMENT-6, DEPLOYMENT-7 | [why](deployment.background.md#d-21) |

## Scenarios

### GCP.J-1a · An operator builds the function

SVELTEKIT-1, SVELTEKIT-2, SVELTEKIT-3, SVELTEKIT-4.

```mermaid
sequenceDiagram
  actor O as Operator
  participant V as Vite and SvelteKit
  participant A as SvelteKit adapter
  O->>V: genoa build gcp
  V->>A: adapt(), with out, precompress, envPrefix (SVELTEKIT-1)
  A->>A: empty out, write client assets and prerendered pages, compressed (SVELTEKIT-2)
  V->>V: bundle the server once, the app's dependencies external (SVELTEKIT-3)
  A->>A: write <out>/index.js exporting handler (SVELTEKIT-4)
```

### GCP.J-2a · An operator deploys the function

DEPLOYMENT-6, DEPLOYMENT-7, DEPLOYMENT-8, DEPLOYMENT-9, DEPLOYMENT-10, DEPLOYMENT-11, DEPLOYMENT-12, DEPLOYMENT-15.

```mermaid
sequenceDiagram
  actor O as Operator
  participant P as Deploy procedure
  participant F as Cloud Functions API
  participant R as Cloud Run IAM API
  O->>P: genoa deploy gcp
  P->>P: stage the build in <workDir>/app, with function.js (DEPLOYMENT-6)
  P->>P: zip exactly the staged directory (DEPLOYMENT-7)
  P->>F: generateUploadUrl, then PUT the zip (DEPLOYMENT-8)
  P->>F: getFunction (DEPLOYMENT-9)
  alt it exists
    P->>F: update, NODE_ENV production, IGNORED_ROUTES empty (DEPLOYMENT-10)
  else NOT_FOUND
    P->>F: create, the same settings (DEPLOYMENT-10)
  end
  F-->>P: the operation, awaited (DEPLOYMENT-11)
  opt allowUnauthenticated is not false (default true)
    P->>R: getIamPolicy, add roles/run.invoker for allUsers if absent (DEPLOYMENT-15)
  end
  P-->>O: Function URL: <url> (DEPLOYMENT-12)
```

### GCP.J-3a · A visitor's request is served

SVELTEKIT-4, SVELTEKIT-5, SVELTEKIT-6, DEPLOYMENT-10.

```mermaid
sequenceDiagram
  actor B as Visitor
  participant R as Cloud Run
  participant H as handler
  participant K as SvelteKit
  B->>R: GET a path
  R->>H: every route, IGNORED_ROUTES empty (DEPLOYMENT-10)
  alt an immutable asset
    H-->>B: 200, a year's immutable cache, .br or .gz on request (SVELTEKIT-5)
  else a prerendered page
    H-->>B: the page, or 308 to the other trailing-slash form (SVELTEKIT-5)
  else
    H->>K: respond, the URL from paths.origin or the forwarded headers (SVELTEKIT-4, SVELTEKIT-5)
    K->>H: getClientAddress, XFF_DEPTH from the right (SVELTEKIT-6)
    K-->>B: the response
  end
```

### GCP.J-3b · The function refuses to start

SVELTEKIT-7, SVELTEKIT-8. An `XFF_DEPTH` that is not a positive
integer, an unknown prefixed variable, or any `ORIGIN` throws at startup, so the function serves
nothing.
