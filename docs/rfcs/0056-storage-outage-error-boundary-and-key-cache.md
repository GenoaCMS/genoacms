---
type: rfc
number: 56
title: Storage outage vs. absence, 403 error boundary, and unified signing cache
status: auditing
commits: [08a98222, 8f3747a9]
depends: []
architecture: [architecture/authorization.md, architecture/signing.md, architecture/components/README.md, architecture/collections.md]
changes: [ACCESS.MANIFEST-2 compatible, ACCESS.MANIFEST-3 compatible, ACCESS.DECLARATION-3 compatible, ACCESS.RESOLUTION-4 compatible, ACCESS.GRANT-5 compatible, SIGNING.REGISTRY-3 compatible, SIGNING.VERIFY-1 compatible, SIGNING.POLICY-2 compatible, SIGNING.POLICY-3 compatible, COMPONENTS.CATALOG-7 compatible, COMPONENTS.CATALOG-9 compatible, COMPONENTS.PUBLICATION-2 compatible, COMPONENTS.PUBLICATION-5 compatible, COMPONENTS.PUBLICATION-6 breaking, COMPONENTS.COMPOSITION-3 compatible, COLLECTIONS.CATALOG-7 compatible]
commit-subject: "fix(core): distinguish storage outages from absence, map denials to 403, and unify signing cache (RFC-0056)"
---

# RFC-0056: Storage outage vs. absence, 403 error boundary, and unified signing cache

## Summary

Closes 12 open findings in `@genoacms/core` (`ACCESS.F-3`, `ACCESS.F-4`, `ACCESS.F-6`, `SIGNING.F-7` (`test.ts`), `SIGNING.F-9`, `SIGNING.F-13`,
`COMPONENTS.F-12`, `COMPONENTS.F-14`, `COMPONENTS.F-15`, `COMPONENTS.F-27`, `COLLECTIONS.F-27`, `COLLECTIONS.F-28`) across four shared root causes:

1. **Distinguish storage outages from absence (`ACCESS.F-3`, `ACCESS.F-4`, `SIGNING.F-13`, `COMPONENTS.F-12`, `COMPONENTS.F-15`).**
   - Authorization manifests (`resolution.server.ts`), stored agents (`agents/manifest.server.ts`),
     and the key registry (`registry.server.ts`) treat only `isNotFound(error)` as absent; any
     other storage error propagates without creating empty manifests or minting orphaned keys.
   - Outage fallback to Tier-1 declarations happens in `resolvePrincipal` (narrowed to read outages,
     never swallowing `security/invalid-declarations`), NOT in `loadAuthorizationSource`, so
     `bootstrap.server.ts` still logs `ACCESS.MANIFEST-4` `[genoacms:bootstrap]` errors and agent administration
     never acts on partial roles. Outage resolutions carry `outage: true` on `Resolution` and are
     never cached by `GrantCache`.
   - `accessPolicy()` (`policy.server.ts`) also falls back to `STRICTEST_ACCESS` (with a console
     warning) on a storage or secret-store outage, so `login()` (`issueAccessToken`) and
     `grants.server.ts` still admit declared administrators during an outage (`ACCESS.F-3`).
   - Component headers (`componentHeader/io.server.ts`) and publication pointers
     (`publication/io.server.ts`) treat `isNotFound(error)` OR JSON/flatted parse errors
     (`SyntaxError`) as absent/invalid (`COMPONENTS.CATALOG-4`, `COMPONENTS.CATALOG-7`, `COMPONENTS.PUBLICATION-5`), while propagating real storage
     outages (`COMPONENTS.F-12`). `requirePrebuilt` (`componentHeader/user.server.ts`) throws
     `NoSuchComponentError` when the component does not exist (`COMPONENTS.F-15`).
2. **Permission denials answer 403 everywhere (`ACCESS.F-6`, `COMPONENTS.F-14`).**
   - In `hooks.server.ts`, `handleError` returns `{ status: 403, message: 'Forbidden' }` on
     `caught.kind === 'unknown' && caught.error instanceof PermissionDeniedError` without calling
     `logServerError`, recording `ACTIVITY.RECORD-4` once (note: because SvelteKit 3.1 discards async
     `handleError` return values during SSR rendering when `experimental.async` is off, `handleError`
     kicks off `recordIfDenied` and returns the 403 object cleanly for loads/remote functions, while
     non-enhanced form actions use a shared `refusingPermissionDenied` helper returning `fail(403,
     { reason: 'permission-denied' })` or `error(403, 'Forbidden')`).
   - Remove the duplicate `recordIfDenied` calls in `publish.remote.ts` and
     `[pageName]/+layout.server.ts` so rethrown `PermissionDeniedError` is recorded exactly once by
     `handleError` (`ACTIVITY.RECORD-4`, `COMPONENTS.F-14`, `COMPONENTS.COMPOSITION-3`).
