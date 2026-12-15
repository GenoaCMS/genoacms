<script lang="ts">
  import { onDestroy, untrack } from 'svelte'
  import { resolve } from '$app/paths'
  import { page } from '$app/state'
  import type { AttributeData } from '#lib/script/components/page/entry/types.js'
  import type { DocumentReferenceAttributeType } from '#lib/script/components/componentHeader/component/types.js'
  import type { DocumentReferenceValue } from '#lib/script/components/componentHeader/attribute/types.js'
  import type { ReferencedDocument as Read } from '#lib/script/components/page/references.server.js'
  import type { SelectionInitData } from '#lib/script/selection/SelectAction.svelte.js'
  import type { SelectionParameters } from '#lib/script/database/SelectionRune.svelte.js'
  import { Card } from '#lib/components/ui/index.js'
  import PickerButton from '#lib/components/editors/PickerButton.svelte'
  import AttributeTypeIcon from '#lib/components/components/AttributeTypeIcon.svelte'
  import { ITC } from '#lib/script/utils.js'
  import OrderControls from '#lib/components/OrderControls.svelte'
  import Sortable from '#lib/components/Sortable.svelte'
  import { mergeOrderedSelection } from '#lib/script/components/page/listOrder.js'
  import ReferencedDocument from './ReferencedDocument.svelte'
  import { useStoredReferences } from '../../../storedReferences.js'
  import { pickedDocument } from '../../documents.remote'

  interface Props {
    data: AttributeData<DocumentReferenceAttributeType>,
    onvalue: (value: DocumentReferenceValue[]) => void
  }
  const { data, onvalue }: Props = $props()

  interface Picker {
    collection: string
    href: string
    channel: ITC
  }

  const keyOf = ({ collection, id }: DocumentReferenceValue): string => JSON.stringify([collection, id])

  const references = $derived(data.value ?? [])
  const accepted = $derived(data.schema.items.properties.collection.enum)

  // PGE-17
  const readStoredReferences = useStoredReferences()
  const openedWith = new Set(untrack(() => data.value ?? []).map(keyOf))
  const reads: Record<string, Promise<Read | undefined>> = {}
  let stored: Promise<Read[]> | undefined

  async function readStored (reference: DocumentReferenceValue): Promise<Read | undefined> {
    stored ??= readStoredReferences()
    let documents: Read[]
    try {
      documents = await stored
    } catch {
      return await readAsUser(reference)
    }
    return documents.find(document => keyOf(document) === keyOf(reference))
  }

  async function readAsUser ({ collection, id }: DocumentReferenceValue): Promise<Read> {
    return await pickedDocument({ collection, id })
  }

  const failedRead = ({ collection, id }: DocumentReferenceValue, error: unknown): Read => {
    const { body, message } = (error ?? {}) as { body?: { message: string }, message?: string }
    return { collection, id, state: 'failed', message: body?.message ?? message ?? String(error) }
  }

  async function readDocument (reference: DocumentReferenceValue): Promise<Read | undefined> {
    const read = openedWith.has(keyOf(reference)) ? readStored : readAsUser
    return await read(reference).catch((error: unknown) => failedRead(reference, error))
  }

  function documentOf (reference: DocumentReferenceValue): Promise<Read | undefined> {
    return (reads[keyOf(reference)] ??= readDocument(reference))
  }

  // PGE-16
  const referencesOutside = (collection: string): DocumentReferenceValue[] =>
    references.filter(reference => reference.collection !== collection)

  const idsInto = (collection: string): string[] =>
    references.filter(reference => reference.collection === collection).map(reference => reference.id)

  function hasRoom (collection: string): boolean {
    const { maxItems } = data.schema
    return maxItems === undefined || referencesOutside(collection).length < maxItems
  }

  function initDataOf (collection: string): SelectionInitData<string, Partial<SelectionParameters>> {
    const { maxItems } = data.schema
    return {
      parameters: { maxItems: maxItems === undefined ? 0 : maxItems - referencesOutside(collection).length },
      defaultValue: idsInto(collection)
    }
  }

  function replaceReferencesInto (collection: string, ids: string[]) {
    const selected = ids.map(id => ({ collection, id }))
    onvalue(mergeOrderedSelection(references, selected, keyOf, reference => reference.collection === collection))
  }

  async function offerSelection (collection: string, channel: ITC) {
    if (!hasRoom(collection)) {
      channel.send('selectionKill')
      return
    }
    channel.send('selectionInitData', initDataOf(collection))
    const selected = await channel.once('selectionDone') as string[]
    if (selected.length > 0) replaceReferencesInto(collection, selected)
    channel.send('selectionKill')
  }

  // PCK-1, PCK-2
  function openPicker (collection: string): Picker {
    const selectionId = crypto.randomUUID()
    const channel = new ITC(selectionId)
    channel.on('selectionInit', async () => { await offerSelection(collection, channel) })
    const collectionHref = resolve('/(admin)/collections/[collectionName]', { collectionName: collection })
    return { collection, href: `${collectionHref}?selectionId=${selectionId}`, channel }
  }

  const pickable: string[] = untrack(() => {
    const readable: string[] = page.data.readableCollections ?? []
    return accepted === undefined ? readable : readable.filter(name => accepted.includes(name))
  })
  const pickers = pickable.map(openPicker)
  const choosable = $derived(pickers.filter(picker => hasRoom(picker.collection)))

  function remove (removed: DocumentReferenceValue) {
    onvalue(references.filter(reference => keyOf(reference) !== keyOf(removed)))
  }

  onDestroy(() => {
    for (const picker of pickers) picker.channel.close()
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
  <div class="flex flex-col gap-2">
    {#if references.length > 0}
      <Sortable data={references} {keyOf} type="document-references-{data.uid}" onorder={onvalue}>
        {#snippet item(reference, controls)}
          <div class="py-1">
            <ReferencedDocument
              {reference}
              document={documentOf(reference)}
              isAccepted={accepted?.includes(reference.collection) ?? true}
              onremove={() => remove(reference)}
            >
              {#snippet ordering()}
                <OrderControls label="{reference.collection}/{reference.id}" {...controls} />
              {/snippet}
            </ReferencedDocument>
          </div>
        {/snippet}
      </Sortable>
    {:else}
      <p>No document referenced yet</p>
    {/if}
    {#each choosable as picker (picker.collection)}
      <PickerButton href={picker.href} label="Choose from {picker.collection}" icon="bi-collection" />
    {/each}
  </div>
</Card>
