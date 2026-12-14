<script lang="ts">
  import { untrack } from 'svelte'
  import type { Genoa, Page } from '@genoacms/sdk'
  import { GenoaPage, provideGenoa } from '@genoacms/svelte'

  let { genoa, page }: { genoa: Genoa, page: Page } = $props()

  provideGenoa(untrack(() => genoa))
</script>

<GenoaPage {page} />
