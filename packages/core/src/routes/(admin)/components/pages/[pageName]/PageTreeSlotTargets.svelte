<script lang="ts">
  import { slide } from 'svelte/transition'
  import type { AcceptingSlot } from './treeDrag.js'
  import type { TreeDrag } from './treeDragState.svelte.js'

  interface Props {
    nodeUid: string
    slots: AcceptingSlot[]
    drag: TreeDrag
  }
  const { nodeUid, slots, drag }: Props = $props()

  const keyOf = (slot: AcceptingSlot): string => `${nodeUid}/${slot.uid}`
</script>

<div class="ms-8 my-0.5 flex flex-wrap gap-1" transition:slide={{ duration: 150 }}>
  {#each slots as slot (slot.uid)}
    <div role="group" aria-label="Drop into {slot.title}"
      data-tree-slot-key={keyOf(slot)}
      data-tree-slot-parent={slot.target.parentUid}
      data-tree-slot-uid={slot.target.slotUid}
      data-tree-slot-pos={slot.target.position}
      class="rounded border border-dashed border-surface-300-700 px-2 py-0.5 text-xs"
      class:ring-2={drag.zoneOver(keyOf(slot)) !== undefined} class:ring-primary-500={drag.zoneOver(keyOf(slot)) !== undefined}
      ondragover={(event) => { drag.overSlot(event, nodeUid, keyOf(slot), slot.target) }}
      ondragleave={(event) => { drag.leave(event) }}
      ondrop={(event) => { drag.drop(event) }}>{slot.title}</div>
  {/each}
</div>
