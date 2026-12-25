<script lang="ts">
  import type { SearchableField } from '#lib/script/database/searchable.js'
  import { requirementOf, type SearchValues } from './search.js'

  interface Props {
    searchable: SearchableField[]
    search: SearchValues
  }
  const { searchable, search }: Props = $props()

  const requirements = $derived(search.flatMap(({ field, value }) => {
    const searched = searchable.find(candidate => candidate.name === field && candidate.kind === 'text')
    return searched === undefined ? [] : [requirementOf(searched, value)]
  }))
</script>

<!-- COLLECTIONS.LIST-7 -->
<div class="sticky start-0 px-4 py-10 text-center">
  <p class="text-lg font-medium">No documents match this search</p>
  {#each requirements as requirement (requirement)}
    <p class="mt-1 text-surface-600-400 wrap-anywhere">{requirement}</p>
  {/each}
</div>
