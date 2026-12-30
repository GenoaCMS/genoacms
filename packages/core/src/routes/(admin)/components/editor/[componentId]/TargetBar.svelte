<script lang="ts">
  import { goto } from '$app/navigation'
  import { resolve } from '$app/paths'
  import { Button } from '#lib/components/ui/index.js'
  import { confirmationModal, toastError, toastSuccess } from '#lib/script/alert.svelte.js'
  import { shownMessageOf } from '#lib/script/shownMessage.js'
  import { addComponentTarget, removeComponentTarget } from './targets.remote.js'

  // COMPONENTS.CODE-4, COMPONENTS.CODE-7
  interface Props {
    uid: string
    target: string
    targets: string[]
    addable: string[]
    unsaved: boolean
    version: string
  }
  const { uid, target, targets, addable, unsaved, version }: Props = $props()

  const offered = $derived(targets.length > 1 || addable.length > 0)

  const addressOf = (chosen: string): string =>
    `${resolve('/(admin)/components/editor/[componentId]', { componentId: uid })}?target=${encodeURIComponent(chosen)}`

  const show = async (chosen: string): Promise<void> => await goto(addressOf(chosen), { invalidateAll: true })

  const CONFLICT = 'Changed elsewhere. Reload to see the latest version.'

  async function change (command: typeof addComponentTarget, changed: string, shown: string): Promise<void> {
    try {
      const result = await command({ uid, target: changed, version })
      if (result.status !== 'success') {
        toastError(result.text.startsWith('conflict/modified-since') ? CONFLICT : result.text)
        return
      }
      toastSuccess(result.text)
      await show(shown)
    } catch (error) {
      toastError(shownMessageOf(error))
    }
  }

  const add = async (added: string): Promise<void> => { await change(addComponentTarget, added, added) }

  async function remove (): Promise<void> {
    const { isConfirmed } = await confirmationModal(`Remove the target ${target} and its code?`)
    if (!isConfirmed) return
    const [left] = targets.filter(held => held !== target)
    await change(removeComponentTarget, target, left)
  }
</script>

{#if offered}
  <nav class="flex flex-wrap items-center gap-2 p-2 border-b border-surface-500/40" aria-label="Targets">
    {#each targets as held (held)}
      <Button
        preset={held === target ? 'filled' : 'outlined'}
        href={addressOf(held)}
        aria-current={held === target ? 'page' : undefined}
      >{held}</Button>
    {/each}
    {#each addable as platform (platform)}
      <Button type="button" preset="tonal" disabled={unsaved} onclick={async () => await add(platform)}>
        <i class="bi bi-plus-lg" aria-hidden="true"></i> Add {platform}
      </Button>
    {/each}
    {#if targets.length > 1}
      <Button type="button" preset="outlined" class="ms-auto" disabled={unsaved} onclick={remove}>Remove target</Button>
    {/if}
  </nav>
{/if}
