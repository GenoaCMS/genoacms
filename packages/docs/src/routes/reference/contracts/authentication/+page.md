---
title: Authentication contract
---

Authentication answers *"who are you?"*. It is a delegable question, so it is served by adapters;
*"what may you do?"* is not, and has none — see [adapters](/guide/adapters).

An adapter declares **how its users sign in**: a first screen, and each step that follows. GenoaCMS
shows those steps on its login page and passes what the user entered back to the adapter, so a second
factor or a code by mail needs an adapter and no change to GenoaCMS.

## Identities, steps and rejections

@include ../../../../../../contracts/src/authentication/types.d.ts

`subject` is a stable, provider-issued identifier, and the **only** value that takes part in an
authorization decision. `email` is shown to the user and carried in the session: addresses change
hands, and a recycled address must not inherit its previous holder's permissions.

## Adapter

@include ../../../../../../contracts/src/authentication/adapter.d.ts

`signIn` is the first screen. It holds at least one option and stays the same for the life of the
instance. `respond` gets the `id` of one option and one string for each field of its form, and nothing
else. `state` is that of the challenge that offered the option, and absent for an option of `signIn`.

| Answer of `respond` | Meaning |
| :-- | :-- |
| `Identity` | The user is signed in as this identity. |
| `Challenge` | The user has to complete one of these options next. |
| `Rejection` | The user is refused, for the reason it names. |

| Reason | When |
| :-- | :-- |
| `credentials` | An unknown account, a wrong password or a wrong code alike, and whenever the adapter cannot tell. |
| `disabled` | The account may not sign in. Only once its password or its code is known to be right. |
| `unsupported-step` | The service requires a step the adapter cannot offer. Only once the password is known to be right. |
| `expired` | The service no longer accepts this sign-in, and the user has to start again. |

- `retry: true` stands only beside `credentials`, in answer to a submission with a `state`. The same challenge can then be answered again.
- An option's `id` is unique in its list, and a field's `name` in its form. Both, and every label, are non-empty strings.
- A form holds at most one field of type `email` or `username`, which says who is signing in.
- A `code` is a one-time code made of digits. Any other secret that is no password, such as a backup code with letters, is a `text`. A `code` loses its whitespace before the adapter sees it; every other value is passed as typed.
- Until the user has proved something, answer an unknown account as a known one: with the same reason, or with a challenge that offers the same options.
- `state` holds no password and nothing the user is asked for. It never reaches the browser.
- `getIdentity` returns the `Identity` of a subject that exists and could sign in now, with its current email, and `null` for one that is unknown, deleted or disabled. GenoaCMS calls it on every session refresh.
- An adapter that **cannot decide** — its service failed, refused to answer, or is misconfigured — throws an `Error` whose message starts with `authentication/`, such as `authentication/provider-failed: …`. A throttled service throws `authentication/throttled…`. A failure is never reported as a `Rejection`, or as `null`. No message holds anything the user entered, or a `state`.

How a user chooses among several providers is under [identity and sessions](/guide/sessions).

## Helpers

@include ../../../../../../contracts/src/authentication/index.d.ts

## Email and password

An adapter that takes an email and a password passes that one check to `passwordSignIn`:

```js
import { passwordSignIn } from '@genoacms/contracts/authentication'
import { defineRuntime } from '@genoacms/contracts'

export default defineRuntime({
  create (options) {
    const service = connect(options)
    return {
      ...passwordSignIn(async (email, password) => await service.checkPassword(email, password)),
      getIdentity: async (subject) => await service.find(subject)
    }
  }
})
```

## A second step

An adapter with a second step declares its own `signIn`, and answers the first form with a
`Challenge`. The `state` carries whatever the adapter needs to recognize the sign-in when the next
form arrives.

```js
const passwordOption = {
  id: 'password',
  label: 'Email and password',
  step: {
    kind: 'form',
    fields: [
      { name: 'email', label: 'Email', type: 'email' },
      { name: 'password', label: 'Password', type: 'password' }
    ]
  }
}

const codeOption = {
  id: 'code',
  label: 'Code from your app',
  step: { kind: 'form', fields: [{ name: 'code', label: 'Code', type: 'code' }] }
}

function adapterOf (service) {
  async function checkPassword ({ values }) {
    const session = await service.signIn(values.email, values.password)
    if (session === null) return { rejected: 'credentials' }
    return { options: [codeOption], state: session.id }
  }

  async function checkCode ({ values, state }) {
    const identity = await service.verifyCode(state, values.code)
    return identity ?? { rejected: 'credentials', retry: true }
  }

  return {
    signIn: [passwordOption],
    async respond (submission) {
      if (submission.option === passwordOption.id) return await checkPassword(submission)
      if (submission.option === codeOption.id) return await checkCode(submission)
      throw new Error(`authentication/unknown-option: ${submission.option}`)
    },
    getIdentity: async (subject) => await service.find(subject)
  }
}
```

GenoaCMS signs the `state` and keeps it in the default bucket, for at most ten minutes from the first
submission; the browser holds only a random token. A provider may be asked about a step on another
instance than the one that offered it, so keep nothing about a sign-in in memory.

## A passkey step

An adapter whose service keeps passkeys can offer one as a step, on its own or beside a form. The
`request` holds the options of the Web Authentication standard in their JSON form, with a new random
`challenge` each time. Keep in `state` what you need to check the answer against it.

```js
function passkeyChallenge (challenge) {
  return {
    state: challenge,
    options: [{
      id: 'passkey',
      label: 'Use a passkey',
      step: { kind: 'webauthn', request: { challenge, rpId: 'cms.example.com' } }
    }]
  }
}
```

The login page asks the browser for a passkey as soon as the step is shown, and `respond` then gets
`{ option: 'passkey', values: {}, state, credential }`.

- **GenoaCMS does not check the `credential`.** It passes on what the browser posted, so the adapter must verify it completely: the signature, the challenge, the origin, the relying party and whose passkey it is.
- A first screen cannot offer the step, because its `request` needs a new challenge each time.
- The step needs HTTPS or `localhost`, and JavaScript.

`runAuthenticationConformance` in `@genoacms/conformance` checks an adapter against this contract.
