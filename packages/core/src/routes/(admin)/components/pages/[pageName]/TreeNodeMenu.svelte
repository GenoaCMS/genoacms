<script lang="ts">
  import { page } from '$app/state'
  import type { ComponentHeader, ComponentsAttributeMetaSchema } from '#lib/script/components/componentHeader/component/types.js'
  import type { PageContents } from '#lib/script/components/page/entry/types.js'
  import { extractSubtreeSnapshot } from '#lib/script/components/page/summary.js'
  import { readSubtreeClipboard, writeSubtreeClipboard } from '#lib/script/components/page/clipboard.js'
  import { confirmationModal, toastError, toastSuccess } from '#lib/script/alert.svelte.js'
  import ComponentPicker from './ComponentPicker.svelte'
  import MoveNodeModal from './MoveNodeModal.svelte'
  import { findEditorState } from './editorContext.js'
  import { holderOf, slotsOf, type OutlineNode } from './treeOutline.js'

  interface Props {
    node: OutlineNode
    contents: PageContents
    componentSchemas: Record<string, ComponentHeader>
    isRoot: boolean
  }
  const { node, contents, componentSchemas, isRoot }: Props = $props()

  const editor = findEditorState()

  type Chooser = 'child' | 'paste'
  interface Target { parent: string, slot: string, position?: number }

  let isOpen = $state(false)
  let chooser = $state<Chooser | undefined>()
  let isPickerOpen = $state(false)
  let isMoveOpen = $state(false)
  let target = $state<Target | undefined>()

  const slots = $derived(node.slots)
  const holder = $derived(isRoot ? undefined : holderOf(contents, node.uid))
  const slotSchema = $derived.by((): ComponentsAttributeMetaSchema => {
    const slot = target === undefined ? undefined : slotsOf(contents.nodes[target.parent]).find(item => item.uid === target?.slot)
    return (slot?.schema ?? { type: 'array', title: '', description: '', required: false, items: { type: 'string' } }) as ComponentsAttributeMetaSchema
  })

  function close () {
    isOpen = false
    chooser = undefined
  }

  function pickInto (slot: string, position?: number) {
    target = { parent: node.uid, slot, position }
    close()
    isPickerOpen = true
  }

  function addNextTo (offset: number) {
    if (holder === undefined) return
    target = { parent: holder.parent, slot: holder.slot, position: holder.index + offset }
    close()
    isPickerOpen = true
  }

  function chooseSlot (kind: Chooser) {
    if (slots.length === 1) {
      runChoice(kind, slots[0].uid)
      return
    }
    chooser = kind
  }

  function runChoice (kind: Chooser, slot: string) {
    if (kind === 'child') pickInto(slot)
    else pasteInto(slot)
  }

  function addPicked (schema: ComponentHeader) {
    if (target === undefined) return
    editor?.addChild(target.parent, target.slot, schema, target.position)
  }

  function duplicate () {
    close()
    editor?.duplicateNode(node.uid)
  }

  function copy () {
    close()
    const snapshot = extractSubtreeSnapshot(contents, node.uid)
    if (snapshot === undefined) return
    writeSubtreeClipboard(snapshot)
    toastSuccess('Copied')
  }

  async function pasteInto (slot: string) {
    close()
    const snapshot = readSubtreeClipboard()
    if (snapshot === undefined) {
      toastError('Nothing copied yet')
      return
    }
    const pending = page.data?.composableComponents as Promise<ComponentHeader[]> | undefined
    if (editor !== undefined && pending !== undefined) {
      try {
        editor.mergeSchemas(await pending)
      } catch {
        // fall through with already-loaded schemas
      }
    }
    editor?.pasteSubtree(node.uid, slot, snapshot)
  }

  async function remove () {
    close()
    const confirmation = await confirmationModal(`Do you want to delete component ${node.name}?`)
    if (confirmation.isConfirmed) editor?.removeNode(node.uid)
  }

  function move () {
    close()
    isMoveOpen = true
  }

  function onkeydown (event: KeyboardEvent) {
    if (event.key === 'Escape') close()
  }
</script>

<svelte:window onclick={() => { if (isOpen) close() }} />

<div class="relative" {onkeydown} role="presentation">
  <button type="button" class="btn-icon btn-icon-sm hover:preset-tonal" aria-label="Node actions {node.name} menu" aria-haspopup="menu" aria-expanded={isOpen}
    onclick={(event) => { event.stopPropagation(); isOpen = !isOpen; chooser = undefined }}>
    <i class="bi bi-three-dots" aria-hidden="true"></i>
  </button>
  {#if isOpen}
    <div role="menu" tabindex="-1" class="absolute end-0 z-20 min-w-44 card preset-filled-surface-50-950 border border-surface-200-800 shadow-xl p-1 flex flex-col text-nowrap"
      onclick={(event) => { event.stopPropagation() }} onkeydown={onkeydown}>
      {#if chooser !== undefined}
        {#each slots as slot (slot.uid)}
          <button type="button" role="menuitem" class="text-start p-2 hover:preset-tonal" onclick={() => { runChoice(chooser as Chooser, slot.uid) }}>{slot.title}</button>
        {/each}
      {:else}
        {#if slots.length > 0}
          <button type="button" role="menuitem" class="text-start p-2 hover:preset-tonal" onclick={() => { chooseSlot('child') }}>Add child</button>
        {/if}
        {#if !isRoot}
          <button type="button" role="menuitem" class="text-start p-2 hover:preset-tonal" onclick={() => { addNextTo(0) }}>Add above</button>
          <button type="button" role="menuitem" class="text-start p-2 hover:preset-tonal" onclick={() => { addNextTo(1) }}>Add below</button>
          <button type="button" role="menuitem" class="text-start p-2 hover:preset-tonal" onclick={duplicate}>Duplicate</button>
        {/if}
        <button type="button" role="menuitem" class="text-start p-2 hover:preset-tonal" onclick={copy}>Copy</button>
        {#if slots.length > 0}
          <button type="button" role="menuitem" class="text-start p-2 hover:preset-tonal" onclick={() => { chooseSlot('paste') }}>Paste into slot</button>
        {/if}
        {#if !isRoot}
          <button type="button" role="menuitem" class="text-start p-2 hover:preset-tonal" onclick={move}>Move to…</button>
          <button type="button" role="menuitem" class="text-start p-2 hover:preset-tonal text-error-600-400" onclick={remove}>Delete</button>
        {/if}
      {/if}
    </div>
  {/if}
</div>

<ComponentPicker bind:open={isPickerOpen} slot={slotSchema} onpick={addPicked} />
{#if isMoveOpen && editor !== undefined}
  <MoveNodeModal bind:open={isMoveOpen} nodeUid={node.uid} {contents} {componentSchemas} {editor} />
{/if}