3. **Unified 60 s verification cache, revoked-key re-publish, and safe policy-mark repair (`COLLECTIONS.F-27`,
   `COLLECTIONS.F-28`, `COMPONENTS.F-27`, `SIGNING.F-9`).**
   - `KeyResolver` enforces a 60,000 ms `manifestMaxAgeMs` (matching `SIGNING.REGISTRY-7`) so revocations on
     other processes take effect within 60 s (`COLLECTIONS.F-27`). Replace the hard-refusing 20-in-10 s refresh
     budget with a coalesced minimum refresh interval (`minRefreshIntervalMs = 5_000`) where
     unknown-key misses wait for the next coalesced refresh rather than refusing newly rotated keys,
     preventing both false refusals (`COLLECTIONS.F-28`) and Secret Manager cost amplification (`checkAndAdvance`).
   - `hasChanged` (`publication/index.ts`) reads the stored publication envelope at
     `publishedPublicationPath(uid, published.publicationId)` via `peekUnverifiedHeader` (never
     trusting unsigned pointer metadata) and checks `resolveVerificationKey(header.keyId)`: if the
     publication object is missing, unparseable, or its signing key no longer resolves (revoked or
     unknown), `hasChanged` returns `true` (`COMPONENTS.F-27`).
   - When `judge()` in `policy.server.ts` verifies the stored policy's root signature and payload
     and fails only in `checkedAgainstMark` with `MarkFormatError`, `StoredPolicy` carries
     `verifiedSequence: number` on the `damaged` variant. `writePolicy` uses
     `Math.max(stored.verifiedSequence ?? 0, 0) + 1` (preventing sequence reset to `1` and rollback
     replay of older signed policies) and overwrites the malformed secret mark (`SIGNING.F-9`).
