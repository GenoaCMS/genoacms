<script lang="ts">
  import type { CollectionReference } from '@genoacms/contracts/database'
  import { Button, Modal } from '#lib/components/ui/index.js'
  import Editor from './Editor/Editor.svelte'
  import { createDoc } from './create.remote'
  import { goto } from '$app/navigation'
  import { toastError, toastSuccess } from '#lib/script/alert.svelte.js'
  import { seedDocumentDefaults } from './Editor/defaults'
  import { failureMessage } from './validationIssues'

  interface Props {
    collectionReference: CollectionReference;
  }
  const { collectionReference }: Props = $props()
  let newDocument: Record<string, unknown> = $state({})

  let isModalOpen = $state(false)
  let isSubmitting = $state(false)

  function toggleModal () {
    if (!isModalOpen) newDocument = seedDocumentDefaults(collectionReference.schema)
    isModalOpen = !isModalOpen
  }

  function onvalue (value: typeof newDocument) {
    newDocument = value
  }

  async function submit () {
    if (isSubmitting) return
    isSubmitting = true

    try {
      const result = await createDoc({
        collectionName: collectionReference.name,
        documentData: newDocument,
      })
      if (result.status === 'success') {
        toastSuccess(result.text)
        isModalOpen = false
        goto(`./${collectionReference.name}/${result.id}`)
      } else {
        toastError(failureMessage(result.text, 'Failed to create document', result.errors))
      }
    } catch (e) {
      toastError((e as { message?: string }).message || 'An error occurred')
    } finally {
      isSubmitting = false
    }
  }
</script>

<button
  class="h-full flex items-center px-3"
  aria-label="New document"
  onclick={toggleModal}
>
  <i
    class="bi bi-plus-square text-2xl hover:text-warning-800-200 transition-all"
    aria-hidden="true"
  ></i>
</button>

<Modal bind:open={isModalOpen} title="New document">
  <Editor {collectionReference} value={newDocument} {onvalue} />
  <Button preset="filled" class="w-full mt-4"
    type="button"
    onclick={submit}
    disabled={isSubmitting}
  >
    {isSubmitting ? 'Creating...' : 'Create'}
  </Button>
</Modal>
