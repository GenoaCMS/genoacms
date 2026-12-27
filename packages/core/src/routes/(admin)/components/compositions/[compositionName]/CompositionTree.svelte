<script lang="ts">
  import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'
  import type { CompositionContents } from '#lib/script/components/composition/entry/types.js'
  import CompositionTreeItem from './CompositionTreeItem.svelte'
  import { findEditorState } from './editorContext.js'
  import { headersOf } from './schemaMaps.js'
  import { TreeDrag } from './treeDragState.svelte.js'
  import { filterOutline, outlineOf } from './treeOutline.js'

  interface Props {
    contents: CompositionContents
    componentSchemas: Record<string, ComponentHeader>
    activeNodeUid: string
    onselect?: () => void
  }
  const { contents, componentSchemas, activeNodeUid, onselect }: Props = $props()

  const editor = findEditorState()
  const drag = new TreeDrag(
    () => ({ contents, headers: headersOf(componentSchemas), publications: editor?.publications }),
    (uid, { parentUid, slotUid, position }) => { editor?.moveNode(uid, parentUid, slotUid, position) }
  )

  let query = $state('')
  const outline = $derived(outlineOf(contents, componentSchemas))
  const shown = $derived(outline === undefined ? undefined : filterOutline(outline, query))
</script>

<div class="p-3 flex flex-col gap-2">
  <input type="search" bind:value={query} placeholder="Search components" aria-label="Search components"
    class="input w-full" />
  <ul role="tree" aria-label="Composition structure" class="text-sm">
    {#if shown !== undefined}
      <CompositionTreeItem node={shown} {activeNodeUid} {contents} {componentSchemas} {onselect} {drag} isRoot />
    {:else}
      <li class="opacity-70 p-2">Nothing matches.</li>
    {/if}
  </ul>
</div>
