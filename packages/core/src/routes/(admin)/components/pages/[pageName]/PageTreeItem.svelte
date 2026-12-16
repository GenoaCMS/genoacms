<script lang="ts">
  import { goto } from '$app/navigation'
  import { page } from '$app/state'
  import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'
  import type { PageContents } from '#lib/script/components/page/entry/types.js'
  import PageTreeItem from './PageTreeItem.svelte'
  import TreeNodeMenu from './TreeNodeMenu.svelte'
  import PageTreeSlotTargets from './PageTreeSlotTargets.svelte'
  import { holdsStructureEdit } from './editPermission.js'
  import type { TreeDrag } from './treeDragState.svelte.js'
  import type { OutlineNode } from './treeOutline.js'

  interface Props {
    node: OutlineNode
    contents: PageContents
    componentSchemas: Record<string, ComponentHeader>
    activeNodeUid: string
    drag: TreeDrag
    isRoot?: boolean
    onselect?: () => void
  }
  const { node, contents, componentSchemas, activeNodeUid, isRoot = false, onselect, drag }: Props = $props()

  let isCollapsed = $state(false)
  const isActive = $derived(node.uid === activeNodeUid)
  const hasChildren = $derived(node.slots.some(slot => slot.children.length > 0))
  const href = $derived(`/components/pages/${page.params?.pageName}/${node.uid}`)

  // PGE-10, PGE-23
  const isDraggable = $derived(!isRoot && holdsStructureEdit(page.data.grants))
  const zone = $derived(drag.zoneOver(node.uid))
  const slotTargets = $derived(drag.slotsUnder(node.uid))

  function open () {
    goto(href, { shallow: true })
    onselect?.()
  }
</script>

<li role="treeitem" aria-selected={isActive} aria-expanded={hasChildren ? !isCollapsed : undefined}>
  <div class="flex items-center gap-1 rounded px-1 py-0.5 border-y-2 border-transparent" role="presentation"
    class:preset-tonal={isActive} class:border-t-primary-500={zone === 'before'} class:border-b-primary-500={zone === 'after'}
    class:ring-2={zone === 'into'} class:ring-primary-500={zone === 'into'}
    draggable={isDraggable}
    ondragstart={(event) => { drag.start(event, node.uid) }}
    ondragend={() => { drag.end() }}
    ondragover={(event) => { drag.overRow(event, node.uid, isRoot) }}
    ondragleave={(event) => { drag.leave(event) }}
    ondrop={(event) => { drag.drop(event) }}>
    {#if isDraggable}
      <i class="bi bi-grip-vertical opacity-50 cursor-grab shrink-0" aria-hidden="true"></i>
    {/if}
    {#if hasChildren}
      <button type="button" class="btn-icon btn-icon-sm" aria-label={isCollapsed ? `Expand ${node.name}` : `Collapse ${node.name}`}
        onclick={() => { isCollapsed = !isCollapsed }}>
        <i class="bi" class:bi-chevron-right={isCollapsed} class:bi-chevron-down={!isCollapsed} aria-hidden="true"></i>
      </button>
    {:else}
      <span class="inline-block w-7"></span>
    {/if}
    <button type="button" class="flex-1 min-w-0 text-start truncate cursor-pointer" onclick={open}>
      <span class="font-medium">{node.name}</span>
      <span class="text-xs opacity-70 ms-1">{node.summary}</span>
    </button>
    <TreeNodeMenu {node} {contents} {isRoot} />
  </div>
  {#if slotTargets.length > 1}
    <PageTreeSlotTargets nodeUid={node.uid} slots={slotTargets} {drag} />
  {/if}
  {#if hasChildren && !isCollapsed}
    <ul role="group" class="ms-5 border-s border-surface-200-800 ps-1">
      {#each node.slots as slot (slot.uid)}
        {#each slot.children as child (child.uid)}
          <PageTreeItem node={child} {contents} {componentSchemas} {activeNodeUid} {onselect} {drag} />
        {/each}
      {/each}
    </ul>
  {/if}
</li>
