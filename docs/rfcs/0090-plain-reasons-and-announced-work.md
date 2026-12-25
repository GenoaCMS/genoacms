---
type: rfc
number: 90
title: Plain reasons, and work a screen reader hears of
status: auditing
commits: [02bc22e8, f3570f10]
audit: []
depends: [79, 87, 88, 89]
architecture: [architecture/authorization.md, architecture/passkeys.md, architecture/contracts/authentication.md]
changes: [ACCESS.CHANGE-1 compatible, PASSKEYS.KEY-9 compatible, PASSKEYS.KEY-10 compatible, PASSKEYS.KEY-12 compatible]
commit-subject: "fix(core): plain reasons for unreadable roles, and announced work (RFC-0090)"
---

# RFC-0090: Plain reasons, and work a screen reader hears of

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

Three leftovers of the passkey work are cleared away. `Roles and access` says in words that its data cannot be read
(ACCESS.F-21). A screen reader tells that core is working (PASSKEYS.F-4). Core loses a lookup that no session reaches any more.

```text
Before:  manifest/unreadable: .genoacms/security/roles.json
After:   The stored roles and accounts cannot be read right now. Try again in a moment.

Before:  the button turns to `Saving the passkey…`, and a screen reader is silent
After:   a screen reader says "Saving the passkey…"
```

## Specification

### Where the changes are

Amber is changed, red goes away, and the rest stays as it is.

```mermaid
flowchart LR
  person[A person]
  manager[Account manager]
  subgraph core [GenoaCMS core]
    own["My passkeys<br/>PASSKEYS.KEY-12"]
    page["Setup page<br/>PASSKEYS.KEY-9"]
    iam["Roles and access<br/>PASSKEYS.KEY-10, ACCESS.CHANGE-1"]
    manifests["Roles and accounts<br/>ACCESS.MANIFEST-1"]
    sessions["Renewing a session<br/>CONTRACT.SIGNIN-7"]
    recorded["The provider of the session"]
    every["Every provider in order"]
  end
  person --> own
  person --> page
  manager --> iam --> manifests
  sessions --> recorded
  sessions --> every
  classDef changed stroke:#9a6700,stroke-width:3px
  classDef removed stroke:#cf222e,stroke-width:3px,stroke-dasharray:4
  class own,page,iam changed
  class every removed
```

### Decisions

| Decision | Reason | Cost |
| :-- | :-- | :-- |
| Two texts for four reasons | Somebody at the screen can try again, or has to call an operator. The rest is for the operator | The exact reason is only in the log |
| The reason and its cause are logged | The screen no longer shows the reason, and the cause was lost before | One line for each try |
| The text of a button is repeated in an element of its own, which a screen reader watches | Browsers do not reliably tell a changed text of a button, and it cannot be pressed at that moment | The text stands in the page twice, once invisible |
| A failed write keeps its message, such as `Role not saved` | It says what matters: nothing was saved | It does not say why. The fault is logged with its reference |

### `architecture/authorization.md`

#### ACCESS.CHANGE-1 · Administration reads strictly and writes conditionally

The four reasons stay as they are for callers. Each is logged when it arises, `manifest/unreadable` with its cause.
Reading the stored agents (`agent-access.md` AGENT.ACCOUNT-2) to change them now fails with the same four reasons.
`Roles and access` never shows them. It says the text below as the answer to a form, and in place of the page, which still
answers 503. When only the stored agents cannot be read, the page stays a fault with a reference, as before:

| Reason | It says |
| :-- | :-- |
| `manifest/unreadable` | `The stored roles and accounts cannot be read right now. Try again in a moment.` |
| `manifest/not-json`, `manifest/unverified`, `manifest/invalid` | `The stored roles and accounts are damaged, and nothing was changed. An operator finds the reason in the log.` |

### `architecture/passkeys.md`

#### PASSKEYS.KEY-9, PASSKEYS.KEY-10 and PASSKEYS.KEY-12 · Announced work

While core works, the text of the button is also in an element with the role `status`, so that a screen reader says it.
The element is there before, and empty at any other time:

| Statement | Text |
| :-- | :-- |
| PASSKEYS.KEY-9 (adding the passkey), and `Add` of PASSKEYS.KEY-12 (my passkeys) | `Saving the passkey…` |
| PASSKEYS.KEY-10 (passkeys in Roles and access) | `Creating the link…` |
| `Remove` of PASSKEYS.KEY-12 | `Removing…` |

### `architecture/contracts/authentication.md`

