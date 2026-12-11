<script lang="ts">
  import type { TextValue } from '#lib/components/editors/types.js'
  import { Textarea } from '#lib/components/ui/index.js'

  interface Props {
    value: TextValue | undefined
    onvalue: (e: TextValue) => void
    id?: string
  }
  const { value, onvalue, id }: Props = $props()

  const oninput = (e: Event) => {
    onvalue((e.currentTarget as HTMLTextAreaElement).value)
  }
</script>

<Textarea {id} rows={4} {value} {oninput} />
