<script lang="ts">
  import { applyAction, enhance } from '$app/forms'
  import type { ActionResult, SubmitFunction } from '$app/forms'
  import Button from '#lib/components/ui/Button.svelte'
  import Input from '#lib/components/ui/Input.svelte'
  import { createPasskey } from '#lib/script/auth/webauthn.js'
  import type { SetupRefusal } from '#lib/script/passkeys/setup.server.js'
  import type { SetupProblem } from './messages'
  import Problem from './Problem.svelte'

  interface Props {
    token: string
    person: string
    options: PublicKeyCredentialCreationOptionsJSON
    onexpired: (token: string) => void
  }

  const { token, person, options, onexpired }: Props = $props()

  const id = $props.id()

  // PKY-9
  let problem = $state<SetupProblem | null>(null)
  let busy = $state(false)

  async function answeredBy (formData: FormData): Promise<boolean> {
    const answer = await createPasskey(options)
    if (answer.outcome === 'answered') formData.set('credential', JSON.stringify(answer.credential))
    else problem = answer.outcome
    return answer.outcome === 'answered'
  }

  function refused (reason: SetupRefusal, sent: FormData) {
    if (reason === 'invalid-link') onexpired(String(sent.get('token')))
    else problem = reason
    busy = false
  }

  async function follow (result: ActionResult, sent: FormData) {
    if (result.type === 'redirect') return await applyAction(result)
    refused(result.type === 'failure' ? result.data?.reason as SetupRefusal : 'unavailable', sent)
  }

  // PKY-9: without an answer of the browser nothing is submitted
  const createThenSubmit: SubmitFunction = async ({ formData, cancel }) => {
    busy = true
    problem = null
    if (!await answeredBy(formData)) {
      busy = false
      cancel()
    }
    return async ({ result }) => { await follow(result, formData) }
  }
</script>

{#if problem !== null}
  <Problem {problem} />
{/if}
<h2 class="h5">Set up a passkey</h2>
<p class="mb-3">for {person}</p>
<form method="post" action="?/add" use:enhance={createThenSubmit}>
  <input type="hidden" name="token" value={token} />
  <label class="label" for="{id}-name">Name of this device</label>
  <Input id="{id}-name" name="name" type="text" autocomplete="off" required />
  <Button preset="outlined" class="w-full mt-4" type="submit" disabled={busy}>Create passkey</Button>
</form>
