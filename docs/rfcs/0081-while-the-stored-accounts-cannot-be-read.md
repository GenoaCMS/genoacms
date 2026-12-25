---
type: rfc
number: 81
title: While the stored accounts cannot be read
status: auditing
commits: [ad5287fa, 2f6b9b22]
audit: []
depends: [56, 79]
architecture: [architecture/contracts/authentication.md, architecture/authorization.md, architecture/agent-access.md]
changes: [CONTRACT.SIGNIN-5 compatible, ACCESS.CHECK-2 compatible, AGENT.ACCOUNT-6 compatible]
commit-subject: "fix(core): people are not taken for unknown while the accounts cannot be read (RFC-0081)"
---

# RFC-0081: While the stored accounts cannot be read

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

The stored accounts can be unreadable for a moment, or their file can turn out damaged. GenoaCMS then takes
everybody who is not declared in the config for somebody it does not know, and says so (CONTRACT.F-73, ACCESS.F-20). From now
on it says that it cannot tell. Nobody gains access, and people and agents declared in the config work as before.

| Who | Before | After |
| :-- | :-- | :-- |
| signs in with the right password | the details are wrong, and one failure more | signing in does not work right now, and nothing is counted |
| is signed in | `401 unauthenticated` | `503`, their permissions cannot be read right now |
| an agent | every tool call is denied, and each denial recorded | `503`, and nothing is recorded |

## Specification

### Decisions

| Decision | Reason | Cost |
| :-- | :-- | :-- |
| One rule: a principal not known while only the declarations are in effect cannot be told | It holds for a manifest that cannot be read and for one that is rejected (ACCESS.MANIFEST-3). The reading after a rejection decides, because the manifest is replaced | — |
| Sign-in answers `sign-in-unavailable`, which exists | It is what a provider that cannot be reached gives | It tells whoever has the right password that it is right, for as long as it lasts |
| The whole admin area answers 503, not only the pages that need a permission | Without permissions, the navigation and the dashboard would be empty and look like an account without rights | A person sees nothing of the admin area in that time. They could do nothing there either |

### `architecture/contracts/authentication.md`

#### CONTRACT.SIGNIN-5 · Sign-in

The table of answers gets one row, between the known `Identity` and any other:

| Answer | Outcome |
| :-- | :-- |
| an `Identity` the authorization data does not know while only the declarations are in effect (`authorization.md` ACCESS.DECLARATION-3) | `sign-in-unavailable` |

CONTRACT.SIGNIN-9 (recording failures) and CONTRACT.SIGNIN-16 (steps) stay as they are and now cover this case: the outcome
records nothing, and a pending step is kept.

### `architecture/authorization.md`

#### ACCESS.CHECK-2 · No principal, no operation

While only the declarations are in effect (ACCESS.DECLARATION-3), a principal that is not known gets 503 from every page of
the admin area and every gated operation outside `/mcp`. Nothing runs, and the message is:

```text
Your permissions cannot be read right now. Try again in a moment.
```

A request without a session, and a principal that is not known at any other time, get 401 as before. Three
remote functions answered both as a failure of their own, with status 200. They now answer 401 and 503 too:
saving a component's code, publishing a component, and asking which pages use it.

### `architecture/agent-access.md`

#### AGENT.ACCOUNT-6 · An agent's authority

While only the declarations are in effect, every request to `/mcp` of an agent that is not known answers 503
without a body, a malformed one included. That is each stored agent, and a declared one without roles.
Nothing is denied or recorded.

### Scenarios

None changes.

## Non-goals

- Letting stored accounts in. ACCESS.DECLARATION-3 stays: only declared people are known then.
- Trying the reading again within a request. Storage adapters do that themselves.
- CONTRACT.F-72, the damaged form.

## Critique

**Pros**
- People and agents read the truth, and nobody is locked out by trying again.
- The activity record no longer fills with denials nobody caused.
- One rule in three places, on a member the resolution already has.

**Cons & trade-offs**
- Somebody trying passwords can tell a right one from a wrong one by the message while it lasts. It opens nothing, because nobody not declared is let in. The wrong ones still count.
- The same goes for a right code at a second step. An account its provider disabled can be told from one that works too, because it still reads as wrong details.
- A signed-in person sees no way to sign out while it lasts, because the navigation is not there. To sign in as somebody declared in the config, they need another browser or a private window.
- A 503 invites agents to try again. That is right here, and each try reads the bucket.

**Blindspots & missed edge cases**
- A person nobody has an account for, but whom the provider knows, reads that signing in is unavailable too. Core cannot tell the two apart then.
- After a damaged `users.json` was replaced, its accounts are gone. The next attempt of such a user reads as wrong details, which is true then.
- The answer after a rejected manifest is kept for `grantCacheSeconds`, 30 by default (ACCESS.RESOLUTION-4). A signed-in person or an agent therefore gets the 503 that long, though the next reading would answer.
- After a code from an app, the step is kept. Google takes a code only once, so the user has to start again.
- A page that was open before keeps what it shows. Only its next request answers 503.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

All paths are under `packages/core/src/`. Nothing new is logged: `resolvePrincipal` already reports why (ACCESS.DECLARATION-3).

