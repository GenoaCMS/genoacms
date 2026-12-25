<script lang="ts">
  import { enhance } from '$app/forms'
  interface Props {
    futureLength: number
    /** COMPONENTS.HISTORY-2 */
    version: string
  }
  const { futureLength, version }: Props = $props()

</script>

<!--
  `method` is not optional: a form without it sends GET, and an action only runs on POST.

  `use:enhance` is what keeps this from reloading the page. It posts in the background, then applies
  the result and revalidates, so the editor is rebuilt from the new state in place. Without
  JavaScript the same POST still works — the browser just navigates.
-->
<form action="?/redo" method="post" use:enhance>
  <input type="hidden" name="version" value={version} />
  <button
    type="submit"
    aria-label="Redo"
    class="h-full flex items-center px-3"
    class:cursor-pointer={!!futureLength}
    disabled={!futureLength}
  >
    <i class="bi bi-arrow-clockwise text-2xl transition-all"></i>
  </button>
</form>