4. **Dedicated test bucket in `test.ts` (`SIGNING.F-7`).**
   - Change `packages/core/genoa.config/test.ts` from bucket `genoacms` to `genoacms-tests`. Per
     `signing.md` SIGNING.U-6, `development.ts` stays on `genoacms`.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/core/src/hooks.server.ts` | In `handleError`, for `caught.kind === 'unknown' && caught.error instanceof PermissionDeniedError`, record denial (`ACTIVITY.RECORD-4`), skip `logServerError`, and return `{ status: 403, message: 'Forbidden' }`. For all other errors, keep `recordIfDenied` + `logServerError`. |
| `packages/core/src/lib/script/authorization/http.server.ts` | **New:** tiny helper `withPermissionAction(ctx, run)` and `withPermissionActions(actions)` map-wrapper that catch `PermissionDeniedError`, await `recordDenial(ctx, err)`, and return `fail(403, { reason: 'permission-denied' })` for non-enhanced SvelteKit form actions outside `/storage`. |
| `packages/core/src/routes/(admin)/collections/[collectionName]/+page.server.ts`, `packages/core/src/routes/(admin)/collections/[collectionName]/[documentId]/+page.server.ts`, `packages/core/src/routes/(admin)/components/registrar/+page.server.ts`, `packages/core/src/routes/(admin)/components/registrar/[componentId]/+page.server.ts`, `packages/core/src/routes/(admin)/components/editor/+page.server.ts`, `packages/core/src/routes/(admin)/components/editor/[componentId]/+page.server.ts`, `packages/core/src/routes/(admin)/components/pages/+page.server.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/+page.server.ts`, `packages/core/src/routes/(admin)/configuration/iam/+page.server.ts`, `packages/core/src/routes/(admin)/configuration/keys/+page.server.ts`, `packages/core/src/routes/(admin)/configuration/security/+page.server.ts` | Wrap form action handlers with `withPermissionAction` so non-enhanced form actions also return HTTP 403 on `PermissionDeniedError` (`ACCESS.GRANT-5`, `ACCESS.F-6`). |
| `packages/core/src/lib/script/authorization/resolution.ts` | Add optional `outage?: boolean` to `AuthorizationSource` and `Resolution` (`outage: true` when resolution fell back due to a read outage). |
| `packages/core/src/lib/script/authorization/resolution.server.ts` | In `loadManifest`, create an empty signed manifest only when `isNotFound(error)`; rethrow every other error. Keep `loadAuthorizationSource` propagating read outages (preserving `ACCESS.MANIFEST-4` bootstrap logs and strict administration). In `resolvePrincipal`, catch read outages (not `security/invalid-declarations`) and fall back to `declarationsOnlySource(declared, reason)` with `outage: true`. |
| `packages/core/src/lib/script/authorization/grantCache.ts`, `grants.server.ts` | Skip caching any `Resolution` with `resolution.outage === true`. |
| `packages/core/src/lib/script/agents/manifest.server.ts` | In `readStoredAgentsForAdministration`, treat only `isNotFound(error)` as no stored agents; rethrow every other storage error. |
| `packages/core/src/lib/script/signing/registry.server.ts` | In `loadRegistry`, set `absent: true` only when `isNotFound(error)`; propagate every other storage error out of `loadRegistry` and `loadOrBootstrapRegistry` without minting a key or writing a key file. |
| `packages/core/src/lib/script/signing/keyResolver.ts` | Add `manifestMaxAgeMs = 60_000` and `minRefreshIntervalMs = 5_000` to `KeyResolverOptions`. Reload cached manifest when older than `manifestMaxAgeMs`. Replace `maxRefreshesPerWindow`/`refreshWindowMs` refusal budget with coalesced waiting up to `minRefreshIntervalMs` on unknown `keyId`s not in the 60 s per-`keyId` negative cache. |
| `packages/core/src/lib/script/signing/keyResolution.server.ts` | Pass `{ manifestMaxAgeMs: SIGNING_STATE_MAX_AGE_MS }` to `new KeyResolver(...)`. |
| `packages/core/src/lib/script/signing/sequenceMark.server.ts` | Export `overwriteMark(secretName: string, value: number): Promise<void>` writing `String(value)` unconditionally (used only when repairing a malformed mark). |
| `packages/core/src/lib/script/securityPolicy/policy.server.ts` | Add `verifiedSequence?: number` to the `damaged` variant of `StoredPolicy` (populated when signature + payload verified and only `checkedAgainstMark` failed). In `writePolicy`, on `MarkFormatError` from `readMark`, use `sequence = Math.max(stored.state === 'trusted' ? stored.policy.sequence : (stored.verifiedSequence ?? 0), 0) + 1` and write via `overwriteMark`. In `accessPolicy()`, catch storage/secret read outages, log a warning, and return `{ ...STRICTEST_ACCESS }` (`ACCESS.F-3`). |
| `packages/core/src/lib/script/components/componentHeader/io.server.ts` | Change `toleratingAbsence` to return `undefined` only when `isNotFound(error)` or `error instanceof SyntaxError` (keeping `COMPONENTS.CATALOG-4`/`COMPONENTS.CATALOG-7` corrupt-JSON-as-absent behavior while propagating storage outages). |
| `packages/core/src/lib/script/components/componentHeader/user.server.ts` | In `requirePrebuilt`, throw `NoSuchComponentError` when `entry === null`, and `NotAPrebuiltComponentError` only when `entry.type !== 'prebuilt'`. |
| `packages/core/src/lib/script/components/publication/io.server.ts` | In `getPublishedComponent`, return `null` only when `isNotFound(error)`, rethrowing storage outages (parse/schema errors still throw `Invalid publication record`). Export `readPublicationEnvelope(uid, publicationId)` returning parsed JSON, or `null` on `isNotFound` / `SyntaxError`, propagating other storage errors. |
| `packages/core/src/lib/script/components/publication/index.ts` | In `hasChanged`, inspect `readPublicationEnvelope(header.uid, published.publicationId)` via `peekUnverifiedHeader` and `resolveVerificationKey(header.keyId)`; if the envelope is absent, has no header, or its signing key fails resolution, return `true`. |
| `packages/core/src/routes/(admin)/components/registrar/[componentId]/publish.remote.ts` | Remove `console.log(e)` and `recordIfDenied(...)`; rethrow `PermissionDeniedError` so `handleError` records `ACTIVITY.RECORD-4` once and returns 403. |
| `packages/core/src/lib/script/components/page/entry/index.ts` | Throw `NoSuchComponentError` (instead of plain `Error('no-component')`) when a page node references a missing component header so COMPONENTS.COMPOSITION-3's 404 mapping catches it without catching unrelated errors. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/+layout.server.ts` | Remove `console.log(cause)` and duplicate `recordIfDenied(...)` (keeping explicit `recordIfDenied` only when both page open and composable listing are denied so ACTIVITY.U-16 records both); return `error(404, ...)` only on `isNotFound(cause)` or `NoSuchComponentError`, rethrowing `PermissionDeniedError` and storage outages. |
| `packages/core/genoa.config/test.ts`, `packages/core/src/lib/script/testing/memoryStorage.ts` | Change test bucket name from `genoacms` to `genoacms-tests` (including `memory.bucket` in `memoryStorage.ts`). |
| `packages/core/src/lib/script/activity/denials.server.test.ts`, `packages/core/src/lib/script/authorization/signedManifests.test.ts`, `packages/core/src/lib/script/authorization/grantCache.test.ts`, `packages/core/src/lib/script/auth/auth.server.test.ts`, `packages/core/src/lib/script/signing/registry.server.test.ts`, `packages/core/src/lib/script/signing/keyResolver.test.ts`, `packages/core/src/lib/script/securityPolicy/policy.server.test.ts`, `packages/core/src/lib/script/components/componentHeader/io.server.test.ts`, `packages/core/src/lib/script/components/componentHeader/user.server.test.ts`, `packages/core/src/lib/script/components/publication/index.test.ts`, `packages/core/src/lib/script/components/publication/publishing.test.ts`, `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/src/lib/script/components/permissions.test.ts`, `packages/core/src/routes/(admin)/components/pages/actions.test.ts`, `packages/core/src/lib/script/agents/manifest.test.ts` | Unit tests for every changed statement; update any test mocks throwing plain `Error` for absence to throw `ObjectNotFoundError` and update form-action permission tests from thrown `PermissionDeniedError` to `fail(403, { reason: 'permission-denied' })`. |

