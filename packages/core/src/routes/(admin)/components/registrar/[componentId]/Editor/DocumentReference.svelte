<script lang="ts">
  import { page } from '$app/state'
  import type { DocumentReferenceMetaSchema } from '#lib/script/components/componentHeader/component/types.js'
  import ParalelInputs from '#lib/components/editors/ParalelInputs.svelte'
  import ConstraintInput from '#lib/components/editors/ConstraintInput.svelte'
  import { Checkbox, Label } from '#lib/components/ui/index.js'

  interface Props {
    schema: DocumentReferenceMetaSchema
  }
  const { schema }: Props = $props()

  // CMP-14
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

  function toggle (toggled: string) {
    const isChosen = (name: string): boolean => accepted.includes(name) !== (name === toggled)
    replaceAccepted(offered.filter(isChosen))
  }
</script>

<fieldset class="py-2">
  <legend class="label-text">Accepted collections</legend>
  <div class="flex flex-wrap gap-x-4 gap-y-2">
    {#each offered as name (name)}
      <Checkbox checked={accepted.includes(name)} onchange={() => toggle(name)}>
        {labelOf(name)}
      </Checkbox>
    {/each}
  </div>
  {#if accepted.length === 0}
    <p class="text-sm text-surface-600-400">Any collection</p>
  {/if}
</fieldset>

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
