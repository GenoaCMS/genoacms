<script lang="ts">
  import { useGenoaNode } from '@genoacms/svelte'
  import { ui } from '@genoacms/demo-support/ui'

  const { value, label }: { value: string, label: string } = $props()
  const editable = useGenoaNode()
</script>

<div use:editable class={ui.stat}>
  <span class={ui.statValue}>{value}</span>
  <span class={ui.statLabel}>{label}</span>
</div>
