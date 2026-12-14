<script lang="ts">
  import type { ResolvedNode } from '@genoacms/sdk'
  import { Children } from '@genoacms/svelte'
  import { columnsOf } from '@genoacms/demo-support/site'
  import { ui } from '@genoacms/demo-support/ui'

  const { columns, items }: { columns: number, items: readonly ResolvedNode[] } = $props()
</script>

<div class={ui.grid} style:--grid-columns={columnsOf(columns)}><Children nodes={items} /></div>
