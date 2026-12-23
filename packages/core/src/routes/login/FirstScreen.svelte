<script lang="ts">
  import { onMount } from 'svelte'
  import type { LoginEntry } from '#lib/script/auth/entries.js'
  import { rememberedSignIn, rememberSignIn } from './lastSignIn'
  import StepForm from './StepForm.svelte'

  interface Props {
    entries: LoginEntry[]
    named: string | null
    kept: Record<string, string>
  }

  const { entries, named, kept }: Props = $props()

  let remembered = $state<string | null>(null)
  let screen: HTMLDivElement

  const entryAt = (address: string | null) => entries.find(entry => entry.address === address)

  // AUTHN-15
  const open = $derived(entryAt(named) ?? entryAt(remembered) ?? entries[0])
  const others = $derived(entries.filter(entry => entry.address !== open.address))

  const untouched = (): boolean =>
    [...screen.querySelectorAll<HTMLInputElement>('input:not([type="hidden"])')].every(input => input.value === '')

  const actionOf = ({ provider, option }: LoginEntry): string =>
    `?/submit&${new URLSearchParams({ provider, option }).toString()}`

  onMount(() => {
    if (named === null && untouched()) remembered = rememberedSignIn()
  })
</script>

<div bind:this={screen}>
  {#if entries.length > 1}
    <h2 class="h5 mb-3">{open.name}</h2>
  {/if}
  {#key open.address}
    <StepForm
      step={open.step}
      action={actionOf(open)}
      submitLabel="Login"
      optionLabel={open.label}
      {kept}
      onsubmit={() => rememberSignIn(open.address)}
    />
  {/key}
  {#if others.length > 0}
    <h3 class="h6 mt-6 mb-2">Other ways to sign in</h3>
    <ul class="space-y-1">
      {#each others as entry (entry.address)}
        <li><a class="anchor" href={entry.address}>{entry.name}</a></li>
      {/each}
    </ul>
  {/if}
</div>
