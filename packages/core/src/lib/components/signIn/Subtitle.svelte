<script lang="ts">
  import type { Snippet } from 'svelte'

  interface Props {
    icon?: string
    children: Snippet
  }

  const { icon, children }: Props = $props()
</script>

<p class="flex justify-center items-center gap-2 -mt-4 mb-6 text-sm text-surface-600-400">
  {#if icon !== undefined}
    <i class="bi bi-{icon} shrink-0" aria-hidden="true"></i>
  {/if}
  <span class="min-w-0 text-center break-words">{@render children()}</span>
</p>
