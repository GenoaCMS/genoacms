---
type: background
---

# GCP secrets: Secret Manager: background

Why [`secrets.md`](secrets.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-4

**`setSecret` destroys the versions it supersedes, with a recovery window (F-5).** SECRETS-7 to
SECRETS-10.
*Why:* the contract never consults history, so old versions serve nobody and only cost money and
exposure. The recovery window keeps the one real use of history, undoing a bad rotation by hand,
without GenoaCMS depending on it. A failed cleanup is retried by the next overwrite, because SECRETS-8
destroys every lower enabled version, not only the previous one.
*Cost:* two more permissions for the runtime identity (README, IAM), one of them destructive
(`versions.destroy`), and one extra list call per overwrite. Destruction is irreversible after the
window, so a bad rotation unnoticed for more than 7 days cannot be rolled back from the store, and 7
days is a guess, not an option. A persistent permission gap shows only as warnings while versions keep
accumulating. Secrets created outside GenoaCMS keep whatever destroy TTL the operator gave them. The
cleanup depends on Secret Manager's version resource names and its `state:ENABLED` filter syntax; a
change in either breaks SECRETS-8, which SECRETS-9 then reports as warnings.

### D-22

**Why absence is narrow (SECRETS-4).** `getSecret` reports `undefined` only for a secret that does not
exist. A caller reads absence as "not configured yet" and generates a replacement, so a disabled key
reported as absent would quietly become a *new* key rather than an error.

### D-23

**Why claims are two calls (SECRETS-6).** `createSecret` is the atomic primitive: the name is unique, so
exactly one concurrent caller creates it. Writing the value is a second call, so a crash in between
leaves a name with no value, and the caller polls instead of reading that as absence.

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-5 | *History.* Superseded versions accumulated: every retired root seed stayed readable and billed, and the registry sequence gained one version per key issuance, indefinitely. | fixed by D-4, RFC-0022 |
| F-16 | *History.* **The Secret Manager statements have no contract test** (SECRETS-3 to SECRETS-11). Their level includes `contract`; S-4 checks SECRETS-7 to SECRETS-9 once, by hand. Until they exist, the results checker fails on every push to `main`, which is therefore not releasable (author, 2026-09-28: the level is kept, not lowered). | fixed, RFC-0025 |
| F-25 | **The Secret Manager tests miss parts of their statements** (S-6). Tests pass when: an empty payload reads as `undefined` (SECRETS-3); a failure is rethrown as a new error without its gRPC code, although SECRETS-4 says unchanged; a non-`NOT_FOUND` error of the existence check, or any `createSecret` error, is swallowed (SECRETS-5); a claim returns `false` for any error (SECRETS-6); a version numbered `0` is accepted (SECRETS-8). SECRETS-8 also said "sequentially", which no user can observe; the word went. | fixed, RFC-0027 |

## Verification

- Unit tests, with the SDK mocked, cover the statements marked with a test below.
- **S-4, automated by RFC-0025:** the contract test carrying SECRETS-8 checks it on every push to `main`; it first passed on 2026-09-30, in production's project (U-6). The check: three `setSecret` calls on one new key leave one enabled version and two disabled versions scheduled for destruction, and `getSecret` returns the third value. It verifies SECRETS-7 to SECRETS-9 against the real service.

## History

*History.* Secret Manager support was added on 2026-08-16 as a `cloudabstraction` secrets service,
then given atomic claims for the root trust anchor. RFC-0007 (2026-09-27) moved the same bodies into
the runtime. RFC-0022 (2026-09-28) added the destroy TTL and the cleanup.
