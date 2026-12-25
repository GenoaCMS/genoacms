---
type: rfc
number: 85
title: The passkey step
status: auditing
commits: [6ba5d22b, ec9203e5]
audit: []
depends: [79]
architecture: [architecture/contracts/authentication.md]
changes: [CONTRACT.SIGNIN-18 added, CONTRACT.SIGNIN-2 compatible, CONTRACT.SIGNIN-5 compatible]
commit-subject: "feat: an authentication adapter can ask for a passkey (RFC-0085)"
---

# RFC-0085: The passkey step

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

An authentication adapter can now answer with a second kind of step: use a passkey. The login page asks the
browser for one, and core hands the browser's answer to the adapter. Nobody can sign in with a passkey yet,
because no provider offers the step. The next RFC adds core's own provider, which will.

```text
First screen                    The step, shown by this RFC           When no passkey was used

[ Sign in with a passkey ]  →   (the browser asks at once)       →    No passkey was used. Press the
                                [      Use a passkey      ]           button to try again
                                [       Start again       ]           [      Use a passkey      ]
```

An adapter offers it like any other step:

```ts
return {
  state: challenge,
  options: [{ id: 'passkey', label: 'Use a passkey', step: { kind: 'webauthn', request: { challenge, rpId: 'cms.example.com' } } }]
}
// and later: respond({ option: 'passkey', values: {}, state: challenge, credential })
```

## Specification

### Where the changes are

Green is new, amber is changed, and the rest stays as it is.

```mermaid
flowchart LR
  browser[The browser's passkey dialog]
  subgraph core [GenoaCMS core]
    page["Login page<br/>CONTRACT.SIGNIN-18"]
    signin["Sign-in<br/>CONTRACT.SIGNIN-5"]
    pending[Pending sign-ins]
  end
  contract["Authentication contract<br/>CONTRACT.SIGNIN-2, CONTRACT.SIGNIN-18"]
  adapter[An adapter that offers the step]
  page -->|the request| browser
  browser -->|the credential| page
  page --> signin
  signin --> pending
  signin -->|the credential, not judged| contract
  contract --> adapter
  classDef new stroke:#1a7f37,stroke-width:3px
  classDef changed stroke:#9a6700,stroke-width:3px
  class page,signin,contract changed
```

### Decisions

| Decision | Reason | Cost |
| :-- | :-- | :-- |
| Core does not judge the credential | Whether it is right depends on keys that only the provider has | Every provider that offers the step has to check it completely |
| The browser asks as soon as the step is shown | The person has just pressed a button that says passkey | Some browsers refuse without a click. The page then asks for one |
| The contract declares the W3C types itself | An adapter's build may not know the browser's types | They have to follow the standard by hand |

### `architecture/contracts/authentication.md`

#### CONTRACT.SIGNIN-2 · Signing in, step by step

CONTRACT.SIGNIN-18 adds a second kind of `Step`, and `credential` to a `Submission`.

#### CONTRACT.SIGNIN-5 · Sign-in

Core calls `respond` with the fields of the form and nothing else, or for a `webauthn` step with the credential instead.

#### CONTRACT.SIGNIN-18 · The webauthn step

```ts
interface WebAuthnStep { readonly kind: 'webauthn', readonly request: PublicKeyCredentialRequestOptionsJSON }

type Step = FormStep | WebAuthnStep

interface Submission {
  readonly option: string
  readonly values: Readonly<Record<string, string>>
  readonly state?: string
  readonly credential?: AuthenticationResponseJSON
}
```

A challenge may offer a `webauthn` step, also beside forms. `PublicKeyCredentialRequestOptionsJSON` and
`AuthenticationResponseJSON` are the types of W3C Web Authentication Level 3, and
`@genoacms/contracts/authentication` exports them. `isChallenge` accepts a `webauthn` step whose `request` is
an object with a non-empty string `challenge`.

A first screen may not offer one, because its `request` needs a new random challenge each time. A provider whose
`signIn` holds one is left out as one that does not follow CONTRACT.SIGNIN-2 (CONTRACT.SIGNIN-15).

