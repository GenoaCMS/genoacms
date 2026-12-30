<script lang="ts">
  import { provideView, type SvelteComponent, type SvelteView } from './context.js'

  interface Props {
    component: SvelteComponent
    given: object
    view: SvelteView
    onerror: (error: unknown) => void
  }

  let { component: Shown, given, view, onerror }: Props = $props()
  provideView(() => view)
</script>

<svelte:boundary {onerror}>
  <Shown {...given} />
</svelte:boundary>
