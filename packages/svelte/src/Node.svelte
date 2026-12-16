<script lang="ts">
  import type { ResolvedNode } from '@genoacms/sdk'
  import { provideNodeUid, providedView } from './context.js'
  import DynamicNode from './DynamicNode.svelte'

  let { node }: { node: ResolvedNode } = $props()
  const view = providedView()
  provideNodeUid(() => node.nodeUid)
</script>

{#if node.type === 'dynamic'}
  <DynamicNode {node} />
{:else}
  {@const Shown = view().componentFor(node)}
  <Shown {...node.values} />
{/if}
