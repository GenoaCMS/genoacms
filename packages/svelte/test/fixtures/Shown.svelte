<script lang="ts">
  import { setContext, untrack } from 'svelte'
  import { GenoaComposition, provideGenoa } from '../../src/index.js'

  let { genoa, composition, passthrough = undefined, onrefused = undefined, onfailure = undefined } = $props()
  provideGenoa(untrack(() => genoa))
  setContext('theme', 'dark')
  let shown = $state.raw(untrack(() => composition))

  export function show (next: unknown): void { shown = next }
</script>

<GenoaComposition composition={shown} {passthrough} {onrefused} {onfailure} />
