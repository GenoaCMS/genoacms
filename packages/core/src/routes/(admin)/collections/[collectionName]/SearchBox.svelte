<script lang="ts">
  import { Input } from '#lib/components/ui/index.js'
  import type { Entered } from './search.js'

  interface Props {
    value: Entered
    isFocused: boolean
    label: string
    placeholder: string
    onsearch: () => Promise<void>
    onclear: () => Promise<void>
  }
  let { value = $bindable(), isFocused = $bindable(), label, placeholder, onsearch, onclear }: Props = $props()

  let form: HTMLFormElement | undefined = $state()

  async function submit (event: SubmitEvent) {
    event.preventDefault()
    await onsearch()
  }

  async function clear () {
    form?.querySelector('input')?.focus()
    await onclear()
  }
</script>

<!-- COLLECTIONS.LIST-7 -->
<form bind:this={form} class="relative basis-full md:basis-72 md:grow" onsubmit={submit}>
  <button type="submit" aria-label="Search" class="absolute start-1 top-1 size-8 cursor-pointer text-surface-600-400">
    <i class="bi bi-search" aria-hidden="true"></i>
  </button>
  <Input
    bind:value
    class="h-10 px-10"
    type="text"
    enterkeyhint="search"
    autocomplete="off"
    aria-label={label}
    {placeholder}
    onfocus={() => { isFocused = true }}
    onblur={() => { isFocused = false }}
  />
  {#if value !== '' && value !== null}
    <button type="button" aria-label="Clear {label}" class="absolute end-1 top-1 size-8 cursor-pointer text-surface-600-400" onclick={clear}>
      <i class="bi bi-x-lg" aria-hidden="true"></i>
    </button>
  {/if}
</form>
