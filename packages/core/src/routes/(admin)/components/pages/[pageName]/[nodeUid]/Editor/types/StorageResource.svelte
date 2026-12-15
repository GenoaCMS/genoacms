<script lang="ts">
  import type { AttributeData } from '#lib/script/components/page/entry/types.js'
  import type { StorageResourceAttributeType } from '#lib/script/components/componentHeader/component/types.js'
  import type {
    StorageResourceValue,
    StorageResourcesAttributeValue
  } from '#lib/script/components/componentHeader/attribute/types.js'
  import type { SelectionInitData } from '#lib/script/storage/SelectActionRune.svelte.js'
  import type { SelectionParameters } from '#lib/script/storage/SelectionRune.svelte.js'
  import { mergeOrderedSelection } from '#lib/script/components/page/listOrder.js'
  import { Card } from '#lib/components/ui/index.js'
  import { ITC } from '#lib/script/utils.js'
  import { onDestroy } from 'svelte'
  import AttributeTypeIcon from '#lib/components/components/AttributeTypeIcon.svelte'
  import OrderControls from '#lib/components/OrderControls.svelte'
  import Sortable from '#lib/components/Sortable.svelte'

  /**
   * Choosing the files a storage-resource attribute holds (PGE-22).
   *
   * A list, because the attribute is one. Selection happens in another window: the storage browser
   * opens as a separate page and answers over `ITC`, so the value arrives in a callback. The picker
   * returns the whole selection, merged into the list without moving what stays selected.
   */

  interface Props {
    data: AttributeData<StorageResourceAttributeType>,
    onvalue: (v: StorageResourcesAttributeValue) => void
  }
  const { data, onvalue }: Props = $props()

  const selectionId = crypto.randomUUID()
  const itc = new ITC(selectionId)
  const selectHref = `/storage?selectionId=${selectionId}`

  const resources = $derived(data.value ?? [])
  const keyOf = (resource: StorageResourceValue): string => `${resource.bucket}/${resource.name}`

  itc.on('selectionInit', async () => {
    const initData: SelectionInitData<StorageResourceValue, Partial<SelectionParameters>> = {
      parameters: { maxItems: data.schema.maxItems },
      defaultValue: resources.length > 0 ? $state.snapshot(resources) : undefined
    }
    itc.send('selectionInitData', initData)

    const selection = await itc.once('selectionDone') as StorageResourcesAttributeValue
    onvalue(mergeOrderedSelection(resources, selection, keyOf))
    itc.send('selectionKill')
  })

  function remove (removed: StorageResourceValue) {
    onvalue(resources.filter(resource => keyOf(resource) !== keyOf(removed)))
  }

  onDestroy(() => {
    itc.close()
  })
</script>

<Card class="p-4">
  <div class="flex">
    <div class="me-3">
      <AttributeTypeIcon type={data.type} />
    </div>
    <h3 class="text-xl pb-3">
      {data.name}
    </h3>
  </div>
  {#if resources.length > 0}
    <Sortable data={resources} {keyOf} type="storage-resources-{data.uid}" onorder={onvalue}>
      {#snippet item(resource, controls)}
        <div class="flex items-center gap-2 py-1">
          <div class="flex-1 min-w-0 truncate">
            Bucket: {resource.bucket}<br>
            Filename: {resource.name}
          </div>
          <OrderControls label={resource.name} {...controls} />
          <button type="button" class="btn-icon btn-icon-sm hover:preset-tonal-error" aria-label="Remove {resource.name}"
            onclick={() => remove(resource)}>
            <i class="bi bi-x-lg" aria-hidden="true"></i>
          </button>
        </div>
      {/snippet}
    </Sortable>
  {:else}
    <p>No file selected yet</p>
  {/if}
  <a href={selectHref} target="_blank" class="btn preset-tonal mt-2 inline-flex items-center gap-2">
    <i class="bi bi-folder2-open" aria-hidden="true"></i>
    Choose files
  </a>
</Card>
