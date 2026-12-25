---
type: rfc
number: 83
title: The session a cookie may name
status: auditing
commits: [577b12d7, 806f54b6]
audit: []
depends: [82]
architecture: [architecture/contracts/authentication.md]
changes: [CONTRACT.SIGNIN-19 added]
commit-subject: "fix(core): a session cookie names a session and no other object (RFC-0083)"
---

# RFC-0083: The session a cookie may name

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

Anyone can delete any JSON file of the default bucket, without signing in (CONTRACT.F-75). Signing out deletes the
session that the cookie names, and core never checked that name. A forged cookie can name another file, for
example the roles manifest or a component. From now on core accepts only names of the form it makes itself.

| The cookie names | Before | After |
| :-- | :-- | :-- |
| a session core made | the session is renewed, or ended on sign-out | the same |
| anything else, such as `../roles` | a sign-out deletes that file | no file is touched, the cookie is cleared |

## Specification

### `architecture/contracts/authentication.md`

#### CONTRACT.SIGNIN-19 · The session a cookie may name

The session cookie is not signed, so anyone can write one. Core takes a session identifier from it only when
it has the form of those core makes: a UUID in lowercase, as `crypto.randomUUID()` returns it.

A cookie with any other identifier is read as one without a refresh token: its access token alone decides
whether the request is signed in. Core reads, writes and deletes no session object for it, and a sign-out
clears the cookie. To the session store, such an identifier names no session, whoever passes it.

### Scenarios

None changes.

## Non-goals

- Signing the cookie. An identifier of the right form names a session object and nothing else, and guessing one is not feasible.
- Asking for the refresh token at sign-out. Whoever knows a session's identifier could end that session, but identifiers are random and known to its cookie only.
- Restoring files that were deleted this way. The bucket's own versions are the way back.

## Critique

**Pros**
- Closes the hole for every storage adapter, because the check comes before any of them.
- Sessions that are open now continue: every release made its identifiers this way.

**Cons & trade-offs**
- The rule is checked twice, in the cookie and in the store. The second check costs one line, and protects against a later caller that takes an identifier from elsewhere.

**Blindspots & missed edge cases**
- A deletion made through this hole leaves no activity entry, because an anonymous sign-out records none. Core cannot tell an operator whether it was used; the bucket's access logs can, where they are on.
- Changing how identifiers are made later must also change the check, or everybody is signed out.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

In `packages/core/src/lib/script/auth/session.ts`:

```ts
/** Whether a value has the form of the identifiers startSession makes (CONTRACT.SIGNIN-19). */
function isFamilyId (value: unknown): value is string
```

- `unpackSessionCookie` keeps the refresh token and the identifier only when `isFamilyId` accepts the identifier.
- `familyPath` in `session.server.ts` throws `ObjectNotFoundError` for any other identifier, so the store treats it as a session that does not exist.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/core/src/lib/script/auth/session.ts` | `isFamilyId` |
| `packages/core/src/lib/script/auth/sessionCookie.ts` | `unpackSessionCookie`, and the comment that said a forged identifier is harmless |
| `packages/core/src/lib/script/auth/session.server.ts` | `familyPath` |
| `packages/core/src/lib/script/auth/sessionId.server.test.ts` | The tests below |
| `packages/core/src/lib/script/auth/auth.server.test.ts`, `signIn.server.test.ts` | The made-up identifiers become UUIDs. No assertion changes |
| `packages/core/src/lib/script/auth/session.server.test.ts` | The fixture `family-older` becomes a UUID. No assertion changes |
| `.changeset/session-identifier.md` | A patch for `core` |

## Tests

### `packages/core/src/lib/script/auth/sessionId.server.test.ts` (unit)

They run the real cookie, sign-out and session store over a storage that records every object it is asked for.
It holds the roles manifest, a session, an object in a folder below the sessions, and one outside
`.genoacms`. `$name` is one of twelve identifiers: three that climb out, one that goes down a folder, two with a
line break, one in capitals, a word, and four of hexadecimal digits in another form. Those marked † pass before
the change too.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-19: signing out with one that $name touches no object and clears the cookie` | A cookie with that identifier | `logout` | The storage is asked for nothing, every object remains, and the cookie is gone |
| `CONTRACT.SIGNIN-19: a request with one that $name is anonymous and touches no object` | The same cookie, its access token expired | `authenticateRequest` | `undefined`, and the storage is asked for nothing |
| `CONTRACT.SIGNIN-19: a request with a valid access token and one that $name is signed in` † | The same cookie with a valid access token | `authenticateRequest` | The user of the token, the storage is asked for nothing, and the cookie is as before |
| `CONTRACT.SIGNIN-19: the cookie keeps its access token without one that is $name` † | A cookie whose identifier is a list, a number, an object or `null` | It is unpacked | Only the access token is left |
| `CONTRACT.SIGNIN-19: the cookie keeps its access token without one that $name` | A packed cookie with that identifier | It is unpacked | Only the access token is left |
| `CONTRACT.SIGNIN-19: to the session store, one that $name names no session, and it touches no object` | That identifier | It is loaded, refreshed and revoked in the store itself | `undefined`, `unknown-session`, no error, and the storage is asked for nothing |
| `CONTRACT.SIGNIN-19: signing out with one core made deletes that session and nothing else` † | A cookie naming the stored session | `logout` | That session is gone, every other object remains |

## Steps

1. The tests above, and the made-up identifiers. Those without † are marked `it.fails`.
2. The code. Remove the markers. No assertion changes.
3. The changeset.
4. Make the architecture documents current.

## Verification

| Command | Expected |
| :-- | :-- |
| `pnpm --filter @genoacms/core exec vitest run src/lib/script/auth` | Every test passes |
| `pnpm --filter @genoacms/core run check && pnpm run lint` | Passes |
| `node docs/tools/check-docs.mjs docs` | 0 errors |

A falsification audit covers CONTRACT.SIGNIN-19 before the RFC is `implemented`.
