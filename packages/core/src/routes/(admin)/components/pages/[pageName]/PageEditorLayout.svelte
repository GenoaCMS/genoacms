<script lang="ts">
  import { untrack, type Snippet } from 'svelte'
  import { goto } from '$app/navigation'
  import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'
  import type { GuardedNavigation } from '#lib/components/unsavedChanges.js'
  import { page } from '$app/state'
  import { Tabs } from '@skeletonlabs/skeleton-svelte'
  import TopPanel from '#lib/components/TopPanel.svelte'
  import PermissionGate from '#lib/components/PermissionGate.svelte'
  import UnsavedChangesGuard from '#lib/components/UnsavedChangesGuard.svelte'
  import UpdatePreviewURL from './UpdatePreviewURL.svelte'
  import UpdateWebhookURLs from './UpdateWebhookURLs.svelte'
  import SavePageContents from './SavePageContents.svelte'
  import Build from './Build.svelte'
  import Undo from './Undo.svelte'
  import Redo from './Redo.svelte'
  import PreviewFrame from './PreviewFrame.svelte'
  import PageTree from './PageTree.svelte'
  import Breadcrumbs from './Breadcrumbs.svelte'
  import SplitPane from './SplitPane.svelte'
  import { PageEditorState } from './editorState.svelte.js'
  import { provideEditorState } from './editorContext.js'
  import { holdsEitherEdit } from './editPermission.js'
  import { matchEditorShortcut } from './shortcuts.js'
  import { saveWorkingPage, step } from './editorCommands.js'

  /**
   * One page being edited: the working copy every editor below shares, and the top panel that
   * saves, builds and steps through it (COMPONENTS.COMPOSITION-19, COMPONENTS.COMPOSITION-20).
   */
  interface Props {
    data: ConstructorParameters<typeof PageEditorState>[0] & { composableComponents?: Promise<ComponentHeader[]> }
    children: Snippet
  }
  const { data, children }: Props = $props()

  const editor = new PageEditorState(untrack(() => data))
  editor.nodeUidSource = () => page.shallow?.params?.nodeUid ?? page.params.nodeUid
  provideEditorState(editor)

  const pageName = $derived(editor.savedPage.name)
  const canEdit = $derived(holdsEitherEdit(page.data.grants))

  // COMPONENTS.COMPOSITION-23
  let activeTab = $state('component')
  const showComponentTab = () => { activeTab = 'component' }

  // COMPONENTS.COMPOSITION-19: merge composable catalog headers into editor.componentSchemas for cross-page paste.
  $effect(() => {
    const pending = data.composableComponents
    if (pending === undefined) return
    let active = true
    pending.then(headers => { if (active) editor.mergeSchemas(headers) }).catch(() => undefined)
    return () => { active = false }
  })

  // COMPONENTS.COMPOSITION-19: when undo or redo removes the active node, shallow-replace the URL to rootNodeUid.
  $effect(() => {
    const requested = page.shallow?.params?.nodeUid ?? page.params.nodeUid
    const root = editor.workingContents.rootNodeUid
    if (requested !== undefined && !Object.hasOwn(editor.workingContents.nodes, requested)) {
      goto(`/components/pages/${pageName}/${root}`, { shallow: true, replaceState: true })
    }
  })

  const NODE_ROUTE = '/(admin)/components/pages/[pageName]/[nodeUid]'
  const leavesThisPage = (navigation: GuardedNavigation): boolean =>
    navigation.to?.route.id !== NODE_ROUTE || navigation.to?.params?.pageName !== untrack(() => pageName)

  const backClickAction = (event: MouseEvent) => {
    event.preventDefault()
    history.back()
  }

  function onkeydown (event: KeyboardEvent) {
    const shortcut = matchEditorShortcut(event)
    if (shortcut === undefined) return
    event.preventDefault()
    if (shortcut === 'save') {
      if (canEdit && !editor.isBusy) saveWorkingPage(editor, pageName)
      return
    }
    if (canEdit) step(editor, pageName, shortcut)
  }
</script>

<svelte:window {onkeydown} />

<UnsavedChangesGuard dirty={editor.dirty} shouldGuard={leavesThisPage} />

<div class="h-full flex flex-col @container lg:overflow-hidden">
  <TopPanel hrefBack="" onclick={backClickAction}>
    <h1 class="text-2xl">
      {pageName}
    </h1>
    {#snippet right()}
      <!-- Each gate mirrors what the page service demands. Undo and redo need either edit
           permission, because a history entry does not record which kind of change it was;
           publishing needs content editing as well, because it saves before it builds. -->
      {#if canEdit}
        <Undo />
        <Redo />
      {/if}
      <Build />
      <SavePageContents />
      <PermissionGate permission="pages:content_edit">
        <UpdatePreviewURL value={editor.savedPage.previewURL}/>
      </PermissionGate>
      <PermissionGate permission="pages:publish">
        <UpdateWebhookURLs urls={editor.savedPage.webhookURLs ?? []} />
      </PermissionGate>
    {/snippet}
  </TopPanel>

  <SplitPane side={editorPanel}>
    {#snippet preview(isResizingSplit: boolean)}
      <PreviewFrame
        page={pageName}
        previewURL={editor.savedPage.previewURL}
        workingContents={editor.workingContents}
        componentSchemas={editor.componentSchemas}
        activeNodeUid={editor.activeNodeUid}
        disablePointerEvents={isResizingSplit}
      />
    {/snippet}
  </SplitPane>
</div>

{#snippet editorPanel()}
  <Tabs value={activeTab} onValueChange={(e) => { activeTab = e.value }}>
    <Tabs.List class="px-4 pt-2">
      <Tabs.Trigger value="component">Component</Tabs.Trigger>
      <Tabs.Trigger value="structure">Structure</Tabs.Trigger>
      <Tabs.Indicator />
    </Tabs.List>
    <Tabs.Content value="component">
      <Breadcrumbs contents={editor.workingContents} componentSchemas={editor.componentSchemas} activeNodeUid={editor.activeNodeUid} />
      {@render children()}
    </Tabs.Content>
    <Tabs.Content value="structure">
      <PageTree contents={editor.workingContents} componentSchemas={editor.componentSchemas} activeNodeUid={editor.activeNodeUid} onselect={showComponentTab} />
    </Tabs.Content>
  </Tabs>
{/snippet}
