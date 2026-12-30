---
title: Documents a consumer receives
---

Three signed documents, and nothing else. A consumer fetches the **key manifest**, a **published composition
tree**, and one **component publication** per pinned node — plus, the first time it meets a key, that
key's unsigned **key file**, which the manifest binds.

Every one arrives inside a signed envelope. The shapes below are the *payloads*, after verification.

## The envelope

```ts
interface SignedEnvelope {
  alg: string        // 'SLH-DSA-SHA2-128s' (root) or 'ML-DSA-65' (subordinate)
  keyId: string      // which key signed it
  type: string       // which document this claims to be
  payload: JsonValue
  signature: string  // base64
}
```

The signature is over the RFC 8785 canonical form of `{ alg, keyId, type, payload }` — so `type` is
signed, and a document cannot be presented as a different kind of document than the one that was
signed.

:::caution[A valid signature does not mean a usable document]
A signature attests to **bytes**, not to their shape. Whoever holds the signing key can sign a
malformed payload, so every reader below re-checks the shape after verifying. `readPublication`,
`readCompositionTree` and `readRegistry` all return `{ ok: false, reason }` for a document that verified and
is still unusable.
:::

## The key manifest

`.genoacms/keys/public.json`, document type `genoacms.keyRegistry.v2`. Verified against the **root
public key** rather than through itself — it is what makes every other key resolvable, so resolving
it through what it defines is what would make the chain never terminate.

```ts
interface KeyRegistry {
  sequence: number          // monotonic; a lower one than you have seen is a rollback
  current: string           // the key signing new documents
  keys: RegistryKey[]
}

interface RegistryKey {
  keyId: string             // the first 16 characters of digest
  alg: 'ML-DSA-65'
  digest: string            // lowercase hex SHA-256 of the raw public key
  createdAt: number
  supersededAt?: number     // rotated away from; its signatures remain valid
  revokedAt?: number        // withdrawn; its signatures are refused
}
```

**Superseded and revoked are different facts.** Refusing a superseded key's signatures would
invalidate every document written before the last rotation. Refusing a revoked key's is the whole
point of revoking it — including for documents it signed *before* revocation, since the reason to
revoke is usually that you no longer know what it signed.

The whole manifest is refused if any one entry is bad, or if it has a member the specification does
not name — keeping the entries that happen to validate would let whoever corrupted one choose which
keys survive. A `genoacms.keyRegistry.v1` registry is not read.

### Key files

`.genoacms/keys/public/{keyId}.json`, unsigned, one per key that is not revoked:

```ts
interface KeyFile {
  keyId: string
  alg: 'ML-DSA-65'
  publicKey: string         // base64
}
```

The verifier fetches a key's file only when a document that key signed is verified, and only after
the manifest lists the key unrevoked. The file is accepted only if the SHA-256 of its key equals the
entry's `digest`, so the file needs no signature of its own. A key file is never rewritten, so it
may be cached without bound; each verifier fetches it at most once.

### How long a manifest is used

A verifier keeps the last manifest that verified for 60 seconds, then reads it again. A document
naming a key the manifest does not list reads it again at once, but no sooner than 5 seconds after
the last read, and a key still unlisted is remembered as absent for 60 seconds.

### Rollback across page loads

A verifier refuses a manifest with a lower `sequence` than one it has loaded. A fresh verifier has
loaded none, so a consumer that can read the instance's secret `GENOACMS_KEY_REGISTRY_SEQUENCE` —
on its own server, say — passes it:

```ts
new Verifier({ rootPublicKey, source, minimumRegistrySequence: 81 })
```

A manifest below it is then refused with `registry-rollback` on the first load too, which is what
stops a restored older manifest from un-revoking a key. The value is a non-negative integer; anything
else throws a `TypeError` from the constructor.

## The published composition tree

`.genoacms/compositions/readables/{name}`, document type `genoacms.compositionTree.v1`.

```ts
interface ReadableCompositionNode {
  component: string        // the name the composition used
  type: 'prebuilt' | 'dynamic'
  uid?: string             // which component
  publicationId?: string   // which release — together these are the pin
  data: Record<string, ReadableAttributeValue>
}

type ReadableAttributeValue =
  | boolean
  | number
  | string
  | string[]
  | DocumentReference[]    // documents of your database, by collection and id
  | ReadableCompositionNode[]     // a slot: nested components

interface DocumentReference {
  collection: string
  id: string
}
```

A non-empty array of references has exactly the members `collection` and `id` in every element, both
non-empty strings. An empty array reads as a list of strings.

`uid` and `publicationId` are present exactly together — either alone is a pin that cannot be
resolved. Both absent means a component that was never published, which is a node nothing can be
fetched for.

**The tree is signed**, which is not obvious and is the point. Without it, write access to the bucket
would be enough to change which component a composition renders without breaking any signature: every
publication stays genuine, and only the document saying *which* to render is swapped.

