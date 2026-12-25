<script lang="ts">
  import { Popover, Portal } from '@skeletonlabs/skeleton-svelte'
  import { Button, Input } from '#lib/components/ui/index.js'
  import type { Entered, SearchInput } from './search.js'

  interface Props {
    inputs: SearchInput[]
    searched: number
    valueOf: (field: string) => Entered
    onenter: (field: string, value: Entered) => void
    onsearch: () => Promise<void>
  }
  const { inputs, searched, valueOf, onenter, onsearch }: Props = $props()

  let isOpen = $state(false)

  async function submit (event: SubmitEvent) {
    event.preventDefault()
    isOpen = false
    await onsearch()
  }
</script>

<!-- COLLECTIONS.LIST-7 -->
<Popover open={isOpen} onOpenChange={({ open }) => { isOpen = open }} positioning={{ placement: 'bottom-end' }}>
  <Popover.Trigger class="btn h-10 {searched === 0 ? 'preset-outlined-surface-200-800 hover:preset-tonal' : 'preset-filled-primary-500'}">
    {searched === 0 ? 'More' : `More (${searched})`}
    <i class="bi bi-chevron-down text-xs" aria-hidden="true"></i>
  </Popover.Trigger>
  <Portal>
    <Popover.Positioner>
      <Popover.Content aria-label="More" class="z-[150] card preset-filled-surface-50-950 border border-surface-200-800 shadow-xl p-4 w-80 max-w-[calc(100vw-2rem)]">
        <form class="flex flex-col gap-3" onsubmit={submit}>
          {#each inputs as { field, label, kind } (field)}
            <label class="label">
              <span class="label-text">{label}</span>
              <Input bind:value={() => valueOf(field), value => onenter(field, value ?? '')} class="h-10" autocomplete="off" {...(kind === 'number' ? { type: 'number', step: 'any' } : { type: 'text' })} />
            </label>
          {/each}
          <Button type="submit" class="h-10 mt-1">Search</Button>
        </form>
      </Popover.Content>
    </Popover.Positioner>
  </Portal>
</Popover>
