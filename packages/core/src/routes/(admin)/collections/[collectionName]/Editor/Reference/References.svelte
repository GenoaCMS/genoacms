<script lang="ts">
  import type { SchemaObject } from '#lib/script/schema.js'
  import { onDestroy } from 'svelte'
  import { resolve } from '$app/paths'
  import { ITC } from '#lib/script/utils.js'
  import { referenceTarget } from '#lib/script/database/fieldKind.js'
  import PickerButton from '#lib/components/editors/PickerButton.svelte'
  import DocumentReference from './DocumentReference.svelte'

  type T = string | number | boolean
  type Props = {
    schema: SchemaObject;
    value: Array<T> | undefined;
    onvalue: (value: Array<T>) => void;
  }
  const { schema, value, onvalue }: Props = $props()
  let references: Array<T> = $state(value || [])
  const selectionId = crypto.randomUUID()
  const itc = new ITC(selectionId)
  const collectionId = getReferenceCollectionId(schema)
  const pickerHref = `${resolve('/(admin)/collections/[collectionName]', { collectionName: collectionId })}?selectionId=${selectionId}`

  function deleteReference (reference: T) {
    references = references.filter((item) => item !== reference)
    updateValue()
  }
  function getReferenceCollectionId (schema: SchemaObject) {
    const collection = referenceTarget(schema)
    if (!collection) { throw new Error('For reference use helper function') }
    return collection
  }
  function updateValue () {
    onvalue(references)
  }

  itc.on('selectionInit', async () => {
    const parameters = {
      maxItems: 0,
    }
    const selectionInitData = {
      parameters,
      defaultValue: $state.snapshot(references),
    }
    itc.send('selectionInitData', selectionInitData)
    const selection = (await itc.once('selectionDone')) as Array<T>
    itc.send('selectionKill')
    if (selection.length < 1) return
    references = selection
    updateValue()
  })

  onDestroy(() => {
    itc.close()
  })
</script>

<div class="flex flex-col gap-2">
  {#each references as reference, index (index)}
    <DocumentReference {reference} {collectionId} {deleteReference} />
  {/each}
  <PickerButton
    href={pickerHref}
    label={references.length === 0 ? `Choose from ${collectionId}` : 'Edit selection'}
    icon="bi-collection"
  />
</div>
