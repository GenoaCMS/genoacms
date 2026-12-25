<script lang="ts">
  import type { WebhookSetting } from '@genoacms/config'
  import { Helper, Input, Label } from '#lib/components/ui/index.js'

  interface Props {
    setting: WebhookSetting
    value: number
    min: number
    max: number
    declared: boolean
  }
  const { setting, value, min, max, declared }: Props = $props()

  // WEBHOOKS.SETTINGS-4
  const labels: Record<WebhookSetting, string> = {
    attempts: 'Attempts',
    attemptTimeoutSeconds: 'Time per attempt (seconds)',
    backoffMilliseconds: 'Backoff (milliseconds)',
    budgetSeconds: 'Budget (seconds)'
  }
</script>

<div class="space-y-1">
  <Label for={setting}>{labels[setting]}</Label>
  {#if declared}
    <Input id={setting} value={String(value)} readonly />
  {:else}
    <!-- WEBHOOKS.SETTINGS-5 -->
    <Input id={setting} name={setting} inputmode="numeric" value={String(value)} />
  {/if}
  <Helper>
    Between {min.toLocaleString()} and {max.toLocaleString()}.{declared ? ' Set in genoa.config' : ''}
  </Helper>
</div>
