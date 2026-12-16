<script lang="ts">
  import { useGenoaNode } from '../../src/index.js'

  let { label } = $props()
  const editable = useGenoaNode()
</script>

<section use:editable>{label}</section>
