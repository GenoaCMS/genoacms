<script lang="ts">
  import { dragHandle } from 'svelte-dnd-action'

  interface Props {
    label?: string
    index: number
    count: number
    moveUp: () => void
    moveDown: () => void
  }
  const { label = '', index, count, moveUp, moveDown }: Props = $props()
  const named = (verb: string): string => `${verb} ${label}`.trim()
</script>

<button type="button" class="btn-icon btn-icon-sm hover:preset-tonal disabled:opacity-30" aria-label={named('Move Up')}
  disabled={index === 0} onclick={moveUp}>
  <i class="bi bi-arrow-up" aria-hidden="true"></i>
</button>
<button type="button" class="btn-icon btn-icon-sm hover:preset-tonal disabled:opacity-30" aria-label={named('Move Down')}
  disabled={index === count - 1} onclick={moveDown}>
  <i class="bi bi-arrow-down" aria-hidden="true"></i>
</button>
<button type="button" class="btn-icon btn-icon-sm hover:preset-tonal cursor-grab" aria-label="Dragger" use:dragHandle>
  <i class="bi bi-grip-vertical" aria-hidden="true"></i>
</button>
