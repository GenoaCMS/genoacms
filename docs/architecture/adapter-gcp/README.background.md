---
type: background
---

# GCP adapter architecture: background

Why [`README.md`](README.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-6

**Every current runtime statement has a unit test (F-12, F-13, and SECRETS and DEPLOYMENT gaps).**
RFC-0024. STORAGE-4 to STORAGE-12, DATABASE-3 to DATABASE-7, SECRETS-3, SECRETS-5, SECRETS-10, SECRETS-11 and DEPLOYMENT-13 get unit
tests with the SDK mocked, as the existing runtime tests do. STORAGE-5 and STORAGE-8 use the real client library, because both URLs are formed locally. The mocks assert the calls the
Specification names: arguments, preconditions and error mapping. The opt-in conformance suite stays,
as the check against the real services.
*Why:* the author reviews Specifications, not code (`WORKFLOW.md` §1). A statement without a test
is a claim nobody checks, and the untested ones include core's optimistic concurrency (STORAGE-6).
*Cost:* mocks encode the SDK's call shapes. An SDK upgrade that changes them breaks tests that do not
touch real behavior, while the conformance suite, which does, runs only on request. Concurrency in
STORAGE-11 and STORAGE-12 cannot be observed with mocks: the tests show which calls were made, not what a
partial failure leaves behind (F-10).

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-1 | Production authentication on GCP uses **Identity Platform** or, since U-9, the **Firestore identity store**. With Identity Platform, GenoaCMS stores no password and no password hash on GCP. | [`authentication-identity-platform.md`](authentication-identity-platform.md) D-2 |
| U-2 | At runtime every GCP client authenticates as **Application Default Credentials**, the function's own service account. A service-account key is used only by `genoa deploy`, on the operator's machine. | Identities |
| U-3 | 2026-09-28: the deploy waits for the platform and fails when it fails (D-1); the function's settings become target options (D-3); the upload's status is checked (F-2). The IAM gap (F-4) and the accumulating secret versions (F-5) are fixed where a simple fix exists. | [`deployment.md`](deployment.md), IAM, [`secrets.md`](secrets.md) |
| U-5 | 2026-09-29: SECRETS-9 and SECRETS-10 are verified at `unit` only. They describe the adapter's own handling, which the real service cannot provoke or show (RFC-0025). | [`secrets.md`](secrets.md) |
| U-6 | 2026-09-29: the contract tests run in production's project `genoacms`, confined to names unique to each run and removed after it, rather than in a separate project. | Verification |
| U-7 | 2026-09-29: the deploy contract tests create, update and delete a function on every push to `main`, as the only real check of D-1. | [`deployment.md`](deployment.md) |
| U-8 | 2026-10-01: RFC-0027 fixes F-10, F-20 to F-26 and F-28 together. Directory operations become bounded and stop at the first failure (D-7); the deploy disables the framework's ignored routes (D-8). | [`storage.md`](storage.md) D-7, [`deployment.md`](deployment.md) D-8 |
| U-9 | 2026-10-02: GCP offers two authentication adapters, chosen by the operator per deployment: `./authentication/identity-platform` (D-2) and `./authentication/firestore`, a self-owned identity store that hashes passwords as [`identities.md`](../identities.md) specifies (D-9). | [`authentication-firestore.md`](authentication-firestore.md) |
| U-10 | 2026-10-02: the Identity Platform adapter serves plain Firebase Authentication as well, with no option to choose between them: both are one service behind one API, and Identity Platform is Firebase Authentication upgraded. Only `tenantId` needs the upgrade. S-1 runs in `genoacms`, on its Firebase Authentication, with throwaway users removed after each run (U-6). | [`authentication-identity-platform.md`](authentication-identity-platform.md) |
| U-11 | 2026-10-02: the Identity Platform adapter (D-2) is implemented from Google's reference documentation, before S-1 runs. S-1 confirms it afterwards; a contradiction reopens the statement it contradicts. | [`authentication-identity-platform.md`](authentication-identity-platform.md) |
| U-12 | 2026-10-02: SIGNIN-4 and SIGNIN-6 are verified at `unit` only. A second factor needs the Identity Platform upgrade with multi-factor enabled, which the author defers, and provoking throttling could throttle CI's address for the other contract tests. A contract test is added when either changes. | [`authentication-identity-platform.md`](authentication-identity-platform.md) |
| U-4 | 2026-09-28: the SvelteKit adapter honors `ORIGIN` and `XFF_DEPTH` rather than dropping `env.js` or adopting all of adapter-node's variables (F-7, F-14). | [`deployment.md`](deployment.md) D-5 |
| U-13 | 2026-10-30: on SvelteKit 3 the SvelteKit adapter takes the origin from the build (`paths.origin`) instead of `ORIGIN`, bundles the server in Vite's own build, and supports SvelteKit 3 only, as 2.0.0 ([`build.md`](../build.md) BUILD.U-16, BUILD.U-18, BUILD.U-19). | [`deployment.md`](deployment.md) D-5, SVELTEKIT-3, SVELTEKIT-4 |
| U-14 | 2026-12-12: raise the default Cloud Run functions runtime from `nodejs22` to `nodejs24` ahead of Node 22 EOL (2027-04-30), matching CI's Node 24 (`deployment.md` F-40). | [`deployment.md`](deployment.md) D-3, DEPLOYMENT-3, DEPLOYMENT-4, RFC-0063 |
| U-15 | 2026-12-12: enable public unauthenticated access (`roles/run.invoker` for `allUsers` on the backing Cloud Run service) by default after deploying a Cloud Run function, matching AWS Lambda (`adapter-aws/deployment.md` AWS.DEPLOYMENT-9), with opt-out via `allowUnauthenticated: false`. | [`deployment.md`](deployment.md) D-15, DEPLOYMENT-2, DEPLOYMENT-3, DEPLOYMENT-4, DEPLOYMENT-13, DEPLOYMENT-15, RFC-0063 |
| U-16 | 2026-12-21: upgrade `@google-cloud/storage` to `^8.4.0`, disable its built-in retries on a dedicated read client, and retry transient media read failures inside the adapter before the first byte reaches the reader (F-43, F-44; issue #50). | [`storage.md`](storage.md) D-16, STORAGE-2, STORAGE-4, STORAGE-14, RFC-0073 |
| U-17 | 2026-12-22: the Identity Platform adapter signs in users with a second factor, by a code from an authenticator app. SMS is left out, because Google wants a reCAPTCHA token made in the browser. Users enrol outside the CMS. `genoacms` is upgraded to Identity Platform for the contract tests, so U-12 holds for SIGNIN-6 only. RFC-0080. | [`authentication-identity-platform.md`](authentication-identity-platform.md) D-17, SIGNIN-4, SIGNIN-11 |

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-4 | *History.* **The runtime's IAM needs were documented nowhere.** On first start core creates secrets, so the runtime identity needs to create secrets and add versions, not only read them. The default compute service account's broad roles hid this until someone narrowed it. | fixed: the IAM section, and the `serviceAccount` option (D-3) |
| F-30 | **RFC-0027's tests miss parts of their statements** (S-8). They pass when: a directory move lists only the first page, caps the listing, lists one level, or skips placeholders (STORAGE-12); a listing hides any name containing `/.folderPlaceholder` (STORAGE-9); the deploy request replaces the environment that `serviceConfig` builds (DEPLOYMENT-10, unit level); the handler serves no `.gz` variant, marks a non-200 immutable response immutable, does not decode a prerendered path, or joins header arrays differently (SVELTEKIT-5); and, found by S-9, a delete that rejects with its last error, swallows a later page's listing error, overlaps a short page's deletes with the next page, or stops at an empty page (STORAGE-11), and a listing that keeps the wrong entries over `limit`, compares names in UTF-16 order, or reads `limit: 0` as no limit (STORAGE-9). | fixed, RFC-0027 |
| F-19 | *History.* **SHARED-3 is only partly tested.** The descriptor tests assert that a missing or empty `projectId` yields one reason, not its text. | fixed, RFC-0025 |

## Verification

**S-6, falsification audit of RFC-0025's statements (WORKFLOW §6.3), at `28107d2`, 2026-09-30.** An agent that did not write the tests (a different model, Sonnet 5) tried to break SHARED-3, STORAGE-4, STORAGE-6 to STORAGE-12, SECRETS-3 to SECRETS-8, SECRETS-11, DEPLOYMENT-8 to DEPLOYMENT-13 and SVELTEKIT-1 to SVELTEKIT-7 by changing the code while the unit, integration and end-to-end tests still passed; it reasoned about the contract tests without running them. STORAGE-4, STORAGE-10, SECRETS-7, SECRETS-11 and DEPLOYMENT-13 held. The counterexamples are F-22 (a defect), F-23 (a clause nothing implements) and F-24 to F-26 (tests that miss parts of their statements).

**S-8, falsification audit of RFC-0027's statements, at `63891bd`, 2026-10-01.** An agent that wrote neither the code nor the tests made 44 mutations of STORAGE-9, STORAGE-11, STORAGE-12, DEPLOYMENT-10 and SVELTEKIT-5; 31 failed a test. Of the 13 that passed, F-30 records the gaps; three were not: `IGNORED_ROUTES` as the last key, and the prerendered middleware before the client one, which no observer can tell apart, and a `static/` middleware put back, which serves nothing (F-23). Reading the client library, it found F-29, and that STORAGE-9's page was one item short after `startAfter`, which STORAGE-9 now settles.

**S-12, falsification audit of SIGNIN-2, SIGNIN-3, SIGNIN-7 and SIGNIN-10 as amended, at `f9f652b`, 2026-10-04.** The same method, 56 mutations, 28 failed a test. F-32's clauses held. No defect was found. Of the 28 that passed, 3 changed no behavior and 10 were unobservable from Google's service. The rest were missing cases: a lookup `5xx` returning `null` or being retried, a timed-out call sent again, an error's `cause` appended, a message cut at ` : `, an empty `localId` or a non-string `email` accepted, the email taken from the request, a token resolving to `null` sent as `Bearer null`, and the lookup's limit and content type. Three cases the statements left open were settled by the author: `users: null` and a disabled entry without `localId` are malformed (SIGNIN-10), and a `null` `mfaPendingCredential` requires the second factor (SIGNIN-4). RFC-0032 added tests for all of these before it was implemented.

**S-11, falsification audit of RFC-0032's statements, at `580767a`, 2026-10-04.** An agent that wrote neither the code nor the tests made 76 mutations of SIGNIN-1 to SIGNIN-10; 32 failed a unit test. It reasoned about the contract tests without running them: they catch three of the other 44. No statement held completely. Of the 44, the mutations no observer of Google's service can tell apart were not gaps; F-33 records the rest. Reading the code, it found F-32.

**S-9, falsification audit of STORAGE-9 and STORAGE-11 as amended, at `f771062`, 2026-10-01.** The same method, 32 mutations, 23 failed a test. Of the rest, two only lowered the delete bound, which STORAGE-11 allows. Six were gaps, now in F-30: the last error instead of the first, a later page's listing error swallowed, a short page's deletes overlapping the next page's, an empty page ending the delete, the entries kept by `limit` chosen out of order, and `limit: 0` read as no limit. It found one defect, the order of names compared in UTF-16 rather than UTF-8 bytes (F-30), and STORAGE-9 and STORAGE-11 now state the page order, the stop after a failed delete and which entries `limit` keeps.

**S-13, falsification audit of SIGNIN-1 to SIGNIN-10, at `9f43931`, 2026-10-08.** An agent that wrote neither the code nor the tests made 24 mutations of the Identity Platform runtime; 3 failed a unit test, and 1 changed no behavior. Of the 20 that passed, 11 cannot be seen from Google's service. The other 9 are F-34. The contract tests were not run. The full report is `docs-audit/falsification-rfc-0030-0032.md`.

**S-14, drift audit of every document here against `packages/adapter-gcp` and `packages/sveltekit-adapter-cloud-run-functions`, at `9f43931`, 2026-10-08.** Read-only. Each statement was read against its code and the tests it names, and some behavior was probed locally; the contract and conformance tests were not run. It reports D1 to D20 in `docs-audit/drift-adapter-gcp.md`: 10 of behavior, 6 test gaps and 4 editorial. F-35 to F-37 record the ones RFC-0033 fixes; the others are recorded only in the report, by the author's choice (2026-10-09), until a later RFC takes them up. Every finding recorded here was rechecked, and its state holds.

**S-15, review and falsification audit of SVELTEKIT-5 and SVELTEKIT-6 as changed by RFC-0033, by an agent on another model (Sonnet) that wrote neither the code nor the tests, of the uncommitted implementation of RFC-0033, 2026-10-09.** 18 mutations; 9 passed every test: an `ORIGIN` with a trailing `/` or a base path, an empty `ORIGIN` read as unset, `Host` preferred over `X-Forwarded-Host`, and an `X-Forwarded-For` of commas, whitespace or an empty array falling back to the socket. RFC-0033 added the tests that catch them before `c357deb`, and a re-check killed each. Stripping every trailing `/` of `ORIGIN`, rather than one, is accepted unpinned.

## History

*History.* In brief, oldest first:

- **2023-10 to 2025-05** (`0.1` to `0.8.2`): the adapter implemented services of `@genoacms/cloudabstraction` as module-level singletons that read the whole config (`configuration.md` CONFIG.F-5). Deployment uploaded the **project source**, including `genoa.config/`, and injected snippets for a remote build on GCP (`configuration.md` CONFIG.F-9, CONFIG.F-15). The service-account key went with it. Custom function names arrived in 2025-05.
- **2024-11**: `@genoacms/sveltekit-adapter-cloud-run-functions` was written, adapting SvelteKit to Cloud Run functions (2nd gen) instead of Firebase's adapter.
- **2026-08**: moved into the monorepo; the authorization service was removed from the abstraction (core owns authorization); a Secret Manager secrets service with atomic claims and generation preconditions on storage were added.
- **2026-09-27** (RFC-0007, RFC-0014): descriptors and runtimes replaced the services; the deploy switched to uploading the **build artifact** only, so no source, config or credential leaves the machine.
- **2026-09-28, later**: the SvelteKit adapter honors `ORIGIN` and `XFF_DEPTH` (RFC-0023), and every current runtime statement got a unit test (RFC-0024).
- **2026-09-28**: vendored runtime packages (`build.md` BUILD.D-9, RFC-0020) made the first live deploy of core possible, and it succeeded. The same day, the deploy learned to wait for the platform and took its function settings from the target (RFC-0021), and Secret Manager stopped accumulating versions (RFC-0022).
- **2026-10-01** (RFC-0027): the open findings F-10 and F-20 to F-26 were fixed, with two more that its audits found (F-29, F-30): bounded directory operations (D-7), the framework's ignored routes disabled (D-8), and the missing tests.

---

## Register

Every `G` ID, where it lives, and its state.

| ID | Summary | State | Document |
| :-- | :-- | :-- | :-- |
| U-1 | Identity Platform, or the Firestore store (U-9), authenticates on GCP | decided | [`authentication-identity-platform.md`](authentication-identity-platform.md) |
| U-2 | ADC at runtime; keys only for deploy | current | README |
| U-3 | Deployment and secrets fixes approved | decided | README |
| U-4 | `ORIGIN` and `XFF_DEPTH` over the alternatives | decided | README |
| U-13 | SvelteKit 3: origin from the build, one bundling pass, 2.0.0 | decided | README |
| U-14 | Raise default Cloud Run functions runtime to `nodejs24` | decided, RFC-0063 | [`deployment.md`](deployment.md) |
| U-15 | Enable public unauthenticated access (`roles/run.invoker` for `allUsers`) by default on GCP deploy | decided, RFC-0063 | [`deployment.md`](deployment.md) |
| U-16 | Upgrade `@google-cloud/storage` to `^8.4.0` and retry object reads in the adapter | decided, RFC-0073 | [`storage.md`](storage.md) |
| U-17 | A code from an authenticator app completes a sign-in; SMS is left out | current, RFC-0080 | [`authentication-identity-platform.md`](authentication-identity-platform.md) |
| U-5 | SECRETS-9 and SECRETS-10 at `unit` only | decided | [`secrets.md`](secrets.md) |
| U-6 | Contract tests in production's project, confined per run | decided | README |
| U-7 | A real deploy on every push to `main` | decided | [`deployment.md`](deployment.md) |
| U-8 | RFC-0027's scope; bounded directory operations | decided | [`storage.md`](storage.md), [`deployment.md`](deployment.md) |
| U-9 | Two authentication adapters: Identity Platform and Firestore | decided | [`authentication-firestore.md`](authentication-firestore.md) |
| U-10 | Firebase Authentication served too, no toggle; S-1 in `genoacms` | decided | [`authentication-identity-platform.md`](authentication-identity-platform.md) |
| U-11 | Identity Platform implemented before S-1, which confirms it | decided | [`authentication-identity-platform.md`](authentication-identity-platform.md) |
| U-12 | SIGNIN-4 and SIGNIN-6 at `unit` only; since U-17, SIGNIN-6 only | decided | [`authentication-identity-platform.md`](authentication-identity-platform.md) |
| D-1 | The deploy waits for the platform and fails when it fails | current, RFC-0021 | [`deployment.md`](deployment.md) |
| D-2 | Identity Platform authentication adapter | current, RFC-0032 | [`authentication-identity-platform.md`](authentication-identity-platform.md) |
| D-3 | Function settings are target options | current, RFC-0021 | [`deployment.md`](deployment.md) |
| D-4 | Superseded secret versions are destroyed, with a recovery window | current, RFC-0022 | [`secrets.md`](secrets.md) |
| D-5 | The SvelteKit adapter honors the build's origin and `XFF_DEPTH`; the target sets them | current, RFC-0023, RFC-0043 | [`deployment.md`](deployment.md) |
| D-6 | Every current runtime statement has a unit test | current, RFC-0024 | README |
| D-7 | Directory operations are bounded and stop at the first failure | current, RFC-0027 | [`storage.md`](storage.md) |
| D-8 | The deploy disables the framework's ignored routes | current, RFC-0027 | [`deployment.md`](deployment.md) |
| D-9 | Firestore identity store | new, after CONTRACT.D-7 and CONTRACT.Q-2 | [`authentication-firestore.md`](authentication-firestore.md) |
| D-10 | Identities in their own Firestore database | new | [`authentication-firestore.md`](authentication-firestore.md) |
| D-11 | Unique emails through a collection keyed by the email's hash | new | [`authentication-firestore.md`](authentication-firestore.md) |
| D-12 | One log, one entry per record, `record.payload` as `jsonPayload` | current, RFC-0051 | [`logging.md`](logging.md) |
| D-13 | The Cloud Logging adapter takes no `retentionDays` | current, RFC-0051 | [`logging.md`](logging.md) |
| D-14 | Each write is one awaited `entries.write` | current, RFC-0051 | [`logging.md`](logging.md) |
| D-15 | Deploy grants `roles/run.invoker` to `allUsers` on the Cloud Run service unless `allowUnauthenticated: false` | current, RFC-0063 | [`deployment.md`](deployment.md) |
| D-16 | Storage provider owns a separate read client with `autoRetry: false` and retries reads before the first byte | current, RFC-0073 | [`storage.md`](storage.md) |
| D-17 | A code from an authenticator app completes the sign-in, a code by SMS does not | current, RFC-0080 | [`authentication-identity-platform.md`](authentication-identity-platform.md) |
| F-1 | The deploy reported success before the function was built | fixed, RFC-0021 | [`deployment.md`](deployment.md) |
| F-2 | The upload ignored the HTTP status | fixed, RFC-0021 | [`deployment.md`](deployment.md) |
| F-3 | Function settings were hardcoded | fixed, RFC-0021 | [`deployment.md`](deployment.md) |
| F-4 | The runtime's IAM needs were documented nowhere | fixed, IAM and D-3 | README |
| F-5 | Superseded secret versions accumulated | fixed, RFC-0022 | [`secrets.md`](secrets.md) |
| F-6 | Any error looking up the function counted as "does not exist" | fixed, RFC-0021 | [`deployment.md`](deployment.md) |
| F-7 | `getClientAddress` returned the raw `X-Forwarded-For` list | fixed, RFC-0023 | [`deployment.md`](deployment.md) |
| F-8 | Signed URLs under ADC need `signBlob` on the runtime account | documented (IAM) | [`storage.md`](storage.md) |
| F-9 | `getCollection` reads a whole collection | fixed, RFC-0042 (`9b97ef12`) | [`database.md`](database.md) |
| F-10 | Directory operations are unbounded and not atomic | fixed, RFC-0027 | [`storage.md`](storage.md) |
| F-11 | The SvelteKit adapter's tests were disabled and stale | fixed, RFC-0023 and RFC-0025 | [`deployment.md`](deployment.md) |
| F-12 | Most of the storage runtime was untested | fixed, RFC-0024 | [`storage.md`](storage.md) |
| F-13 | The Firestore runtime's methods had no unit tests | fixed, RFC-0024 | [`database.md`](database.md) |
| F-14 | The SvelteKit adapter's `env.js` was dead code; `envPrefix` had no effect | fixed, RFC-0023 | [`deployment.md`](deployment.md) |
| F-15 | Most storage statements have no contract test | fixed, RFC-0025 | [`storage.md`](storage.md) |
| F-16 | The Secret Manager statements have no contract test | fixed, RFC-0025 | [`secrets.md`](secrets.md) |
| F-17 | The deploy procedure has no contract test | fixed, RFC-0025 | [`deployment.md`](deployment.md) |
| F-18 | The SvelteKit adapter has no end-to-end test | fixed, RFC-0025 | [`deployment.md`](deployment.md) |
| F-19 | SHARED-3 is only partly tested | fixed, RFC-0025 | README |
| F-20 | The Functions Framework answers 404 for `/favicon.ico` and `/robots.txt` | fixed, RFC-0027 | [`deployment.md`](deployment.md) |
| F-21 | `startAfter` is inclusive | fixed, RFC-0027 | [`storage.md`](storage.md) |
| F-22 | A directory moved to a name with `$` patterns gets wrong names | fixed, RFC-0027 | [`storage.md`](storage.md) |
| F-23 | SVELTEKIT-5 and SVELTEKIT-2 describe a `static/` directory nothing writes | fixed, RFC-0027 | [`deployment.md`](deployment.md) |
| F-29 | The client library's `deleteFiles` does not stop at the first failure | fixed, RFC-0027 | [`storage.md`](storage.md) |
| F-30 | RFC-0027's tests miss parts of their statements | fixed, RFC-0027 | README |
| F-24 | The storage tests miss parts of their statements | fixed, RFC-0027 | [`storage.md`](storage.md) |
| F-25 | The Secret Manager tests miss parts of their statements | fixed, RFC-0027 | [`secrets.md`](secrets.md) |
| F-26 | The deploy and SvelteKit adapter tests miss parts of their statements | fixed, RFC-0027 | [`deployment.md`](deployment.md) |
| F-27 | Disabling a secret version takes effect after a delay | documented | [`secrets.md`](secrets.md) |
| F-28 | DATABASE-3's reasoning assumes CMS users define collections | fixed: the reason corrected | [`database.md`](database.md) |
| F-31 | DATABASE-5 and DATABASE-7 are effectively unverified at `contract` | fixed, RFC-0042 (`c648abcb`); its contract run is pending | [`database.md`](database.md) |
| F-32 | A `200` without a usable body is read as a success | fixed, RFC-0032 | [`authentication-identity-platform.md`](authentication-identity-platform.md) |
| F-33 | The SIGNIN tests miss parts of their statements | fixed, RFC-0032 | [`authentication-identity-platform.md`](authentication-identity-platform.md) |
| F-34 | The SIGNIN tests miss parts of their statements | fixed, RFC-0062 (`4dcc3bbc`) | [`authentication-identity-platform.md`](authentication-identity-platform.md) |
| F-35 | A request path starting with `//` replaces the request URL's host | fixed, RFC-0033 | [`deployment.md`](deployment.md) |
| F-36 | An empty `X-Forwarded-For` returns the socket address | fixed, RFC-0033 | [`deployment.md`](deployment.md) |
| F-37 | STORAGE-3 is tested through `getObject` only | fixed, RFC-0033 | [`storage.md`](storage.md) |
| F-38 | Deleting a directory of more than one page never ends | fixed | [`storage.md`](storage.md) |
| F-39 | A read right after an overwrite can return the previous value | open | [`secrets.md`](secrets.md) |
| F-40 | The runtime default `nodejs22` is one CI no longer tests on | fixed, RFC-0063 (`9882f21d`) | [`deployment.md`](deployment.md) |
| F-41 | A Cloud Logging adapter writing every record as `NOTICE` passes every test | fixed, RFC-0051 | [`logging.md`](logging.md) |
| F-42 | No test signs and verifies the envelope LOGGING-3 says reads back | fixed, RFC-0051 | [`logging.md`](logging.md) |
| F-43 | One transient 503 on a media read crashes the process with `ERR_STREAM_UNABLE_TO_PIPE` | fixed, RFC-0073 | [`storage.md`](storage.md) |
| F-44 | A connection cut mid-body on `@google-cloud/storage` 7.x hangs the read stream forever | fixed, RFC-0073 | [`storage.md`](storage.md) |
| F-45 | Reads of objects over 64 KB print listener warnings on `@google-cloud/storage` 8.x | fixed, RFC-0073 | [`storage.md`](storage.md) |
| F-46 | A conditional write during an outage takes about 52 s to fail | fixed, RFC-0073 (`7708ce8c`) | [`storage.md`](storage.md) |
| F-47 | A key equality fails beside an inequality on another field | fixed, RFC-0077 (`708a6793`) | [`database.md`](database.md) |
| S-1 | Identity Platform behavior | partly run, by the contract tests | [`authentication-identity-platform.md`](authentication-identity-platform.md) |
| S-2 | A failing build fails the deploy (live) | automated, RFC-0025 | [`deployment.md`](deployment.md) |
| S-3 | Signed URLs work under the runtime identity | not run | [`storage.md`](storage.md) |
| S-4 | Version destruction and its recovery window (live) | automated, RFC-0025 | [`secrets.md`](secrets.md) |
| S-5 | `XFF_DEPTH` 1 yields the real client behind Google's front end (live) | not run (author) | [`deployment.md`](deployment.md) |
| S-6 | Falsification audit of RFC-0025's statements | run at `28107d2`; findings F-22 to F-26 | README |
| S-7 | The deployed framework serves `/favicon.ico` through the handler (live) | not run (author) | [`deployment.md`](deployment.md) |
| S-8 | Falsification audit of RFC-0027's statements | run at `63891bd`; findings F-29, F-30 | README |
| S-9 | Falsification audit of STORAGE-9 and STORAGE-11 as amended | run at `f771062`; finding F-30 | README |
| S-10 | 32 MiB per hash fits beside core on default memory (live) | not run | [`authentication-firestore.md`](authentication-firestore.md) |
| S-11 | Falsification audit of RFC-0032's statements | run at `580767a`; findings F-32, F-33 | README |
| S-12 | Falsification audit of SIGNIN-2, SIGNIN-3, SIGNIN-7 and SIGNIN-10 as amended | run at `f9f652b`; test gaps, closed by RFC-0032 | README |
| S-13 | Falsification audit of SIGNIN-1 to SIGNIN-10 | run at `9f43931`; finding F-34 | README |
| S-14 | Drift audit of the GCP documents | run at `9f43931`; findings F-35 to F-37, the rest in its report | README |
| S-15 | Review and falsification audit of SVELTEKIT-5 and SVELTEKIT-6 as changed by RFC-0033 | run 2026-10-09; gaps closed before `c357deb` | README |
| S-16 | Falsification audit of RFC-0063 (`DEP-*`, `LMB-*`) | run 2026-12-12 at `9882f21d`; gaps closed in `a3d92c4f` | [`deployment.md`](deployment.md) |
| Q-1 | Which function settings become options | answered by D-3 | [`deployment.md`](deployment.md) |
| Q-2 | Should the deploy check IAM grants? | recommendation: no | [`deployment.md`](deployment.md) |
| J-1 | Build the function | current | [`deployment.md`](deployment.md) |
| J-2 | Deploy the function | current | [`deployment.md`](deployment.md) |
| J-3 | Serve a request | current | [`deployment.md`](deployment.md) |
| D-18 | Firebase Authentication or Identity Platform (U-10) | current | [`authentication-identity-platform.md`](authentication-identity-platform.md) |
| D-19 | Names pass through unchanged (DATABASE-3) | current | [`database.md`](database.md) |
| D-20 | The whole configuration is written on every deploy (DEPLOYMENT-10) | current | [`deployment.md`](deployment.md) |
| D-21 | Only the artifact is uploaded (DEPLOYMENT-6, DEPLOYMENT-7) | current | [`deployment.md`](deployment.md) |
| D-22 | Why absence is narrow (SECRETS-4) | current | [`secrets.md`](secrets.md) |
| D-23 | Why claims are two calls (SECRETS-6) | current | [`secrets.md`](secrets.md) |
| D-24 | Versions are GCS generations (STORAGE-4, STORAGE-6) | current | [`storage.md`](storage.md) |
| D-25 | A missing generation does not fail a download (STORAGE-4) | current | [`storage.md`](storage.md) |
| D-26 | Directories are prefixes with a placeholder object (STORAGE-9, STORAGE-10) | current | [`storage.md`](storage.md) |

---
