<script lang="ts">
    import Document from './Document.svelte'
    import Header from './Header.svelte'
    import SearchForm from './SearchForm.svelte'
    import NoMatch from './NoMatch.svelte'
    import MissingIndex from './MissingIndex.svelte'
    import TopPanel from '#lib/components/TopPanel.svelte'
    import NewDocument from './NewDocument.svelte'
    import ConfirmSelection from './ConfirmSelection.svelte'
    import SelectAll from './SelectAll.svelte'
    import Delete from './Delete.svelte'
    import PermissionGate from '#lib/components/PermissionGate.svelte'
    import ShowMore from '#lib/components/ShowMore.svelte'
    import { untrack } from 'svelte'
    import { toastError } from '#lib/script/alert.svelte.js'
    import { askAgain } from '#lib/script/askAgain.js'
    import { columnsOf, cellsOf, documentCount, appendDocuments, minimumWidth } from './listing'
    import { nextPage } from './listing.remote'
    import type { PageData } from './$types'

    const { data } = $props()

    type Listing = PageData['documents']
    interface Loaded {
      of: Listing
      documents: Listing
      next?: string
    }
    const fresh = (listing: Listing, next?: string): Loaded => ({ of: listing, documents: [], next })

    // COLLECTIONS.LIST-9
    let more: Loaded = $state.raw(untrack(() => fresh(data.documents, data.next)))
    const loaded = $derived(more.of === data.documents ? more : fresh(data.documents, data.next))
    const allDocuments = $derived(appendDocuments(data.documents, loaded.documents))

    const columns = $derived(columnsOf(data.collectionReference))
    const rows = $derived(allDocuments.map(document => ({
      document,
      cells: cellsOf(columns, String(document.reference.id), document.data ?? {})
    })))
    const shownIds = $derived(rows.map(row => row.document.reference.id))
    const count = $derived(documentCount(rows.length, loaded.next !== undefined))
    const hasNoMatch = $derived(data.search.length > 0 && rows.length === 0 && loaded.next === undefined)

    // COLLECTIONS.LIST-7, COLLECTIONS.LIST-9
    const scrolledToTopOf = (_documents: Listing) => (listing: HTMLElement) => { listing.scrollTop = 0 }

    async function showMore () {
      const current = loaded
      if (current.next === undefined) return
      const isStale = () => loaded.of !== current.of
      try {
        const page = await askAgain(nextPage({ collectionName: data.collectionReference.name, pageToken: current.next, search: data.search }))
        if (isStale()) return
        more = { of: current.of, documents: [...current.documents, ...page.documents], next: page.next }
      } catch {
        if (!isStale()) toastError('Failed to load more documents')
      }
    }
</script>
<div class="h-full flex flex-col">
  <TopPanel>
    <h1 class="text-2xl">
      Collection: {data.collectionReference.name}
    </h1>
    {#snippet right()}
      <ConfirmSelection />
      <!-- Deleting is offered only to a principal who may delete here. The service refuses it
           regardless; hiding it keeps the toolbar honest about what it can do.

           **Before the select-all control, never after it.** This group is anchored to the right, so a
           control that appears extends it leftwards and every control before it shifts. Putting Delete
           after would land it exactly where "select all" had just been clicked, turning a second click
           in the same spot into a deletion. Ordered as the storage browser's toolbar is, for the same
           reason. -->
      <PermissionGate permission="db:collection:delete" resource={data.collectionReference.name}>
        <Delete />
      </PermissionGate>
      <SelectAll documentIds={shownIds} />
      <!-- Creating a document is a write on this collection, which is what the database service
           demands when the form is submitted. -->
      <PermissionGate permission="db:collection:write" resource={data.collectionReference.name}>
        <NewDocument collectionReference={data.collectionReference}/>
      </PermissionGate>
    {/snippet}
  </TopPanel>
  <!-- COLLECTIONS.LIST-1, COLLECTIONS.LIST-7, COLLECTIONS.LIST-9 -->
  <SearchForm
    searchable={data.searchable}
    search={data.search}
    idField={data.collectionReference.primaryKey.key}
    count={data.missingIndex === undefined ? count : undefined}
  />
  <div data-testid="listing" class="relative flex-1 min-h-0 overflow-auto" {@attach scrolledToTopOf(data.documents)}>
    <div style:min-width="calc({minimumWidth(columns)} + 2.5rem)">
      <Header {columns} />
      {#each rows as row (row.document.reference.id)}
        <Document reference={row.document.reference} {columns} cells={row.cells} />
      {/each}
    </div>
    {#if data.missingIndex !== undefined}
      <MissingIndex errorId={data.missingIndex.errorId} />
    {:else if hasNoMatch}
      <NoMatch searchable={data.searchable} search={data.search} />
    {/if}
    {#if loaded.next !== undefined}
      <ShowMore onclick={showMore} />
    {/if}
  </div>
</div>
