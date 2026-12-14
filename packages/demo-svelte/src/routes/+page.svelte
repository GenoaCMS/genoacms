<script lang="ts">
  import { settings } from '@genoacms/demo-support/instance'
  import { loadPage, type Outcome } from '@genoacms/demo-support/page'
  import { svelte } from '@genoacms/svelte'
  import ShownPage from '../components/ShownPage.svelte'
  import { passthrough } from '../galaxy'
  import { components } from '../components'
  import { ui } from '@genoacms/demo-support/ui'
  import '@genoacms/demo-support/site.css'
  import type { PageProps } from './$types'

  /**
   * A SvelteKit consumer.
   *
   * Fetching and verifying is `loadPage`, identical in all four demos. What is Svelte's is
   * `@genoacms/svelte`, which shows the page, and `src/components/`, this application's own.
   *
   * **Fetched in the browser, not in `load`.** The server load supplies only the instance's secret
   * mark, which the browser cannot read (VFY-2). SvelteKit would happily fetch and verify this on the
   * server and send the result down — and that is exactly what must not happen here. The claim the
   * demo exists to make is that *a consumer verifies for itself*; a page that arrived already
   * verified would have had that done on its behalf by something the browser cannot check.
   *
   * Components also build DOM nodes, so rendering needs a document. Both reasons point the same way.
   */
  const { data }: PageProps = $props()

  const hoisting = { components: svelte(components), grants: { passthrough } }

  let outcome = $state.raw<Outcome | undefined>(undefined)

  $effect(() => {
    void loadPage(settings(import.meta.env as Record<string, string | undefined>), hoisting, data)
      .then(result => { outcome = result })
  })
</script>

{#if outcome === undefined}
  <div class={ui.status} role="status">
    <div class={ui.spinner} aria-hidden="true"></div>
    <p>Fetching and verifying…</p>
  </div>
{:else if outcome.ok}
  <ShownPage genoa={outcome.genoa} page={outcome.page} />
{:else}
  <div class={ui.refusal}>
    <h2>{outcome.reason}</h2>
    {#if outcome.detail}<pre>{outcome.detail}</pre>{/if}
  </div>
{/if}
