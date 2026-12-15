<script lang="ts">
  import { getContext } from 'svelte'
  import { Children } from '../../src/index.js'

  let { title, start, end } = $props()
  const theme = getContext<string | undefined>('theme')
</script>

<section data-theme={theme}>
  <h1>{title}</h1>
  <div data-start><Children nodes={start} /></div>
  <div data-end><Children nodes={end} /></div>
</section>
