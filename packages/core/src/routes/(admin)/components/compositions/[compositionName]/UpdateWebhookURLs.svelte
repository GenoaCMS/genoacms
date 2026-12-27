<script lang="ts">
  import { Button, Input, Label, Modal } from '#lib/components/ui/index.js'
  import { useEditorState } from './editorContext.js'
  import { saveWebhookURLs } from './editorCommands.js'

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

  const editor = useEditorState()

  async function save () {
    if (await saveWebhookURLs(editor, editor.savedComposition.name, listed)) isModalOpen = false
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
    <Button preset="filled" class="w-full" type="button" onclick={save}>
      Save
    </Button>
  </div>
</Modal>
