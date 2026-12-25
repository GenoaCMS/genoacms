---
type: background
---

# GCP deployment: Cloud Run functions: background

Why [`deployment.md`](deployment.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-1

**The deploy waits for the platform and fails when it fails (F-1, F-2, F-6).** DEPLOYMENT-9 to DEPLOYMENT-12.
*Why:* a deploy that reports success when the platform rejected it is worse than no report, and a
buildpack install failure (`build.md` BUILD.D-9, its *Cost:*) is exactly the case that must surface.
*Cost:* `genoa deploy` takes as long as Cloud Build, a few minutes, instead of returning after the upload.
An interrupted CLI leaves the operation running on Google's side, and a deploy started meanwhile may
fail with a conflict until it ends. The client library's polling timeout bounds how long a build may
take before the CLI reports a failure, while the deploy may still succeed on Google's side.

### D-3

**Function settings are target options (F-3, Q-1, U-14).** DEPLOYMENT-2 to DEPLOYMENT-4. The runtime default
is `nodejs24` (U-14; originally `nodejs22`, F-40), matching CI's Node 24. Every other default keeps
the adapter's earlier behavior.
*Why:* instance limits, memory and the runtime identity are per-instance operational decisions, not
the adapter's. The service account is the practical fix for F-4, because it lets an operator run the
function as a dedicated, narrowly-granted account (README, IAM).
*Cost:* seven more options to validate and document. A well-formed but unsupported `memory` or
`runtime` value is refused by the platform during the operation, which D-1 reports, not by the
descriptor at build time. Raising the default runtime changes the next deploy of every existing
instance that omits `runtime`, and goes stale in turn: the platform refuses a decommissioned runtime
at deploy time, loudly but late.
Changing `serviceAccount` moves every runtime grant to the new account; the deploy succeeds and the
instance fails at runtime until the grants follow (Q-2). `minInstances > 0` bills idle instances, and
ingress `internal` makes the CMS unreachable from a browser without a load balancer or VPC path; the
descriptor cannot know either.

### D-5

**The adapter honors the build's origin and `XFF_DEPTH`, and the target sets them (U-4, U-13; F-7, F-11, F-14).**
RFC-0023; the origin at build time from RFC-0043 (`build.md` BUILD.U-16, BUILD.D-11). DEPLOYMENT-1, DEPLOYMENT-14, SVELTEKIT-5, SVELTEKIT-6, SVELTEKIT-7, SVELTEKIT-8.
- The origin, when set, is the origin of every request, and forwarded headers no longer decide it. Behind Firebase Hosting or a custom domain the forwarded host can differ from what browsers see, and SvelteKit's CSRF check compares against the request's origin.
- `XFF_DEPTH` says which `X-Forwarded-For` entry, counted from the right, is the client. Default `1`, the entry the platform's own front end appended. Anything to its left was sent by the client and can be forged.
- The `gcp` target sets both through two named options. `origin` becomes SvelteKit's `paths.origin` when the app is built, and the adapter reads it from the build. `xffDepth` becomes the function's `XFF_DEPTH`. The target passes no other environment variable (Q-1).
- A runtime `ORIGIN` is no longer read. Because an operator may still set one from before 2.0.0, the handler refuses to start when it is set, rather than ignore it (SVELTEKIT-8).
- The rest of adapter-node's variables are dropped from `env.js`: `BODY_SIZE_LIMIT` is moot because the Functions Framework has already read the body, and the others describe a server this adapter does not start.
- The address and origin logic moves into a module with no build-time placeholders, so it can be unit-tested, and the adapter's test script runs again (F-11).

*Why:* the client address is what sign-in throttling will key on (`contracts/authentication.md` CONTRACT.Q-1), and a forgeable one makes throttling useless. The origin fixes CSRF behind proxies that rewrite the host.
*Cost:* two more target options. The origin is part of the artifact, so one build serves one origin (`build.md` BUILD.D-11), and the adapter's users outside GenoaCMS move `ORIGIN` into `paths.origin` when they upgrade to 2.0.0. An operator behind an extra proxy must know its depth, and a wrong depth attributes every request to the proxy, or trusts a forged entry. Only a depth beyond the entries present throws. Depth 1 assumes that Google's front end appends exactly one entry (S-5). Entries are returned as written, so IPv6 forms and ports are not normalized and one client can appear under two spellings. A function reached both directly and through a proxy has no single correct depth.

### D-8

**The deploy disables the Functions Framework's ignored routes (U-8; DEPLOYMENT-10; F-20).** The
function's environment carries `IGNORED_ROUTES` set to the empty string.
*Why:* without it, the framework answers `/favicon.ico` and `/robots.txt` with 404 before the
handler runs, so a GenoaCMS instance serves neither, although its handler would. An empty value is
the framework's documented way to filter no route.
*Cost:* every request for those paths now reaches the handler and costs an invocation, as any other
path does. The framework a deployed function runs is the one the buildpack installs, not the one the
end-to-end tests run, since the artifact does not depend on it (S-7).

### D-15

**Public unauthenticated access is enabled by default on deploy (U-15; DEPLOYMENT-2, DEPLOYMENT-3, DEPLOYMENT-4, DEPLOYMENT-13, DEPLOYMENT-15).** After `createFunction` / `updateFunction` completes, unless `allowUnauthenticated` is explicitly `false`, the procedure reads the backing Cloud Run service's IAM policy (`run.googleapis.com/v2/<service>:getIamPolicy`) using the operator's credentials (`DEPLOYMENT-13`), preserves all existing bindings and `etag`, and adds `allUsers` to an unconditional `roles/run.invoker` binding via `:setIamPolicy` when not already present. The policy is read at version 3: at a lower version IAM returns conditional bindings without their conditions, and writing such a policy back would lose them (IAM's documentation; not verified against the real service).
*Why:* GenoaCMS is a web application with its own authentication layer. Cloud Run functions (2nd gen) default to requiring a Google Cloud IAM token, returning 403/400 errors to every browser visitor after a fresh deploy unless `roles/run.invoker` is granted to `allUsers` on the backing Cloud Run service (not `roles/cloudfunctions.invoker`, which is 1st gen only). Most operators expect a freshly deployed CMS URL to be reachable from a browser right away, matching AWS Lambda's public function URL (`adapter-aws/deployment.md` AWS.DEPLOYMENT-9).
*Cost:* the operator identity needs `run.services.getIamPolicy` and `run.services.setIamPolicy` on the Cloud Run service (README, IAM), and GCP projects with an Organization Policy restricting `allUsers` (`constraints/iam.allowedPolicyMemberDomains`) must set `allowUnauthenticated: false` (which skips the Cloud Run IAM step; revoking an existing `allUsers` binding is done in Cloud Run IAM).

### D-20

**The whole configuration is written on every deploy (DEPLOYMENT-10).** No field mask. The config is
therefore the source of truth, and a setting changed in the console is reverted by the next deploy.

### D-21

**Only the artifact is uploaded (DEPLOYMENT-6, DEPLOYMENT-7).** No project source, no config and no credential
leave the machine (`configuration.md` CONFIG.F-9, CONFIG.F-15).

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-1 | *History.* The deploy returned without awaiting the long-running operation. A buildpack failure was invisible, and `genoa deploy` printed `Code deployed`. | fixed, RFC-0021 |
| F-2 | *History.* The upload's HTTP status was never checked, so a rejected upload continued to `createFunction`. | fixed, RFC-0021 |
| F-3 | *History.* `nodejs20` (end of life April 2026), one instance, ingress `ALLOW_ALL`, and no memory, timeout or service account, all hardcoded. The function ran as the default compute account. | fixed, RFC-0021 |
| F-6 | *History.* Any error from `getFunction` counted as "does not exist" and led to a misleading `createFunction`. | fixed, RFC-0021 |
| F-7 | *History.* **`getClientAddress` returned the whole `X-Forwarded-For` header** (SVELTEKIT-6). Behind Google's front end it is a comma-separated list whose first entries the client can set. Anything that trusts it as "the client's address", which sign-in throttling would (`contracts/authentication.md` CONTRACT.Q-1), must take the entry Google appended, the last one. Q5 decides who reads it. | fixed, RFC-0023 |
| F-11 | *History.* **The SvelteKit adapter's tests were disabled and stale.** Its `test` script only echoes `tests temporarily disabled`, and `tests/smoke.spec.js` imports `create_kit_middleware`, which the handler no longer exports. Every `SVELTEKIT` statement is unverified by tests. The live deploy exercises them together, not one by one. | fixed: SVELTEKIT-5 to SVELTEKIT-7 by RFC-0023, SVELTEKIT-1 to SVELTEKIT-4 by RFC-0025 |
| F-14 | *History.* **`env.js` was dead code.** The adapter copies `env.js`, adapter-node's reader for `ORIGIN`, `XFF_DEPTH`, `ADDRESS_HEADER`, `BODY_SIZE_LIMIT` and similar variables, but the handler never imports it. The `envPrefix` option and all those variables have no effect. The origin comes only from forwarded headers (SVELTEKIT-5). | fixed, RFC-0023 |
| F-17 | *History.* **The deploy procedure has no contract test** against the Cloud Functions API (DEPLOYMENT-8 to DEPLOYMENT-13). Their level includes `contract`; S-2 checks D-1 once, by hand. Until they exist, the results checker fails on every push to `main`, which is therefore not releasable (author, 2026-09-28: the level is kept, not lowered). | fixed, RFC-0025 |
| F-18 | *History.* **The SvelteKit adapter has no end-to-end test** (SVELTEKIT-1 to SVELTEKIT-7): no test builds an app with it and serves a request through the result. SVELTEKIT-5 to SVELTEKIT-7 are unit-tested only, and S-5 checks the depth by hand. Until they exist, the results checker fails on every push to `main`, which is therefore not releasable (author, 2026-09-28: the level is kept, not lowered). | fixed, RFC-0025 |
| F-20 | **The Functions Framework answers 404 for `/favicon.ico` and `/robots.txt`** before the handler runs, so an instance on the `gcp` target serves neither, although SVELTEKIT-5's handler would. Found by RFC-0025's end-to-end tests against `@google-cloud/functions-framework` 5 (2026-09-29). Setting `IGNORED_ROUTES` to an empty string disables the filter, per the framework's source (`options.js` and `server.js` of 5.0.5: an empty value filters no route); D-8 sets it. | fixed, RFC-0027 |
| F-23 | **SVELTEKIT-5 and SVELTEKIT-2 describe a `static/` directory nothing writes.** SvelteKit copies static files into `client/`, so the handler's middleware for `<out>/static` never serves anything. Found by S-6. The middleware and the clause go. | fixed, RFC-0027 |
| F-26 | **The deploy and SvelteKit adapter tests miss parts of their statements** (S-6). Tests pass when: the upload uses a wrong parent or content type, or a missing `storageSource` does not throw (DEPLOYMENT-8); an update sends an `updateMask`, or unset settings are sent (DEPLOYMENT-10); the original error is dropped as `cause` (DEPLOYMENT-11); the URL fallback or its priority changes (DEPLOYMENT-12); the defaults of `out`, `precompress` and `envPrefix` change (SVELTEKIT-1); `out` is not emptied, or `base` is dropped (SVELTEKIT-2); deep imports are bundled, sourcemaps or `chunks/` are dropped (SVELTEKIT-3); the shims or `env: process.env` are dropped (SVELTEKIT-4); a 308 loses the query string, `cache-control: immutable` is set on every client file, array headers are joined differently, or an unparsable URL answers 500 (SVELTEKIT-5); `platform` is empty, or empty `X-Forwarded-For` entries are kept (SVELTEKIT-6); `<envPrefix>XFF_DEPTH` is not read (SVELTEKIT-7). | fixed, RFC-0027 |
| F-35 | *History.* **A request path starting with `//` replaces the request URL's host** (SVELTEKIT-5, S-14). The URL is resolved with `new URL(path, origin)`, so `//evil.example/x` with `ORIGIN=https://cms.example.com` becomes `https://evil.example/x`, and `http://evil.example/x` without `ORIGIN`. The Functions Framework passes such a path through unchanged (local run, 5.0.5). SvelteKit's CSRF check compares the `Origin` header with the URL's origin, so a form on `evil.example` posted to `https://cms.example.com//evil.example/<action>` would pass it. Inferred, not run end to end; whether Google's front end normalizes `//` is unknown. Found 2026-10-08 by S-14. || fixed, RFC-0033 |
| F-36 | *History.* **An empty `X-Forwarded-For` returns the socket address** (SVELTEKIT-6, S-14). A header that is present but empty falls back to the socket's address as if it were absent, while one holding only `,` throws. Both have 0 entries, and SVELTEKIT-6 lets only a missing header fall back. Found 2026-10-08 by S-14. || fixed, RFC-0033 |
| F-40 | *History.* **The runtime default `nodejs22` is one the project no longer tests on (D-3, DEPLOYMENT-2).** CI runs Node 24 (raised to 26, the Active LTS, on 2026-11-01, and back to 24 the same day because `cloudevents@10.0.0`, which `@google-cloud/functions-framework` needs, declares Node `<=24`); Node 22 is in maintenance and reaches its end of life on 2027-04-30, after which a deploy with the default fails late, as D-3's cost says. Verified 2026-12-12 that Cloud Run functions supports `nodejs24` (deprecation 2028-04-30, decommission 2028-10-31). Found 2026-11-01 while raising CI's Node. | fixed, RFC-0063 (`9882f21d`) |

## Verification

- **S-7, for D-8: not run (author, live).** Request `/favicon.ico` and `/robots.txt` from a deployed instance. Expected: the app's own responses, not the framework's empty 404. The end-to-end tests show that the framework honors the empty value, and the deploy contract test that the platform keeps it; only the framework version the buildpack installs is left to this check.
- **S-5, for D-5: not run yet (author, live).** Send a request with a forged `X-Forwarded-For: 203.0.113.9` to the deployed function and log `getClientAddress()`. Expected: the real client address, not `203.0.113.9`. It confirms that depth 1 is right for a function reached directly. It is unverified that Google's front end appends exactly one entry, and behind Firebase Hosting the right depth is expected to be 2.

- Unit tests, with the SDK mocked, cover the `DEPLOYMENT` statements marked below.
- **Established by experiment (RFC-0025, 2026-09-30):** Cloud Run functions adds `LOG_EXECUTION_ID` to every function's environment variables on its own, beside those DEPLOYMENT-10 sends.
- **S-2, for D-1: automated by RFC-0025.** The contract test carrying DEPLOYMENT-11 deploys an artifact that cannot build, on every push to `main`, and checks `deploy/function-failed` and the previous revision; it first passed on 2026-09-30. The manual procedure it replaces: Deploy an artifact whose `package.json` names a dependency that does not exist. Expected: `genoa deploy` exits non-zero with `deploy/function-failed` and the build error, and the previous revision still serves. Then deploy the real artifact. Expected: it exits zero and prints the URL.
- The first live deploy of core (2026-09-28, author) exercised DEPLOYMENT-5 to DEPLOYMENT-10 and SVELTEKIT-1 to SVELTEKIT-5 together, before D-1.
- **S-16, falsification audit of DEPLOYMENT-2 to DEPLOYMENT-4, DEPLOYMENT-13, DEPLOYMENT-15, and `adapter-aws/deployment.md` AWS.DEPLOYMENT-2, AWS.DEPLOYMENT-3, AWS.DEPLOYMENT-9, AWS.DEPLOYMENT-11 as RFC-0063 changed them (`9882f21d`), 2026-12-12.** Run by a fresh agent on another model (Opus) that wrote none of the code, with 52 targeted mutations (44 killed including all 12 AWS mutations, 2 equivalent, 6 test gaps, 0 code defects). Closed all 6 surviving gaps in `a3d92c4f`: strict GCP runtime regex boundaries (`adapter-gcp/src/deployment/descriptor.test.ts`), multi-binding `roles/run.invoker` idempotency and no `Function URL:` printed when `setIamPolicy` fails (`adapter-gcp/src/deployment/procedure.test.ts`).

## History

*History.*
- **Until RFC-0007 (2026-09-27)**, the deploy archived the **project source** from the project root, ignoring only `node_modules`, `.git`, `.github`, `.gitignore`, `.genoacms` and `build`. It injected entry snippets so that GCP would install and build core remotely (`configuration.md` CONFIG.F-9, CONFIG.F-15). The service-account key inside `genoa.config/` was uploaded with it, and the injected build snippet no longer existed, so the deploy was broken.
- **RFC-0007** replaced that with the artifact upload, and kept the function settings unchanged (its non-goal). That is why F-3 existed.
- **RFC-0021 (2026-09-28)** added D-1 and D-3.
- **RFC-0027 (2026-10-01)** added D-8, so the app serves `/favicon.ico` and `/robots.txt`, and dropped the unused `static/` middleware.
- **RFC-0063 (2026-12-12)** raised the default runtime to `nodejs24` (F-40) and opened the function to the public by default (D-15). Before, a fresh deploy refused every browser until the operator granted access by hand.
- **The SvelteKit adapter** was written in 2024-11 to adapt SvelteKit to Cloud Run functions instead of using Firebase's adapter.
