<script lang="ts">
  import { SETUP_MESSAGES, type SetupProblem } from './messages'

  interface Props {
    problem: SetupProblem
  }

  const { problem }: Props = $props()
</script>

<div class="card preset-tonal-error text-sm p-3 mb-4 last:mb-0" role="alert">
  <p>{SETUP_MESSAGES[problem]}</p>
</div>