- `resolveSubject` in `lib/script/authorization/resolution.ts` sets `context.fromDeclarationsOnly` for a principal it does not know too, as it does for a known one.
- `admit` in `lib/script/auth/signIn.server.ts` passes what `admissionFailure` answers to `failStep`, without `retry`.
- `attachPrincipal` in `hooks.server.ts` sets `locals.authUnavailable = true` for `'unavailable'`, and leaves `locals.auth` out.
- `requireAuthContext` and the load of `routes/(admin)/+layout.server.ts` call `refuseWhileUnavailable`, the layout after its redirect.
- `contextOf` in `routes/mcp/+server.ts` answers a `Response` with status 503 for `'unavailable'`. `POST` asks for it before it parses the message.
- The three remote functions call `requireAuthContext` before their `try`.
- The save and publish buttons show a thrown error through `shownMessageOf`, because an `HttpError` prints as JSON.
- Signing out records the person of `locals.user`, so ACTIVITY.RECORD-3 (sessions) holds without `locals.auth` too.

```ts
// lib/script/auth/signIn.server.ts — CONTRACT.SIGNIN-5, ACCESS.DECLARATION-3
function admissionFailure ({ known, context }: Resolution): SignInFailure | undefined

// lib/script/authorization/grants.server.ts — ACCESS.CHECK-2, ACCESS.DECLARATION-3
async function getAuthContext (subject: string): Promise<AuthContext | 'unavailable' | undefined>

// lib/script/authorization/request.server.ts — ACCESS.CHECK-2: throws the 503
function refuseWhileUnavailable (locals: App.Locals): void

// lib/script/shownMessage.ts: `body.message` of an HttpError, `message` of an Error, else the text
function shownMessageOf (error: unknown): string

// routes/+page.server.ts — ACTIVITY.RECORD-3, ACTIVITY.RECORD-6
function personOf (user: App.Locals['user'], address: string): Actor | undefined
```

## Files

**Modify or create only**, under `packages/core/src/` except the last:

| File | Change |
| :-- | :-- |
| `lib/script/authorization/resolution.ts` | `deniedResolution` takes `fromDeclarationsOnly` |
| `lib/script/auth/signIn.server.ts` | `admissionFailure` |
| `lib/script/authorization/grants.server.ts` | `'unavailable'` |
| `lib/script/authorization/request.server.ts` | `refuseWhileUnavailable` |
| `hooks.server.ts`, `app.d.ts` | `locals.authUnavailable` |
| `routes/(admin)/+layout.server.ts` | The 503 |
| `routes/mcp/+server.ts` | The 503 |
| `routes/(admin)/components/editor/[componentId]/save.remote.ts`, `routes/(admin)/components/registrar/[componentId]/publish.remote.ts`, `lib/script/components/dependents.remote.ts` | The principal is asked for outside the `try` |
| `lib/script/shownMessage.ts` | New: `shownMessageOf` |
| `SaveComponent.svelte`, `PublishComponent.svelte`, each beside its remote function | `shownMessageOf` |
| `routes/+page.server.ts` | `personOf` |
| `lib/script/auth/signIn.server.test.ts`, `lib/script/activity/denials.server.test.ts`, `hooks.server.test.ts`, `routes/mcp/server.test.ts` | Tests below |
| `lib/script/authorization/grants.server.test.ts`, `lib/script/authorization/request.server.test.ts`, `lib/script/shownMessage.test.ts`, `routes/page.server.test.ts`, `routes/(admin)/layout.server.test.ts` | New: tests below |
| `.changeset/unreadable-accounts.md` | A patch for `core` |

## Tests

Those marked † pass before the change too. They keep the fix from hiding real refusals.

### `lib/script/auth/signIn.server.test.ts` (unit)

