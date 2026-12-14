<script lang="ts">
  import type { Refusal } from '@genoacms/demo-support/refusal'
  import { ui } from '@genoacms/demo-support/ui'

  const { reason, detail }: Refusal = $props()
</script>

<div class={ui.refusal}>
  <h2>{reason}</h2>
  {#if detail !== undefined}<pre>{detail}</pre>{/if}
</div>
