<script lang="ts">
  import { page } from '$app/state'
  import type { ComponentHeader, ComponentsAttributeMetaSchema } from '#lib/script/components/componentHeader/component/types.js'
  import { Modal } from '#lib/components/ui/index.js'
  import NothingToCompose from '#lib/components/components/NothingToCompose.svelte'
  import ComposableComponentsState from '../ComposableComponentsState.svelte'
  import Component from './[nodeUid]/Editor/types/Component.svelte'

  interface Props {
    open: boolean
    slot: ComponentsAttributeMetaSchema
    onpick: (schema: ComponentHeader) => void
  }
  let { open = $bindable(), slot, onpick }: Props = $props()

  /**
   * The components this slot will accept.
   *
   * An **absent** `items.enum` means "any component", the same as an empty one. Unset constraints are
   * omitted rather than written as an empty value, so a slot declared without a component list has no
   * `enum` key at all — and reading `.length` off it threw, taking the editor down.
   */
  const possibleSubcomponents = (components: Array<ComponentHeader>): Array<ComponentHeader> => {
    const allowed = slot.items?.enum
    if (!Array.isArray(allowed) || allowed.length === 0) return components
    return components.filter((component) => allowed.includes(component.name))
  }

  function pick (schema: ComponentHeader) {
    open = false
    onpick(schema)
  }
</script>

<!--
  Drawn from the **composable** catalog, not the whole one: a slot may only be filled with a
  component that has been published. The slot's own `enum` narrows it further, and the two are
  different refusals — one says the component cannot be used anywhere yet, the other that this slot
  does not accept it.
-->
{#snippet picker(composableComponents: Array<ComponentHeader>)}
  {@const possible = possibleSubcomponents(composableComponents)}
  {#if composableComponents.length === 0}
    <NothingToCompose />
  {:else if possible.length === 0}
    <p class="text-center p-5 opacity-70">
      None of the published components is accepted by this slot.
    </p>
  {/if}
  <div class="w-full grid grid-cols-4 gap-5 p-5">
    {#each possible as componentSchema (componentSchema.uid)}
      <div class="col-span-1">
        <Component schema={componentSchema} onpick={pick} />
      </div>
    {/each}
  </div>
{/snippet}

<Modal title="Add a new component" bind:open>
  <ComposableComponentsState components={page.data.composableComponents} children={picker} />
</Modal>
