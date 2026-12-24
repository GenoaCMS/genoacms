<script lang="ts">
  import { Modal, Button } from '#lib/components/ui/index.js'

  /**
   * PKY-7: the one time a setup link is shown.
   */
  interface Props {
    link: string
    note: string
    /** Offers to open the link on this device (PKY-12). */
    openHere?: boolean
    onclose: () => void
  }
  const { link, note, openHere = false, onclose }: Props = $props()

  let open = $state(true)

  function close () {
    open = false
    onclose()
  }
</script>

<Modal title="Setup link" bind:open {onclose}>
  <div class="w-full space-y-3">
    <p class="text-sm">{note}</p>
    <code class="block font-mono text-xs break-all p-3 rounded preset-tonal-surface border border-surface-200-800 select-all">{link}</code>
    {#if openHere}
      <Button preset="tonal" class="w-full" href={link}>Open here</Button>
    {/if}
    <Button preset="filled" class="w-full" onclick={close}>I have copied it</Button>
  </div>
</Modal>
