<script lang="ts">
  import { untrack } from 'svelte'
  import { savedPageDraft } from './draft.remote'
  import { previewOrigin } from '#lib/script/components/page/preview/origin.js'
  import { heldAfter, openEditorChannel, type EditorChannel, type PreviewStatus } from '#lib/script/components/page/preview/channel.js'
  import type { SavedPageDraft } from '#lib/script/components/page/draft.server.js'

  type DraftAnswer = Awaited<ReturnType<typeof savedPageDraft>>

  interface Props {
    page: string
    previewURL: string
    version: string
  }
  const { page, previewURL, version }: Props = $props()

  const origin = $derived(previewOrigin(previewURL))
  const isFramed = $derived(origin !== undefined)

  let frame = $state<HTMLIFrameElement | null>(null)
  let status = $state<PreviewStatus>({ kind: 'quiet' })
  let channel: EditorChannel | undefined
  let held: SavedPageDraft | undefined
  let obtainedVersion: string | undefined
  let latestRequest = 0
  let latestAnswered = 0

  const failureReason = (cause: unknown): string => {
    const body = (cause as { body?: { message?: unknown } } | null)?.body
    if (typeof body?.message === 'string') return body.message
    return cause instanceof Error ? cause.message : String(cause)
  }

  const requestDraft = async (): Promise<DraftAnswer> => {
    try {
      return await savedPageDraft(page)
    } catch (cause) {
      return { ok: false, reason: failureReason(cause) }
    }
  }

  const take = (answer: DraftAnswer, obtained: 'opened' | 'saved'): void => {
    if (!answer.ok) {
      channel?.unavailable(answer.reason)
      return
    }
    held = heldAfter(held, answer.draft, obtained)
    channel?.[obtained](answer.draft)
  }

  const obtain = async (obtained: 'opened' | 'saved'): Promise<void> => {
    const request = ++latestRequest
    const answer = await requestDraft()
    if (request < latestAnswered) return // DRF-3
    latestAnswered = request
    take(answer, obtained)
  }

  $effect(() => {
    const currentOrigin = origin
    if (currentOrigin === undefined || frame === null) return
    const target = frame
    status = { kind: 'quiet' }
    const opened = openEditorChannel({
      page,
      origin: currentOrigin,
      host: window,
      frame: () => target.contentWindow,
      onstatus: next => { status = next }
    }, held)
    channel = opened
    return () => {
      opened.close()
      channel = undefined
    }
  })

  $effect(() => {
    if (!isFramed || version === obtainedVersion) return
    const obtained = obtainedVersion === undefined ? 'opened' : 'saved'
    obtainedVersion = version
    untrack(() => { obtain(obtained) })
  })
</script>

{#if previewURL === ''}
  <div class="text-2xl">
    No preview URL set
  </div>
{:else if origin === undefined}
  <div class="text-2xl">
    The preview URL must be an http: or https: URL without credentials
  </div>
{:else}
  <div class="w-full h-full flex flex-col gap-2">
    <iframe bind:this={frame} src={previewURL} title="Preview" class="w-full flex-grow border border-surface-200-800 rounded"></iframe>
    {#if status.kind === 'unavailable'}
      <p>Preview unavailable: {status.reason}</p>
    {:else if status.kind === 'refused'}
      <p>Preview refused: {status.reason}</p>
    {/if}
  </div>
{/if}
