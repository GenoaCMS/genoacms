<script lang="ts">
  import { Modal, Button } from '#lib/components/ui/index.js'

  /**
   * PASSKEYS.KEY-7: the one time a setup link is shown.
   */
  interface Props {
    person: string
    link: string
    onclose: () => void
  }
  const { person, link, onclose }: Props = $props()

  let open = $state(true)

  function close () {
    open = false
    onclose()
  }
</script>

<Modal title="Setup link" bind:open {onclose}>
  <div class="w-full space-y-3">
    <p class="text-sm">Send this link to {person}. It works once and for 24 hours, and cannot be shown again.</p>
    <code class="block font-mono text-xs break-all p-3 rounded preset-tonal-surface border border-surface-200-800 select-all">{link}</code>
    <Button preset="filled" class="w-full" onclick={close}>I have copied it</Button>
  </div>
</Modal>
