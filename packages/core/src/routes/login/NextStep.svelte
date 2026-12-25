<script lang="ts">
  import type { Option } from '@genoacms/contracts/authentication'
  import { enhance } from '$app/forms'
  import OtherWays from './OtherWays.svelte'
  import StepForm from './StepForm.svelte'
  import WebAuthnForm from './WebAuthnForm.svelte'

  interface Props {
    options: Option[]
    open: string
    pending: string
    kept: Record<string, string>
  }

  const { options, open, pending, kept }: Props = $props()

  // CONTRACT.SIGNIN-16
  const opened = $derived(options.find(option => option.id === open) ?? options[0])
  const others = $derived(options.filter(option => option.id !== opened.id))

  const queryOf = (option: Option): string => new URLSearchParams({ option: option.id }).toString()

  const wayOf = (option: Option) => ({
    address: `/login?${queryOf(option)}`,
    name: option.label,
    icon: option.step.kind === 'webauthn' ? 'fingerprint' : 'shield-lock'
  })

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
<OtherWays heading="Other ways to continue" ways={others.map(wayOf)} />
<form method="post" action="?/restart" use:enhance class="mt-6 text-center">
  <button type="submit" class="text-sm cursor-pointer text-surface-600-400 hover:text-surface-950-50">Start again</button>
</form>
