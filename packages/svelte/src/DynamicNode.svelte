<script lang="ts">
  import { untrack } from 'svelte'
  import type { Attachment } from 'svelte/attachments'
  import type { ResolvedDynamicNode, Unmount } from '@genoacms/sdk'
  import { providedView, type SvelteView } from './context.js'

  let { node }: { node: ResolvedDynamicNode } = $props()
  const view = providedView()

  const placeInto = (element: Element, shown: ResolvedDynamicNode, current: SvelteView): Unmount => {
    let removed = false
    let unmount: Unmount | undefined
    void current.render(shown).then(rendered => {
      if (!rendered.ok) return
      if (removed) return rendered.unmount()
      element.replaceChildren(rendered.value)
      unmount = rendered.unmount
    })
    return () => {
      removed = true
      unmount?.()
      element.replaceChildren()
    }
  }

  const placing = (shown: ResolvedDynamicNode, current: SvelteView): Attachment =>
    element => untrack(() => placeInto(element, shown, current))
</script>

<div style="display: contents" data-genoa-node={node.nodeUid} {@attach placing(node, view())}></div>
