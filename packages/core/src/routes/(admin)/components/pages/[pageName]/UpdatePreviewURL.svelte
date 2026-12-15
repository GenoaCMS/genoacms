<script lang="ts">
  import { enhance } from '$app/forms'
  import { invalidate } from '$app/navigation'
  import { pageEditorData } from '#lib/script/components/page/editorData.js'
  import { page } from '$app/state'
  import { Button, Input, Label, Modal, } from '#lib/components/ui/index.js'
  import { alertPending, toastError, toastSuccess } from '#lib/script/alert.svelte.js'
  import type { SubmitFunction } from '$app/forms'

  interface Props {
    value: string
  }
  const { value }: Props = $props()
  let isModalOpen = $state(false)

  const toggleModal = () => {
    isModalOpen = !isModalOpen
  }
  const failureMessage = (reason: string): string => {
    if (reason.startsWith('conflict/modified-since')) return 'Changed elsewhere. Reload to see the latest version.'
    return reason === '' ? 'Edit failed' : reason
  }
  const enhanceEdit: SubmitFunction = () => {
    const alert = alertPending('Editing')
    return async ({ result }) => {
      alert.close()
      if (result.type !== 'success') {
        const reason = result.type === 'failure' ? String((result.data as Record<string, unknown> | undefined)?.reason ?? '') : ''
        toastError(failureMessage(reason))
        return
      }
      await invalidate(pageEditorData)
      toastSuccess('Edit successful')
      isModalOpen = false
    }
  }
</script>

<button class="h-full flex items-center cursor-pointer px-3" onclick={toggleModal} aria-label="Update preview URL">
    <i class="bi bi-input-cursor-text text-2xl hover:text-warning-800-200 transition-all"></i>
</button>

<Modal title="Edit preview URL:" bind:open={isModalOpen}>
    <form action="?/changePreviewURL" method="post" use:enhance={enhanceEdit} class="w-full space-y-3">
        <input type="hidden" name="version" value={page.data.version} />
        <Label>
            Preview URL:
            <Input type="url" name="value" {value} class="w-full mt-1"/>
        </Label>
        <Button preset="filled" class="mt-4 w-full" type="submit">
            Save
        </Button>
    </form>
</Modal>
