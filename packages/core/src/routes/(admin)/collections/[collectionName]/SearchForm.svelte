<script lang="ts">
  import { goto } from '$app/navigation'
  import { page } from '$app/state'
  import type { SearchableField } from '#lib/script/database/searchable.js'
  import SearchBox from './SearchBox.svelte'
  import ChoiceFilter from './ChoiceFilter.svelte'
  import MoreFilters from './MoreFilters.svelte'
  import { addressWith, filledIn, hintOf, layoutOf, placeholderOf, type Entered, type SearchValues } from './search.js'

  interface Props {
    searchable: SearchableField[]
    search: SearchValues
    idField: string
    count?: string
  }
  const { searchable, search, idField, count }: Props = $props()

  interface Entry {
    field: string
    value: Entered
  }

  const layout = $derived(layoutOf(searchable, idField))
  const leadField = $derived(searchable.find(field => field.name === layout.lead.field))
  const searchedFor = (field: string): string => search.find(value => value.field === field)?.value ?? ''
  const isSearched = (field: string): boolean => search.some(value => value.field === field)
  const searchedMore = $derived(layout.more.filter(({ field }) => isSearched(field)).length)

  const entries = $derived.by(() => {
    const fields = [...searchable.map(field => field.name), idField]
    const shown: Entry[] = $state(fields.map(field => ({ field, value: searchedFor(field) })))
    return shown
  })
  const valueOf = (field: string): Entered => entries.find(entry => entry.field === field)?.value ?? ''

  function enter (field: string, value: Entered) {
    const entry = entries.find(candidate => candidate.field === field)
    if (entry !== undefined) entry.value = value
  }

  let isHinted = $state(false)
  const hint = $derived(isHinted && leadField !== undefined ? hintOf(leadField) : '')

  const entered = (): SearchValues => entries.map(({ field, value }) => ({ field, value: String(value ?? '') }))

  async function show (values: SearchValues) {
    const address = addressWith(new URL(page.url.href), values)
    const replace = address === `${page.url.pathname}${page.url.search}`
    await goto(address, { refreshAll: true, reset: false, replace })
  }

  const submit = async () => { await show(filledIn(entered(), searchable)) }

  async function pick (field: string, option: string) {
    enter(field, option)
    await submit()
  }

  async function clearLead () {
    enter(layout.lead.field, '')
    if (isSearched(layout.lead.field)) await submit()
  }
</script>

<!-- COLLECTIONS.LIST-1, COLLECTIONS.LIST-7 -->
<div class="flex flex-col gap-1.5 px-4 pt-3 pb-2">
  <div class="flex flex-wrap items-center gap-2">
    <SearchBox
      bind:value={() => valueOf(layout.lead.field), value => enter(layout.lead.field, value)}
      bind:isFocused={isHinted}
      label={layout.lead.label}
      placeholder={leadField === undefined ? `${layout.lead.label}…` : placeholderOf(leadField)}
      onsearch={submit}
      onclear={clearLead}
    />
    {#each layout.choices as field (field.name)}
      <ChoiceFilter {field} chosen={searchedFor(field.name)} onpick={async option => await pick(field.name, option)} />
    {/each}
    {#if layout.more.length > 0}
      <MoreFilters inputs={layout.more} searched={searchedMore} {valueOf} onenter={enter} onsearch={submit} />
    {/if}
  </div>
  <div class="flex flex-wrap items-center gap-x-3 min-h-7 text-sm text-surface-600-400">
    {#if count !== undefined}
      <p>{count}</p>
    {/if}
    {#if search.length > 0}
      <button type="button" class="anchor cursor-pointer" onclick={async () => await show([])}>Clear search</button>
    {/if}
    {#if hint !== ''}
      <p>{hint}</p>
    {/if}
  </div>
</div>
