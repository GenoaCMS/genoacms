<script lang="ts">
  import type { InputValue, ObjectValue } from '#lib/components/editors/types.js'
  import { asSchemaObject, type SchemaObject } from '#lib/script/schema.js'
  import { SegmentedControl } from '@skeletonlabs/skeleton-svelte'
  import Fields from './Fields.svelte'
  import { extractProperties } from '../utils'
  import { withField } from './defaults'

  interface Props {
    schema: SchemaObject
    value: ObjectValue
    onvalue: (e: ObjectValue) => void
  }

  const { schema, value = {}, onvalue }: Props = $props()
  const discriminator = $derived(schema.discriminator?.propertyName || null)
  // a discriminated schema lists its alternatives under oneOf
  const variants = $derived(
    (schema.oneOf ?? [])
      .map(asSchemaObject)
      .filter((variant) => variant !== undefined)
  )
  let selectedSchema = $state(pickUpSchemaFromValue())
  const objectSchema = $derived(
    discriminator ? variants[selectedSchema] ?? schema : schema
  )
  const properties = $derived(extractProperties(objectSchema))
  const fields = $derived(
    properties.flatMap((property) => {
      const propertySchema = asSchemaObject(objectSchema.properties?.[property.name])
      return propertySchema ? [{ name: property.name, schema: propertySchema }] : []
    })
  )

  function variantName (variant: SchemaObject, index: number): string {
    if (!discriminator) return String(index)
    const constVal = asSchemaObject(variant.properties?.[discriminator])?.const
    return constVal !== undefined ? String(constVal) : String(index)
  }

  const selectedSegment = $derived(
    variants[selectedSchema] ? variantName(variants[selectedSchema], selectedSchema) : ''
  )

  $effect(() => {
    const nextIndex = pickUpSchemaFromValue()
    if (nextIndex !== selectedSchema) {
      selectedSchema = nextIndex
    }
  })

  function discriminatorConstOf (index: number): InputValue {
    if (!discriminator) return undefined
    return asSchemaObject(variants[index]?.properties?.[discriminator])?.const as InputValue
  }

  // COLLECTIONS.EDITOR-5, M16
  function selectSchema (index: number) {
    selectedSchema = index
    const nextSchema = discriminator ? variants[index] ?? schema : schema
    const kept = keepAllowedProperties(value, extractProperties(nextSchema))
    onvalue(withDiscriminator(kept, index))
  }

  function withDiscriminator (v: ObjectValue, index: number): ObjectValue {
    if (!discriminator) return v
    return withField(v, discriminator, discriminatorConstOf(index))
  }

  function handleSegmentChange (segmentValue: string | null) {
    if (!segmentValue) return
    const index = variants.findIndex((variant, i) => variantName(variant, i) === segmentValue)
    if (index !== -1) {
      selectSchema(index)
    }
  }

  function pickUpSchemaFromValue () {
    if (!discriminator) return 0
    const valueDiscriminator = value[discriminator]
    if (!valueDiscriminator) return 0
    const index = variants.findIndex(
      (variant) =>
        asSchemaObject(variant.properties?.[discriminator])?.const ===
        valueDiscriminator
    )
    return index === -1 ? 0 : index
  }

  function keepAllowedProperties (v: ObjectValue, allowedProps: typeof properties): ObjectValue {
    const allowed = new Set(allowedProps.map((property) => property.name))
    return Object.fromEntries(Object.entries(v).filter(([key]) => allowed.has(key)))
  }

  function updateValue (name: string, newVal: InputValue) {
    const next = withField(value, name, newVal)
    const hasDiscriminator = discriminator === null || next[discriminator] !== undefined
    onvalue(hasDiscriminator ? next : withDiscriminator(next, selectedSchema))
  }
</script>

<div class="flex flex-col gap-4">
  {#if discriminator}
    <div class="flex flex-wrap items-center gap-3">
      <span class="text-sm text-surface-600-400">Variant</span>
      <SegmentedControl
        value={selectedSegment}
        onValueChange={(e) => handleSegmentChange(e.value)}
      >
        <SegmentedControl.Control>
          <SegmentedControl.Indicator />
          {#each variants as variant, index (index)}
            {@const itemValue = variantName(variant, index)}
            <SegmentedControl.Item value={itemValue}>
              <SegmentedControl.ItemText>{itemValue}</SegmentedControl.ItemText>
              <SegmentedControl.ItemHiddenInput />
            </SegmentedControl.Item>
          {/each}
        </SegmentedControl.Control>
      </SegmentedControl>
    </div>
  {/if}

  <Fields {fields} {value} onfieldvalue={updateValue} />
</div>
