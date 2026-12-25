<script lang="ts">
  import { page } from '$app/state'
  import { Card } from '#lib/components/ui/index.js'

  // SHELL.PAGE-2
  const message = $derived(page.error?.message ?? 'An error occurred.')
  const errorId = $derived(page.error?.errorId)
</script>

<div class="h-full w-full flex items-center justify-center p-4">
  <Card class="flex flex-col gap-4 w-full max-w-xl p-6">
    <h1 class="h1">{page.status}</h1>
    <p>{message}</p>
    {#if errorId}
      <p class="text-sm opacity-70">Reference: <code class="code break-all">{errorId}</code></p>
    {/if}
  </Card>
</div>
