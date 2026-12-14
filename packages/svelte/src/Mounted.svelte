<script lang="ts">
  import type { ResolvedPrebuiltNode } from '@genoacms/sdk'
  import { provideView, type SvelteComponent, type SvelteView } from './context.js'

  interface Props {
    component: SvelteComponent
    node: ResolvedPrebuiltNode
    view: SvelteView
    onerror: (error: unknown) => void
  }

  let { component: Shown, node, view, onerror }: Props = $props()
  provideView(() => view)
</script>

<svelte:boundary {onerror}>
  <Shown {...node.values} />
</svelte:boundary>
