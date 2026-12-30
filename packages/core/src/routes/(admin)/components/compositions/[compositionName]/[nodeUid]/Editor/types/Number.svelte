<script lang="ts">
  import { isNullable } from '#lib/script/schema.js'
  import type { AttributeData } from '#lib/script/components/composition/entry/types.js'
  import type { NumberAttributeType } from '#lib/script/components/componentHeader/component/types.js'
  import { Input, Card } from '#lib/components/ui/index.js'
  import AttributeTypeIcon from '#lib/components/components/AttributeTypeIcon.svelte'

  interface Props {
    data: AttributeData<NumberAttributeType>
    onvalue: (v: number) => void
  }
  const { data, onvalue }: Props = $props()

  const step = $derived(data.schema.multipleOf && data.schema.multipleOf > 0 ? data.schema.multipleOf : 'any')

  function oninput (e: Event) {
    const { valueAsNumber } = e.target as HTMLInputElement
    onvalue(Number.isNaN(valueAsNumber) ? 0 : valueAsNumber)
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
    <Input type="number" value={data.value} min={data.schema.minimum ?? undefined}
           max={data.schema.maximum ?? undefined} {step}
           required={!isNullable(data.schema)} {oninput}/>
</Card>
