<script lang="ts">
  import { goto } from '$app/navigation'
  import { page } from '$app/state'
  import type { ComponentNode as ComponentNodeT } from '#lib/script/components/composition/entry/types.js'
  import { summarizeNode } from '#lib/script/components/composition/summary.js'
  import { Card } from '#lib/components/ui/index.js'
  import DragHandle from '#lib/components/DragHandle.svelte'
  import { confirmationModal } from '#lib/script/alert.svelte.js'

  interface Props {
    node: ComponentNodeT,
    attributeOrder?: string[],
    ondelete: (uid: string) => void,
    onduplicate: (uid: string) => void,
    oncopy: (uid: string) => void
  }
  const { node, attributeOrder, ondelete, onduplicate, oncopy }: Props = $props()

  const href = $derived(`/components/compositions/${page.params?.compositionName}/${node.uid}`)

  async function deleteNode () {
    const confirmation = await confirmationModal(`Do you want to delete component ${node.name}?`)
    if (confirmation.isConfirmed) {
      ondelete(node.uid)
    }
  }

  function open (event: MouseEvent) {
    event.preventDefault()
    goto(href, { shallow: true })
  }
</script>

<Card class="p-3 mt-1">
  <div class="flex flex-wrap items-center gap-2">
    <DragHandle label={node.name} />
    <div class="me-auto min-w-0">
      {node.name} <span class="text-xs opacity-70">{summarizeNode(node, attributeOrder)}</span>
    </div>
    <div class="ms-auto flex flex-wrap items-center gap-1">
      <a {href} onclick={open} aria-label="Edit" class="btn-icon btn-icon-sm hover:preset-tonal">
        <i class="bi bi-pencil-square" aria-hidden="true"></i>
      </a>
      <button type="button" class="btn-icon btn-icon-sm hover:preset-tonal" aria-label="Duplicate" onclick={() => { onduplicate(node.uid) }}>
        <i class="bi bi-files" aria-hidden="true"></i>
      </button>
      <button type="button" class="btn-icon btn-icon-sm hover:preset-tonal" aria-label="Copy" onclick={() => { oncopy(node.uid) }}>
        <i class="bi bi-clipboard" aria-hidden="true"></i>
      </button>
      <button aria-label="Delete" type="button" class="btn-icon btn-icon-sm cursor-pointer" onclick={deleteNode}>
        <i class="bi bi-trash text-red-700" aria-hidden="true"></i>
      </button>
    </div>
  </div>
</Card>
