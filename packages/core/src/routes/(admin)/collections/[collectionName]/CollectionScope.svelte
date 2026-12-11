<script lang="ts">
  import { onDestroy, setContext, untrack, type Snippet } from 'svelte'
  import SelectActionRune from '#lib/script/database/SelectActionRune.svelte.js'
  import { DocumentSelection, provideDocumentSelection } from '#lib/script/database/SelectionRune.svelte.js'

  interface Props {
    selectionId: string | null
    children: Snippet
  }
  const { selectionId, children }: Props = $props()

  const selection = new DocumentSelection()
  const selectAction = new SelectActionRune(untrack(() => selectionId), selection)
  provideDocumentSelection(selection)
  setContext('select', selectAction)

  onDestroy(() => selectAction.destroy())
</script>

{@render children()}
