---
type: architecture-index
title: GCP adapter architecture
namespace: GCP
codes: [SHARED]
verified: 7708ce8c
---

# GCP adapter architecture

## Overview

Everything GenoaCMS runs on Google Cloud: storage, database, secrets, deployment, authentication, the
runtime and operator identities, and IAM. RFCs for `@genoacms/adapter-gcp` and
`@genoacms/sveltekit-adapter-cloud-run-functions` are derived from these documents. They follow the
Spec Workflow ([`docs/WORKFLOW.md`](../../WORKFLOW.md)). The ID prefix is `G`.

**Test references** name test files by path from the repository root, and each test carries the IDs of
the statements it checks in its title (`WORKFLOW.md` §6.2). `packages/adapter-gcp/test/conformance.test.ts`
runs `@genoacms/conformance` against real GCP, only with `GENOACMS_TEST_GCP=1`.

**Relation to the platform documents.** They define what this package implements: descriptors,
runtimes and bare-specifier loading ([`contracts/adapter-model.md`](../contracts/adapter-model.md)
D2, D4), the service contracts ([`contracts/`](../contracts/README.md)), the host
([`host.md`](../host.md) HOST.D-3), secret references ([`secrets.md`](../secrets.md) SECRETS.D-5), and the artifact
and deployment targets ([`build.md`](../build.md) BUILD.D-6, BUILD.D-9). They stay authoritative for all of that.
These documents cover only what is specific to GCP. If they disagree on the adapter model or a
contract, those documents win. If they disagree on a GCP detail, these documents win, and the other
is corrected to point here.

```mermaid
flowchart LR
  core[GenoaCMS core] -->|service contracts| storage & database & secrets & idp & fauth & logging
  operator[Operator] -->|genoa deploy gcp| deploy
  subgraph gcp ["@genoacms/adapter-gcp"]
    storage[Cloud Storage]
    database[Firestore]
    secrets[Secret Manager]
    idp[Identity Platform]
    fauth[Firestore identity store]
    logging[Cloud Logging]
    deploy[Deploy procedure]
  end
  adapter["SvelteKit adapter for Cloud Run functions"]
  fauth --> database
  deploy -->|stages the build of| adapter
  deploy --> fn[Cloud Run function]
  click storage "storage.md"
  click database "database.md"
  click secrets "secrets.md"
  click idp "authentication-identity-platform.md"
  click fauth "authentication-firestore.md"
  click logging "logging.md"
  click deploy "deployment.md"
  click adapter "deployment.md"
```

### Documents

| Document | Codes | Covers |
| :-- | :-- | :-- |
| this README | SHARED | the package, the identities, IAM, history, the register of every `G` ID |
| [`storage.md`](storage.md) | STORAGE | Cloud Storage |
| [`database.md`](database.md) | DATABASE | Firestore |
| [`secrets.md`](secrets.md) | SECRETS | Secret Manager |
| [`deployment.md`](deployment.md) | DEPLOYMENT, SVELTEKIT | Cloud Run functions, the deploy procedure, the SvelteKit adapter |
| [`authentication-identity-platform.md`](authentication-identity-platform.md) | SIGNIN | Identity Platform |
| [`authentication-firestore.md`](authentication-firestore.md) | FIRESTORE | the Firestore identity store |
| [`logging.md`](logging.md) | LOGGING | Cloud Logging |

### The package

`@genoacms/adapter-gcp` implements four GenoaCMS services on Google Cloud, plus authentication, planned as two adapters, and logging. Each is a
descriptor, which the build loads and which imports no SDK, and a runtime, which the host constructs
per provider (`contracts/adapter-model.md` CONTRACT.D-16, `host.md` HOST.D-3).

| Export | Google service | Document |
| :-- | :-- | :-- |
| `./storage`, `./storage/runtime` | Cloud Storage | [`storage.md`](storage.md) |
| `./database`, `./database/runtime` | Firestore (native mode) | [`database.md`](database.md) |
| `./secrets`, `./secrets/runtime` | Secret Manager | [`secrets.md`](secrets.md) |
| `./deployment` (descriptor and procedure; no runtime) | Cloud Run functions (2nd gen) | [`deployment.md`](deployment.md) |
| `./authentication/identity-platform`, `./authentication/identity-platform/runtime` | Identity Platform | [`authentication-identity-platform.md`](authentication-identity-platform.md) |
| **New** `./authentication/firestore`, `./authentication/firestore/runtime` | Firestore (native mode), its own database | [`authentication-firestore.md`](authentication-firestore.md) |
| `./logging`, `./logging/runtime` | Cloud Logging | [`logging.md`](logging.md) |

What every service shares is specified once, in SHARED-1 to SHARED-4 at the end of this README.

Each construction owns its client and credential, so two providers on this adapter (for example two
GCP projects) never share either.

`@genoacms/sveltekit-adapter-cloud-run-functions` is part of the GCP stack but a separate package.
It is a dependency of `adapter-gcp`, loaded through the deployment descriptor (`configuration.md`
S-5), and is described in [`deployment.md`](deployment.md).

---

### Identities (U-2)

Two identities act for an instance. GenoaCMS creates neither.

- **The runtime identity** is the service account the function runs as. Every runtime client omits `credentials` in production and uses ADC, so no credential ships with the build (`configuration.md` goal 5). The `gcp` target's `serviceAccount` option names it (D-3). Without it, the function runs as the project's default compute service account.
- **The operator identity** is whoever runs `genoa deploy`: the `gcp` target's `credentials` (a key, resolved on the operator's machine and never embedded in the build) or the operator's own ADC.

