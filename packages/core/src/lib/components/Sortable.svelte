<script lang="ts" generics="T">
  import type { Snippet } from 'svelte'
  import { dragHandleZone } from 'svelte-dnd-action'

  interface ItemControls {
    index: number
    count: number
    moveUp: () => void
    moveDown: () => void
  }

  interface Props {
    data: Array<T>,
    item: Snippet<[T, ItemControls]>,
    isId?: boolean,
    keyOf?: (item: T, index: number) => string,
    type?: string,
    onorder: (d: Array<T>) => void
  }
  type SortableItem = { id: T | string, data: T }
  const flipDurationMs = 300
  const { data, item, isId, keyOf, type, onorder }: Props = $props()
  let items: Array<SortableItem> = $state.raw([])
  let isSorting = $state(false)

  function idOf (value: T, index: number): T | string {
    if (keyOf !== undefined) return keyOf(value, index)
    return isId ? value : crypto.randomUUID()
  }
  function getItems (data: Array<T>): Array<SortableItem> {
    return data.map((value, index) => ({ id: idOf(value, index), data: value }))
  }
  function handleDndConsider (e: CustomEvent) {
    isSorting = true
    items = e.detail.items
  }
  function handleDndFinalize (e: CustomEvent) {
    isSorting = false
    items = e.detail.items
    onorder(extractData(items))
  }
  function extractData (items: Array<SortableItem>) {
    return items.map(i => i.data)
  }
  function swapped (from: number, to: number): Array<T> {
    const next = [...data]
    ;[next[from], next[to]] = [next[to], next[from]]
    return next
  }
  function controlsOf (index: number): ItemControls {
    return {
      index,
      count: data.length,
      moveUp: () => { if (index > 0) onorder(swapped(index, index - 1)) },
      moveDown: () => { if (index < data.length - 1) onorder(swapped(index, index + 1)) }
    }
  }
  $effect(() => {
    if (!isSorting) items = getItems(data)
  })
</script>

<div
  use:dragHandleZone={{ items, flipDurationMs, type }}
  onconsider={handleDndConsider}
  onfinalize={handleDndFinalize}>
  {#each items as { id, data: value }, index (id)}
    {@render item(value, controlsOf(index))}
  {/each}
</div>
