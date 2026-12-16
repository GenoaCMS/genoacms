<script lang="ts">
  import { dragHandle } from 'svelte-dnd-action'

  interface Props {
    label?: string
  }
  const { label = '' }: Props = $props()
</script>

<span role="button" tabindex="0" class="btn-icon btn-icon-sm hover:preset-tonal cursor-grab shrink-0 text-surface-600-400"
  aria-label={label ? `Drag ${label}` : 'Drag'} use:dragHandle>
  <i class="bi bi-grip-vertical text-lg" aria-hidden="true"></i>
</span>
