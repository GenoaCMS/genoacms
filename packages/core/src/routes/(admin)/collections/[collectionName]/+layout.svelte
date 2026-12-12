<script lang="ts">
  import { page } from '$app/state'
  import CollectionScope from './CollectionScope.svelte'

  const { data, children } = $props()
</script>

{#key page.params.collectionName}
  <CollectionScope selectionId={data.selectionId}>
    {@render children?.()}
  </CollectionScope>
{/key}