**In the browser.** The page hands `request` unchanged to `navigator.credentials.get()`, converted with
`PublicKeyCredential.parseRequestOptionsFromJSON()`. It does so as soon as the step is shown, and again whenever the
user presses the button with the option's label. A new request ends the one before it, and so does leaving the
step. After a failure that keeps the step (CONTRACT.SIGNIN-16), only the button starts it again. The button is
disabled while a credential is submitted.

| What comes of it | The page |
| :-- | :-- |
| a credential | submits it |
| the browser lacks one of the functions, or `toJSON()` of the credential | says `This browser cannot use a passkey here. Try another browser, or another way to sign in` |
| anything else: the user cancels, the time runs out, no passkey fits | says `No passkey was used. Press the button to try again` |

Nothing is submitted unless the browser gave a credential. The step needs JavaScript, and without it the page says so. The other options
and starting again work without it.

**In core.** The credential's `toJSON()` arrives as JSON text, and `respond` gets it parsed and unchanged as
`credential`, with `values` empty. Core does not judge it: whether it is a valid answer to `request` is the
provider's to decide. A submission of this step whose `credential` is missing or is not a JSON object is refused as one
that lacks a field (CONTRACT.SIGNIN-5). The submission of a form never carries a `credential`.

### Scenarios

`authentication.md` CONTRACT.J-1i describes the whole sign-in with a passkey. A test walks it once a provider offers the step.

## Non-goals

- A provider that signs people in with passkeys, and storing them (`passkeys.md`).
- Offering passkeys in the autofill of the email field. It needs a request on the first screen, which CONTRACT.SIGNIN-18 rules out.
- A conformance check of the step. The suite has no passkey to answer with.

## Critique

**Pros**
- Identity services that check passkeys themselves can use the same step, as a second factor too.

**Cons & trade-offs**
- An adapter written against the older types and reading `option.step.fields` of a challenge no longer compiles until it looks at `kind`. No adapter is known to do so.
- "No passkey was used" covers a cancelled dialog and a wrong `rpId` alike, because browsers hide the difference from pages on purpose. The error is written to the browser's console.

**Blindspots & missed edge cases**
- Some password managers answer in the browser's place. One whose credential has no `toJSON()` gets the message about the browser.
- The conformance suite compares what a known and an unknown email are offered. An adapter that takes an email alone and answers with a passkey step fails that check, because each `challenge` is new. The suite has to change when the first such adapter exists.
- The step needs HTTPS or `localhost`. Over plain HTTP the browser lacks the functions, and the message sends the person to another browser, which does not help.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

### Contract

`packages/contracts/src/authentication/types.d.ts` declares `WebAuthnStep`, `PublicKeyCredentialRequestOptionsJSON` and
`AuthenticationResponseJSON`, and `index.d.ts` exports them. `isChallenge` in `index.js` accepts the step.

### Core, on the server

- `submissionOf` reads the posted member `credential` for a `webauthn` step. `identifierIn`, `asksForPassword` and `keptValues` answer `null`, `false` and `{}` for it.
- `namedOption` keeps `kind` and `request` of a `webauthn` step.
- `firstScreenOf` answers `undefined` when an option of `signIn` is no form.

### Core, in the browser

`packages/core/src/lib/script/auth/webauthn.ts`:

```ts
type PasskeyAnswer = { outcome: 'answered', credential: unknown } | { outcome: 'unsupported' } | { outcome: 'not-used' }

/** Asks the browser for a passkey (CONTRACT.SIGNIN-18). Never rejects. */
async function askForPasskey (request: PublicKeyCredentialRequestOptionsJSON, signal: AbortSignal): Promise<PasskeyAnswer>
```

`routes/login/WebAuthnForm.svelte` shows the step. What it shares with `StepForm.svelte` when a form is sent moves to
`routes/login/submitStep.ts`:

