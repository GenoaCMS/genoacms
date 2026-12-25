<script lang="ts">
  import type { Field, FormStep } from '@genoacms/contracts/authentication'
  import type { HTMLInputAttributes } from 'svelte/elements'
  import { enhance } from '$app/forms'
  import type { SubmitFunction } from '$app/forms'
  import { Button, Input } from '#lib/components/ui/index.js'
  import { postedName, identifies } from '#lib/script/auth/submission.js'
  import { submitStep } from './submitStep'

  interface Props {
    step: FormStep
    action: string
    submitLabel: string
    optionLabel: string
    kept: Record<string, string>
    pending?: string
    onsubmit?: () => void
  }

  const { step, action, submitLabel, optionLabel, kept, pending, onsubmit }: Props = $props()

  // CONTRACT.SIGNIN-17
  const ATTRIBUTES: Record<Field['type'], HTMLInputAttributes> = {
    email: { type: 'text', inputmode: 'email', autocomplete: 'username', autocapitalize: 'none' },
    username: { type: 'text', autocomplete: 'username', autocapitalize: 'none' },
    password: { type: 'password', autocomplete: 'current-password' },
    code: { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code' },
    text: { type: 'text', autocomplete: 'off' }
  }

  const id = $props.id()

  const startingValue = (field: Field): string =>
    identifies(field) && Object.hasOwn(kept, field.name) ? kept[field.name] : ''

  const startingValues = (): Record<string, string> =>
    Object.fromEntries(step.fields.map(field => [field.name, startingValue(field)]))

  const values = $state(startingValues())

  const secretNames = (): string[] => step.fields.filter(field => !identifies(field)).map(field => field.name)

  // CONTRACT.SIGNIN-17
  function clear (names: string[]) {
    for (const name of names) values[name] = ''
  }

  const enhanceStep: SubmitFunction = () => {
    onsubmit?.()
    const secrets = secretNames()
    return submitStep(() => { clear(secrets) })
  }
</script>

<form method="post" {action} use:enhance={enhanceStep}>
  {#if pending !== undefined}
    <input type="hidden" name="pending" value={pending} />
  {/if}
  {#each step.fields as field, index (field.name)}
    <label class="label" for="{id}-{index}">{field.label}</label>
    <Input
      {...ATTRIBUTES[field.type]}
      id="{id}-{index}"
      name={postedName(field)}
      placeholder={field.label}
      class="mb-3"
      required
      bind:value={values[field.name]}
    />
  {/each}
  <Button preset="filled" class="w-full mt-2" type="submit">
    {step.fields.length === 0 ? optionLabel : submitLabel}
  </Button>
</form>