CONTRACT.SIGNIN-7 (a refresh revalidates the session) stays word for word. Core asked every provider for a session without a
provider, which CONTRACT.SIGNIN-7 forbids. Nothing reached that code, because such a session ends first. It is removed.

### Scenarios

None changes.

## Non-goals

- CONTRACT.F-72, the damaged form. It is for later.
- The message of a store that a failed write of an agent still shows (`agent-access.md` AGENT.F-13). It needs a rule for every form that answers a thrown error.
- Saying why a role or an account could not be written.
- Announcing other changes of the interface. Toasts announce themselves.

## Critique

**Pros**
- Nobody reads a path of the bucket any more, and an operator finds a cause that was lost before.
- The code no longer holds a way to renew a session that the statements forbid.

**Cons & trade-offs**
- Six tests go away with the lookup, and three change. They held only code that nothing reached.
- An administrator who is also the operator has to look into the log for what the screen told before.

**Blindspots & missed edge cases**
- A damaged file is replaced by the next reading of anybody's permissions (ACCESS.MANIFEST-3). The second text is therefore rare, and gone as soon as permissions are read anew, after `grantCacheSeconds` at the latest (ACCESS.RESOLUTION-4).
- The page reads the stored agents twice, so a damaged file gives two log lines each time it is opened.
- Agents and accounts share the texts, because the reasons do not tell them apart. For damaged agents, the text speaks of accounts.
- Whether a screen reader says a text that stands for less than a moment depends on the program. The work here takes seconds.
- No test level uses a screen reader. The tests check the element it watches.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

All paths are under `packages/core/src/`.

- `logRefusedManifest(reason, cause?)` in `lib/script/authorization/manifests.server.ts`, new, writes `[genoacms:authorization] <reason>` with `console.error`, followed by `: <message of the cause>` when there is one.
- `loadManifest` in `lib/script/authorization/administration.server.ts` calls it once per refusal, with the cause for an unreadable one. What it returns stays.
- `readStoredAgentsForAdministration` in `lib/script/agents/manifest.server.ts` throws `manifest/unreadable: <path>: <message>` and `manifest/not-json: <path>` too, and calls it for each of the four. An absent file stays empty.
- `refusalMessage.ts` in `routes/(admin)/configuration/` gets the four prefixes `manifest/unreadable`, `manifest/not-json`, `manifest/unverified` and `manifest/invalid`.
- The action `updateAgent` there looks the agent up inside `answer`, so that its form says the text too.
- The `load` of `routes/(admin)/configuration/iam/+page.server.ts` answers `error(503, refusalMessage(result.reason, …))`.
- `revalidate` in `lib/script/auth/providers.server.ts` answers `null` without a provider, as for one the config does not hold. `lookUpInOrder` goes.

`PasskeyForm.svelte`, `RemovePasskey.svelte` and the form for a link in `iam/+page.svelte` hold this inside their form, beside
the button, at all times:

```svelte
<span class="sr-only" role="status">{saving ? 'Saving the passkey…' : ''}</span>
```

In `PasskeyForm`, it is `saving` and not `busy`: while the browser asks for the device, core does not work yet.

### Removed tests

These six of `lib/script/auth/providers.server.test.ts` go with the lookup:

- `CONTRACT.SIGNIN-7: revalidates a family without a provider against every provider in order`
- `CONTRACT.SIGNIN-7: a failure during the lookup in order fails the revalidation`
- `CONTRACT.SIGNIN-7: the lookup in order follows config order and stops at the first identity`
- `CONTRACT.SIGNIN-7: a failure in the lookup in order moves on to the next provider`
- `CONTRACT.SIGNIN-7: the lookup in order takes the first identity`
- `CONTRACT.SIGNIN-7: an invalid answer in the lookup in order is a failure that moves on to the next provider`

## Files

**Modify or create only**, under `packages/core/src/` except the last:

| File | Change |
| :-- | :-- |
| `lib/script/authorization/manifests.server.ts`, `administration.server.ts`, `lib/script/agents/manifest.server.ts` | The log lines, and the reasons for agents |
| `routes/(admin)/configuration/refusalMessage.ts`, `iam/+page.server.ts` | The two texts |
| `lib/components/passkey/PasskeyForm.svelte`, `routes/(admin)/configuration/passkeys/RemovePasskey.svelte`, `routes/(admin)/configuration/iam/+page.svelte` | They announce their work |
| `lib/script/auth/providers.server.ts` | The lookup goes |
| The test files below | The tests below |
| `.changeset/plain-reasons.md` | A patch for `core` |