```ts
/** Sends a step and follows its result (CONTRACT.SIGNIN-16). `afterFailure` runs once a failure is shown. */
const submitStep = (afterFailure?: () => void): ReturnType<SubmitFunction>
```

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/contracts/src/authentication/types.d.ts`, `index.d.ts`, `index.js` | The types and `isChallenge` |
| `packages/contracts/src/authentication.test.js`, `src/authentication/types.test-d.ts` | The tests below |
| `packages/conformance/src/authentication.js`, `test/mutants/authentication.js` | The first screen holds forms only, and its mutant |
| `packages/core/src/lib/script/auth/submission.ts`, `pendingSignIn.ts`, `providers.server.ts`, `signIn.server.ts` | The step on the server |
| `packages/core/src/lib/script/auth/webauthn.ts` | `askForPasskey` |
| `packages/core/src/routes/login/WebAuthnForm.svelte`, `submitStep.ts`, `StepForm.svelte`, `NextStep.svelte`, `messages.ts` | The step on the page |
| `packages/core/src/lib/script/auth/submission.test.ts`, `pendingSignIn.test.ts`, `providers.server.test.ts`, `signIn.server.test.ts`, `webauthn.browser.test.ts` | The tests below |
| `packages/core/src/routes/login/login.browser.test.ts`, `withoutJavaScript.test.ts` | The tests below |
| `packages/docs/src/routes/reference/contracts/authentication/+page.md` | How an adapter offers the step |
| `.changeset/passkey-step.md` | A minor version of `contracts` and `core`, a patch of `conformance` |

## Tests

### `packages/contracts/src/authentication.test.js` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-18: isChallenge accepts a webauthn step, alone and beside a form` | Both challenges | `isChallenge` | `true` |
| `CONTRACT.SIGNIN-18: isChallenge refuses a webauthn step without a request that has a challenge` | A `request` that is absent, `null` or text, and one whose `challenge` is absent, empty or a number | `isChallenge` | `false` |

### `packages/contracts/src/authentication/types.test-d.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-18: a challenge may offer a webauthn step, a first screen may not, and a submission may carry a credential` | The declared types | They are compared | They are those of CONTRACT.SIGNIN-18, and `signIn` with a `webauthn` step does not compile |

### `packages/core/src/lib/script/auth/submission.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-18: a credential is passed on as it came, without values` | A posted credential with nested and unknown members | `submissionOf` | It is equal to what was posted, `values` is `{}`, and `state` is there |
| `CONTRACT.SIGNIN-18: a credential that is missing or no JSON object makes no submission` | None, a file, an empty text, broken JSON, `null`, a list, a text and a number | `submissionOf` | `undefined` |
| `CONTRACT.SIGNIN-18, CONTRACT.SIGNIN-5: the submission of a form carries no credential` | A form posted with a `credential` beside its fields | `submissionOf` | No member `credential` |
| `CONTRACT.SIGNIN-18: a webauthn step names nobody, asks for no password and keeps nothing` | The step | `identifierIn`, `asksForPassword`, `keptValues` | `null`, `false`, `{}` |

### `packages/core/src/lib/script/auth/pendingSignIn.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-18: a webauthn step is kept with its whole request and no other member` | A step with nested members in `request`, and an extra one beside it | `namedMembersOf` | `kind` and the unchanged `request` only |

### `packages/core/src/lib/script/auth/providers.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-18, CONTRACT.SIGNIN-15: a first screen with a webauthn step is none` | A `signIn` with that step, alone and beside a form | `firstScreenOf` | `undefined` |

### `packages/core/src/lib/script/auth/signIn.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-18: a credential goes to the provider with the state, and its identity signs the user in` | A pending `webauthn` step | Its credential is submitted | `respond` gets option, empty values, state and credential, and the outcome is `signed-in` |
| `CONTRACT.SIGNIN-18: a webauthn step without a credential is refused as expired, and no provider is asked` | The same | It is submitted without one | `sign-in-expired`, `respond` not called, the pending sign-in gone |

### `packages/core/src/lib/script/auth/webauthn.browser.test.ts` (unit)

