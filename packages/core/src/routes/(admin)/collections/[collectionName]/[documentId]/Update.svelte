<script lang="ts">
  interface Props {
    onclick: () => void
    isSubmitting: boolean
    isDirty: boolean
  }
  const { onclick, isSubmitting, isDirty }: Props = $props()
</script>

<div class="flex items-center gap-3 px-2">
  <span class="hidden sm:flex items-center gap-1.5 text-xs text-surface-600-400" aria-live="polite">
    {#if isDirty}
      <span class="size-2 rounded-full bg-warning-700-300"></span>
      Unsaved changes
    {:else}
      <i class="bi bi-check2" aria-hidden="true"></i>
      Saved
    {/if}
  </span>
  <button
    type="button"
    class="btn {isDirty ? 'preset-filled-primary-500' : 'preset-tonal'}"
    title="Save (Ctrl+S)"
    {onclick}
    disabled={isSubmitting}
  >
    {#if isSubmitting}
      <i class="bi bi-hourglass-split" aria-hidden="true"></i>
      <span>Saving…</span>
    {:else}
      <i class="bi bi-floppy" aria-hidden="true"></i>
      <span>Save</span>
    {/if}
  </button>
</div>
