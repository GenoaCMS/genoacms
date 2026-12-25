---
type: background
---

# AWS adapter architecture: background

Why [`README.md`](README.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-1

**The AWS adapter matches the GCP adapter where the contract is silent.** Directory
placeholders, listing shapes, error propagation and the messages of GenoaCMS's own errors are the
GCP adapter's. Where AWS differs in a way core can see (a missing object, the order of a
collection), the statement says so.
*Why:* core is written and tested against one behavior. Two adapters that differ where the contract
is silent make core's behavior depend on the platform, and only one of them is exercised in practice.
*Cost:* the AWS adapter inherits the GCP adapter's choices, including ones S3 would allow to be
simpler, such as the `.folderPlaceholder` object instead of S3's usual `name/` convention.

### D-2

**SDK errors propagate unchanged.** No method replaces an AWS SDK error with a message of its
own. GenoaCMS's own errors (`PreconditionFailedError`, `bucket-unregistered`, `database/…`,
`deploy/…`) are raised only where a statement names them.
*Why:* F-3. A replaced error loses the service's code and the request ID an operator needs.
*Cost:* core and operators see AWS's error names (`NoSuchKey`, `ResourceNotFoundException`), which
differ from Google's.

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-1 | 2026-09-30: GenoaCMS runs on AWS as **one Lambda function** serving adapter-node's server through the **Lambda Web Adapter**, reached by a **function URL**. API Gateway and `aws-serverless-express` are dropped. | [`deployment.md`](deployment.md) D-4 |
| U-2 | 2026-09-30: **one DynamoDB table per collection**, prepared by the operator with its key. Collections are never created at runtime: they are defined in the config or by the operator (`.genoacms/collections`), never by a CMS user. | [`database.md`](database.md) |
| U-3 | 2026-09-30: a secrets provider on **Secrets Manager**. | [`secrets.md`](secrets.md) |
| U-4 | 2026-09-30: every runtime statement is verified at `unit` and `contract`. The contract tests run against the author's AWS account: locally with a scoped IAM user (`genoacms-contract`), and in CI through GitHub's OIDC provider and a role, never an access key. The root user is never used. | Verification |
| U-5 | 2026-10-01: a secret **scheduled for deletion is absent**: reading it resolves `undefined` and deleting it again `false`, and a delete does not wait for Secrets Manager to finish (F-24). It replaced the same day's decision to wait in the delete, once the delete was seen to take up to 30 seconds (S-6). | [`secrets.md`](secrets.md) D-6 |
| U-6 | 2026-10-01: the client address is taken from **`http.sourceIp` of the request context** through a small staged entry, not from `X-Forwarded-For`, which a function URL passes through unchanged (F-25). | [`deployment.md`](deployment.md) D-7 |
| U-7 | 2026-10-30: on SvelteKit 3, which adapter-node 6 requires, the `origin` option is fixed at build time as SvelteKit's `paths.origin`, as on every target ([`build.md`](../build.md) BUILD.U-16). | [`deployment.md`](deployment.md) D-8 |
| U-8 | 2026-12-12: raise the default AWS Lambda runtime from `nodejs22.x` to `nodejs24.x` ahead of Node 22 EOL (2027-04-30), and expose `runtime` as an optional deployment setting matching GCP (`deployment.md` F-29). | [`deployment.md`](deployment.md) D-12, DEPLOYMENT-2, DEPLOYMENT-3, DEPLOYMENT-9, RFC-0063 |

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-3 | **SDK errors are replaced by messages of the adapter's own** (D-2): `upload-failed`, `delete-failed`, `listing-failed`, `directory-creation-failed`, `document-creation-failed`, `collection-fetching-failed`, `document-fetching-failed`, `document-updating-failed`, `document-deletion-failed`, `unsupported-type`. The cause, its code and its request ID are lost, and a missing table reads the same as a denied permission. | fixed, RFC-0026 |
| F-19 | **No test carries a statement ID, and the package publishes its tests.** The unit tests exist (descriptors, storage basics, one DynamoDB round trip, staging, the deploy procedure) but name no statement, so every statement here is unverified. The package has no `files` field and no build, so `src/**/*.test.js` is published. | fixed, RFC-0026 |
| F-23 | **The RFC-0026 tests miss parts of their statements** (S-5). Tests pass when, among others: a directory move skips placeholders or the object named exactly `name` (STORAGE-11); `setSecret` goes on after an error other than the ones SECRETS-4 names, or swallows the last put's error (SECRETS-4); a failed claim writes anyway (SECRETS-5); `deleteSecret` or `deleteDocument` swallows errors (SECRETS-6, DATABASE-7); the URL and permission steps swallow errors other than `ResourceConflictException` (DEPLOYMENT-9); `memory`, `timeoutSeconds`, `functionName` or `artifactBucket` are ignored (DEPLOYMENT-2); the role, name and origin patterns are loosened (DEPLOYMENT-3); the zip drops dotfiles or uses another level (DEPLOYMENT-6); the database and secrets clients ignore region or credentials (SHARED-4); a listing normalizes `name` (STORAGE-8); a directory is read before its placeholder is written (STORAGE-9). S-5 lists every surviving mutation. | fixed, RFC-0026 |
| F-26 | **The amendment's tests miss parts of DEPLOYMENT-15 and SECRETS-3** (S-7). They pass when the entry falls back to `X-Forwarded-For` without a usable context, takes the first copy of a repeated context, refuses an empty `sourceIp`, or reads the address from a property other than `http`; and when SECRETS-3 counts only a past `DeletedDate` as scheduled. | fixed, RFC-0026 |

