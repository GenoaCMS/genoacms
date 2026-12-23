<script lang="ts">
  import type { Option } from '@genoacms/contracts/authentication'
  import { enhance } from '$app/forms'
  import { Button } from '#lib/components/ui/index.js'
  import StepForm from './StepForm.svelte'
  import WebAuthnForm from './WebAuthnForm.svelte'

  interface Props {
    options: Option[]
    open: string
    pending: string
    kept: Record<string, string>
  }

  const { options, open, pending, kept }: Props = $props()

  // AUTHN-16
  const opened = $derived(options.find(option => option.id === open) ?? options[0])
  const others = $derived(options.filter(option => option.id !== opened.id))

  const queryOf = (option: Option): string => new URLSearchParams({ option: option.id }).toString()

  const action = $derived(`?/submit&${queryOf(opened)}`)
</script>

{#key `${pending} ${opened.id}`}
  {#if opened.step.kind === 'webauthn'}
    <WebAuthnForm step={opened.step} {action} optionLabel={opened.label} {pending} />
  {:else}
    <StepForm
      step={opened.step}
      {action}
      submitLabel="Continue"
      optionLabel={opened.label}
      {kept}
      {pending}
    />
  {/if}
{/key}
{#if others.length > 0}
  <ul class="mt-4 space-y-1">
    {#each others as option (option.id)}
      <li><a class="anchor" href="/login?{queryOf(option)}">{option.label}</a></li>
    {/each}
  </ul>
{/if}
<form method="post" action="?/restart" use:enhance>
  <Button preset="tonal" class="w-full mt-4" type="submit">Start again</Button>
</form>
