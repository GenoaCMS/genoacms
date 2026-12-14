<script lang="ts">
  import { untrack } from 'svelte'
  import type { SubmitFunction } from '$app/forms'
  import type { AttributeValue } from '#lib/script/components/componentHeader/attribute/types.js'
  import type { ComponentNode as Node } from '#lib/script/components/page/entry/types.js'
  import type { BuildOutcome } from '#lib/script/components/page/page.server.js'
  import ComponentNode from './Editor/ComponentNode.svelte'
  import { alertPending, toastError, toastSuccess, toastWarning } from '#lib/script/alert.svelte.js'
  import { enhance } from '$app/forms'
  import { invalidate } from '$app/navigation'
  import { pageEditorData } from '#lib/script/components/page/editorData.js'
  import { page } from '$app/state'

  /**
   * Editing one node of a page, and the forms the top panel's buttons submit.
   *
   * Split out of the route so the route can **key it on the loaded node**. This holds a working copy
   * in `$state`, which is initialized once — so after an undo the storage was correct and the screen
   * went on showing the tree from before it. The component editor was keyed for the same reason and
   * carries the same note.
   *
   * The forms live here rather than in the layout because they carry this working copy. The buttons
   * that submit them are in the layout, associated by `form=` — a page's top panel belongs to the
   * page, and the thing being saved belongs to the node.
   */
  const { node }: { node: Node } = $props()

  const currentNode = $state(untrack(() => node))

  /**
   * Runs a page action behind the pending alert, and **always takes the alert down again**.
   *
   * `alertPending` returns a handle whose `close` was never called here. The alert is a
   * `fixed inset-0` backdrop, so every save, undo and redo left an overlay covering the editor that
   * nothing could dismiss — the page had to be reloaded to touch anything again.
   *
   * It was also disguising the state of three defects and inventing a passing test: *"redo"* timed
   * out on a button the overlay was covering, and *"undo"* **passed** because it asserted only that
   * the tree differed from where it started, and an inert page reads back as empty strings.
   *
   * The alert closes **before** the result is inspected, so a refusal takes it down too. Closing
   * inside the success branch would leave the overlay up exactly when something had gone wrong and
   * the author most needs to read the error behind it.
   */
  const CONFLICT = 'Changed elsewhere. Reload to see the latest version.'

  const enhanceAction = (
    pending: string,
    succeeded: string,
    failed: string,
    reload = false,
    warningOf?: (data: unknown) => string | undefined
  ): SubmitFunction => () => {
    const alert = alertPending(pending)
    return async ({ result }) => {
      alert.close()
      if (result.type !== 'success') {
        // The reason, not just the verb. A bare "Redo failed" is what an author saw whether the
        // server refused, threw, or was never reached — three faults with three different fixes.
        const reason = result.type === 'error'
          ? result.error?.message
          : result.type === 'failure'
            ? String((result.data as Record<string, unknown> | undefined)?.reason ?? '')
            : ''
        toastError(reason.startsWith('conflict/modified-since') ? CONFLICT : reason ? `${failed}: ${reason}` : failed)
        return
      }
      if (reload) await invalidate(pageEditorData)
      const warning = warningOf?.(result.data)
      if (warning === undefined) toastSuccess(succeeded)
      else toastWarning(warning)
    }
  }

  type BuildAnswer = Partial<BuildOutcome> | undefined

  // TRE-6
  const webhookWarning = (data: unknown): string | undefined => {
    const webhooks = (data as BuildAnswer)?.webhooks
    if (webhooks === undefined || webhooks.failed.length === 0) return undefined
    const sent = webhooks.delivered.length + webhooks.failed.length
    const failures = webhooks.failed.map(({ url, reason }) => `${url} (${reason})`).join(', ')
    return `Built, but ${webhooks.failed.length} of ${sent} webhooks failed: ${failures}. ` +
      'An administrator can resend them on /configuration/webhooks.'
  }

  const sendingCurrentNode = (submit: SubmitFunction): SubmitFunction => input => {
    input.formData.set('componentNode', JSON.stringify(currentNode))
    return submit(input)
  }

  const enhanceUpdate = sendingCurrentNode(enhanceAction('Saving', 'Saved', 'Error saving', true))
  const enhanceBuild = sendingCurrentNode(enhanceAction('Saving', 'Saved', 'Error saving', true, webhookWarning))
  // Undo and redo change what the server holds without navigating, so the editor is re-fetched — and
  // the route's `{#key}` is what turns that re-fetch into a screen that has actually changed.
  const enhanceUndo = enhanceAction('Undoing', 'Undid', 'Undo failed', true)
  const enhanceRedo = enhanceAction('Redoing', 'Redid', 'Redo failed', true)

  function updateAttribute (uid: string, value: AttributeValue) {
    currentNode.data[uid].value = value
  }
</script>

<div class="h-full flex flex-col p-4">
  <div class="flex-grow">
    <ComponentNode node={currentNode} onupdate={updateAttribute}/>
  </div>
</div>

<form id="update-form" action="?/update" method="post" use:enhance={enhanceUpdate} hidden>
  <input type="hidden" name="version" value={page.data.version} />
</form>
<form id="build-form" action="?/updateAndGenerateTree" method="post" use:enhance={enhanceBuild} hidden>
  <input type="hidden" name="version" value={page.data.version} />
</form>
<form id="undo-form" action="?/undo" method="post" use:enhance={enhanceUndo} hidden>
  <input type="hidden" name="version" value={page.data.version} />
</form>
<form id="redo-form" action="?/redo" method="post" use:enhance={enhanceRedo} hidden>
  <input type="hidden" name="version" value={page.data.version} />
</form>