All but the first two use the real resolution and the real limits over memory storage.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-9: an identity not known from the declarations alone is unavailable and not recorded` | A resolution with `known: false` and `fromDeclarationsOnly: true` | The right password is submitted | `sign-in-unavailable`, no failure recorded, no cookie and no session |
| `CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-9, CONTRACT.SIGNIN-16: an identity not known from the declarations alone keeps the step` | A pending sign-in, and the same resolution | The right code is submitted | `sign-in-unavailable`, the cookie and the pending sign-in stay, no failure recorded, no session |
| `CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-9, ACCESS.DECLARATION-3: while %s cannot be read, somebody not declared is not refused`, for `roles.json` and `users.json` | Reading that manifest fails | The right password is submitted | `sign-in-unavailable`, no counter object, no session |
| `CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-9, ACCESS.MANIFEST-3: while the keys of the manifests cannot be read, a stored account is not refused and nothing is replaced` | Both manifests signed, the second with the account, and a key resolution that throws | The right password is submitted | `sign-in-unavailable`, no counter object, no session, and `roles.json` as it was |
| `CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-9, ACCESS.MANIFEST-3: the reading that rejects a manifest refuses no stored account` | A damaged `roles.json`, and a signed `users.json` with the account | The right password is submitted twice | `sign-in-unavailable` and no counter object, then signed in |
| `CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-9: with every manifest readable, somebody unknown is refused and recorded` † | Every manifest can be read, and none knows the user | The right password is submitted | `invalid-credentials`, and a counter object is stored |

### `lib/script/authorization/grants.server.test.ts` (unit)

The real resolution over memory storage, a stored account with a role, and a declared one.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `ACCESS.RESOLUTION-3, ACCESS.CHECK-2: a known principal gets its grants, and an unknown one nothing` † | Both manifests can be read | The context of the account and of a stranger is asked for | Its grants, and `undefined` |
| `ACCESS.CHECK-2, ACCESS.DECLARATION-3: while %s cannot be read, a stored account is unavailable and a declared one works`, for both manifests | Reading that manifest fails | The context of both is asked for | `'unavailable'`, and the declared one's grants |
| `ACCESS.CHECK-2, ACCESS.MANIFEST-3: the reading that rejects roles.json takes no stored account for an unknown one` | A damaged `roles.json` | The account's context is asked for twice | `'unavailable'`, then the account without grants |
| `ACCESS.CHECK-2, ACCESS.MANIFEST-3: the reading that rejects users.json cannot tell, and the next one can` | A damaged `users.json` | The account's context is asked for twice | `'unavailable'`, then `undefined` |

### `lib/script/authorization/request.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `ACCESS.CHECK-2: a request without a known principal is answered 401` † | Locals that are empty, and with a user only | `requireAuthContext` is called | 401 `unauthenticated` for both |
| `ACCESS.CHECK-2: a request whose permissions cannot be read is answered 503` | Locals with a user and `authUnavailable` | `requireAuthContext` is called | 503 with the message of ACCESS.CHECK-2 |
| `ACCESS.CHECK-2: a known principal is handed on` † | Locals with `auth` | `requireAuthContext` is called | That context |

### `hooks.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `ACCESS.CHECK-2: is told apart from an unknown one` | A session, and a context that is `'unavailable'`, then `undefined` | `handle` runs | `locals` with the user and `authUnavailable: true`, then with the user only |
| `ACCESS.CHECK-2, ACCESS.DECLARATION-3: a declared person is attached while only the declarations are in effect` † | A session, and a context with `fromDeclarationsOnly: true` | `handle` runs | `locals.auth` is that context, and `authUnavailable` is absent |

### `routes/(admin)/layout.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-12: a request without a session goes to the start page` † | Empty locals | The layout loads | 303 to `/` |
| `ACCESS.CHECK-2: every page answers 503 while the permissions cannot be read` | A user and `authUnavailable` | The layout loads | 503 with the message of ACCESS.CHECK-2 |
| `ACCESS.CHECK-2: a principal nobody knows still gets the page, without grants` † | A user only | The layout loads | The user, and no grants |
| `ACCESS.CHECK-4: a known principal gets its grants` † | A user and `auth` | The layout loads | The user and the grants |

### `routes/mcp/server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGENT.ACCOUNT-6, ACCESS.DECLARATION-3: while %s cannot be read, a stored agent is answered 503 and no denial is recorded`, for `roles.json` and `users.json` | A stored and a declared agent, a logging provider, and reading that manifest fails | The stored agent calls a tool, lists the tools, initializes, sends a notification, malformed JSON and a batch. The declared one calls the tool | 503 with an empty body for each and no record, and the tool's answer |
| `AGENT.ACCOUNT-6: an agent without roles is answered, and denied what it asks for` † | A declared agent without roles | It lists the tools and calls one | 200, and an error of the tool |

### `lib/script/activity/denials.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `ACCESS.CHECK-2: %s answers the status, not a failure of its own`, for `saveComponentRemote`, `publishComponentRemote` and `pagesPinningComponent` | Locals with `authUnavailable`, then empty ones | The function is called | It throws 503 with the message of ACCESS.CHECK-2, then 401 `unauthenticated`. Nothing is recorded |

### `lib/script/shownMessage.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `ACCESS.CHECK-2: the message of an HTTP error, not its JSON` | SvelteKit's `error(503, …)` | `shownMessageOf` is called | Its message |
| `ACCESS.CHECK-2: the message of any other error, and the text of anything else` | An `Error`, and a string | `shownMessageOf` is called | The message, and the string |

### `routes/page.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `ACTIVITY.RECORD-3: is recorded for the person of the session, whether their permissions can be read or not` | A user with `authUnavailable`, then with `auth` | The action `logout` runs | `logout` gets the person with principal key, email and address both times, and 303 to `/` |
| `ACTIVITY.RECORD-3: is not recorded without a session` † | Empty locals | The action `logout` runs | `logout` gets no actor |

## Steps

1. The tests above. Those without † are marked `it.fails`.
2. The code. Remove the markers. No assertion changes.
3. The changeset.
4. Make the architecture documents current.

## Verification

| Command | Expected |
| :-- | :-- |
| `pnpm --filter @genoacms/core run test` | Every unit test passes |
| `pnpm --filter @genoacms/core run check && pnpm run lint` | Passes |
| `node docs/tools/check-docs.mjs docs` | 0 errors |

A falsification audit covers every statement in `changes` before the RFC is `implemented`.
