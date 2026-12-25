<script lang="ts">
  import { page } from '$app/state'
  import type { DocumentReferenceMetaSchema } from '#lib/script/components/componentHeader/component/types.js'
  import ParalelInputs from '#lib/components/editors/ParalelInputs.svelte'
  import ConstraintInput from '#lib/components/editors/ConstraintInput.svelte'
  import { Label } from '#lib/components/ui/index.js'
  import { Listbox, useListCollection, type ListboxRootProps } from '@skeletonlabs/skeleton-svelte'

  interface Props {
    schema: DocumentReferenceMetaSchema
  }
  const { schema }: Props = $props()

  // COMPONENTS.CATALOG-14
  const catalog: string[] = $derived(page.data.collections)
  const accepted = $derived(schema.items.properties.collection.enum ?? [])
  const offered = $derived([...catalog, ...accepted.filter(name => !catalog.includes(name))])

  const labelOf = (name: string): string => catalog.includes(name) ? name : `${name} (no longer exists)`

  function collectionSchemaAccepting (names: string[]) {
    const { enum: _, ...anyCollection } = schema.items.properties.collection
    return names.length === 0 ? anyCollection : { ...anyCollection, enum: names }
  }

  function replaceAccepted (names: string[]) {
    const collection = collectionSchemaAccepting(names)
    schema.items = { ...schema.items, properties: { ...schema.items.properties, collection } }
  }

  const inOfferedOrder = (names: string[]): string[] => offered.filter(name => names.includes(name))

  const chooseAccepted: ListboxRootProps['onValueChange'] = ({ value }) => {
    replaceAccepted(inOfferedOrder(value))
  }

  const collection = $derived(useListCollection({ items: offered, itemToString: labelOf }))
</script>

{#snippet option (name: string)}
  <Listbox.Item item={name} class="flex cursor-pointer items-center justify-between gap-4 rounded px-2 py-1.5 text-sm hover:preset-tonal data-highlighted:preset-tonal">
    <Listbox.ItemText>{labelOf(name)}</Listbox.ItemText>
    <Listbox.ItemIndicator />
  </Listbox.Item>
{/snippet}

<div class="py-2">
  <Listbox {collection} value={accepted} onValueChange={chooseAccepted} selectionMode="multiple">
    <Listbox.Label class="label-text">Accepted collections</Listbox.Label>
    <Listbox.Content class="card max-h-56 overflow-y-auto border border-surface-200-800 p-1">
      {#each offered as name (name)}
        {@render option(name)}
      {/each}
    </Listbox.Content>
  </Listbox>
  {#if accepted.length === 0}
    <p class="text-sm text-surface-600-400">Any collection</p>
  {/if}
</div>

<ParalelInputs>
  <Label>
    Minimum documents:
    <ConstraintInput {schema} constraint="minItems" />
  </Label>
  <Label>
    Maximum documents:
    <ConstraintInput {schema} constraint="maxItems" />
  </Label>
</ParalelInputs>