## Specification

Full normative text of each statement this RFC changes:

#### ACCESS.GRANT-5 · A denial (`docs/architecture/authorization.md`)

A demand the principal does not hold throws `PermissionDeniedError`, which carries the subject, the
permission and the resource, with the message `permission-denied: '<subject>' lacks <permission>`,
followed by ` on '<resource>'` for a resource-scoped permission. A check that passes returns nothing
and changes nothing. A `PermissionDeniedError` that ends a request is never answered as 500 and is
never logged as an unexpected server fault: after recording the denial (`activity.md` ACTIVITY.RECORD-4) once,
page/layout loads answer HTTP 403 with `Forbidden`, remote functions return an error body carrying
status `403` and `Forbidden`, and form actions answer HTTP 403 with `{ reason: 'permission-denied' }`.

#### ACCESS.MANIFEST-2 · An absent manifest is created signed (`docs/architecture/authorization.md`)

When a manifest read fails with `ObjectNotFoundError` (`contracts/storage.md` CONTRACT.STORAGE-16), an empty one
(`{ "roles": {} }`, `{ "users": {} }`) is written signed, by a write that succeeds only if the
object is still absent. A failed precondition is another writer having created it first, and is not
a failure. Any other failure reading the manifest is an outage, not absence: nothing is created and
the failure propagates. No reader ever acts on a manifest without a signature.

#### ACCESS.MANIFEST-3 · A rejected manifest is quarantined and replaced (`docs/architecture/authorization.md`)

When resolution (ACCESS.RESOLUTION-1) reads a manifest that is not JSON, is not a signed envelope, names a signing
key the key registry does not list or has revoked, fails its signature or its document type, or has
an invalid payload (ACCESS.MANIFEST-1):

1. its text is copied unchanged to `.genoacms/security/rejected/<name>-<milliseconds since the
   epoch>.json`, `<name>` being `roles` or `users`;
2. it is replaced with an empty signed manifest, by a write conditional on the version that was
   read, so that two instances replace it once;
3. an alert naming the manifest, the reason and the quarantined copy is logged (ACCESS.RESOLUTION-2).

A storage, secret-store or key-registry outage is not a verdict: nothing is quarantined or replaced,
and `resolvePrincipal` falls back to Tier-1 declarations alone (ACCESS.DECLARATION-3), while bootstrap (ACCESS.MANIFEST-4) and
administration (ACCESS.CHANGE-1) receive the error directly.

#### ACCESS.DECLARATION-3 · Declarations alone when the stored data is rejected or unreachable (`docs/architecture/authorization.md`)

When `roles.json` or `users.json` is rejected (ACCESS.MANIFEST-3), or when `resolvePrincipal` encounters a
storage, secret-store or key-registry outage reading them (ACCESS.MANIFEST-2), resolution uses the declarations
alone: no stored role, account or agent is known. It logs `stored-authorization-unavailable: <reason>.
Only Tier-1 declarations are in effect.` `users.json` is not read when `roles.json` was rejected or
unreachable. An outage resolution sets `outage: true` and is not cached by ACCESS.RESOLUTION-4. During an outage
reading the security policy, `accessPolicy()` falls back to the strictest access settings (SIGNING.POLICY-3) so
declared principals can still sign in and hold sessions.

#### ACCESS.RESOLUTION-4 · Resolutions are cached per subject (`docs/architecture/authorization.md`)

A subject's resolution is reused for `grantCacheSeconds` of the security policy, as the policy stood
when the process first resolved a subject, and resolved again after that. Concurrent resolutions of
one subject run once. A resolution that throws, or an outage fallback (`outage: true`, ACCESS.DECLARATION-3), is
not reused. Administering an agent drops that agent's resolution at once on the instance that
administered it. A permission removed from a role is therefore honored for at most the window, on
every instance.

#### SIGNING.REGISTRY-3 · Rotating and revoking (`docs/architecture/signing.md`)

Rotating mints a key, then writes its key file only when no file is at its path, then the manifest
with the new key current and the outgoing one superseded, conditional on the version of the manifest
it read, then the mark (SIGNING.REGISTRY-4). An existing key file with the same bytes counts as written; one with
other bytes fails the rotation with `registry/key-file-conflict: <keyId>` and writes no manifest.
Revoking writes the manifest with the key revoked, conditional on the version read, then the mark,
then deletes the key's file and its seed; a key file already gone is not an error. Revoking the
current key rotates first (SIGNING.SCREEN-4). A failed conditional write leaves the manifest as it was and
fails with the storage's precondition error.

Loading `.genoacms/keys/public.json` bootstraps a new manifest only when the read fails with
`ObjectNotFoundError`. Any other failure reading the manifest propagates without minting a
subordinate key, writing a seed or writing a key file.

#### SIGNING.VERIFY-1 · Resolving a key (`docs/architecture/signing.md`)

