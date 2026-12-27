<script lang="ts">
  import type { Refusal } from '@genoacms/demo-support/refusal'
  import { genoa } from '#lib/genoa.js'
  import RefusalBox from './RefusalBox.svelte'

  /** What the published composition was refused with, for as long as no draft is shown in its place. */
  const { name, refusal }: { name: string, refusal: Refusal } = $props()

  // SDK.D-15
  let drafted = $state(false)
  $effect(() => genoa.ondraft(name, draft => { drafted = draft !== undefined }))
</script>

{#if !drafted}
  <RefusalBox {...refusal} />
{/if}
