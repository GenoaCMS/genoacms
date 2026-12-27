<script lang="ts">
  import { resolve } from '$app/paths'
  import type { DocumentReferenceValue } from '#lib/script/components/componentHeader/attribute/types.js'
  import type { ReferencedDocument } from '#lib/script/components/composition/references.server.js'
  import { Button } from '#lib/components/ui/index.js'
  import DragHandle from '#lib/components/DragHandle.svelte'
  import PermissionGate from '#lib/components/PermissionGate.svelte'
  import Cell from '../../../../../../collections/[collectionName]/Cell.svelte'
  import { cellOf } from '../../../../../../collections/[collectionName]/listing.js'

  interface Props {
    reference: DocumentReferenceValue
    document: Promise<ReferencedDocument | undefined>
    isAccepted: boolean
    onremove: () => void
  }
  const { reference, document, isAccepted, onremove }: Props = $props()

  type Unread = Exclude<ReferencedDocument, { state: 'found' }>

  // COMPONENTS.COMPOSITION-17
  function warningOf (read: Unread): string {
    switch (read.state) {
      case 'no-collection': return `Collection ${read.collection} no longer exists`
      case 'absent': return `Document ${read.id} not found in ${read.collection}`
      case 'failed': return `Could not load ${read.collection}/${read.id}: ${read.message}`
    }
  }

  const documentHref = $derived(resolve('/(admin)/collections/[collectionName]/[documentId]', {
    collectionName: reference.collection,
    documentId: reference.id
  }))
</script>

<div class="rounded-container border border-surface-200-800 bg-surface-50-950 ps-1.5 pe-1.5 py-1.5">
  <div class="flex items-center gap-3">
    <DragHandle label="{reference.collection}/{reference.id}" />
    <i class="bi bi-collection text-lg text-surface-600-400 shrink-0" aria-hidden="true"></i>
    <div class="flex-1 min-w-0 truncate">
      <span class="text-sm font-medium">{reference.collection}</span>
      <span class="font-mono text-xs">{reference.id}</span>
    </div>
    <PermissionGate permission="db:collection:read" resource={reference.collection}>
      <Button href={documentHref} target="_blank" rel="noopener" aria-label="Open {reference.id}" title="Open in a new tab"
        class="btn-icon btn-icon-sm text-surface-600-400 hover:preset-tonal">
        <i class="bi bi-box-arrow-up-right" aria-hidden="true"></i>
      </Button>
    </PermissionGate>
    <button type="button" onclick={onremove} aria-label="Remove {reference.collection}/{reference.id}" title="Remove"
      class="btn-icon btn-icon-sm text-surface-600-400 hover:preset-tonal-error">
      <i class="bi bi-x-lg" aria-hidden="true"></i>
    </button>
  </div>
  {#if !isAccepted}
    <p class="text-sm text-warning-800-200">{reference.collection} is no longer accepted by this attribute</p>
  {/if}
  {#await document}
    <p class="text-sm text-surface-600-400">Loading {reference.collection}/{reference.id}…</p>
  {:then read}
    {#if read === undefined}
      <p class="text-sm text-surface-600-400">Loading {reference.collection}/{reference.id}…</p>
    {:else if read.state === 'found'}
      <dl class="grid grid-cols-[max-content_minmax(0,1fr)] items-center">
        {#each read.fields as field (field.name)}
          <dt class="text-xs text-surface-600-400">{field.name}</dt>
          <dd class="flex min-w-0">
            <Cell cell={cellOf(field.kind, field.value)} />
          </dd>
        {/each}
      </dl>
    {:else}
      <p class="text-sm text-warning-800-200">{warningOf(read)}</p>
    {/if}
  {/await}
</div>