To verify a document signed by a subordinate key, a verifier, core's and the SDK's alike, finds the
envelope's `keyId` in the manifest and refuses a key the manifest does not list or has revoked with
`key-unresolvable: <keyId> is unknown or revoked`, and one whose `alg` differs with SIGNING.ENVELOPE-6, both
before it fetches a key file. It then reads the key's file, refusing an absent one with
`key-file-absent: <keyId>` and one that does not match with SIGNING.REGISTRY-2, and only then checks the
signature (SIGNING.ENVELOPE-5). A verifier reads each key's file at most once, and remembers its verdict, but not
a failure to read it.

Core's verifier re-reads the manifest when its cached copy is at least 60,000 ms old, after this
process rotates or revokes a key (SIGNING.REGISTRY-7), or once when it meets a `keyId` absent from its cached
manifest that is not within its 60,000 ms per-`keyId` negative cache. Unknown-key refreshes coalesce
and wait at most `minRefreshIntervalMs` (5,000 ms) since the last reload so bursts of unknown key
IDs cannot amplify secret-store reads while never refusing a valid newly rotated key.

#### SIGNING.POLICY-2 · The policy's sequence and mark (`docs/architecture/signing.md`)

Every write of the policy raises `sequence` to 1 more than the highest of the stored policy's
verified sequence (whether the stored policy was trusted, or damaged solely because the mark was
malformed) and the valid mark (treating a malformed mark as `0`), and is conditional on the version
of the document it read. The secret `GENOACMS_SECURITY_POLICY_SEQUENCE` is the mark, in SIGNING.REGISTRY-4's
format, written after the policy, overwriting a malformed value when repairing one. Reading a policy
whose sequence is below the mark makes it damaged (SIGNING.POLICY-3) with `policy-rollback: sequence <sequence>
is below the highest seen (<mark>)`; a higher one raises the mark.

#### SIGNING.POLICY-3 · A damaged policy (`docs/architecture/signing.md`)

A stored policy is damaged when it is not JSON, does not verify with the root, is of another type,
`genoacms.securityPolicy.v1` included, breaks SIGNING.POLICY-1, is below the mark, is absent while the mark is
above 0 (SIGNING.POLICY-1), or when the mark cannot be read; the reason says which. When the stored policy's
root signature and payload verified and only the mark was malformed, the damaged result preserves
the policy's verified `sequence` so repairing cannot reset the sequence to `1`. A damaged policy is
left in place and never replaced except by an administrator. While it is damaged, or while storage
or secrets are unreachable for `accessPolicy()`:

- an access token issued lasts 1 minute and a session started lasts 1 day, and a process resolving
  grants while the policy is damaged or unreachable caches grants for 0 seconds (`authorization.md`
  ACCESS.RESOLUTION-4);
- publishing a component fails with `security-policy/damaged: <reason>. An administrator must
  rewrite it on /configuration/security.`;
- the current key does not rotate as it is used, and `/configuration/keys` says the policy could not
  be read (SIGNING.SCREEN-2);
- `/configuration/security` shows `The stored policy could not be read: <reason>` and `Until it is
  rewritten, sign-in runs on the strictest token lifetimes and nothing can be published. The values
  below are the defaults from genoa.config. Saving here replaces the stored document.`, offers those
  defaults to edit, and saving writes a policy by SIGNING.POLICY-2 (overwriting a malformed mark above any
  verified sequence), which ends the damage.

#### COMPONENTS.CATALOG-7 · Reading the catalog (`docs/architecture/components/`)

`/components/registrar` lists every valid header, of both kinds. `/components/registrar/<uid>` shows
one, with its history depth (COMPONENTS.HISTORY-1) and the time of its last publication, and answers 404
`No such component` for a reference with no valid header (`ObjectNotFoundError`, invalid JSON, or
JSON failing COMPONENTS.CATALOG-4). Any other storage failure reading a header propagates.

#### COMPONENTS.CATALOG-9 · Deleting a component (`docs/architecture/components/`)

Deleting reads the stored header. A dynamic component loses its header, its header history, its
source directory `.genoacms/components/dynamic/<uid>/`, its publications directory and its pointer.
A prebuilt one loses its header, its header history, its publications directory and its pointer; a
reference with no stored header is refused with `components/no-such-component: <uid> does not exist.`,
and a reference whose stored header is dynamic is refused with an error whose message starts with
`components/not-prebuilt:`. Before anything is removed, deletion is refused while a published page
pins the component (COMPONENTS.CATALOG-10), with an error whose message starts with `components/in-use:` and names
the pages. Removing an object that is already absent is not a failure.