`type` is stated by the node **and** by the signed publication, in two documents signed at different
times, so they can disagree. A consumer must check them against each other; the SDK does.

Helpers: `readCompositionTree`, `readNode`, `walkTree`, `pinnedPublications`.

## The component publication

`.genoacms/components/public/{uid}/{publicationId}.json`, document type
`genoacms.componentPublication.v1`. **One object per release**, written once and never rewritten —
which is what lets a consumer cache it forever.

```ts
interface ComponentPublication {
  uid: string
  publicationId: string
  publisherId: string          // who released it — attribution and audit
  publishedAt: number
  note: string
  type: 'prebuilt' | 'dynamic'
  name: string                 // the published name; what a consumer's map is keyed by
  attributes: Record<string, Attribute>   // keyed by attribute uid
  attributeOrder: string[]                // attribute uids, in order; a dynamic component's parameter order
  executables?: PublishedExecutable[]
}

interface PublishedExecutable {
  platform: string             // 'web-esmodule' today
  executableCode: string
  encoding: 'text' | 'base64'  // how executableCode holds the build: as it is, or bytes in base64
  platformBound: boolean       // whether the build needs something only its platform has
  compiledAt: number           // when the server compiled it — not when a person released it
}
```

A dynamic component has one executable for each platform it is written for. A publication whose
executables lack `encoding` or `platformBound` was released before targets existed and is refused until
the component is published again.

### The four things a signature does not settle

Checked in this order when the SDK fetches a publication:

1. **Is it shaped like a publication?** Including: a prebuilt component carrying code, or a dynamic
   one carrying none, are both refused rather than reconciled.
2. **Is it the publication the composition pinned?** Whoever can write to storage can move a genuine,
   correctly signed *older* release onto the path a newer one occupies, and every signature stays
   valid.
3. **Is it the kind the composition said?** See `type` above.
4. **Can this runtime run it?** A release compiled only for other platforms is a correctly signed
   artifact meant for somebody else — refused **after** verifying, because that is what an
   unrecognized platform means.

### Names, order, and the join a consumer has to make

This is the one genuinely awkward corner, and it is worth stating plainly.

- `attributeOrder` is a list of attribute **uids**.
- a composition node's `data` is keyed by each attribute's **title**, `attributes[uid].schema.title`.
- a component takes each value under the attribute's **prop name**, `attributes[uid].name` — a
  prebuilt one as a prop, a dynamic one as the parameter at its position.

```js
import { attributeNames, attributeProps } from '@genoacms/sdk/verify'

// Each reader answers { ok: true, value } or { ok: false, reason }
attributeProps(prebuilt).value   // [{ name: 'heading', key: 'Hero heading' }, …]
attributeNames(dynamic).value    // ['Hero heading', 'Main body'] in parameter order
```

`genoa.composition` does this for you and hands back `values` already bound. It lists in `slots` which of
them hold child nodes.

The uid exists so an attribute can be **retitled** without breaking stored compositions; the title is what a
composition's data is keyed by. The CMS refuses to save two attributes with the same title, which is what
makes it usable as an identity here. Both readers refuse a publication where that has been violated —
a duplicate title, an attribute with no title, or an `attributeOrder` entry naming an attribute that
is not there.

`attributeProps` also refuses a prop name that does not qualify:

| Reason | What happened |
| :--- | :--- |
| `publication-attribute-missing-prop-name` | An attribute has no prop name |
| `publication-attribute-invalid-prop-name` | A prop name is not an ASCII letter followed by ASCII letters, digits or `_` |
| `publication-attribute-reserved-prop-name` | A prop name is reserved, such as `key` or `ref` |
| `publication-duplicate-prop-name` | Two attributes carry one prop name |

A publication released before prop names existed is refused until it is republished.

## What each failure reason means

Reasons are machine-readable codes; branch on these rather than on the sentence, which names specific
values and is meant to be read.

| Reason | What happened |
| :--- | :--- |
| `envelope-signature-invalid` | The bytes were edited after signing, or signed by a different key |
| `envelope-wrong-type` | Genuine document, genuinely signed — the wrong kind for what was asked |
| `key-unresolvable` | The signing key is not in the manifest, or is revoked |
| `envelope-algorithm-mismatch` | The envelope names another algorithm than its key was registered for |
| `key-file-absent` | The manifest lists the key, and its key file is not stored |
| `key-file-mismatch` | The key file does not match the manifest's entry for it |
| `registry-rollback` | A manifest older than one already seen, or than `minimumRegistrySequence` |
| `not-an-envelope` | Not envelope-shaped, or names an algorithm the SDK does not have |
| `node-publication-absent` | A node pins a publication that was never written, or was deleted |
| `publication-*` | Verified and malformed — the suffix says which rule |
