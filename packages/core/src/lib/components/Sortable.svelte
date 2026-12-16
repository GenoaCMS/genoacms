<script lang="ts" generics="T">
  import type { Snippet } from 'svelte'
  import { dragHandleZone } from 'svelte-dnd-action'

  interface Props {
    data: Array<T>,
    item: Snippet<[T]>,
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
  $effect(() => {
    if (!isSorting) items = getItems(data)
  })
</script>

<div
  use:dragHandleZone={{ items, flipDurationMs, type }}
  onconsider={handleDndConsider}
  onfinalize={handleDndFinalize}>
  {#each items as { id, data: value } (id)}
    {@render item(value)}
  {/each}
</div>
