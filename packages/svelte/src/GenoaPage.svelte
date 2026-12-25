<script lang="ts">
  import { untrack } from 'svelte'
  import type { DraftPage, Page } from '@genoacms/sdk'
  import {
    providedGenoa, provideView, type GenoaPageProps, type SvelteComponent, type SvelteView
  } from './context.js'
  import PageNode from './Node.svelte'

  let { page, passthrough, onrefused, onfailure }: GenoaPageProps = $props()

  const genoa = providedGenoa()

  const viewOf = (shown: Page) => untrack(() =>
    genoa.view<SvelteComponent>(shown, { passthrough, onfailure: failure => onfailure?.(failure) }))

  // SDK.FRAMEWORK-2
  const name = $derived(page.name)
  let draft = $state.raw<DraftPage>()
  const viewed = $derived(viewOf(draft?.name === page.name ? draft : page))

  $effect(() => {
    const followed = name
    const unfollow = untrack(() => genoa.ondraft(followed, handed => { draft = handed }))
    return () => {
      unfollow()
      draft = undefined
    }
  })

  provideView(() => (viewed as { view: SvelteView }).view)

  // SDK.FRAMEWORK-2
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
