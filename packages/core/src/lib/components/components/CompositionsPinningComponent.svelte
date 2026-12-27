<script lang="ts">
  import { compositionsPinningComponent } from '#lib/script/components/dependents.remote.js'

  /**
   * What deleting this component would break, shown inside the confirmation.
   *
   * **Deletion is allowed to break pinned compositions; this is how that is surfaced.** The break is silent
   * everywhere else: a published tree goes on naming a publication that is no longer there, and a
   * consumer resolving that pin gets nothing back — indistinguishable from a component that never
   * existed or a bucket it cannot reach. Nobody is notified and the composition renders short.
   *
   * So the cost is turned into an informed one at the only moment it can be: before the author
   * confirms. It does not *prevent* the deletion, which is settled elsewhere and not this component's to
   * revisit.
   *
   * ## Three states, and none of them is a blank space
   *
   * - **Compositions depend on it.** Named, with how many nodes each loses, because one component may be
   *   placed in a composition more than once and "half the composition goes" is a different decision from "one
   *   card goes".
   * - **Nothing depends on it.** Said, not left blank. A dialog that shows nothing where a warning
   *   would go reads as a dialog that has not finished loading.
   * - **Something could not be read.** A composition whose tree does not verify is not a composition depending on
   *   nothing; it is a composition nobody can answer for. Reporting it as safe would be the one wrong
   *   answer, so it gets its own heading.
   */
  const { uid }: { uid: string } = $props()

  const dependents = $derived(compositionsPinningComponent(uid))
</script>

<div class="mb-3">
  {#await dependents}
    <p class="text-sm opacity-70">Checking which compositions use this component…</p>
  {:then result}
    {#if result.status === 'fail'}
      <p class="text-sm text-warning-900-100">
        Could not check which compositions use this component: {result.text}
      </p>
    {:else}
      {#if result.compositions.length > 0}
        <p class="text-sm text-error-700-300 mb-1">
          {result.compositions.length === 1 ? '1 composition uses' : `${result.compositions.length} compositions use`}
          this component. Deleting it will leave
          {result.compositions.length === 1 ? 'that composition' : 'those compositions'} unable to open or render it.
        </p>
        <ul class="text-sm list-disc ps-5">
          {#each result.compositions as composition (composition.name)}
            <li>
              {composition.name}
              <span class="opacity-70">
                ({composition.nodes === 1 ? '1 place' : `${composition.nodes} places`})
              </span>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="text-sm opacity-70">No composition uses this component.</p>
      {/if}

      {#if result.unreadable.length > 0}
        <p class="text-sm text-warning-900-100 mt-2">
          {result.unreadable.length === 1 ? '1 composition could' : `${result.unreadable.length} compositions could`}
          not be read, so
          {result.unreadable.length === 1 ? 'it may use' : 'they may use'}
          this component without appearing above:
          {result.unreadable.join(', ')}
        </p>
      {/if}
    {/if}
  {:catch}
    <p class="text-sm text-warning-900-100">
      Could not check which compositions use this component.
    </p>
  {/await}
</div>
