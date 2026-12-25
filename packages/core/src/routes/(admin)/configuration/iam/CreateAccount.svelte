<script lang="ts">
  import { enhance } from '$app/forms'
  import { Modal, Button, Input, Label, Helper, Select } from '#lib/components/ui/index.js'
  import RoleSelector from './RoleSelector.svelte'
  import { enhanceWithToast } from '../formToast'

  interface Props {
    /** Every role that exists, so the assignment can only name one of them. */
    available: string[]
    /** The keys of `authentication.providers`: a subject is only meaningful with the provider that issued it. */
    providers: string[]
  }
  const { available, providers }: Props = $props()

  let open = $state(false)
  let provider = $state<string>()

  // PASSKEYS.KEY-10
  const subjectMadeByCore = $derived(provider === 'passkey')
</script>

<button aria-label="Add account" class="h-full flex items-center px-3 cursor-pointer" onclick={() => { open = true }}>
  <i class="bi bi-person-badge text-2xl hover:text-warning-800-200 transition-all"></i>
</button>

<Modal title="Add account" bind:open>
  <div class="w-full">
    <form
      method="POST"
      action="?/createAccount"
      class="w-full space-y-3"
      use:enhance={enhanceWithToast('Account added', 'Account not added', () => { open = false })}
    >
      <Label class="text-sm font-medium">
        Provider:
        <Select class="w-full mt-1" name="provider" required bind:value={provider}>
          {#each providers as key (key)}
            <option value={key}>{key}</option>
          {/each}
        </Select>
      </Label>

      {#if subjectMadeByCore}
        <Helper>GenoaCMS makes the subject of a passkey account.</Helper>
      {:else}
        <Label class="text-sm font-medium">
          Subject:
          <Input type="text" class="w-full mt-1" name="subject" required placeholder="a1b2c3d4-..." />
        </Label>
        <Helper>
          The identifier the chosen provider issues — never an email address. Email addresses are
          reassigned; a subject is not. The account is stored as <code>provider:subject</code>, so the
          same subject at another provider is another account.
        </Helper>
      {/if}

      <Label class="text-sm font-medium">
        Email:
        <Input type="text" class="w-full mt-1" name="email" placeholder="shown in the interface only" />
      </Label>

      <p class="text-sm font-medium pt-2">Roles:</p>
      <RoleSelector {available} />

      <Button preset="filled" class="w-full mt-4" type="submit">Add</Button>
    </form>
  </div>
</Modal>
