<script lang="ts">
  import type { AttributeData } from '#lib/script/components/page/entry/types.js'
  import type {
    ComponentsAttributeType,
    ComponentHeader
  } from '#lib/script/components/componentHeader/component/types.js'
  import { extractSubtreeSnapshot } from '#lib/script/components/page/summary.js'
  import { readSubtreeClipboard, writeSubtreeClipboard } from '#lib/script/components/page/clipboard.js'
  import { toastError, toastSuccess } from '#lib/script/alert.svelte.js'
  import ComponentPicker from '../../../ComponentPicker.svelte'
  import Subcomponent from './Subcomponent.svelte'
  import { Card } from '#lib/components/ui/index.js'
  import AttributeTypeIcon from '#lib/components/components/AttributeTypeIcon.svelte'
  import Sortable from '#lib/components/Sortable.svelte'
  import { useEditorState } from '../../../editorContext.js'

  interface Props {
    data: AttributeData<ComponentsAttributeType>
    onvalue: (data: AttributeData<ComponentsAttributeType>['value']) => void
  }
  const { data, onvalue }: Props = $props()
  const editor = useEditorState()

  let isModalOpen = $state(false)
  let position = $state<number | undefined>()
  const allNodes = $derived(editor.workingContents.nodes)
  const parentUid = $derived(editor.activeNodeUid)

  const openPicker = (at?: number) => {
    position = at
    isModalOpen = true
  }
  // PGE-2, PGE-21
  function addComponent (schema: ComponentHeader) {
    editor.addChild(parentUid, data.uid, schema, position)
  }
  const indexOf = (uid: string): number => data.value.indexOf(uid)
  const addAbove = (uid: string) => { openPicker(indexOf(uid)) }
  const addBelow = (uid: string) => { openPicker(indexOf(uid) + 1) }
  const deleteNode = (uid: string) => { editor.removeNode(uid) }
  const duplicate = (uid: string) => { editor.duplicateNode(uid) }

  // PGE-21
  function copy (uid: string) {
    const snapshot = extractSubtreeSnapshot(editor.workingContents, uid)
    if (snapshot === undefined) return
    writeSubtreeClipboard(snapshot)
    toastSuccess('Copied')
  }
  function paste () {
    const snapshot = readSubtreeClipboard()
    if (snapshot === undefined) {
      toastError('Nothing copied yet')
      return
    }
    editor.pasteSubtree(parentUid, data.uid, snapshot)
  }
  const headerOf = (uid: string): ComponentHeader | undefined => editor.componentSchemas[allNodes[uid]?.entryReference]
</script>

<Card size="xl" class="p-4">
  <div class="flex">
    <div class="me-3">
      <AttributeTypeIcon type={data.type} />
    </div>
    <h3 class="text-xl pb-3">
      {data.name}
    </h3>
  </div>
  <div class="flex flex-col">
    <Sortable data={data.value} onorder={onvalue} isId type="page-slot-{data.uid}">
      {#snippet item(id, controls)}
        {@const node = allNodes[id]}
        {#if node !== undefined}
          <Subcomponent
            {node}
            attributeOrder={headerOf(id)?.attributeOrder}
            {controls}
            ondelete={deleteNode}
            onaddabove={addAbove}
            onaddbelow={addBelow}
            onduplicate={duplicate}
            oncopy={copy}
          />
        {/if}
      {/snippet}
    </Sortable>
  </div>
  <div class="w-full flex items-center justify-center gap-6 py-3">
    <button
      type="button"
      onclick={() => { openPicker() }}
      class="cursor-pointer"
      aria-label="Add component"
    >
      <i class="bi bi-plus-circle text-4xl"></i>
    </button>
    <button type="button" class="cursor-pointer" aria-label="Paste into slot" title="Paste into slot" onclick={paste}>
      <i class="bi bi-clipboard-plus text-3xl"></i>
    </button>
  </div>
</Card>

<ComponentPicker bind:open={isModalOpen} slot={data.schema} onpick={addComponent} />
