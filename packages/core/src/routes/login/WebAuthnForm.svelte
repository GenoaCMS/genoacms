<script lang="ts">
  import type { WebAuthnStep } from '@genoacms/contracts/authentication'
  import { onMount } from 'svelte'
  import { enhance } from '$app/forms'
  import type { SubmitFunction } from '$app/forms'
  import { Button } from '#lib/components/ui/index.js'
  import { CREDENTIAL_MEMBER } from '#lib/script/auth/submission.js'
  import { askForPasskey, type PasskeyAnswer } from '#lib/script/auth/webauthn.js'
  import { NEEDS_JAVASCRIPT, PASSKEY_MESSAGES } from './messages'
  import { submitStep } from './submitStep'

  interface Props {
    step: WebAuthnStep
    action: string
    optionLabel: string
    pending: string
  }

  const { step, action, optionLabel, pending }: Props = $props()

  // CONTRACT.SIGNIN-18
  let failure = $state<Exclude<PasskeyAnswer['outcome'], 'answered'> | null>(null)
  let submitting = $state(false)
  let form: HTMLFormElement
  let posted: HTMLInputElement
  let underWay: AbortController | undefined

  const endRequest = (): void => { underWay?.abort() }

  function startRequest (): AbortSignal {
    endRequest()
    underWay = new AbortController()
    return underWay.signal
  }

  function submit (credential: unknown) {
    posted.value = JSON.stringify(credential)
    form.requestSubmit()
  }

  function take (answer: PasskeyAnswer) {
    if (answer.outcome === 'answered') submit(answer.credential)
    else failure = answer.outcome
  }

  async function ask () {
    const signal = startRequest()
    failure = null
    const answer = await askForPasskey(step.request, signal)
    if (!signal.aborted) take(answer)
  }

  type FollowResult = Extract<Awaited<ReturnType<SubmitFunction>>, (...args: never[]) => unknown>

  async function followThenEnable (follow: FollowResult, sent: Parameters<FollowResult>[0]) {
    try {
      await follow(sent)
    } finally {
      submitting = false
    }
  }

  const enhancePasskey: SubmitFunction = () => {
    submitting = true
    const follow = submitStep() as FollowResult
    return async (sent) => { await followThenEnable(follow, sent) }
  }

  onMount(() => {
    ask()
    return endRequest
  })
</script>

<form bind:this={form} method="post" {action} use:enhance={enhancePasskey}>
  <input type="hidden" name="pending" value={pending} />
  <input bind:this={posted} type="hidden" name={CREDENTIAL_MEMBER} />
  <p role="status" class="text-sm text-center mb-4 empty:mb-0">{failure === null ? '' : PASSKEY_MESSAGES[failure]}</p>
  <noscript><p>{NEEDS_JAVASCRIPT}</p></noscript>
  <Button preset="filled" class="w-full" type="button" disabled={submitting} onclick={ask}>{optionLabel}</Button>
</form>