## Verification

- **The contract tests (U-4)** will run against the author's account, confined to names unique to each run and removed after it, as the GCP ones are (`adapter-gcp/README.md` GCP.U-6): objects under `genoacms-contract/<runId>/` in a test bucket, a table and secrets named for the run, and a function `genoacms-contract-<runId>`.
- **S-5, falsification audit of RFC-0026's statements (WORKFLOW §6.3), at `34ef76f`, 2026-09-30.** An agent that wrote neither the code nor the tests (Sonnet 5) made about 270 mutations of the code while the unit and integration tests ran; it reasoned about the contract tests without running them. SHARED-3, STORAGE-1, STORAGE-4, DATABASE-1, DATABASE-5, DATABASE-6, SECRETS-1, DEPLOYMENT-4, DEPLOYMENT-5 and DEPLOYMENT-10 held. The counterexamples are F-20 to F-22 (defects) and F-23 (tests that miss parts of their statements). Clauses nothing can observe: DATABASE-5's order, and STORAGE-5's expiry with the role's session.
- **S-7, falsification audit of the statements RFC-0026's amendment changed (SECRETS-3, SECRETS-6, DEPLOYMENT-4, DEPLOYMENT-10, DEPLOYMENT-15), at `e307fcc`, 2026-10-01.** An agent that wrote neither the code nor the tests made 35 mutations; 29 failed a test. The 6 that passed are F-26, except one: binding the entry to `127.0.0.1` violated the clause "on all interfaces", which the Web Adapter, connecting over loopback, does not observe, so the clause was removed. It found no defect, and three readings the statements left open: a `DescribeSecret` error in SECRETS-6, a repeated context header and the consequence of a missing context in DEPLOYMENT-15; the statements and D-7 now settle them.
- **S-9, drift audit of every document here against `packages/adapter-aws`, at `9f43931`, 2026-10-08.** Read-only. The unit and integration tests were run; the contract tests were read, not run. It reports D1 to D11 and T1 to T7 in `docs-audit/drift-adapter-aws.md`, recorded only there, by the author's choice (2026-10-09), until a later RFC takes them up. F-1 to F-27 still hold.
- The opt-in conformance suite (`GENOACMS_TEST_AWS=1`, with `GENOACMS_TEST_AWS_REGION`, `GENOACMS_TEST_AWS_BUCKET`, `GENOACMS_TEST_AWS_TABLE`) runs `@genoacms/conformance`'s storage and database cases against real AWS. It has never run in CI.

## History

*History.* In brief, oldest first:

- **2023-10 to 2024-06** (`0.1` to `0.6.2`): the adapter implemented `@genoacms/cloudabstraction` services on S3 and DynamoDB, as module-level singletons that read the whole config (`configuration.md` CONFIG.F-5). The deploy created a Lambda function behind an API Gateway REST API through `aws-serverless-express`.
- **2026-08**: the config shape it read no longer existed, so it could not run (`configuration.md` CONFIG.F-14).
- **2026-09-27** (RFC-0007, RFC-0014): ported to descriptors and runtimes and to the artifact deploy, keeping every method body. The port made it load again. It has not been deployed since.
- **2026-10-01** (RFC-0026): TypeScript, built to `dist/`; every service brought to the Specification, a Secrets Manager provider added, the deploy rebuilt on the Lambda Web Adapter and a function URL, and tests at `unit`, `integration` and `contract` against a real account (F-1 to F-26).

