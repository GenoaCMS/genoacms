<script lang="ts">
  import type { NumberValue } from '#lib/components/editors/types.js'
  import { Input } from '#lib/components/ui/index.js'

  interface Props {
    value: NumberValue | undefined
    onvalue: (e: NumberValue | undefined) => void
    id?: string
    integer?: boolean
  }
  const { value, onvalue, id, integer = false }: Props = $props()

  const oninput = (event: Event) => {
    const element = event.currentTarget as HTMLInputElement
    onvalue(element.value === '' ? undefined : Number(element.value))
  }
</script>

<Input {id} type="number" step={integer ? '1' : 'any'} {value} {oninput} />
