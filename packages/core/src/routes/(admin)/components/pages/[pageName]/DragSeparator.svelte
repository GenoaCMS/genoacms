<script lang="ts">
  import type { ClassValue } from 'svelte/elements'

  interface Props {
    label: string
    class?: ClassValue
    onbegin: (event: PointerEvent) => void
    onmove: (event: PointerEvent) => void
    onfinish: () => void
  }
  const { label, class: classes, onbegin, onmove, onfinish }: Props = $props()

  let isDragging = false

  function begin (event: PointerEvent) {
    if (event.button !== 0) return
    event.preventDefault()
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    isDragging = true
    onbegin(event)
  }

  function move (event: PointerEvent) {
    if (isDragging) onmove(event)
  }

  function finish () {
    if (!isDragging) return
    isDragging = false
    onfinish()
  }
</script>

<div role="separator" aria-orientation="vertical" aria-label={label} class={['touch-none select-none', classes]}
  onpointerdown={begin} onpointermove={move} onpointerup={finish} onpointercancel={finish} onlostpointercapture={finish}></div>
