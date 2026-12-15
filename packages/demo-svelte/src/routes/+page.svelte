<script lang="ts">
  import { GenoaPage, provideGenoa } from '@genoacms/svelte'
  import { pageRefusal } from '@genoacms/demo-support/refusal'
  import { genoa } from '#lib/genoa.js'
  import RefusalUnlessDrafted from '../components/RefusalUnlessDrafted.svelte'
  import type { PageProps } from './$types'

  const { data }: PageProps = $props()

  provideGenoa(genoa)

  const viewed = $derived(genoa.view(data.page))
</script>

<GenoaPage page={data.page} />
{#if !viewed.ok}
  <RefusalUnlessDrafted name={data.page.name} refusal={pageRefusal(data.page, viewed.reason)} />
{/if}
