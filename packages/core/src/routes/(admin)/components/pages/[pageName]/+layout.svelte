<script lang="ts">
  import PageEditorLayout from './PageEditorLayout.svelte'

  const { children, data } = $props()
</script>

<!-- A new page name is a new editor: its working copy, history and preview key start over (COMPONENTS.COMPOSITION-19). -->
{#key data.page.name}
  <PageEditorLayout {data}>
    {@render children()}
  </PageEditorLayout>
{/key}
