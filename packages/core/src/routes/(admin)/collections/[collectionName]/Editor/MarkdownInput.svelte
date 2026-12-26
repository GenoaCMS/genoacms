<script lang="ts">
  import type { MarkdownValue } from '#lib/components/editors/types.js'
  import CodeEditor from '#lib/components/ui/CodeEditor.svelte'
  import MarkdownViewer from '#lib/components/MarkdownViewer.svelte'

  interface Props {
    value?: MarkdownValue
    onvalue: (e: MarkdownValue) => void
  }
  const { value, onvalue }: Props = $props()
</script>

<div class="grid @2xl:grid-cols-2 min-h-[15rem] rounded-container border border-surface-200-800 overflow-hidden">
  <div class="min-w-0">
    <CodeEditor language="markdown" value={value ?? ''} {onvalue} />
  </div>
  <div class="flex min-w-0 flex-col border-t @2xl:border-t-0 @2xl:border-s border-surface-200-800">
    <div class="px-4 pt-2 text-[0.7rem] uppercase tracking-wide text-surface-600-400">Preview</div>
    <div class="flex-1 px-4 pb-4">
      <MarkdownViewer markdown={value ?? ''} />
    </div>
  </div>
</div>
