<script lang="ts">
  import { untrack } from 'svelte'
  import { applyAction } from '$app/forms'
  import type { ActionResult } from '$app/forms'
  import { reasonOf, type SetupProblem } from '#lib/components/passkey/messages.js'
  import PasskeyForm from '#lib/components/passkey/PasskeyForm.svelte'

  interface Props {
    token: string
    person: string
    options: PublicKeyCredentialCreationOptionsJSON
    onexpired: (token: string) => void
  }

  const { token, person, options, onexpired }: Props = $props()

  const sentFor = untrack(() => token)

  // PKY-9
  async function dealWith (result: ActionResult): Promise<SetupProblem | null> {
    if (result.type === 'redirect') {
      await applyAction(result)
      return null
    }
    const reason = reasonOf(result) as SetupProblem
    if (reason !== 'invalid-link') return reason
    onexpired(sentFor)
    return null
  }
</script>

<h2 class="h5">Set up a passkey</h2>
<p class="mb-3">for {person}</p>
<PasskeyForm {options} {token} action="?/add" button="Create passkey" onresult={dealWith} />
