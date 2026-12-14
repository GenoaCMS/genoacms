<script lang="ts">
  import TopPanel from '#lib/components/TopPanel.svelte'
  import DeliverySettings from './DeliverySettings.svelte'
  import FailedDelivery from './FailedDelivery.svelte'
  import type { ListedRecord } from '#lib/script/webhooks/records.server.js'

  const { data } = $props()

  const keyOf = (delivery: ListedRecord): string => delivery.ok ? delivery.record.deliveryId : delivery.name
</script>

<TopPanel>
  <h1 class="text-2xl">Webhooks</h1>
</TopPanel>

<div class="p-4 space-y-6">
  <DeliverySettings settings={data.settings} damaged={data.damaged} version={data.version} />

  <section class="space-y-4">
    <h2 class="text-xl">Failed deliveries</h2>
    {#each data.deliveries as delivery (keyOf(delivery))}
      <FailedDelivery {delivery} />
    {:else}
      <p class="text-sm opacity-70">No failed deliveries.</p>
    {/each}
  </section>
</div>
