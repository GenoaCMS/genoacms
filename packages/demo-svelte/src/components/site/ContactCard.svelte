<script lang="ts">
  import { useGenoaNode } from '@genoacms/svelte'
  import { ui } from '@genoacms/demo-support/ui'

  const { heading, lines, email, phone }: { heading: string, lines: string, email: string, phone: string } = $props()
  const editable = useGenoaNode()
</script>

<article use:editable class={ui.contact}>
  <h3 class={ui.contactHeading}>{heading}</h3>
  {#if lines !== ''}<p class={ui.contactLines}>{lines}</p>{/if}
  {#if email !== ''}<a class={ui.contactLink} href="mailto:{email}">{email}</a>{/if}
  {#if phone !== ''}<a class={ui.contactLink} href="tel:{phone.replaceAll(' ', '')}">{phone}</a>{/if}
</article>