## Tests

### `lib/script/authorization/signedManifests.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `ACCESS.CHANGE-1: a manifest that cannot be read is refused, and its cause logged` | Reading `roles.json` fails with `storage unreachable` | `loadAdministrationState` runs | `manifest/unreadable: <path>` as the reason, and one line with it and the cause |
| `ACCESS.CHANGE-1: a damaged manifest is refused, and the reason logged: $name` | `users.json` that is no JSON, is not signed, or has an invalid payload | `loadAdministrationState` runs | Its reason, one line with the same reason, and the file unchanged |

### `lib/script/agents/manifest.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `ACCESS.CHANGE-1, AGENT.ACCOUNT-2: stored agents that cannot be read are refused, and the reason logged: $name` | An `agents.json` that cannot be read, is no JSON, is not signed, or has an invalid payload | `readStoredAgentsForAdministration` | It rejects with the reason of ACCESS.CHANGE-1 for this path, and one line holds the reason. The file is unchanged |

### `routes/(admin)/configuration/refusalMessage.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `ACCESS.CHANGE-1: unreadable or damaged roles and accounts are told in words: $reason` | Each of the four reasons, with a path and a detail | `refusalMessage` | The text of ACCESS.CHANGE-1 |

### `routes/(admin)/configuration/iam/page.server.test.ts` (unit)

The existing test `ACCESS.CHECK-3, ACCESS.CHANGE-1: /configuration/iam answers 503 for unreadable manifests even when agents or resources fail`
expects the second text of ACCESS.CHANGE-1 in place of the reason.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `ACCESS.CHANGE-1: a form for an agent answers the reason: $name` | An `agents.json` that is no JSON | `updateAgent`, `reissueAgentToken` and `revokeAgent` are submitted | 409 with `manifest/not-json: <path>`, and the file unchanged |
| `ACCESS.CHANGE-1: the page says that roles and accounts cannot be read` | Reading `roles.json` fails | The page loads | 503 with the first text of ACCESS.CHANGE-1 |

### `routes/passkey/passkey.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-9: a screen reader is told that the passkey is being saved` | An open link, a `create` and an `add` that have not answered | The button, then `create` answers, then `add` refuses | One element with the role `status`, not hidden from a screen reader: empty before and while the browser asks, then `Saving the passkey…`, then empty again |

### `routes/(admin)/configuration/passkeys/passkeys.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-12: a screen reader is told what core works on: $name` | Two passkeys, and an `add` or a `remove` that has not answered | `Add`, or `Remove` of the second passkey, then core refuses | Three empty elements with the role `status` before. The one of the pressed button says `Saving the passkey…` or `Removing…`, and is empty again after |

### `routes/(admin)/configuration/iam/passkeyAccounts.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PASSKEYS.KEY-10: a screen reader is told that the link is being made` | Two passkey accounts, and a `createSetupLink` that has not answered | The button of the second, then core answers | Two empty elements with the role `status` before. The second says `Creating the link…`, and is empty again after |

### `lib/script/auth/providers.server.test.ts` (unit)

The six tests that Implementation names are removed.
`CONTRACT.SIGNIN-7: with no provider configured, a family without one revalidates as null` becomes the row below.
`CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-7: an identity is passed on exactly as the provider returned it` and `CONTRACT.SIGNIN-7: the subject reaches getIdentity verbatim`
lose their call without a provider.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-7: a family without a provider asks none` | Two providers that know the subject | It is revalidated without a provider | `null`, and no provider was called |

## Steps

1. The tests above. New ones that fail today are marked `it.fails`. Removals and changed assertions come with the code.
2. The code. Remove the markers.
3. The changeset, then the architecture documents made current.

## Verification

| Command | Expected |
| :-- | :-- |
| `pnpm --filter @genoacms/core exec vitest run --project browser` | Every test passes |
| `pnpm --filter @genoacms/core exec vitest run --project '!browser'` | Every test passes |
| `pnpm --filter @genoacms/core run check && pnpm run lint && pnpm --filter @genoacms/core run build` | Passes |
| `grep -rn "lookUpInOrder" packages/core/src` | Nothing |
| `node docs/tools/check-docs.mjs docs` | 0 errors |

A falsification audit covers ACCESS.CHANGE-1, PASSKEYS.KEY-9, PASSKEYS.KEY-10 and PASSKEYS.KEY-12 before the RFC is `implemented`.
