<script lang="ts">
  import type { SubmitFunction } from '$app/forms'
  import { alertPending, toastError, toastSuccess } from '#lib/script/alert.svelte.js'
  import { enhance } from '$app/forms'
  import { invalidateAll } from '$app/navigation'
  import { Button, Input, Label, Modal } from '#lib/components/ui/index.js'

  type Props = {
    name: string,
    value: string,
    isModalOpen: boolean
  }
  let { name, value, isModalOpen = $bindable() }: Props = $props()
  const enhanceRename: SubmitFunction = () => {
    const alert = alertPending('Renaming')
    return async ({ result }) => {
      isModalOpen = false
      alert.close()
      if (result.type !== 'success') {
        isModalOpen = true
        toastError('Renaming failed')
        return
      }
      toastSuccess('Renamed')
      invalidateAll()
    }
  }
</script>

<!-- STORAGE.BROWSER-8 -->
<Modal title="Rename" bind:open={isModalOpen}>
  <form
    action="?/rename"
    method="post"
    class="flex flex-col space-y-3"
    use:enhance={enhanceRename}>
    <input type="hidden" name="name" value={name} />
    <Label>
      New name:
      <Input name="newName" {value} class="w-full mt-1" required />
    </Label>
    <Button preset="filled" class="w-full mt-4" type="submit">
      Rename
    </Button>
  </form>
</Modal>
