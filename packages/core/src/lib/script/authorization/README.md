# Authorization

Access control for GenoaCMS. **This is a core module, not a cloud abstraction service**, and that
is a deliberate architectural position rather than an accident of where the files landed.

Authentication asks *"who are you?"* — a standardized question that identity platforms answer
better than an application can, so it remains a `@genoacms/contracts` service with adapters.
Authorization asks *"what may you do in this application?"*. Cloud IAM can grant "read bucket X";
it cannot express which collections or which fields a principal may reach, it would require a cloud
identity for every copywriter and translator, and a permission such as `pages:publish` has no
meaning outside GenoaCMS. So there are no adapters here; `genoa.config` declares only Tier-1 roles and
assignments in its `authorization` stanza.

---

## The shape of it

Two questions get asked of this module, and the files divide along them:

| | Question | Answered by |
| :--- | :--- | :--- |
| **Decision** | Does this principal hold this permission? | `permissions` → `grants` → `roles` / `context` → `enforce` |
| **Resolution** | What does this principal hold in the first place? | `manifests*` → `signing/` → `resolution*` |

Decision is pure and synchronous. Resolution reads storage and is where things fail closed.

```
  vocabulary   permissions.ts ─────────────┐  (no imports at all)
                     │                     │
  model        ┌─────▼─────┐               │
               │ grants.ts │               │
               └──┬─────┬──┘               │
                  │     │                  │
          ┌───────▼──┐ ┌▼──────────┐       │
          │ roles.ts │ │ context.ts│       │
          └──┬───────┘ └────┬──────┘       │
             │              │              │
  decision   │         ┌────▼──────────────▼──┐
             │         │     enforce.ts       │  ← the service layer calls this
             │         └──────────────────────┘
             │
  storage    ├──► manifestSchemas.ts ──► manifests.ts ──► manifests.server.ts
             │                                │                    │
  resolution └──► resolution.ts               │                    │
                        │                     │                    │
                        └──► resolution.server.ts ◄────────────────┘
                                 ▲       ▲
              declared.server.ts  ┘       └ ../signing  (envelope, key resolution)
                                    ▲
                              auth.server.ts (login)
```

Dependencies point **downward and inward only**. Nothing in the model layer knows that storage
exists; nothing outside `resolution.server.ts` knows that manifests are files in a bucket.

---

## Files

### Decision path — pure, no I/O

| File | Responsibility |
| :--- | :--- |
| **`permissions.ts`** | The permission vocabulary: 19 permissions across four domains, each with a `scope` (`instance` \| `bucket` \| `collection`) and a `domain`. Derives `InstancePermission` and `ResourceScopedPermission` from that table, which is what makes omitting a required resource a *compile* error. Imports nothing. |
| **`grants.ts`** | `Grant` — a permission selector paired with the resource it applies to, each axis independently wildcardable. Owns `grantSatisfies`, the single matcher. |
| **`roles.ts`** | `Role` (a name and a set of grants) and `composeGrants`, the union of several roles with exact duplicates removed. A role holding the wildcard grant is an ordinary role — not a special case in the matcher. |
| **`context.ts`** | `AuthContext` — the subject, its resolved grants, and whether that authority came from Tier-1 configuration. Threaded explicitly through service functions rather than read from ambient state, so omitting it is a type error. |
| **`enforce.ts`** | `requirePermission` (throws, returns nothing) and `hasPermission` (returns a boolean, **presentation only**), plus `PermissionDeniedError`. The entry point every service function will use. |

### Resolution path — reads storage, fails closed

| File | Responsibility |
| :--- | :--- |
| **`manifestSchemas.ts`** | JSON Schemas for `roles.json` and `users.json`. The permission enum is *derived from* `permissions.ts`, so schema and vocabulary cannot drift. Every object is closed. |
| **`manifests.ts`** | Parsing and serialization of manifest content, and the `UserRecord` type. Pure — no bucket — so the fail-closed rules are directly testable. |
| **`manifests.server.ts`** | Bucket paths, signed writes, and quarantine. Reads **raw bytes**, because a signature attests to what was written rather than to what a parser made of it. |
| **`resolution.ts`** | Pure resolution: subject + authorization data → `AuthContext`. Owns the fail-closed rules and the handling of dangling role references. |
| **`resolution.server.ts`** | Orchestration: read → verify → parse → resolve, plus quarantine-and-replace and the operational alert. |
| **`principals.ts`** | `formatHumanPrincipal`, `parsePrincipalKey` and `isValidHumanPrincipalKey`: a person is keyed `<provider>:<subject>`, split on the first colon only. |
| **`declared.server.ts`** | The Tier-1 declarations, read from `genoa.config` alone. They resolve without consulting storage, which is what makes an instance recoverable. |

