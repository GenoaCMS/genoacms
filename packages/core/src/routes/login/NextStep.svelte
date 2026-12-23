<script lang="ts">
  import type { FormStep, Option } from '@genoacms/contracts/authentication'
  import { enhance } from '$app/forms'
  import { Button } from '#lib/components/ui/index.js'
  import StepForm from './StepForm.svelte'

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
  const step = $derived(opened.step as FormStep)

  const queryOf = (option: Option): string => new URLSearchParams({ option: option.id }).toString()
</script>

{#key `${pending} ${opened.id}`}
  <StepForm
    {step}
    action="?/submit&{queryOf(opened)}"
    submitLabel="Continue"
    optionLabel={opened.label}
    {kept}
    {pending}
  />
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
