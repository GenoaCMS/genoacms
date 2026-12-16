<script lang="ts">
  import { goto } from '$app/navigation'
  import { page } from '$app/state'
  import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'
  import type { ComponentNode, PageContents } from '#lib/script/components/page/entry/types.js'
  import { pathToNode, summarizeNode } from '#lib/script/components/page/summary.js'
  import { nameOf } from './treeOutline.js'

  interface Props {
    contents: PageContents
    componentSchemas: Record<string, ComponentHeader>
    activeNodeUid: string
  }
  const { contents, componentSchemas, activeNodeUid }: Props = $props()

  const path = $derived(pathToNode(contents, activeNodeUid) as ComponentNode[])
  const hrefOf = (uid: string): string => `/components/pages/${page.params?.pageName}/${uid}`

  function open (event: MouseEvent, uid: string) {
    event.preventDefault()
    goto(hrefOf(uid), { shallow: true })
  }
</script>

<nav aria-label="Breadcrumbs" class="px-4 pt-3 text-sm">
  <ol class="flex flex-wrap items-center gap-1">
    {#each path as node, index (node.uid)}
      <li class="flex items-center gap-1">
        {#if index > 0}<i class="bi bi-chevron-right text-xs opacity-60" aria-hidden="true"></i>{/if}
        {#if index < path.length - 1}
          <a href={hrefOf(node.uid)} onclick={(event) => { open(event, node.uid) }} class="hover:underline">{nameOf(node, componentSchemas)}</a>
        {:else}
          <span aria-current="page" class="font-medium">{nameOf(node, componentSchemas)} <span class="opacity-70">{summarizeNode(node, componentSchemas[node.entryReference]?.attributeOrder)}</span></span>
        {/if}
      </li>
    {/each}
  </ol>
</nav>
