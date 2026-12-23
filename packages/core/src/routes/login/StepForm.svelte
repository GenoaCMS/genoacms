<script lang="ts">
  import type { Field, FormStep } from '@genoacms/contracts/authentication'
  import type { HTMLInputAttributes } from 'svelte/elements'
  import { applyAction, enhance } from '$app/forms'
  import type { ActionResult, SubmitFunction } from '$app/forms'
  import { refreshAll } from '$app/navigation'
  import { Button, Input } from '#lib/components/ui/index.js'
  import { alertPending, toastSuccess } from '#lib/script/alert.svelte.js'
  import { postedName, identifies } from '#lib/script/auth/submission.js'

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

  // AUTHN-17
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

  // AUTHN-17
  async function showFailure (result: ActionResult, secrets: string[]) {
    await refreshAll()
    await applyAction(result)
    for (const name of secrets) values[name] = ''
  }

  // AUTHN-16
  async function follow (result: ActionResult) {
    if (result.type === 'redirect' && result.location === '/dashboard') toastSuccess('Logged in')
    await applyAction(result)
  }

  const enhanceStep: SubmitFunction = () => {
    onsubmit?.()
    const secrets = secretNames()
    const waiting = alertPending('Logging in')
    return async ({ result }) => {
      waiting.close()
      if (result.type === 'failure') await showFailure(result, secrets)
      else await follow(result)
    }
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
  <Button preset="outlined" class="w-full mt-4" type="submit">
    {step.fields.length === 0 ? optionLabel : submitLabel}
  </Button>
</form>
