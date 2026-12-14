<script lang="ts">
  import { getContext } from 'svelte'

  let { label } = $props()
  const theme = getContext<string | undefined>('theme')
</script>

<article data-theme={theme}>{label}</article>
