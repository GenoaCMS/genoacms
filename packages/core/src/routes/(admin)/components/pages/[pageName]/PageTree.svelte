<script lang="ts">
  import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'
  import type { PageContents } from '#lib/script/components/page/entry/types.js'
  import PageTreeItem from './PageTreeItem.svelte'
  import { filterOutline, outlineOf } from './treeOutline.js'

  interface Props {
    contents: PageContents
    componentSchemas: Record<string, ComponentHeader>
    activeNodeUid: string
  }
  const { contents, componentSchemas, activeNodeUid }: Props = $props()

  let query = $state('')
  const outline = $derived(outlineOf(contents, componentSchemas))
  const shown = $derived(outline === undefined ? undefined : filterOutline(outline, query))
</script>

<div class="p-3 flex flex-col gap-2">
  <input type="search" bind:value={query} placeholder="Search nodes" aria-label="Search nodes"
    class="input w-full" />
  <ul role="tree" aria-label="Page tree" class="text-sm">
    {#if shown !== undefined}
      <PageTreeItem node={shown} {activeNodeUid} {contents} {componentSchemas} isRoot />
    {:else}
      <li class="opacity-70 p-2">Nothing matches.</li>
    {/if}
  </ul>
</div>
