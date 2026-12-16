<script lang="ts">
  import { ui } from '@genoacms/demo-support/ui'
  import type { ResolvedNode } from '@genoacms/sdk'
  import { Children, useGenoaNode } from '@genoacms/svelte'

  /** A titled region holding other components — what makes the tree nest. */
  const { heading, content }: { heading: string, content: readonly ResolvedNode[] } = $props()
  const editable = useGenoaNode()
</script>

<section use:editable class={ui.demoSection}>
  <h2 class={ui.demoSectionHeading}>{heading}</h2>
  <Children nodes={content} />
</section>
