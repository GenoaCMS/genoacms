<script lang="ts">
  import { useEditorState } from './editorContext.js'
  import { canStep, step } from './editorCommands.js'

  const editor = useEditorState()
  const isEnabled = $derived(canStep(editor, 'redo'))
</script>

<button
  type="button"
  class="h-full flex items-center px-3"
  class:cursor-pointer={isEnabled}
  disabled={!isEnabled}
  aria-label="Redo"
  onclick={() => { step(editor, editor.savedComposition.name, 'redo') }}>
    <i class:hover:text-warning={isEnabled} class="bi bi-arrow-clockwise text-2xl transition-all"></i>
</button>
