<script lang="ts">
  import { enhance } from '$app/forms'
  import type { SubmitFunction } from '$app/forms'
  import { Button } from '#lib/components/ui/index.js'
  import { alertPending, toastError, toastSuccess, toastWarning } from '#lib/script/alert.svelte.js'
  import type { DeliveryOutcome } from '#lib/script/webhooks/delivery.server.js'

  interface Props {
    action: 'resend' | 'delete'
    deliveryId: string
  }
  const { action, deliveryId }: Props = $props()

  const actions = {
    resend: { label: 'Resend', pending: 'Resending', failed: 'Not resent', preset: 'filled' },
    delete: { label: 'Delete', pending: 'Deleting', failed: 'Not deleted', preset: 'tonal' }
  } as const

  const shown = $derived(actions[action])

  // WEBHOOKS.SETTINGS-6
  const report = (outcome: DeliveryOutcome): void => {
    const { delivered, failed } = outcome
    if (failed.length === 0) toastSuccess('Delivered to every URL')
    else toastWarning(`Delivery failed for ${failed.length} of ${delivered.length + failed.length} URLs`)
  }

  const submit: SubmitFunction = () => {
    const alert = alertPending(shown.pending)
    return async ({ result, update }) => {
      alert.close()
      if (result.type !== 'success') {
        const reason = result.type === 'failure' ? String(result.data?.reason ?? '') : ''
        toastError(reason === '' ? shown.failed : `${shown.failed}: ${reason}`)
        await update()
        return
      }
      await update()
      if (action === 'resend') report(result.data as unknown as DeliveryOutcome)
      else toastSuccess('Delivery deleted')
    }
  }
</script>

<form method="POST" action="?/{action}" use:enhance={submit}>
  <input type="hidden" name="deliveryId" value={deliveryId} />
  <Button type="submit" preset={shown.preset}>{shown.label}</Button>
</form>
