<script lang="ts">
  import { goto } from '$app/navigation'
  import { page } from '$app/state'
  import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'
  import type { CompositionContents } from '#lib/script/components/composition/entry/types.js'
  import CompositionTreeItem from './CompositionTreeItem.svelte'
  import TreeNodeMenu from './TreeNodeMenu.svelte'
  import CompositionTreeSlotTargets from './CompositionTreeSlotTargets.svelte'
  import { holdsStructureEdit } from './editPermission.js'
  import type { TreeDrag } from './treeDragState.svelte.js'
  import type { OutlineNode } from './treeOutline.js'

  interface Props {
    node: OutlineNode
    contents: CompositionContents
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
  const href = $derived(`/components/compositions/${page.params?.compositionName}/${node.uid}`)

  // COMPONENTS.COMPOSITION-10, COMPONENTS.COMPOSITION-23
  const isDraggable = $derived(!isRoot && holdsStructureEdit(page.data.grants))
  const zone = $derived(drag.zoneOver(node.uid))
  const slotTargets = $derived(drag.slotsUnder(node.uid))

  function open () {
    goto(href, { shallow: true })
    onselect?.()
  }

  function startTouch (event: PointerEvent) {
    if (event.pointerType === 'mouse' || !isDraggable) return
    event.preventDefault()
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    drag.startPointer(node.uid)
  }

  function moveTouch (event: PointerEvent) {
    if (event.pointerType === 'mouse' || drag.dragged !== node.uid) return
    drag.movePointer(event.clientX, event.clientY)
  }

  function endTouch (event: PointerEvent) {
    if (event.pointerType === 'mouse' || drag.dragged !== node.uid) return
    drag.finishPointer()
  }

  function cancelTouch () {
    if (drag.dragged === node.uid) drag.end()
  }
</script>

<li role="treeitem" aria-selected={isActive} aria-expanded={hasChildren ? !isCollapsed : undefined}>
  <div class="flex items-center gap-1 rounded px-1 py-0.5 border-y-2 border-transparent" role="presentation"
    data-tree-row={node.uid} data-tree-root={isRoot ? 'true' : undefined}
    class:preset-tonal={isActive} class:opacity-40={drag.dragged === node.uid}
    class:border-t-primary-500={zone === 'before'} class:border-b-primary-500={zone === 'after'}
    class:ring-2={zone === 'into'} class:ring-primary-500={zone === 'into'}
    draggable={isDraggable}
    ondragstart={(event) => { drag.start(event, node.uid) }}
    ondragend={() => { drag.end() }}
    ondragover={(event) => { drag.overRow(event, node.uid, isRoot) }}
    ondragleave={(event) => { drag.leave(event) }}
    ondrop={(event) => { drag.drop(event) }}>
    {#if isDraggable}
      <span class="inline-flex items-center justify-center p-1 -ms-1 touch-none cursor-grab shrink-0 opacity-50"
        aria-hidden="true"
        onpointerdown={startTouch} onpointermove={moveTouch} onpointerup={endTouch} onpointercancel={cancelTouch}>
        <i class="bi bi-grip-vertical"></i>
      </span>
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
  {#if slotTargets.length > 0}
    <CompositionTreeSlotTargets nodeUid={node.uid} slots={slotTargets} {drag} />
  {/if}
  {#if hasChildren && !isCollapsed}
    <ul role="group" class="ms-5 border-s border-surface-200-800 ps-1">
      {#each node.slots as slot (slot.uid)}
        {#each slot.children as child (child.uid)}
          <CompositionTreeItem node={child} {contents} {componentSchemas} {activeNodeUid} {onselect} {drag} />
        {/each}
      {/each}
    </ul>
  {/if}
</li>