`credentials` on runtime descriptors exists for running outside GCP, for example core's development
config, which uses an inline key file (`configuration.md` CONFIG.U-7).

---

### IAM

What each identity needs. **This section is the fix for F-4:** until now these needs were written
nowhere, and the broad default compute service account hid them.

| Identity | Needs | On | Why |
| :-- | :-- | :-- | :-- |
| Runtime | read, create, overwrite, list, delete and move objects | every configured bucket | [`storage.md`](storage.md) |
| Runtime | `iam.serviceAccounts.signBlob` on **itself** | the runtime service account | signed URLs under ADC (F-8, verify with S-3) |
| Runtime | read and write documents | the configured Firestore database | [`database.md`](database.md) |
| Runtime | get and create secrets, add and access versions | the project's Secret Manager | core creates its signing seeds on first start ([`secrets.md`](secrets.md)) |
| Runtime | list and destroy secret versions | the project's Secret Manager | superseded versions are destroyed (D-4). Without it, overwrites warn and versions accumulate. |
| Runtime | sign users in and look them up (D-2): an IAM grant, or an API key for signing in (S-1a, S-1f) | Identity Platform | [`authentication-identity-platform.md`](authentication-identity-platform.md) |
| Runtime | **New** (D-9): read and write documents | the identity database (D-10) | [`authentication-firestore.md`](authentication-firestore.md) |
| Runtime | D-12: `logging.logEntries.create`, `roles/logging.logWriter` | the project | logging ([`logging.md`](logging.md)); nothing more, so the runtime cannot delete or reroute entries |
| Operator | create, get and update functions; generate upload URLs; wait on operations | the project and region | [`deployment.md`](deployment.md) |
| Operator | act as the runtime service account (`iam.serviceAccounts.actAs`) | the runtime service account | a function can only be deployed to run as an account its deployer may use |
| Operator | get and set IAM policy on the Cloud Run service (`run.services.getIamPolicy`, `run.services.setIamPolicy`) | the deployed function's Cloud Run service | granting `roles/run.invoker` to `allUsers` when `allowUnauthenticated` is true (default; U-15, DEPLOYMENT-15) |

Predefined roles that cover these, as a starting point for operators:

| Identity | Roles |
| :-- | :-- |
| Runtime | `roles/storage.objectAdmin` on each bucket; `roles/datastore.user`; `roles/secretmanager.admin` (narrower: a custom role with `secretmanager.secrets.get`, `.create`, `secretmanager.versions.add`, `.access`, `.list`, `.destroy`); `roles/iam.serviceAccountTokenCreator` on itself; with Identity Platform, `roles/firebaseauth.viewer` (S-1a and S-1f decide whether it suffices) |
| Operator | `roles/cloudfunctions.developer`; `roles/iam.serviceAccountUser` on the runtime service account; `roles/run.admin` (or a custom role with `run.services.getIamPolicy` and `run.services.setIamPolicy`) when `allowUnauthenticated` is enabled (default) |

A missing runtime grant fails loudly at runtime: storage reports unreachable storage, and the
bootstrap reports the secret it could not read or create. `genoa deploy` does not check grants (Q-2).

---

### Open findings

None.

## Specification

### Shared (`src/shared/serviceAccount.ts`)

#### GCP.SHARED-1 · Service-account shape

`ServiceAccount` has the fields of a Google key file the client libraries read: `type`, `project_id`, `private_key_id`, `private_key`, `client_email`, `client_id`, and optionally `auth_uri`, `token_uri`, `auth_provider_x509_cert_url`, `client_x509_cert_url`, `universe_domain`. It is passed to the client libraries unchanged.

- Test: `packages/adapter-gcp/src/shared/serviceAccount.test-d.ts` (unverified: that it is passed to the client libraries unchanged, which SHARED-4's tests check)
- Level: unit

#### GCP.SHARED-2 · Unknown options are refused

Every descriptor refuses option keys outside its list, one reason per key: `unknown option '<key>'`.

- Test: `packages/adapter-gcp/src/storage/descriptor.test.ts`, `packages/adapter-gcp/src/database/descriptor.test.ts`, `packages/adapter-gcp/src/secrets/descriptor.test.ts`, `packages/adapter-gcp/src/deployment/descriptor.test.ts`
- Level: unit

#### GCP.SHARED-3 · Required string options

A required string option that is missing, not a string or empty yields `<key> is required and must be a non-empty string`. `projectId` is required by every descriptor.

- Test: `packages/adapter-gcp/src/storage/descriptor.test.ts`, `packages/adapter-gcp/src/database/descriptor.test.ts`, `packages/adapter-gcp/src/secrets/descriptor.test.ts`, `packages/adapter-gcp/src/deployment/descriptor.test.ts`
- Level: unit

#### GCP.SHARED-4 · One client per provider, ADC by default

Each provider construction creates its own client with its own credential; storage creates two (`storage.md` STORAGE-2). Two providers on one GCP service share neither, so two GCP projects can be served at once. `credentials` is optional on every descriptor, decoded as JSON, and passed to each client only when given. Otherwise the client uses ADC (U-2).

- Test: `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-gcp/src/database/runtime.test.ts`, `packages/adapter-gcp/src/secrets/runtime.test.ts`
- Level: unit

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-6 | Every current runtime statement has a unit test | DATABASE-3, DATABASE-4, DATABASE-5, DATABASE-6, DATABASE-7, DEPLOYMENT-13, SECRETS-3, SECRETS-5, SECRETS-10, SECRETS-11, STORAGE-4, STORAGE-5, STORAGE-6, STORAGE-7, STORAGE-8, STORAGE-9, STORAGE-10, STORAGE-11, STORAGE-12 | [why](README.background.md#d-6) |
