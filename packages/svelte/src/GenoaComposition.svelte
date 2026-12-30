<script lang="ts">
  import { untrack } from 'svelte'
  import type { DraftComposition, Composition } from '@genoacms/sdk'
  import {
    providedGenoa, provideView, type GenoaCompositionProps, type SvelteComponent, type SvelteView
  } from './context.js'
  import CompositionNode from './Node.svelte'

  let { composition, passthrough, onrefused, onfailure }: GenoaCompositionProps = $props()

  const genoa = providedGenoa()

  const viewOf = (shown: Composition) => untrack(() =>
    genoa.view<SvelteComponent>(shown, { passthrough, onfailure: failure => onfailure?.(failure) }))

  // SDK.FRAMEWORK-2
  const name = $derived(composition.name)
  let draft = $state.raw<DraftComposition>()
  const viewed = $derived(viewOf(draft?.name === composition.name ? draft : composition))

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
    <CompositionNode node={viewed.root} />
  {/key}
{/if}
