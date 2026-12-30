<script lang="ts">
  import { Button, Input, Label, Modal, } from '#lib/components/ui/index.js'
  import { useEditorState } from './editorContext.js'
  import { savePreviewURL } from './editorCommands.js'

  interface Props {
    value: string
  }
  const { value }: Props = $props()
  const editor = useEditorState()
  let isModalOpen = $state(false)
  let draft = $state('')

  const toggleModal = () => {
    draft = value
    isModalOpen = !isModalOpen
  }

  async function submit (event: SubmitEvent) {
    event.preventDefault()
    if (await savePreviewURL(editor, editor.savedComposition.name, draft)) isModalOpen = false
  }
</script>

<button class="h-full flex items-center cursor-pointer px-3" onclick={toggleModal} aria-label="Update preview URL">
    <i class="bi bi-input-cursor-text text-2xl hover:text-warning-800-200 transition-all"></i>
</button>

<Modal title="Edit preview URL:" bind:open={isModalOpen}>
    <form onsubmit={submit} class="w-full space-y-3">
        <Label>
            Preview URL:
            <Input type="url" name="value" bind:value={draft} class="w-full mt-1"/>
        </Label>
        <Button preset="filled" class="mt-4 w-full" type="submit">
            Save
        </Button>
    </form>
</Modal>
