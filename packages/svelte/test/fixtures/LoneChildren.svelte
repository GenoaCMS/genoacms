<script lang="ts">
  import { untrack } from 'svelte'
  import { Children, provideGenoa } from '../../src/index.js'

  let { genoa, nodes } = $props()
  provideGenoa(untrack(() => genoa))
</script>

<Children {nodes} />
