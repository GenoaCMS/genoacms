<script lang="ts">
  import type { ResolvedNode } from '@genoacms/sdk'
  import { Children } from '@genoacms/svelte'
  import { ui } from '@genoacms/demo-support/ui'

  const { stats }: { stats: readonly ResolvedNode[] } = $props()
</script>

<section class={ui.stats}><div class={ui.statsInner}><Children nodes={stats} /></div></section>
