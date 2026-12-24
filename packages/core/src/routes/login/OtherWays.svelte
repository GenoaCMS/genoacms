<script lang="ts">
  import { Button } from '#lib/components/ui/index.js'

  interface Way {
    address: string
    name: string
    icon: string
  }

  interface Props {
    heading: string
    ways: Way[]
  }

  const { heading, ways }: Props = $props()
</script>

{#if ways.length > 0}
  <h2 class="flex items-center gap-3 mt-6 mb-3 text-sm text-surface-600-400">
    <span class="flex-1 border-t border-surface-200-800"></span>
    {heading}
    <span class="flex-1 border-t border-surface-200-800"></span>
  </h2>
  <ul class="space-y-2">
    {#each ways as { address, name, icon } (address)}
      <li>
        <Button preset="outlined" class="w-full whitespace-normal" href={address}>
          <i class="bi bi-{icon} shrink-0" aria-hidden="true"></i>
          <span class="min-w-0 text-center break-words">{name}</span>
        </Button>
      </li>
    {/each}
  </ul>
{/if}
