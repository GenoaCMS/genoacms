<script lang="ts">
  import { setContext, untrack } from 'svelte'
  import { GenoaPage, provideGenoa } from '../../src/index.js'

  let { genoa, page, passthrough = undefined, onrefused = undefined, onfailure = undefined } = $props()
  provideGenoa(untrack(() => genoa))
  setContext('theme', 'dark')
  let shown = $state.raw(untrack(() => page))

  export function show (next: unknown): void { shown = next }
</script>

<GenoaPage page={shown} {passthrough} {onrefused} {onfailure} />
