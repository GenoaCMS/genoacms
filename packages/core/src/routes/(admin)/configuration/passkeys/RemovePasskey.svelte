<script lang="ts">
  import { enhance } from '$app/forms'
  import { confirmationModal } from '#lib/script/alert.svelte.js'
  import { handleSignOut } from './signsOut'
  import type { SubmitFunction } from '$app/forms'

  interface Props {
    id: string
    name: string
    /** The element that names the passkey, for assistive technology. */
    describedBy: string
  }
  const { id, name, describedBy }: Props = $props()

  // PKY-12
  const askFirst: SubmitFunction = async ({ cancel }) => {
    const { isConfirmed } = await confirmationModal(`Remove ${name}. You are signed out everywhere, here too.`)
    if (!isConfirmed) cancel()
    return handleSignOut('Passkey not removed')
  }
</script>

<form method="POST" action="?/remove" use:enhance={askFirst}>
  <input type="hidden" name="id" value={id} />
  <button type="submit" aria-describedby={describedBy} class="text-sm cursor-pointer text-error-700-300 hover:text-error-900-100">Remove</button>
</form>
