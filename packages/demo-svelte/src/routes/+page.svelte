<script lang="ts">
  import { GenoaComposition, provideGenoa } from '@genoacms/svelte'
  import { compositionRefusal } from '@genoacms/demo-support/refusal'
  import { genoa } from '#lib/genoa.js'
  import RefusalUnlessDrafted from '../components/RefusalUnlessDrafted.svelte'
  import type { PageProps } from './$types'

  const { data }: PageProps = $props()

  provideGenoa(genoa)

  const viewed = $derived(genoa.view(data.composition))
</script>

<GenoaComposition composition={data.composition} />
{#if !viewed.ok}
  <RefusalUnlessDrafted name={data.composition.name} refusal={compositionRefusal(data.composition, viewed.reason)} />
{/if}
