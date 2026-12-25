<script lang="ts">
  import { enhance } from '$app/forms'
  import type { SubmitFunction } from '$app/forms'
  import { Button, Card } from '#lib/components/ui/index.js'
  import { toastError, toastSuccess } from '#lib/script/alert.svelte.js'
  import SettingField from './SettingField.svelte'
  import type { ShownSetting } from '#lib/script/webhooks/user.server.js'

  interface Props {
    settings: ShownSetting[]
    damaged?: string
    version: string
  }
  const { settings, damaged, version }: Props = $props()

  // WEBHOOKS.SETTINGS-5
  const save: SubmitFunction = () => async ({ result, update }) => {
    if (result.type === 'failure') {
      toastError(`Settings not saved: ${String(result.data?.reason ?? '')}`)
      return
    }
    if (result.type !== 'success') {
      toastError('Settings not saved')
      return
    }
    await update({ reset: false })
    toastSuccess('Settings saved')
  }
</script>

<Card class="space-y-4">
  <h2 class="text-xl">Delivery</h2>
  {#if damaged !== undefined}
    <p class="text-sm text-warning-800-200">
      The stored settings could not be read: {damaged}. Delivery uses genoa.config and the defaults until they are saved here.
    </p>
  {/if}
  <form method="POST" action="?/save" use:enhance={save} class="space-y-4">
    <input type="hidden" name="version" value={version} />
    {#key version}
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        {#each settings as item (item.setting)}
          <SettingField {...item} />
        {/each}
      </div>
    {/key}
    <Button type="submit">Save</Button>
  </form>
</Card>
