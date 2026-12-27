<script lang="ts">
  import PermissionGate from '#lib/components/PermissionGate.svelte'
  import { useEditorState } from './editorContext.js'
  import { buildWorkingComposition } from './editorCommands.js'

  const editor = useEditorState()
</script>

<PermissionGate permission={['compositions:content_edit', 'compositions:publish']}>
  <button
    type="button"
    class="h-full flex items-center cursor-pointer px-3"
    aria-label="Build"
    data-unpublished={!editor.built}
    disabled={editor.isBusy}
    onclick={() => { buildWorkingComposition(editor, editor.savedComposition.name) }}>
    <i class="bi bi-hammer text-2xl transition-all hover:text-warning-800-200" class:text-warning-800-200={!editor.built}></i>
  </button>
</PermissionGate>
