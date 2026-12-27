<script lang="ts">
  import { page } from '$app/state'
  import { holdsEitherEdit } from './editPermission.js'
  import { useEditorState } from './editorContext.js'
  import { saveWorkingComposition } from './editorCommands.js'

  const editor = useEditorState()
  const permitted = $derived(holdsEitherEdit(page.data.grants))
</script>

{#if permitted}
  <button
    type="button"
    class="h-full flex items-center cursor-pointer px-3"
    aria-label="Save"
    data-dirty={editor.dirty}
    disabled={editor.isBusy}
    onclick={() => { saveWorkingComposition(editor, editor.savedComposition.name) }}>
    <i class="bi bi-floppy text-2xl transition-all" class:text-warning-800-200={editor.dirty} class:hover:text-warning-800-200={true}></i>
  </button>
{/if}
