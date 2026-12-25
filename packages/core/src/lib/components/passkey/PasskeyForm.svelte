<script lang="ts">
  import { enhance } from '$app/forms'
  import type { ActionResult, SubmitFunction } from '$app/forms'
  import Button from '#lib/components/ui/Button.svelte'
  import Input from '#lib/components/ui/Input.svelte'
  import { createPasskey } from '#lib/script/auth/webauthn.js'
  import { deviceNameOf } from '#lib/script/passkeys/deviceName.js'
  import type { SetupProblem } from './messages'
  import Problem from './Problem.svelte'

  interface Props {
    options: PublicKeyCredentialCreationOptionsJSON
    action: string
    button: string
    token?: string
    /** The parent is busy with something else. */
    disabled?: boolean
    onbusy?: (busy: boolean) => void
    /** Deals with core's answer, and gives the problem to show, or null. */
    onresult: (result: ActionResult) => Promise<SetupProblem | null>
  }

  const { options, action, button, token, disabled = false, onbusy, onresult }: Props = $props()

  const id = $props.id()

  // PASSKEYS.KEY-9, PASSKEYS.KEY-12
  let problem = $state<SetupProblem | null>(null)
  let busy = $state(false)
  let saving = $state(false)
  const progress = $derived(saving ? 'Saving the passkey…' : '')

  function setBusy (next: boolean) {
    busy = next
    onbusy?.(next)
  }

  // PASSKEYS.KEY-1, PASSKEYS.KEY-9
  function namesDevice (formData: FormData): boolean {
    const named = deviceNameOf(formData.get('name')) !== undefined
    if (!named) problem = 'invalid-name'
    return named
  }

  async function answeredBy (formData: FormData): Promise<boolean> {
    const answer = await createPasskey(options)
    if (answer.outcome === 'answered') formData.set('credential', JSON.stringify(answer.credential))
    else problem = answer.outcome
    return answer.outcome === 'answered'
  }

  async function dealWith (result: ActionResult, form: HTMLFormElement) {
    try {
      problem = await onresult(result)
      if (problem === null) form.reset()
    } finally {
      saving = false
      setBusy(false)
    }
  }

  // PASSKEYS.KEY-9
  const createThenSubmit: SubmitFunction = async ({ formData, formElement, cancel }) => {
    problem = null
    if (!namesDevice(formData)) {
      cancel()
      return
    }
    setBusy(true)
    if (!await answeredBy(formData)) {
      setBusy(false)
      cancel()
      return
    }
    saving = true
    return async ({ result }) => { await dealWith(result, formElement) }
  }
</script>

{#if problem !== null}
  <Problem {problem} />
{/if}
<div class="@container">
  <form
    method="post"
    {action}
    class="flex flex-col gap-4 @md:flex-row @md:items-end @md:gap-3"
    use:enhance={createThenSubmit}
  >
    {#if token !== undefined}
      <input type="hidden" name="token" value={token} />
    {/if}
    <div class="flex-1">
      <label class="label" for="{id}-name">Name of this device</label>
      <Input id="{id}-name" name="name" type="text" autocomplete="off" required />
    </div>
    <Button preset="filled" class="@md:h-9" type="submit" disabled={busy || disabled}>
      {progress || button}
    </Button>
    <span class="sr-only" role="status">{progress}</span>
  </form>
</div>
