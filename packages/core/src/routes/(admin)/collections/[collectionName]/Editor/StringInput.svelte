<script lang="ts">
  import type { StringValue } from '#lib/components/editors/types.js'
  import { Input } from '#lib/components/ui/index.js'

  interface Props {
    value: StringValue | undefined
    onvalue: (e: StringValue) => void
    id?: string
  }
  const { value, onvalue, id }: Props = $props()

  const oninput = (event: Event) => {
    const element = event.currentTarget as HTMLInputElement
    onvalue(element.value)
  }
</script>

<Input {id} {value} {oninput} />
