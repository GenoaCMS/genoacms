<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'

  interface Props {
    /** The composable components (COMPONENTS.PUBLICATION-7), streamed (COMPONENTS.D-14). */
    components: Promise<Array<ComponentHeader>>
    /** What is shown once they have arrived. */
    children: Snippet<[Array<ComponentHeader>]>
  }
  const { components, children }: Props = $props()

  const messageOf = (cause: unknown): string =>
    typeof cause === 'object' && cause !== null && 'message' in cause ? String(cause.message) : String(cause)
</script>

{#await components}
  <div class="flex justify-center items-center p-6 text-sm opacity-70">
    Loading components...
  </div>
{:then resolved}
  {@render children(resolved)}
{:catch cause}
  <p class="text-center p-5 text-error-600-400" role="alert">
    Could not load components: {messageOf(cause)}
  </p>
{/await}
