<script lang="ts">
  import CompositionEditorLayout from './CompositionEditorLayout.svelte'

  const { children, data } = $props()
</script>

<!-- A new composition name is a new editor: its working copy, history and preview key start over (COMPONENTS.COMPOSITION-19). -->
{#key data.composition.name}
  <CompositionEditorLayout {data}>
    {@render children()}
  </CompositionEditorLayout>
{/key}
