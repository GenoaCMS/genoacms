<script lang="ts">
  import { onDestroy, untrack } from 'svelte'

  let { node, passthrough, onfailure } = $props()

  onDestroy(untrack(() => passthrough.gone) ?? (() => {}))
</script>

<canvas data-component={node.component} data-locale={passthrough.locale} data-onfailure={typeof onfailure}></canvas>