---

## Register

Every `W` ID, where it lives, and its state.

| ID | Summary | State | Document |
| :-- | :-- | :-- | :-- |
| U-1 | One Lambda function, Lambda Web Adapter, function URL | decided | [`deployment.md`](deployment.md) |
| U-2 | One table per collection, prepared by the operator | decided | [`database.md`](database.md) |
| U-3 | Secrets on Secrets Manager | decided | [`secrets.md`](secrets.md) |
| U-4 | `unit` and `contract` levels; scoped IAM user locally, OIDC role in CI | decided | README |
| U-5 | A secret scheduled for deletion is absent | decided | [`secrets.md`](secrets.md) |
| U-6 | The client address from the request context | decided | [`deployment.md`](deployment.md) |
| U-7 | SvelteKit 3: `origin` at build time | decided | [`deployment.md`](deployment.md) |
| U-8 | Raise default Lambda runtime to `nodejs24.x` and expose optional `runtime` setting | decided, RFC-0063 | [`deployment.md`](deployment.md) |
| D-1 | Match the GCP adapter where the contract is silent | current, RFC-0026 | README |
| D-2 | SDK errors propagate unchanged | current, RFC-0026 | README |
| D-3 | Only string keys | current, RFC-0026 | [`database.md`](database.md) |
| D-4 | Lambda behind the Lambda Web Adapter and a function URL | current, RFC-0026 | [`deployment.md`](deployment.md) |
| D-5 | Secrets are deleted without a recovery window | current, RFC-0026 | [`secrets.md`](secrets.md) |
| D-6 | A secret scheduled for deletion is absent | current, RFC-0026 | [`secrets.md`](secrets.md) |
| D-7 | The client address comes from the request context | current, RFC-0026 | [`deployment.md`](deployment.md) |
| D-8 | The origin from headers unless set; set at build time | current, RFC-0043 | [`deployment.md`](deployment.md) |
| D-9 | One log stream per process | current, RFC-0051 | [`logging.md`](logging.md) |
| D-10 | `retentionDays` applied only to a log group that has none | current, RFC-0051 | [`logging.md`](logging.md) |
| D-11 | An event CloudWatch accepts but discards is a failure | current, RFC-0051 | [`logging.md`](logging.md) |
| D-12 | Lambda runtime defaults to `nodejs24.x` and is configurable via `runtime` | current, RFC-0063 | [`deployment.md`](deployment.md) |
| F-1 | Three storage methods of the contract are missing | fixed, RFC-0026 | [`storage.md`](storage.md) |
| F-2 | `getObject` swallows every error | fixed, RFC-0026 | [`storage.md`](storage.md) |
| F-3 | SDK errors are replaced by the adapter's own messages | fixed, RFC-0026 | README |
| F-4 | Listings differ from the contract's shape | fixed, RFC-0026 | [`storage.md`](storage.md) |
| F-5 | Directories are `name/` objects, created after a full read | fixed, RFC-0026 | [`storage.md`](storage.md) |
| F-6 | Three storage methods skip the bucket check | fixed, RFC-0026 | [`storage.md`](storage.md) |
| F-7 | `ifAbsent` and `ifVersion` together send both conditions | fixed, RFC-0026 | [`storage.md`](storage.md) |
| F-8 | `getCollection` reads only the first page | fixed, RFC-0026 | [`database.md`](database.md) |
| F-9 | `getDocument` of a missing document throws | fixed, RFC-0026 | [`database.md`](database.md) |
| F-10 | `updateDocument` replaces the item, and creates missing ones | fixed, RFC-0026 | [`database.md`](database.md) |
| F-11 | `createDocument` can overwrite a document | fixed, RFC-0026 | [`database.md`](database.md) |
| F-12 | Snapshots disagree on the key attribute | fixed, RFC-0026 | [`database.md`](database.md) |
| F-13 | Numeric keys and non-JSON numbers fail late | fixed, RFC-0026 | [`database.md`](database.md) |
| F-14 | No secrets provider | fixed, RFC-0026 | [`secrets.md`](secrets.md) |
| F-15 | The API Gateway wiring cannot serve the app | fixed, RFC-0026 | [`deployment.md`](deployment.md) |
| F-16 | The deploy neither waits nor updates the configuration | fixed, RFC-0026 | [`deployment.md`](deployment.md) |
| F-17 | Retired runtime and wrapper; no URL printed; one archive key | fixed, RFC-0026 | [`deployment.md`](deployment.md) |
| F-18 | Dependencies are installed for the operator's platform | fixed, RFC-0026 | [`deployment.md`](deployment.md) |
| F-19 | No test carries a statement ID; tests are published | fixed, RFC-0026 | README |
| F-20 | Empty and non-string deploy options passed validation | fixed, RFC-0026 | [`deployment.md`](deployment.md) |
| F-21 | An empty update succeeded on a missing document | fixed, RFC-0026 | [`database.md`](database.md) |
| F-22 | A key field with an unsupported value failed a create | fixed, RFC-0026 | [`database.md`](database.md) |
| F-23 | The RFC-0026 tests miss parts of their statements | fixed, RFC-0026 | README |
| F-24 | A deleted secret is not gone at once; deleting a missing one succeeds | fixed, RFC-0026 | [`secrets.md`](secrets.md) |
| F-25 | The client address can be forged behind a function URL | fixed, RFC-0026 | [`deployment.md`](deployment.md) |
| F-26 | The amendment's tests miss parts of DEPLOYMENT-15 and SECRETS-3 | fixed, RFC-0026 | README |
| F-27 | Deleting a secret just deleted can resolve `true` | fixed, RFC-0029 | [`secrets.md`](secrets.md) |
| F-28 | A secret just force-deleted can fail to read | open | [`secrets.md`](secrets.md) |
| F-29 | Every function is created on `nodejs22.x`, which CI no longer tests on | fixed, RFC-0063 (`9882f21d`) | [`deployment.md`](deployment.md) |
| F-30 | Retention set after the stream, or a failed `PutRetentionPolicy` ignored, passes every test | fixed, RFC-0051 | [`logging.md`](logging.md) |
| F-31 | No test signs and verifies the envelope LOGGING-2 says parses back | fixed, RFC-0051 | [`logging.md`](logging.md) |
| S-1 | The Lambda Web Adapter layer's ARN and version | automated, RFC-0026 | [`deployment.md`](deployment.md) |
| S-2 | What reaches adapter-node through a function URL | automated, RFC-0026; finding F-25 | [`deployment.md`](deployment.md) |
| S-3 | The permissions a public function URL needs | automated, RFC-0026 | [`deployment.md`](deployment.md) |
| S-4 | Secrets Manager's version limit under frequent overwrites | not run | [`secrets.md`](secrets.md) |
| S-5 | Falsification audit of RFC-0026's statements | run at `34ef76f`; findings F-20 to F-23 | README |
| S-7 | Falsification audit of RFC-0026's amended statements | run at `e307fcc`; finding F-26 | README |
| S-6 | How a forced secret delete completes | run 2026-10-01; finding F-24 | [`secrets.md`](secrets.md) |
| S-8 | Whether a forced delete can be read as live again | run 2026-10-02; finding F-27 | [`secrets.md`](secrets.md) |
| S-9 | Drift audit of the AWS documents | run at `9f43931`; findings in its report | README |
| D-13 | A table per collection, prepared by the operator (U-2; DATABASE-2) | current | [`database.md`](database.md) |
| D-14 | Reads are strongly consistent (DATABASE-5, DATABASE-6) | current | [`database.md`](database.md) |
| D-15 | Documents are plain JSON (DATABASE-3) | current | [`database.md`](database.md) |
| D-16 | Dependencies are installed for Lambda's platform (F-18; DEPLOYMENT-5) | current | [`deployment.md`](deployment.md) |
| D-17 | The whole configuration is written on every deploy (DEPLOYMENT-11) | current | [`deployment.md`](deployment.md) |
| D-18 | A GenoaCMS key is a secret of the same name (SECRETS-2) | current | [`secrets.md`](secrets.md) |
| D-19 | A claim is one call (SECRETS-5) | current | [`secrets.md`](secrets.md) |
| D-20 | Superseded values are left to Secrets Manager (SECRETS-4) | current | [`secrets.md`](secrets.md) |
| D-21 | Versions are ETags (STORAGE-3, STORAGE-6) | current | [`storage.md`](storage.md) |
| D-22 | Directories are prefixes with a placeholder object, as on GCP (D-1; STORAGE-8, STORAGE-9) | current | [`storage.md`](storage.md) |
| D-23 | A move is a copy and a delete (STORAGE-7, STORAGE-11) | current | [`storage.md`](storage.md) |

---