They run in Chromium.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-18: the browser signs the challenge of the request, and its answer is JSON` | Chromium's virtual authenticator with a passkey for `localhost` | `askForPasskey` | `answered`, with the passkey's `id`, a `clientDataJSON` that names the `challenge`, and the same value after JSON |
| `CONTRACT.SIGNIN-18: Chromium takes a new request right after the one before was ended` | The same authenticator, and a request that waits for its user | The user is there, the request is ended and another made at once | The first is `not-used`, the second `answered` |
| `CONTRACT.SIGNIN-18: a browser that lacks one of the functions is told apart: $name` | Each function missing in turn | `askForPasskey` | `unsupported`, and only without `toJSON` was the browser asked |
| `CONTRACT.SIGNIN-18: when the browser gives no credential, no passkey was used: $name` | A `get` that rejects, one that answers `null`, and a `request` that cannot be converted | `askForPasskey` | `not-used` |

### `packages/core/src/routes/login/login.browser.test.ts` (unit)

`navigator.credentials.get` is replaced, and answers when the test says.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-18: the step asks for a passkey at once and submits the answer` | A `webauthn` step | It is shown, and the browser answers | One request with the step's `challenge`. The form posts `pending` and the credential as JSON to the option's address |
| `CONTRACT.SIGNIN-18: without a passkey nothing is submitted, and the button asks again` | A `get` that rejects, then answers | The step is shown, then the button pressed | The message, nothing posted. Then the message is gone and the credential posted |
| `CONTRACT.SIGNIN-18: a browser that cannot use passkeys is told so` | A browser without `parseRequestOptionsFromJSON` | The step is shown | The message, nothing posted |
| `CONTRACT.SIGNIN-18: a new request ends the one before, and so does leaving the step` | A request that is not answered | The button is pressed, then the page left | The first signal is aborted, then the second. No message, nothing posted |
| `CONTRACT.SIGNIN-18: a failure that keeps the step does not ask by itself` | A submitted credential | The answer is `too-many-attempts` | One request in all, the button is there, and pressing it makes a second |
| `CONTRACT.SIGNIN-18: the button is disabled while a credential is submitted` | A submitted credential whose result is not there yet | The button is pressed, then the result is a failure that keeps the step | No second request and no second submission. After the failure the button works |
| `CONTRACT.SIGNIN-18: the whole request reaches the browser` | A `request` with `timeout`, `allowCredentials` and `hints` | The step is shown | `navigator.credentials.get()` gets each of them |
| `CONTRACT.SIGNIN-18: the step offers the other options and starting again` | A `webauthn` step beside a code | It is shown | The link to the code, the option's button and `Start again` |

### `packages/core/src/routes/login/withoutJavaScript.test.ts` (unit)

It renders the page with `render` of `svelte/server`, because Svelte writes the content of `noscript` only there.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.SIGNIN-18: without JavaScript the step says that it needs it, and the rest of the page works` | A `webauthn` step beside a code | The page is rendered on the server | A `noscript` with `This step needs JavaScript`, the link to the code, the form that starts again, and an option's button that submits nothing (`type="button"`) |

`packages/conformance/test/mutants/authentication.js` gets an adapter whose first screen holds a `webauthn` step. The
existing test of the suite that names CONTRACT.SIGNIN-2 and the first screen fails for it.

## Steps

1. The tests above, marked `it.fails`.
2. The contract and the conformance suite, then the server, then the page. Remove the markers. No assertion changes.
3. The documentation page and the changeset.
4. Make the architecture documents current.

## Verification

| Command | Expected |
| :-- | :-- |
| `pnpm --filter @genoacms/contracts --filter @genoacms/conformance run test` | Every test passes |
| `pnpm --filter @genoacms/core exec vitest run src/lib/script/auth src/routes/login` | Every test passes |
| `pnpm --filter @genoacms/core run check && pnpm run lint` | Passes |
| `node docs/tools/check-docs.mjs docs` | 0 errors |

A falsification audit covers CONTRACT.SIGNIN-18 before the RFC is `implemented`.
