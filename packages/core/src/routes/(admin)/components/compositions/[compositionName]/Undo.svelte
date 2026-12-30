<script lang="ts">
  import { useEditorState } from './editorContext.js'
  import { canStep, step } from './editorCommands.js'

  const editor = useEditorState()
  const isEnabled = $derived(canStep(editor, 'undo'))
</script>

<button
  type="button"
  class="h-full flex items-center px-3"
  class:cursor-pointer={isEnabled}
  disabled={!isEnabled}
  aria-label="Undo"
  onclick={() => { step(editor, editor.savedComposition.name, 'undo') }}>
    <i class:hover:text-warning={isEnabled} class="bi bi-arrow-counterclockwise text-2xl transition-all"></i>
</button>
