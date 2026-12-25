<script lang="ts">
  import { Button } from '#lib/components/ui/index.js'
  import { toastError } from '#lib/script/alert.svelte.js'

  interface Props {
    errorId: string
  }
  const { errorId }: Props = $props()

  let copied = $state('')

  async function copy () {
    try {
      await navigator.clipboard.writeText(errorId)
      copied = errorId
    } catch {
      toastError('Failed to copy the reference')
    }
  }
</script>

<!-- COLLECTIONS.LIST-7 -->
<div role="alert" class="sticky start-0 px-4 py-10 text-center">
  <p class="text-lg font-medium">This search needs a database index</p>
  <p class="mt-1 text-surface-600-400">Ask a developer to create it, and give them this reference:</p>
  <p class="mt-1 mb-4 font-mono text-sm wrap-anywhere">{errorId}</p>
  <Button type="button" preset="outlined" class="h-10" onclick={copy}>{copied === errorId ? 'Copied' : 'Copy reference'}</Button>
</div>
