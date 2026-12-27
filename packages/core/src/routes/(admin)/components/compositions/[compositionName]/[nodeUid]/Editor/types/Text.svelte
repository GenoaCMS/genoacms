<script lang="ts">
  import { isNullable } from '#lib/script/schema.js'
  import type { AttributeData } from '#lib/script/components/composition/entry/types.js'
  import type { TextAttributeType } from '#lib/script/components/componentHeader/component/types.js'
  import { Textarea, Card } from '#lib/components/ui/index.js'
  import AttributeTypeIcon from '#lib/components/components/AttributeTypeIcon.svelte'

  interface Props {
    data: AttributeData<TextAttributeType>,
    onvalue: (v: string) => void
  }
  const { data, onvalue }: Props = $props()

  function oninput (e: Event) {
    onvalue((e.target as HTMLTextAreaElement).value)
  }
</script>

<Card size="xl" class="p-4">
  <div class="flex">
    <div class="me-3">
      <AttributeTypeIcon type={data.type} />
    </div>
    <h3 class="text-xl pb-3">
      {data.name}
    </h3>
  </div>
    <Textarea type="text" value={data.value} maxlength={data.schema.maxLength || undefined}
              required={!isNullable(data.schema)} {oninput}/>
</Card>
