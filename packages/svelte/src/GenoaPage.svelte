<script lang="ts">
  import { untrack } from 'svelte'
  import type { Page } from '@genoacms/sdk'
  import {
    providedGenoa, provideView, type GenoaPageProps, type SvelteComponent, type SvelteView
  } from './context.js'
  import PageNode from './Node.svelte'

  let { page, passthrough, onrefused, onfailure }: GenoaPageProps = $props()

  const genoa = providedGenoa()

  const viewOf = (shown: Page) => untrack(() =>
    genoa.view<SvelteComponent>(shown, { passthrough, onfailure: failure => onfailure?.(failure) }))

  const viewed = $derived(viewOf(page))

  provideView(() => (viewed as { view: SvelteView }).view)

  // FWK-2
  $effect(() => {
    if (viewed.ok) return
    const { reason } = viewed
    untrack(() => { (onrefused ?? console.error)(reason) })
  })
</script>

{#if viewed.ok}
  {#key viewed}
    <PageNode node={viewed.root} />
  {/key}
{/if}
