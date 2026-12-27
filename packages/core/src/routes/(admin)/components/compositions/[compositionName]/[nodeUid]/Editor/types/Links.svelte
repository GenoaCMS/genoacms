<script lang="ts">
  import { untrack } from 'svelte'
  import type { AttributeData } from '#lib/script/components/composition/entry/types.js'
  import type { LinkAttributeType } from '#lib/script/components/componentHeader/component/types.js'
  import type { LinkAttributeValue } from '#lib/script/components/componentHeader/attribute/types.js'
  import Link from './Link.svelte'
  import { Card } from '#lib/components/ui/index.js'
  import AttributeTypeIcon from '#lib/components/components/AttributeTypeIcon.svelte'
  import DragHandle from '#lib/components/DragHandle.svelte'
  import Sortable from '#lib/components/Sortable.svelte'
  import { page } from '$app/state'

  interface Props {
    data: AttributeData<LinkAttributeType>,
    onvalue: (value: LinkAttributeValue[]) => void
  }
  const { data, onvalue }: Props = $props()

  interface Row { id: string, link: LinkAttributeValue }

  // COMPONENTS.COMPOSITION-22, COMPONENTS.COMPOSITION-12
  let rows = $state.raw<Row[]>(untrack(() => (data.value ?? []).map(link => ({ id: crypto.randomUUID(), link: structuredClone($state.snapshot(link)) }))))
  const showAddLink = $derived(!data.schema.maxItems || rows.length < data.schema.maxItems)

  function emit (next: Row[]) {
    rows = next
    onvalue(next.map(row => structuredClone($state.snapshot(row.link))))
  }

  function addLink () {
    // No `url` member. The shared vocabulary omits whichever member the other kind uses, and an
    // empty string is a second way to say "unset" that canonicalizes to different bytes.
    emit([...rows, { id: crypto.randomUUID(), link: { isExternal: false, compositionName: '' } }])
  }

  function updateLink (id: string, link: LinkAttributeValue) {
    emit(rows.map(row => row.id === id ? { id, link } : row))
  }

  function removeLink (id: string) {
    emit(rows.filter(row => row.id !== id))
  }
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
  <Sortable data={rows} keyOf={row => row.id} type="composition-links-{data.uid}" onorder={emit}>
    {#snippet item(row)}
      <div class="py-2">
        <div class="flex items-start gap-1">
          <DragHandle label="link" />
          <div class="flex-1 min-w-0">
            <Link value={row.link} compositions={page.data.compositions} onvalue={(value) => updateLink(row.id, value)} />
          </div>
          <button type="button" class="btn-icon btn-icon-sm hover:preset-tonal-error shrink-0" aria-label="Remove" onclick={() => removeLink(row.id)}>
            <i class="bi bi-trash" aria-hidden="true"></i>
          </button>
        </div>
        <hr class="my-2" />
      </div>
    {/snippet}
  </Sortable>
  {#if showAddLink}
    <div class="flex">
      <button type="button" class="mt-4 mx-auto" onclick={addLink} aria-label="Add link">
        <i class="bi bi-plus-circle text-4xl"></i>
      </button>
    </div>
  {/if}
</Card>
