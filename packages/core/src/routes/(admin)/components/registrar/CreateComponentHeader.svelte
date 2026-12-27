<script lang="ts">
  import { Modal, Button, Input, Label } from '#lib/components/ui/index.js'
  import { createComponent } from './create.remote.js'
  import { toastError, toastSuccess } from '#lib/script/alert.svelte.js'
  import { goto } from '$app/navigation'
  import ComponentTypeChoice from './ComponentTypeChoice.svelte'
  import LanguageChoice from './LanguageChoice.svelte'
  import TargetChoice from './TargetChoice.svelte'
  import type { ComponentHeaderCreation, ComponentType, LanguageOption } from '#lib/script/components/componentHeader/component/types.js'

  /**
   * Registering a component.
   *
   * Both kinds are created here and **both open in the registrar**, because describing a component
   * comes before coding it. A component registered a moment ago has no attributes, so the signature
   * emitted for it has no parameters — opening the editor would put an author in front of an empty
   * function and nothing to write against. The way to the code is the link the registrar shows once
   * there is a shape to write against.
   */
  const { languages }: { languages: readonly LanguageOption[] } = $props()

  let name = $state('')
  let type = $state<ComponentType>('prebuilt')
  let language = $state<string>()
  const names = $derived(languages.map(option => option.name))
  // COMPONENTS.CODE-6
  const asksLanguage = $derived(type === 'dynamic' && languages.length > 1)
  const platforms = $derived(languages.find(option => option.name === (asksLanguage ? language : names[0]))?.platforms ?? [])
  // COMPONENTS.CATALOG-6, COMPONENTS.CODE-7
  const asksTargets = $derived(type === 'dynamic' && platforms.length > 1)
  let targets = $derived(platforms.slice(0, 1))
  let isModalOpen = $state(false)
  const toggleModal = () => {
    isModalOpen = !isModalOpen
  }

  function chooseType (chosen: ComponentType) {
    type = chosen
    if (chosen === 'prebuilt') language = undefined
  }

  function creation (): ComponentHeaderCreation {
    if (type === 'prebuilt') return { name, type }
    return { name, type, ...(asksLanguage ? { language } : {}), ...(asksTargets ? { targets } : {}) }
  }

  async function submit () {
    const result = await createComponent(creation())
    if (result.status !== 'success') {
      toastError(result.text)
      return
    }
    toastSuccess(result.text)
    isModalOpen = false
    goto(`registrar/${result.uid as string}`)
  }
</script>

<button
  aria-label="Register component"
  class="h-full flex items-center px-3"
  onclick={toggleModal}
>
  <i class="bi bi-file-plus text-2xl hover:text-warning-800-200 transition-all"></i>
</button>

<Modal title="Register a new component" bind:open={isModalOpen}>
  <div class="w-full">
    <form
      onsubmit={(e) => {
        e.preventDefault()
        submit()
      }}
      class="w-full space-y-3"
    >
      <Label class="text-sm">
        Component name:
        <Input type="text" class="w-full mt-1" name="name" bind:value={name} required />
      </Label>
      <ComponentTypeChoice bind:value={() => type, chooseType} />
      {#if asksLanguage}
        <LanguageChoice languages={names} bind:value={language} />
      {/if}
      {#if asksTargets}
        <TargetChoice {platforms} bind:value={targets} />
      {/if}
      <Button preset="filled" class="w-full mt-4" type="submit">Create</Button>
    </form>
  </div>
</Modal>
