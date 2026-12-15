<script lang="ts">
  import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'
  import type { PageContents } from '#lib/script/components/page/entry/types.js'
  import { moveNode } from '#lib/script/components/page/edits.js'
  import { Modal } from '#lib/components/ui/index.js'
  import type { PageEditorState } from './editorState.svelte.js'
  import { nameOf, slotsOf } from './treeOutline.js'

  interface Props {
    open: boolean
    nodeUid: string
    contents: PageContents
    componentSchemas: Record<string, ComponentHeader>
    editor: PageEditorState
  }
  let { open = $bindable(), nodeUid, contents, componentSchemas, editor }: Props = $props()

  interface Destination { parent: string, parentName: string, slot: string, slotTitle: string }

  // PGE-21: only the slots that would accept the node are offered.
  const destinations = $derived.by((): Destination[] => {
    const headers = new Map(Object.entries(componentSchemas))
    return Object.values(contents.nodes).flatMap(parent => slotsOf(parent)
      .filter(slot => moveNode(contents, nodeUid, parent.uid, slot.uid, headers).ok)
      .map(slot => ({ parent: parent.uid, parentName: nameOf(parent, componentSchemas), slot: slot.uid, slotTitle: slot.name })))
  })

  function moveTo (destination: Destination) {
    open = false
    editor.moveNode(nodeUid, destination.parent, destination.slot)
  }
</script>

<Modal title="Move to…" bind:open>
  <ul class="w-full p-4 flex flex-col gap-1">
    {#each destinations as destination (`${destination.parent}:${destination.slot}`)}
      <li>
        <button type="button" class="w-full text-start p-2 hover:preset-tonal rounded" onclick={() => { moveTo(destination) }}>
          {destination.parentName} <span class="opacity-70">#{destination.parent.substring(0, 5)}</span> › {destination.slotTitle}
        </button>
      </li>
    {:else}
      <li class="opacity-70 p-2">No slot accepts this component.</li>
    {/each}
  </ul>
</Modal>
