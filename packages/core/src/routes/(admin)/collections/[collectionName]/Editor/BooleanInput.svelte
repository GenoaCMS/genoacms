<script lang="ts">
  import type { BooleanValue } from '#lib/components/editors/types.js'

  interface Props {
    value: BooleanValue | undefined;
    onvalue: (e: BooleanValue) => void;
    id?: string
  }
  const { value, onvalue, id }: Props = $props()

  const onchange = (event: Event) => {
    const element = event.currentTarget as HTMLInputElement
    onvalue(Boolean(element.checked))
  }
</script>

<input {id} type="checkbox" class="checkbox" checked={value} {onchange} />
