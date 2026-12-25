<script lang="ts">
  import { onMount } from 'svelte'
  import { applyAction } from '$app/forms'
  import type { ActionResult } from '$app/forms'
  import { invalidateAll } from '$app/navigation'
  import { reasonOf, type SetupProblem } from '#lib/components/passkey/messages.js'
  import PasskeyForm from '#lib/components/passkey/PasskeyForm.svelte'
  import Problem from '#lib/components/passkey/Problem.svelte'
  import { Card } from '#lib/components/ui/index.js'
  import { canCreatePasskey } from '#lib/script/auth/webauthn.js'
  import type { AddRefusal } from '#lib/script/passkeys/own.server.js'

  interface Props {
    options: PublicKeyCredentialCreationOptionsJSON
    disabled: boolean
    onbusy: (busy: boolean) => void
  }
  const { options, disabled, onbusy }: Props = $props()

  let supported = $state<boolean | undefined>()

  onMount(() => { supported = canCreatePasskey() })

  // PASSKEYS.KEY-12, PASSKEYS.KEY-13
  async function dealWith (result: ActionResult): Promise<SetupProblem | null> {
    if (result.type === 'redirect') {
      await applyAction(result)
      return null
    }
    const reason = result.type === 'success' ? undefined : reasonOf(result) as AddRefusal
    if (reason !== undefined && reason !== 'sign-in-again') return reason
    await invalidateAll()
    return null
  }
</script>

{#if supported !== undefined}
  <Card>
    {#if supported}
      <PasskeyForm {options} {disabled} {onbusy} action="?/add" button="Add" onresult={dealWith} />
    {:else}
      <Problem problem="unsupported" />
    {/if}
  </Card>
{/if}
