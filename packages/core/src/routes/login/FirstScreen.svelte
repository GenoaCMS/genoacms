<script lang="ts">
  import { onMount, type Snippet } from 'svelte'
  import type { LoginEntry } from '#lib/script/auth/entries.js'
  import Subtitle from '#lib/components/signIn/Subtitle.svelte'
  import { rememberedSignIn, rememberSignIn } from './lastSignIn'
  import OtherWays from './OtherWays.svelte'
  import StepForm from './StepForm.svelte'

  interface Props {
    entries: LoginEntry[]
    named: string | null
    kept: Record<string, string>
    notice: Snippet
  }

  const { entries, named, kept, notice }: Props = $props()

  let remembered = $state<string | null>(null)
  let screen: HTMLDivElement

  const entryAt = (address: string | null) => entries.find(entry => entry.address === address)

  // CONTRACT.SIGNIN-15
  const open = $derived(entryAt(named) ?? entryAt(remembered) ?? entries[0])
  const others = $derived(entries.filter(entry => entry.address !== open.address))

  const iconOf = ({ provider }: LoginEntry): string => provider === 'passkey' ? 'fingerprint' : 'person'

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
    <Subtitle icon={iconOf(open)}>{open.name}</Subtitle>
  {/if}
  {@render notice()}
  {#key open.address}
    <StepForm
      step={open.step}
      action={actionOf(open)}
      submitLabel="Sign in"
      optionLabel={open.label}
      {kept}
      onsubmit={() => rememberSignIn(open.address)}
    />
  {/key}
  <OtherWays
    heading="Other ways to sign in"
    ways={others.map(entry => ({ address: entry.address, name: entry.name, icon: iconOf(entry) }))}
  />
</div>