| Surface | Input | Refusal | Success |
| :-- | :-- | :-- | :-- |
| form action `delete` of `/components/registrar/<uid>` | the route | `components/in-use` as 409 `{ reason }`; permission denial as 403; others thrown | 307 to `.` |
| form actions `deleteSelected` of `/components/registrar` and `/components/editor` | `ids`, `names`: JSON arrays of strings; `confirmation`: the names joined by `, ` | 400 `{ reason }`: `selection/malformed`, `selection/empty`, `selection/mismatched`, `selection/not-confirmed`; 403 on denial; a failure at the n-th as 409 `{ reason: 'selection/partial: removed <n> of <total>; <message>' }` | `{ success: true }` |
| remote form `deleteComponentRemote({ uid, name })` (dynamic only) | `name` must equal the component's | `{ status: 'fail', text: 'Confirmation phase "<name>" doesn\'t match "<actual>"' }`, or the in-use message | `{ status: 'success', text: 'Component deleted' }` |

Comparing confirmations ignores spaces around the commas. The editor's `deleteSelected` refuses a
prebuilt component as COMPONENTS.CODE-2 does. The registrar's `Delete component` dialog asks `To confirm
deletion, type "<name>":`, and its `Yes, delete <name>` stays disabled until the text typed equals
the component's name.

#### COMPONENTS.PUBLICATION-2 · No change, no publication (`docs/architecture/components/`)

A component may be published when it has no pointer, or when the pointer's `headerDigest` differs
from the description's digest, or when the publication envelope named by the pointer is absent,
unparseable, or signed by a key that no longer resolves in the key manifest (`signing.md` SIGNING.VERIFY-1),
or, for a dynamic component, when `body` differs from `publishedBody`, or the emitted signature's
text differs from `publishedSignature`. Otherwise publishing is refused with `Nothing has changed
since the last publication: neither the component's description nor, where it has one, its code.`
The description's digest is the lowercase hex of SHA-256 over the RFC 8785 form of `{ type, name,
attributes, attributeOrder }`.

#### COMPONENTS.PUBLICATION-5 · Writing a publication (`docs/architecture/components/`)

The publication is written at the path its own `uid` and `publicationId` name, only if no object is
there; one that is fails with an error whose message starts with `components/publication-exists:`.
Then, in either order, the pointer is written, and for a dynamic component the definition with
`publishedBody` set to the body that was compiled and `publishedSignature` to the signature it was
compiled around:

```ts
interface PublishedComponent {   // the pointer
  uid: string
  publicationId: string          // the latest publication
  publisherId: string
  publishedAt: number
  note: string
  headerDigest: string           // COMPONENTS.PUBLICATION-2
}
```

A pointer read failing with `ObjectNotFoundError` is no pointer; any other storage failure
propagates. A stored pointer that is not valid flatted or does not match fails the read with
`Invalid publication record for component <uid>`.

#### COMPONENTS.PUBLICATION-6 · What publishing answers (`docs/architecture/components/`)

`publishComponentRemote` answers `{ status: 'success', text: 'Component published', publicationId,
publishedAt, warnings }`, where each warning is `{ rule, message, line? }`. It answers
`{ status: 'fail', text: 'Invalid data' }` for an invalid argument, throws `PermissionDeniedError`
when denied (matching `collections.md` COLLECTIONS.DOCUMENT-5 and COMPONENTS.CATALOG-6), and answers `{ status: 'fail', text }` with
the error's message for every other refusal.

#### COMPONENTS.COMPOSITION-3 · Opening a page (`docs/architecture/components/`)

`/components/pages` lists the entry names. `/components/pages/<name>` redirects 307 to
`<name>/<rootNodeUid>`, and a node uid the page lacks redirects to the root node. Reading an entry
rebuilds each node from its component's current header: `name` becomes the header's name; the data
holds one value per attribute the header has, keeping the stored value when the node has one and a
new value (COMPONENTS.COMPOSITION-2) otherwise, with the attribute's current name and schema; values of attributes the
header no longer has are dropped. An entry whose read fails with `ObjectNotFoundError`, or one with
a node whose component has no header (`NoSuchComponentError`), answers 404 `No page named "<name>"`.
A permission denial propagates (ACCESS.GRANT-5), and any other storage failure propagates as a server error.

#### COLLECTIONS.CATALOG-7 · A signed dynamic definition (`docs/architecture/collections.md`)

The file of a dynamic collection is a signed envelope of the type `genoacms.collectionDefinition.v1`,
signed by a subordinate key of the key registry, as the authorization manifests are:

```ts
interface SignedCollectionDefinition {
  alg: string
  keyId: string
  type: 'genoacms.collectionDefinition.v1'
  payload: {
    database: string
    definition: CollectionDefinition
  }
  signature: string
}
```

A definition verifies when the envelope's signature verifies against a key that the key manifest,
re-read at least every 60,000 ms and on unknown keys (`signing.md` SIGNING.VERIFY-1), lists and has not
revoked; the payload has exactly the fields `database` and `definition`; `payload.database` is the
database of the directory the file is in; and `payload.definition` is a JSON object whose `name` is
the file name. Nothing else in the definition is checked when it is read: whoever signs it checks it
against COLLECTIONS.CATALOG-4.

## Non-goals

- Adding `StorageAccessDeniedError` across storage adapters (`storage.md` STORAGE.F-11 / STORAGE.U-6) — separate
  contracts+adapters RFC.
- Changing `packages/core/genoa.config/development.ts` off the `genoacms` bucket (`signing.md` SIGNING.U-6).
- Changing `uploadObject` to return a version (`components/` COMPONENTS.F-21).

## Tests

| File | Level | Title | Assertion (given / when / then) |
| :-- | :-- | :-- | :-- |
| `packages/core/src/lib/script/activity/denials.server.test.ts` | unit | `ACCESS.GRANT-5, ACTIVITY.RECORD-4: handleError returns 403 Forbidden for an uncaught PermissionDeniedError, records once, and skips console.error` | Given an authenticated `event` and an uncaught `PermissionDeniedError`, when `handleError` runs, then `recordIfDenied` records once, `console.error` is not called, and the returned object is `{ status: 403, message: 'Forbidden' }`. |
| `packages/core/src/lib/script/authorization/signedManifests.test.ts` | unit | `ACCESS.MANIFEST-2, ACCESS.MANIFEST-3, ACCESS.DECLARATION-3: a storage outage reading roles.json does not create an empty manifest and falls back to Tier-1 declarations in resolvePrincipal while propagating from loadAuthorizationSource` | Given storage whose `getObject` throws a non-`ObjectNotFoundError` error on `roles.json`, when `resolvePrincipal` runs for a declared admin and a stored user, then `uploadObject` is never called, the declared admin resolves with `outage: true` and declared grants, the stored user is unknown, and `loadAuthorizationSource` rejects with the outage error. |
| `packages/core/src/lib/script/auth/auth.server.test.ts` | unit | `ACCESS.DECLARATION-3, SIGNING.POLICY-3: a declared administrator can sign in during a storage outage` | Given a storage adapter whose `getObject` fails for manifests and policy, when `login` runs with valid credentials for a declared administrator, then `accessPolicy()` falls back to `STRICTEST_ACCESS` (1 min token), `resolvePrincipal` resolves the declared admin, and `login` sets a valid session cookie instead of throwing 500. |
| `packages/core/src/lib/script/authorization/grantCache.test.ts` | unit | `ACCESS.DECLARATION-3, ACCESS.RESOLUTION-4: an outage fallback resolution is not cached` | Given a resolver returning `{ ..., outage: true }` on call 1 and normal stored grants on call 2, when `cache.get` is called twice within the TTL, then the resolver runs both times and call 2 returns the recovered stored grants. |
| `packages/core/src/lib/script/agents/manifest.test.ts` | unit | `ACCESS.MANIFEST-2: readStoredAgentsForAdministration returns empty only on ObjectNotFoundError and propagates outages` | Given storage throwing `ObjectNotFoundError` vs a generic error on `agents.json`, when `readStoredAgentsForAdministration` runs, then the first returns `{ agents: [] }` and the second rejects. |
| `packages/core/src/lib/script/signing/registry.server.test.ts` | unit | `SIGNING.REGISTRY-3: a non-not-found read error on public.json propagates without minting a subordinate key or writing a key file` | Given storage throwing a network error on `.genoacms/keys/public.json`, when `loadOrBootstrapRegistry` runs, then it rejects, zero secrets are written, and zero key files are written. |
| `packages/core/src/lib/script/signing/keyResolver.test.ts` | unit | `SIGNING.VERIFY-1, COLLECTIONS.CATALOG-7: a key revoked on another process stops resolving once 60 s pass` | Given a `KeyResolver` holding a cached manifest listing `k1`, when the backing store revokes `k1` and the clock advances 60,000 ms, then `resolve('k1')` reloads the manifest and returns `{ ok: false }`. |
| `packages/core/src/lib/script/signing/keyResolver.test.ts` | unit | `SIGNING.VERIFY-1, COLLECTIONS.CATALOG-7: bursts of unknown key IDs coalesce and never refuse a newly rotated key` | Given 50 lookups of distinct unknown key IDs followed by a lookup of a key newly added to the backing manifest, when `resolve(newKeyId)` runs, then reloads are throttled to at most one per `minRefreshIntervalMs` and `resolve(newKeyId)` returns `{ ok: true }`. |
| `packages/core/src/lib/script/securityPolicy/policy.server.test.ts` | unit | `SIGNING.POLICY-2, SIGNING.POLICY-3: writePolicy repairs a malformed mark above the verified stored sequence so an older policy cannot replay` | Given a valid signed policy at sequence 5 and `GENOACMS_SECURITY_POLICY_SEQUENCE` corrupted to `'bad'`, when `readStoredPolicy` reports damaged with `verifiedSequence: 5` and `writePolicy` saves a new policy, then the written policy has `sequence: 6`, the secret becomes `'6'`, and replaying an earlier signed policy at sequence 4 is refused as `policy-rollback`. |
| `packages/core/src/lib/script/components/componentHeader/io.server.test.ts` | unit | `COMPONENTS.CATALOG-7: getComponentHeader returns null on ObjectNotFoundError or invalid JSON and propagates other storage errors` | Given storage throwing `ObjectNotFoundError`, returning invalid JSON, or throwing a network error, when `getComponentHeader` runs, then the first two return `null` and the third rejects. |
| `packages/core/src/lib/script/components/componentHeader/user.server.test.ts` | unit | `COMPONENTS.CATALOG-9: deleting a missing prebuilt component fails with components/no-such-component` | Given no header at `uid`, when `deleteUserComponentHeader` runs, then it rejects with `NoSuchComponentError`, not `NotAPrebuiltComponentError`. |
| `packages/core/src/lib/script/components/publication/index.test.ts` | unit | `COMPONENTS.PUBLICATION-5: getPublishedComponent returns null on ObjectNotFoundError and propagates other storage errors` | Given storage throwing `ObjectNotFoundError` vs a generic error on a pointer read, when `getPublishedComponent` runs, then the first returns `null` and the second rejects. |
| `packages/core/src/lib/script/components/publication/index.test.ts` | unit | `COMPONENTS.PUBLICATION-2: a component whose latest publication envelope is signed by a revoked key or missing can be re-published without editing it` | Given a published component whose signing key is revoked (or whose publication envelope object is deleted), when `publishComponent` runs with no header/body changes, then it succeeds and writes a new publication under the current key. |
| `packages/core/src/lib/script/components/publication/publishing.test.ts` | unit | `COMPONENTS.PUBLICATION-6: publishComponentRemote throws PermissionDeniedError without double-recording ACTIVITY.RECORD-4` | Given a principal lacking `components:modify`, when `publishComponentRemote` runs, then it rejects with `PermissionDeniedError` and does not call `recordIfDenied` directly. |
| `packages/core/src/lib/script/components/page/pages.test.ts` | unit | `COMPONENTS.COMPOSITION-3: opening a page answers 404 only on ObjectNotFoundError or NoSuchComponentError, propagating denials and outages` | Given `openUserPageEntry` failing with `ObjectNotFoundError`, `NoSuchComponentError`, `PermissionDeniedError`, and a network error, when the layout loader runs, then the first two answer 404 and the latter two propagate unchanged. |

## Steps

1. Write expected-failure tests listed in `## Tests` and update any unit-test storage mocks that
   simulate absence with plain `Error` to throw `ObjectNotFoundError`.
