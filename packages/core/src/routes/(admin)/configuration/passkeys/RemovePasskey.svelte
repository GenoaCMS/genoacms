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
    disabled: boolean
    removing: boolean
    onremoving: (id: string | undefined) => void
  }
  const { id, name, describedBy, disabled, removing, onremoving }: Props = $props()

  const progress = $derived(removing ? 'Removing…' : '')

  // PASSKEYS.KEY-12
  const askFirst: SubmitFunction = async ({ cancel }) => {
    const { isConfirmed } = await confirmationModal(`Remove ${name}. You are signed out everywhere, here too.`)
    if (!isConfirmed) {
      cancel()
      return
    }
    onremoving(id)
    const signOut = handleSignOut('Passkey not removed')
    return async (answer) => {
      try {
        await signOut(answer)
      } finally {
        onremoving(undefined)
      }
    }
  }
</script>

<form method="POST" action="?/remove" use:enhance={askFirst}>
  <input type="hidden" name="id" value={id} />
  <button
    type="submit"
    aria-describedby={describedBy}
    {disabled}
    class="text-sm cursor-pointer text-error-700-300 hover:text-error-900-100 disabled:opacity-50 disabled:cursor-default"
  >
    {progress || 'Remove'}
  </button>
  <span class="sr-only" role="status">{progress}</span>
</form>
