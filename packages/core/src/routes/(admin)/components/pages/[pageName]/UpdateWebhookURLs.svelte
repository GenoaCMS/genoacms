<script lang="ts">
  import { enhance } from '$app/forms'
  import type { SubmitFunction } from '$app/forms'
  import { invalidate } from '$app/navigation'
  import { page } from '$app/state'
  import { Button, Input, Label, Modal } from '#lib/components/ui/index.js'
  import { alertPending, toastError, toastSuccess } from '#lib/script/alert.svelte.js'
  import { pageEditorData } from '#lib/script/components/page/editorData.js'

  interface Props {
    urls: string[]
  }
  const { urls }: Props = $props()

  let isModalOpen = $state(false)
  let listed = $state<string[]>([])
  let draft = $state('')

  const open = () => {
    listed = [...urls]
    draft = ''
    isModalOpen = true
  }

  const add = () => {
    const url = draft.trim()
    if (url === '') return
    listed = [...listed, url]
    draft = ''
  }

  const addOnEnter = (event: KeyboardEvent) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    add()
  }

  const remove = (index: number) => {
    listed = listed.filter((_, position) => position !== index)
  }

  const failureOf = (reason: string): string => {
    if (reason.startsWith('conflict/modified-since')) return 'Changed elsewhere. Reload to see the latest version.'
    return reason || 'Webhook URLs not saved'
  }

  const enhanceSave: SubmitFunction = () => {
    const alert = alertPending('Saving')
    return async ({ result }) => {
      alert.close()
      if (result.type !== 'success') {
        const reason = result.type === 'failure' ? String((result.data as Record<string, unknown> | undefined)?.reason ?? '') : ''
        toastError(failureOf(reason))
        return
      }
      await invalidate(pageEditorData)
      toastSuccess('Webhook URLs saved')
      isModalOpen = false
    }
  }
</script>

<button class="h-full flex items-center cursor-pointer px-3" onclick={open} aria-label="Webhooks">
  <i class="bi bi-broadcast text-2xl hover:text-warning-800-200 transition-all"></i>
</button>

{#snippet listedURL(url: string, index: number)}
  <li class="flex items-center justify-between gap-3">
    <code class="break-all">{url}</code>
    <Button preset="tonal" type="button" onclick={() => { remove(index) }}>Remove</Button>
  </li>
{/snippet}

<Modal title="Webhook URLs" bind:open={isModalOpen}>
  <div class="w-full space-y-3">
    <ul class="space-y-2">
      {#each listed as url, index (index)}
        {@render listedURL(url, index)}
      {/each}
    </ul>
    <div class="flex items-end gap-2">
      <Label class="flex-grow">
        URL:
        <Input type="url" bind:value={draft} onkeydown={addOnEnter} class="w-full mt-1" />
      </Label>
      <Button preset="tonal" type="button" onclick={add}>Add</Button>
    </div>
    <form action="?/changeWebhookURLs" method="post" use:enhance={enhanceSave}>
      <input type="hidden" name="version" value={page.data.version} />
      <input type="hidden" name="urls" value={JSON.stringify(listed)} />
      <Button preset="filled" class="w-full" type="submit">
        Save
      </Button>
    </form>
  </div>
</Modal>
