---
title: What GenoaCMS stores
---

GenoaCMS keeps its own state in the **default bucket**, under a single `.genoacms/` prefix. This
page describes what appears there, so that an operator inspecting the bucket can tell expected
files from unexpected ones.

```text
.genoacms/
├── keys/
│   ├── public.json            manifest of signing keys
│   └── public/<keyId>.json    one public key per key that is not revoked
├── security/
│   ├── policy.json            security settings
│   ├── roles.json             what each role may do
│   ├── users.json             who holds which roles
│   ├── sessions/              one record per signed-in session
│   ├── sign-in/               failure counters and pending sign-ins
│   ├── passkeys.json          people's passkeys and open setup links
│   └── rejected/              documents that failed verification
├── components/                component definitions and revisions
└── compositions/
    ├── entries/<name>         the composition as it is edited, with its undo history
    ├── readables/<name>       the built composition, signed: what your site reads
    └── builds/<name>          a digest of what the last build used
```

:::caution[The default bucket should be private]
Everything above is internal state. `defaultBucket` should have no public read access — see the
[storage service](/guide/config/services).
:::

## Created at first start

An instance creates its keys, security policy, roles and users the first time it starts, before
serving anything. **Every one of them is signed**, so there is no window in which GenoaCMS reads its own configuration or
authorization data without verifying it.

If the bucket is empty after a first run, the instance could not reach it or the secret store — the
startup log says which. GenoaCMS still starts in that state, deliberately, so the administrators
declared in `genoa.config` can sign in and repair it. Those declarations are resolved without reading
the bucket, which is what makes them a way back in.

## The documents

### `keys/public.json`

The manifest of signing keys: which key is current, and every key whose signatures still verify,
each with the SHA-256 of its public key. It is signed by the **root trust anchor**, and it is the
first document a consumer SDK fetches — from the root public key it has embedded plus this file,
everything else follows.

Superseded keys stay listed, so rotating does not invalidate what earlier keys signed. Revoked keys
stay listed too, marked as revoked, so that a revocation is a published fact rather than an absence
someone has to notice.

### `keys/public/<keyId>.json`

One key's public key, unsigned: the manifest binds it by its digest. Written once when the key is
created and never rewritten. Revoking a key deletes its file, and a verifier fetches a file only for a
key that signed a document it is verifying.

### `security/policy.json`

Security settings an administrator can change at runtime — currently the subordinate key rotation
interval. Signed by the root, because it governs the signing keys themselves.

Its initial values come from the `security` stanza of `genoa.config`. Editing that stanza afterwards
does not change a running instance; this document is the live value.

It carries a `sequence`, and the secret `GENOACMS_SECURITY_POLICY_SEQUENCE` holds the highest one
seen, so an older copy put back is detected. A policy that is not readable, does not verify, is out
of bounds, is older than that mark, or is missing once it has existed is **damaged**: it is left in
place, sign-in keeps working on the strictest token lifetimes (one minute, one day), and publishing
is refused until an administrator saves the policy on *Configuration → Security*. A policy written
by an earlier version of GenoaCMS (`genoacms.securityPolicy.v1`) counts as damaged; saving it on that
screen replaces it.

### `security/roles.json` and `security/users.json`

What each role may do, and which roles each user holds. Signed by the current subordinate key.

Both are created **empty**. A new instance therefore grants nobody anything, and the seed
administrator — resolved from `genoa.config` alone, never from these files — signs in to build the
first roles.

### `security/sessions/`

One object per signed-in session, named for its family identifier:

```text
.genoacms/security/sessions/8f14e45f-ceea-467a-9b1e-7a12c0e7a1d4.json
```

A record holds the **hash** of the session's current refresh token, never the token itself, so a
copy of this directory does not let anyone sign in as its users. Records are signed like every other
document — without that, write access to the bucket would be enough to mint a session.

Signing out deletes the record. So does presenting a refresh token that has already been used, which
is treated as a stolen session: the record goes and everyone holding a token for it, legitimate or
not, has to sign in again.

Expired records are harmless — the expiry is inside the signed payload, so an expired one grants
nothing whether or not anything has got around to deleting it. Deleting the directory signs everyone
out; nothing else is lost.

### `security/sign-in/`

The counters of [failed sign-ins](/guide/sessions#Failure-limits), and one object for each sign-in that
waits for its next step:

```text
.genoacms/security/sign-in/pending-<hash of its token>.json
```

A pending sign-in is signed, and holds the provider, the step it offers and the adapter's state. The
browser holds the token, and the object is named only by its hash. It expires ten minutes after the
first submission, and is deleted when the sign-in ends; an abandoned one stays, and grants nothing once
expired. Deleting the directory clears the failure counts and ends the sign-ins under way.

### `security/passkeys.json`

There only with [passkeys](/guide/passkeys): each person's passkeys, open setup link and email. Signed by
a key of its own, which is computed from the root seed and not listed in `keys/`. A passkey is stored as its public key, and a setup link as the hash of its token, so a copy of
this file lets nobody sign in.

It carries a `sequence`, and the secret `GENOACMS_PASSKEYS_SEQUENCE` holds the highest one seen, so an
older copy put back is detected. A document that does not verify, breaks its format, is older than that
mark, or is missing once it has existed is **damaged**: nobody signs in with a passkey until
`genoa passkey-reset` replaces it.

### `security/rejected/`

**This directory only exists if something went wrong.** When a document fails verification, GenoaCMS
copies it here with a timestamp before replacing it, so the evidence survives:

```text
.genoacms/security/rejected/roles-1755950000000.json
```

A file appearing here means the corresponding document could not be verified — because it was
edited outside GenoaCMS, corrupted, or signed by a key that has since been revoked. The instance
replaces it with an empty signed one and continues, which returns it to seed-administrator-only
until roles are rebuilt. The startup log names both paths.

:::note[Worth investigating, not deleting]
A rejected document is the only record of what was written. Read it before removing it — it is the
difference between "storage corrupted a file" and "someone edited our permissions".
:::

### `compositions/`

`compositions/entries/<name>` is the saved composition: its nodes and values, its preview URL and its undo history. It
is internal, so it is not signed, and it holds changes nobody has published yet.

`compositions/readables/<name>` is written by **building** the composition. It is signed, and it is the only one of
the three that a consumer reads.

`compositions/builds/<name>` is written with it, and holds a SHA-256 digest of the contents that were built.
The composition editor compares it with the saved composition when it opens, to decide whether to send your site a
[draft](/guide/consumer/#Previewing-drafts). It is not signed and nothing else reads it. Without it
the composition counts as changed until it is built again, as do compositions last built by an earlier version.

Deleting a composition removes all three.

## After a key rotation

Subordinate keys rotate on an interval, so over time `keys/public.json` lists more keys than it
started with, and `keys/public/` holds one more file. That is expected. Documents signed by an earlier key keep verifying, because the key
remains listed.

Rotating the **root** is different and is never automatic — see
[the CLI](/guide/cli).
