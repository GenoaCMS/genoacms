<script lang="ts">
  import { Menu, Portal } from '@skeletonlabs/skeleton-svelte'
  import type { SearchableField } from '#lib/script/database/searchable.js'

  interface Props {
    field: SearchableField
    chosen: string
    onpick: (option: string) => Promise<void>
  }
  const { field, chosen, onpick }: Props = $props()

  const choices = $derived([
    { label: 'Any', option: '' },
    ...field.options.map(option => ({ label: String(option), option: String(option) }))
  ])

  const pickAt = async (position: string) => { await onpick(choices[Number(position)].option) }
</script>

<!-- COLLECTIONS.LIST-7 -->
<Menu onSelect={async ({ value }) => await pickAt(value)} positioning={{ placement: 'bottom-start' }}>
  <Menu.Trigger class="btn h-10 max-w-full {chosen === '' ? 'preset-outlined-surface-200-800 hover:preset-tonal' : 'preset-filled-primary-500'}">
    <span class="truncate">{chosen === '' ? field.name : `${field.name}: ${chosen}`}</span>
    <i class="bi bi-chevron-down text-xs" aria-hidden="true"></i>
  </Menu.Trigger>
  <Portal>
    <Menu.Positioner>
      <Menu.Content class="z-[150] card preset-filled-surface-50-950 border border-surface-200-800 shadow-xl p-1 min-w-40 max-h-80 overflow-y-auto">
        {#each choices as { label, option }, position (position)}
          <Menu.OptionItem type="radio" value={String(position)} checked={option === chosen} class="flex items-center justify-between gap-4 px-3 py-2 rounded-base cursor-pointer data-highlighted:preset-tonal">
            {label}
            {#if option === chosen}
              <i class="bi bi-check-lg" aria-hidden="true"></i>
            {/if}
          </Menu.OptionItem>
        {/each}
      </Menu.Content>
    </Menu.Positioner>
  </Portal>
</Menu>