2. Implement `sequenceMark.server.ts` (`overwriteMark`) and `policy.server.ts` (`verifiedSequence`,
   `writePolicy` repair, `accessPolicy()` outage fallback).
3. Implement `registry.server.ts`, `keyResolver.ts` (60 s TTL + `minRefreshIntervalMs` coalescing),
   and `keyResolution.server.ts`.
4. Implement `resolution.ts`, `resolution.server.ts`, `grantCache.ts`, `grants.server.ts`,
   `agents/manifest.server.ts`, `http.server.ts`, `hooks.server.ts`, and form-action wrappers.
5. Implement `componentHeader/{io,user}.server.ts`, `publication/{io.server,index}.ts`,
   `publish.remote.ts`, `[pageName]/+layout.server.ts`, and `genoa.config/test.ts`.
6. Remove expected-failure markers, verify unit tests/typecheck/build/docs, and move architecture
   statements to current.

## Verification

```sh
pnpm --filter @genoacms/core test:unit
pnpm --filter @genoacms/core check
pnpm --filter @genoacms/core build
node docs/tools/check-docs.mjs docs
```

## Critique

**Pros**
- Closes 12 reliability and security findings across 4 major docs with no contract changes.
- Closes the `ACCESS.F-3` sign-in outage gap end to end (both authorization resolution and `accessPolicy()`).
- Eliminates the `SIGNING.F-9` rollback-downgrade vector by preserving `verifiedSequence` from `judge()`,
  and eliminates unsigned-pointer trust in `COMPONENTS.F-27` by peeking the signed publication envelope directly.
