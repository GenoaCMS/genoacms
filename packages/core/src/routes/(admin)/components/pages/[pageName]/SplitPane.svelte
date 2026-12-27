<script lang="ts">
  import type { Snippet } from 'svelte'
  import DragSeparator from './DragSeparator.svelte'

  interface Props {
    preview: Snippet<[boolean]>
    side: Snippet
  }
  const { preview, side }: Props = $props()

  // COMPONENTS.COMPOSITION-23
  const MINIMUM_SHARE = 100 / 3
  const MAXIMUM_SHARE = 70

  let container = $state<HTMLDivElement | null>(null)
  let editorShare = $state(MINIMUM_SHARE)
  let isResizing = $state(false)

  function resize (event: PointerEvent) {
    if (container === null) return
    const bounds = container.getBoundingClientRect()
    const share = (bounds.right - event.clientX) / bounds.width * 100
    editorShare = Math.max(MINIMUM_SHARE, Math.min(share, MAXIMUM_SHARE))
  }
</script>

<div bind:this={container} class="flex-grow flex flex-col lg:flex-row min-h-0 lg:overflow-hidden">
  <div class="order-1 lg:order-0 shrink-0 lg:shrink lg:flex-1 min-w-0 h-[70dvh] min-h-[420px] lg:min-h-0 lg:h-full flex justify-center items-center bg-surface-100-900/30 border-x border-surface-200-800 p-4">
    {@render preview(isResizing)}
  </div>
  <DragSeparator label="Resize editor panel"
    class="hidden lg:flex lg:order-1 w-1.5 cursor-col-resize shrink-0 bg-surface-200-800 hover:bg-primary-500/40"
    onbegin={() => { isResizing = true }} onmove={resize} onfinish={() => { isResizing = false }} />
  <div class="order-0 lg:order-2 shrink-0 min-w-0 min-h-0 lg:h-full lg:overflow-y-auto lg:w-(--editor-width)" style:--editor-width="{editorShare}%">
    {@render side()}
  </div>
</div>
