<script lang="ts">
  import type { ResolvedNode } from '@genoacms/sdk'
  import { Children, useGenoaNode } from '@genoacms/svelte'
  import { ui } from '@genoacms/demo-support/ui'

  const { stats }: { stats: readonly ResolvedNode[] } = $props()
  const editable = useGenoaNode()
</script>

<section use:editable class={ui.stats}><div class={ui.statsInner}><Children nodes={stats} /></div></section>
