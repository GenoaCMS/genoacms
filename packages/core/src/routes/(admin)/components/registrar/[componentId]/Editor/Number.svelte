<script lang="ts">
  import type { NumberMetaSchema } from '#lib/script/components/componentHeader/component/types.js'
  import ParalelInputs from '#lib/components/editors/ParalelInputs.svelte'
  import ConstraintInput from '#lib/components/editors/ConstraintInput.svelte'
  import { Label } from '#lib/components/ui/index.js'

  /**
   * The meta-schema is passed whole rather than one bindable constraint at a time, because an unset
   * constraint is an **absent key** and only the object's owner can remove one. See
   * `ConstraintInput`.
   */
  interface Props {
    schema: NumberMetaSchema
  }
  const { schema }: Props = $props()
</script>

<Label>
  Default:
  <ConstraintInput {schema} constraint="default" step="any" />
</Label>
<ParalelInputs>
  <Label>
    Minimum value:
    <ConstraintInput {schema} constraint="minimum" step="any" />
  </Label>
  <Label>
    Maximum value:
    <ConstraintInput {schema} constraint="maximum" step="any" />
  </Label>
  <Label>
    Steps:
    <ConstraintInput {schema} constraint="multipleOf" step="any" />
  </Label>
</ParalelInputs>
