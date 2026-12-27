<script lang="ts">
  import { providedView, type ChildrenProps } from './context.js'
  import CompositionNode from './Node.svelte'

  let { nodes }: ChildrenProps = $props()
  providedView()
</script>

{#each nodes as node, index (index)}
  <CompositionNode {node} />
{/each}
