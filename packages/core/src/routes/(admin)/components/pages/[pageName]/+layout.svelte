<script lang="ts">
  import TopPanel from '#lib/components/TopPanel.svelte'
  import UpdatePreviewURL from './UpdatePreviewURL.svelte'
  import UpdateWebhookURLs from './UpdateWebhookURLs.svelte'
  import SavePageContents from './SavePageContents.svelte'
  import Build from './Build.svelte'
  import Undo from './Undo.svelte'
  import Redo from './Redo.svelte'
  import PermissionGate from '#lib/components/PermissionGate.svelte'

  const { children, data } = $props()

  const backClickAction = (event: MouseEvent) => {
    event.preventDefault()
    history.back()
  }
</script>

<div class="h-full flex flex-col @container">
  <TopPanel hrefBack="" onclick={backClickAction}>
    <h1 class="text-2xl">
      {data.page.name}
    </h1>
    {#snippet right()}
      <!-- Each gate mirrors what the page service demands. Undo and redo need both edit
           permissions, because a history entry does not record which kind of change it was;
           publishing needs content editing as well, because it saves before it builds. -->
      <PermissionGate permission={['pages:content_edit', 'pages:structure_edit']}>
        <Undo isEnabled={data.canUndo}/>
        <Redo isEnabled={data.canRedo}/>
      </PermissionGate>
      <PermissionGate permission={['pages:content_edit', 'pages:publish']}>
        <Build />
      </PermissionGate>
      <PermissionGate permission="pages:content_edit">
        <SavePageContents />
        <UpdatePreviewURL value={data.page.previewURL}/>
      </PermissionGate>
      <PermissionGate permission="pages:publish">
        <UpdateWebhookURLs urls={data.page.webhookURLs ?? []} />
      </PermissionGate>
    {/snippet}
  </TopPanel>

  <div class="flex-grow grid lg:grid-cols-6">
    <div class="order-1 lg:order-0 lg:col-span-4 min-w-0 flex justify-center items-center bg-surface-100-900/30 border-x border-surface-200-800 p-4">
      {#if data.page.previewURL}
        <iframe src={data.page.previewURL} title="Preview" class="w-full h-full border border-surface-200-800 rounded"></iframe>
      {:else}
        <div class="text-2xl">
          No preview URL set
        </div>
      {/if}
    </div>
    <div class="order-0 lg:order-1 lg:col-span-2 min-w-0">
      {@render children?.()}
    </div>
  </div>
</div>