- Preserves `ACCESS.MANIFEST-4` bootstrap outage logging and strict agent administration by keeping outage
  fallback inside `resolvePrincipal` rather than `loadAuthorizationSource`.

**Cons & trade-offs**
- `COMPONENTS.PUBLICATION-6` throwing `PermissionDeniedError` is a breaking change for direct callers expecting
  `{ status: 'fail' }` on denial.
- `minRefreshIntervalMs` (5 s) means a newly rotated key on another process may wait up to 5 s
  behind an active unknown-key burst (bounding Secret Manager `checkAndAdvance` reads to at most
  12/minute instead of unbounded amplification).
- `hasChanged` makes one extra storage read of the latest publication envelope on publish.

**Blindspots & missed edge cases**
- Note on `ACCESS.MANIFEST-2` / `ACCESS.RESOLUTION-3` test levels: `ACCESS.MANIFEST-2` declares `Level: integration` and `ACCESS.RESOLUTION-3` declares
  `Level: integration, e2e`, while this RFC adds unit tests; record `wanted` or add integration
  coverage when the manifest integration suite exists.
- If a form action returns `fail(403, { reason: 'permission-denied' })` via `withPermissionAction`,
  verify that existing client form handlers surface a permission-denied toast rather than treating
  403 as a generic failure.
- If both the stored policy AND the secret mark are simultaneously unreadable/corrupt, no
  `verifiedSequence` exists and `writePolicy` resets to sequence `1`; that residual case requires
  bucket + secret corruption together and is documented in `SIGNING.D-14`.
