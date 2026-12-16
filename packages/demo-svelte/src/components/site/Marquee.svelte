<script lang="ts">
  import { useGenoaNode } from '@genoacms/svelte'
  import { ui } from '@genoacms/demo-support/ui'

  const { text }: { text: string } = $props()
  const editable = useGenoaNode()
</script>

<div use:editable class={ui.marquee} role="img" aria-label={text}>
  <div class={ui.marqueeTrack} aria-hidden="true">
    {#each { length: 8 }, index (index)}<span class={ui.marqueeItem}>{text}</span>{/each}
  </div>
</div>