### The `.server.ts` boundary

SvelteKit refuses to bundle a `.server.ts` file into client code. The split here is not cosmetic:
every file *without* the suffix is pure, unit-testable without mocking storage, and safe to import
from a Svelte component when the adaptive UI arrives. Every file *with* it touches configuration or
the bucket.

That is why `resolution.ts` and `resolution.server.ts` are two files rather than one, and why the
merged authorization data is passed into `resolveSubject` instead of being read inside it.

---

## Runtime flow

```
login (auth.server.ts)
  └─ authenticate()                    identity provider returns { subject, email }
  └─ resolvePrincipal(<provider>:<subject>)   resolution.server.ts
       ├─ Tier-1 declarations merged     storage never needed for them
       └─ stored authorization
            ├─ readRawManifest()       roles.json, users.json
            ├─ peekUnverifiedHeader()  keyId, for lookup only
            ├─ resolveVerificationKey  via the root-signed key registry
            ├─ verify()                signature over { alg, keyId, type, payload }
            ├─ parse*()                schema validation
            └─ resolveSubject()        user → roles → grants
```

**Tier-1 declarations are merged into the source before resolution**, so a principal declared in
`genoa.config` is resolved by the same code path as one stored in a manifest — the authority differs
in where it was declared, never in how it is matched. When the stored authorization cannot be read,
the source is the declarations alone, so the subjects configuration names still resolve: a recovery
path that requires the bucket to be readable is no recovery path for a bucket that is not.

There is no privileged identity. A declared administrator is an ordinary Tier-1 assignment carrying a
role with full authority, which is also why a declaration cannot be edited at runtime — the attempt
is refused when it is made.

Any verdict along that chain — not JSON, not an envelope, unknown or revoked key, bad signature,
schema-invalid — quarantines the document and replaces it, and the resolution grants nothing. There
is no branch on which a manifest that failed a check confers a permission.

---

## Current seams

**Manifests are signed, and an unsigned one is not a state that exists.** Empty signed manifests are
created on first start, so nothing ever reads a manifest without a signature. There is no setting
that tolerates one — a `manifestTrust: 'accept-unsigned'` option existed briefly and was removed,
because a setting permitting unverified authorization data is a setting that gets left enabled.

A manifest that fails verification is **quarantined** to `.genoacms/security/rejected/` and replaced
with a fresh empty signed manifest. The outcome is the same declarations-only recovery mode as
rejecting it, but a declared administrator can sign in and rebuild rather than repairing storage by hand,
and the rejected document survives as evidence.

The distinction the read path turns on is **verdict versus outage**: a failed signature, an unknown
key and a revoked key are verdicts, and the manifest is replaced. Storage or the key registry being
*unreachable* propagates instead — replacing on a transient failure would destroy authorization data
merely because it could not be read.

**Grants are resolved per request.** The access token carries `{ sub, email, provider }`; the hook
resolves `<provider>:<sub>` through a cache whose window is the signed policy's `grantCacheSeconds`.
A token without `provider` fails verification, so session renewal mints one from the session family.

**`genoacms.users.v1` is not read.** A stored v1 manifest is refused without quarantining: resolution
falls back to the Tier-1 declarations and administration answers `manifest/needs-migration`.

## Not here yet

| | Lands with |
| :--- | :--- |
| `sessions.json` and refresh-token records | the session model, which defines their shape |
| `requirePermission` calls in service functions | service-layer enforcement |
| Field-level masking | declared against collection schemas, not as permissions |

---

## Tests

| File | Covers |
| :--- | :--- |
| `permissions.test.ts` | the table is complete, partitioned by domain, and rejects inherited object properties as permissions |
| `enforce.test.ts` | the matcher, both wildcard axes, and the two ways it could silently over-grant |
| `manifests.test.ts` | schema rejection, whole-manifest failure, unsafe keys, round-tripping |
| `resolution.test.ts` | fail-closed behavior, declarations-only recovery, dangling roles, provider-scoped principals |

Security-critical guards in this module are **mutation-tested**: break the guard, confirm the suite
fails, restore. A denial test passes just as happily against code that denies *everything*, so the
allow direction is asserted alongside every deny.
