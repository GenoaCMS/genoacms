<script lang="ts">
  interface Props {
    value?: string
    onvalue: (e: string) => void
    id?: string
  }
  const { value, onvalue, id }: Props = $props()

  function generateUUID () {
    onvalue(crypto.randomUUID())
  }
</script>

<div class="field-group grid-cols-[1fr_auto]">
  <input
    {id}
    type="text"
    class="input font-mono text-sm"
    value={value ?? ''}
    oninput={(e) => onvalue((e.target as HTMLInputElement).value)}
  />
  <button
    type="button"
    onclick={generateUUID}
    title="Generate a new UUID"
    aria-label="Generate UUID"
    class="btn preset-tonal"
  >
    <i class="bi bi-dice-5" aria-hidden="true"></i>
  </button>
</div>
