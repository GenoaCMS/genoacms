<script lang="ts">
  import type { SelectActionRune } from '#lib/script/database/SelectActionRune.svelte.js'
  import { getContext } from 'svelte'
  import { documentSelectionOfCollection } from '#lib/script/database/SelectionRune.svelte.js'

  const selectAction: SelectActionRune = getContext('select')
  const selection = documentSelectionOfCollection()
  function confirmSelection () {
    selectAction.submit()
  }
</script>

{#if selectAction.isActive && !selection.isEmpty}
    <button
    type="button"
    onclick={confirmSelection}
    aria-label="Confirm selection"
    class="h-full flex items-center px-3">
     <i class="bi bi-check-all text-2xl hover:text-warning-800-200 transition-all"></i>
    </button>
{/if}
