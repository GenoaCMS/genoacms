<script lang="ts">
  import { ui } from '@genoacms/demo-support/ui'
  import type { ResolvedNode } from '@genoacms/sdk'
  import { Children } from '@genoacms/svelte'

  /** The page root: a slot and nothing else. An ordinary Svelte component that knows no GenoaCMS. */
  const { body }: { body: readonly ResolvedNode[] } = $props()
</script>

<main class={ui.demoPage}><Children nodes={body} /></main>
