<script lang="ts">
  import type { ActionResult, SubmitFunction } from '$app/forms'
  import type { ComposableComponent } from '#lib/script/components/publication/types.js'
  import { alertPending, toastError, toastSuccess } from '#lib/script/alert.svelte.js'
  import { applyAction, enhance } from '$app/forms'
  import { Button, Input, Label, Modal, Select, } from '#lib/components/ui/index.js'
  import NothingToCompose from '#lib/components/components/NothingToCompose.svelte'
  import ComposableComponentsState from './ComposableComponentsState.svelte'

  interface Props {
    /**
     * The components a composition may be rooted in: **published ones only**.
     *
     * Empty is an ordinary state rather than a fault, and it is stated instead of shown as a blank
     * select — an author cannot tell a select with no options from one that failed to load.
     *
     * `null` when the principal may not list components, and then no composition can be created here (COMPONENTS.COMPOSITION-10).
     */
    components: Promise<Array<ComposableComponent>> | null
  }
  const { components }: Props = $props()
  let isModalOpen = $state(false)

  const toggleModal = () => {
    isModalOpen = !isModalOpen
  }
  // COMPONENTS.COMPOSITION-2
  const failureOf = (result: ActionResult): string =>
    result.type === 'failure' && result.data?.reason === 'components/publish-again' ? String(result.data.message) : 'Creation failed'

  const enhanceCreation: SubmitFunction = () => {
    const alert = alertPending('Creating')
    return async ({ result }) => {
      alert.close()
      if (result.type !== 'redirect') {
        toastError(failureOf(result))
        return
      }
      toastSuccess('Creation successful')
      isModalOpen = false
      await applyAction(result)
    }
  }
</script>

{#snippet creation(resolvedComponents: Array<ComposableComponent>)}
    {#if resolvedComponents.length === 0}
        <NothingToCompose />
    {:else}
        <form method="post" action="?/createComposition" use:enhance={enhanceCreation} class="w-full space-y-3">
            <Label>
                Name:
                <Input type="text" name="name" class="w-full" required/>
            </Label>
            <Label>
                Component:
                <Select name="componentUID" class="w-full">
                    {#each resolvedComponents as component (component.uid)}
                        <option value={component.uid}>{component.name}</option>
                    {/each}
                </Select>
            </Label>
            <Button preset="filled" class="w-full mt-4" type="submit">
                Create
            </Button>
        </form>
    {/if}
{/snippet}

<!-- COMPONENTS.COMPOSITION-10 -->
{#if components !== null}
    <button class="h-full flex items-center px-3" onclick={toggleModal} aria-label="Create composition">
        <i class="bi bi-window-plus text-2xl hover:text-warning-800-200 transition-all"></i>
    </button>

    <Modal title="Create a new composition" bind:open={isModalOpen}>
        <ComposableComponentsState {components} children={creation} />
    </Modal>
{/if}
