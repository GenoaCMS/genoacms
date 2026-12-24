<script lang="ts">
  import { enhance } from '$app/forms'
  import { invalidateAll } from '$app/navigation'
  import { Button } from '#lib/components/ui/index.js'
  import { toastError } from '#lib/script/alert.svelte.js'
  import SetupLink from '../SetupLink.svelte'
  import { refusalMessage } from '../refusalMessage'
  import type { SubmitFunction } from '$app/forms'

  let link = $state<string | undefined>()

  // PKY-12
  const showLink: SubmitFunction = () => async ({ result }) => {
    if (result.type !== 'success') {
      toastError(refusalMessage(result.type === 'failure' ? result.data?.reason : undefined, 'Setup link not created'))
      await invalidateAll()
      return
    }
    link = result.data?.link as string
  }
</script>

<form method="POST" action="?/add" use:enhance={showLink}>
  <Button preset="filled" type="submit">Add</Button>
</form>

{#if link}
  <SetupLink
    {link}
    openHere
    note="Open this link on the device you want to add. It works once and for 24 hours, and cannot be shown again."
    onclose={() => { link = undefined }}
  />
{/if}
