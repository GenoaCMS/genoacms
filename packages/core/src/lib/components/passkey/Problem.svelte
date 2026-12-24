<script lang="ts">
  import { SETUP_MESSAGES, type SetupProblem } from './messages'

  interface Props {
    problem: SetupProblem
  }

  const { problem }: Props = $props()
</script>

<div class="card preset-tonal-error p-3 mb-3" role="alert">
  <p>{SETUP_MESSAGES[problem]}</p>
</div>
