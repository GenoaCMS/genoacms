---
type: rfc
number: 82
title: A session that cannot be read stays
status: auditing
commits: [152881f9, 1e76a5a0]
audit: []
depends: [81]
architecture: [architecture/contracts/authentication.md]
changes: [CONTRACT.SIGNIN-7 compatible]
commit-subject: "fix(core): a storage outage no longer signs people out (RFC-0082)"
---

# RFC-0082: A session that cannot be read stays

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

A session renews about every 15 minutes, and core reads it from the bucket to do so. When that read fails for
a moment, core takes the session for one that does not exist and clears the cookie (CONTRACT.F-74). The person is signed
out, though the session is still stored. From now on that request fails, and the next one carries on.

| The session | Before | After |
| :-- | :-- | :-- |
| cannot be read | the cookie is cleared, sign in again | this request fails, the session and the cookie stay |
| is not stored, or does not verify | the cookie is cleared, sign in again | the same |

## Specification

### `architecture/contracts/authentication.md`

#### CONTRACT.SIGNIN-7 · A refresh revalidates the session

When the session family, or the key that signed it, cannot be read, the request fails and the family and the
cookie are left unchanged, as when the provider fails. Only a family that is not stored, or that does not
verify, is no session: core then clears the cookie.

### Scenarios

None changes.

## Non-goals

- A message of its own for this failure. It is answered as every unexpected one, with 500 and a reference (`shell.md` SHELL.PAGE-2).
- Carrying on without the session record. Core could not tell a revoked session from a live one.

## Critique

**Pros**
- Nobody loses their session to a moment of bad luck.
- Sessions follow the rule that pending sign-ins, counters and accounts already follow.

**Cons & trade-offs**
- During an outage, a person whose access token has expired gets an error on every page, `/` and `/login` included. Before, those two were shown, but nobody could sign in there either, because CONTRACT.SIGNIN-8 needs the same bucket.
- That person cannot sign out then either: the cookie stays until the storage answers. With a valid access token, signing out clears the cookie, and the stored session stays, as before.

**Blindspots & missed edge cases**
- An adapter that reports a missing object as another error than `ObjectNotFoundError` now shows an error where it signed out. The storage contract forbids that (`contracts/storage.md` CONTRACT.STORAGE-16), and the conformance suite checks it. On AWS, an account without `s3:ListBucket` gets "access denied" for a missing object, so it needs that permission.
- When the write of the renewed session succeeds but its answer is lost, the browser keeps the old token. Its next renewal reads as reuse and ends the session. That is rare, and was so before.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

In `packages/core/src/lib/script/auth/session.server.ts`, `loadFamily` reads through a function of its own:

```ts
// CONTRACT.SIGNIN-7: undefined when the object is not found; any other error of the read or its stream is thrown
async function storedText (familyId: string): Promise<{ text: string, version?: string } | undefined>
```

`isNotFound` comes from `@genoacms/contracts/storage`. `refreshSession` and `renewSession` stay as they are: an
error passes through both before the cookie is touched.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/core/src/lib/script/auth/session.server.ts` | `storedText`, `parsedJSON`, `loadFamily` |
| `packages/core/src/lib/script/auth/session.server.test.ts` | The tests below |
| `.changeset/session-outage.md` | A patch for `core` |

## Tests

### `packages/core/src/lib/script/auth/session.server.test.ts` (unit)

Those marked † pass before the change too.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-7: a session that cannot be read fails the refresh and stays as it was: $name` | A session, and a read that fails, that the storage denies, or whose connection breaks | It is refreshed | It throws that error, asks no provider, and the stored session is as before. The next refresh succeeds |
| `CONTRACT.SIGNIN-7: a session whose signing key cannot be read fails the refresh and stays as it was` † | A session, and a key that cannot be read | It is refreshed | It throws that error, and the next refresh succeeds |
| `CONTRACT.SIGNIN-7: a session that is $name is no session` † | A session object that is absent, no JSON, or not signed | It is refreshed | `unknown-session` |
| `CONTRACT.SIGNIN-7: a signed session that is not a whole one is no session` † | A session object core signed, with fields missing | It is refreshed | `unknown-session` |
| `CONTRACT.SIGNIN-7: a request during a storage outage fails and keeps the cookie, and the next one is signed in` | A cookie with an expired access token, and one failing read | Two requests are authenticated | The first throws and leaves the cookie, the second is signed in |

## Steps

1. The tests above. Those without † are marked `it.fails`.
2. The code. Remove the markers. No assertion changes.
3. The changeset.
4. Make the architecture documents current.

## Verification

| Command | Expected |
| :-- | :-- |
| `pnpm --filter @genoacms/core exec vitest run src/lib/script/auth` | Every test passes |
| `pnpm --filter @genoacms/core run check && pnpm run lint` | Passes |
| `node docs/tools/check-docs.mjs docs` | 0 errors |

A falsification audit covers CONTRACT.SIGNIN-7 before the RFC is `implemented`.
