<script lang="ts">
  import { Card } from '#lib/components/ui/index.js'
  import DeliveryAction from './DeliveryAction.svelte'
  import type { ListedRecord } from '#lib/script/webhooks/records.server.js'

  interface Props {
    delivery: ListedRecord
  }
  const { delivery }: Props = $props()
</script>

<!-- WEBHOOKS.SETTINGS-6 -->
<Card class="space-y-3">
  {#if delivery.ok}
    {@const record = delivery.record}
    <h3 class="text-lg">{record.event.composition}</h3>
    <p class="text-sm opacity-70">
      {record.event.event}, delivery <code>{record.deliveryId}</code>,
      <time datetime={record.createdAt}>{new Date(record.createdAt).toLocaleString()}</time>
    </p>
    <ul class="space-y-1">
      {#each record.outstanding as entry (entry.url)}
        <li class="break-all"><code>{entry.url}</code>: {entry.reason}</li>
      {/each}
    </ul>
    <div class="flex gap-2">
      <DeliveryAction action="resend" deliveryId={record.deliveryId} />
      <DeliveryAction action="delete" deliveryId={record.deliveryId} />
    </div>
  {:else}
    <h3 class="text-lg break-all">{delivery.name}</h3>
    <p class="text-sm opacity-70">unreadable</p>
    {#if delivery.deliveryId !== undefined}
      <DeliveryAction action="delete" deliveryId={delivery.deliveryId} />
    {/if}
  {/if}
</Card>
