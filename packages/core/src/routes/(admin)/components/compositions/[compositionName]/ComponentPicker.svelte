<script lang="ts">
  import { page } from '$app/state'
  import type { ComponentHeader, ComponentsAttributeMetaSchema } from '#lib/script/components/componentHeader/component/types.js'
  import type { ComposableComponent } from '#lib/script/components/publication/types.js'
  import { misfitOf, placementUnder, publicationsOfListed, type Placement } from '#lib/script/components/composition/fit.js'
  import { Modal } from '#lib/components/ui/index.js'
  import NothingToCompose from '#lib/components/components/NothingToCompose.svelte'
  import ComposableComponentsState from '../ComposableComponentsState.svelte'
  import Component from './[nodeUid]/Editor/types/Component.svelte'
  import { findEditorState } from './editorContext.js'

  interface Props {
    open: boolean
    slot: ComponentsAttributeMetaSchema
    /** The uid of the node whose slot is filled. */
    parent?: string
    onpick: (schema: ComponentHeader) => void
  }
  let { open = $bindable(), slot, parent, onpick }: Props = $props()

  const editor = findEditorState()

  /**
   * The components this slot will accept.
   *
   * An **absent** `items.enum` means "any component", the same as an empty one. Unset constraints are
   * omitted rather than written as an empty value, so a slot declared without a component list has no
   * `enum` key at all — and reading `.length` off it threw, taking the editor down.
   */
  const possibleSubcomponents = (components: Array<ComposableComponent>): Array<ComposableComponent> => {
    const allowed = slot.items?.enum
    if (!Array.isArray(allowed) || allowed.length === 0) return components
    return components.filter((component) => allowed.includes(component.name))
  }

  // COMPONENTS.PUBLICATION-7, COMPONENTS.COMPOSITION-25
  const misplacementAmong = (components: Array<ComposableComponent>): (component: ComposableComponent) => Placement | undefined => {
    if (editor === undefined || parent === undefined) return () => undefined
    const { workingContents, headers } = editor
    const publications = publicationsOfListed(components)
    return component => {
      const placement = placementUnder(workingContents, headers, parent, component)
      if (placement === undefined) return undefined
      return misfitOf([placement], publications)?.code === 'compositions/does-not-fit' ? placement : undefined
    }
  }

  function choicesOf (components: Array<ComposableComponent>) {
    const misplacementOf = misplacementAmong(components)
    const accepted = possibleSubcomponents(components).map(component => ({ component, misplaced: misplacementOf(component) }))
    return {
      accepted: accepted.length,
      offered: accepted.filter(({ misplaced }) => misplaced === undefined).map(({ component }) => component),
      above: accepted.find(({ misplaced }) => misplaced !== undefined)?.misplaced?.above
    }
  }

  function pick (schema: ComponentHeader, components: Array<ComposableComponent>) {
    open = false
    editor?.mergeComposable(components)
    onpick(schema)
  }
</script>

<!--
  Drawn from the **composable** catalog, not the whole one: a slot may only be filled with a
  component that has been published. The slot's own `enum` narrows it further, and the two are
  different refusals — one says the component cannot be used anywhere yet, the other that this slot
  does not accept it.
-->
{#snippet picker(composableComponents: Array<ComposableComponent>)}
  {@const choices = choicesOf(composableComponents)}
  {#if composableComponents.length === 0}
    <NothingToCompose />
  {:else if choices.accepted === 0}
    <p class="text-center p-5 opacity-70">
      None of the published components is accepted by this slot.
    </p>
  {:else if choices.offered.length === 0}
    <p class="text-center p-5 opacity-70">
      None of the components this slot accepts can run under {choices.above?.name}.
    </p>
  {/if}
  <div class="w-full grid grid-cols-4 gap-5 p-5">
    {#each choices.offered as componentSchema (componentSchema.uid)}
      <div class="col-span-1">
        <Component schema={componentSchema} onpick={schema => { pick(schema, composableComponents) }} />
      </div>
    {/each}
  </div>
{/snippet}

<Modal title="Add a new component" bind:open>
  <ComposableComponentsState components={page.data.composableComponents} children={picker} />
</Modal>
